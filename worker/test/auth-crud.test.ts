import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DEMO_GUEST_HANDLE,
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_SIGNATURE_BASE64URL_RE,
  SHA256_HEX_SIGNATURE_RE,
  handleRequest,
  readAuthenticatedMember,
  signHmacSha256Hex,
  signSessionToken,
  verifyCsrfOrigin,
  verifyCsrfRequest,
  verifyHmacSha256Hex,
  verifySignedSessionCookie,
  verifySignedSessionCookieWithFormat,
  type AuthenticatedMember,
  type D1DatabaseLike,
  type D1PreparedLike,
  type D1RunResultLike,
  type WorkerEnv,
} from '../src/index.ts';
import { updateMemberProfile, type UpdateMemberProfileInput } from '../src/db.ts';

interface AuthTestEnv extends WorkerEnv {
  DB: D1DatabaseLike;
  SITE_URL: string;
  SESSION_SECRET: string;
}

const ORIGIN = 'https://community.coloradostartups.org';
const TEST_SESSION_SECRET = 'test-session-secret-0123456789abcdef0123456789abcdef';

function createD1Harness(options: {
  demoMode?: string;
  githubClientId?: string;
  githubClientSecret?: string;
  sessionSecret?: string;
  enableBatch?: boolean;
  beforeRun?: (query: string, params: readonly SQLInputValue[]) => void;
} = {}): { sqlite: DatabaseSync; env: AuthTestEnv } {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0001_init.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0002_seed_colorado.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0003_trophies_adventures.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0004_update_region_summaries.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0005_therma_caldera_helios_mesa.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0006_hero_agent_disclosure.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0007_decision_152_regions.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0008_level_labels.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0009_pq_auth_and_badge_bridge.sql'), 'utf8'));

  const runSyncMap = new WeakMap<D1PreparedLike, () => D1RunResultLike>();
  const enableBatch = options.enableBatch !== false;

  const db: D1DatabaseLike = {
    prepare(query: string): D1PreparedLike {
      let params: SQLInputValue[] = [];
      const execRunSync = (): D1RunResultLike => {
        options.beforeRun?.(query, params);
        const info = sqlite.prepare(query).run(...params);
        return {
          success: true,
          meta: {
            changes: Number(info.changes || 0),
            last_row_id: Number(info.lastInsertRowid || 0),
          },
        };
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
    ...(enableBatch
      ? {
          async batch(statements: D1PreparedLike[]): Promise<D1RunResultLike[]> {
            // Execute all statements synchronously inside a single transaction so concurrent Promise.all callers never interleave.
            sqlite.exec('BEGIN IMMEDIATE');
            try {
              const results: D1RunResultLike[] = [];
              for (const stmt of statements) {
                const exec = runSyncMap.get(stmt);
                if (!exec) {
                  throw new Error('unknown_prepared_statement');
                }
                results.push(exec());
              }
              sqlite.exec('COMMIT');
              return results;
            } catch (error) {
              sqlite.exec('ROLLBACK');
              throw error;
            }
          },
        }
      : {}),
  };

  return {
    sqlite,
    env: {
      DB: db,
      COMMUNITY_NAME: 'Colorado Startups',
      SITE_URL: ORIGIN,
      MAIN_SITE_URL: 'https://coloradostartups.org',
      SESSION_SECRET: options.sessionSecret ?? TEST_SESSION_SECRET,
      DEMO_MODE: options.demoMode,
      GITHUB_CLIENT_ID: options.githubClientId,
      GITHUB_CLIENT_SECRET: options.githubClientSecret,
    },
  };
}

async function readJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

function findSetCookie(res: Response, name: string): string {
  const allCookies = res.headers.getSetCookie();
  const match = allCookies.find((entry) => entry.startsWith(`${name}=`));
  assert.ok(match, `Expected Set-Cookie for ${name}`);
  return match;
}

function cookiePair(setCookieHeader: string): string {
  return setCookieHeader.split(';', 1)[0];
}

function createMemberWithSession(
  sqlite: DatabaseSync,
  env: AuthTestEnv,
  handle: string,
  displayName: string
): Promise<string> {
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, hud_hidden, sparks_opt_out, is_ai_agent)
       VALUES (?, ?, 'L0', 'exploring', 'photon-mountain', 0, 0, 0, 0)`
    )
    .run(handle, displayName);
  return issueRawSessionCookieForHandle(sqlite, env, handle);
}

async function issueRawSessionCookieForHandle(
  sqlite: DatabaseSync,
  env: AuthTestEnv,
  handle: string
): Promise<string> {
  const rawToken = createHash('sha256').update(`seed:${handle}:${Math.random()}`).digest('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  sqlite
    .prepare(
      `INSERT INTO sessions (token_hash, member_handle, expires_at)
       VALUES (?, ?, '2099-01-01T00:00:00Z')`
    )
    .run(tokenHash, handle);

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.SESSION_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawToken));
  const sigHex = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${SESSION_COOKIE_NAME}=${rawToken}.${sigHex}`;
}

test('0003 migration creates sessions, badges, adventures, streak_ledger, moderation_flags, and synced FTS5', () => {
  const { sqlite } = createD1Harness();
  try {
    const tables = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name")
      .all()
      .map((r) => String(r.name));

    for (const expected of [
      'sessions',
      'badges',
      'member_badges',
      'adventures',
      'adventure_progress',
      'streak_ledger',
      'moderation_flags',
      'topics_fts',
    ]) {
      assert.ok(tables.includes(expected), `Missing table ${expected}`);
    }

    const badgeSlugs = sqlite
      .prepare('SELECT slug FROM badges ORDER BY slug')
      .all()
      .map((r) => String(r.slug));
    assert.deepEqual(badgeSlugs, [
      'cross-region-ally',
      'first-spark',
      'guild-architect',
      'open-source-smith',
      'pathfinder',
      'region-champion',
      'streak-forger',
      'trail-guide',
    ]);

    const adventures = sqlite
      .prepare('SELECT slug, status FROM adventures ORDER BY slug')
      .all()
      .map((r) => ({ slug: String(r.slug), status: String(r.status) }));
    assert.deepEqual(adventures, [
      { slug: 'demo-rally', status: 'active' },
      { slug: 'first-ascent', status: 'active' },
      { slug: 'monthly-summit-raid', status: 'active' },
      { slug: 'weekly-bounty-board', status: 'active' },
    ]);

    // Backfilled FTS5 finds seeded topic 4 without extra inserts.
    const initialFts = sqlite
      .prepare("SELECT rowid FROM topics_fts WHERE topics_fts MATCH 'photon'")
      .all();
    assert.deepEqual(
      initialFts.map((r) => Number(r.rowid)),
      [4]
    );

    // Triggers keep FTS5 synchronized across INSERT, UPDATE, and DELETE.
    sqlite
      .prepare('INSERT INTO topics (hall_slug, author_handle, title, body) VALUES (?, ?, ?, ?)')
      .run('tavern', 'guildalf-steward', 'Cryogenic Photonics', 'Optical routing in Boulder');
    assert.equal(
      sqlite.prepare("SELECT rowid FROM topics_fts WHERE topics_fts MATCH 'cryogenic'").all().length,
      1
    );

    sqlite
      .prepare('UPDATE topics SET title = ? WHERE title = ?')
      .run('Quantum Metrology', 'Cryogenic Photonics');
    assert.equal(
      sqlite.prepare("SELECT rowid FROM topics_fts WHERE topics_fts MATCH 'cryogenic'").all().length,
      0
    );
    assert.equal(
      sqlite.prepare("SELECT rowid FROM topics_fts WHERE topics_fts MATCH 'metrology'").all().length,
      1
    );

    sqlite.prepare('DELETE FROM topics WHERE title = ?').run('Quantum Metrology');
    assert.equal(
      sqlite.prepare("SELECT rowid FROM topics_fts WHERE topics_fts MATCH 'metrology'").all().length,
      0
    );
  } finally {
    sqlite.close();
  }
});

test('POST /auth/demo returns 403 in prod mode or when GitHub OAuth is set, and sets hardened cookie in DEMO_MODE=true', async () => {
  // 1. Production mode (DEMO_MODE unset) -> 403
  const prod = createD1Harness();
  try {
    const res = await handleRequest(
      new Request(`${ORIGIN}/auth/demo`, { method: 'POST', headers: { origin: ORIGIN } }),
      prod.env
    );
    assert.equal(res.status, 403);
  } finally {
    prod.sqlite.close();
  }

  // 2. DEMO_MODE=true BUT GitHub OAuth configured -> 403
  const withOAuth = createD1Harness({
    demoMode: 'true',
    githubClientId: 'gh_client_123',
    githubClientSecret: 'gh_secret_456',
  });
  try {
    const res = await handleRequest(
      new Request(`${ORIGIN}/auth/demo`, { method: 'POST', headers: { origin: ORIGIN } }),
      withOAuth.env
    );
    assert.equal(res.status, 403);
  } finally {
    withOAuth.sqlite.close();
  }

  // 3. DEMO_MODE=true without GitHub OAuth + cross-origin -> 403 CSRF
  const demo = createD1Harness({ demoMode: 'true' });
  try {
    const crossOrigin = await handleRequest(
      new Request(`${ORIGIN}/auth/demo`, {
        method: 'POST',
        headers: { origin: 'https://evil.example' },
      }),
      demo.env
    );
    assert.equal(crossOrigin.status, 403);

    // 4. Valid same-origin POST /auth/demo -> 200 + hardened HttpOnly; Secure; SameSite=Lax cookie
    const ok = await handleRequest(
      new Request(`${ORIGIN}/auth/demo`, { method: 'POST', headers: { origin: ORIGIN } }),
      demo.env
    );
    assert.equal(ok.status, 200);
    const setCookie = findSetCookie(ok, SESSION_COOKIE_NAME);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Secure/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.match(setCookie, /Path=\//i);
    assert.match(setCookie, /Max-Age=1209600/i);

    const body = await readJson<{ ok: boolean; member: AuthenticatedMember }>(ok);
    assert.equal(body.ok, true);
    assert.equal(body.member.handle, DEMO_GUEST_HANDLE);
    assert.equal(Object.hasOwn(body.member, 'private_metric_usd'), false);

    // Session token stored in D1 as SHA-256 hash, not raw cookie token.
    const rawCookieValue = cookiePair(setCookie).slice(`${SESSION_COOKIE_NAME}=`.length);
    const rawToken = rawCookieValue.split('.')[0];
    const expectedHash = createHash('sha256').update(rawToken).digest('hex');
    const row = demo.sqlite
      .prepare('SELECT token_hash, member_handle FROM sessions WHERE member_handle = ?')
      .get(DEMO_GUEST_HANDLE) as { token_hash: string; member_handle: string } | undefined;
    assert.ok(row);
    assert.equal(row.token_hash, expectedHash);
    assert.notEqual(row.token_hash, rawToken);

    // Tampered session signature is rejected.
    const tamperedCookie = `${SESSION_COOKIE_NAME}=${rawToken}.${'0'.repeat(64)}`;
    const tamperedMember = await readAuthenticatedMember(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie: tamperedCookie } }),
      demo.env
    );
    assert.equal(tamperedMember, null);

    // Valid cookie authenticates GET /api/me.
    const meRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie: cookiePair(setCookie) } }),
      demo.env
    );
    assert.equal(meRes.status, 200);
    const meBody = await readJson<{ member: AuthenticatedMember }>(meRes);
    assert.equal(meBody.member.handle, DEMO_GUEST_HANDLE);
  } finally {
    demo.sqlite.close();
  }
});

test('GitHub OAuth login, callback state check, member upsert, session creation, and logout', async () => {
  const { sqlite, env } = createD1Harness({
    githubClientId: 'gh_client_id',
    githubClientSecret: 'gh_client_secret',
  });
  const originalFetch = globalThis.fetch;

  try {
    // 1. GET /auth/github issues random state cookie and redirects to GitHub.
    const startRes = await handleRequest(new Request(`${ORIGIN}/auth/github`), env);
    assert.equal(startRes.status, 302);
    const location = startRes.headers.get('location') || '';
    const authUrl = new URL(location);
    assert.equal(authUrl.origin, 'https://github.com');
    assert.equal(authUrl.pathname, '/login/oauth/authorize');
    assert.equal(authUrl.searchParams.get('client_id'), 'gh_client_id');
    assert.equal(authUrl.searchParams.get('redirect_uri'), `${ORIGIN}/auth/callback`);
    const state = authUrl.searchParams.get('state') || '';
    assert.ok(state.length >= 32);

    const stateSetCookie = findSetCookie(startRes, OAUTH_STATE_COOKIE_NAME);
    assert.match(stateSetCookie, /HttpOnly/i);
    assert.match(stateSetCookie, /Secure/i);
    assert.match(stateSetCookie, /SameSite=Lax/i);

    // 2. Callback with mismatched state fails closed with 403.
    const badStateRes = await handleRequest(
      new Request(`${ORIGIN}/auth/callback?code=abc&state=wrong-state`, {
        headers: { cookie: cookiePair(stateSetCookie) },
      }),
      env
    );
    assert.equal(badStateRes.status, 403);

    // 3. Callback with valid state exchanges code and creates session.
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const target = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (target === 'https://github.com/login/oauth/access_token') {
        return new Response(JSON.stringify({ access_token: 'gho_mock_token' }), { status: 200 });
      }
      if (target === 'https://api.github.com/user') {
        return new Response(JSON.stringify({ login: 'alice-co', name: 'Alice Builder' }), { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${target}`);
    }) as typeof fetch;

    const cbRes = await handleRequest(
      new Request(`${ORIGIN}/auth/callback?code=valid-code&state=${encodeURIComponent(state)}`, {
        headers: { cookie: cookiePair(stateSetCookie) },
      }),
      env
    );
    assert.equal(cbRes.status, 302);
    assert.equal(cbRes.headers.get('location'), '/');
    const sessionSetCookie = findSetCookie(cbRes, SESSION_COOKIE_NAME);
    const sessionPair = cookiePair(sessionSetCookie);

    const meRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie: sessionPair } }),
      env
    );
    assert.equal(meRes.status, 200);
    const meJson = await readJson<{ member: AuthenticatedMember }>(meRes);
    assert.equal(meJson.member.handle, 'alice-co');
    assert.equal(meJson.member.displayName, 'Alice Builder');

    // 4. Logout deletes DB session and clears cookie; subsequent /api/me returns 401.
    const logoutRes = await handleRequest(
      new Request(`${ORIGIN}/auth/logout`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: sessionPair },
      }),
      env
    );
    assert.equal(logoutRes.status, 200);
    const cleared = findSetCookie(logoutRes, SESSION_COOKIE_NAME);
    assert.match(cleared, /Max-Age=0/i);

    const afterLogoutMe = await handleRequest(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie: sessionPair } }),
      env
    );
    assert.equal(afterLogoutMe.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
    sqlite.close();
  }
});

test('CSRF origin checks and unauthenticated 401 guards protect every write endpoint', async () => {
  const { sqlite, env } = createD1Harness({ demoMode: 'true' });
  try {
    const cookie = await createMemberWithSession(sqlite, env, 'csrf-user', 'CSRF User');

    // verifyCsrfOrigin and verifyCsrfRequest unit matrix (aligned with character-kit: Sec-Fetch-Site + Origin, no Referer fallback)
    const csrfMatrix: Array<{
      label: string;
      method: string;
      headers?: Record<string, string>;
      expected: boolean;
    }> = [
      { label: 'Origin + same-origin SFS', method: 'POST', headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin' }, expected: true },
      { label: 'Origin only (non-browser)', method: 'POST', headers: { origin: ORIGIN }, expected: true },
      { label: 'Origin + cross-site SFS', method: 'POST', headers: { origin: ORIGIN, 'sec-fetch-site': 'cross-site' }, expected: false },
      { label: 'Origin + same-site SFS', method: 'POST', headers: { origin: ORIGIN, 'sec-fetch-site': 'same-site' }, expected: false },
      { label: 'Origin + none SFS', method: 'POST', headers: { origin: ORIGIN, 'sec-fetch-site': 'none' }, expected: false },
      { label: 'evil Origin + same-origin SFS', method: 'DELETE', headers: { origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' }, expected: false },
      { label: 'Origin null', method: 'POST', headers: { origin: 'null' }, expected: false },
      { label: 'missing Origin with Referer + same-origin SFS', method: 'PATCH', headers: { referer: `${ORIGIN}/halls/tavern`, 'sec-fetch-site': 'same-origin' }, expected: false },
      { label: 'missing Origin and SFS', method: 'POST', expected: false },
      { label: 'GET with cross-site SFS allowed', method: 'GET', headers: { 'sec-fetch-site': 'cross-site' }, expected: true },
      { label: 'HEAD with cross-site SFS allowed', method: 'HEAD', headers: { 'sec-fetch-site': 'cross-site' }, expected: true },
      { label: 'OPTIONS with cross-site SFS allowed', method: 'OPTIONS', headers: { 'sec-fetch-site': 'cross-site' }, expected: true },
    ];
    for (const c of csrfMatrix) {
      const req = new Request(`${ORIGIN}/api/topics`, { method: c.method, headers: c.headers });
      assert.equal(verifyCsrfOrigin(req, env), c.expected, `verifyCsrfOrigin: ${c.label}`);
      const asyncRes = await verifyCsrfRequest(req, env);
      assert.equal(asyncRes.ok, c.expected, `verifyCsrfRequest: ${c.label}`);
    }

    // Sec-Fetch-Site: cross-site with matching Origin is rejected (403) across mutation & auth routes.
    const csrfTestEnv = { ...env, WEBSEIDON_SSO_ISSUER: 'https://coloradostartups.org' };
    for (const path of ['/api/me', '/api/topics', '/auth/logout', '/auth/demo', '/api/bridge/badges/sync', '/auth/webseidon/sso']) {
      const sfsRes = await handleRequest(
        new Request(`${ORIGIN}${path}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie,
            origin: ORIGIN,
            'sec-fetch-site': 'cross-site',
          },
          body: JSON.stringify({}),
        }),
        csrfTestEnv
      );
      assert.equal(sfsRes.status, 403, `Expected 403 on Sec-Fetch-Site: cross-site for ${path}`);
    }

    // Every authenticated write returns 401 when unauthenticated and 403 when CSRF fails.
    const writeEndpoints = [
      { path: '/api/me', body: { display_name: 'Nope' } },
      { path: '/api/topics', body: { hall_slug: 'tavern', title: 'Hi', body: 'Hello' } },
      { path: '/api/topics/1/replies', body: { body: 'Reply' } },
      { path: '/api/replies/1/accept', body: {} },
      { path: '/api/kudos', body: { receiver_handle: 'guildalf-steward' } },
      { path: '/api/welcome', body: { newcomer_handle: 'guildalf-steward' } },
      { path: '/api/flags', body: { target_type: 'topic', target_id: 1, reason: 'Spam' } },
    ];

    for (const endpoint of writeEndpoints) {
      const unauth = await handleRequest(
        new Request(`${ORIGIN}${endpoint.path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN },
          body: JSON.stringify(endpoint.body),
        }),
        env
      );
      assert.equal(unauth.status, 401, `Expected 401 on unauthenticated ${endpoint.path}`);

      const badOrigin = await handleRequest(
        new Request(`${ORIGIN}${endpoint.path}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie,
            origin: 'https://attacker.example',
          },
          body: JSON.stringify(endpoint.body),
        }),
        env
      );
      assert.equal(badOrigin.status, 403, `Expected 403 on cross-origin ${endpoint.path}`);

      const missingOrigin = await handleRequest(
        new Request(`${ORIGIN}${endpoint.path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify(endpoint.body),
        }),
        env
      );
      assert.equal(missingOrigin.status, 403, `Expected 403 on missing origin ${endpoint.path}`);
    }
  } finally {
    sqlite.close();
  }
});

test('POST /api/me recomputes tier and track, stores private_metric_usd server-only, and redacts response', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    const cookie = await createMemberWithSession(sqlite, env, 'founder-co', 'Founder CO');

    const updateRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify({
          display_name: 'Rocky Mountain Builder',
          home_region: 'fluxon-ridge',
          annual_revenue_usd: 150_000,
          total_capital_usd: 2_450_000,
          hud_hidden: true,
          sparks_opt_out: false,
        }),
      }),
      env
    );
    assert.equal(updateRes.status, 200);
    const rawText = await updateRes.text();
    assert.equal(rawText.includes('private_metric_usd'), false);
    assert.equal(rawText.includes('2450000'), false);
    assert.equal(rawText.includes('150000'), false);

    const body = JSON.parse(rawText) as { member: AuthenticatedMember };
    assert.equal(body.member.displayName, 'Rocky Mountain Builder');
    assert.equal(body.member.homeRegion, 'fluxon-ridge');
    assert.equal(body.member.tierCode, 'L3');
    assert.equal(body.member.tierName, 'Timberline');
    assert.equal(body.member.track, 'capital_led');
    assert.equal(body.member.hudHidden, true);
    assert.equal(body.member.sparksOptOut, false);

    // Server DB stored private_metric_usd accurately.
    const dbRow = sqlite
      .prepare('SELECT private_metric_usd, tier_code, track FROM members WHERE handle = ?')
      .get('founder-co') as { private_metric_usd: number; tier_code: string; track: string };
    assert.equal(dbRow.private_metric_usd, 2_450_000);
    assert.equal(dbRow.tier_code, 'L3');
    assert.equal(dbRow.track, 'capital_led');

    // Partial update (display_name only) preserves existing tier and private_metric_usd.
    const partialRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify({ display_name: 'Updated Name' }),
      }),
      env
    );
    assert.equal(partialRes.status, 200);
    const partialBody = await readJson<{ member: AuthenticatedMember }>(partialRes);
    assert.equal(partialBody.member.tierCode, 'L3');
    const afterPartial = sqlite
      .prepare('SELECT private_metric_usd FROM members WHERE handle = ?')
      .get('founder-co') as { private_metric_usd: number };
    assert.equal(afterPartial.private_metric_usd, 2_450_000);
  } finally {
    sqlite.close();
  }
});

test('partial financial patches are rejected without mutating capital-led tier or private_metric_usd (#50)', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    const cookie = await createMemberWithSession(sqlite, env, 'founder-partial', 'Founder Partial');

    const getRow = () => {
      const row = sqlite
        .prepare(
          'SELECT display_name, home_region, hud_hidden, private_metric_usd, tier_code, track FROM members WHERE handle = ?'
        )
        .get('founder-partial') as {
        display_name: string;
        home_region: string;
        hud_hidden: number;
        private_metric_usd: number;
        tier_code: string;
        track: string;
      };
      return { ...row };
    };

    // 1. Seed baseline: revenue 150000, capital 2450000 -> L3 capital_led.
    const seedRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify({
          display_name: 'Rocky Mountain Builder',
          home_region: 'fluxon-ridge',
          annual_revenue_usd: 150_000,
          total_capital_usd: 2_450_000,
        }),
      }),
      env
    );
    assert.equal(seedRes.status, 200);
    const seedRaw = await seedRes.text();
    for (const secret of ['private_metric_usd', '2450000', '150000']) {
      assert.equal(seedRaw.includes(secret), false);
    }
    const seedBody = JSON.parse(seedRaw) as { member: AuthenticatedMember };
    assert.equal(seedBody.member.tierCode, 'L3');
    assert.equal(seedBody.member.track, 'capital_led');
    assert.deepEqual(getRow(), {
      display_name: 'Rocky Mountain Builder',
      home_region: 'fluxon-ridge',
      hud_hidden: 0,
      private_metric_usd: 2_450_000,
      tier_code: 'L3',
      track: 'capital_led',
    });

    // 2. PATCH revenue 160000 alone -> 400 incomplete_stage_calibration, no mutation or leakage.
    const revOnlyRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify({ annual_revenue_usd: 160_000 }),
      }),
      env
    );
    assert.equal(revOnlyRes.status, 400);
    const revOnlyRaw = await revOnlyRes.text();
    for (const secret of ['private_metric_usd', '2450000', '150000', '160000']) {
      assert.equal(revOnlyRaw.includes(secret), false);
    }
    assert.equal((JSON.parse(revOnlyRaw) as { error: string }).error, 'incomplete_stage_calibration');
    assert.deepEqual(getRow(), {
      display_name: 'Rocky Mountain Builder',
      home_region: 'fluxon-ridge',
      hud_hidden: 0,
      private_metric_usd: 2_450_000,
      tier_code: 'L3',
      track: 'capital_led',
    });

    // 3. POST mixing non-financial field with partial financial field -> 400, no partial mutation.
    const mixedRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify({
          display_name: 'Should Not Persist',
          annual_revenue_usd: 160_000,
        }),
      }),
      env
    );
    assert.equal(mixedRes.status, 400);
    assert.equal((await readJson<{ error: string }>(mixedRes)).error, 'incomplete_stage_calibration');
    assert.deepEqual(getRow(), {
      display_name: 'Rocky Mountain Builder',
      home_region: 'fluxon-ridge',
      hud_hidden: 0,
      private_metric_usd: 2_450_000,
      tier_code: 'L3',
      track: 'capital_led',
    });

    // 4. PATCH capital only -> 400, no mutation.
    const capOnlyRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify({ total_capital_usd: 500_000 }),
      }),
      env
    );
    assert.equal(capOnlyRes.status, 400);
    assert.equal((await readJson<{ error: string }>(capOnlyRes)).error, 'incomplete_stage_calibration');
    assert.deepEqual(getRow(), {
      display_name: 'Rocky Mountain Builder',
      home_region: 'fluxon-ridge',
      hud_hidden: 0,
      private_metric_usd: 2_450_000,
      tier_code: 'L3',
      track: 'capital_led',
    });

    // 5. Direct updateMemberProfile call with partial financial input rejects without mutating DB.
    await assert.rejects(
      () =>
        updateMemberProfile(env, 'founder-partial', {
          displayName: 'Direct Guard',
          annualRevenueUsd: 160_000,
        } as unknown as UpdateMemberProfileInput),
      /incomplete_stage_calibration/
    );
    assert.deepEqual(getRow(), {
      display_name: 'Rocky Mountain Builder',
      home_region: 'fluxon-ridge',
      hud_hidden: 0,
      private_metric_usd: 2_450_000,
      tier_code: 'L3',
      track: 'capital_led',
    });

    // 6. Ordinary non-financial partial update still works and preserves tier/track/private_metric_usd.
    const nonFinRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify({
          display_name: 'Updated Name',
          home_region: 'photon-mountain',
          hud_hidden: true,
        }),
      }),
      env
    );
    assert.equal(nonFinRes.status, 200);
    const nonFinBody = await readJson<{ member: AuthenticatedMember }>(nonFinRes);
    assert.equal(nonFinBody.member.displayName, 'Updated Name');
    assert.equal(nonFinBody.member.homeRegion, 'photon-mountain');
    assert.equal(nonFinBody.member.hudHidden, true);
    assert.equal(nonFinBody.member.tierCode, 'L3');
    assert.equal(nonFinBody.member.track, 'capital_led');
    assert.deepEqual(getRow(), {
      display_name: 'Updated Name',
      home_region: 'photon-mountain',
      hud_hidden: 1,
      private_metric_usd: 2_450_000,
      tier_code: 'L3',
      track: 'capital_led',
    });

    // 7. Paired financial update succeeds, preserves capital-led L3, and redacts dollar figures.
    const pairedRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify({
          annual_revenue_usd: 160_000,
          total_capital_usd: 2_450_000,
        }),
      }),
      env
    );
    assert.equal(pairedRes.status, 200);
    const pairedRaw = await pairedRes.text();
    for (const secret of ['private_metric_usd', '2450000', '160000']) {
      assert.equal(pairedRaw.includes(secret), false);
    }
    const pairedBody = JSON.parse(pairedRaw) as { member: AuthenticatedMember };
    assert.equal(pairedBody.member.tierCode, 'L3');
    assert.equal(pairedBody.member.track, 'capital_led');
    assert.deepEqual(getRow(), {
      display_name: 'Updated Name',
      home_region: 'photon-mountain',
      hud_hidden: 1,
      private_metric_usd: 2_450_000,
      tier_code: 'L3',
      track: 'capital_led',
    });
  } finally {
    sqlite.close();
  }
});

test('Topics, replies, accepted solution (+15 Sparks, one-per-topic & self-accept guard), FTS5 search, and flags', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    const aliceCookie = await createMemberWithSession(sqlite, env, 'alice-author', 'Alice Author');
    const bobCookie = await createMemberWithSession(sqlite, env, 'bob-helper', 'Bob Helper');
    const carolCookie = await createMemberWithSession(sqlite, env, 'carol-helper', 'Carol Helper');
    const outsiderCookie = await createMemberWithSession(sqlite, env, 'dave-outsider', 'Dave');

    // 1. Create topic as Alice.
    const topicRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
        body: JSON.stringify({
          hall_slug: 'quest-board',
          title: 'Cryogenic laser calibration in Boulder',
          body: 'Looking for tips on low-noise thermal drift stabilization.',
        }),
      }),
      env
    );
    assert.equal(topicRes.status, 201);
    const createdTopic = await readJson<{ topic: { id: number; hallSlug: string } }>(topicRes);
    const topicId = createdTopic.topic.id;
    assert.equal(createdTopic.topic.hallSlug, 'quest-board');

    // 2. Alice replies to her own topic, Bob and Carol reply as well.
    const aliceReplyRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${topicId}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
        body: JSON.stringify({ body: 'Self answer test' }),
      }),
      env
    );
    assert.equal(aliceReplyRes.status, 201);
    const aliceReplyId = (await readJson<{ reply: { id: number } }>(aliceReplyRes)).reply.id;

    const bobReplyRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${topicId}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: bobCookie },
        body: JSON.stringify({ body: 'Use PID damping on the stage heater.' }),
      }),
      env
    );
    assert.equal(bobReplyRes.status, 201);
    const bobReplyId = (await readJson<{ reply: { id: number } }>(bobReplyRes)).reply.id;

    const carolReplyRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${topicId}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: carolCookie },
        body: JSON.stringify({ body: 'Second reply option.' }),
      }),
      env
    );
    assert.equal(carolReplyRes.status, 201);
    const carolReplyId = (await readJson<{ reply: { id: number } }>(carolReplyRes)).reply.id;

    // 3. Outsider cannot accept.
    const outsiderAccept = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: outsiderCookie },
      }),
      env
    );
    assert.equal(outsiderAccept.status, 403);

    // 4. Alice cannot self-accept her own reply.
    const selfAccept = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${aliceReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(selfAccept.status, 400);

    // 5. Alice accepts Bob's reply -> +15 Sparks, is_accepted = 1, topics.accepted_reply_id set.
    const acceptBob = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(acceptBob.status, 200);
    const acceptBody = await readJson<{
      ok: boolean;
      topic_id: number;
      reply_id: number;
      award: { status: string; points: number };
    }>(acceptBob);
    assert.equal(acceptBody.ok, true);
    assert.equal(acceptBody.topic_id, topicId);
    assert.equal(acceptBody.reply_id, bobReplyId);
    assert.equal(acceptBody.award.status, 'awarded');
    assert.equal(acceptBody.award.points, 15);

    const topicRow = sqlite
      .prepare('SELECT accepted_reply_id FROM topics WHERE id = ?')
      .get(topicId) as { accepted_reply_id: number };
    assert.equal(topicRow.accepted_reply_id, bobReplyId);

    // 6. One-per-topic guard blocks accepting Carol's reply on same topic.
    const acceptCarol = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${carolReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(acceptCarol.status, 409);

    // 7. FTS5 search finds newly created topic and safely handles special syntax characters.
    const searchOk = await handleRequest(
      new Request(`${ORIGIN}/api/search?q=cryogenic%20calibration`),
      env
    );
    assert.equal(searchOk.status, 200);
    const searchJson = await readJson<{
      engine: string;
      results: Array<{ id: number; title: string }>;
    }>(searchOk);
    assert.equal(searchJson.engine, 'fts5');
    assert.equal(searchJson.results.length, 1);
    assert.equal(searchJson.results[0].id, topicId);

    const hostileSearch = await handleRequest(
      new Request(
        `${ORIGIN}/api/search?q=${encodeURIComponent('"OR (1=1) NOT : * --')}`
      ),
      env
    );
    assert.equal(hostileSearch.status, 200);
    const hostileJson = await readJson<{ results: Array<{ id: number }> }>(hostileSearch);
    assert.deepEqual(hostileJson.results, []);

    const punctuatedSearch = await handleRequest(
      new Request(
        `${ORIGIN}/api/search?q=${encodeURIComponent('cryogenic":*()-;--')}`
      ),
      env
    );
    assert.equal(punctuatedSearch.status, 200);
    const punctuatedJson = await readJson<{ results: Array<{ id: number }> }>(punctuatedSearch);
    assert.equal(punctuatedJson.results[0].id, topicId);

    // Memory LIKE fallback when env.DB is absent.
    const memoryEnv: WorkerEnv = { SITE_URL: ORIGIN };
    const fallbackSearch = await handleRequest(new Request(`${ORIGIN}/api/search?q=photon`), memoryEnv);
    assert.equal(fallbackSearch.status, 200);
    const fallbackJson = await readJson<{
      engine: string;
      results: Array<{ hallSlug: string }>;
    }>(fallbackSearch);
    assert.equal(fallbackJson.engine, 'memory_like');
    assert.ok(fallbackJson.results.some((r) => r.hallSlug === 'photon-mountain'));

    // 8. Moderation flag inserts open flag row for reply.
    const flagRes = await handleRequest(
      new Request(`${ORIGIN}/api/flags`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: outsiderCookie },
        body: JSON.stringify({
          target_type: 'reply',
          target_id: carolReplyId,
          reason: 'Off-topic solicitation',
        }),
      }),
      env
    );
    assert.equal(flagRes.status, 201);
    const flagJson = await readJson<{ flag: { id: number; status: string; targetType: string } }>(flagRes);
    assert.equal(flagJson.flag.status, 'open');
    assert.equal(flagJson.flag.targetType, 'reply');
  } finally {
    sqlite.close();
  }
});

test('POST /api/kudos enforces self-block, 1/week pair cap, and 3/day giver cap', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    const giverCookie = await createMemberWithSession(sqlite, env, 'giver-co', 'Giver');
    for (const handle of ['recv-1', 'recv-2', 'recv-3', 'recv-4']) {
      sqlite
        .prepare(
          `INSERT INTO members (handle, display_name, tier_code, track, home_region)
           VALUES (?, ?, 'L0', 'exploring', 'photon-mountain')`
        )
        .run(handle, handle);
    }

    // Self-kudos blocked
    const selfRes = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
        body: JSON.stringify({ receiver_handle: 'giver-co' }),
      }),
      env
    );
    assert.equal(selfRes.status, 400);

    // First kudos to recv-1 -> +10 Sparks
    const first = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
        body: JSON.stringify({ receiver_handle: 'recv-1', topic_id: 1 }),
      }),
      env
    );
    assert.equal(first.status, 201);
    assert.equal((await readJson<{ points: number }>(first)).points, 10);

    // Repeat to recv-1 within 7 days -> 429 weekly_pair_cap_reached
    const pairDup = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
        body: JSON.stringify({ receiver_handle: 'recv-1' }),
      }),
      env
    );
    assert.equal(pairDup.status, 429);
    assert.equal((await readJson<{ error: string }>(pairDup)).error, 'weekly_pair_cap_reached');

    // Give 2 more kudos today (recv-2, recv-3) -> reaches daily cap of 3
    for (const target of ['recv-2', 'recv-3']) {
      const ok = await handleRequest(
        new Request(`${ORIGIN}/api/kudos`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
          body: JSON.stringify({ receiver_handle: target }),
        }),
        env
      );
      assert.equal(ok.status, 201);
    }

    // 4th kudos same day -> 429 daily_giver_cap_reached
    const fourth = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
        body: JSON.stringify({ receiver_handle: 'recv-4' }),
      }),
      env
    );
    assert.equal(fourth.status, 429);
    assert.equal((await readJson<{ error: string }>(fourth)).error, 'daily_giver_cap_reached');
  } finally {
    sqlite.close();
  }
});

test('POST /api/welcome awards +5 for first 5, +2 for 6-10, and caps at 10/day', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    const welcomerCookie = await createMemberWithSession(sqlite, env, 'welcomer-co', 'Welcomer');
    for (let i = 1; i <= 11; i++) {
      sqlite
        .prepare(
          `INSERT INTO members (handle, display_name, tier_code, track, home_region)
           VALUES (?, ?, 'L0', 'exploring', 'photon-mountain')`
        )
        .run(`newcomer-${i}`, `Newcomer ${i}`);
    }

    let totalPoints = 0;
    for (let i = 1; i <= 10; i++) {
      const res = await handleRequest(
        new Request(`${ORIGIN}/api/welcome`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: welcomerCookie },
          body: JSON.stringify({ newcomer_handle: `newcomer-${i}` }),
        }),
        env
      );
      assert.equal(res.status, 200);
      const body = await readJson<{ points: number }>(res);
      assert.equal(body.points, i <= 5 ? 5 : 2);
      totalPoints += body.points;
    }
    assert.equal(totalPoints, 35);

    // Duplicate welcome for same newcomer rejected.
    const dup = await handleRequest(
      new Request(`${ORIGIN}/api/welcome`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: welcomerCookie },
        body: JSON.stringify({ newcomer_handle: 'newcomer-1' }),
      }),
      env
    );
    assert.equal(dup.status, 409);

    // 11th welcome same day capped at 429.
    const capped = await handleRequest(
      new Request(`${ORIGIN}/api/welcome`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: welcomerCookie },
        body: JSON.stringify({ newcomer_handle: 'newcomer-11' }),
      }),
      env
    );
    assert.equal(capped.status, 429);
    assert.equal((await readJson<{ error: string }>(capped)).error, 'daily_welcome_cap_reached');
  } finally {
    sqlite.close();
  }
});

test('Steward accept, expired sessions, PATCH /api/me CSRF, and opted-out kudos guard', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    const authorCookie = await createMemberWithSession(sqlite, env, 'topic-owner', 'Topic Owner');
    const helperCookie = await createMemberWithSession(sqlite, env, 'helper-one', 'Helper One');
    const stewardCookie = await issueRawSessionCookieForHandle(sqlite, env, 'guildalf-steward');

    // Steward accepts helper reply on topic owned by topic-owner.
    const topicRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: authorCookie },
        body: JSON.stringify({ hall_slug: 'tavern', title: 'Steward accept test', body: 'Question' }),
      }),
      env
    );
    const topicId = (await readJson<{ topic: { id: number } }>(topicRes)).topic.id;

    const replyRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${topicId}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: helperCookie },
        body: JSON.stringify({ body: 'Helpful answer' }),
      }),
      env
    );
    const replyId = (await readJson<{ reply: { id: number } }>(replyRes)).reply.id;

    const stewardAccept = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${replyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: stewardCookie },
      }),
      env
    );
    assert.equal(stewardAccept.status, 200);
    assert.equal((await readJson<{ award: { points: number } }>(stewardAccept)).award.points, 15);

    // PATCH /api/me rejects cross-origin CSRF (403) and accepts same-origin (200).
    const patchBadCsrf = await handleRequest(
      new Request(`${ORIGIN}/api/me`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          origin: 'https://evil.example',
          cookie: authorCookie,
        },
        body: JSON.stringify({ sparks_opt_out: true }),
      }),
      env
    );
    assert.equal(patchBadCsrf.status, 403);

    const patchOk = await handleRequest(
      new Request(`${ORIGIN}/api/me`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: authorCookie },
        body: JSON.stringify({ sparks_opt_out: true }),
      }),
      env
    );
    assert.equal(patchOk.status, 200);
    assert.equal((await readJson<{ member: AuthenticatedMember }>(patchOk)).member.sparksOptOut, true);

    // Kudos to opted-out member is blocked.
    const kudosOptOut = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: helperCookie },
        body: JSON.stringify({ receiver_handle: 'topic-owner' }),
      }),
      env
    );
    assert.equal(kudosOptOut.status, 400);
    assert.equal((await readJson<{ error: string }>(kudosOptOut)).error, 'receiver_opted_out');

    // Expired session returns 401 on /api/me.
    sqlite.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00Z' WHERE member_handle = ?").run('topic-owner');
    const expiredMe = await handleRequest(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie: authorCookie } }),
      env
    );
    assert.equal(expiredMe.status, 401);
  } finally {
    sqlite.close();
  }
});

test('Concurrent POST /api/kudos strictly enforces 1/7d pair cap and 3/day daily cap', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    const giverCookie = await createMemberWithSession(sqlite, env, 'race-giver', 'Race Giver');
    for (let i = 1; i <= 5; i++) {
      sqlite
        .prepare(
          `INSERT INTO members (handle, display_name, tier_code, track, home_region)
           VALUES (?, ?, 'L0', 'exploring', 'photon-mountain')`
        )
        .run(`race-recv-${i}`, `Receiver ${i}`);
    }

    // 5 concurrent kudos to the SAME receiver -> strictly 1 succeeds (201), 4 return 429.
    const samePairResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        handleRequest(
          new Request(`${ORIGIN}/api/kudos`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
            body: JSON.stringify({ receiver_handle: 'race-recv-1' }),
          }),
          env
        )
      )
    );
    const samePairStatuses = samePairResponses.map((r) => r.status).sort((a, b) => a - b);
    assert.deepEqual(samePairStatuses, [201, 429, 429, 429, 429]);

    // 4 more concurrent kudos to DIFFERENT receivers -> only 2 more succeed (total 3/day), 2 return 429.
    const distinctResponses = await Promise.all(
      ['race-recv-2', 'race-recv-3', 'race-recv-4', 'race-recv-5'].map((handle) =>
        handleRequest(
          new Request(`${ORIGIN}/api/kudos`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
            body: JSON.stringify({ receiver_handle: handle }),
          }),
          env
        )
      )
    );
    const distinctStatuses = distinctResponses.map((r) => r.status).sort((a, b) => a - b);
    assert.deepEqual(distinctStatuses, [201, 201, 429, 429]);

    const totalRows = sqlite
      .prepare('SELECT COUNT(*) AS c FROM kudos_log WHERE giver_handle = ?')
      .get('race-giver') as { c: number };
    assert.equal(totalRows.c, 3);
  } finally {
    sqlite.close();
  }
});

test('Concurrent POST /api/welcome enforces 10/day cap atomically and returns 409 on duplicate', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    const welcomerCookie = await createMemberWithSession(sqlite, env, 'race-welcomer', 'Race Welcomer');
    for (let i = 1; i <= 14; i++) {
      sqlite
        .prepare(
          `INSERT INTO members (handle, display_name, tier_code, track, home_region)
           VALUES (?, ?, 'L0', 'exploring', 'photon-mountain')`
        )
        .run(`race-newcomer-${i}`, `Newcomer ${i}`);
    }

    // 3 concurrent welcomes for the same newcomer -> 1 succeeds (200), 2 return 409.
    const dupResponses = await Promise.all(
      Array.from({ length: 3 }, () =>
        handleRequest(
          new Request(`${ORIGIN}/api/welcome`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: welcomerCookie },
            body: JSON.stringify({ newcomer_handle: 'race-newcomer-1' }),
          }),
          env
        )
      )
    );
    assert.deepEqual(
      dupResponses.map((r) => r.status).sort((a, b) => a - b),
      [200, 409, 409]
    );

    // 13 more concurrent welcomes (newcomer-2 .. newcomer-14) -> strictly 9 more succeed (10 total), 4 return 429.
    const batchResponses = await Promise.all(
      Array.from({ length: 13 }, (_, idx) =>
        handleRequest(
          new Request(`${ORIGIN}/api/welcome`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: welcomerCookie },
            body: JSON.stringify({ newcomer_handle: `race-newcomer-${idx + 2}` }),
          }),
          env
        )
      )
    );
    const batchStatuses = batchResponses.map((r) => r.status).sort((a, b) => a - b);
    assert.deepEqual(batchStatuses, [
      200, 200, 200, 200, 200, 200, 200, 200, 200, 429, 429, 429, 429,
    ]);

    const summary = sqlite
      .prepare(
        `SELECT COUNT(*) AS c, COALESCE(SUM(points), 0) AS total
         FROM spark_events
         WHERE member_handle = ? AND event_type = 'welcome_newcomer'`
      )
      .get('race-welcomer') as { c: number; total: number };
    assert.equal(summary.c, 10);
    assert.equal(summary.total, 35);
  } finally {
    sqlite.close();
  }
});

test('GitHub OAuth callback blocks reserved handles and is_ai_agent accounts with 403', async () => {
  const { sqlite, env } = createD1Harness({
    githubClientId: 'gh_client_id',
    githubClientSecret: 'gh_client_secret',
  });
  const originalFetch = globalThis.fetch;

  try {
    sqlite
      .prepare(
        `INSERT INTO members (handle, display_name, tier_code, track, home_region, is_ai_agent)
         VALUES ('helper-ai-bot', 'Helper Bot (AI)', 'L0', 'exploring', 'photon-mountain', 1)`
      )
      .run();

    for (const blockedLogin of [
      'guildalf-steward',
      'Guildalf-Steward',
      'demo-founder',
      'Demo-Founder',
      'helper-ai-bot',
      'Helper-AI-Bot',
    ]) {
      const startRes = await handleRequest(new Request(`${ORIGIN}/auth/github`), env);
      assert.equal(startRes.status, 302);
      const authUrl = new URL(startRes.headers.get('location') || '');
      const state = authUrl.searchParams.get('state') || '';
      const stateCookie = cookiePair(findSetCookie(startRes, OAUTH_STATE_COOKIE_NAME));

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const target = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (target === 'https://github.com/login/oauth/access_token') {
          return new Response(JSON.stringify({ access_token: 'gho_mock' }), { status: 200 });
        }
        if (target === 'https://api.github.com/user') {
          return new Response(JSON.stringify({ login: blockedLogin, name: 'Spoofed Name' }), {
            status: 200,
          });
        }
        throw new Error(`Unexpected fetch URL: ${target}`);
      }) as typeof fetch;

      const cbRes = await handleRequest(
        new Request(`${ORIGIN}/auth/callback?code=ok&state=${encodeURIComponent(state)}`, {
          headers: { cookie: stateCookie },
        }),
        env
      );
      assert.equal(cbRes.status, 403, `Expected 403 for blocked login ${blockedLogin}`);
      const setCookies = cbRes.headers.getSetCookie();
      assert.equal(
        setCookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)),
        false,
        `Must not issue session cookie for ${blockedLogin}`
      );
    }

    const sessionCount = sqlite.prepare('SELECT COUNT(*) AS c FROM sessions').get() as { c: number };
    assert.equal(sessionCount.c, 0);
    const demoRow = sqlite
      .prepare('SELECT handle FROM members WHERE LOWER(handle) = ?')
      .get('demo-founder');
    assert.equal(demoRow, undefined);
  } finally {
    globalThis.fetch = originalFetch;
    sqlite.close();
  }
});

test('Fresh 0001_init.sql boot supports auth sessions and moderation_flags without 0003', async () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec('PRAGMA foreign_keys = ON;');
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0001_init.sql'), 'utf8'));

    const objects = sqlite
      .prepare("SELECT type, name FROM sqlite_master WHERE type IN ('table', 'index')")
      .all()
      .map((r) => `${String(r.type)}:${String(r.name)}`);

    assert.ok(objects.includes('table:sessions'), 'Missing sessions table in 0001_init.sql');
    assert.ok(objects.includes('table:moderation_flags'), 'Missing moderation_flags table in 0001_init.sql');
    assert.ok(objects.includes('index:idx_sessions_member'), 'Missing idx_sessions_member in 0001_init.sql');
    assert.ok(objects.includes('index:idx_moderation_flags_status'), 'Missing idx_moderation_flags_status in 0001_init.sql');

    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0002_seed_colorado.sql'), 'utf8'));

    const db: D1DatabaseLike = {
      prepare(query: string): D1PreparedLike {
        let params: SQLInputValue[] = [];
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
            const info = sqlite.prepare(query).run(...params);
            return {
              success: true,
              meta: {
                changes: Number(info.changes || 0),
                last_row_id: Number(info.lastInsertRowid || 0),
              },
            };
          },
        };
        return stmt;
      },
    };

    const env: AuthTestEnv = {
      DB: db,
      COMMUNITY_NAME: 'Colorado Startups',
      SITE_URL: ORIGIN,
      MAIN_SITE_URL: 'https://coloradostartups.org',
      SESSION_SECRET: TEST_SESSION_SECRET,
      DEMO_MODE: 'true',
    };

    const loginRes = await handleRequest(
      new Request(`${ORIGIN}/auth/demo`, { method: 'POST', headers: { origin: ORIGIN } }),
      env
    );
    assert.equal(loginRes.status, 200);
    const setCookie = findSetCookie(loginRes, SESSION_COOKIE_NAME);
    const sessionCookie = cookiePair(setCookie);
    const rawCookieValue = sessionCookie.slice(`${SESSION_COOKIE_NAME}=`.length);
    assert.match(rawCookieValue, /^[0-9a-f]{64}\.[A-Za-z0-9_-]{43}$/);

    const sessionRows = sqlite.prepare('SELECT COUNT(*) AS c FROM sessions').get() as { c: number };
    assert.equal(sessionRows.c, 1);

    const meRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie: sessionCookie } }),
      env
    );
    assert.equal(meRes.status, 200);
    const meBody = await readJson<{ member: AuthenticatedMember }>(meRes);
    assert.equal(meBody.member.handle, DEMO_GUEST_HANDLE);

    const flagRes = await handleRequest(
      new Request(`${ORIGIN}/api/flags`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: sessionCookie },
        body: JSON.stringify({ target_type: 'topic', target_id: 1, reason: 'Check base schema flag insert' }),
      }),
      env
    );
    assert.equal(flagRes.status, 201);
    const flagRow = sqlite
      .prepare('SELECT status, target_type, target_id FROM moderation_flags')
      .get() as { status: string; target_type: string; target_id: number } | undefined;
    assert.ok(flagRow);
    assert.equal(flagRow.status, 'open');
    assert.equal(flagRow.target_type, 'topic');
    assert.equal(flagRow.target_id, 1);

    const logoutRes = await handleRequest(
      new Request(`${ORIGIN}/auth/logout`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: sessionCookie },
      }),
      env
    );
    assert.equal(logoutRes.status, 200);
    const afterLogoutRows = sqlite.prepare('SELECT COUNT(*) AS c FROM sessions').get() as { c: number };
    assert.equal(afterLogoutRows.c, 0);
  } finally {
    sqlite.close();
  }
});

test('Ordered migration chain (0001..0007) boots cleanly and 0003 remains upgrade-safe for legacy DBs', () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const migrationsDir = resolve(__dirname, '../migrations');
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort();

  assert.equal(files[0], '0001_init.sql');
  for (const prefix of ['0001_', '0002_', '0003_', '0004_', '0005_', '0006_', '0007_']) {
    assert.ok(
      files.some((name) => name.startsWith(prefix)),
      `Expected migration file starting with ${prefix}`
    );
  }

  const fresh = new DatabaseSync(':memory:');
  try {
    fresh.exec('PRAGMA foreign_keys = ON;');
    for (const file of files) {
      fresh.exec(readFileSync(resolve(migrationsDir, file), 'utf8'));
    }

    const fkErrors = fresh.prepare('PRAGMA foreign_key_check;').all();
    assert.deepEqual(fkErrors, []);

    const regionSlugs = fresh
      .prepare("SELECT slug FROM halls WHERE category = 'region' ORDER BY sort_order ASC")
      .all()
      .map((r) => String(r.slug));
    assert.deepEqual(regionSlugs, [
      'photon-mountain',
      'fluxon-ridge',
      'plasma-prairie',
      'neuron-basin',
      'graviton-upland',
      'therma-mesa',
      'zeolite-plateau',
    ]);
    for (const legacySlug of [
      'space-peak',
      'fusion-canyon',
      'genome-basin',
      'aero-plateau',
      'therma-caldera',
      'helios-mesa',
    ]) {
      assert.equal(regionSlugs.includes(legacySlug), false, `Legacy slug leaked: ${legacySlug}`);
    }

    const tables = fresh
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name")
      .all()
      .map((r) => String(r.name));
    for (const expected of [
      'members',
      'halls',
      'topics',
      'replies',
      'spark_events',
      'kudos_log',
      'sessions',
      'moderation_flags',
      'badges',
      'member_badges',
      'adventures',
      'adventure_progress',
      'streak_ledger',
      'topics_fts',
    ]) {
      assert.ok(tables.includes(expected), `Missing table ${expected}`);
    }

    const indexes = fresh
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
      .all()
      .map((r) => String(r.name));
    assert.ok(indexes.includes('idx_sessions_member'));
    assert.ok(indexes.includes('idx_moderation_flags_status'));
  } finally {
    fresh.close();
  }

  // Legacy pre-#80 upgrade simulation: 0001+0002 without sessions/moderation_flags, then 0003.
  const legacy = new DatabaseSync(':memory:');
  try {
    legacy.exec('PRAGMA foreign_keys = ON;');
    legacy.exec(readFileSync(resolve(migrationsDir, '0001_init.sql'), 'utf8'));
    legacy.exec(readFileSync(resolve(migrationsDir, '0002_seed_colorado.sql'), 'utf8'));
    legacy.exec('DROP TABLE sessions; DROP TABLE moderation_flags;');
    legacy.exec(readFileSync(resolve(migrationsDir, '0003_trophies_adventures.sql'), 'utf8'));

    const objects = legacy
      .prepare("SELECT type, name FROM sqlite_master WHERE type IN ('table', 'index')")
      .all()
      .map((r) => `${String(r.type)}:${String(r.name)}`);
    assert.ok(objects.includes('table:sessions'));
    assert.ok(objects.includes('table:moderation_flags'));
    assert.ok(objects.includes('index:idx_sessions_member'));
    assert.ok(objects.includes('index:idx_moderation_flags_status'));
  } finally {
    legacy.close();
  }
});

test('signHmacSha256Hex, normalized base64url session cookie signing, legacy hex acceptance, and transparent rotation', async () => {
  const secret = TEST_SESSION_SECRET;
  const payload = 'a'.repeat(64);
  const expectedHex = createHmac('sha256', secret).update(payload).digest('hex');
  const expectedBase64Url = createHmac('sha256', secret).update(payload).digest('base64url');

  // Webhook HMAC helper remains sha256=<64-hex>.
  const signedHeader = await signHmacSha256Hex(secret, payload);
  assert.match(signedHeader, SHA256_HEX_SIGNATURE_RE);
  assert.equal(signedHeader, `sha256=${expectedHex}`);

  assert.equal(await verifyHmacSha256Hex(secret, payload, `sha256=${expectedHex}`), true);
  assert.equal(await verifyHmacSha256Hex(secret, payload, expectedBase64Url), false);
  assert.equal(await verifyHmacSha256Hex(secret, payload, `sha256=${expectedBase64Url}`), false);
  assert.equal(await verifyHmacSha256Hex(secret, payload, expectedHex), false);
  assert.equal(await verifyHmacSha256Hex(secret, payload, `sha256=${expectedHex.toUpperCase()}`), false);
  assert.equal(await verifyHmacSha256Hex(secret, payload, `sha256=${'f'.repeat(64)}`), false);

  // Normalized session cookie signing uses character-kit base64url (43 chars).
  const signedCookieValue = await signSessionToken(secret, payload);
  assert.match(signedCookieValue, /^[0-9a-f]{64}\.[A-Za-z0-9_-]{43}$/);
  assert.match(signedCookieValue.split('.')[1], SESSION_SIGNATURE_BASE64URL_RE);
  assert.equal(signedCookieValue, `${payload}.${expectedBase64Url}`);
  assert.deepEqual(await verifySignedSessionCookieWithFormat(secret, signedCookieValue), {
    rawToken: payload,
    format: 'base64url',
  });
  assert.equal(await verifySignedSessionCookie(secret, signedCookieValue), payload);

  // Dual-verify accepts live legacy hex session cookies while flagging format for rotation.
  assert.deepEqual(await verifySignedSessionCookieWithFormat(secret, `${payload}.${expectedHex}`), {
    rawToken: payload,
    format: 'legacy_hex',
  });
  assert.equal(await verifySignedSessionCookie(secret, `${payload}.${expectedHex}`), payload);

  // Reject wrong signer formats, invalid tokens, tampered/padded/uppercase sigs, and short secrets.
  await assert.rejects(
    () => signSessionToken(secret, payload, async () => `sha256=${expectedHex}`),
    /session_signature_format_mismatch/
  );
  await assert.rejects(
    () => signSessionToken(secret, payload, async () => expectedHex),
    /session_signature_format_mismatch/
  );
  await assert.rejects(
    () => signSessionToken(secret, 'not-64-hex'),
    /invalid_session_token_format/
  );
  assert.equal(await verifySignedSessionCookie(secret, `${payload}.${expectedBase64Url}=`), null);
  assert.equal(await verifySignedSessionCookie(secret, `${payload}.${expectedHex.toUpperCase()}`), null);
  assert.equal(await verifySignedSessionCookie(secret, `${payload}.sha256=${expectedHex}`), null);
  assert.equal(await verifySignedSessionCookie(secret, `${payload}.${'A'.repeat(43)}`), null);
  assert.equal(await verifySignedSessionCookie(secret, `${payload}.${'0'.repeat(64)}`), null);
  assert.equal(await verifySignedSessionCookie('short-secret', signedCookieValue), null);

  const { sqlite, env } = createD1Harness({ demoMode: 'true' });
  try {
    // 1. Newly issued cookie uses normalized base64url format and emits no redundant Set-Cookie on GET /api/me.
    const res = await handleRequest(
      new Request(`${ORIGIN}/auth/demo`, { method: 'POST', headers: { origin: ORIGIN } }),
      env
    );
    assert.equal(res.status, 200);
    const cookie = cookiePair(findSetCookie(res, SESSION_COOKIE_NAME));
    const value = cookie.slice(`${SESSION_COOKIE_NAME}=`.length);
    assert.match(value, /^[0-9a-f]{64}\.[A-Za-z0-9_-]{43}$/);

    const meRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie } }),
      env
    );
    assert.equal(meRes.status, 200);
    assert.equal(
      meRes.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)),
      false
    );

    // 2. Existing live legacy hex cookie authenticates and transparently rotates to base64url without breaking concurrent tabs.
    const legacyCookie = await createMemberWithSession(sqlite, env, 'legacy-migrator', 'Legacy Migrator');
    const legacyValue = legacyCookie.slice(`${SESSION_COOKIE_NAME}=`.length);
    const [legacyRawToken, legacySig] = legacyValue.split('.');
    assert.match(legacySig, /^[0-9a-f]{64}$/);

    const migratedRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie: legacyCookie } }),
      env
    );
    assert.equal(migratedRes.status, 200);
    const rotatedSetCookie = findSetCookie(migratedRes, SESSION_COOKIE_NAME);
    assert.match(rotatedSetCookie, /HttpOnly/i);
    assert.match(rotatedSetCookie, /Secure/i);
    assert.match(rotatedSetCookie, /SameSite=Lax/i);
    assert.match(rotatedSetCookie, /Path=\//i);
    assert.match(rotatedSetCookie, /Max-Age=\d+/i);
    const rotatedPair = cookiePair(rotatedSetCookie);
    const [rotatedRawToken, rotatedSig] = rotatedPair.slice(`${SESSION_COOKIE_NAME}=`.length).split('.');
    assert.equal(rotatedRawToken, legacyRawToken);
    assert.match(rotatedSig, SESSION_SIGNATURE_BASE64URL_RE);

    // Both rotated base64url cookie and concurrent legacy hex cookie still authenticate.
    const rotatedMe = await handleRequest(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie: rotatedPair } }),
      env
    );
    assert.equal(rotatedMe.status, 200);
    assert.equal(
      rotatedMe.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)),
      false
    );
    const concurrentLegacyMe = await handleRequest(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie: legacyCookie } }),
      env
    );
    assert.equal(concurrentLegacyMe.status, 200);

    // 3. Publicly cacheable responses NEVER emit Set-Cookie even when legacy cookie is sent.
    for (const publicPath of ['/styles.css', '/.well-known/agent-card.json', '/mcp/server-card']) {
      const publicRes = await handleRequest(
        new Request(`${ORIGIN}${publicPath}`, { headers: { cookie: legacyCookie } }),
        env
      );
      assert.equal(publicRes.status, 200, `Expected 200 on ${publicPath}`);
      assert.equal(
        publicRes.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)),
        false,
        `Must not attach Set-Cookie to public response ${publicPath}`
      );
    }

    // 4. Logout cleanly deletes session and clears cookie for BOTH legacy hex and base64url cookies.
    const legacyLogoutRes = await handleRequest(
      new Request(`${ORIGIN}/auth/logout`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: legacyCookie },
      }),
      env
    );
    assert.equal(legacyLogoutRes.status, 200);
    const legacySessionCookies = legacyLogoutRes.headers
      .getSetCookie()
      .filter((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
    assert.equal(legacySessionCookies.length, 1);
    assert.match(legacySessionCookies[0], /Max-Age=0/i);

    const afterLegacyLogout = await handleRequest(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie: rotatedPair } }),
      env
    );
    assert.equal(afterLegacyLogout.status, 401);

    const modernLogoutRes = await handleRequest(
      new Request(`${ORIGIN}/auth/logout`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie },
      }),
      env
    );
    assert.equal(modernLogoutRes.status, 200);
    assert.match(findSetCookie(modernLogoutRes, SESSION_COOKIE_NAME), /Max-Age=0/i);
  } finally {
    sqlite.close();
  }

  // 5. Short SESSION_SECRET (<16 chars) fails cleanly with 503 before creating any session row.
  const shortSecretHarness = createD1Harness({ demoMode: 'true', sessionSecret: 'short-15-chars!' });
  try {
    const shortRes = await handleRequest(
      new Request(`${ORIGIN}/auth/demo`, { method: 'POST', headers: { origin: ORIGIN } }),
      shortSecretHarness.env
    );
    assert.equal(shortRes.status, 503);
    const count = shortSecretHarness.sqlite.prepare('SELECT COUNT(*) AS c FROM sessions').get() as { c: number };
    assert.equal(count.c, 0);
  } finally {
    shortSecretHarness.sqlite.close();
  }

  // 6. Optional cookie rotation failure (expiry lookup throws) must not mask a successful 201 write.
  const flakyHarness = createD1Harness();
  try {
    const legacyCookie = await createMemberWithSession(flakyHarness.sqlite, flakyHarness.env, 'flaky-user', 'Flaky User');
    const origPrepare = flakyHarness.env.DB.prepare.bind(flakyHarness.env.DB);
    flakyHarness.env.DB.prepare = (query: string) => {
      if (query.includes('SELECT expires_at') && query.includes('FROM sessions')) {
        return {
          bind() {
            return this;
          },
          async all() {
            throw new Error('simulated_expiry_lookup_failure');
          },
          async first() {
            throw new Error('simulated_expiry_lookup_failure');
          },
          async run() {
            throw new Error('simulated_expiry_lookup_failure');
          },
        };
      }
      return origPrepare(query);
    };

    const topicRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: legacyCookie },
        body: JSON.stringify({ hall_slug: 'tavern', title: 'Rotation Safety', body: 'Write survives flaky rotation.' }),
      }),
      flakyHarness.env
    );
    assert.equal(topicRes.status, 201);
    const topicCount = flakyHarness.sqlite
      .prepare('SELECT COUNT(*) AS c FROM topics WHERE title = ?')
      .get('Rotation Safety') as { c: number };
    assert.equal(topicCount.c, 1);
  } finally {
    flakyHarness.sqlite.close();
  }
});

test('acceptReply transactional batch rolls back cleanly on base, mentor boost, and reply marker failures (#51)', async () => {
  let hook: ((query: string, params: readonly SQLInputValue[]) => void) | null = null;
  const { sqlite, env } = createD1Harness({
    beforeRun: (query, params) => {
      hook?.(query, params);
    },
  });
  try {
    const aliceCookie = await createMemberWithSession(sqlite, env, 'tx-alice', 'Tx Alice');
    const bobCookie = await createMemberWithSession(sqlite, env, 'tx-bob', 'Tx Bob');
    const carolCookie = await createMemberWithSession(sqlite, env, 'tx-carol', 'Tx Carol');
    const mentorCookie = await createMemberWithSession(sqlite, env, 'tx-mentor', 'Tx Mentor');
    sqlite.prepare("UPDATE members SET tier_code = 'L4', track = 'revenue_led' WHERE handle = ?").run('tx-mentor');

    const createTopicAndReplies = async (title: string) => {
      const topicRes = await handleRequest(
        new Request(`${ORIGIN}/api/topics`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
          body: JSON.stringify({ hall_slug: 'quest-board', title, body: 'Question body' }),
        }),
        env
      );
      assert.equal(topicRes.status, 201);
      const topicId = (await readJson<{ topic: { id: number } }>(topicRes)).topic.id;

      const bobReplyRes = await handleRequest(
        new Request(`${ORIGIN}/api/topics/${topicId}/replies`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: bobCookie },
          body: JSON.stringify({ body: 'Bob answer' }),
        }),
        env
      );
      const bobReplyId = (await readJson<{ reply: { id: number } }>(bobReplyRes)).reply.id;

      const carolReplyRes = await handleRequest(
        new Request(`${ORIGIN}/api/topics/${topicId}/replies`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: carolCookie },
          body: JSON.stringify({ body: 'Carol answer' }),
        }),
        env
      );
      const carolReplyId = (await readJson<{ reply: { id: number } }>(carolReplyRes)).reply.id;

      const mentorReplyRes = await handleRequest(
        new Request(`${ORIGIN}/api/topics/${topicId}/replies`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: mentorCookie },
          body: JSON.stringify({ body: 'Mentor answer' }),
        }),
        env
      );
      const mentorReplyId = (await readJson<{ reply: { id: number } }>(mentorReplyRes)).reply.id;

      return { topicId, bobReplyId, carolReplyId, mentorReplyId };
    };

    const getTopicClaim = (topicId: number) =>
      (sqlite.prepare('SELECT accepted_reply_id FROM topics WHERE id = ?').get(topicId) as {
        accepted_reply_id: number | null;
      }).accepted_reply_id;
    const getReplyAccepted = (replyId: number) =>
      (sqlite.prepare('SELECT is_accepted FROM replies WHERE id = ?').get(replyId) as {
        is_accepted: number;
      }).is_accepted;
    const getTopicSparks = (topicId: number) =>
      sqlite
        .prepare(
          `SELECT member_handle, points, source_ref FROM spark_events
           WHERE event_type = 'accepted_solution' AND (source_ref = ? OR source_ref = ?)
           ORDER BY source_ref`
        )
        .all(`topic:${topicId}`, `mentor-boost:topic:${topicId}`) as Array<{
        member_handle: string;
        points: number;
        source_ref: string;
      }>;

    // 1. Fail on base spark_events insert -> full rollback, retry succeeds once.
    const t1 = await createTopicAndReplies('Base spark failure topic');
    hook = (query) => {
      if (query.includes('INSERT OR IGNORE INTO spark_events')) {
        throw new Error('injected_base_spark_failure');
      }
    };
    const t1Fail = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t1.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t1Fail.status, 500);
    assert.equal(getTopicClaim(t1.topicId), null);
    assert.equal(getReplyAccepted(t1.bobReplyId), 0);
    assert.equal(getTopicSparks(t1.topicId).length, 0);

    hook = null;
    const t1Retry = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t1.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t1Retry.status, 200);
    const t1Body = await readJson<{ award: { status: string; points: number } }>(t1Retry);
    assert.deepEqual(t1Body.award, { status: 'awarded', points: 15 });
    assert.equal(getTopicClaim(t1.topicId), t1.bobReplyId);
    assert.equal(getReplyAccepted(t1.bobReplyId), 1);
    assert.equal(getTopicSparks(t1.topicId).length, 1);

    const t1Carol = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t1.carolReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t1Carol.status, 409);

    const t1Repeat = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t1.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t1Repeat.status, 409);
    assert.equal(getTopicSparks(t1.topicId).length, 1);

    // 2. Fail on reply marker update -> full rollback allows competing reply to win.
    const t2 = await createTopicAndReplies('Reply marker failure topic');
    hook = (query) => {
      if (query.includes('UPDATE replies') && query.includes('SET is_accepted = 1')) {
        throw new Error('injected_reply_marker_failure');
      }
    };
    const t2Fail = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t2.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t2Fail.status, 500);
    assert.equal(getTopicClaim(t2.topicId), null);
    assert.equal(getReplyAccepted(t2.bobReplyId), 0);
    assert.equal(getTopicSparks(t2.topicId).length, 0);

    hook = null;
    const t2Carol = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t2.carolReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t2Carol.status, 200);
    assert.equal(getTopicClaim(t2.topicId), t2.carolReplyId);
    assert.equal(getReplyAccepted(t2.carolReplyId), 1);
    assert.equal(getReplyAccepted(t2.bobReplyId), 0);
    assert.deepEqual(
      getTopicSparks(t2.topicId).map((r) => ({ handle: r.member_handle, points: r.points })),
      [{ handle: 'tx-carol', points: 15 }]
    );

    const t2BobLate = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t2.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t2BobLate.status, 409);

    // 3. Fail on mentor boost spark insert -> rolls back base award too; retry awards 23 once.
    const t3 = await createTopicAndReplies('Mentor boost failure topic');
    hook = (query, params) => {
      if (
        query.includes('INSERT OR IGNORE INTO spark_events') &&
        params.some((p) => typeof p === 'string' && p.startsWith('mentor-boost:'))
      ) {
        throw new Error('injected_mentor_boost_failure');
      }
    };
    const t3Fail = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t3.mentorReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t3Fail.status, 500);
    assert.equal(getTopicClaim(t3.topicId), null);
    assert.equal(getReplyAccepted(t3.mentorReplyId), 0);
    assert.equal(getTopicSparks(t3.topicId).length, 0);

    hook = null;
    const t3Retry = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t3.mentorReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t3Retry.status, 200);
    const t3Body = await readJson<{
      award: { status: string; points: number };
      mentor_boost: { applied: boolean; bonus_points: number; total_points: number };
    }>(t3Retry);
    assert.deepEqual(t3Body.award, { status: 'awarded', points: 23 });
    assert.equal(t3Body.mentor_boost.applied, true);
    assert.equal(t3Body.mentor_boost.bonus_points, 8);
    assert.equal(t3Body.mentor_boost.total_points, 23);
    assert.equal(getTopicClaim(t3.topicId), t3.mentorReplyId);
    assert.equal(getReplyAccepted(t3.mentorReplyId), 1);
    assert.deepEqual(
      getTopicSparks(t3.topicId).map((r) => ({ source_ref: r.source_ref, points: r.points })),
      [
        { source_ref: `mentor-boost:topic:${t3.topicId}`, points: 8 },
        { source_ref: `topic:${t3.topicId}`, points: 15 },
      ]
    );

    const t3Repeat = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t3.mentorReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t3Repeat.status, 409);
    assert.equal(getTopicSparks(t3.topicId).length, 2);

    // 4. Pre-existing stranded claim repair in batch mode (accepted_reply_id set, is_accepted = 0, 0 sparks).
    const t4 = await createTopicAndReplies('Pre-existing stranded claim batch');
    sqlite.prepare('UPDATE topics SET accepted_reply_id = ? WHERE id = ?').run(t4.bobReplyId, t4.topicId);

    const t4Competing = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t4.carolReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t4Competing.status, 409);

    const t4Repair = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t4.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t4Repair.status, 200);
    assert.deepEqual((await readJson<{ award: { status: string; points: number } }>(t4Repair)).award, {
      status: 'awarded',
      points: 15,
    });
    assert.equal(getTopicClaim(t4.topicId), t4.bobReplyId);
    assert.equal(getReplyAccepted(t4.bobReplyId), 1);
    assert.equal(getTopicSparks(t4.topicId).length, 1);

    const t4After = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t4.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t4After.status, 409);
    assert.equal(getTopicSparks(t4.topicId).length, 1);

    // 5. Live tier changes between initial lookup and batch commit (both lost and gained mentor bonus).
    const t5 = await createTopicAndReplies('Tier change loses mentor bonus');
    let t5Changed = false;
    hook = (query) => {
      if (!t5Changed && query.includes('UPDATE topics') && query.includes('SET accepted_reply_id = ?1')) {
        t5Changed = true;
        // Asker upgrades from L0 to L4 after initial SELECT and before the claim batch executes.
        sqlite.prepare("UPDATE members SET tier_code = 'L4', track = 'revenue_led' WHERE handle = ?").run('tx-alice');
      }
    };
    const t5Res = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t5.mentorReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    hook = null;
    assert.equal(t5Res.status, 200);
    const t5Body = await readJson<{
      award: { status: string; points: number };
      mentor_boost: {
        applied: boolean;
        bonus_points: number;
        total_points: number;
        helper_tier: string;
        recipient_tier: string;
      };
    }>(t5Res);
    assert.deepEqual(t5Body.award, { status: 'awarded', points: 15 });
    assert.equal(t5Body.mentor_boost.applied, false);
    assert.equal(t5Body.mentor_boost.bonus_points, 0);
    assert.equal(t5Body.mentor_boost.total_points, 15);
    assert.equal(t5Body.mentor_boost.helper_tier, 'L4');
    assert.equal(t5Body.mentor_boost.recipient_tier, 'L4');
    assert.equal(getTopicSparks(t5.topicId).length, 1);

    // Restore tx-alice to L0, then test gained bonus when helper upgrades from L0 to L4 mid-flight.
    sqlite.prepare("UPDATE members SET tier_code = 'L0', track = 'exploring' WHERE handle = ?").run('tx-alice');
    const t6 = await createTopicAndReplies('Tier change gains mentor bonus');
    let t6Changed = false;
    hook = (query) => {
      if (!t6Changed && query.includes('UPDATE topics') && query.includes('SET accepted_reply_id = ?1')) {
        t6Changed = true;
        // Bob upgrades from L0 to L4 after initial SELECT and before the claim batch executes.
        sqlite.prepare("UPDATE members SET tier_code = 'L4', track = 'revenue_led' WHERE handle = ?").run('tx-bob');
      }
    };
    const t6Res = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t6.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    hook = null;
    assert.equal(t6Res.status, 200);
    const t6Body = await readJson<{
      award: { status: string; points: number };
      mentor_boost: {
        applied: boolean;
        multiplier: number;
        bonus_points: number;
        total_points: number;
        helper_tier: string;
        recipient_tier: string;
      };
    }>(t6Res);
    assert.deepEqual(t6Body.award, { status: 'awarded', points: 23 });
    assert.equal(t6Body.mentor_boost.applied, true);
    assert.equal(t6Body.mentor_boost.multiplier, 1.5);
    assert.equal(t6Body.mentor_boost.bonus_points, 8);
    assert.equal(t6Body.mentor_boost.total_points, 23);
    assert.equal(t6Body.mentor_boost.helper_tier, 'L4');
    assert.equal(t6Body.mentor_boost.recipient_tier, 'L0');
    assert.deepEqual(
      getTopicSparks(t6.topicId).map((r) => ({ source_ref: r.source_ref, points: r.points })),
      [
        { source_ref: `mentor-boost:topic:${t6.topicId}`, points: 8 },
        { source_ref: `topic:${t6.topicId}`, points: 15 },
      ]
    );
  } finally {
    hook = null;
    sqlite.close();
  }
});

test('acceptReply sequential fallback rolls back and repairs stranded claims without duplicate awards (#51)', async () => {
  let hook: ((query: string, params: readonly SQLInputValue[]) => void) | null = null;
  const { sqlite, env } = createD1Harness({
    enableBatch: false,
    beforeRun: (query, params) => {
      hook?.(query, params);
    },
  });
  try {
    assert.equal(env.DB.batch, undefined);
    const aliceCookie = await createMemberWithSession(sqlite, env, 'seq-alice', 'Seq Alice');
    const bobCookie = await createMemberWithSession(sqlite, env, 'seq-bob', 'Seq Bob');
    const carolCookie = await createMemberWithSession(sqlite, env, 'seq-carol', 'Seq Carol');

    const setupTopic = async (title: string) => {
      const topicRes = await handleRequest(
        new Request(`${ORIGIN}/api/topics`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
          body: JSON.stringify({ hall_slug: 'quest-board', title, body: 'Question body' }),
        }),
        env
      );
      const topicId = (await readJson<{ topic: { id: number } }>(topicRes)).topic.id;

      const bobRes = await handleRequest(
        new Request(`${ORIGIN}/api/topics/${topicId}/replies`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: bobCookie },
          body: JSON.stringify({ body: 'Bob reply' }),
        }),
        env
      );
      const bobReplyId = (await readJson<{ reply: { id: number } }>(bobRes)).reply.id;

      const carolRes = await handleRequest(
        new Request(`${ORIGIN}/api/topics/${topicId}/replies`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: carolCookie },
          body: JSON.stringify({ body: 'Carol reply' }),
        }),
        env
      );
      const carolReplyId = (await readJson<{ reply: { id: number } }>(carolRes)).reply.id;

      return { topicId, bobReplyId, carolReplyId };
    };

    const getClaim = (topicId: number) =>
      (sqlite.prepare('SELECT accepted_reply_id FROM topics WHERE id = ?').get(topicId) as {
        accepted_reply_id: number | null;
      }).accepted_reply_id;
    const getAccepted = (replyId: number) =>
      (sqlite.prepare('SELECT is_accepted FROM replies WHERE id = ?').get(replyId) as {
        is_accepted: number;
      }).is_accepted;
    const getSparksCount = (topicId: number) =>
      (sqlite
        .prepare("SELECT COUNT(*) AS c FROM spark_events WHERE event_type = 'accepted_solution' AND source_ref = ?")
        .get(`topic:${topicId}`) as { c: number }).c;

    // 1. Fail on base spark insert -> compensating rollback clears accepted_reply_id; retry succeeds once.
    const t1 = await setupTopic('Seq spark failure');
    hook = (query) => {
      if (query.includes('INSERT OR IGNORE INTO spark_events')) {
        throw new Error('injected_seq_spark_failure');
      }
    };
    const t1Fail = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t1.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t1Fail.status, 500);
    assert.equal(getClaim(t1.topicId), null);
    assert.equal(getAccepted(t1.bobReplyId), 0);
    assert.equal(getSparksCount(t1.topicId), 0);

    hook = null;
    const t1Retry = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t1.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t1Retry.status, 200);
    assert.deepEqual((await readJson<{ award: { status: string; points: number } }>(t1Retry)).award, {
      status: 'awarded',
      points: 15,
    });
    assert.equal(getClaim(t1.topicId), t1.bobReplyId);
    assert.equal(getAccepted(t1.bobReplyId), 1);
    assert.equal(getSparksCount(t1.topicId), 1);

    // 2. Fail reply marker AND rollback (leaving stranded claim with 1 spark event) -> repair on retry with no duplicate.
    const t2 = await setupTopic('Seq stranded claim with spark');
    hook = (query) => {
      if (query.includes('UPDATE replies') && query.includes('SET is_accepted = 1')) {
        throw new Error('injected_seq_marker_failure');
      }
      if (query.includes('DELETE FROM spark_events')) {
        throw new Error('injected_rollback_delete_failure');
      }
      if (query.includes('SET accepted_reply_id = NULL')) {
        throw new Error('injected_rollback_topic_failure');
      }
    };
    const t2Fail = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t2.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t2Fail.status, 500);
    assert.equal(getClaim(t2.topicId), t2.bobReplyId);
    assert.equal(getAccepted(t2.bobReplyId), 0);
    assert.equal(getSparksCount(t2.topicId), 1);

    hook = null;
    const t2Competing = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t2.carolReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t2Competing.status, 409);
    assert.equal((await readJson<{ error: string }>(t2Competing)).error, 'topic_already_accepted');
    assert.equal(getAccepted(t2.carolReplyId), 0);
    assert.equal(getSparksCount(t2.topicId), 1);

    const t2Repair = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t2.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t2Repair.status, 200);
    assert.equal(getClaim(t2.topicId), t2.bobReplyId);
    assert.equal(getAccepted(t2.bobReplyId), 1);
    assert.equal(getSparksCount(t2.topicId), 1);

    const t2After = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t2.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t2After.status, 409);
    assert.equal(getSparksCount(t2.topicId), 1);

    // 3. Stranded claim with 0 sparks (delete succeeded, topic reset failed) -> repair inserts 1 spark and marks accepted.
    const t3 = await setupTopic('Seq stranded claim without spark');
    hook = (query) => {
      if (query.includes('UPDATE replies') && query.includes('SET is_accepted = 1')) {
        throw new Error('injected_seq_marker_failure');
      }
      if (query.includes('SET accepted_reply_id = NULL')) {
        throw new Error('injected_rollback_topic_failure');
      }
    };
    const t3Fail = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t3.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t3Fail.status, 500);
    assert.equal(getClaim(t3.topicId), t3.bobReplyId);
    assert.equal(getAccepted(t3.bobReplyId), 0);
    assert.equal(getSparksCount(t3.topicId), 0);

    hook = null;
    const t3Repair = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t3.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t3Repair.status, 200);
    assert.deepEqual((await readJson<{ award: { status: string; points: number } }>(t3Repair)).award, {
      status: 'awarded',
      points: 15,
    });
    assert.equal(getClaim(t3.topicId), t3.bobReplyId);
    assert.equal(getAccepted(t3.bobReplyId), 1);
    assert.equal(getSparksCount(t3.topicId), 1);

    // 4. Retry-vs-rollback race: if a retry finalizes is_accepted = 1 before catch rollback runs,
    // compensating DELETE and UPDATE must not strip sparks or release the winning claim.
    const t4 = await setupTopic('Seq retry vs rollback race');
    hook = (query) => {
      if (query.includes('UPDATE replies') && query.includes('SET is_accepted = 1')) {
        // Simulate a concurrent retry completing the acceptance right before this request fails into catch.
        sqlite.prepare('UPDATE replies SET is_accepted = 1 WHERE id = ?').run(t4.bobReplyId);
        throw new Error('injected_late_marker_timeout_after_commit');
      }
    };
    const t4Fail = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t4.bobReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t4Fail.status, 500);
    hook = null;
    assert.equal(getClaim(t4.topicId), t4.bobReplyId);
    assert.equal(getAccepted(t4.bobReplyId), 1);
    assert.equal(getSparksCount(t4.topicId), 1);

    const t4Competing = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${t4.carolReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(t4Competing.status, 409);
    assert.equal(getClaim(t4.topicId), t4.bobReplyId);
    assert.equal(getAccepted(t4.carolReplyId), 0);
    assert.equal(getSparksCount(t4.topicId), 1);
  } finally {
    hook = null;
    sqlite.close();
  }
});

test('acceptReply preserves opt-out, self-accept, and single-winner concurrency under failure/retry (#51)', async () => {
  let hook: ((query: string, params: readonly SQLInputValue[]) => void) | null = null;
  const { sqlite, env } = createD1Harness({
    beforeRun: (query, params) => {
      hook?.(query, params);
    },
  });
  try {
    const aliceCookie = await createMemberWithSession(sqlite, env, 'inv-alice', 'Inv Alice');
    const optOutCookie = await createMemberWithSession(sqlite, env, 'inv-optout', 'Inv OptOut');
    const bobCookie = await createMemberWithSession(sqlite, env, 'inv-bob', 'Inv Bob');
    const carolCookie = await createMemberWithSession(sqlite, env, 'inv-carol', 'Inv Carol');

    sqlite.prepare('UPDATE members SET sparks_opt_out = 1 WHERE handle = ?').run('inv-optout');

    const topicRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
        body: JSON.stringify({ hall_slug: 'quest-board', title: 'Opt-out invariance', body: 'Body' }),
      }),
      env
    );
    const topicId = (await readJson<{ topic: { id: number } }>(topicRes)).topic.id;

    const aliceReplyRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${topicId}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
        body: JSON.stringify({ body: 'Self reply' }),
      }),
      env
    );
    const aliceReplyId = (await readJson<{ reply: { id: number } }>(aliceReplyRes)).reply.id;

    const optOutReplyRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${topicId}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: optOutCookie },
        body: JSON.stringify({ body: 'Opt-out answer' }),
      }),
      env
    );
    const optOutReplyId = (await readJson<{ reply: { id: number } }>(optOutReplyRes)).reply.id;

    // Self-accept remains blocked.
    const selfRes = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${aliceReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(selfRes.status, 400);

    // Inject failure on reply marker for opted-out helper -> rolls back cleanly.
    hook = (query) => {
      if (query.includes('UPDATE replies') && query.includes('SET is_accepted = 1')) {
        throw new Error('injected_optout_marker_failure');
      }
    };
    const failRes = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${optOutReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(failRes.status, 500);
    const rolledBack = sqlite
      .prepare('SELECT accepted_reply_id FROM topics WHERE id = ?')
      .get(topicId) as { accepted_reply_id: number | null };
    assert.equal(rolledBack.accepted_reply_id, null);

    hook = null;
    const retryRes = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${optOutReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(retryRes.status, 200);
    const retryBody = await readJson<{ award: { status: string; points: number } }>(retryRes);
    assert.deepEqual(retryBody.award, { status: 'opted_out', points: 0 });
    const sparkCountAfterOptOut = (sqlite
      .prepare("SELECT COUNT(*) AS c FROM spark_events WHERE event_type = 'accepted_solution' AND source_ref = ?")
      .get(`topic:${topicId}`) as { c: number }).c;
    assert.equal(sparkCountAfterOptOut, 0);

    // Opting back in later cannot retroactively claim the already accepted topic.
    sqlite.prepare('UPDATE members SET sparks_opt_out = 0 WHERE handle = ?').run('inv-optout');
    const retroactiveRes = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${optOutReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: aliceCookie },
      }),
      env
    );
    assert.equal(retroactiveRes.status, 409);
    const sparkCountAfterOptIn = (sqlite
      .prepare("SELECT COUNT(*) AS c FROM spark_events WHERE event_type = 'accepted_solution' AND source_ref = ?")
      .get(`topic:${topicId}`) as { c: number }).c;
    assert.equal(sparkCountAfterOptIn, 0);

    // Concurrent competing accepts -> strictly [200, 409], 1 accepted reply, 1 spark event.
    const t2Res = await handleRequest(
      new Request(`${ORIGIN}/api/topics`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
        body: JSON.stringify({ hall_slug: 'quest-board', title: 'Concurrent competing', body: 'Body' }),
      }),
      env
    );
    const t2Id = (await readJson<{ topic: { id: number } }>(t2Res)).topic.id;
    const bobReplyRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${t2Id}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: bobCookie },
        body: JSON.stringify({ body: 'Bob' }),
      }),
      env
    );
    const bobReplyId = (await readJson<{ reply: { id: number } }>(bobReplyRes)).reply.id;
    const carolReplyRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${t2Id}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: carolCookie },
        body: JSON.stringify({ body: 'Carol' }),
      }),
      env
    );
    const carolReplyId = (await readJson<{ reply: { id: number } }>(carolReplyRes)).reply.id;

    const competingResponses = await Promise.all([
      handleRequest(
        new Request(`${ORIGIN}/api/replies/${bobReplyId}/accept`, {
          method: 'POST',
          headers: { origin: ORIGIN, cookie: aliceCookie },
        }),
        env
      ),
      handleRequest(
        new Request(`${ORIGIN}/api/replies/${carolReplyId}/accept`, {
          method: 'POST',
          headers: { origin: ORIGIN, cookie: aliceCookie },
        }),
        env
      ),
    ]);
    assert.deepEqual(
      competingResponses.map((r) => r.status).sort((a, b) => a - b),
      [200, 409]
    );
    const t2AcceptedCount = (sqlite
      .prepare('SELECT COUNT(*) AS c FROM replies WHERE topic_id = ? AND is_accepted = 1')
      .get(t2Id) as { c: number }).c;
    const t2SparkCount = (sqlite
      .prepare("SELECT COUNT(*) AS c FROM spark_events WHERE event_type = 'accepted_solution' AND source_ref = ?")
      .get(`topic:${t2Id}`) as { c: number }).c;
    assert.equal(t2AcceptedCount, 1);
    assert.equal(t2SparkCount, 1);

    // Concurrent duplicate accepts of the same reply -> strictly [200, 409], 1 spark event.
    const t3Res = await handleRequest(
      new Request(`${ORIGIN}/api/topics`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
        body: JSON.stringify({ hall_slug: 'quest-board', title: 'Concurrent duplicate', body: 'Body' }),
      }),
      env
    );
    const t3Id = (await readJson<{ topic: { id: number } }>(t3Res)).topic.id;
    const t3BobReplyRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${t3Id}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: bobCookie },
        body: JSON.stringify({ body: 'Bob' }),
      }),
      env
    );
    const t3BobReplyId = (await readJson<{ reply: { id: number } }>(t3BobReplyRes)).reply.id;

    const dupResponses = await Promise.all([
      handleRequest(
        new Request(`${ORIGIN}/api/replies/${t3BobReplyId}/accept`, {
          method: 'POST',
          headers: { origin: ORIGIN, cookie: aliceCookie },
        }),
        env
      ),
      handleRequest(
        new Request(`${ORIGIN}/api/replies/${t3BobReplyId}/accept`, {
          method: 'POST',
          headers: { origin: ORIGIN, cookie: aliceCookie },
        }),
        env
      ),
    ]);
    assert.deepEqual(
      dupResponses.map((r) => r.status).sort((a, b) => a - b),
      [200, 409]
    );
    const t3SparkCount = (sqlite
      .prepare("SELECT COUNT(*) AS c FROM spark_events WHERE event_type = 'accepted_solution' AND source_ref = ?")
      .get(`topic:${t3Id}`) as { c: number }).c;
    assert.equal(t3SparkCount, 1);
  } finally {
    hook = null;
    sqlite.close();
  }
});

test('givePeerKudos transactional batch rolls back cleanly on Sparks write failure and repairs stranded kudos (#52)', async () => {
  let hook: ((query: string, params: readonly SQLInputValue[]) => void) | null = null;
  const { sqlite, env } = createD1Harness({
    beforeRun: (query, params) => {
      hook?.(query, params);
    },
  });
  try {
    const giverCookie = await createMemberWithSession(sqlite, env, 'kb-giver', 'KB Giver');
    for (const handle of ['kb-recv-1', 'kb-recv-2', 'kb-recv-3', 'kb-recv-4', 'kb-stranded', 'kb-optout']) {
      sqlite
        .prepare(
          `INSERT INTO members (handle, display_name, tier_code, track, home_region)
           VALUES (?, ?, 'L0', 'exploring', 'photon-mountain')`
        )
        .run(handle, handle);
    }

    const sendKudos = (receiverHandle: string, topicId?: number) =>
      handleRequest(
        new Request(`${ORIGIN}/api/kudos`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
          body: JSON.stringify(
            topicId !== undefined
              ? { receiver_handle: receiverHandle, topic_id: topicId }
              : { receiver_handle: receiverHandle }
          ),
        }),
        env
      );

    const countKudos = (giver: string, receiver?: string) =>
      (receiver
        ? (sqlite
            .prepare('SELECT COUNT(*) AS c FROM kudos_log WHERE giver_handle = ? AND receiver_handle = ?')
            .get(giver, receiver) as { c: number })
        : (sqlite
            .prepare('SELECT COUNT(*) AS c FROM kudos_log WHERE giver_handle = ?')
            .get(giver) as { c: number })).c;

    const countPeerSparks = (receiver: string) =>
      (sqlite
        .prepare("SELECT COUNT(*) AS c FROM spark_events WHERE member_handle = ? AND event_type = 'peer_kudos'")
        .get(receiver) as { c: number }).c;

    // 1. Fail on spark_events insert -> full rollback (0 kudos_log, 0 spark_events); retry succeeds once.
    hook = (query) => {
      if (query.includes('INSERT OR IGNORE INTO spark_events')) {
        throw new Error('injected_kudos_spark_failure');
      }
    };
    const r1Fail = await sendKudos('kb-recv-1', 1);
    assert.equal(r1Fail.status, 500);
    assert.equal(countKudos('kb-giver', 'kb-recv-1'), 0);
    assert.equal(countPeerSparks('kb-recv-1'), 0);

    hook = null;
    const r1Retry = await sendKudos('kb-recv-1', 1);
    assert.equal(r1Retry.status, 201);
    const r1Body = await readJson<{ kudos_id: number; points: number; status: string }>(r1Retry);
    assert.equal(r1Body.points, 10);
    assert.equal(r1Body.status, 'awarded');
    assert.equal(countKudos('kb-giver', 'kb-recv-1'), 1);
    assert.equal(countPeerSparks('kb-recv-1'), 1);
    const r1Spark = sqlite
      .prepare("SELECT source_ref, points FROM spark_events WHERE member_handle = ? AND event_type = 'peer_kudos'")
      .get('kb-recv-1') as { source_ref: string; points: number };
    assert.deepEqual({ ...r1Spark }, { source_ref: `kudos:${r1Body.kudos_id}`, points: 10 });

    const r1Repeat = await sendKudos('kb-recv-1');
    assert.equal(r1Repeat.status, 429);
    assert.equal((await readJson<{ error: string }>(r1Repeat)).error, 'weekly_pair_cap_reached');

    // 2. Failed Sparks write on recv-2 must not consume one of the 3 daily slots.
    hook = (query) => {
      if (query.includes('INSERT OR IGNORE INTO spark_events')) {
        throw new Error('injected_daily_slot_failure');
      }
    };
    const r2Fail = await sendKudos('kb-recv-2');
    assert.equal(r2Fail.status, 500);
    assert.equal(countKudos('kb-giver'), 1);

    hook = null;
    const r2Ok = await sendKudos('kb-recv-2');
    assert.equal(r2Ok.status, 201);
    const r3Ok = await sendKudos('kb-recv-3');
    assert.equal(r3Ok.status, 201);
    assert.equal(countKudos('kb-giver'), 3);
    assert.equal(countPeerSparks('kb-recv-2'), 1);
    assert.equal(countPeerSparks('kb-recv-3'), 1);

    const r4Cap = await sendKudos('kb-recv-4');
    assert.equal(r4Cap.status, 429);
    assert.equal((await readJson<{ error: string }>(r4Cap)).error, 'daily_giver_cap_reached');

    // 3. Pre-existing stranded kudos_log row repaired cleanly on retry without duplicating kudos_log or sparks.
    const strandGiverCookie = await createMemberWithSession(sqlite, env, 'kb-strand-giver', 'KB Strand Giver');
    const strandedInsert = sqlite
      .prepare(
        `INSERT INTO kudos_log (giver_handle, receiver_handle, topic_id, awarded_on)
         VALUES ('kb-strand-giver', 'kb-stranded', NULL, strftime('%Y-%m-%d', 'now'))`
      )
      .run();
    const strandedId = Number(strandedInsert.lastInsertRowid);
    assert.equal(countPeerSparks('kb-stranded'), 0);

    const strandRetry = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: strandGiverCookie },
        body: JSON.stringify({ receiver_handle: 'kb-stranded' }),
      }),
      env
    );
    assert.equal(strandRetry.status, 201);
    const strandBody = await readJson<{ kudos_id: number; points: number; status: string }>(strandRetry);
    assert.equal(strandBody.kudos_id, strandedId);
    assert.equal(strandBody.points, 10);
    assert.equal(strandBody.status, 'awarded');
    assert.equal(countKudos('kb-strand-giver', 'kb-stranded'), 1);
    assert.equal(countPeerSparks('kb-stranded'), 1);

    const strandRepeat = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: strandGiverCookie },
        body: JSON.stringify({ receiver_handle: 'kb-stranded' }),
      }),
      env
    );
    assert.equal(strandRepeat.status, 429);
    assert.equal((await readJson<{ error: string }>(strandRepeat)).error, 'weekly_pair_cap_reached');
    assert.equal(countPeerSparks('kb-stranded'), 1);

    // 4. Concurrent opt-out right before INSERT INTO kudos_log returns 400 receiver_opted_out with 0 rows written.
    let flippedOptOut = false;
    hook = (query) => {
      if (!flippedOptOut && query.includes('INSERT INTO kudos_log')) {
        flippedOptOut = true;
        sqlite.prepare('UPDATE members SET sparks_opt_out = 1 WHERE handle = ?').run('kb-optout');
      }
    };
    const optOutRace = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: strandGiverCookie },
        body: JSON.stringify({ receiver_handle: 'kb-optout' }),
      }),
      env
    );
    hook = null;
    assert.equal(optOutRace.status, 400);
    assert.equal((await readJson<{ error: string }>(optOutRace)).error, 'receiver_opted_out');
    assert.equal(countKudos('kb-strand-giver', 'kb-optout'), 0);
    assert.equal(countPeerSparks('kb-optout'), 0);
    assert.equal(countKudos('kb-strand-giver'), 1);
  } finally {
    hook = null;
    sqlite.close();
  }
});

test('givePeerKudos sequential fallback rolls back, repairs stranded kudos, and guards retry-vs-rollback races (#52)', async () => {
  let hook: ((query: string, params: readonly SQLInputValue[]) => void) | null = null;
  const { sqlite, env } = createD1Harness({
    enableBatch: false,
    beforeRun: (query, params) => {
      hook?.(query, params);
    },
  });
  try {
    assert.equal(env.DB.batch, undefined);
    const giverCookie = await createMemberWithSession(sqlite, env, 'ks-giver', 'KS Giver');
    const raceGiverCookie = await createMemberWithSession(sqlite, env, 'ks-race-giver', 'KS Race Giver');
    for (const handle of ['ks-recv-1', 'ks-recv-2', 'ks-recv-race', 'ks-recv-optout']) {
      sqlite
        .prepare(
          `INSERT INTO members (handle, display_name, tier_code, track, home_region)
           VALUES (?, ?, 'L0', 'exploring', 'photon-mountain')`
        )
        .run(handle, handle);
    }

    const sendKudos = (cookie: string, receiverHandle: string) =>
      handleRequest(
        new Request(`${ORIGIN}/api/kudos`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
          body: JSON.stringify({ receiver_handle: receiverHandle }),
        }),
        env
      );

    const countKudos = (giver: string, receiver?: string) =>
      (receiver
        ? (sqlite
            .prepare('SELECT COUNT(*) AS c FROM kudos_log WHERE giver_handle = ? AND receiver_handle = ?')
            .get(giver, receiver) as { c: number })
        : (sqlite
            .prepare('SELECT COUNT(*) AS c FROM kudos_log WHERE giver_handle = ?')
            .get(giver) as { c: number })).c;

    const countPeerSparks = (receiver: string) =>
      (sqlite
        .prepare("SELECT COUNT(*) AS c FROM spark_events WHERE member_handle = ? AND event_type = 'peer_kudos'")
        .get(receiver) as { c: number }).c;

    // 1. Fault-inject spark_events insert -> compensating rollback removes kudos_log; retry succeeds once.
    hook = (query) => {
      if (query.includes('INSERT OR IGNORE INTO spark_events')) {
        throw new Error('injected_seq_kudos_spark_failure');
      }
    };
    const s1Fail = await sendKudos(giverCookie, 'ks-recv-1');
    assert.equal(s1Fail.status, 500);
    assert.equal(countKudos('ks-giver', 'ks-recv-1'), 0);
    assert.equal(countPeerSparks('ks-recv-1'), 0);

    hook = null;
    const s1Retry = await sendKudos(giverCookie, 'ks-recv-1');
    assert.equal(s1Retry.status, 201);
    assert.equal((await readJson<{ points: number }>(s1Retry)).points, 10);
    assert.equal(countKudos('ks-giver', 'ks-recv-1'), 1);
    assert.equal(countPeerSparks('ks-recv-1'), 1);

    const s1Repeat = await sendKudos(giverCookie, 'ks-recv-1');
    assert.equal(s1Repeat.status, 429);
    assert.equal((await readJson<{ error: string }>(s1Repeat)).error, 'weekly_pair_cap_reached');

    // 2. Fault-inject both spark_events insert and compensating DELETE -> leaves stranded row; retry repairs it.
    hook = (query) => {
      if (query.includes('INSERT OR IGNORE INTO spark_events')) {
        throw new Error('injected_seq_kudos_spark_failure');
      }
      if (query.includes('DELETE FROM kudos_log')) {
        throw new Error('injected_seq_rollback_delete_failure');
      }
    };
    const s2Fail = await sendKudos(giverCookie, 'ks-recv-2');
    assert.equal(s2Fail.status, 500);
    hook = null;
    assert.equal(countKudos('ks-giver', 'ks-recv-2'), 1);
    assert.equal(countPeerSparks('ks-recv-2'), 0);
    const strandedRow = sqlite
      .prepare('SELECT id FROM kudos_log WHERE giver_handle = ? AND receiver_handle = ?')
      .get('ks-giver', 'ks-recv-2') as { id: number };

    const s2Repair = await sendKudos(giverCookie, 'ks-recv-2');
    assert.equal(s2Repair.status, 201);
    const s2Body = await readJson<{ kudos_id: number; points: number; status: string }>(s2Repair);
    assert.equal(s2Body.kudos_id, strandedRow.id);
    assert.equal(s2Body.points, 10);
    assert.equal(s2Body.status, 'awarded');
    assert.equal(countKudos('ks-giver', 'ks-recv-2'), 1);
    assert.equal(countPeerSparks('ks-recv-2'), 1);

    const s2Repeat = await sendKudos(giverCookie, 'ks-recv-2');
    assert.equal(s2Repeat.status, 429);
    assert.equal(countPeerSparks('ks-recv-2'), 1);

    // 3. Retry-vs-rollback race: if a matching spark_events row already committed before catch rollback runs,
    // guarded DELETE must keep kudos_log intact.
    hook = (query) => {
      if (query.includes('INSERT OR IGNORE INTO spark_events')) {
        const row = sqlite
          .prepare('SELECT id FROM kudos_log WHERE giver_handle = ? AND receiver_handle = ? ORDER BY id DESC LIMIT 1')
          .get('ks-race-giver', 'ks-recv-race') as { id: number };
        sqlite
          .prepare(
            `INSERT OR IGNORE INTO spark_events (member_handle, event_type, points, region_id, source_ref)
             VALUES ('ks-recv-race', 'peer_kudos', 10, 'photon-mountain', ?)`
          )
          .run(`kudos:${row.id}`);
        throw new Error('injected_late_spark_timeout_after_commit');
      }
    };
    const raceFail = await sendKudos(raceGiverCookie, 'ks-recv-race');
    assert.equal(raceFail.status, 500);
    hook = null;
    assert.equal(countKudos('ks-race-giver', 'ks-recv-race'), 1);
    assert.equal(countPeerSparks('ks-recv-race'), 1);

    const raceRepeat = await sendKudos(raceGiverCookie, 'ks-recv-race');
    assert.equal(raceRepeat.status, 429);
    assert.equal((await readJson<{ error: string }>(raceRepeat)).error, 'weekly_pair_cap_reached');

    // 4. Mid-flight opt-out race in sequential mode cleans up kudos_log and returns 400 receiver_opted_out.
    hook = (query) => {
      if (query.includes('INSERT OR IGNORE INTO spark_events')) {
        sqlite.prepare('UPDATE members SET sparks_opt_out = 1 WHERE handle = ?').run('ks-recv-optout');
      }
    };
    const optOutRace = await sendKudos(raceGiverCookie, 'ks-recv-optout');
    hook = null;
    assert.equal(optOutRace.status, 400);
    assert.equal((await readJson<{ error: string }>(optOutRace)).error, 'receiver_opted_out');
    assert.equal(countKudos('ks-race-giver', 'ks-recv-optout'), 0);
    assert.equal(countPeerSparks('ks-recv-optout'), 0);
    assert.equal(countKudos('ks-race-giver'), 1);
  } finally {
    hook = null;
    sqlite.close();
  }
});

test('givePeerKudos preserves self-award blocking, opt-out semantics, and concurrency safety (#52)', async () => {
  // 1. Batch mode: self-award, opt-out then opt-in, and concurrent stranded repair.
  const batchHarness = createD1Harness();
  try {
    const giverCookie = await createMemberWithSession(batchHarness.sqlite, batchHarness.env, 'ki-giver', 'KI Giver');
    for (const handle of ['ki-optout', 'ki-stranded']) {
      batchHarness.sqlite
        .prepare(
          `INSERT INTO members (handle, display_name, tier_code, track, home_region)
           VALUES (?, ?, 'L0', 'exploring', 'photon-mountain')`
        )
        .run(handle, handle);
    }

    const selfRes = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
        body: JSON.stringify({ receiver_handle: 'ki-giver' }),
      }),
      batchHarness.env
    );
    assert.equal(selfRes.status, 400);
    assert.equal((await readJson<{ error: string }>(selfRes)).error, 'self_award_blocked');
    assert.equal(
      (batchHarness.sqlite.prepare('SELECT COUNT(*) AS c FROM kudos_log').get() as { c: number }).c,
      0
    );

    batchHarness.sqlite.prepare('UPDATE members SET sparks_opt_out = 1 WHERE handle = ?').run('ki-optout');
    const optOutRes = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
        body: JSON.stringify({ receiver_handle: 'ki-optout' }),
      }),
      batchHarness.env
    );
    assert.equal(optOutRes.status, 400);
    assert.equal((await readJson<{ error: string }>(optOutRes)).error, 'receiver_opted_out');
    assert.equal(
      (batchHarness.sqlite.prepare('SELECT COUNT(*) AS c FROM kudos_log').get() as { c: number }).c,
      0
    );

    batchHarness.sqlite.prepare('UPDATE members SET sparks_opt_out = 0 WHERE handle = ?').run('ki-optout');
    const optInRes = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
        body: JSON.stringify({ receiver_handle: 'ki-optout' }),
      }),
      batchHarness.env
    );
    assert.equal(optInRes.status, 201);
    assert.equal((await readJson<{ points: number }>(optInRes)).points, 10);

    // Concurrent repair (2x) of a pre-existing stranded kudos_log row -> strictly [201, 429], 1 log, 1 spark.
    batchHarness.sqlite
      .prepare(
        `INSERT INTO kudos_log (giver_handle, receiver_handle, topic_id, awarded_on)
         VALUES ('ki-giver', 'ki-stranded', NULL, strftime('%Y-%m-%d', 'now'))`
      )
      .run();
    const repairResponses = await Promise.all(
      Array.from({ length: 2 }, () =>
        handleRequest(
          new Request(`${ORIGIN}/api/kudos`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
            body: JSON.stringify({ receiver_handle: 'ki-stranded' }),
          }),
          batchHarness.env
        )
      )
    );
    assert.deepEqual(
      repairResponses.map((r) => r.status).sort((a, b) => a - b),
      [201, 429]
    );
    assert.equal(
      (batchHarness.sqlite
        .prepare("SELECT COUNT(*) AS c FROM kudos_log WHERE giver_handle = 'ki-giver' AND receiver_handle = 'ki-stranded'")
        .get() as { c: number }).c,
      1
    );
    assert.equal(
      (batchHarness.sqlite
        .prepare("SELECT COUNT(*) AS c FROM spark_events WHERE member_handle = 'ki-stranded' AND event_type = 'peer_kudos'")
        .get() as { c: number }).c,
      1
    );
  } finally {
    batchHarness.sqlite.close();
  }

  // 2. Sequential fallback mode: concurrent same-pair (5x) and distinct (4x) stay strictly capped with 1:1 sparks.
  const seqHarness = createD1Harness({ enableBatch: false });
  try {
    assert.equal(seqHarness.env.DB.batch, undefined);
    const giverCookie = await createMemberWithSession(seqHarness.sqlite, seqHarness.env, 'kis-giver', 'KIS Giver');
    for (let i = 1; i <= 5; i++) {
      seqHarness.sqlite
        .prepare(
          `INSERT INTO members (handle, display_name, tier_code, track, home_region)
           VALUES (?, ?, 'L0', 'exploring', 'photon-mountain')`
        )
        .run(`kis-recv-${i}`, `Receiver ${i}`);
    }

    const samePairResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        handleRequest(
          new Request(`${ORIGIN}/api/kudos`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
            body: JSON.stringify({ receiver_handle: 'kis-recv-1' }),
          }),
          seqHarness.env
        )
      )
    );
    assert.deepEqual(
      samePairResponses.map((r) => r.status).sort((a, b) => a - b),
      [201, 429, 429, 429, 429]
    );

    const distinctResponses = await Promise.all(
      ['kis-recv-2', 'kis-recv-3', 'kis-recv-4', 'kis-recv-5'].map((handle) =>
        handleRequest(
          new Request(`${ORIGIN}/api/kudos`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: giverCookie },
            body: JSON.stringify({ receiver_handle: handle }),
          }),
          seqHarness.env
        )
      )
    );
    assert.deepEqual(
      distinctResponses.map((r) => r.status).sort((a, b) => a - b),
      [201, 201, 429, 429]
    );

    const kudosTotal = (seqHarness.sqlite
      .prepare("SELECT COUNT(*) AS c FROM kudos_log WHERE giver_handle = 'kis-giver'")
      .get() as { c: number }).c;
    const sparksTotal = (seqHarness.sqlite
      .prepare("SELECT COUNT(*) AS c FROM spark_events WHERE event_type = 'peer_kudos' AND member_handle LIKE 'kis-recv-%'")
      .get() as { c: number }).c;
    assert.equal(kudosTotal, 3);
    assert.equal(sparksTotal, 3);
  } finally {
    seqHarness.sqlite.close();
  }
});
