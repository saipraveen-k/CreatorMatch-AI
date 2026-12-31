import { NextRequest, NextResponse } from 'next/server';
import { generateStructuredBrief } from '@/lib/ai/provider';
import { aiOptionsFor } from '@/lib/ai/callerKeys';
import { apiError, getAuthenticatedUser } from '@/lib/serverAuth';

export async function POST(req: NextRequest) {
  try {
    const { prompt, groqApiKey, geminiApiKey, provider } = await req.json();
    if (!prompt || typeof prompt !== 'string' || prompt.trim() === '') {
      return apiError(400, 'VALIDATION_ERROR', 'A non-empty prompt string is required.');
    }

    const user = await getAuthenticatedUser(req);
    const result = await generateStructuredBrief({
      prompt: prompt.trim(),
      ...aiOptionsFor(user, { groqApiKey, geminiApiKey, provider }),
    });

    return NextResponse.json({ success: true, provider: result.provider, brief: result.brief });
  } catch (err) {
    console.error('Error in AI brief generation API:', err);
    return apiError(500, 'INTERNAL_ERROR', 'Something went wrong while writing the brief. Please try again.');
  }
}
