// SPDX-License-Identifier: Apache-2.0
// GitHub OAuth, explicit Demo Guest auth, HMAC-SHA256 session cookies, and CSRF/Origin verification.

import {
  SHA256_HEX_SIGNATURE_RE,
  signHmacSha256Hex,
  verifyHmacSha256Hex,
} from './domain.ts';
import {
  type AuthenticatedMember,
  type WorkerEnv,
  createSessionRecord,
  deleteSessionRecord,
  getMemberProfile,
  isAiAgentMemberHandle,
  readSessionMember,
  upsertMemberFromOAuth,
} from './db.ts';
import {
  readPqAuthenticatedMember,
  revokePqSessionIfPresent,
} from './pq-auth.ts';

export const SESSION_COOKIE_NAME = 'guildalf_session';
export const OAUTH_STATE_COOKIE_NAME = 'guildalf_oauth_state';
export const SESSION_TTL_SECONDS = 14 * 24 * 60 * 60; // 1209600 seconds (14 days)
export const OAUTH_STATE_TTL_SECONDS = 10 * 60;
export const DEMO_GUEST_HANDLE = 'demo-founder';
export const DEMO_GUEST_DISPLAY_NAME = 'Demo Founder';

const HEX_64_RE = /^[0-9a-f]{64}$/;
const GITHUB_HANDLE_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/;
const RESERVED_OAUTH_HANDLES = new Set(['guildalf-steward', DEMO_GUEST_HANDLE]);

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHexBytes(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

async function constantTimeEqual(aValue: string, bValue: string): Promise<boolean> {
  if (!aValue || !bValue) return false;
  const encoder = new TextEncoder();
  const [aDigest, bDigest] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(aValue)),
    crypto.subtle.digest('SHA-256', encoder.encode(bValue)),
  ]);
  const a = new Uint8Array(aDigest);
  const b = new Uint8Array(bDigest);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function parseCookies(request: Request): Map<string, string> {
  const cookies = new Map<string, string>();
  const rawHeader = request.headers.get('cookie');
  if (!rawHeader) return cookies;

  for (const part of rawHeader.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim();
    if (name) cookies.set(name, val);
  }
  return cookies;
}

function formatSessionCookie(value: string, maxAgeSeconds: number): string {
  return `${SESSION_COOKIE_NAME}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
}

function formatOAuthStateCookie(value: string, maxAgeSeconds: number): string {
  return `${OAUTH_STATE_COOKIE_NAME}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
}

function jsonNoStore(payload: unknown, status = 200, setCookies: string[] = []): Response {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  for (const cookie of setCookies) {
    headers.append('set-cookie', cookie);
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

function resolveAppOrigin(request: Request, env: WorkerEnv): string {
  if (env.SITE_URL) {
    try {
      return new URL(env.SITE_URL).origin;
    } catch {
      // Fall back to request origin when SITE_URL is invalid.
    }
  }
  return new URL(request.url).origin;
}

export function verifyCsrfOrigin(request: Request, env: WorkerEnv): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(request.url).origin);
  } catch {
    return false;
  }
  if (env.SITE_URL) {
    try {
      allowedOrigins.add(new URL(env.SITE_URL).origin);
    } catch {
      // Ignore malformed SITE_URL and rely on request URL origin.
    }
  }

  const originHeader = request.headers.get('origin');
  if (originHeader !== null) {
    if (!originHeader || originHeader === 'null') return false;
    try {
      return allowedOrigins.has(new URL(originHeader).origin);
    } catch {
      return false;
    }
  }

  const refererHeader = request.headers.get('referer');
  if (!refererHeader) return false;
  try {
    return allowedOrigins.has(new URL(refererHeader).origin);
  } catch {
    return false;
  }
}

export async function signSessionToken(
  secret: string,
  rawToken: string,
  signer: (secret: string, body: string) => Promise<string> = signHmacSha256Hex
): Promise<string> {
  if (!HEX_64_RE.test(rawToken)) {
    throw new Error('invalid_session_token_format');
  }
  const signature = await signer(secret, rawToken);
  if (!SHA256_HEX_SIGNATURE_RE.test(signature)) {
    throw new Error('session_signature_format_mismatch');
  }
  const sigHex = signature.slice('sha256='.length);
  return `${rawToken}.${sigHex}`;
}

export async function verifySignedSessionCookie(
  secret: string | undefined,
  cookieValue: string | undefined
): Promise<string | null> {
  if (!secret || !cookieValue) return null;
  const dotIndex = cookieValue.indexOf('.');
  if (dotIndex <= 0) return null;
  const rawToken = cookieValue.slice(0, dotIndex);
  const sigHex = cookieValue.slice(dotIndex + 1);
  if (!HEX_64_RE.test(rawToken) || !HEX_64_RE.test(sigHex)) {
    return null;
  }
  const valid = await verifyHmacSha256Hex(secret, rawToken, `sha256=${sigHex}`);
  return valid ? rawToken : null;
}

export async function issueMemberSessionCookie(
  env: WorkerEnv,
  memberHandle: string
): Promise<string> {
  if (!env.SESSION_SECRET) {
    throw new Error('session_secret_unconfigured');
  }
  const rawToken = randomHexBytes(32);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');

  await createSessionRecord(env, { tokenHash, memberHandle, expiresAt });
  const signedValue = await signSessionToken(env.SESSION_SECRET, rawToken);
  return formatSessionCookie(signedValue, SESSION_TTL_SECONDS);
}

export async function revokeLegacySessionIfPresent(
  request: Request,
  env: WorkerEnv
): Promise<string | null> {
  const cookies = parseCookies(request);
  const rawCookie = cookies.get(SESSION_COOKIE_NAME);
  if (!rawCookie) return null;
  const rawToken = await verifySignedSessionCookie(env.SESSION_SECRET, rawCookie);
  if (rawToken && env.DB) {
    const tokenHash = await sha256Hex(rawToken);
    await deleteSessionRecord(env, tokenHash);
  }
  return formatSessionCookie('', 0);
}

export async function readAuthenticatedMember(
  request: Request,
  env: WorkerEnv
): Promise<AuthenticatedMember | null> {
  if (!env.DB) return null;
  if (env.SESSION_SECRET) {
    const cookies = parseCookies(request);
    const rawToken = await verifySignedSessionCookie(
      env.SESSION_SECRET,
      cookies.get(SESSION_COOKIE_NAME)
    );
    if (rawToken) {
      const tokenHash = await sha256Hex(rawToken);
      const legacyMember = await readSessionMember(env, tokenHash);
      if (legacyMember) return legacyMember;
    }
  }
  return await readPqAuthenticatedMember(request, env);
}

export function handleGitHubLoginStart(request: Request, env: WorkerEnv): Response {
  if (!env.GITHUB_CLIENT_ID) {
    return jsonNoStore({ error: 'github_oauth_unconfigured' }, 503);
  }
  if (!env.SESSION_SECRET) {
    return jsonNoStore({ error: 'session_secret_unconfigured' }, 503);
  }

  const state = randomHexBytes(32);
  const redirectUri = `${resolveAppOrigin(request, env)}/auth/callback`;
  const authorizeUrl = new URL('https://github.com/login/oauth/authorize');
  authorizeUrl.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  authorizeUrl.searchParams.set('redirect_uri', redirectUri);
  authorizeUrl.searchParams.set('scope', 'read:user');
  authorizeUrl.searchParams.set('state', state);

  const headers = new Headers({
    location: authorizeUrl.toString(),
    'cache-control': 'no-store',
  });
  headers.append('set-cookie', formatOAuthStateCookie(state, OAUTH_STATE_TTL_SECONDS));
  return new Response(null, { status: 302, headers });
}

export async function handleGitHubCallback(
  request: Request,
  env: WorkerEnv,
  fetchFn: typeof fetch = fetch
): Promise<Response> {
  const clearStateCookie = formatOAuthStateCookie('', 0);
  if (!env.DB || !env.SESSION_SECRET || !env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return jsonNoStore({ error: 'github_oauth_unconfigured' }, 503, [clearStateCookie]);
  }

  const url = new URL(request.url);
  const queryState = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  const cookieState = parseCookies(request).get(OAUTH_STATE_COOKIE_NAME) || '';

  const stateMatches = await constantTimeEqual(queryState, cookieState);
  if (!stateMatches) {
    return jsonNoStore({ error: 'invalid_oauth_state' }, 403, [clearStateCookie]);
  }
  if (!code.trim()) {
    return jsonNoStore({ error: 'missing_oauth_code' }, 400, [clearStateCookie]);
  }

  const redirectUri = `${resolveAppOrigin(request, env)}/auth/callback`;
  const tokenRes = await fetchFn('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'user-agent': 'guildalf-worker',
    },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: redirectUri,
    }),
  });

  if (!tokenRes.ok) {
    return jsonNoStore({ error: 'oauth_token_exchange_failed' }, 401, [clearStateCookie]);
  }

  let tokenPayload: Record<string, unknown>;
  try {
    tokenPayload = (await tokenRes.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ error: 'oauth_token_exchange_failed' }, 401, [clearStateCookie]);
  }

  const accessToken = typeof tokenPayload.access_token === 'string' ? tokenPayload.access_token : '';
  if (!accessToken) {
    return jsonNoStore({ error: 'oauth_token_exchange_failed' }, 401, [clearStateCookie]);
  }

  const profileRes = await fetchFn('https://api.github.com/user', {
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'guildalf-worker',
    },
  });

  if (!profileRes.ok) {
    return jsonNoStore({ error: 'oauth_profile_fetch_failed' }, 401, [clearStateCookie]);
  }

  let profilePayload: Record<string, unknown>;
  try {
    profilePayload = (await profileRes.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ error: 'oauth_profile_fetch_failed' }, 401, [clearStateCookie]);
  }

  const login = typeof profilePayload.login === 'string' ? profilePayload.login.trim() : '';
  if (!GITHUB_HANDLE_RE.test(login)) {
    return jsonNoStore({ error: 'invalid_github_handle' }, 400, [clearStateCookie]);
  }
  if (RESERVED_OAUTH_HANDLES.has(login.toLowerCase()) || (await isAiAgentMemberHandle(env, login))) {
    return jsonNoStore({ error: 'reserved_or_agent_handle_forbidden' }, 403, [clearStateCookie]);
  }

  const rawName = typeof profilePayload.name === 'string' ? profilePayload.name.trim() : '';
  const displayName = (rawName || login).slice(0, 80);

  await upsertMemberFromOAuth(env, { handle: login, displayName });
  const clearedPqCookies = await revokePqSessionIfPresent(request, env);
  const sessionCookie = await issueMemberSessionCookie(env, login);

  const headers = new Headers({
    location: '/',
    'cache-control': 'no-store',
  });
  headers.append('set-cookie', clearStateCookie);
  for (const c of clearedPqCookies) headers.append('set-cookie', c);
  headers.append('set-cookie', sessionCookie);
  return new Response(null, { status: 302, headers });
}

function wantsHtmlRedirect(request: Request): boolean {
  const accept = request.headers.get('accept') || '';
  return accept.includes('text/html') && !accept.includes('application/json');
}

export async function handleLogout(request: Request, env: WorkerEnv): Promise<Response> {
  if (!verifyCsrfOrigin(request, env)) {
    return jsonNoStore({ error: 'csrf_origin_mismatch' }, 403);
  }

  const cookies = parseCookies(request);
  const rawToken = await verifySignedSessionCookie(
    env.SESSION_SECRET,
    cookies.get(SESSION_COOKIE_NAME)
  );
  if (rawToken && env.DB) {
    const tokenHash = await sha256Hex(rawToken);
    await deleteSessionRecord(env, tokenHash);
  }

  const clearedCookie = formatSessionCookie('', 0);
  const clearedPqCookies = await revokePqSessionIfPresent(request, env);
  const allClearedCookies = [clearedCookie, ...clearedPqCookies];
  if (wantsHtmlRedirect(request)) {
    const headers = new Headers({
      location: '/',
      'cache-control': 'no-store',
    });
    for (const c of allClearedCookies) headers.append('set-cookie', c);
    return new Response(null, { status: 303, headers });
  }

  return jsonNoStore({ ok: true }, 200, allClearedCookies);
}

export async function handleDemoLogin(request: Request, env: WorkerEnv): Promise<Response> {
  if (!verifyCsrfOrigin(request, env)) {
    return jsonNoStore({ error: 'csrf_origin_mismatch' }, 403);
  }
  if (env.DEMO_MODE !== 'true' || Boolean(env.GITHUB_CLIENT_ID)) {
    return jsonNoStore({ error: 'demo_mode_disabled' }, 403);
  }
  if (!env.DB || !env.SESSION_SECRET) {
    return jsonNoStore({ error: 'auth_storage_unconfigured' }, 503);
  }

  await upsertMemberFromOAuth(env, {
    handle: DEMO_GUEST_HANDLE,
    displayName: DEMO_GUEST_DISPLAY_NAME,
  });
  const clearedPqCookies = await revokePqSessionIfPresent(request, env);
  const sessionCookie = await issueMemberSessionCookie(env, DEMO_GUEST_HANDLE);
  if (wantsHtmlRedirect(request)) {
    const headers = new Headers({
      location: '/',
      'cache-control': 'no-store',
    });
    for (const c of clearedPqCookies) headers.append('set-cookie', c);
    headers.append('set-cookie', sessionCookie);
    return new Response(null, { status: 303, headers });
  }
  const member = await getMemberProfile(env, DEMO_GUEST_HANDLE);

  return jsonNoStore({ ok: true, member }, 200, [...clearedPqCookies, sessionCookie]);
}
