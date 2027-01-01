// Run with: npm run test:rules (needs Java for the Firestore emulator)
import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

let env, visitor, brand, creator, stranger;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-creatormatch',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
  visitor = env.unauthenticatedContext().firestore();
  brand = env.authenticatedContext('brand1').firestore();
  creator = env.authenticatedContext('creator1').firestore();
  stranger = env.authenticatedContext('stranger').firestore();

  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/brand1'), { email: 'brand@example.com', role: 'brand' });
    await setDoc(doc(db, 'brandProfiles/brand1'), { email: 'brand@example.com' });
    await setDoc(doc(db, 'creators/creator1'), { name: 'Creator', isVerified: false });
    await setDoc(doc(db, 'creators/creator-verified'), { name: 'Verified', isVerified: true });
    await setDoc(doc(db, 'portfolios/p1'), { creatorId: 'creator1' });
    await setDoc(doc(db, 'briefs/open'), { brandId: 'brand1', title: 'Open brief' });
    await setDoc(doc(db, 'briefs/private'), { brandId: 'brand1', visibility: 'private', assignedCreatorId: 'creator1' });
    await setDoc(doc(db, 'matches/m1'), { score: 1 });
    await setDoc(doc(db, 'engagements/e1'), { brandId: 'brand1', creatorId: 'creator1', status: 'proposed' });
  });
});

after(() => env?.cleanup());

test('a user record can be read only by its owner', async () => {
  await assertSucceeds(getDoc(doc(brand, 'users/brand1')));
  for (const db of [visitor, creator, stranger]) {
    await assertFails(getDoc(doc(db, 'users/brand1')));
    await assertFails(getDocs(collection(db, 'users')));
    await assertFails(getDoc(doc(db, 'brandProfiles/brand1')));
  }
});

test('signing up saves the records the site writes', async () => {
  const db = env.authenticatedContext('new1').firestore();
  const merge = { merge: true };
  await assertSucceeds(getDoc(doc(db, 'users/new1')));
  await assertSucceeds(setDoc(doc(db, 'users/new1'), { email: 'new@example.com', role: 'creator' }, merge));
  await assertSucceeds(setDoc(doc(db, 'brandProfiles/new1'), { email: 'new@example.com' }, merge));
  await assertSucceeds(setDoc(doc(db, 'creatorProfiles/new1'), { uid: 'new1', isVerified: false }, merge));
  await assertSucceeds(setDoc(doc(db, 'creators/new1'), { name: 'New', isVerified: false }, merge));
  await assertSucceeds(setDoc(doc(db, 'creators/creator-new1'), { name: 'New', isVerified: false }, merge));
});

test('nobody can write as someone else or verify themselves', async () => {
  await assertFails(setDoc(doc(stranger, 'users/brand1'), { role: 'creator' }));
  await assertFails(updateDoc(doc(stranger, 'creators/creator1'), { name: 'Hijacked' }));
  await assertFails(updateDoc(doc(creator, 'creators/creator1'), { isVerified: true }));
  await assertFails(setDoc(doc(stranger, 'users/stranger'), { isVerified: true }));
  await assertSucceeds(updateDoc(doc(creator, 'creators/creator1'), { name: 'Renamed' }));
  const verified = env.authenticatedContext('verified').firestore();
  await assertSucceeds(updateDoc(doc(verified, 'creators/creator-verified'), { name: 'Still verified' }));
});

test('visitors can browse creators, portfolios and public briefs', async () => {
  await assertSucceeds(getDocs(collection(visitor, 'creators')));
  await assertSucceeds(getDoc(doc(visitor, 'portfolios/p1')));
  await assertSucceeds(getDoc(doc(visitor, 'briefs/open')));
});

test('a private brief is for its brand and the assigned creator', async () => {
  await assertSucceeds(getDoc(doc(brand, 'briefs/private')));
  await assertSucceeds(getDoc(doc(creator, 'briefs/private')));
  await assertFails(getDoc(doc(visitor, 'briefs/private')));
  await assertFails(getDoc(doc(stranger, 'briefs/private')));
});

test('brands manage only their own briefs', async () => {
  await assertSucceeds(setDoc(doc(brand, 'briefs/new'), { brandId: 'brand1' }));
  await assertFails(setDoc(doc(stranger, 'briefs/fake'), { brandId: 'brand1' }));
  await assertFails(updateDoc(doc(brand, 'briefs/new'), { brandId: 'stranger' }));
  await assertFails(deleteDoc(doc(stranger, 'briefs/open')));
});

test('creators manage only their own portfolio', async () => {
  await assertSucceeds(setDoc(doc(creator, 'portfolios/p2'), { creatorId: 'creator1' }));
  await assertFails(setDoc(doc(stranger, 'portfolios/p3'), { creatorId: 'creator1' }));
  await assertFails(deleteDoc(doc(stranger, 'portfolios/p1')));
});

test('matches and engagement changes go through the server', async () => {
  await assertFails(getDoc(doc(visitor, 'matches/m1')));
  // The answer used to check from outside which rules are live
  await assertFails(getDoc(doc(visitor, 'matches/does-not-exist')));
  await assertSucceeds(getDoc(doc(creator, 'engagements/e1')));
  await assertFails(getDoc(doc(stranger, 'engagements/e1')));
  await assertFails(updateDoc(doc(creator, 'engagements/e1'), { status: 'approved' }));
});
