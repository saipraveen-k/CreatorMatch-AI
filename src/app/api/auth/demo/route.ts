import { NextRequest, NextResponse } from 'next/server';
import { loginDemo } from '@/lib/userStore';
import { signedInResponse } from '@/lib/signedInResponse';

/** Opens one of the two shared sample accounts. */
export async function POST(req: NextRequest) {
  try {
    const { role } = await req.json();
    const result = await loginDemo(role);
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 403 });
    }
    return signedInResponse(result, `Signed in to the ${role} demo.`);
  } catch (err) {
    console.error('Error in demo sign-in API:', err);
    return NextResponse.json({ error: 'Could not open the demo. Please try again.' }, { status: 500 });
  }
}
