// SPDX-License-Identifier: Apache-2.0
// Post-quantum standalone Guild authentication, strict 403 RP/issuer guard,
// host-only cookies, optional Webseidon ML-DSA-65 SSO, and scheduled auth cleanup.
// Pure Web Standards (zero node:* imports).

import {
  deriveMlKem768PublicKey,
  enforcePostQuantumTls,
  importMlKem768PrivateKey,
  type EdgeTlsEnforcementResult,
  type MlDsa65SigningKey,
  type MlKem768DecryptionKey,
  type MlKem768Recipient,
} from '@colorado-startups/post-quantum-encrypted-logins/core';
import {
  buildClearSessionCookieHeaders,
  createMemoryRateLimiter,
  jsonResponse,
  pruneExpiredAuthRecords,
  readCookie,
  readJsonBodyCapped,
  readSessionMember as readPqSessionMember,
  revokeMemberSession,
  sha256Hex,
  type AuthEmailDispatch,
  type D1LikeDatabase,
  type D1LikePreparedStatement,
  type D1LikeResult,
  type ExecutionContextLike,
  type SessionMember,
} from '@colorado-startups/post-quantum-encrypted-logins/cloudflare-d1';
import {
  buildFederationJwks,
  createFederationSigningKeyring,
  createMlDsa65KeyEntryFromSeed,
  createRemoteJwksVerifier,
  extractVerifiedSessionToken,
  importKeyringFromJwks,
  toDualVerifyKeyring,
  verifyVerifiedMemberAssertion,
  type FederationKeyEntry,
  type VerifyAssertionResult,
} from '@colorado-startups/post-quantum-encrypted-logins/federation';
import { listConfiguredProviders, type OAuthEnv } from '@colorado-startups/post-quantum-encrypted-logins/oauth';
import { createPqAuthRouter, type PqAuthRouterEnv } from '@colorado-startups/post-quantum-encrypted-logins/router';
import {
  isSessionSecretValid,
  issueMemberSessionCookie,
  revokeLegacySessionIfPresent,
  verifyCsrfRequest,
} from './auth.ts';
import {
  getMemberProfile,
  isAiAgentMemberHandle,
  type AuthenticatedMember,
  type D1DatabaseLike,
  type WorkerEnv,
} from './db.ts';

export const PQ_SESSION_COOKIE_NAME = 'guildalf_pq_session';
export const PQ_LOGGED_IN_COOKIE_NAME = 'guildalf_pq_logged_in';
export const DEFAULT_PQ_SIGNING_KID = 'guildalf-dsa-v2';
export const DEFAULT_PQ_KEM_KID = 'guildalf-kem-v1';
export const DEFAULT_WEBSEIDON_SSO_AUDIENCE = 'guildalf';
export const WEBSEIDON_SSO_REQUIRED_SCOPE = 'guild:verify';
export const WEBSEIDON_SSO_MAX_LIFETIME_SECONDS = 600;

const RESERVED_HANDLES = new Set(['guildalf-steward', 'demo-founder']);
const WEBSITE_HOST_DENYLIST = new Set([
  'coloradostartups.org',
  'www.coloradostartups.org',
]);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);
const MAX_SSO_JSON_BYTES = 16 * 1024;
const defaultRateLimiter = createMemoryRateLimiter({ limit: 30, windowMs: 60_000 });

export interface GuildRpContext {
  rpId: string;
  expectedOrigin: string;
  issuer: string;
  isHttps: boolean;
}

export interface PqAuthHandlerOptions {
  now?: () => Date;
  onSendAuthEmail?: (dispatch: AuthEmailDispatch) => Promise<void> | void;
  fetchImpl?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
}

const dsaKeyCache = new Map<string, Promise<FederationKeyEntry>>();
const kemKeyCache = new Map<string, Promise<{ recipient: MlKem768Recipient; decryptionKey: MlKem768DecryptionKey }>>();
const remoteJwksCache = new Map<string, ReturnType<typeof createRemoteJwksVerifier>>();

function normalizeHost(raw: string): string {
  return raw.toLowerCase().replace(/\.+$/, '');
}

function parseSafeOrigin(raw: string | undefined): URL | null {
  if (!raw || !raw.trim()) return null;
  try {
    return new URL(raw.trim());
  } catch {
    return null;
  }
}

/**
 * Adapts Guildalf's D1DatabaseLike (where `batch` is optional in legacy unit tests)
 * to the PQ SDK's required D1LikeDatabase contract.
 */
export function asPqD1Database(db: D1DatabaseLike): D1LikeDatabase {
  if (typeof db.batch === 'function') {
    return db as unknown as D1LikeDatabase;
  }
  return {
    prepare(query: string): D1LikePreparedStatement {
      return db.prepare(query) as unknown as D1LikePreparedStatement;
    },
    async batch<T = unknown>(statements: D1LikePreparedStatement[]): Promise<D1LikeResult<T>[]> {
      const out: D1LikeResult<T>[] = [];
      for (const stmt of statements) {
        out.push(await stmt.run<T>());
      }
      return out;
    },
  };
}

/**
 * Strict 403 RP/issuer guard for Guildalf PQ auth, WebAuthn, TOTP, OAuth,
 * AI connectors, JWKS, Webseidon SSO, and Quest Badge Bridge routes.
 * Explicitly blocks host website origins (`coloradostartups.org`, `www.coloradostartups.org`),
 * mismatched hosts, and non-HTTPS production origins.
 */
export function resolveGuildRpAndIssuer(request: Request, env: WorkerEnv): GuildRpContext | null {
  let reqUrl: URL;
  try {
    reqUrl = new URL(request.url);
  } catch {
    return null;
  }

  const host = normalizeHost(reqUrl.hostname);
  if (WEBSITE_HOST_DENYLIST.has(host)) {
    return null;
  }

  const mainUrl = parseSafeOrigin(env.MAIN_SITE_URL);
  const siteUrl = parseSafeOrigin(env.SITE_URL);

  // If MAIN_SITE_URL names a different host than SITE_URL, never act as RP for MAIN_SITE_URL.
  if (mainUrl) {
    const mainHost = normalizeHost(mainUrl.hostname);
    const siteHost = siteUrl ? normalizeHost(siteUrl.hostname) : null;
    if (mainHost !== siteHost && !LOOPBACK_HOSTS.has(mainHost)) {
      if (host === mainHost || host === `www.${mainHost}`) {
        return null;
      }
    }
  }

  const isHttps = reqUrl.protocol === 'https:';
  const isHttp = reqUrl.protocol === 'http:';
  const isLoopback = LOOPBACK_HOSTS.has(host);

  if (siteUrl) {
    const siteHost = normalizeHost(siteUrl.hostname);
    const siteIsLoopback = LOOPBACK_HOSTS.has(siteHost);
    if (siteIsLoopback) {
      if ((isHttp || isHttps) && isLoopback && reqUrl.origin === siteUrl.origin) {
        return { rpId: host, expectedOrigin: reqUrl.origin, issuer: reqUrl.origin, isHttps };
      }
      return null;
    }
    if (isHttps && reqUrl.origin === siteUrl.origin) {
      return { rpId: host, expectedOrigin: reqUrl.origin, issuer: reqUrl.origin, isHttps: true };
    }
    return null;
  }

  if ((isHttp || isHttps) && isLoopback) {
    return { rpId: host, expectedOrigin: reqUrl.origin, issuer: reqUrl.origin, isHttps };
  }
  return null;
}

export function inspectGuildPqTls(request: Request, env: WorkerEnv): EdgeTlsEnforcementResult {
  return enforcePostQuantumTls(request, {
    mode: env.PQ_TLS_MODE === 'enforce' ? 'enforce' : 'observe',
  });
}

function attachHeader(response: Response, name: string, value: string | null): Response {
  if (!value) return response;
  const headers = new Headers(response.headers);
  headers.set(name, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonNoStore(payload: unknown, status: number, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set('content-type', 'application/json; charset=utf-8');
  headers.set('cache-control', 'no-store');
  headers.set('pragma', 'no-cache');
  return new Response(JSON.stringify(payload), { status, headers });
}

export async function loadGuildMlDsaKeyEntry(env: WorkerEnv): Promise<FederationKeyEntry | null> {
  const seed = env.PQ_SIGNING_SEED_V2?.trim();
  if (!seed) return null;
  const kid = env.PQ_SIGNING_KID?.trim() || DEFAULT_PQ_SIGNING_KID;
  const cacheKey = await sha256Hex(`${kid}:${seed}`);
  let cached = dsaKeyCache.get(cacheKey);
  if (!cached) {
    cached = createMlDsa65KeyEntryFromSeed(kid, seed).catch((err) => {
      dsaKeyCache.delete(cacheKey);
      throw err;
    });
    dsaKeyCache.set(cacheKey, cached);
  }
  return await cached;
}

export async function loadGuildMlKemKeyPair(
  env: WorkerEnv
): Promise<{ recipient: MlKem768Recipient; decryptionKey: MlKem768DecryptionKey } | null> {
  const seed = env.PQ_KEM_PRIVATE_SEED_V1?.trim();
  if (!seed) return null;
  const kid = env.PQ_KEM_KID?.trim() || DEFAULT_PQ_KEM_KID;
  const cacheKey = await sha256Hex(`${kid}:${seed}`);
  let cached = kemKeyCache.get(cacheKey);
  if (!cached) {
    cached = (async () => {
      const privateKey = await importMlKem768PrivateKey(seed, {
        format: 'raw-seed',
        extractable: false,
      });
      const publicKey = await deriveMlKem768PublicKey(privateKey);
      return {
        recipient: { kid, publicKey },
        decryptionKey: { kid, privateKey },
      };
    })().catch((err) => {
      kemKeyCache.delete(cacheKey);
      throw err;
    });
    kemKeyCache.set(cacheKey, cached);
  }
  return await cached;
}

function sanitizeDisplayName(raw: string | null | undefined, fallbackHandle: string): string {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim();
  if (!cleaned || cleaned.includes('@')) return fallbackHandle;
  return cleaned.slice(0, 80);
}

async function allocateUniqueGuildHandle(
  env: WorkerEnv,
  seedKey: string,
  prefix: string
): Promise<string> {
  const digest = await sha256Hex(seedKey);
  const candidates = [
    `${prefix}-${digest.slice(0, 10)}`,
    `${prefix}-${digest.slice(0, 14)}`,
    `${prefix}-${digest.slice(0, 18)}`,
  ];
  for (const candidate of candidates) {
    if (RESERVED_HANDLES.has(candidate.toLowerCase())) continue;
    if (await isAiAgentMemberHandle(env, candidate)) continue;
    const existing = await env.DB!.prepare('SELECT handle FROM members WHERE handle = ?1')
      .bind(candidate)
      .first<{ handle: string }>();
    if (!existing) return candidate;
  }
  const randomBytes = new Uint8Array(6);
  crypto.getRandomValues(randomBytes);
  const suffix = Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${suffix}`;
}

async function ensureGuildMemberForPqSession(
  env: WorkerEnv,
  pqMember: Pick<SessionMember, 'id' | 'display_name' | 'email_verified_at'>
): Promise<string | null> {
  if (!env.DB || pqMember.email_verified_at === null) return null;

  const existingLink = await env.DB.prepare(
    'SELECT member_handle FROM guild_member_auth_links WHERE community_member_id = ?1'
  )
    .bind(pqMember.id)
    .first<{ member_handle: string }>();
  if (existingLink?.member_handle) {
    return existingLink.member_handle;
  }

  const handle = await allocateUniqueGuildHandle(env, `pq:${pqMember.id}`, 'founder');
  const displayName = sanitizeDisplayName(pqMember.display_name, handle);
  const pqDb = asPqD1Database(env.DB);

  await pqDb.batch([
    pqDb
      .prepare(
        `INSERT OR IGNORE INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, hud_hidden, sparks_opt_out, is_ai_agent)
         VALUES (?1, ?2, 'L0', 'exploring', 'photon-mountain', 0, 0, 0, 0)`
      )
      .bind(handle, displayName),
    pqDb
      .prepare(
        `INSERT OR IGNORE INTO guild_member_auth_links (community_member_id, member_handle)
         VALUES (?1, ?2)`
      )
      .bind(pqMember.id, handle),
  ]);

  const linked = await env.DB.prepare(
    'SELECT member_handle FROM guild_member_auth_links WHERE community_member_id = ?1'
  )
    .bind(pqMember.id)
    .first<{ member_handle: string }>();
  return linked?.member_handle ?? null;
}

async function ensureGuildMemberForWebseidonSso(
  env: WorkerEnv,
  input: { issuer: string; subject: string; jti: string | null; displayName?: string }
): Promise<string> {
  const existing = await env.DB!.prepare(
    'SELECT member_handle FROM federated_sso_identities WHERE issuer = ?1 AND subject = ?2'
  )
    .bind(input.issuer, input.subject)
    .first<{ member_handle: string }>();

  if (existing?.member_handle) {
    await env.DB!.prepare(
      `UPDATE federated_sso_identities
       SET last_jti = ?1, last_verified_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
       WHERE issuer = ?2 AND subject = ?3`
    )
      .bind(input.jti, input.issuer, input.subject)
      .run();
    return existing.member_handle;
  }

  const handle = await allocateUniqueGuildHandle(
    env,
    `sso:${input.issuer}:${input.subject}`,
    'member'
  );
  const displayName = sanitizeDisplayName(input.displayName, handle);
  const pqDb = asPqD1Database(env.DB!);

  await pqDb.batch([
    pqDb
      .prepare(
        `INSERT OR IGNORE INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, hud_hidden, sparks_opt_out, is_ai_agent)
         VALUES (?1, ?2, 'L0', 'exploring', 'photon-mountain', 0, 0, 0, 0)`
      )
      .bind(handle, displayName),
    pqDb
      .prepare(
        `INSERT OR IGNORE INTO federated_sso_identities (issuer, subject, member_handle, last_jti)
         VALUES (?1, ?2, ?3, ?4)`
      )
      .bind(input.issuer, input.subject, handle, input.jti),
  ]);

  const linked = await env.DB!.prepare(
    'SELECT member_handle FROM federated_sso_identities WHERE issuer = ?1 AND subject = ?2'
  )
    .bind(input.issuer, input.subject)
    .first<{ member_handle: string }>();
  if (!linked?.member_handle) {
    throw new Error('federated_member_link_failed');
  }
  return linked.member_handle;
}

/**
 * Reads an authenticated Guildalf member from the host-only `guildalf_pq_session`
 * cookie ONLY. Never reads Website's `cs_session` cookie.
 */
export async function readPqAuthenticatedMember(
  request: Request,
  env: WorkerEnv
): Promise<AuthenticatedMember | null> {
  if (!env.DB) return null;
  const rawToken = readCookie(request, PQ_SESSION_COOKIE_NAME);
  if (!rawToken || rawToken.length < 16 || rawToken.length > 256) return null;

  const pqMember = await readPqSessionMember(asPqD1Database(env.DB), request, {
    cookieName: PQ_SESSION_COOKIE_NAME,
  });
  if (!pqMember || pqMember.email_verified_at === null) return null;

  const handle = await ensureGuildMemberForPqSession(env, pqMember);
  if (!handle) return null;
  return await getMemberProfile(env, handle);
}

/**
 * Revokes any active `guildalf_pq_session` and returns host-only clearing
 * Set-Cookie headers for `guildalf_pq_session` and `guildalf_pq_logged_in`.
 */
export async function revokePqSessionIfPresent(
  request: Request,
  env: WorkerEnv
): Promise<string[]> {
  let secure = true;
  try {
    secure = new URL(request.url).protocol === 'https:';
  } catch {
    secure = true;
  }
  const rawToken = readCookie(request, PQ_SESSION_COOKIE_NAME);
  if (rawToken && env.DB && rawToken.length >= 16 && rawToken.length <= 256) {
    const tokenHash = await sha256Hex(rawToken);
    await revokeMemberSession(asPqD1Database(env.DB), tokenHash).catch(() => {});
  }
  return buildClearSessionCookieHeaders({
    sessionCookieName: PQ_SESSION_COOKIE_NAME,
    loggedInCookieName: PQ_LOGGED_IN_COOKIE_NAME,
    secure,
  });
}

async function sendAuthEmailViaResend(
  env: WorkerEnv,
  rp: GuildRpContext,
  dispatch: AuthEmailDispatch
): Promise<void> {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    console.warn(JSON.stringify({ message: 'pq_auth_email_unconfigured', purpose: dispatch.purpose }));
    return;
  }
  const from = env.AUTH_EMAIL_FROM?.trim() || `no-reply@${rp.rpId}`;
  const community = env.COMMUNITY_NAME || 'Guildalf';
  // Pass tokens via URL fragment so browsers never send them in HTTP request logs.
  const actionUrl = `${rp.expectedOrigin}/login#token=${encodeURIComponent(dispatch.token)}&purpose=${encodeURIComponent(dispatch.purpose)}`;
  const subjectMap: Record<AuthEmailDispatch['purpose'], string> = {
    verify_email: `${community}: verify your email`,
    magic_login: `${community}: your sign-in link`,
    password_reset: `${community}: reset your password`,
  };
  const text = [
    `Continue on ${community}:`,
    '',
    actionUrl,
    '',
    'This link works once and expires shortly.',
    'If you did not request this email, you can ignore it.',
  ].join('\n');

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [dispatch.email],
      subject: subjectMap[dispatch.purpose],
      text,
    }),
  });
  if (!res.ok) {
    console.error(JSON.stringify({ message: 'pq_auth_email_dispatch_failed', status: res.status }));
  }
}

function buildRouterEnv(env: WorkerEnv): PqAuthRouterEnv {
  const baseDb = asPqD1Database(env.DB!);
  const oauthFallbackSecret = env.OAUTH_STATE_SECRET?.trim() || env.SESSION_SECRET?.trim() || undefined;
  return {
    ...env,
    DB: baseDb,
    AUTH_RATE_LIMIT: env.AUTH_RATE_LIMIT ?? defaultRateLimiter,
    ...(oauthFallbackSecret ? { OAUTH_STATE_SECRET: oauthFallbackSecret } : {}),
  } as PqAuthRouterEnv;
}

function configuredOAuthProviders(env: WorkerEnv): string[] {
  const oauthEnv = {
    ...env,
    OAUTH_STATE_SECRET: env.OAUTH_STATE_SECRET?.trim() || env.SESSION_SECRET?.trim(),
  } as unknown as OAuthEnv;
  const map = listConfiguredProviders(oauthEnv);
  return Object.keys(map).filter((id) => map[id as keyof typeof map]);
}

export function isPqAuthRoute(pathname: string): boolean {
  return (
    pathname === '/api/auth/status' ||
    pathname.startsWith('/api/auth/') ||
    pathname.startsWith('/api/ai-oauth/') ||
    pathname === '/.well-known/oauth-authorization-server' ||
    pathname === '/.well-known/oauth-protected-resource' ||
    pathname === '/.well-known/jwks.json' ||
    pathname === '/auth/webseidon/sso'
  );
}

function mapSsoStatus(code: string): 401 | 403 {
  if (
    code === 'ISSUER_MISMATCH' ||
    code === 'AUDIENCE_MISMATCH' ||
    code === 'EMAIL_NOT_VERIFIED' ||
    code === 'INSUFFICIENT_SCOPE' ||
    code === 'SUBJECT_MISMATCH'
  ) {
    return 403;
  }
  return 401;
}

async function verifyWebseidonAssertion(
  assertionToken: string,
  env: WorkerEnv,
  expectedIss: string,
  expectedAud: string,
  rpIsHttps: boolean,
  options: PqAuthHandlerOptions
): Promise<VerifyAssertionResult> {
  const verifyOpts = {
    expectedIss,
    expectedAud,
    expectedScopes: [WEBSEIDON_SSO_REQUIRED_SCOPE],
    requireEmailVerified: true,
    allowV1: false,
    maxLifetimeSeconds: WEBSEIDON_SSO_MAX_LIFETIME_SECONDS,
    ...(options.now ? { nowSeconds: Math.floor(options.now().getTime() / 1000) } : {}),
  };

  if (env.WEBSEIDON_SSO_PUBLIC_JWKS_JSON?.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(env.WEBSEIDON_SSO_PUBLIC_JWKS_JSON);
    } catch {
      return { ok: false, code: 'UNKNOWN_KID', message: 'WEBSEIDON_SSO_PUBLIC_JWKS_JSON is invalid JSON' };
    }
    const keyring = await importKeyringFromJwks(parsed);
    return await verifyVerifiedMemberAssertion(
      assertionToken,
      { mlDsa65Keys: keyring.mlDsa65Keys },
      verifyOpts
    );
  }

  const jwksUrl = env.WEBSEIDON_SSO_JWKS_URL?.trim() || `${expectedIss}/.well-known/jwks.json`;
  let allowHttpLoopback = false;
  try {
    const parsedJwks = new URL(jwksUrl);
    allowHttpLoopback =
      !rpIsHttps &&
      parsedJwks.protocol === 'http:' &&
      LOOPBACK_HOSTS.has(normalizeHost(parsedJwks.hostname));
  } catch {
    return { ok: false, code: 'UNKNOWN_KID', message: 'WEBSEIDON_SSO_JWKS_URL is invalid' };
  }

  if (options.fetchImpl) {
    const verifier = createRemoteJwksVerifier({
      jwksUrl,
      fetchImpl: options.fetchImpl,
      allowHttpLoopback,
      nowMs: options.now ? () => options.now!().getTime() : undefined,
    });
    return await verifier.verifyAssertion(assertionToken, verifyOpts);
  }

  const cacheKey = `${jwksUrl}:${allowHttpLoopback ? 'loop' : 'https'}`;
  let verifier = remoteJwksCache.get(cacheKey);
  if (!verifier) {
    verifier = createRemoteJwksVerifier({
      jwksUrl,
      allowHttpLoopback,
    });
    remoteJwksCache.set(cacheKey, verifier);
  }
  return await verifier.verifyAssertion(assertionToken, verifyOpts);
}

/**
 * Optional Webseidon ML-DSA-65 PQ SSO exchange (`POST /auth/webseidon/sso`).
 * Strictly rejects host website origins, self-issuer loops, unverified emails,
 * missing `guild:verify` scope, legacy HMAC v1 tokens, and replayed `jti`s.
 */
export async function handleWebseidonSso(
  request: Request,
  env: WorkerEnv,
  options: PqAuthHandlerOptions = {}
): Promise<Response> {
  const rp = resolveGuildRpAndIssuer(request, env);
  if (!rp) {
    return jsonNoStore({ error: 'forbidden_rp_or_issuer' }, 403);
  }

  const rawIssuer = env.WEBSEIDON_SSO_ISSUER?.trim();
  if (!rawIssuer) {
    return jsonNoStore({ error: 'webseidon_sso_disabled' }, 503);
  }

  const parsedIssuer = parseSafeOrigin(rawIssuer);
  if (!parsedIssuer) {
    return jsonNoStore({ error: 'forbidden_sso_issuer' }, 403);
  }
  const issuerHost = normalizeHost(parsedIssuer.hostname);
  const issuerIsLoopback = LOOPBACK_HOSTS.has(issuerHost);
  if (parsedIssuer.origin === rp.issuer) {
    return jsonNoStore({ error: 'forbidden_sso_issuer' }, 403);
  }
  if (parsedIssuer.protocol !== 'https:' && !(issuerIsLoopback && !rp.isHttps)) {
    return jsonNoStore({ error: 'forbidden_sso_issuer' }, 403);
  }

  const csrf = await verifyCsrfRequest(request, env);
  if (!csrf.ok) {
    return jsonNoStore({ error: 'csrf_origin_mismatch' }, 403);
  }

  if (!env.DB || !isSessionSecretValid(env.SESSION_SECRET)) {
    return jsonNoStore({ error: 'auth_storage_unconfigured' }, 503);
  }

  let assertionToken = extractVerifiedSessionToken(request);
  if (!assertionToken) {
    const contentType = (request.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const body = await readJsonBodyCapped(request, MAX_SSO_JSON_BYTES);
      if (!body.ok) {
        return jsonNoStore({ error: 'invalid_request' }, 400);
      }
      if (
        body.data &&
        typeof body.data === 'object' &&
        !Array.isArray(body.data) &&
        typeof (body.data as Record<string, unknown>).assertion === 'string'
      ) {
        assertionToken = String((body.data as Record<string, unknown>).assertion).trim() || null;
      }
    }
  }

  if (!assertionToken) {
    return jsonNoStore({ error: 'missing_header' }, 401);
  }

  const expectedAud = env.WEBSEIDON_SSO_AUDIENCE?.trim() || DEFAULT_WEBSEIDON_SSO_AUDIENCE;
  let verified: VerifyAssertionResult;
  try {
    verified = await verifyWebseidonAssertion(
      assertionToken,
      env,
      parsedIssuer.origin,
      expectedAud,
      rp.isHttps,
      options
    );
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'webseidon_sso_jwks_error',
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return jsonNoStore({ error: 'sso_verifier_unavailable' }, 503);
  }

  if (!verified.ok) {
    return jsonNoStore({ error: verified.code.toLowerCase() }, mapSsoStatus(verified.code));
  }

  const { claims } = verified;
  const replayKey = claims.jti ?? (await sha256Hex(assertionToken));
  const expiresAtIso = new Date(claims.exp * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const replayRes = await env.DB.prepare(
    `INSERT OR IGNORE INTO federated_sso_replay_jtis (issuer, jti, expires_at)
     VALUES (?1, ?2, ?3)`
  )
    .bind(parsedIssuer.origin, replayKey, expiresAtIso)
    .run();
  if (Number(replayRes.meta?.changes || 0) === 0) {
    return jsonNoStore({ error: 'assertion_replayed' }, 401);
  }

  const memberHandle = await ensureGuildMemberForWebseidonSso(env, {
    issuer: parsedIssuer.origin,
    subject: claims.sub,
    jti: replayKey,
    displayName: claims.displayName,
  });

  const sessionCookie = await issueMemberSessionCookie(env, memberHandle);
  const clearedPqCookies = await revokePqSessionIfPresent(request, env);
  const member = await getMemberProfile(env, memberHandle);

  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    pragma: 'no-cache',
  });
  for (const c of clearedPqCookies) headers.append('set-cookie', c);
  headers.append('set-cookie', sessionCookie);

  return new Response(
    JSON.stringify({
      ok: true,
      member,
      sso: {
        issuer: parsedIssuer.origin,
        subject: claims.sub,
        algorithm: verified.algorithm,
        kid: verified.kid,
        version: verified.version,
      },
      privacy: {
        public_financial_figures: false,
        pii_excluded: true,
        host_only_cookie: true,
      },
    }),
    { status: 200, headers }
  );
}

/**
 * Handles all standalone Guildalf PQ auth, WebAuthn L3 passkey, ML-KEM-768 TOTP,
 * OAuth 2.0/OIDC, AI-app OAuth 2.1 connector, public JWKS, and Webseidon SSO routes.
 */
export async function handlePqAuthRequest(
  request: Request,
  env: WorkerEnv,
  ctx?: ExecutionContextLike,
  options: PqAuthHandlerOptions = {}
): Promise<Response> {
  const url = new URL(request.url);
  const rp = resolveGuildRpAndIssuer(request, env);
  if (!rp) {
    return jsonNoStore({ error: 'forbidden_rp_or_issuer' }, 403);
  }

  const tlsResult = inspectGuildPqTls(request, env);
  if (!tlsResult.allowed && tlsResult.response) {
    return tlsResult.response;
  }

  const wrap = (res: Response) => attachHeader(res, tlsResult.headerName, tlsResult.headerValue);

  if (url.pathname === '/auth/webseidon/sso') {
    if (request.method !== 'POST') {
      return wrap(jsonNoStore({ error: 'method_not_allowed' }, 405, { Allow: 'POST' }));
    }
    return wrap(await handleWebseidonSso(request, env, options));
  }

  if (url.pathname === '/.well-known/jwks.json') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return wrap(jsonNoStore({ error: 'method_not_allowed' }, 405, { Allow: 'GET, HEAD' }));
    }
    let dsaEntry: FederationKeyEntry | null = null;
    try {
      dsaEntry = await loadGuildMlDsaKeyEntry(env);
    } catch {
      return wrap(jsonNoStore({ error: 'unavailable' }, 503));
    }
    if (!dsaEntry) {
      return wrap(jsonNoStore({ error: 'unavailable' }, 503));
    }
    const jwks = await buildFederationJwks({
      mlDsa65Keys: [{ kid: dsaEntry.kid, publicKey: dsaEntry.publicKey }],
    });
    return wrap(
      new Response(JSON.stringify(jwks), {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=300',
        },
      })
    );
  }

  if (url.pathname === '/api/auth/status') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return wrap(jsonNoStore({ error: 'method_not_allowed' }, 405, { Allow: 'GET, HEAD' }));
    }
    const pqMember = await readPqAuthenticatedMember(request, env).catch(() => null);
    const hasDsa = Boolean(env.PQ_SIGNING_SEED_V2?.trim());
    const hasKem = Boolean(env.PQ_KEM_PRIVATE_SEED_V1?.trim());
    const hasPepper = Boolean(env.PASSWORD_PEPPER?.trim());
    const webseidonIssuer = env.WEBSEIDON_SSO_ISSUER?.trim() || null;
    return wrap(
      jsonNoStore(
        {
          authenticated: Boolean(pqMember),
          member: pqMember,
          rp_id: rp.rpId,
          issuer: rp.issuer,
          cookies: {
            pq_session: PQ_SESSION_COOKIE_NAME,
            host_only: true,
            isolated_from_website: true,
          },
          passkeys_enabled: Boolean(env.DB),
          totp_enabled: Boolean(env.DB && hasKem),
          password_auth_enabled: Boolean(env.DB && hasPepper),
          email_delivery_enabled: Boolean(env.RESEND_API_KEY?.trim()),
          signing_jwks_enabled: hasDsa,
          ai_connectors_enabled: Boolean(env.DB),
          oauth_providers: configuredOAuthProviders(env),
          webseidon_sso_enabled: Boolean(webseidonIssuer),
          webseidon_sso_issuer: webseidonIssuer,
          badge_bridge_enabled: Boolean(env.QUEST_BADGE_BRIDGE_WEBHOOK_URL?.trim()),
          pq_tls: {
            is_post_quantum: tlsResult.inspection.isPostQuantum,
            key_exchange_group: tlsResult.inspection.keyExchangeGroup,
          },
        },
        200
      )
    );
  }

  if (!env.DB) {
    if (url.pathname === '/.well-known/oauth-protected-resource') {
      return wrap(jsonNoStore({ error: 'not_found' }, 404));
    }
    return wrap(jsonNoStore({ error: 'database_unavailable' }, 503));
  }

  // Graceful 503 when TOTP routes are hit without ML-KEM-768 seed configured.
  if (url.pathname.startsWith('/api/auth/totp') && !env.PQ_KEM_PRIVATE_SEED_V1?.trim()) {
    return wrap(jsonNoStore({ error: 'totp_unconfigured' }, 503));
  }

  let dsaEntry: FederationKeyEntry | null = null;
  let kemPair: Awaited<ReturnType<typeof loadGuildMlKemKeyPair>> = null;
  try {
    [dsaEntry, kemPair] = await Promise.all([
      loadGuildMlDsaKeyEntry(env),
      loadGuildMlKemKeyPair(env),
    ]);
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'pq_key_load_failed',
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return wrap(jsonNoStore({ error: 'pq_keys_misconfigured' }, 503));
  }

  const stepUpSigningKey: MlDsa65SigningKey | undefined = dsaEntry
    ? { kid: dsaEntry.kid, privateKey: dsaEntry.privateKey }
    : undefined;
  const stepUpVerifyKeyring = dsaEntry
    ? toDualVerifyKeyring(createFederationSigningKeyring({ active: dsaEntry }))
    : undefined;

  const router = createPqAuthRouter({
    routePrefix: '/api/auth',
    sessionCookieName: PQ_SESSION_COOKIE_NAME,
    loggedInCookieName: PQ_LOGGED_IN_COOKIE_NAME,
    secureCookies: rp.isHttps,
    ...(options.now ? { now: options.now } : {}),
    ...(stepUpSigningKey ? { stepUpSigningKey } : {}),
    ...(stepUpVerifyKeyring ? { stepUpVerifyKeyring } : {}),
    allowFreshSessionForStepUp: true,
    coreAuth: {
      onSendAuthEmail: async (dispatch) => {
        if (options.onSendAuthEmail) {
          await options.onSendAuthEmail(dispatch);
        } else {
          await sendAuthEmailViaResend(env, rp, dispatch);
        }
      },
    },
    accountLifecycle: {
      ...(stepUpVerifyKeyring ? { stepUpVerifyKeyring } : {}),
      allowFreshSessionForStepUp: true,
    },
    webauthn: {
      rpId: rp.rpId,
      rpName: env.COMMUNITY_NAME || 'Guildalf',
      expectedOrigin: rp.expectedOrigin,
      allowEmailMagicLinkFallback: true,
      allowTotpAsFallback: Boolean(kemPair),
      ...(stepUpSigningKey ? { stepUpSigningKey } : {}),
      ...(stepUpVerifyKeyring ? { stepUpVerifyKeyring } : {}),
      allowFreshSessionForStepUp: true,
    },
    totp: kemPair
      ? {
          issuer: env.COMMUNITY_NAME || 'Guildalf',
          recipient: kemPair.recipient,
          keyring: [kemPair.decryptionKey],
          enforceLastFactorGuard: true,
          allowEmailMagicLinkFallback: true,
          allowPasskeyAsFallback: true,
          ...(stepUpSigningKey ? { stepUpSigningKey } : {}),
          ...(stepUpVerifyKeyring ? { stepUpVerifyKeyring } : {}),
          allowFreshSessionForStepUp: true,
        }
      : false,
    oauth: {
      loginPath: '/login',
      accountPath: '/security',
      onSendAuthEmail: async (dispatch) => {
        if (options.onSendAuthEmail) {
          await options.onSendAuthEmail(dispatch);
        } else {
          await sendAuthEmailViaResend(env, rp, dispatch);
        }
      },
    },
    aiConnectors: {
      issuer: rp.issuer,
      resource: `${rp.issuer}/mcp`,
    },
  });

  const routerEnv = buildRouterEnv(env);
  const res = await router.fetch(request, routerEnv, ctx);

  // When standalone PQ auth issues a new session or logs out, revoke any legacy guildalf_session cookie.
  const normalizedPath = url.pathname.replace(/\/+$/, '');
  const isPqSessionTransition =
    normalizedPath === '/api/auth/logout' ||
    normalizedPath === '/api/auth/verify' ||
    normalizedPath === '/api/auth/login' ||
    normalizedPath === '/api/auth/passkey/authenticate/verify';
  if (res.ok && isPqSessionTransition && request.method === 'POST') {
    let shouldClearLegacy = normalizedPath === '/api/auth/logout';
    let pqMemberPayload: { id?: string; display_name?: string | null; email_verified?: boolean; email_verified_at?: string | null } | undefined;
    if (normalizedPath !== '/api/auth/logout') {
      try {
        const cloned = (await res.clone().json()) as {
          member?: { id?: string; display_name?: string | null; email_verified?: boolean; email_verified_at?: string | null };
        };
        pqMemberPayload = cloned?.member;
        if (pqMemberPayload && typeof pqMemberPayload.id === 'string') {
          shouldClearLegacy = true;
          if (pqMemberPayload.email_verified === true || pqMemberPayload.email_verified_at) {
            await ensureGuildMemberForPqSession(env, {
              id: pqMemberPayload.id,
              display_name: pqMemberPayload.display_name ?? null,
              email_verified_at: pqMemberPayload.email_verified_at ?? new Date().toISOString(),
            });
          }
        }
      } catch {
        // Non-blocking best-effort link; readPqAuthenticatedMember also links lazily.
      }
    }
    if (shouldClearLegacy) {
      const clearedLegacy = await revokeLegacySessionIfPresent(request, env);
      if (clearedLegacy) {
        const headers = new Headers(res.headers);
        headers.append('set-cookie', clearedLegacy);
        return wrap(
          new Response(res.body, {
            status: res.status,
            statusText: res.statusText,
            headers,
          })
        );
      }
    }
  }

  return wrap(res);
}

/**
 * Prunes expired PQ auth records and expired Webseidon SSO replay JTIs.
 */
export async function pruneGuildPqAuthRecords(
  env: WorkerEnv,
  now: Date = new Date()
): Promise<{ replayJtisDeleted: number; authPruned: boolean }> {
  if (!env.DB) return { replayJtisDeleted: 0, authPruned: false };
  const nowIso = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  let authPruned = false;
  try {
    await pruneExpiredAuthRecords(asPqD1Database(env.DB), now);
    authPruned = true;
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'pq_auth_prune_failed',
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
  const replayRes = await env.DB.prepare(
    'DELETE FROM federated_sso_replay_jtis WHERE expires_at <= ?1'
  )
    .bind(nowIso)
    .run();
  return {
    replayJtisDeleted: Number(replayRes.meta?.changes || 0),
    authPruned,
  };
}
