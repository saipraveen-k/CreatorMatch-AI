import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/mongodb';
import { CreatorModel } from '@/lib/models/Creator';
import { getAuthenticatedUser } from '@/lib/serverAuth';
import { calculateProfileCompleteness } from '@/lib/profileCompleteness';
import { pickProfileUpdates } from '@/lib/profileUpdates';
import { MOCK_CREATORS } from '@/data/mockData';
import { Creator } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required to access creator profile.' }
      }, { status: 401 });
    }

    const creatorId = user.id;
    let creator: Creator | null = null;

    const conn = await connectToDatabase();
    if (conn) {
      const dbCreator = await CreatorModel.findOne({ id: creatorId }).lean();
      if (dbCreator) {
        creator = dbCreator as any;
      }
    }

    if (!creator) {
      const mockMatch = MOCK_CREATORS.find((c: Creator) => c.id === creatorId);
      if (mockMatch) {
        creator = { ...mockMatch };
      }
    }

    // If still not found, return an initial skeleton based on user account
    if (!creator) {
      creator = {
        id: user.id,
        name: user.name,
        handle: user.handle || `@${user.name.toLowerCase().replace(/\s+/g, '_')}.ai`,
        avatar: user.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(user.name)}`,
        specialization: user.specialization || 'Generative AI Director',
        bio: user.bio || 'AI Video & Visual Specialist creating commercial content with generative models.',
        location: user.location || 'Bengaluru, India',
        languages: ['English'],
        skills: user.skills || ['AI Directing', 'Prompt Engineering'],
        tools: user.tools || ['Veo', 'Kling'],
        hourlyRate: user.hourlyRate || 10000,
        avgTurnaround: '48 Hours',
        availableNow: true,
        isVerified: user.isVerified ?? false,
        rating: 5.0,
        reviewCount: 0,
        completedProjects: 0,
        portfolio: [],
      };
    }

    const completeness = calculateProfileCompleteness(creator);
    creator.completeness = completeness.score;

    return NextResponse.json({
      success: true,
      creator,
      completeness,
    });

  } catch (err: any) {
    console.error('Error fetching creator profile:', err);
    return NextResponse.json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message || 'Failed to fetch creator profile.' }
    }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required to update profile.' }
      }, { status: 401 });
    }

    if (user.role === 'brand') {
      return NextResponse.json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Enterprise client accounts cannot edit creator profiles.' }
      }, { status: 403 });
    }

    const body = await req.json();
    const creatorId = user.id;

    const updates = pickProfileUpdates(body);

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json({
        success: false,
        error: { code: 'DATABASE_UNAVAILABLE', message: 'Durable persistence is currently offline. Profile update not persisted.' }
      }, { status: 503 });
    }

    const updated = await CreatorModel.findOneAndUpdate(
      { id: creatorId },
      { $set: updates },
      { upsert: true, returnDocument: 'after', runValidators: true }
    ).lean();

    if (!updated) {
      return NextResponse.json({
        success: false,
        error: { code: 'PERSISTENCE_FAILED', message: 'Failed to persist creator profile to MongoDB.' }
      }, { status: 500 });
    }

    const completeness = calculateProfileCompleteness(updated as any);

    return NextResponse.json({
      success: true,
      creator: updated,
      completeness,
      message: 'Creator profile successfully updated and persisted.'
    });

  } catch (err: any) {
    console.error('Error updating creator profile:', err);
    return NextResponse.json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message || 'Failed to update profile.' }
    }, { status: 500 });
  }
}
