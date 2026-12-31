import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import crypto from 'crypto';
import { request, signUp } from '../helpers';
import { GET as listEngagements, POST as createEngagement } from '../../src/app/api/engagements/route';
import { GET as readEngagement } from '../../src/app/api/engagements/[id]/route';
import { POST as moveEngagement } from '../../src/app/api/engagements/[id]/transition/route';
import { POST as confirmTerms } from '../../src/app/api/engagements/[id]/agreements/route';
import { GET as readVersions, POST as submitVersion } from '../../src/app/api/engagements/[id]/versions/route';
import { GET as readFeedback, POST as leaveFeedback } from '../../src/app/api/engagements/[id]/feedback/route';
import { GET as readHistory } from '../../src/app/api/audit/route';
import { GET as readActions } from '../../src/app/api/workplace/actions/route';
import { GET as listBriefs, POST as createBrief } from '../../src/app/api/briefs/route';
import { PATCH as changeBrief } from '../../src/app/api/briefs/[id]/route';
import { POST as saveCreator } from '../../src/app/api/creators/route';
import { PATCH as changeCreator } from '../../src/app/api/creators/[id]/route';
import { POST as makeShortlist } from '../../src/app/api/agent/shortlist/route';
import { POST as decideShortlist } from '../../src/app/api/agent/shortlist/[id]/action/route';
import { GET as readAiKeys, POST as saveAiKeys } from '../../src/app/api/ai/config/route';
import { POST as askAssistant } from '../../src/app/api/ai/assistant/route';
import { POST as register } from '../../src/app/api/auth/register/route';
import { POST as openDemo } from '../../src/app/api/auth/demo/route';
import { POST as signOut } from '../../src/app/api/auth/logout/route';
import { GET as whoAmI } from '../../src/app/api/auth/me/route';
import { connectToDatabase } from '../../src/lib/mongodb';
import { UserModel } from '../../src/lib/models/User';
import { verifyFirebaseIdToken } from '../../src/lib/firebaseToken';
import { generateSalt, hashPassword, verifyPassword } from '../../src/lib/passwords';
import { loginUser, loginWithFirebase } from '../../src/lib/userStore';

interface TestResult {
  name: string;
  pass: boolean;
  details?: string;
}

const at = (id: string) => ({ params: Promise.resolve({ id }) });

function expectStatus(what: string, response: Response, status: number) {
  if (response.status !== status) throw new Error(`${what}: expected ${status}, got ${response.status}`);
}

function expect(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

export async function runAccessTests(): Promise<{ tests: TestResult[] }> {
  const tests: TestResult[] = [];
  const check = async (name: string, body: () => Promise<void>) => {
    try {
      await body();
      tests.push({ name, pass: true });
    } catch (err: any) {
      tests.push({ name, pass: false, details: err.message });
    }
  };

  const brand = await signUp('brand');
  const rival = await signUp('brand');
  const creator = await signUp('creator');
  const stranger = await signUp('creator');

  const offer = async () => {
    const response = await createEngagement(
      request('/api/engagements', {
        method: 'POST',
        token: brand.token,
        body: { creatorId: creator.user.id, projectTitle: 'Launch film', proposedBudget: '₹50,000' },
      })
    );
    expectStatus('Create an engagement', response, 201);
    return (await response.json()).engagement;
  };
  const move = (id: string, token: string, targetState: string) =>
    moveEngagement(request(`/api/engagements/${id}/transition`, { method: 'POST', token, body: { targetState } }), at(id));

  await check('A user ID in a header or as a token does not sign anyone in', async () => {
    for (const headers of [
      { 'x-user-id': brand.user.id, 'x-user-role': 'brand' },
      { authorization: `Bearer ${brand.user.id}` },
      { cookie: `gencraft_session=${brand.user.id}` },
    ]) {
      expectStatus(JSON.stringify(Object.keys(headers)), await whoAmI(request('/api/auth/me', { headers: headers as any })), 401);
    }
    expectStatus('A real session', await whoAmI(request('/api/auth/me', { token: brand.token })), 200);
  });

  await check('Signing out ends the session on the server', async () => {
    const visitor = await signUp('brand');
    expectStatus('Before', await whoAmI(request('/api/auth/me', { token: visitor.token })), 200);
    await signOut(request('/api/auth/logout', { method: 'POST', token: visitor.token }));
    expectStatus('After', await whoAmI(request('/api/auth/me', { token: visitor.token })), 401);
  });

  await check('Sign-up ignores a chosen ID and a claimed verified badge', async () => {
    const response = await register(
      request('/api/auth/register', {
        method: 'POST',
        body: {
          id: brand.user.id,
          isVerified: true,
          name: 'Impostor',
          email: `impostor.${Date.now()}@example.test`,
          password: 'a-long-test-password',
          role: 'brand',
        },
      })
    );
    expectStatus('Sign-up', response, 200);
    const { user } = await response.json();
    expect(user.id !== brand.user.id, 'The chosen ID was used');
    expect(!user.isVerified, 'The badge was handed out');
  });

  await check('An old password hash still works once and is then replaced', async () => {
    const salt = generateSalt();
    const email = `veteran.${Date.now()}@example.test`;
    const oldHash = crypto.createHmac('sha256', salt).update('an-old-password').digest('hex');
    await connectToDatabase();
    await UserModel.create({
      id: `veteran-${Date.now()}`, name: 'Veteran', email, role: 'brand', salt, passwordHash: oldHash,
      avatar: 'https://example.test/a.png', handle: '@veteran',
    } as any);
    expect(!(await loginUser(email, 'a-wrong-password')).success, 'A wrong password was accepted');
    expect((await loginUser(email, 'an-old-password')).success, 'The old password was refused');
    const saved: any = await UserModel.findOne({ email }).lean();
    expect(saved.passwordHash.startsWith('scrypt$'), 'The weak hash is still stored');
    expect(verifyPassword('an-old-password', saved.salt, saved.passwordHash).valid, 'The new hash does not match');
    expect(hashPassword('x', salt) !== hashPassword('x', generateSalt()), 'The salt has no effect');
  });

  await check('Demo accounts open only when they are switched on, and cannot store keys', async () => {
    const open = (role: string) => openDemo(request('/api/auth/demo', { method: 'POST', body: { role } }));
    process.env.NEXT_PUBLIC_DEMO_ACCOUNTS = 'false';
    expectStatus('Switched off', await open('brand'), 403);
    process.env.NEXT_PUBLIC_DEMO_ACCOUNTS = 'true';
    const response = await open('brand');
    expectStatus('Switched on', response, 200);
    const { token } = await response.json();
    expectStatus(
      'Store a key',
      await saveAiKeys(request('/api/ai/config', { method: 'POST', token, body: { groqKey: 'gsk_example' } })),
      403
    );
    expect(!(await loginUser('campaigns@kaveristudios.in', 'GenCraft@2026')).success, 'The published password still works');
    expectStatus('Unknown role', await open('admin'), 403);
  });

  await check('Firebase tokens count only when Google signed them for this project', async () => {
    const project = 'createai-marketplace';
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const stolen = await generateKeyPair('RS256');
    const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }] });
    const sign = (key: CryptoKey, audience = project, expires = '1h') =>
      new SignJWT({ email: 'Meera@Example.test', email_verified: true, name: 'Meera' })
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setSubject('firebase-meera')
        .setIssuer(`https://securetoken.google.com/${audience}`)
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime(expires)
        .sign(key);

    const good = await verifyFirebaseIdToken(await sign(privateKey), project, keys);
    expect(good?.uid === 'firebase-meera' && good.email === 'meera@example.test', 'A genuine token was refused');
    expect(!(await verifyFirebaseIdToken(await sign(stolen.privateKey), project, keys)), 'A forged signature was accepted');
    expect(!(await verifyFirebaseIdToken(await sign(privateKey, 'another-project'), project, keys)), "Another project's token was accepted");
    expect(!(await verifyFirebaseIdToken(await sign(privateKey, project, '-1h'), project, keys)), 'An expired token was accepted');
  });

  await check('An unconfirmed Firebase email cannot take over an existing account', async () => {
    const identity = { uid: `fb-${Date.now()}`, email: brand.user.email, name: 'Someone else' };
    expect(!(await loginWithFirebase({ ...identity, emailVerified: false })).success, 'The account was taken over');
    const linked = await loginWithFirebase({ ...identity, emailVerified: true });
    expect(linked.user?.id === brand.user.id, 'A confirmed email was not linked to its account');
  });

  await check('Only the brand and creator in an engagement can open it', async () => {
    const { id } = await offer();
    const reads: [string, (token?: string) => Promise<Response>][] = [
      ['Details', (token) => readEngagement(request(`/api/engagements/${id}`, { token }), at(id))],
      ['Versions', (token) => readVersions(request(`/api/engagements/${id}/versions`, { token }), at(id))],
      ['Feedback', (token) => readFeedback(request(`/api/engagements/${id}/feedback`, { token }), at(id))],
      ['History', (token) => readHistory(request(`/api/audit?engagementId=${id}`, { token }))],
    ];
    for (const [what, read] of reads) {
      expectStatus(`${what}, signed out`, await read(), 401);
      expectStatus(`${what}, another creator`, await read(stranger.token), 403);
      expectStatus(`${what}, another brand`, await read(rival.token), 403);
      expectStatus(`${what}, the brand`, await read(brand.token), 200);
      expectStatus(`${what}, the creator`, await read(creator.token), 200);
    }
    expectStatus('The whole history at once', await readHistory(request('/api/audit', { token: brand.token })), 400);
  });

  await check('Engagement and action lists show only your own', async () => {
    const { id } = await offer();
    const list = async (token: string) =>
      (await (await listEngagements(request(`/api/engagements?brandId=${brand.user.id}`, { token }))).json()).engagements;
    expect((await list(brand.token)).some((e: any) => e.id === id), 'The brand cannot see its own engagement');
    expect(!(await list(rival.token)).some((e: any) => e.id === id), "Another brand's engagement was listed");
    expectStatus('Actions, signed out', await readActions(request(`/api/workplace/actions?userId=${brand.user.id}&role=brand`)), 401);
    const other = await readActions(request(`/api/workplace/actions?userId=${brand.user.id}&role=brand`, { token: rival.token }));
    expect((await other.json()).userId === rival.user.id, "Another user's actions were returned");
  });

  await check('Nobody can act as the other side of an engagement', async () => {
    const { id } = await offer();
    expectStatus('Brand accepts for the creator', await move(id, brand.token, 'CREATOR_ACCEPTED'), 409);
    expectStatus('Stranger accepts', await move(id, stranger.token, 'CREATOR_ACCEPTED'), 403);
    const confirm = (token: string) =>
      confirmTerms(
        request(`/api/engagements/${id}/agreements`, { method: 'POST', token, body: { confirmedBudget: '₹1', maxRevisionRounds: 99 } }),
        at(id)
      );
    expectStatus('Terms before the creator accepts', await confirm(brand.token), 409);
    expectStatus('Creator accepts', await move(id, creator.token, 'CREATOR_ACCEPTED'), 200);
    expectStatus('Creator confirms the terms alone', await confirm(creator.token), 403);
    const confirmed = await confirm(brand.token);
    expectStatus('Brand confirms the terms', confirmed, 200);
    expect(!JSON.stringify(await confirmed.json()).includes('₹1"'), 'The accepted budget was changed');

    const draft = { assetUrl: '/uploads/draft.mp4', assetType: 'video', notes: 'First cut' };
    const submit = (token: string) =>
      submitVersion(request(`/api/engagements/${id}/versions`, { method: 'POST', token, body: draft }), at(id));
    expectStatus('Brand uploads a draft', await submit(brand.token), 403);
    const submitted = await submit(creator.token);
    expect(submitted.ok, `Creator uploads a draft: got ${submitted.status} ${JSON.stringify(await submitted.json())}`);

    const { feedback } = await (
      await leaveFeedback(
        request(`/api/engagements/${id}/feedback`, {
          method: 'POST',
          token: creator.token,
          body: { versionId: `ver-${id}-v1`, comment: 'Looks good', authorId: brand.user.id, authorRole: 'brand' },
        }),
        at(id)
      )
    ).json();
    expect(feedback?.authorId === creator.user.id && feedback.authorRole === 'creator', 'Feedback was signed with a false name');
  });

  await check('Brands write and change only their own briefs, and private ones stay private', async () => {
    const body = {
      title: 'Secret launch', description: 'A teaser for an unannounced product.', visibility: 'private',
      assignedCreatorId: creator.user.id, brandId: rival.user.id,
    };
    const create = (token?: string) => createBrief(request('/api/briefs', { method: 'POST', token, body }));
    expectStatus('Signed out', await create(), 401);
    expectStatus('Creator', await create(creator.token), 403);
    const response = await create(brand.token);
    expect(response.ok, `Create a brief: got ${response.status}`);
    const { brief } = await response.json();
    expect(brief.brandId === brand.user.id, 'The brief was filed under another brand');

    const change = (token?: string) =>
      changeBrief(request(`/api/briefs/${brief.id}`, { method: 'PATCH', token, body: { title: 'New', brandId: rival.user.id } }), at(brief.id));
    expectStatus('Change it, signed out', await change(), 401);
    expectStatus('Change it, another brand', await change(rival.token), 403);
    const changed = await change(brand.token);
    expectStatus('Change it, its brand', changed, 200);
    expect((await changed.json()).brief.brandId === brand.user.id, 'The owner was changed');

    const seen = async (token?: string) =>
      (await (await listBriefs(request(`/api/briefs?assignedTo=${creator.user.id}`, { token }))).json()).briefs.some((b: any) => b.id === brief.id);
    expect(await seen(creator.token), 'The assigned creator cannot see it');
    expect(await seen(brand.token), 'Its brand cannot see it');
    expect(!(await seen()), 'It is visible when signed out');
    expect(!(await seen(rival.token)), 'Another brand can see it');
    expect(!(await seen(stranger.token)), 'Another creator can see it');
  });

  await check('Creators change only their own profile and cannot award themselves a badge', async () => {
    const boast = { name: 'Renamed', specialization: 'AI films', isVerified: true, rating: 5, reviewCount: 999, id: stranger.user.id };
    const save = (token?: string) => saveCreator(request('/api/creators', { method: 'POST', token, body: boast }));
    expectStatus('Signed out', await save(), 401);
    expectStatus('Brand', await save(brand.token), 403);
    const saved = await save(creator.token);
    expect(saved.ok, `Save a profile: got ${saved.status}`);
    const profile = (await saved.json()).creator;
    expect(profile.id === creator.user.id, "Another creator's profile was overwritten");
    expect(!profile.isVerified && profile.rating !== 5 && profile.reviewCount !== 999, 'Badge or ratings were self-awarded');

    const id = creator.user.id;
    const change = (token: string) => changeCreator(request(`/api/creators/${id}`, { method: 'PATCH', token, body: boast }), at(id));
    expectStatus('Another creator', await change(stranger.token), 403);
    const changed = await change(creator.token);
    expectStatus('Its owner', changed, 200);
    expect(!(await changed.json()).creator.isVerified, 'The badge was self-awarded through an update');
  });

  await check('Shortlists belong to the brand that asked for them', async () => {
    const make = (token?: string) =>
      makeShortlist(
        request('/api/agent/shortlist', {
          method: 'POST',
          token,
          body: { brief: { id: 'b1', title: 'Teaser', contentType: 'AI Commercial Video', requiredTools: ['Veo'], description: 'A teaser' } },
        })
      );
    expectStatus('Signed out', await make(), 401);
    expectStatus('Creator', await make(creator.token), 403);
    const made = await make(brand.token);
    expect(made.ok, `Make a shortlist: got ${made.status}`);
    const { proposal } = await made.json();
    const decide = (token: string) =>
      decideShortlist(
        request(`/api/agent/shortlist/${proposal.id}/action`, { method: 'POST', token, body: { action: 'ACCEPTED' } }),
        at(proposal.id)
      );
    expectStatus('Another brand decides', await decide(rival.token), 404);
    expectStatus('Its brand decides', await decide(brand.token), 200);
  });

  await check('AI keys are tied to the signed-in brand', async () => {
    await saveAiKeys(request('/api/ai/config', { method: 'POST', token: brand.token, body: { groqKey: 'gsk_brand_only_key_1234' } }));
    expectStatus('Signed out', await readAiKeys(request(`/api/ai/config?brandId=${brand.user.id}&role=brand`)), 401);
    const other = await (await readAiKeys(request(`/api/ai/config?brandId=${brand.user.id}`, { token: rival.token }))).json();
    expect(other.brandId === rival.user.id && !other.groqMasked, "Another brand's key was shown");
  });

  await check('The assistant answers, and says so when no AI service is set up', async () => {
    const ask = (message: unknown) => askAssistant(request('/api/ai/assistant', { method: 'POST', body: { message } }));
    expectStatus('Empty question', await ask('  '), 400);
    const response = await ask('How do I post a brief?');
    expectStatus('A question', response, 200);
    expect((await response.json()).reply === null, 'A made-up answer was returned');
  });

  return { tests };
}
