import { NextRequest, NextResponse } from 'next/server';
import {
  getVersions,
  getFeedback,
  getDeliveryChecks,
  getAuditLogs
} from '@/lib/engagementStore';
import { connectToDatabase } from '@/lib/mongodb';
import { BriefModel } from '@/lib/models/Brief';
import { INITIAL_BRIEFS } from '@/data/mockData';
import { requireParticipant } from '@/lib/serverAuth';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { engagement, denied } = await requireParticipant(req, id);
    if (denied) return denied;

    let brief = null;
    if (engagement.briefId) {
      try {
        const conn = await connectToDatabase();
        if (conn) {
          brief = await BriefModel.findOne({ id: engagement.briefId }).lean();
        }
      } catch (e) {}
      if (!brief) {
        brief = INITIAL_BRIEFS.find(b => b.id === engagement.briefId) || null;
      }
    }

    const [versions, feedback, deliveryChecks, auditLogs] = await Promise.all([
      getVersions(id),
      getFeedback(id),
      getDeliveryChecks(id),
      getAuditLogs(id)
    ]);

    return NextResponse.json({
      success: true,
      engagement,
      brief,
      versions,
      feedback,
      deliveryChecks,
      auditLogs
    });

  } catch (err: any) {
    return NextResponse.json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err.message }
    }, { status: 500 });
  }
}
