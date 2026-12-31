import crypto from 'crypto';
import type { NextResponse } from 'next/server';
import { connectToDatabase } from './mongodb';
import { SessionModel } from './models/Session';
import { sharedMap } from './sharedMemory';

export const SESSION_COOKIE = 'gencraft_session';
export const SESSION_SECONDS = 60 * 60 * 24 * 7;

interface StoredSession {
  userId: string;
  expiresAt: number;
}

// Used on its own when MongoDB is offline. Only hashes are kept, so a leaked copy cannot sign anyone in.
const memorySessions = sharedMap<string, StoredSession>('sessions');

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function dropExpired(now: number): void {
  memorySessions.forEach((session, key) => {
    if (session.expiresAt <= now) memorySessions.delete(key);
  });
}

export async function createSession(userId: string): Promise<string> {
  const token = `gencraft_sess_${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = hashToken(token);
  const expiresAt = Date.now() + SESSION_SECONDS * 1000;

  dropExpired(Date.now());
  memorySessions.set(tokenHash, { userId, expiresAt });

  if (await connectToDatabase()) {
    try {
      await SessionModel.create({ tokenHash, userId, expiresAt: new Date(expiresAt) });
    } catch (err) {
      console.warn('Session kept in memory only; saving it to MongoDB failed:', err);
    }
  }
  return token;
}

export async function getSessionUserId(token: string): Promise<string | undefined> {
  if (!token) return undefined;
  const tokenHash = hashToken(token);

  // When MongoDB is up it decides, so signing out on one server signs out on all of them.
  if (await connectToDatabase()) {
    try {
      const session = await SessionModel.findOne({ tokenHash }).lean();
      if (session) return session.expiresAt.getTime() > Date.now() ? session.userId : undefined;
      return undefined;
    } catch (err) {
      console.warn('Session lookup fell back to memory:', err);
    }
  }

  const session = memorySessions.get(tokenHash);
  if (!session) return undefined;
  if (session.expiresAt <= Date.now()) {
    memorySessions.delete(tokenHash);
    return undefined;
  }
  return session.userId;
}

export async function endSession(token: string): Promise<void> {
  const tokenHash = hashToken(token);
  memorySessions.delete(tokenHash);
  if (await connectToDatabase()) {
    await SessionModel.deleteOne({ tokenHash });
  }
}

export function setSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_SECONDS,
  });
}
