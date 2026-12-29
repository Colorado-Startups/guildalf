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
  SHA256_HEX_SIGNATURE_RE,
  handleRequest,
  readAuthenticatedMember,
  signHmacSha256Hex,
  signSessionToken,
  verifyCsrfOrigin,
  verifyHmacSha256Hex,
  verifySignedSessionCookie,
  type AuthenticatedMember,
  type D1DatabaseLike,
  type D1PreparedLike,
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
} = {}): { sqlite: DatabaseSync; env: AuthTestEnv } {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0001_init.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0002_seed_colorado.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0003_trophies_adventures.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0004_update_region_summaries.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0006_hero_agent_disclosure.sql'), 'utf8'));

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

    // verifyCsrfOrigin unit assertions
    assert.equal(
      verifyCsrfOrigin(new Request(`${ORIGIN}/api/topics`, { method: 'POST', headers: { origin: ORIGIN } }), env),
      true
    );
    assert.equal(
      verifyCsrfOrigin(
        new Request(`${ORIGIN}/api/topics`, { method: 'PATCH', headers: { referer: `${ORIGIN}/halls/tavern` } }),
        env
      ),
      true
    );
    assert.equal(
      verifyCsrfOrigin(
        new Request(`${ORIGIN}/api/topics`, { method: 'DELETE', headers: { origin: 'https://evil.example' } }),
        env
      ),
      false
    );
    assert.equal(
      verifyCsrfOrigin(new Request(`${ORIGIN}/api/topics`, { method: 'POST', headers: { origin: 'null' } }), env),
      false
    );
    assert.equal(verifyCsrfOrigin(new Request(`${ORIGIN}/api/topics`, { method: 'POST' }), env), false);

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
          home_region: 'space-peak',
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
    assert.equal(body.member.homeRegion, 'space-peak');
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
          home_region: 'space-peak',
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
      home_region: 'space-peak',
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
      home_region: 'space-peak',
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
      home_region: 'space-peak',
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
      home_region: 'space-peak',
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
      home_region: 'space-peak',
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
    assert.match(rawCookieValue, /^[0-9a-f]{64}\.[0-9a-f]{64}$/);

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

test('Ordered migration chain (0001..0006) boots cleanly and 0003 remains upgrade-safe for legacy DBs', () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const migrationsDir = resolve(__dirname, '../migrations');
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort();

  assert.equal(files[0], '0001_init.sql');
  for (const prefix of ['0001_', '0002_', '0003_', '0004_', '0005_', '0006_']) {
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

test('signHmacSha256Hex, verifyHmacSha256Hex, and session cookie format guard reject non-hex signatures', async () => {
  const secret = TEST_SESSION_SECRET;
  const payload = 'a'.repeat(64);
  const expectedHex = createHmac('sha256', secret).update(payload).digest('hex');
  const expectedBase64Url = createHmac('sha256', secret).update(payload).digest('base64url');

  const signedHeader = await signHmacSha256Hex(secret, payload);
  assert.match(signedHeader, SHA256_HEX_SIGNATURE_RE);
  assert.equal(signedHeader, `sha256=${expectedHex}`);

  assert.equal(await verifyHmacSha256Hex(secret, payload, `sha256=${expectedHex}`), true);
  assert.equal(await verifyHmacSha256Hex(secret, payload, expectedBase64Url), false);
  assert.equal(await verifyHmacSha256Hex(secret, payload, `sha256=${expectedBase64Url}`), false);
  assert.equal(await verifyHmacSha256Hex(secret, payload, expectedHex), false);
  assert.equal(await verifyHmacSha256Hex(secret, payload, `sha256=${expectedHex.toUpperCase()}`), false);
  assert.equal(await verifyHmacSha256Hex(secret, payload, `sha256=${'f'.repeat(64)}`), false);

  const signedCookieValue = await signSessionToken(secret, payload);
  assert.match(signedCookieValue, /^[0-9a-f]{64}\.[0-9a-f]{64}$/);
  assert.equal(signedCookieValue, `${payload}.${expectedHex}`);
  assert.equal(await verifySignedSessionCookie(secret, signedCookieValue), payload);

  await assert.rejects(
    () => signSessionToken(secret, payload, async () => expectedBase64Url),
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
  assert.equal(await verifySignedSessionCookie(secret, `${payload}.${expectedBase64Url}`), null);

  const { sqlite, env } = createD1Harness({ demoMode: 'true' });
  try {
    const res = await handleRequest(
      new Request(`${ORIGIN}/auth/demo`, { method: 'POST', headers: { origin: ORIGIN } }),
      env
    );
    assert.equal(res.status, 200);
    const cookie = cookiePair(findSetCookie(res, SESSION_COOKIE_NAME));
    const value = cookie.slice(`${SESSION_COOKIE_NAME}=`.length);
    assert.match(value, /^[0-9a-f]{64}\.[0-9a-f]{64}$/);

    const meRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, { headers: { cookie } }),
      env
    );
    assert.equal(meRes.status, 200);
  } finally {
    sqlite.close();
  }
});
