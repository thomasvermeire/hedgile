/**
 * A fake LaimonID provider for tests: a jose-generated RS256 key, discovery, JWKS and
 * the token endpoint served by `fetch`. The browser step is simulated by `authorize`.
 *
 *   const provider = await createFakeLaimonId();
 *   provider.queue({ sub: 'sub-1', email: 'ann@x.test', name: 'Ann' });
 *   const callback = provider.authorize(loginResponse.headers.get('location')!);
 *   // GET callback (path + query) on the app, with the cookies /auth/login set
 */
import { createHash } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT, type JWK, type CryptoKey } from 'jose';

export interface FakeUser {
  sub: string;
  email?: string;
  name?: string;
  emailVerified?: boolean;
}

/** Ways to make the next id token wrong, for failure-path tests. */
export interface TokenTamper {
  audience?: string;
  issuer?: string;
  nonce?: string;
  /** Seconds from now until expiry; negative = already expired. */
  expiresInSeconds?: number;
}

/** An access token as LaimonID would issue it to the Claude connector. */
export interface AccessTokenOptions {
  sub: string;
  email?: string;
  name?: string;
  /** Defaults to the connector client id. */
  audience?: string | string[];
  issuer?: string;
  /** Seconds from now until expiry; negative = already expired. Default 3600. */
  expiresInSeconds?: number;
  /** Seconds from now until the token becomes valid (nbf). */
  notBeforeInSeconds?: number;
}

export interface FakeLaimonId {
  issuer: string;
  clientId: string;
  /** The Claude connector's client id (its tokens carry it as audience). */
  connectorClientId: string;
  /** Settings for the Worker env / config. */
  settings: {
    LAIMON_ID_ISSUER: string;
    LAIMON_ID_CLIENT_ID: string;
    LAIMON_ID_CONNECTOR_CLIENT_ID: string;
  };
  /** A signed access token for the connector (what claude.ai presents on /mcp). */
  issueAccessToken(options: AccessTokenOptions): Promise<string>;
  fetch: typeof fetch;
  /** The next token request is answered with this user's id token. */
  queue(user: FakeUser, tamper?: TokenTamper): void;
  /** The next token request fails with this status (e.g. 400 invalid_grant). */
  failNextToken(status: number): void;
  /** Take the authorization URL from /auth/login; returns the callback URL with code and state. */
  authorize(location: string): string;
  /** Same as authorize, but the callback carries an OAuth error instead of a code. */
  deny(location: string, error?: string): string;
  /** Rotate the signing key: tokens signed from now on use a new key id (JWKS serves the new key). */
  rotateKey(): Promise<void>;
  /** Number of requests per path, to check caching. */
  hits: Record<string, number>;
  /** Every token request body seen. */
  tokenRequests: URLSearchParams[];
}

interface PendingCode {
  nonce: string;
  challenge: string;
  redirectUri: string;
}

let counter = 0;

export async function createFakeLaimonId(
  options: { now?: () => Date; endSession?: boolean } = {}
): Promise<FakeLaimonId> {
  counter += 1;
  const issuer = `https://id-${counter}-${crypto.randomUUID().slice(0, 8)}.laimon.test`;
  const clientId = `client-${counter}`;
  const connectorClientId = `connector-${counter}`;
  const now = options.now ?? (() => new Date());
  const endSession = options.endSession ?? true;

  let keyCount = 0;
  let privateKey!: CryptoKey;
  let publicJwk!: JWK;
  const makeKey = async () => {
    keyCount += 1;
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    publicJwk = {
      ...(await exportJWK(pair.publicKey)),
      kid: `key-${keyCount}`,
      alg: 'RS256',
      use: 'sig',
    };
  };
  await makeKey();

  const codes = new Map<string, PendingCode>();
  const queue: { user: FakeUser; tamper: TokenTamper }[] = [];
  let failStatus: number | null = null;
  const hits: Record<string, number> = {};
  const tokenRequests: URLSearchParams[] = [];

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const handleToken = async (request: Request): Promise<Response> => {
    const form = new URLSearchParams(await request.text());
    tokenRequests.push(form);
    if (failStatus !== null) {
      const status = failStatus;
      failStatus = null;
      return json({ error: 'invalid_grant' }, status);
    }
    if (form.get('grant_type') !== 'authorization_code')
      return json({ error: 'unsupported_grant_type' }, 400);
    if (form.get('client_id') !== clientId) return json({ error: 'invalid_client' }, 401);
    const code = form.get('code') ?? '';
    const pending = codes.get(code);
    if (!pending) return json({ error: 'invalid_grant' }, 400);
    codes.delete(code);
    if (form.get('redirect_uri') !== pending.redirectUri)
      return json({ error: 'invalid_grant' }, 400);
    const verifier = form.get('code_verifier') ?? '';
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    if (verifier.length < 43 || challenge !== pending.challenge) {
      return json({ error: 'invalid_grant', error_description: 'PKCE verification failed' }, 400);
    }
    const next = queue.shift();
    if (!next) return json({ error: 'server_error', error_description: 'no user queued' }, 500);
    const issuedAt = Math.floor(now().getTime() / 1000);
    const expiresIn = next.tamper.expiresInSeconds ?? 3600;
    const idToken = await new SignJWT({
      email: next.user.email,
      email_verified: next.user.emailVerified ?? true,
      name: next.user.name,
      nonce: next.tamper.nonce ?? pending.nonce,
    })
      .setProtectedHeader({ alg: 'RS256', kid: publicJwk.kid })
      .setIssuer(next.tamper.issuer ?? issuer)
      .setAudience(next.tamper.audience ?? clientId)
      .setSubject(next.user.sub)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + expiresIn)
      .sign(privateKey);
    return json({
      id_token: idToken,
      access_token: 'unused',
      token_type: 'Bearer',
      expires_in: expiresIn,
    });
  };

  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    hits[url.pathname] = (hits[url.pathname] ?? 0) + 1;
    if (url.origin !== issuer) return json({ error: 'unknown host' }, 404);
    switch (url.pathname) {
      case '/.well-known/openid-configuration':
        return json({
          issuer,
          authorization_endpoint: `${issuer}/oauth2/authorize`,
          token_endpoint: `${issuer}/oauth2/token`,
          jwks_uri: `${issuer}/.well-known/jwks.json`,
          ...(endSession ? { end_session_endpoint: `${issuer}/logout` } : {}),
        });
      case '/.well-known/jwks.json':
        return json({ keys: [publicJwk] });
      case '/oauth2/token':
        return request.method === 'POST' ? handleToken(request) : json({ error: 'method' }, 405);
      default:
        return json({ error: 'not_found' }, 404);
    }
  }) as typeof fetch;

  const parseAuthorization = (location: string) => {
    const url = new URL(location);
    if (url.origin + url.pathname !== `${issuer}/oauth2/authorize`) {
      throw new Error(`Not an authorization URL of this provider: ${location}`);
    }
    const p = url.searchParams;
    if (p.get('response_type') !== 'code') throw new Error('response_type must be code');
    if (p.get('client_id') !== clientId) throw new Error('wrong client_id');
    if (p.get('code_challenge_method') !== 'S256') throw new Error('PKCE S256 is required');
    const redirectUri = p.get('redirect_uri');
    const state = p.get('state');
    const nonce = p.get('nonce');
    const challenge = p.get('code_challenge');
    if (!redirectUri || !state || !nonce || !challenge)
      throw new Error('incomplete authorization request');
    if (!(p.get('scope') ?? '').split(' ').includes('openid'))
      throw new Error('scope must include openid');
    return { redirectUri, state, nonce, challenge };
  };

  return {
    issuer,
    clientId,
    connectorClientId,
    settings: {
      LAIMON_ID_ISSUER: issuer,
      LAIMON_ID_CLIENT_ID: clientId,
      LAIMON_ID_CONNECTOR_CLIENT_ID: connectorClientId,
    },
    async issueAccessToken(options) {
      const issuedAt = Math.floor(now().getTime() / 1000);
      const jwt = new SignJWT({
        ...(options.email ? { email: options.email } : {}),
        ...(options.name ? { name: options.name } : {}),
      })
        .setProtectedHeader({ alg: 'RS256', kid: publicJwk.kid })
        .setIssuer(options.issuer ?? issuer)
        .setAudience(options.audience ?? connectorClientId)
        .setSubject(options.sub)
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + (options.expiresInSeconds ?? 3600));
      if (options.notBeforeInSeconds !== undefined)
        jwt.setNotBefore(issuedAt + options.notBeforeInSeconds);
      return jwt.sign(privateKey);
    },
    fetch: fakeFetch,
    hits,
    tokenRequests,
    queue(user, tamper = {}) {
      queue.push({ user, tamper });
    },
    failNextToken(status) {
      failStatus = status;
    },
    authorize(location) {
      const { redirectUri, state, nonce, challenge } = parseAuthorization(location);
      const code = `code-${crypto.randomUUID()}`;
      codes.set(code, { nonce, challenge, redirectUri });
      const callback = new URL(redirectUri);
      callback.searchParams.set('code', code);
      callback.searchParams.set('state', state);
      return callback.toString();
    },
    deny(location, error = 'access_denied') {
      const { redirectUri, state } = parseAuthorization(location);
      const callback = new URL(redirectUri);
      callback.searchParams.set('error', error);
      callback.searchParams.set('state', state);
      return callback.toString();
    },
    rotateKey: makeKey,
  };
}
