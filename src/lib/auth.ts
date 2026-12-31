import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  sendPasswordResetEmail, 
  signOut,
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { isFirebaseConfigured } from './firebase/client';
import { UserAccount, UserRole, Creator } from '../types';

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export interface AuthState {
  firebaseUser: FirebaseUser | null;
  userAccount: UserAccount | null;
  loading: boolean;
  error: string | null;
}

/**
 * Normalizes email address
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export interface SignInResult {
  user: UserAccount | null;
  error: string | null;
}

/** Sends a sign-in request to the server, which sets the session cookie and says who we are. */
async function postForUser(path: string, body: Record<string, unknown>): Promise<SignInResult & { status: number }> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok || !data.user) {
      return { user: null, error: data.error || 'Could not sign you in. Please try again.', status: res.status };
    }
    return { user: data.user, error: null, status: res.status };
  } catch {
    return { user: null, error: 'Could not reach the server. Check your connection and try again.', status: 0 };
  }
}

interface NewAccountDetails {
  name?: string;
  role?: UserRole;
  companyName?: string;
  specialization?: string;
}

/**
 * Sign in using Firebase Google Auth Provider
 */
export async function signInWithGoogle(details: NewAccountDetails = {}): Promise<SignInResult> {
  if (!isFirebaseConfigured()) {
    return { user: null, error: 'Google sign-in is not set up on this site yet. Use email and password instead.' };
  }

  try {
    const result = await signInWithPopup(auth, googleProvider);
    const idToken = await result.user.getIdToken();
    return await postForUser('/api/auth/firebase', { idToken, ...details });
  } catch (err: any) {
    console.warn('Google sign-in popup error:', err);
    if (err.code === 'auth/popup-closed-by-user') {
      return { user: null, error: 'Google sign-in window was closed before completion.' };
    }
    if (err.code === 'auth/popup-blocked') {
      return { user: null, error: 'Google sign-in popup was blocked by your browser settings.' };
    }
    return { user: null, error: err.message || 'Failed to sign in with Google.' };
  }
}

/**
 * Create a new account with email and password
 */
export async function signUpWithEmail(
  email: string,
  password: string,
  details: NewAccountDetails & { confirmPassword?: string } = {}
): Promise<SignInResult> {
  const normEmail = normalizeEmail(email);

  // With Firebase set up, it holds the password and the server checks the token it issues.
  let idToken: string | undefined;
  if (isFirebaseConfigured()) {
    try {
      const result = await createUserWithEmailAndPassword(auth, normEmail, password);
      idToken = await result.user.getIdToken();
    } catch (err: any) {
      if (err.code === 'auth/email-already-in-use') {
        return { user: null, error: 'An account with this email address already exists.' };
      }
      if (err.code === 'auth/weak-password') {
        return { user: null, error: 'Choose a stronger password of at least 8 characters.' };
      }
      console.warn('Firebase sign-up unavailable, using this site\'s own accounts:', err.message);
    }
  }

  return postForUser('/api/auth/register', {
    ...details,
    idToken,
    name: details.name || normEmail.split('@')[0],
    email: normEmail,
    password,
    confirmPassword: details.confirmPassword ?? password,
    role: details.role || 'creator',
  });
}

/**
 * Sign in with email and password
 */
export async function signInWithEmail(email: string, password: string): Promise<SignInResult> {
  const normEmail = normalizeEmail(email);

  if (isFirebaseConfigured()) {
    try {
      const result = await signInWithEmailAndPassword(auth, normEmail, password);
      const viaFirebase = await postForUser('/api/auth/firebase', { idToken: await result.user.getIdToken() });
      // 409 means this email belongs to an account made here, so its own password decides below.
      if (viaFirebase.status !== 409) return viaFirebase;
    } catch (err: any) {
      console.warn('Firebase did not sign this account in; trying this site\'s own accounts:', err.code || err.message);
    }
  }

  return postForUser('/api/auth/login', { email: normEmail, password });
}

/** Opens one of the shared sample accounts. */
export function signInToDemo(role: UserRole): Promise<SignInResult> {
  return postForUser('/api/auth/demo', { role });
}

/** Asks the server who is signed in. The browser's own copy is never taken as proof. */
export async function fetchSessionUser(): Promise<UserAccount | null> {
  try {
    const res = await fetch('/api/auth/me');
    if (!res.ok) return null;
    return (await res.json()).user ?? null;
  } catch {
    return null;
  }
}

/**
 * Send password reset email
 */
export async function sendPasswordReset(email: string): Promise<{ success: boolean; message: string }> {
  if (!isFirebaseConfigured()) {
    return { success: false, message: 'Password reset by email is not set up on this site yet.' };
  }

  try {
    const normEmail = normalizeEmail(email);
    await sendPasswordResetEmail(auth, normEmail);
    return { 
      success: true, 
      message: 'If an account exists for this email address, password reset instructions have been sent.' 
    };
  } catch (err: any) {
    console.warn('Password reset error:', err);
    return { 
      success: true, 
      message: 'If an account exists for this email address, password reset instructions have been sent.' 
    };
  }
}

/** Forgets the copy of the user kept in this browser. */
export function clearStoredUser(): void {
  try {
    for (const prefix of ['gencraft', 'createai']) {
      localStorage.removeItem(`${prefix}_is_authenticated`);
      localStorage.removeItem(`${prefix}_current_user`);
    }
  } catch {}
}

/**
 * Sign out current authenticated user
 */
export async function signOutAuthUser(): Promise<void> {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } catch (err) {
    console.warn('Could not reach the server to sign out:', err);
  }
  clearStoredUser();
  if (auth) {
    try {
      await signOut(auth);
    } catch (err) {
      console.warn('Error during signOut:', err);
    }
  }
}

/**
 * Fetch authoritative user profile from Firestore `users/{uid}`
 */
export async function fetchUserProfile(uid: string): Promise<UserAccount | null> {
  if (!db || !isFirebaseConfigured()) return null;
  try {
    const userDocRef = doc(db, 'users', uid);
    const snap = await getDoc(userDocRef);
    if (snap.exists()) {
      return snap.data() as UserAccount;
    }
  } catch (err) {
    console.warn(`Firestore read warning for users/${uid}:`, err);
  }
  return null;
}

/**
 * Save user profile to Firestore `users/{uid}` and role-specific collections
 */
export async function saveUserProfileToFirestore(
  userAccount: UserAccount, 
  creatorProfile?: Creator
): Promise<boolean> {
  if (!db || !isFirebaseConfigured()) return false;

  try {
    const uid = userAccount.id;
    // 1. Save Authoritative User Account to users/{uid}
    const userRef = doc(db, 'users', uid);
    await setDoc(userRef, {
      ...userAccount,
      updatedAt: new Date().toISOString(),
    }, { merge: true });

    // 2. Save Role-Specific Profile
    if (userAccount.role === 'brand') {
      const brandRef = doc(db, 'brandProfiles', uid);
      await setDoc(brandRef, {
        uid,
        companyName: userAccount.companyName || 'Brand Partner',
        contactName: userAccount.name,
        email: userAccount.email,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
    } else if (userAccount.role === 'creator' && creatorProfile) {
      const creatorRef = doc(db, 'creatorProfiles', uid);
      await setDoc(creatorRef, {
        ...creatorProfile,
        uid,
        updatedAt: new Date().toISOString(),
      }, { merge: true });

      // Also ensure creator is saved to main creators collection
      const publicCreatorRef = doc(db, 'creators', creatorProfile.id);
      await setDoc(publicCreatorRef, {
        ...creatorProfile,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
    }

    return true;
  } catch (err) {
    console.warn('Firestore write warning:', err);
    return false;
  }
}

/**
 * Real-time Firebase auth state listener
 */
export function subscribeToAuthState(callback: (firebaseUser: FirebaseUser | null) => void): () => void {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}
