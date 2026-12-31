import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export interface FirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

const googleKeys = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

/**
 * Checks a Firebase ID token against Google's public keys and returns who it belongs to.
 * The browser cannot be trusted to say which Firebase user it is; this token can.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  keys: JWTVerifyGetKey = googleKeys
): Promise<FirebaseIdentity | null> {
  if (!idToken || typeof idToken !== 'string' || !projectId) return null;
  try {
    const { payload } = await jwtVerify(idToken, keys, {
      algorithms: ['RS256'],
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    });
    if (!payload.sub || typeof payload.email !== 'string') return null;
    return {
      uid: payload.sub,
      email: payload.email.trim().toLowerCase(),
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === 'string' ? payload.name : undefined,
      picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    };
  } catch {
    return null;
  }
}
