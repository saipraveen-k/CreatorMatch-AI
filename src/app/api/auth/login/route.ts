import { NextRequest, NextResponse } from 'next/server';
import { loginUser } from '@/lib/userStore';
import { signedInResponse } from '@/lib/signedInResponse';

export async function POST(req: NextRequest) {
  try {
    const { email, password } = await req.json();
    const result = await loginUser(email, password);
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 401 });
    }
    return signedInResponse(result, `Welcome back, ${result.user?.name}!`);
  } catch (err) {
    console.error('Error in auth login API:', err);
    return NextResponse.json({ error: 'Could not sign you in. Please try again.' }, { status: 500 });
  }
}
