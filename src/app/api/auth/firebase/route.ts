import { NextRequest, NextResponse } from 'next/server';
import { verifyFirebaseIdToken } from '@/lib/firebaseToken';
import { loginWithFirebase } from '@/lib/userStore';
import { signedInResponse } from '@/lib/signedInResponse';

/** Turns a Firebase sign-in (Google or email) into a session here, after checking its ID token. */
export async function POST(req: NextRequest) {
  try {
    const { idToken, role, name, companyName, specialization } = await req.json();
    const identity = await verifyFirebaseIdToken(idToken);
    if (!identity) {
      return NextResponse.json({ error: 'That sign-in could not be verified. Please try again.' }, { status: 401 });
    }

    const result = await loginWithFirebase(identity, { role, name, companyName, specialization });
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 409 });
    }
    return signedInResponse(result, `Welcome, ${result.user?.name}!`);
  } catch (err) {
    console.error('Error in Firebase sign-in API:', err);
    return NextResponse.json({ error: 'Could not sign you in. Please try again.' }, { status: 500 });
  }
}
