import { NextRequest, NextResponse } from 'next/server';
import { atomicTransitionEngagement, recordAudit } from '@/lib/engagementStore';
import { validateEngagementTransition } from '@/lib/stateMachine';
import { EngagementStatus } from '@/types';
import { requireParticipant } from '@/lib/serverAuth';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();
    const targetState: EngagementStatus = body.targetState;

    const { user, engagement, side: actorRole, denied } = await requireParticipant(req, id);
    if (denied) return denied;

    if (!targetState) {
      return NextResponse.json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'targetState is required.' }
      }, { status: 400 });
    }

    // Idempotent state transition check
    if (engagement.status === targetState) {
      return NextResponse.json({
        success: true,
        engagement,
        message: `Proposal is already in state ${targetState}.`,
      });
    }

    const validation = validateEngagementTransition(engagement, targetState, actorRole, body);
    if (!validation.allowed) {
      return NextResponse.json({
        success: false,
        error: {
          code: 'INVALID_STATE_TRANSITION',
          message: validation.error || `Invalid state transition to ${targetState}.`
        }
      }, { status: 409 });
    }

    const extraUpdates: any = {};
    if (body.declineReason) {
      extraUpdates.declineReason = body.declineReason;
    }
    if (targetState === 'REVISION_REQUESTED') {
      extraUpdates.revisionsUsed = (engagement.revisionsUsed || 0) + 1;
    }

    const transitionResult = await atomicTransitionEngagement(
      id,
      engagement.status,
      targetState,
      extraUpdates
    );

    if (!transitionResult.success || !transitionResult.engagement) {
      return NextResponse.json({
        success: false,
        error: {
          code: 'PERSISTENCE_CONFLICT',
          message: transitionResult.error || 'Failed to atomically update engagement in persistent storage.'
        }
      }, { status: 409 });
    }

    const updated = transitionResult.engagement;

    await recordAudit(
      `TRANSITION_TO_${targetState}`,
      user.id,
      user.name,
      actorRole,
      {
        previousState: engagement.status,
        targetState,
        declineReason: body.declineReason,
        notes: body.notes,
      },
      id,
      engagement.briefId
    );

    return NextResponse.json({
      success: true,
      engagement: updated,
      message: `Engagement successfully transitioned from ${engagement.status} to ${targetState}.`,
    });

  } catch (err: any) {
    return NextResponse.json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message }
    }, { status: 500 });
  }
}
