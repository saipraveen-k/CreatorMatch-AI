import { NextRequest, NextResponse } from 'next/server';
import { getAuditLogs } from '@/lib/engagementStore';
import { apiError, requireParticipant } from '@/lib/serverAuth';

/** The history of one engagement, for the brand and creator in it. */
export async function GET(req: NextRequest) {
  const engagementId = new URL(req.url).searchParams.get('engagementId');
  if (!engagementId) {
    return apiError(400, 'VALIDATION_ERROR', 'engagementId is required.');
  }
  const { denied } = await requireParticipant(req, engagementId);
  if (denied) return denied;

  try {
    const logs = await getAuditLogs(engagementId);
    return NextResponse.json({ success: true, count: logs.length, auditLogs: logs });
  } catch (err) {
    console.error('Error reading the audit log:', err);
    return apiError(500, 'INTERNAL_ERROR', 'Failed to read the history.');
  }
}
