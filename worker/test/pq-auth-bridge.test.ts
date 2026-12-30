// SPDX-License-Identifier: Apache-2.0
// Tests for GL-1: @colorado-startups/post-quantum-encrypted-logins adoption,
// strict 403 RP/issuer guard, host-only cookies, optional Webseidon ML-DSA-65 SSO,
// and signed PII-free Quest and Tier Badge Bridge.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  bytesToBase64Url,
  exportMlDsa65PrivateSeed,
  exportMlKem768PrivateSeed,
  generateMlDsa65KeyPair,
  generateMlKem768KeyPair,
  signTokenV1Hmac,
} from '@colorado-startups/post-quantum-encrypted-logins/core';
import {
  buildFederationJwks,
  issueVerifiedMemberAssertionV2,
} from '@colorado-startups/post-quantum-encrypted-logins/federation';
import { generateTotpCode } from '@colorado-startups/post-quantum-encrypted-logins/totp';
import {
  BADGE_BRIDGE_HMAC_HEADER,
  BADGE_BRIDGE_PQ_HEADER,
  PQ_LOGGED_IN_COOKIE_NAME,
  PQ_SESSION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  handleRequest,
  handleWebseidonSso,
  pruneGuildPqAuthRecords,
  resolveGuildRpAndIssuer,
  verifyQuestBadgeBridgeWebhook,
  type D1DatabaseLike,
  type D1PreparedLike,
  type D1RunResultLike,
  type WorkerEnv,
} from '../src/index.ts';
import type { AuthEmailDispatch } from '@colorado-startups/post-quantum-encrypted-logins/cloudflare-d1';
import { handlePqAuthRequest } from '../src/pq-auth.ts';
import { handleBadgeBridgeSync } from '../src/badge-bridge.ts';

const GUILD_ORIGIN = 'https://guild.coloradostartups.org';
const WEBSITE_ORIGIN = 'https://coloradostartups.org';
const TEST_SESSION_SECRET = 'test-guildalf-session-secret-0123456789abcdef0123456789';
const TEST_PEPPER = 'test-guildalf-password-pepper-0123456789abcdef';
const TEST_BRIDGE_SECRET = 'test-guildalf-bridge-hmac-secret-0123456789abcdef';

function createPqHarness(overrides: Partial<WorkerEnv> = {}) {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  for (const file of [
    '0001_init.sql',
    '0002_seed_colorado.sql',
    '0003_trophies_adventures.sql',
    '0004_update_region_summaries.sql',
    '0005_therma_caldera_helios_mesa.sql',
    '0006_hero_agent_disclosure.sql',
    '0007_decision_152_regions.sql',
    '0008_level_labels.sql',
    '0009_pq_auth_and_badge_bridge.sql',
  ]) {
    sqlite.exec(readFileSync(resolve(__dirname, `../migrations/${file}`), 'utf8'));
  }

  const runSyncMap = new WeakMap<D1PreparedLike, () => D1RunResultLike>();
  const db: D1DatabaseLike = {
    prepare(query: string): D1PreparedLike {
      let params: SQLInputValue[] = [];
      const execRunSync = (): D1RunResultLike => {
        const compiled = sqlite.prepare(query);
        if (/\bRETURNING\b/i.test(query)) {
          const rows = compiled.all(...params) as Record<string, unknown>[];
          return {
            success: true,
            results: rows,
            meta: {
              changes: rows.length,
              last_row_id: 0,
            },
          } as D1RunResultLike;
        }
        const info = compiled.run(...params);
        return {
          success: true,
          results: [],
          meta: {
            changes: Number(info.changes || 0),
            last_row_id: Number(info.lastInsertRowid || 0),
          },
        } as D1RunResultLike;
      };
      const stmt: D1PreparedLike = {
        bind(...values: unknown[]) {
          params = values as SQLInputValue[];
          return stmt;
        },
        async all<T = Record<string, unknown>>() {
          return { results: sqlite.prepare(query).all(...params) as T[] };
        },
        async first<T = Record<string, unknown>>() {
          return (sqlite.prepare(query).get(...params) as T | undefined) ?? null;
        },
        async run() {
          return execRunSync();
        },
      };
      runSyncMap.set(stmt, execRunSync);
      return stmt;
    },
    async batch(statements: D1PreparedLike[]): Promise<D1RunResultLike[]> {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const out: D1RunResultLike[] = [];
        for (const stmt of statements) {
          const fn = runSyncMap.get(stmt);
          if (!fn) throw new Error('unknown_prepared_statement');
          out.push(fn());
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };

  const env: WorkerEnv = {
    DB: db,
    COMMUNITY_NAME: 'Colorado Startups',
    SITE_URL: GUILD_ORIGIN,
    MAIN_SITE_URL: WEBSITE_ORIGIN,
    SESSION_SECRET: TEST_SESSION_SECRET,
    PASSWORD_PEPPER: TEST_PEPPER,
    ...overrides,
  };
  return { sqlite, env };
}

async function generateTestSeeds() {
  const dsaPair = await generateMlDsa65KeyPair();
  const dsaSeed = await exportMlDsa65PrivateSeed(dsaPair.privateKey);
  const kemPair = await generateMlKem768KeyPair();
  const kemSeed = await exportMlKem768PrivateSeed(kemPair.privateKey);
  return {
    dsaPair,
    dsaSeedB64: dsaSeed,
    kemPair,
    kemSeedB64: kemSeed,
  };
}

function cookiePair(setCookie: string): string {
  return setCookie.split(';', 1)[0];
}

function assertHostOnlyCookie(setCookie: string, expectedName: string): void {
  assert.ok(setCookie.startsWith(`${expectedName}=`), `Expected cookie ${expectedName}, got: ${setCookie}`);
  assert.equal(/;\s*domain=/i.test(setCookie), false, `Cookie must be host-only (no Domain=): ${setCookie}`);
  assert.match(setCookie, /;\s*Secure/i, `Cookie must set Secure: ${setCookie}`);
  assert.match(setCookie, /;\s*SameSite=Lax/i, `Cookie must set SameSite=Lax: ${setCookie}`);
  assert.match(setCookie, /;\s*Path=\//i, `Cookie must set Path=/: ${setCookie}`);
}

test('403 RP/issuer guard blocks host website and untrusted hosts while allowing Guild origin', async () => {
  const seeds = await generateTestSeeds();
  const { sqlite, env } = createPqHarness({
    PQ_SIGNING_SEED_V2: seeds.dsaSeedB64,
    PQ_KEM_PRIVATE_SEED_V1: seeds.kemSeedB64,
  });
  try {
    assert.ok(resolveGuildRpAndIssuer(new Request(`${GUILD_ORIGIN}/api/auth/status`), env));
    assert.equal(resolveGuildRpAndIssuer(new Request(`${WEBSITE_ORIGIN}/api/auth/status`), env), null);
    assert.equal(resolveGuildRpAndIssuer(new Request(`https://www.coloradostartups.org/api/auth/status`), env), null);
    assert.equal(resolveGuildRpAndIssuer(new Request(`https://evil.example.org/api/auth/status`), env), null);

    for (const badHost of [
      'https://coloradostartups.org',
      'https://www.coloradostartups.org',
      'https://community.coloradostartups.org',
      'https://evil.example.org',
    ]) {
      for (const path of [
        '/api/auth/status',
        '/api/auth/passkey/register/options',
        '/.well-known/jwks.json',
        '/auth/webseidon/sso',
        '/api/bridge/badges/sync',
      ]) {
        const method = path === '/api/auth/status' || path === '/.well-known/jwks.json' ? 'GET' : 'POST';
        const res = await handleRequest(
          new Request(`${badHost}${path}`, { method, headers: { origin: badHost } }),
          env
        );
        assert.equal(res.status, 403, `Expected 403 for ${method} ${badHost}${path}`);
        const data = (await res.json()) as { error: string };
        assert.equal(data.error, 'forbidden_rp_or_issuer');
      }
    }

    // Website cs_session cookie must never authenticate Guildalf endpoints.
    const isoRes = await handleRequest(
      new Request(`${GUILD_ORIGIN}/api/me`, {
        headers: { cookie: 'cs_session=foreign-website-session-token-1234567890' },
      }),
      env
    );
    assert.equal(isoRes.status, 401);

    // Self-issuer loop must return 403.
    const selfIssuerEnv = { ...env, WEBSEIDON_SSO_ISSUER: GUILD_ORIGIN };
    const selfRes = await handleRequest(
      new Request(`${GUILD_ORIGIN}/auth/webseidon/sso`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN },
      }),
      selfIssuerEnv
    );
    assert.equal(selfRes.status, 403);
    assert.equal(((await selfRes.json()) as { error: string }).error, 'forbidden_sso_issuer');

    // Standalone Guild with WEBSEIDON_SSO_ISSUER unset returns 503 cleanly.
    const standaloneSso = await handleRequest(
      new Request(`${GUILD_ORIGIN}/auth/webseidon/sso`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN },
      }),
      env
    );
    assert.equal(standaloneSso.status, 503);
    assert.equal(((await standaloneSso.json()) as { error: string }).error, 'webseidon_sso_disabled');
  } finally {
    sqlite.close();
  }
});

test('Standalone Guild PQ auth: join, verify, host-only cookies, passkeys, TOTP, AI connectors, JWKS, and logout', async () => {
  const seeds = await generateTestSeeds();
  const { sqlite, env } = createPqHarness({
    PQ_SIGNING_SEED_V2: seeds.dsaSeedB64,
    PQ_SIGNING_KID: 'guild-dsa-test-1',
    PQ_KEM_PRIVATE_SEED_V1: seeds.kemSeedB64,
    PQ_KEM_KID: 'guild-kem-test-1',
    GITHUB_OAUTH_CLIENT_ID: 'gh-client-id-test',
    GITHUB_OAUTH_CLIENT_SECRET: 'gh-client-secret-test',
  });
  const sentEmails: AuthEmailDispatch[] = [];
  const fixedNow = new Date('2026-12-30T15:00:00Z');
  const opts = {
    now: () => fixedNow,
    onSendAuthEmail: (dispatch: AuthEmailDispatch) => {
      sentEmails.push(dispatch);
    },
  };

  try {
    // 1. Public JWKS exposes AKP ML-DSA-65 public key only.
    const jwksRes = await handleRequest(new Request(`${GUILD_ORIGIN}/.well-known/jwks.json`), env);
    assert.equal(jwksRes.status, 200);
    const jwks = (await jwksRes.json()) as { keys: Array<Record<string, unknown>> };
    assert.equal(jwks.keys.length, 1);
    assert.equal(jwks.keys[0].kty, 'AKP');
    assert.equal(jwks.keys[0].alg, 'ML-DSA-65');
    assert.equal(jwks.keys[0].kid, 'guild-dsa-test-1');
    assert.equal(Object.hasOwn(jwks.keys[0], 'priv'), false);
    assert.equal(Object.hasOwn(jwks.keys[0], 'd'), false);

    // 2. OAuth 2.1 AI Connector discovery metadata works with DB bound.
    const asMetaRes = await handleRequest(
      new Request(`${GUILD_ORIGIN}/.well-known/oauth-authorization-server`),
      env
    );
    assert.equal(asMetaRes.status, 200);
    const prmRes = await handleRequest(
      new Request(`${GUILD_ORIGIN}/.well-known/oauth-protected-resource`),
      env
    );
    assert.equal(prmRes.status, 200);
    const appsRes = await handleRequest(new Request(`${GUILD_ORIGIN}/api/ai-oauth/apps`), env);
    assert.equal(appsRes.status, 200);
    const providersRes = await handleRequest(
      new Request(`${GUILD_ORIGIN}/api/auth/oauth/providers`),
      env
    );
    assert.equal(providersRes.status, 200);

    // 3. Join standalone Guild account with password.
    const joinRes = await handlePqAuthRequest(
      new Request(`${GUILD_ORIGIN}/api/auth/join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: GUILD_ORIGIN },
        body: JSON.stringify({
          email: 'builder@example.org',
          display_name: 'Peak Builder',
          password: 'correct-horse-battery-staple-99',
        }),
      }),
      env,
      undefined,
      opts
    );
    assert.equal(joinRes.status, 200);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].purpose, 'verify_email');

    // 4. Verify email -> receives host-only guildalf_pq_session & guildalf_pq_logged_in cookies.
    const verifyRes = await handlePqAuthRequest(
      new Request(`${GUILD_ORIGIN}/api/auth/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: GUILD_ORIGIN },
        body: JSON.stringify({ token: sentEmails[0].token }),
      }),
      env,
      undefined,
      opts
    );
    assert.equal(verifyRes.status, 200);
    const setCookies = verifyRes.headers.getSetCookie();
    const pqSessionCookie = setCookies.find((c) => c.startsWith(`${PQ_SESSION_COOKIE_NAME}=`));
    const pqHintCookie = setCookies.find((c) => c.startsWith(`${PQ_LOGGED_IN_COOKIE_NAME}=`));
    assert.ok(pqSessionCookie);
    assert.ok(pqHintCookie);
    assertHostOnlyCookie(pqSessionCookie, PQ_SESSION_COOKIE_NAME);
    assertHostOnlyCookie(pqHintCookie, PQ_LOGGED_IN_COOKIE_NAME);
    assert.match(pqSessionCookie, /;\s*HttpOnly/i);
    assert.ok(verifyRes.headers.get('X-PQ-TLS-Status'));

    const cookieHeader = `${cookiePair(pqSessionCookie)}; ${cookiePair(pqHintCookie)}`;

    // 5. Guildalf /api/me authenticates via guildalf_pq_session without exposing email.
    const meRes = await handleRequest(
      new Request(`${GUILD_ORIGIN}/api/me`, { headers: { cookie: cookieHeader } }),
      env
    );
    assert.equal(meRes.status, 200);
    const meText = await meRes.text();
    assert.equal(meText.includes('builder@example.org'), false, 'Guildalf /api/me must not expose email');
    const meJson = JSON.parse(meText) as { member: { handle: string; displayName: string } };
    assert.match(meJson.member.handle, /^founder-/);
    assert.equal(meJson.member.displayName, 'Peak Builder');

    // 6. WebAuthn L3 passkey registration options lock rp.id to guild.coloradostartups.org and advertise COSE -49/-48/-50.
    const regOptsRes = await handlePqAuthRequest(
      new Request(`${GUILD_ORIGIN}/api/auth/passkey/register/options`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: GUILD_ORIGIN, cookie: cookieHeader },
        body: JSON.stringify({}),
      }),
      env,
      undefined,
      opts
    );
    assert.equal(regOptsRes.status, 200);
    const regOptsBody = (await regOptsRes.json()) as {
      options: { rp: { id: string }; pubKeyCredParams: Array<{ alg: number }> };
    };
    assert.equal(regOptsBody.options.rp.id, 'guild.coloradostartups.org');
    const algs = regOptsBody.options.pubKeyCredParams.map((p) => p.alg);
    assert.ok(algs.includes(-49));
    assert.ok(algs.includes(-48));
    assert.ok(algs.includes(-50));

    // 7. ML-KEM-768 encrypted TOTP enroll -> confirm -> verify returns ML-DSA-65 step-up token.
    const totpEnrollRes = await handlePqAuthRequest(
      new Request(`${GUILD_ORIGIN}/api/auth/totp/enroll`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: GUILD_ORIGIN, cookie: cookieHeader },
        body: JSON.stringify({}),
      }),
      env,
      undefined,
      opts
    );
    assert.equal(totpEnrollRes.status, 201);
    const totpEnroll = (await totpEnrollRes.json()) as { secret: string };
    assert.ok(totpEnroll.secret);
    const totpRow = sqlite
      .prepare('SELECT encrypted_secret FROM member_totp_factors')
      .get() as { encrypted_secret: string };
    assert.ok(totpRow.encrypted_secret.startsWith('pqe1.'), 'TOTP secret must be ML-KEM-768 pqe1 envelope encrypted');

    const { code: totpCode } = await generateTotpCode(totpEnroll.secret, {
      timestampSeconds: Math.floor(fixedNow.getTime() / 1000),
    });
    const totpConfirmRes = await handlePqAuthRequest(
      new Request(`${GUILD_ORIGIN}/api/auth/totp/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: GUILD_ORIGIN, cookie: cookieHeader },
        body: JSON.stringify({ code: totpCode }),
      }),
      env,
      undefined,
      opts
    );
    assert.equal(totpConfirmRes.status, 200);
    const totpConfirm = (await totpConfirmRes.json()) as { recovery_codes: string[] };
    assert.ok(totpConfirm.recovery_codes.length >= 8);

    // Next step TOTP verify produces ML-DSA-65 step_up_token.
    const { code: nextCode } = await generateTotpCode(totpEnroll.secret, {
      timestampSeconds: Math.floor(fixedNow.getTime() / 1000) + 30,
    });
    const totpVerifyRes = await handlePqAuthRequest(
      new Request(`${GUILD_ORIGIN}/api/auth/totp/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: GUILD_ORIGIN, cookie: cookieHeader },
        body: JSON.stringify({ code: nextCode }),
      }),
      { ...env },
      undefined,
      { ...opts, now: () => new Date(fixedNow.getTime() + 30_000) }
    );
    assert.equal(totpVerifyRes.status, 200);
    const totpVerifyBody = (await totpVerifyRes.json()) as { ok: boolean; method: string; step_up_token: string };
    assert.equal(totpVerifyBody.ok, true);
    assert.equal(totpVerifyBody.method, 'totp');
    assert.ok(totpVerifyBody.step_up_token.startsWith('v2.'));

    // 8. Graceful 503 when PQ_KEM_PRIVATE_SEED_V1 is unset.
    const noKemEnv = { ...env, PQ_KEM_PRIVATE_SEED_V1: undefined };
    const noKemRes = await handleRequest(
      new Request(`${GUILD_ORIGIN}/api/auth/totp/enroll`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN, cookie: cookieHeader },
      }),
      noKemEnv
    );
    assert.equal(noKemRes.status, 503);
    assert.equal(((await noKemRes.json()) as { error: string }).error, 'totp_unconfigured');

    // 9. Logout clears guildalf_pq_session & guildalf_pq_logged_in cookies.
    const logoutRes = await handleRequest(
      new Request(`${GUILD_ORIGIN}/auth/logout`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN, cookie: cookieHeader },
      }),
      env
    );
    assert.equal(logoutRes.status, 200);
    const afterLogoutMe = await handleRequest(
      new Request(`${GUILD_ORIGIN}/api/me`, { headers: { cookie: cookieHeader } }),
      env
    );
    assert.equal(afterLogoutMe.status, 401);
  } finally {
    sqlite.close();
  }
});

test('Optional Webseidon ML-DSA-65 PQ SSO enforces remote JWKS rotation, replay protection, and strict claims', async () => {
  const webseidonKey1 = await generateMlDsa65KeyPair();
  const webseidonKey2 = await generateMlDsa65KeyPair();
  const guildSeeds = await generateTestSeeds();
  const fixedNowSec = Math.floor(new Date('2026-12-30T15:00:00Z').getTime() / 1000);

  let activeJwksDoc = await buildFederationJwks({
    mlDsa65Keys: [{ kid: 'ws-kid-1', publicKey: webseidonKey1.publicKey }],
  });
  let jwksFetchCount = 0;

  const mockFetch = async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    assert.equal(url, `${WEBSITE_ORIGIN}/.well-known/jwks.json`);
    jwksFetchCount += 1;
    return new Response(JSON.stringify(activeJwksDoc), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const { sqlite, env } = createPqHarness({
    PQ_SIGNING_SEED_V2: guildSeeds.dsaSeedB64,
    WEBSEIDON_SSO_ISSUER: WEBSITE_ORIGIN,
    WEBSEIDON_SSO_JWKS_URL: `${WEBSITE_ORIGIN}/.well-known/jwks.json`,
    WEBSEIDON_SSO_AUDIENCE: 'guildalf',
  });

  try {
    // 1. Valid assertion signed by ws-kid-1 succeeds and sets host-only guildalf_session cookie.
    const validToken = await issueVerifiedMemberAssertionV2(
      {
        sub: 'ws-member-001',
        iss: WEBSITE_ORIGIN,
        aud: 'guildalf',
        emailVerified: true,
        jti: 'jti-valid-001',
        displayName: 'Summit Founder',
        scopes: ['guild:verify'],
      },
      { kid: 'ws-kid-1', privateKey: webseidonKey1.privateKey },
      { nowSeconds: fixedNowSec, ttlSeconds: 300 }
    );

    const ssoRes = await handleWebseidonSso(
      new Request(`${GUILD_ORIGIN}/auth/webseidon/sso`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN, 'X-CS-Verified-Session': validToken },
      }),
      env,
      { now: () => new Date(fixedNowSec * 1000), fetchImpl: mockFetch }
    );
    assert.equal(ssoRes.status, 200);
    assert.equal(jwksFetchCount, 1);
    const ssoCookie = ssoRes.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
    const clearedPqCookie = ssoRes.headers.getSetCookie().find((c) => c.startsWith(`${PQ_SESSION_COOKIE_NAME}=`));
    assert.ok(ssoCookie);
    assert.ok(clearedPqCookie && /Max-Age=0/i.test(clearedPqCookie), 'SSO sign-in must clear prior PQ session cookie');
    assertHostOnlyCookie(ssoCookie, SESSION_COOKIE_NAME);
    const ssoBody = (await ssoRes.json()) as {
      ok: boolean;
      member: { handle: string; displayName: string };
      sso: { kid: string; algorithm: string; version: string };
    };
    assert.equal(ssoBody.ok, true);
    assert.equal(ssoBody.sso.kid, 'ws-kid-1');
    assert.equal(ssoBody.sso.algorithm, 'ML-DSA-65');
    assert.equal(ssoBody.sso.version, 'v2');
    assert.match(ssoBody.member.handle, /^member-/);

    // 2. Replaying the same jti is rejected with 401 assertion_replayed.
    const replayRes = await handleWebseidonSso(
      new Request(`${GUILD_ORIGIN}/auth/webseidon/sso`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN, 'X-CS-Verified-Session': validToken },
      }),
      env,
      { now: () => new Date(fixedNowSec * 1000), fetchImpl: mockFetch }
    );
    assert.equal(replayRes.status, 401);
    assert.equal(((await replayRes.json()) as { error: string }).error, 'assertion_replayed');

    // 3. Key rotation to ws-kid-2 succeeds automatically via remote JWKS fetch.
    activeJwksDoc = await buildFederationJwks({
      mlDsa65Keys: [
        { kid: 'ws-kid-1', publicKey: webseidonKey1.publicKey },
        { kid: 'ws-kid-2', publicKey: webseidonKey2.publicKey },
      ],
    });
    const rotatedToken = await issueVerifiedMemberAssertionV2(
      {
        sub: 'ws-member-001',
        iss: WEBSITE_ORIGIN,
        aud: 'guildalf',
        emailVerified: true,
        jti: 'jti-rotated-002',
        scopes: ['guild:verify'],
      },
      { kid: 'ws-kid-2', privateKey: webseidonKey2.privateKey },
      { nowSeconds: fixedNowSec, ttlSeconds: 300 }
    );
    const rotatedRes = await handleWebseidonSso(
      new Request(`${GUILD_ORIGIN}/auth/webseidon/sso`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN, 'X-CS-Verified-Session': rotatedToken },
      }),
      env,
      { now: () => new Date(fixedNowSec * 1000), fetchImpl: mockFetch }
    );
    assert.equal(rotatedRes.status, 200);
    const rotatedBody = (await rotatedRes.json()) as { member: { handle: string }; sso: { kid: string } };
    assert.equal(rotatedBody.member.handle, ssoBody.member.handle);
    assert.equal(rotatedBody.sso.kid, 'ws-kid-2');

    // 4. Rejects wrong aud (403), wrong iss (403), missing scope (403), unverified email (403), HMAC v1 (401).
    const badAud = await issueVerifiedMemberAssertionV2(
      { sub: 'ws-member-002', iss: WEBSITE_ORIGIN, aud: 'perkules', emailVerified: true, scopes: ['guild:verify'] },
      { kid: 'ws-kid-2', privateKey: webseidonKey2.privateKey },
      { nowSeconds: fixedNowSec, ttlSeconds: 300 }
    );
    assert.equal(
      (
        await handleWebseidonSso(
          new Request(`${GUILD_ORIGIN}/auth/webseidon/sso`, {
            method: 'POST',
            headers: { origin: GUILD_ORIGIN, 'X-CS-Verified-Session': badAud },
          }),
          env,
          { now: () => new Date(fixedNowSec * 1000), fetchImpl: mockFetch }
        )
      ).status,
      403
    );

    const badScope = await issueVerifiedMemberAssertionV2(
      { sub: 'ws-member-002', iss: WEBSITE_ORIGIN, aud: 'guildalf', emailVerified: true, scopes: ['openid'] },
      { kid: 'ws-kid-2', privateKey: webseidonKey2.privateKey },
      { nowSeconds: fixedNowSec, ttlSeconds: 300 }
    );
    assert.equal(
      (
        await handleWebseidonSso(
          new Request(`${GUILD_ORIGIN}/auth/webseidon/sso`, {
            method: 'POST',
            headers: { origin: GUILD_ORIGIN, 'X-CS-Verified-Session': badScope },
          }),
          env,
          { now: () => new Date(fixedNowSec * 1000), fetchImpl: mockFetch }
        )
      ).status,
      403
    );

    const unverifiedEmail = await issueVerifiedMemberAssertionV2(
      { sub: 'ws-member-003', iss: WEBSITE_ORIGIN, aud: 'guildalf', emailVerified: false, scopes: ['guild:verify'] },
      { kid: 'ws-kid-2', privateKey: webseidonKey2.privateKey },
      { nowSeconds: fixedNowSec, ttlSeconds: 300, requireEmailVerified: false }
    );
    assert.equal(
      (
        await handleWebseidonSso(
          new Request(`${GUILD_ORIGIN}/auth/webseidon/sso`, {
            method: 'POST',
            headers: { origin: GUILD_ORIGIN, 'X-CS-Verified-Session': unverifiedEmail },
          }),
          env,
          { now: () => new Date(fixedNowSec * 1000), fetchImpl: mockFetch }
        )
      ).status,
      403
    );

    const legacyV1 = await signTokenV1Hmac(
      { sub: 'ws-member-004', iss: WEBSITE_ORIGIN, aud: 'guildalf', emailVerified: true, scopes: ['guild:verify'] },
      { kid: 'legacy-1', secret: bytesToBase64Url(new Uint8Array(32).fill(7)) },
      { nowSeconds: fixedNowSec, ttlSeconds: 300 }
    );
    assert.equal(
      (
        await handleWebseidonSso(
          new Request(`${GUILD_ORIGIN}/auth/webseidon/sso`, {
            method: 'POST',
            headers: { origin: GUILD_ORIGIN, 'X-CS-Verified-Session': legacyV1 },
          }),
          env,
          { now: () => new Date(fixedNowSec * 1000), fetchImpl: mockFetch }
        )
      ).status,
      401
    );

    // 5. Scheduled cleanup removes expired replay JTIs.
    const pruned = await pruneGuildPqAuthRecords(env, new Date((fixedNowSec + 3600) * 1000));
    assert.equal(pruned.authPruned, true);
    assert.ok(pruned.replayJtisDeleted >= 2);
  } finally {
    sqlite.close();
  }
});

test('Signed one-way Quest & Tier Badge Bridge emits verified ML-DSA-65 + HMAC payloads with zero PII or dollars', async () => {
  const guildSeeds = await generateTestSeeds();
  const wsKey = await generateMlDsa65KeyPair();
  const wsJwks = await buildFederationJwks({
    mlDsa65Keys: [{ kid: 'ws-kid-bridge', publicKey: wsKey.publicKey }],
  });
  const webhookCalls: Array<{ url: string; headers: Headers; body: string }> = [];

  const { sqlite, env } = createPqHarness({
    PQ_SIGNING_SEED_V2: guildSeeds.dsaSeedB64,
    PQ_SIGNING_KID: 'guild-bridge-dsa-1',
    WEBSEIDON_SSO_ISSUER: WEBSITE_ORIGIN,
    WEBSEIDON_SSO_PUBLIC_JWKS_JSON: JSON.stringify(wsJwks),
    QUEST_BADGE_BRIDGE_WEBHOOK_URL: `${WEBSITE_ORIGIN}/api/guild/badges/webhook`,
    QUEST_BADGE_BRIDGE_SECRET: TEST_BRIDGE_SECRET,
  });

  try {
    // Sign in via Webseidon SSO so federated_subject is linked.
    const nowSec = Math.floor(Date.now() / 1000);
    const ssoToken = await issueVerifiedMemberAssertionV2(
      {
        sub: 'ws-sub-badge-99',
        iss: WEBSITE_ORIGIN,
        aud: 'guildalf',
        emailVerified: true,
        jti: 'jti-bridge-99',
        scopes: ['guild:verify'],
      },
      { kid: 'ws-kid-bridge', privateKey: wsKey.privateKey },
      { nowSeconds: nowSec, ttlSeconds: 300 }
    );
    const ssoRes = await handleRequest(
      new Request(`${GUILD_ORIGIN}/auth/webseidon/sso`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN, 'X-CS-Verified-Session': ssoToken },
      }),
      env
    );
    assert.equal(ssoRes.status, 200);
    const cookie = cookiePair(
      ssoRes.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`))!
    );
    const ssoBody = (await ssoRes.json()) as { member: { handle: string } };

    // Set private financial metrics -> Level 3 Timberline, Capital-Led (webhook disabled during unit update to avoid real egress).
    const updateRes = await handleRequest(
      new Request(`${GUILD_ORIGIN}/api/me`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: GUILD_ORIGIN, cookie },
        body: JSON.stringify({
          annual_revenue_usd: 550000,
          total_capital_usd: 1200000,
        }),
      }),
      { ...env, QUEST_BADGE_BRIDGE_WEBHOOK_URL: undefined }
    );
    assert.equal(updateRes.status, 200);

    // Trigger signed bridge sync with mock webhook receiver.
    const syncRes = await handleBadgeBridgeSync(
      new Request(`${GUILD_ORIGIN}/api/bridge/badges/sync`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN, cookie },
      }),
      env,
      {
        fetchImpl: async (input, init) => {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
          webhookCalls.push({
            url,
            headers: new Headers(init?.headers),
            body: String(init?.body || ''),
          });
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      }
    );
    assert.equal(syncRes.status, 200);
    assert.equal(webhookCalls.length, 1);
    const call = webhookCalls[0];
    assert.equal(call.url, `${WEBSITE_ORIGIN}/api/guild/badges/webhook`);
    assert.equal(call.body.includes('550000'), false);
    assert.equal(call.body.includes('1200000'), false);
    assert.equal(call.body.includes('private_metric_usd'), false);
    assert.equal(call.body.includes('annual_revenue_usd'), false);
    assert.equal(call.body.includes('total_capital_usd'), false);
    assert.equal(call.body.includes('@'), false);

    const verified = await verifyQuestBadgeBridgeWebhook({
      rawBody: call.body,
      expectedIssuer: GUILD_ORIGIN,
      pqSignature: call.headers.get(BADGE_BRIDGE_PQ_HEADER),
      hmacSignature: call.headers.get(BADGE_BRIDGE_HMAC_HEADER),
      mlDsa65Keys: [{ kid: 'guild-bridge-dsa-1', publicKey: guildSeeds.dsaPair.publicKey }],
      hmacSecret: TEST_BRIDGE_SECRET,
    });
    assert.equal(verified.ok, true);
    assert.deepEqual(verified.verifiedWith, ['ml-dsa-65', 'hmac-sha256']);
    assert.equal(verified.payload?.member_handle, ssoBody.member.handle);
    assert.equal(verified.payload?.federated_subject, 'ws-sub-badge-99');
    assert.equal(verified.payload?.tier_code, 'L3');
    assert.equal(verified.payload?.tier_label, 'Level 3');
    assert.equal(verified.payload?.tier_name, 'Timberline');
    assert.equal(verified.payload?.track, 'capital_led');
    assert.deepEqual(verified.payload?.privacy, {
      public_financial_figures: false,
      pii_excluded: true,
    });

    // Delivery audit row recorded for exact delivery_id.
    const auditRow = sqlite
      .prepare('SELECT status, http_status, tier_code FROM quest_badge_bridge_deliveries WHERE delivery_id = ?')
      .get(verified.payload!.delivery_id) as { status: string; http_status: number; tier_code: string };
    assert.equal(auditRow.status, 'delivered');
    assert.equal(auditRow.http_status, 200);
    assert.equal(auditRow.tier_code, 'L3');

    // Stripping PQ signature header when ML-DSA-65 verification keys are expected must fail closed.
    const downgrade = await verifyQuestBadgeBridgeWebhook({
      rawBody: call.body,
      expectedIssuer: GUILD_ORIGIN,
      pqSignature: null,
      hmacSignature: call.headers.get(BADGE_BRIDGE_HMAC_HEADER),
      mlDsa65Keys: [{ kid: 'guild-bridge-dsa-1', publicKey: guildSeeds.dsaPair.publicKey }],
      hmacSecret: TEST_BRIDGE_SECRET,
    });
    assert.equal(downgrade.ok, false);
    assert.equal(downgrade.error, 'pq_signature_required');

    // Corrupt PQ_SIGNING_SEED_V2 must fail closed (503) instead of silently falling back to HMAC-only.
    const corruptSeedRes = await handleBadgeBridgeSync(
      new Request(`${GUILD_ORIGIN}/api/bridge/badges/sync`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN, cookie },
      }),
      { ...env, PQ_SIGNING_SEED_V2: 'not-a-valid-seed' },
      { fetchImpl: async () => { throw new Error('should_not_deliver_with_corrupt_pq_seed'); } }
    );
    assert.equal(corruptSeedRes.status, 503);
    assert.equal(((await corruptSeedRes.json()) as { status: string }).status, 'unconfigured_signing_key');

    // Rejected CSRF on /api/auth/logout must NOT clear legacy guildalf_session.
    const badLogout = await handleRequest(
      new Request(`${GUILD_ORIGIN}/api/auth/logout`, {
        method: 'POST',
        headers: { origin: 'https://evil.example.org', cookie },
      }),
      env
    );
    assert.equal(badLogout.status, 403);
    assert.equal(
      badLogout.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)),
      false
    );

    // Metadata/private IP webhook URLs must be rejected (SSRF protection).
    const ssrfRes = await handleBadgeBridgeSync(
      new Request(`${GUILD_ORIGIN}/api/bridge/badges/sync`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN, cookie },
      }),
      { ...env, QUEST_BADGE_BRIDGE_WEBHOOK_URL: 'https://169.254.169.254/hook' },
      {
        fetchImpl: async () => {
          throw new Error('should_not_fetch_metadata_ip');
        },
      }
    );
    assert.equal(ssrfRes.status, 502);
    assert.equal(((await ssrfRes.json()) as { status: string }).status, 'invalid_webhook_url');

    // Standalone mode with webhook URL unset makes zero outbound requests.
    const disabledRes = await handleBadgeBridgeSync(
      new Request(`${GUILD_ORIGIN}/api/bridge/badges/sync`, {
        method: 'POST',
        headers: { origin: GUILD_ORIGIN, cookie },
      }),
      { ...env, QUEST_BADGE_BRIDGE_WEBHOOK_URL: undefined },
      {
        fetchImpl: async () => {
          throw new Error('should_not_fetch_when_disabled');
        },
      }
    );
    assert.equal(disabledRes.status, 200);
    assert.equal(((await disabledRes.json()) as { status: string }).status, 'disabled');
  } finally {
    sqlite.close();
  }
});

test('SSR /login and /security pages render with strict CSP, sequential headings, and zero dashes', async () => {
  const { sqlite, env } = createPqHarness({
    WEBSEIDON_SSO_ISSUER: WEBSITE_ORIGIN,
    QUEST_BADGE_BRIDGE_WEBHOOK_URL: `${WEBSITE_ORIGIN}/api/guild/badges/webhook`,
  });
  try {
    for (const path of ['/login', '/security']) {
      const res = await handleRequest(new Request(`${GUILD_ORIGIN}${path}`), env);
      assert.equal(res.status, 200, `Expected 200 on ${path}`);
      const csp = res.headers.get('content-security-policy') || '';
      assert.match(csp, /script-src 'self' https:\/\/static\.cloudflareinsights\.com/);
      assert.ok(!csp.includes("'unsafe-inline'"));
      assert.ok(res.headers.get('X-PQ-TLS-Status'));
      const html = await res.text();
      assert.equal(/\u2014/.test(html), false, `Em dash found on ${path}`);
      assert.equal(/ \u2013 /.test(html), false, `Spaced en dash found on ${path}`);
      assert.equal(/<[a-z][^>]*\son[a-z]+\s*=/i.test(html), false, `Inline handler found on ${path}`);
      assert.equal(/<[a-z][^>]*\sstyle\s*=/i.test(html), false, `Inline style found on ${path}`);
      const levels = Array.from(html.matchAll(/<h([1-6])\b/gi), (m) => Number(m[1]));
      assert.equal(levels[0], 1, `First heading on ${path} must be h1`);
      for (let i = 1; i < levels.length; i++) {
        assert.ok(levels[i] <= levels[i - 1] + 1, `Heading skip on ${path}: h${levels[i - 1]} -> h${levels[i]}`);
      }
    }
    const appJs = await (await handleRequest(new Request(`${GUILD_ORIGIN}/app.js`), env)).text();
    assert.match(appJs, /challenge:\s*authChallenge/);
    assert.match(appJs, /challenge:\s*regChallenge/);
    assert.match(appJs, /window\.location\.hash/);
    assert.match(appJs, /getSafeNextPath/);
  } finally {
    sqlite.close();
  }
});
