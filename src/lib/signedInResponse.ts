import { NextResponse } from 'next/server';
import { setSessionCookie } from './sessionStore';
import type { AuthResult } from './userStore';

export function signedInResponse(result: AuthResult, message: string): NextResponse {
  const response = NextResponse.json({ success: true, user: result.user, token: result.token, message });
  if (result.token) setSessionCookie(response, result.token);
  return response;
}
