import { Creator } from '../types';

const TEXT_FIELDS = ['headline', 'bio', 'specialization', 'location', 'handle', 'coverImage', 'contactEmail'] as const;
const LIST_FIELDS = ['skills', 'tools', 'languages', 'categories', 'preferredProjectTypes', 'productionWorkflows'] as const;
const PLAIN_TEXT_FIELDS = ['pricingModel', 'avgTurnaround', 'experience', 'yearsOfExperience'] as const;

/**
 * Picks out what creators may change about themselves. Ratings, review counts, verification badges
 * and IDs are left out on purpose, so nobody can award them to themselves.
 */
export function pickProfileUpdates(body: Record<string, any>): Partial<Creator> {
  const updates: Record<string, any> = {};

  for (const field of ['name', 'avatar'] as const) {
    if (typeof body[field] === 'string' && body[field].trim()) updates[field] = body[field].trim();
  }
  for (const field of TEXT_FIELDS) {
    if (typeof body[field] === 'string') updates[field] = body[field].trim();
  }
  for (const field of PLAIN_TEXT_FIELDS) {
    if (typeof body[field] === 'string') updates[field] = body[field];
  }
  for (const field of LIST_FIELDS) {
    if (Array.isArray(body[field])) updates[field] = body[field].map((v: any) => String(v).trim()).filter(Boolean);
  }
  for (const field of ['hourlyRate', 'projectRate'] as const) {
    if (typeof body[field] === 'number' && body[field] >= 0) updates[field] = body[field];
  }
  for (const field of ['availableNow', 'availability'] as const) {
    if (typeof body[field] === 'boolean') updates[field] = body[field];
  }
  return updates as Partial<Creator>;
}
