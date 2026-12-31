import { getEffectiveAiKeys } from '../aiConfigStore';
import { UserAccount } from '../../types';
import type { ProviderOptions } from './provider';

/**
 * Chooses whose AI keys pay for a request: the ones sent with it, then the signed-in brand's saved
 * keys, then the site's own. Visitors who are not signed in get the built-in engine, so strangers
 * cannot run up the site owner's bill.
 */
export function aiOptionsFor(
  user: UserAccount | null,
  sent: { groqApiKey?: string; geminiApiKey?: string; provider?: ProviderOptions['provider'] }
): ProviderOptions {
  if (sent.groqApiKey || sent.geminiApiKey) {
    return {
      groqApiKey: sent.groqApiKey,
      geminiApiKey: sent.geminiApiKey,
      provider: sent.groqApiKey && sent.geminiApiKey ? sent.provider || 'auto' : sent.groqApiKey ? 'groq' : 'gemini',
    };
  }
  if (!user) return { provider: 'fallback' };

  const { groqKey, geminiKey } = getEffectiveAiKeys(user.role === 'brand' ? user.id : undefined);
  return { groqApiKey: groqKey, geminiApiKey: geminiKey, provider: sent.provider || 'auto' };
}
