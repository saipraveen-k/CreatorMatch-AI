import crypto from 'crypto';

const SCRYPT_PREFIX = 'scrypt$';
const KEY_LENGTH = 64;

export function generateSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

/** Slow, salted hash. The prefix tells it apart from the single-round hashes used before. */
export function hashPassword(password: string, salt: string): string {
  return SCRYPT_PREFIX + crypto.scryptSync(password, salt, KEY_LENGTH).toString('hex');
}

/** The format accounts were stored in before scrypt. Kept only so those people can still sign in once. */
function legacyHash(password: string, salt: string): string {
  return crypto.createHmac('sha256', salt).update(password).digest('hex');
}

export function verifyPassword(
  password: string,
  salt: string,
  storedHash: string
): { valid: boolean; needsUpgrade: boolean } {
  const isLegacy = !storedHash.startsWith(SCRYPT_PREFIX);
  const computed = Buffer.from(isLegacy ? legacyHash(password, salt) : hashPassword(password, salt));
  const stored = Buffer.from(storedHash);
  const valid = computed.length === stored.length && crypto.timingSafeEqual(computed, stored);
  return { valid, needsUpgrade: valid && isLegacy };
}
