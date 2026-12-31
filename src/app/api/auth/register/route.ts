import { NextRequest, NextResponse } from 'next/server';
import { registerUser, normalizeEmail } from '@/lib/userStore';
import { verifyFirebaseIdToken } from '@/lib/firebaseToken';
import { signedInResponse } from '@/lib/signedInResponse';

export async function POST(req: NextRequest) {
  try {
    const { idToken, ...params } = await req.json();

    // A Firebase user ID is only used once Firebase itself vouches for it.
    let trustedId: string | undefined;
    if (idToken) {
      const identity = await verifyFirebaseIdToken(idToken);
      if (!identity || identity.email !== normalizeEmail(String(params.email ?? ''))) {
        return NextResponse.json({ error: 'That sign-up could not be verified. Please try again.' }, { status: 401 });
      }
      trustedId = identity.uid;
    }

    const result = await registerUser(params, { id: trustedId });
    if (!result.success) {
      const status = result.error?.includes('already exists') ? 409 : 400;
      return NextResponse.json({ error: result.error }, { status });
    }
    return signedInResponse(result, `Account created as ${result.user?.role}.`);
  } catch (err) {
    console.error('Error in auth register API:', err);
    return NextResponse.json({ error: 'Could not create your account. Please try again.' }, { status: 500 });
  }
}
