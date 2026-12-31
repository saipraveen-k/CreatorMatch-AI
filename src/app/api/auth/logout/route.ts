import { NextRequest, NextResponse } from 'next/server';
import { endSession, SESSION_COOKIE } from '@/lib/sessionStore';

export async function POST(req: NextRequest) {
  const response = NextResponse.json({ success: true, message: 'Logged out successfully.' });
  response.cookies.delete(SESSION_COOKIE);

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) {
    try {
      await endSession(token);
    } catch (err) {
      console.error('Could not end the session in the database:', err);
    }
  }
  return response;
}
