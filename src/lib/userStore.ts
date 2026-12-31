import crypto from 'crypto';
import { connectToDatabase } from './mongodb';
import { UserModel } from './models/User';
import { CreatorModel } from './models/Creator';
import { DEMO_ACCOUNTS, demoAccountFor, demoAccountsEnabled } from './demoAccounts';
import type { FirebaseIdentity } from './firebaseToken';
import { generateSalt, hashPassword, verifyPassword } from './passwords';
import { createSession } from './sessionStore';
import { sharedMap } from './sharedMemory';
import { UserAccount, UserRole } from '../types';

export interface AuthResult {
  success: boolean;
  user?: UserAccount;
  token?: string;
  error?: string;
}

interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  salt: string;
  role: UserRole;
  avatar?: string;
  handle?: string;
  companyName?: string;
  specialization?: string;
  location?: string;
  tools?: string[];
  hourlyRate?: number;
  bio?: string;
  isVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

// Accounts read from MongoDB, or the only copy of them when it is offline
const memoryUsers = sharedMap<string, StoredUser>('users');

// Normalize email
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// RFC-compliant email format check
export function isValidEmailFormat(email: string): boolean {
  const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;
  return emailRegex.test(email.trim());
}

// Password strength policy
export function validatePasswordPolicy(password: string): { valid: boolean; reason?: string } {
  if (!password || password.length < 8) {
    return { valid: false, reason: 'Password must be at least 8 characters long.' };
  }
  return { valid: true };
}

// The sample accounts get a password nobody knows, so the demo buttons are the only way into them.
function ensureSeedUsers() {
  if (!demoAccountsEnabled()) return;
  for (const account of Object.values(DEMO_ACCOUNTS)) {
    if (memoryUsers.has(account.email)) continue;
    const salt = generateSalt();
    const now = new Date().toISOString();
    memoryUsers.set(account.email, {
      ...account,
      passwordHash: hashPassword(crypto.randomBytes(32).toString('hex'), salt),
      salt,
      createdAt: now,
      updatedAt: now,
    });
  }
}

function toAccount(stored: StoredUser): UserAccount {
  return {
    id: stored.id,
    name: stored.name,
    email: stored.email,
    role: stored.role,
    avatar: stored.avatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(stored.name)}`,
    handle: stored.handle || `@${stored.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
    companyName: stored.companyName,
    specialization: stored.specialization,
    location: stored.location,
    tools: stored.tools,
    hourlyRate: stored.hourlyRate,
    bio: stored.bio,
    isVerified: stored.isVerified,
  };
}

function fromDatabase(dbUser: any): StoredUser {
  const time = (value: any) => (value ? new Date(value) : new Date()).toISOString();
  return {
    id: dbUser.id,
    name: dbUser.name,
    email: dbUser.email,
    passwordHash: dbUser.passwordHash,
    salt: dbUser.salt,
    role: dbUser.role,
    avatar: dbUser.avatar,
    handle: dbUser.handle,
    companyName: dbUser.companyName,
    specialization: dbUser.specialization,
    location: dbUser.location,
    tools: dbUser.tools,
    hourlyRate: dbUser.hourlyRate,
    bio: dbUser.bio,
    isVerified: dbUser.isVerified,
    createdAt: time(dbUser.createdAt),
    updatedAt: time(dbUser.updatedAt),
  };
}

async function findByEmail(email: string): Promise<StoredUser | undefined> {
  ensureSeedUsers();
  const cached = memoryUsers.get(email);
  if (cached) return cached;
  try {
    if (await connectToDatabase()) {
      const dbUser = await UserModel.findOne({ email }).lean();
      if (dbUser) {
        const stored = fromDatabase(dbUser);
        memoryUsers.set(email, stored);
        return stored;
      }
    }
  } catch (err) {
    console.warn('MongoDB user lookup fell back to memory:', err);
  }
  return undefined;
}

// Register a new user. `trusted.id` is only for an ID the server has checked itself (a verified
// Firebase user). It is kept apart from `params`, which comes straight from the request.
export async function registerUser(params: {
  name: string;
  email: string;
  password: string;
  confirmPassword?: string;
  role: UserRole;
  avatar?: string;
  handle?: string;
  companyName?: string;
  specialization?: string;
  location?: string;
  tools?: string[];
  hourlyRate?: number;
  bio?: string;
}, trusted: { id?: string } = {}): Promise<AuthResult> {

  const { name, email, password, confirmPassword, role } = params;

  // 1. Validation
  if (!name || !name.trim()) {
    return { success: false, error: 'Name is required.' };
  }

  if (!email || !isValidEmailFormat(email)) {
    return { success: false, error: 'A valid email address is required.' };
  }

  if (role !== 'creator' && role !== 'brand') {
    return { success: false, error: 'Invalid account role. Allowed registration roles are "creator" or "brand".' };
  }

  const passCheck = validatePasswordPolicy(password);
  if (!passCheck.valid) {
    return { success: false, error: passCheck.reason };
  }

  if (confirmPassword !== undefined && password !== confirmPassword) {
    return { success: false, error: 'Passwords do not match. Please verify your password confirmation.' };
  }

  const normEmail = normalizeEmail(email);

  // 2. Duplicate Check
  if (await findByEmail(normEmail)) {
    return { success: false, error: 'An account with this email address already exists.' };
  }

  // 3. Create Account
  const salt = generateSalt();
  // Firebase holds the password of accounts it vouched for, so an old one cannot be used here after a reset.
  const passwordHash = hashPassword(trusted.id ? crypto.randomBytes(32).toString('hex') : password, salt);
  const userId = trusted.id || `user-${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  const defaultAvatar = params.avatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(name)}`;
  const cleanHandle = params.handle?.trim() || `@${name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

  const stored: StoredUser = {
    id: userId,
    name: name.trim(),
    email: normEmail,
    passwordHash,
    salt,
    role,
    avatar: defaultAvatar,
    handle: cleanHandle,
    companyName: role === 'brand' ? (params.companyName || `${name} Studios`) : undefined,
    specialization: role === 'creator' ? (params.specialization || 'Generative AI Creator') : undefined,
    location: params.location || 'India',
    tools: params.tools || (role === 'creator' ? ['Veo', 'Kling', 'Flux.1'] : undefined),
    hourlyRate: params.hourlyRate || (role === 'creator' ? 9500 : undefined),
    bio: params.bio,
    isVerified: false,
    createdAt: now,
    updatedAt: now,
  };

  memoryUsers.set(normEmail, stored);

  // Persist to MongoDB if connected
  try {
    const isConnected = await connectToDatabase();
    if (isConnected) {
      await UserModel.create({
        ...stored,
        createdAt: new Date(now),
        updatedAt: new Date(now),
      });

      if (role === 'creator') {
        await CreatorModel.findOneAndUpdate(
          { id: stored.id },
          {
            id: stored.id,
            name: stored.name,
            handle: stored.handle || `@${stored.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}.ai`,
            avatar: stored.avatar || defaultAvatar,
            specialization: stored.specialization || 'Generative AI Director',
            bio: stored.bio || 'AI Video & Visual Specialist creating commercial content with generative models.',
            location: stored.location || 'Bengaluru, India',
            languages: ['English'],
            skills: ['AI Directing', 'Prompt Engineering'],
            tools: stored.tools || ['Veo', 'Kling'],
            hourlyRate: stored.hourlyRate || 9500,
            avgTurnaround: '48 Hours',
            availability: true,
            availableNow: true,
            isVerified: false,
            rating: 0,
            reviewCount: 0,
            completedProjects: 0,
            portfolio: [],
            isUserCreated: true,
            createdAt: new Date(now),
            updatedAt: new Date(now),
          },
          { upsert: true, returnDocument: 'after' }
        );
      }
    }
  } catch (err) {
    console.warn('MongoDB user/creator create fallback to memory:', err);
  }

  return signIn(stored);
}

async function signIn(stored: StoredUser): Promise<AuthResult> {
  return { success: true, user: toAccount(stored), token: await createSession(stored.id) };
}

const WRONG_CREDENTIALS = 'Invalid email or password. Please check your credentials.';

// Google sign-ins used to be given this prefix plus part of a public ID as their password.
const GUESSABLE_PASSWORD_PREFIX = 'Gencraft_OAuth_';

// Authenticate user with email and password
export async function loginUser(email: string, password: string): Promise<AuthResult> {
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return { success: false, error: 'Email and password are required.' };
  }

  const stored = await findByEmail(normalizeEmail(email));
  if (!stored || password.startsWith(GUESSABLE_PASSWORD_PREFIX)) {
    return { success: false, error: WRONG_CREDENTIALS };
  }

  const { valid, needsUpgrade } = verifyPassword(password, stored.salt, stored.passwordHash);
  if (!valid) return { success: false, error: WRONG_CREDENTIALS };
  if (needsUpgrade) await storeNewHash(stored, password);

  return signIn(stored);
}

async function storeNewHash(stored: StoredUser, password: string): Promise<void> {
  const salt = generateSalt();
  const passwordHash = hashPassword(password, salt);
  try {
    if (await connectToDatabase()) {
      await UserModel.updateOne({ id: stored.id }, { $set: { salt, passwordHash } });
    }
    stored.salt = salt;
    stored.passwordHash = passwordHash;
  } catch (err) {
    console.warn('Could not upgrade the stored password; it will be tried again at the next sign-in:', err);
  }
}

// Open one of the shared sample accounts
export async function loginDemo(role: UserRole): Promise<AuthResult> {
  const account = demoAccountsEnabled() ? demoAccountFor(role) : undefined;
  const stored = account && (await findByEmail(account.email));
  if (!stored) return { success: false, error: 'Demo accounts are turned off on this site.' };
  return signIn(stored);
}

// Sign in someone whose Firebase ID token has been verified, creating their account the first time
export async function loginWithFirebase(
  identity: FirebaseIdentity,
  profile: { role?: UserRole; name?: string; companyName?: string; specialization?: string } = {}
): Promise<AuthResult> {
  const known = await getStoredById(identity.uid);
  if (known) return signIn(known);

  const sameEmail = await findByEmail(identity.email);
  if (sameEmail) {
    // Without a confirmed address, anyone could claim this account by signing up with its email.
    if (identity.emailVerified) return signIn(sameEmail);
    return { success: false, error: 'An account with this email address already exists. Sign in with its password.' };
  }

  return registerUser(
    {
      name: identity.name || profile.name || identity.email.split('@')[0],
      email: identity.email,
      password: crypto.randomBytes(32).toString('hex'),
      role: profile.role || 'creator',
      avatar: identity.picture,
      companyName: profile.companyName,
      specialization: profile.specialization,
    },
    { id: identity.uid }
  );
}

async function getStoredById(id: string): Promise<StoredUser | undefined> {
  ensureSeedUsers();
  for (const stored of Array.from(memoryUsers.values())) {
    if (stored.id === id) return stored;
  }
  try {
    if (await connectToDatabase()) {
      const dbUser = await UserModel.findOne({ id }).lean();
      if (dbUser) {
        const stored = fromDatabase(dbUser);
        memoryUsers.set(stored.email, stored);
        return stored;
      }
    }
  } catch (err) {
    console.warn('MongoDB user lookup fell back to memory:', err);
  }
  return undefined;
}

export async function getUserByIdAsync(id: string): Promise<UserAccount | undefined> {
  const stored = await getStoredById(id);
  return stored && toAccount(stored);
}
