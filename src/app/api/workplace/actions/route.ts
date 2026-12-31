import { NextRequest, NextResponse } from 'next/server';
import { getPendingActionsForUser } from '@/lib/actionResolver';
import { apiError, requireUser } from '@/lib/serverAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { user, denied } = await requireUser(req);
  if (denied) return denied;

  try {
    const result = await getPendingActionsForUser(user.id, user.role);
    return NextResponse.json({
      success: true,
      count: result.totalPendingCount,
      userId: result.userId,
      role: result.role,
      actions: result.actions,
      timestamp: result.timestamp,
    });
  } catch (error) {
    console.error('Workplace actions resolution error:', error);
    return apiError(500, 'ACTION_RESOLUTION_ERROR', 'Failed to work out your pending actions.');
  }
}
