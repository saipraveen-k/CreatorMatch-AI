import { UserAccount, UserRole } from '../types';

/** The two sample accounts anyone can open with one click. They are shared, so they hold sample data only. */
export const DEMO_ACCOUNTS: Record<'brand' | 'creator', UserAccount & { isVerified: boolean }> = {
  brand: {
    id: 'user-brand-kaveri',
    name: 'Kaveri Creative Studios',
    email: 'campaigns@kaveristudios.in',
    role: 'brand',
    avatar: 'https://api.dicebear.com/7.x/identicon/svg?seed=KaveriStudios',
    handle: '@kaveri_studios',
    companyName: 'Kaveri Creative Studios (Bengaluru & Delhi)',
    isVerified: true,
  },
  creator: {
    id: 'creator-1',
    name: 'Karthik Subramanian',
    email: 'karthik@karthiksubramanian.ai',
    role: 'creator',
    avatar:
      'https://api.dicebear.com/7.x/avataaars/svg?seed=KarthikSubramanian&gender=male&hairColor=000000&facialHairProbability=60&accessoriesProbability=20',
    handle: '@karthik_director.ai',
    specialization: 'AI Filmmaker & Commercial Director',
    hourlyRate: 12500,
    location: 'Bengaluru, Karnataka',
    tools: ['Veo', 'Kling', 'Sora', 'ElevenLabs'],
    isVerified: true,
  },
};

/** On while developing. A live site has to ask for them with NEXT_PUBLIC_DEMO_ACCOUNTS=true. */
export function demoAccountsEnabled(): boolean {
  const setting = process.env.NEXT_PUBLIC_DEMO_ACCOUNTS;
  return setting ? setting === 'true' : process.env.NODE_ENV !== 'production';
}

export function isDemoAccount(userId: string | undefined): boolean {
  return userId === DEMO_ACCOUNTS.brand.id || userId === DEMO_ACCOUNTS.creator.id;
}

export function demoAccountFor(role: UserRole): UserAccount | undefined {
  return role === 'brand' || role === 'creator' ? DEMO_ACCOUNTS[role] : undefined;
}
