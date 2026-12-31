import { NextRequest } from 'next/server';
import { registerUser } from '../src/lib/userStore';
import { UserAccount, UserRole } from '../src/types';

let counter = 0;

/** Creates an account and signs it in, the way a visitor would. */
export async function signUp(role: UserRole, trustedId?: string): Promise<{ user: UserAccount; token: string }> {
  const name = `Test ${role} ${++counter}`;
  const result = await registerUser(
    { name, email: `${role}.${counter}.${Date.now()}@example.test`, password: 'a-long-test-password', role },
    { id: trustedId }
  );
  if (!result.user || !result.token) throw new Error(result.error || 'Sign-up failed');
  return { user: result.user, token: result.token };
}

/** Builds a request, signed in when a session token is given. */
export function request(
  path: string,
  { method = 'GET', token, body, headers = {} }: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { cookie: `gencraft_session=${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
