import { NextRequest, NextResponse } from 'next/server';
import { generateText } from '@/lib/ai/provider';
import { aiOptionsFor } from '@/lib/ai/callerKeys';
import { apiError, getAuthenticatedUser } from '@/lib/serverAuth';

const MAX_QUESTION_LENGTH = 1000;

const ABOUT_THE_SITE = `You are the help assistant inside GenCraft, a marketplace where brands find AI video and image creators.
Answer the question below in at most 120 words, in plain language. Only describe these features:
- Discover: search creators by field, style or tool, filter them, save them to a shortlist.
- Post a Brief: write a campaign brief by hand or have AI Assist draft it, then publish it or send it to one creator.
- Match: rank creators against a brief, with the reasons for each score.
- Workspace: a brand and a creator agree on scope, exchange draft versions, leave timed feedback and approve delivery.
- Creator Studio: creators edit their profile and portfolio.
Milestones are tracked, but the site does not process payments. If you do not know, say so.`;

export async function POST(req: NextRequest) {
  try {
    const { message, geminiApiKey, groqApiKey } = await req.json();
    if (typeof message !== 'string' || !message.trim()) {
      return apiError(400, 'VALIDATION_ERROR', 'Type a question first.');
    }

    const user = await getAuthenticatedUser(req);
    const { text, provider } = await generateText(
      `${ABOUT_THE_SITE}\n\nQuestion: ${message.trim().slice(0, MAX_QUESTION_LENGTH)}`,
      aiOptionsFor(user, { geminiApiKey, groqApiKey })
    );

    // The built-in engine cannot hold a conversation, so the page shows its own written help instead.
    const answered = provider === 'groq' || provider === 'gemini';
    return NextResponse.json({ success: true, reply: answered ? text : null, provider });
  } catch (err) {
    console.error('Error in assistant API:', err);
    return apiError(500, 'INTERNAL_ERROR', 'The assistant is not available right now.');
  }
}
