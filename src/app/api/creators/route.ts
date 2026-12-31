import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '../../../lib/mongodb';
import { CreatorModel } from '../../../lib/models/Creator';
import { MOCK_CREATORS } from '../../../data/mockData';
import { searchCreators } from '../../../lib/search';
import { pickProfileUpdates } from '../../../lib/profileUpdates';
import { requireUser } from '../../../lib/serverAuth';
import { Creator } from '../../../types';

let memoryCache: Creator[] = [...MOCK_CREATORS];

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const tool = searchParams.get('tool') || undefined;
    const type = searchParams.get('type') || undefined;
    const search = searchParams.get('search') || undefined;
    const spec = searchParams.get('specialization') || undefined;
    const verifiedOnly = searchParams.get('verifiedOnly') === 'true';

    const conn = await connectToDatabase();
    let allCreators: Creator[] = [];

    if (conn) {
      try {
        const dbResults = await CreatorModel.find({}).lean();
        if (dbResults && dbResults.length > 0) {
          const map = new Map<string, Creator>();
          for (const m of MOCK_CREATORS) {
            map.set(m.id, m);
          }
          for (const d of (dbResults as any[])) {
            map.set(d.id, d);
          }
          allCreators = Array.from(map.values());
        }
      } catch (dbErr) {
        console.warn('MongoDB query warning in creators GET, using fallback dataset:', dbErr);
      }
    }

    if (allCreators.length === 0) {
      allCreators = [...memoryCache];
    }

    // Apply multi-layer semantic search & filtering
    const searchResults = searchCreators(allCreators, {
      query: search || '',
      tool,
      specialization: spec,
      contentType: type,
      verifiedOnly,
    });

    return NextResponse.json({
      success: true,
      count: searchResults.length,
      creators: searchResults.map(r => r.creator),
      searchResults: searchResults.map(r => ({
        creatorId: r.creator.id,
        creatorName: r.creator.name,
        relevanceScore: r.relevanceScore,
        matchHighlights: r.matchHighlights,
        matchedTools: r.matchedTools,
        matchedSkills: r.matchedSkills,
        licensingCompatibility: r.licensingCompatibility,
        missingFactors: r.missingFactors,
      })),
    });
  } catch (err: any) {
    return NextResponse.json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: err.message || 'Failed to retrieve creators.'
      }
    }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, denied } = await requireUser(req, 'creator');
    if (denied) return denied;
    const body = await req.json();

    // Input Validation
    if (!body.name || typeof body.name !== 'string' || body.name.trim() === '') {
      return NextResponse.json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Creator name is required.' }
      }, { status: 400 });
    }

    if (!body.specialization || typeof body.specialization !== 'string') {
      return NextResponse.json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Creator specialization is required.' }
      }, { status: 400 });
    }

    // Everything a creator says about themselves, and none of what others say about them:
    // ratings, reviews and verification are never taken from the request.
    const profile = pickProfileUpdates(body);
    const creatorToSave = {
      ...profile,
      id: user.id,
      name: body.name.trim(),
      handle: profile.handle || user.handle,
      avatar: profile.avatar || user.avatar,
      specialization: body.specialization.trim(),
      bio: profile.bio || 'Generative AI creator.',
      location: profile.location || user.location || 'India',
      skills: profile.skills || ['AI Directing', 'Prompt Engineering'],
      tools: profile.tools || ['Veo', 'Kling'],
      hourlyRate: profile.hourlyRate || 12000,
      avgTurnaround: profile.avgTurnaround || '48 Hours',
      availableNow: profile.availableNow ?? true,
      isUserCreated: true,
    };
    const newProfile = { isVerified: false, rating: 0, reviewCount: 0, completedProjects: 0, portfolio: [], reviews: [] };
    let savedCreator = { ...newProfile, ...creatorToSave } as Creator;

    // Attempt MongoDB save
    const conn = await connectToDatabase();
    if (conn) {
      try {
        const doc = await CreatorModel.findOneAndUpdate(
          { id: creatorToSave.id },
          { $set: creatorToSave, $setOnInsert: newProfile },
          { upsert: true, returnDocument: 'after' }
        ).lean();
        if (doc) savedCreator = doc as any;
      } catch (dbErr: any) {
        console.error('MongoDB save error in creator registration:', dbErr);
        return NextResponse.json({
          success: false,
          error: { code: 'PERSISTENCE_ERROR', message: `Database persistence failed: ${dbErr.message}` }
        }, { status: 500 });
      }
    }

    // Always update runtime memory cache so UI reflects change immediately
    memoryCache = [savedCreator, ...memoryCache.filter((c) => c.id !== savedCreator.id)];

    return NextResponse.json({
      success: true,
      creator: savedCreator,
      message: 'Creator profile successfully registered in live marketplace database.',
    }, { status: 201 });

  } catch (err: any) {
    return NextResponse.json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message || 'Failed to create creator.' }
    }, { status: 500 });
  }
}
