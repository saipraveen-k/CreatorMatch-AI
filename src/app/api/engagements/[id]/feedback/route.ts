import { NextRequest, NextResponse } from 'next/server';
import {
  getFeedback,
  saveFeedback,
  resolveFeedback,
  recordAudit
} from '@/lib/engagementStore';
import { apiError, requireParticipant } from '@/lib/serverAuth';
import { VersionFeedback } from '@/types';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const versionId = searchParams.get('versionId') || undefined;

    const { denied } = await requireParticipant(req, id);
    if (denied) return denied;

    const feedback = await getFeedback(id, versionId);
    return NextResponse.json({ success: true, count: feedback.length, feedback });
  } catch (err: any) {
    return NextResponse.json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message }
    }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();

    const { user, engagement, side, denied } = await requireParticipant(req, id);
    if (denied) return denied;

    if (!body.versionId || typeof body.comment !== 'string' || !body.comment.trim()) {
      return NextResponse.json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'versionId and comment are required.' }
      }, { status: 400 });
    }


    const feedbackItem: VersionFeedback = {
      id: `fb-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      engagementId: id,
      versionId: body.versionId,
      authorId: user.id,
      authorName: user.name,
      authorRole: side,
      timestampOffset: body.timestampOffset !== undefined ? Number(body.timestampOffset) : undefined,
      coordinates: body.coordinates || undefined,
      comment: body.comment.trim(),
      resolved: false,
      createdAt: new Date().toISOString(),
    };

    const saved = await saveFeedback(feedbackItem);

    await recordAudit(
      'FEEDBACK_SUBMITTED',
      feedbackItem.authorId,
      feedbackItem.authorName,
      feedbackItem.authorRole,
      {
        versionId: feedbackItem.versionId,
        comment: feedbackItem.comment,
        timestampOffset: feedbackItem.timestampOffset,
      },
      id,
      engagement.briefId
    );

    return NextResponse.json({
      success: true,
      feedback: saved,
      message: 'Version feedback submitted successfully.',
    }, { status: 201 });

  } catch (err: any) {
    return NextResponse.json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message }
    }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();

    const { user, side, denied } = await requireParticipant(req, id);
    if (denied) return denied;

    if (!body.feedbackId) {
      return NextResponse.json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'feedbackId is required.' }
      }, { status: 400 });
    }

    const belongsHere = (await getFeedback(id)).some((item) => item.id === body.feedbackId);
    if (!belongsHere) {
      return apiError(404, 'NOT_FOUND', 'That feedback is not part of this engagement.');
    }

    const resolved = await resolveFeedback(body.feedbackId, body.resolvedInVersion);

    await recordAudit(
      'FEEDBACK_RESOLVED',
      user.id,
      user.name,
      side,
      {
        feedbackId: body.feedbackId,
        resolvedInVersion: body.resolvedInVersion,
      },
      id
    );

    return NextResponse.json({
      success: true,
      feedback: resolved,
      message: 'Feedback item marked as resolved.',
    });

  } catch (err: any) {
    return NextResponse.json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message }
    }, { status: 500 });
  }
}
