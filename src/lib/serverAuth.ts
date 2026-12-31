import { NextRequest, NextResponse } from 'next/server';
import { getUserByIdAsync } from './userStore';
import { getSessionUserId, SESSION_COOKIE } from './sessionStore';
import { getEngagementById } from './engagementStore';
import { EngagementRecord, UserAccount, UserRole } from '../types';

export function apiError(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ success: false, error: { code, message } }, { status });
}

/**
 * Works out who is calling from their session, and from nothing else. IDs, names and roles sent
 * in headers, query strings or request bodies are never proof of identity.
 */
export async function getAuthenticatedUser(req: NextRequest): Promise<UserAccount | null> {
  const authHeader = req.headers.get('authorization');
  const token =
    req.cookies.get(SESSION_COOKIE)?.value ||
    (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '');
  if (!token) return null;

  try {
    const userId = await getSessionUserId(token);
    return userId ? (await getUserByIdAsync(userId)) ?? null : null;
  } catch (err) {
    console.warn('Could not read the session:', err);
    return null;
  }
}

/** Returns the signed-in user, or the response to send back when there is none or the role is wrong. */
export async function requireUser(
  req: NextRequest,
  role?: UserRole
): Promise<{ user: UserAccount; denied?: undefined } | { user?: undefined; denied: NextResponse }> {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return { denied: apiError(401, 'UNAUTHORIZED', 'Please sign in to continue.') };
  }
  if (role && user.role !== role) {
    return { denied: apiError(403, 'FORBIDDEN', `Only ${role} accounts can do this.`) };
  }
  return { user };
}

type Participant =
  | { user: UserAccount; engagement: EngagementRecord; side: 'brand' | 'creator'; denied?: undefined }
  | { user?: undefined; engagement?: undefined; side?: undefined; denied: NextResponse };

/** Lets through only the brand and the creator who are part of this engagement. */
export async function requireParticipant(
  req: NextRequest,
  engagementId: string,
  side?: 'brand' | 'creator'
): Promise<Participant> {
  const { user, denied } = await requireUser(req);
  if (denied) return { denied };

  const engagement = await getEngagementById(engagementId);
  if (!engagement) {
    return { denied: apiError(404, 'NOT_FOUND', `Engagement with ID "${engagementId}" was not found.`) };
  }

  const actualSide =
    engagement.brandId === user.id ? 'brand' : engagement.creatorId === user.id ? 'creator' : null;
  if (!actualSide) {
    return { denied: apiError(403, 'FORBIDDEN', 'You are not part of this engagement.') };
  }
  if (side && side !== actualSide) {
    return { denied: apiError(403, 'FORBIDDEN', `Only the ${side} on this engagement can do this.`) };
  }
  return { user, engagement, side: actualSide };
}

/** Lets a creator change their own profile and portfolio, and nobody else's. */
export async function verifyCreatorOwnership(
  req: NextRequest,
  targetCreatorId: string
): Promise<{ authorized: boolean; user?: UserAccount; error?: string }> {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return { authorized: false, error: 'Please sign in to continue.' };
  }
  if (user.role !== 'creator' || user.id !== targetCreatorId) {
    return { authorized: false, user, error: 'You can only change your own creator profile.' };
  }
  return { authorized: true, user };
}
