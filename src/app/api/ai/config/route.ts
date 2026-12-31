import { NextRequest, NextResponse } from 'next/server';
import { saveBrandAiKeys, getBrandAiKeys, maskApiKey } from '@/lib/aiConfigStore';
import { isDemoAccount } from '@/lib/demoAccounts';
import { getAuthenticatedUser } from '@/lib/serverAuth';
import { UserAccount } from '@/types';

/** Brands manage their own keys and only their own: the brand comes from the session, never the request. */
async function requireBrand(req: NextRequest): Promise<{ brand: UserAccount } | { denied: NextResponse }> {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return { denied: NextResponse.json({ error: 'Please sign in to continue.' }, { status: 401 }) };
  }
  if (user.role !== 'brand') {
    return {
      denied: NextResponse.json({ error: 'Forbidden: AI settings are for brand accounts only.' }, { status: 403 }),
    };
  }
  return { brand: user };
}

function describeKeys(brandId: string) {
  const keys = getBrandAiKeys(brandId);
  return {
    brandId,
    // Says whether the site has its own key, without showing any part of it.
    groqConfigured: Boolean(keys?.groqKey || process.env.GROQ_API_KEY),
    geminiConfigured: Boolean(keys?.geminiKey || process.env.GOOGLE_GEMINI_API_KEY),
    groqMasked: maskApiKey(keys?.groqKey),
    geminiMasked: maskApiKey(keys?.geminiKey),
  };
}

export async function GET(req: NextRequest) {
  const caller = await requireBrand(req);
  if ('denied' in caller) return caller.denied;
  return NextResponse.json({ success: true, ...describeKeys(caller.brand.id) });
}

export async function POST(req: NextRequest) {
  const caller = await requireBrand(req);
  if ('denied' in caller) return caller.denied;
  if (isDemoAccount(caller.brand.id)) {
    return NextResponse.json(
      { error: 'The demo account is shared, so it cannot store keys. Create your own account to save them.' },
      { status: 403 }
    );
  }

  try {
    const { groqKey, geminiKey } = await req.json();
    if (typeof groqKey === 'string' && groqKey.trim() && !groqKey.trim().startsWith('gsk_')) {
      return NextResponse.json(
        { error: 'Invalid Groq API Key format. Valid keys begin with "gsk_".' },
        { status: 400 }
      );
    }
    if (typeof geminiKey === 'string' && geminiKey.trim() && !geminiKey.trim().startsWith('AIzaSy')) {
      return NextResponse.json(
        { error: 'Invalid Google Gemini API Key format. Valid keys begin with "AIzaSy".' },
        { status: 400 }
      );
    }

    // An empty box means "leave it as it is", because saved keys are never sent back to fill it in.
    saveBrandAiKeys(caller.brand.id, groqKey?.trim() || undefined, geminiKey?.trim() || undefined);
    return NextResponse.json({ success: true, message: 'AI keys saved.', ...describeKeys(caller.brand.id) });
  } catch (err) {
    console.error('Error saving AI configuration:', err);
    return NextResponse.json({ error: 'Failed to save AI configuration' }, { status: 500 });
  }
}
