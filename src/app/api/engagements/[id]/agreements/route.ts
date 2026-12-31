import { NextRequest, NextResponse } from 'next/server';
import { updateEngagement, recordAudit } from '@/lib/engagementStore';
import { apiError, requireParticipant } from '@/lib/serverAuth';
import { normalizeLegacyStatus } from '@/lib/stateMachine';
import { AgreedEngagementTerms, EngagementStatus } from '@/types';

const READY_TO_CONFIRM: EngagementStatus[] = ['CREATOR_ACCEPTED', 'SCOPE_CONFIRMATION', 'LICENSING_REVIEW'];

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();

    const { user, engagement, denied } = await requireParticipant(req, id, 'brand');
    if (denied) return denied;

    if (!READY_TO_CONFIRM.includes(normalizeLegacyStatus(engagement.status))) {
      return apiError(409, 'INVALID_STATE_TRANSITION', 'Terms can only be confirmed after the creator accepts, and before production starts.');
    }

    // Check licensing conflicts
    if (engagement.licensingStatus === 'MISMATCH' && !body.overrideHumanReview) {
      return NextResponse.json({
        success: false,
        error: {
          code: 'LICENSING_MISMATCH_BLOCKER',
          message: 'Cannot confirm agreement while licensing status is MISMATCH. Unresolved territory, duration, or commercial use conflicts exist.',
        }
      }, { status: 409 });
    }

    const agreedTerms: AgreedEngagementTerms = {
      // The creator accepted this budget and revision limit, so the brand cannot change them here.
      confirmedBudget: engagement.proposedBudget,
      confirmedDeadline: body.confirmedDeadline || '72 Hours',
      maxRevisionRounds: engagement.maxRevisions || 2,
      licensingTerms: body.licensingTerms || {
        commercialScope: 'Full Buyout',
        territory: 'Worldwide',
        durationMonths: 12,
        channels: ['Paid Advertising', 'Organic Social', 'Digital / Web'],
        exclusivity: 'Category Exclusive',
        derivativeRights: true,
      },
      scopeSummary: body.scopeSummary || `Commission agreement for "${engagement.projectTitle}"`,
      confirmedByBrandAt: new Date().toISOString(),
    };

    const updated = await updateEngagement(id, {
      agreedTerms,
      licensingStatus: 'COMPATIBLE',
      status: 'AGREEMENT_CONFIRMED',
      proposedBudget: agreedTerms.confirmedBudget,
    });

    // Auto-advance to IN_PRODUCTION once agreement is confirmed
    const inProduction = await updateEngagement(id, {
      status: 'IN_PRODUCTION',
    });

    await recordAudit(
      'AGREEMENT_CONFIRMED',
      user.id,
      user.name,
      'brand',
      {
        confirmedBudget: agreedTerms.confirmedBudget,
        confirmedDeadline: agreedTerms.confirmedDeadline,
        maxRevisionRounds: agreedTerms.maxRevisionRounds,
        licensingTerms: agreedTerms.licensingTerms,
      },
      id,
      engagement.briefId
    );

    return NextResponse.json({
      success: true,
      engagement: inProduction,
      message: 'Scope and licensing terms successfully confirmed. Engagement is now IN_PRODUCTION.',
    });

  } catch (err: any) {
    return NextResponse.json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message }
    }, { status: 500 });
  }
}
