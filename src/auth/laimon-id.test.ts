import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeLaimonId, type FakeLaimonId } from '../test/laimon-id';
import {
  buildAuthorizationUrl,
  discover,
  endSessionUrl,
  exchangeCode,
  LaimonIdError,
  newAuthorizationRequest,
  pkceChallenge,
  resetLaimonIdCache,
  verifyIdToken,
} from './laimon-id';

const redirectUri = 'https://hedgile.test/auth/callback';
const now = new Date('2026-06-01T12:00:00Z');

let provider: FakeLaimonId;
beforeEach(async () => {
  resetLaimonIdCache();
  provider = await createFakeLaimonId({ now: () => now });
});

async function signInFlow(user = { sub: 'sub-1', email: 'Ann@Example.test', name: 'Ann' }) {
  const discovery = await discover(provider.issuer, provider.fetch, now);
  const request = newAuthorizationRequest();
  const url = await buildAuthorizationUrl({
    discovery,
    clientId: provider.clientId,
    redirectUri,
    ...request,
  });
  provider.queue(user);
  const callback = new URL(provider.authorize(url));
  return { discovery, request, code: callback.searchParams.get('code')!, url };
}

describe('discover', () => {
  it('reads and caches the discovery document per issuer', async () => {
    const first = await discover(provider.issuer, provider.fetch, now);
    await discover(`${provider.issuer}/`, provider.fetch, now);
    expect(first.authorization_endpoint).toBe(`${provider.issuer}/oauth2/authorize`);
    expect(provider.hits['/.well-known/openid-configuration']).toBe(1);
  });

  it('refreshes after an hour', async () => {
    await discover(provider.issuer, provider.fetch, now);
    await discover(provider.issuer, provider.fetch, new Date(now.getTime() + 61 * 60_000));
    expect(provider.hits['/.well-known/openid-configuration']).toBe(2);
  });

  it('fails when the provider is unreachable or the issuer differs', async () => {
    await expect(discover('https://nowhere.test', provider.fetch, now)).rejects.toBeInstanceOf(
      LaimonIdError
    );
    const wrong: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          issuer: 'https://other.test',
          authorization_endpoint: 'https://other.test/a',
          token_endpoint: 'https://other.test/t',
          jwks_uri: 'https://other.test/j',
        })
      );
    await expect(discover('https://mismatch.test', wrong, now)).rejects.toThrow(/issuer/);
  });
});

describe('buildAuthorizationUrl', () => {
  it('sets code flow, PKCE S256, state and nonce', async () => {
    const { url, request } = await signInFlow();
    const p = new URL(url).searchParams;
    expect(p.get('response_type')).toBe('code');
    expect(p.get('client_id')).toBe(provider.clientId);
    expect(p.get('redirect_uri')).toBe(redirectUri);
    expect(p.get('scope')).toBe('openid email profile');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('code_challenge')).toBe(await pkceChallenge(request.codeVerifier));
    expect(p.get('state')).toBe(request.state);
    expect(p.get('nonce')).toBe(request.nonce);
    expect(request.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43,}$/);
  });

  it('matches the RFC 7636 test vector', async () => {
    expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
    );
  });

  it('generates a different request each time', () => {
    expect(newAuthorizationRequest().state).not.toBe(newAuthorizationRequest().state);
  });
});

describe('exchangeCode and verifyIdToken', () => {
  it('returns the identity for a valid sign-in', async () => {
    const { discovery, request, code } = await signInFlow();
    const idToken = await exchangeCode({
      discovery,
      fetch: provider.fetch,
      clientId: provider.clientId,
      redirectUri,
      code,
      codeVerifier: request.codeVerifier,
    });
    const claims = await verifyIdToken({
      idToken,
      discovery,
      fetch: provider.fetch,
      client: { issuer: provider.issuer, clientId: provider.clientId },
      nonce: request.nonce,
      now,
    });
    expect(claims).toEqual({
      issuer: provider.issuer,
      subject: 'sub-1',
      email: 'Ann@Example.test',
      emailVerified: true,
      name: 'Ann',
    });
    const sent = provider.tokenRequests[0]!;
    expect(sent.get('grant_type')).toBe('authorization_code');
    expect(sent.get('client_id')).toBe(provider.clientId);
    expect(sent.get('redirect_uri')).toBe(redirectUri);
    expect(sent.get('code_verifier')).toBe(request.codeVerifier);
    expect(sent.has('client_secret')).toBe(false);
  });

  it('is refused by the token endpoint with a wrong PKCE verifier', async () => {
    const { discovery, code } = await signInFlow();
    await expect(
      exchangeCode({
        discovery,
        fetch: provider.fetch,
        clientId: provider.clientId,
        redirectUri,
        code,
        codeVerifier: 'x'.repeat(43),
      })
    ).rejects.toThrow(/400.*invalid_grant/);
  });

  it('reports a token endpoint error', async () => {
    const { discovery, request, code } = await signInFlow();
    provider.failNextToken(500);
    await expect(
      exchangeCode({
        discovery,
        fetch: provider.fetch,
        clientId: provider.clientId,
        redirectUri,
        code,
        codeVerifier: request.codeVerifier,
      })
    ).rejects.toBeInstanceOf(LaimonIdError);
  });

  it('does not accept a code twice', async () => {
    const { discovery, request, code } = await signInFlow();
    const args = {
      discovery,
      fetch: provider.fetch,
      clientId: provider.clientId,
      redirectUri,
      code,
      codeVerifier: request.codeVerifier,
    };
    await exchangeCode(args);
    await expect(exchangeCode(args)).rejects.toThrow(/invalid_grant/);
  });

  async function verifyTampered(
    tamper: Parameters<FakeLaimonId['queue']>[1],
    user: Parameters<FakeLaimonId['queue']>[0] = { sub: 's', email: 'a@b.test' },
    verifyNow = now
  ) {
    const discovery = await discover(provider.issuer, provider.fetch, now);
    const request = newAuthorizationRequest();
    const url = await buildAuthorizationUrl({
      discovery,
      clientId: provider.clientId,
      redirectUri,
      ...request,
    });
    provider.queue(user, tamper);
    const code = new URL(provider.authorize(url)).searchParams.get('code')!;
    const idToken = await exchangeCode({
      discovery,
      fetch: provider.fetch,
      clientId: provider.clientId,
      redirectUri,
      code,
      codeVerifier: request.codeVerifier,
    });
    return verifyIdToken({
      idToken,
      discovery,
      fetch: provider.fetch,
      client: { issuer: provider.issuer, clientId: provider.clientId },
      nonce: request.nonce,
      now: verifyNow,
    });
  }

  it('refuses a wrong nonce', async () => {
    await expect(verifyTampered({ nonce: 'other' })).rejects.toThrow(/nonce/);
  });

  it('refuses a wrong audience', async () => {
    await expect(verifyTampered({ audience: 'someone-else' })).rejects.toBeInstanceOf(
      LaimonIdError
    );
  });

  it('refuses a wrong issuer', async () => {
    await expect(verifyTampered({ issuer: 'https://evil.test' })).rejects.toBeInstanceOf(
      LaimonIdError
    );
  });

  it('refuses an expired token, beyond the clock tolerance', async () => {
    await expect(verifyTampered({ expiresInSeconds: -3600 })).rejects.toBeInstanceOf(LaimonIdError);
  });

  it('refuses a token without email', async () => {
    await expect(verifyTampered({}, { sub: 's' })).rejects.toThrow(/no email/);
  });

  it('marks an unverified email', async () => {
    const claims = await verifyTampered({}, { sub: 's', email: 'a@b.test', emailVerified: false });
    expect(claims.emailVerified).toBe(false);
    expect(claims.name).toBeNull();
  });

  it('refuses a token signed by another key', async () => {
    const other = await createFakeLaimonId({ now: () => now });
    const { discovery, request, code } = await signInFlow();
    const idToken = await exchangeCode({
      discovery,
      fetch: provider.fetch,
      clientId: provider.clientId,
      redirectUri,
      code,
      codeVerifier: request.codeVerifier,
    });
    // Same issuer name, different keys: verify against the other provider's key set.
    const forgedDiscovery = { ...discovery, jwks_uri: `${other.issuer}/.well-known/jwks.json` };
    resetLaimonIdCache();
    await expect(
      verifyIdToken({
        idToken,
        discovery: forgedDiscovery,
        fetch: other.fetch,
        client: { issuer: provider.issuer, clientId: provider.clientId },
        nonce: request.nonce,
        now,
      })
    ).rejects.toBeInstanceOf(LaimonIdError);
  });

  it('caches the key set and re-fetches it when the provider rotates its key', async () => {
    await verifyTampered({});
    await verifyTampered({});
    expect(provider.hits['/.well-known/jwks.json']).toBe(1);
    await provider.rotateKey();
    const claims = await verifyTampered({});
    expect(claims.subject).toBe('s');
    expect(provider.hits['/.well-known/jwks.json']).toBe(2);
  });
});

describe('endSessionUrl', () => {
  it('builds the logout URL when the provider has one', async () => {
    const discovery = await discover(provider.issuer, provider.fetch, now);
    const url = endSessionUrl({
      discovery,
      clientId: provider.clientId,
      postLogoutRedirectUri: 'https://hedgile.test/auth/signed-out',
    });
    const parsed = new URL(url!);
    expect(parsed.pathname).toBe('/logout');
    expect(parsed.searchParams.get('post_logout_redirect_uri')).toBe(
      'https://hedgile.test/auth/signed-out'
    );
    expect(parsed.searchParams.get('client_id')).toBe(provider.clientId);
  });

  it('is null without end_session_endpoint', async () => {
    const bare = await createFakeLaimonId({ endSession: false });
    const discovery = await discover(bare.issuer, bare.fetch, now);
    expect(
      endSessionUrl({ discovery, clientId: bare.clientId, postLogoutRedirectUri: redirectUri })
    ).toBeNull();
  });
});
