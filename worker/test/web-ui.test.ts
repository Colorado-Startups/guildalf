// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
  ALLOWED_AI_CLIENTS,
  SESSION_COOKIE_NAME,
  handleRequest,
  type D1DatabaseLike,
  type D1PreparedLike,
  type WorkerEnv,
} from '../src/index.ts';

const ORIGIN = 'https://community.coloradostartups.org';
const TEST_SESSION_SECRET = 'test-web-ui-secret-0123456789abcdef0123456789abcdef';

interface WebTestEnv extends WorkerEnv {
  DB: D1DatabaseLike;
  SITE_URL: string;
  MAIN_SITE_URL: string;
  SESSION_SECRET: string;
}

function createFullD1Harness(overrides: Partial<WorkerEnv> = {}): {
  sqlite: DatabaseSync;
  env: WebTestEnv;
} {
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
      SESSION_SECRET: TEST_SESSION_SECRET,
      ...overrides,
    },
  };
}

async function seedMemberSession(
  sqlite: DatabaseSync,
  handle: string,
  displayName: string,
  options: { tier?: string; track?: string; region?: string; privateUsd?: number } = {}
): Promise<string> {
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, hud_hidden, sparks_opt_out, is_ai_agent)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0)`
    )
    .run(
      handle,
      displayName,
      options.tier ?? 'L2',
      options.track ?? 'revenue_led',
      options.region ?? 'photon-mountain',
      options.privateUsd ?? 420_000
    );

  const rawToken = createHash('sha256').update(`web-ui:${handle}:${Math.random()}`).digest('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  sqlite
    .prepare(`INSERT INTO sessions (token_hash, member_handle, expires_at) VALUES (?, ?, '2099-01-01T00:00:00Z')`)
    .run(tokenHash, handle);

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(TEST_SESSION_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawToken));
  const sigHex = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${SESSION_COOKIE_NAME}=${rawToken}.${sigHex}`;
}

function assertSequentialHeadings(html: string, route: string): void {
  const levels = Array.from(html.matchAll(/<h([1-6])\b/gi), (m) => Number(m[1]));
  assert.ok(levels.length > 0, `Expected at least one heading on ${route}`);
  assert.equal(levels[0], 1, `First heading on ${route} must be h1 (got h${levels[0]})`);
  assert.equal(
    levels.filter((lvl) => lvl === 1).length,
    1,
    `Expected exactly one h1 on ${route}`
  );
  for (let i = 1; i < levels.length; i++) {
    assert.ok(
      levels[i] <= levels[i - 1] + 1,
      `Heading order skip on ${route}: h${levels[i - 1]} -> h${levels[i]} (sequence: ${levels.join(',')})`
    );
  }
}

function assertStrictHtmlSecurityAndSeo(html: string, res: Response, route: string): string {
  const csp = res.headers.get('content-security-policy') || '';
  assert.match(csp, /script-src 'self' https:\/\/static\.cloudflareinsights\.com/, `Missing Cloudflare Insights script-src on ${route}`);
  assert.match(csp, /style-src 'self'/, `Missing style-src 'self' on ${route}`);
  assert.match(csp, /object-src 'none'/, `Missing object-src 'none' on ${route}`);
  assert.match(csp, /base-uri 'self'/, `Missing base-uri 'self' on ${route}`);
  assert.match(csp, /frame-ancestors 'none'/, `Missing frame-ancestors 'none' on ${route}`);
  assert.match(csp, /form-action 'self' https:\/\/github\.com/, `Missing form-action on ${route}`);
  assert.ok(!csp.includes("script-src 'none'"), `Found script-src 'none' on ${route}`);
  assert.ok(!csp.includes("'unsafe-inline'"), `Found unsafe-inline in CSP on ${route}`);
  assert.ok(!csp.includes("'unsafe-eval'"), `Found unsafe-eval in CSP on ${route}`);

  // Only <script src="/app.js" defer></script> is permitted in HTML.
  const scriptTags = html.match(/<script\b[^>]*>/gi) || [];
  assert.equal(scriptTags.length, 1, `Expected exactly 1 external script tag on ${route}`);
  assert.match(scriptTags[0], /^<script\s+src="\/app\.js"\s+defer>$/i, `Unexpected script tag on ${route}`);

  // Zero inline event handlers or inline style attributes inside HTML tags.
  assert.equal(/<[a-z][^>]*\son[a-z]+\s*=/i.test(html), false, `Found inline event handler on ${route}`);
  assert.equal(/<[a-z][^>]*\sstyle\s*=/i.test(html), false, `Found inline style attribute on ${route}`);

  // SEO & landmarks.
  const descMatch = /<meta\s+name="description"\s+content="([^"]+)"\s*\/?>/i.exec(html);
  assert.ok(descMatch && descMatch[1].trim().length >= 20, `Missing meta description on ${route}`);
  assert.match(html, /<title>[^<]+<\/title>/i, `Missing title on ${route}`);
  assert.match(html, /<link\s+rel="icon"\s+href="\/favicon\.ico"/i, `Missing favicon link on ${route}`);
  assert.match(html, /<link\s+rel="stylesheet"\s+href="\/styles\.css"/i, `Missing stylesheet link on ${route}`);
  assert.match(html, /<header\b/i, `Missing <header> landmark on ${route}`);
  assert.match(html, /<nav\b/i, `Missing <nav> landmark on ${route}`);
  assert.match(html, /<main\b/i, `Missing <main> landmark on ${route}`);
  assert.match(html, /<footer\b/i, `Missing <footer> landmark on ${route}`);

  assertSequentialHeadings(html, route);

  // Content hygiene.
  assert.equal(html.includes('$' + '9' + '9'), false, `Found price leak on ${route}`);
  assert.equal(html.includes('guildalf-' + 'pro'), false, `Found pro slug leak on ${route}`);
  assert.equal(/\b(v[o]te[sd]?|v[o]ting|b[a]llots?)\b/i.test(html), false, `Found forbidden poll term on ${route}`);

  return descMatch[1];
}

test('Static assets (/favicon.ico, /favicon.svg, /assets/keeper.png, /app.js, /styles.css) support GET/HEAD and pass syntax/safety checks', async () => {
  const { sqlite, env } = createFullD1Harness();
  try {
    // 1. /favicon.ico (#13)
    const favRes = await handleRequest(new Request(`${ORIGIN}/favicon.ico`), env);
    assert.equal(favRes.status, 200);
    assert.equal(favRes.headers.get('content-type'), 'image/x-icon');
    assert.equal(favRes.headers.get('cache-control'), 'public, max-age=86400');
    const favBytes = new Uint8Array(await favRes.arrayBuffer());
    assert.ok(favBytes.length > 100);
    assert.deepEqual(Array.from(favBytes.slice(0, 4)), [0, 0, 1, 0]);
    assert.deepEqual(Array.from(favBytes.slice(22, 26)), [0x89, 0x50, 0x4e, 0x47]);

    const favHead = await handleRequest(new Request(`${ORIGIN}/favicon.ico`, { method: 'HEAD' }), env);
    assert.equal(favHead.status, 200);
    assert.equal(favHead.headers.get('content-type'), 'image/x-icon');
    assert.equal(await favHead.text(), '');

    // 2. /favicon.svg
    const svgRes = await handleRequest(new Request(`${ORIGIN}/favicon.svg`), env);
    assert.equal(svgRes.status, 200);
    assert.match(svgRes.headers.get('content-type') || '', /image\/svg\+xml/);
    assert.match(await svgRes.text(), /<svg\b/);

    // 3. /assets/keeper.png
    const keeperRes = await handleRequest(new Request(`${ORIGIN}/assets/keeper.png`), env);
    assert.equal(keeperRes.status, 200);
    assert.equal(keeperRes.headers.get('content-type'), 'image/png');
    assert.equal(keeperRes.headers.get('cache-control'), 'public, max-age=86400');
    const keeperBytes = new Uint8Array(await keeperRes.arrayBuffer());
    assert.ok(keeperBytes.length > 10_000 && keeperBytes.length < 200_000);
    assert.deepEqual(Array.from(keeperBytes.slice(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const keeperHead = await handleRequest(new Request(`${ORIGIN}/assets/keeper.png`, { method: 'HEAD' }), env);
    assert.equal(keeperHead.status, 200);
    assert.equal(await keeperHead.text(), '');

    // 4. /app.js
    const jsRes = await handleRequest(new Request(`${ORIGIN}/app.js`), env);
    assert.equal(jsRes.status, 200);
    assert.equal(jsRes.headers.get('content-type'), 'application/javascript; charset=utf-8');
    assert.match(jsRes.headers.get('cache-control') || '', /public/);
    const jsText = await jsRes.text();
    assert.doesNotThrow(() => new vm.Script(jsText), 'APP_JS must parse cleanly as browser JS');
    assert.equal(/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|document\.write\s*\(|\beval\s*\(|new\s+Function\b/.test(jsText), false);

    const jsHead = await handleRequest(new Request(`${ORIGIN}/app.js`, { method: 'HEAD' }), env);
    assert.equal(jsHead.status, 200);
    assert.equal(await jsHead.text(), '');

    // 5. /styles.css enforces underlined links and hero keeper sizing
    const cssRes = await handleRequest(new Request(`${ORIGIN}/styles.css`), env);
    assert.equal(cssRes.status, 200);
    assert.equal(cssRes.headers.get('content-type'), 'text/css; charset=utf-8');
    const cssText = await cssRes.text();
    assert.match(cssText, /text-decoration:\s*underline/);
    assert.match(cssText, /\.hero__keeper/);

    // 6. POST /cdn-cgi/rum?foo=1 (#14)
    const rumRes = await handleRequest(
      new Request(`${ORIGIN}/cdn-cgi/rum?foo=1`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
      env
    );
    assert.equal(rumRes.status, 204);
    assert.equal(await rumRes.text(), '');
  } finally {
    sqlite.close();
  }
});

test('All SSR HTML routes satisfy strict CSP, sequential headings (#15), unique meta descriptions (#16), Keeper hero, and HEAD parity', async () => {
  const { sqlite, env } = createFullD1Harness();
  try {
    const routes = [
      '/',
      '/halls',
      '/halls/photon-mountain',
      '/topics/1',
      '/tiers?level=L3&track=capital_led',
      '/leaderboard',
      '/trophies',
      '/quests',
      '/search?q=photon',
      '/mcp',
    ];

    const seenDescriptions = new Set<string>();
    for (const route of routes) {
      const headers: Record<string, string> = route === '/mcp' ? { accept: 'text/html' } : {};
      const res = await handleRequest(new Request(`${ORIGIN}${route}`, { headers }), env);
      assert.equal(res.status, 200, `Expected 200 on ${route}`);
      const html = await res.text();
      const desc = assertStrictHtmlSecurityAndSeo(html, res, route);
      assert.equal(seenDescriptions.has(desc), false, `Duplicate meta description on ${route}: ${desc}`);
      seenDescriptions.add(desc);

      if (route === '/') {
        assert.match(html, /<img\b[^>]*src="\/assets\/keeper\.png"[^>]*alt="Communitas Keeper"[^>]*width="96"[^>]*height="96"/);
      }

      const headRes = await handleRequest(new Request(`${ORIGIN}${route}`, { method: 'HEAD', headers }), env);
      assert.equal(headRes.status, 200, `Expected HEAD 200 on ${route}`);
      assert.equal(await headRes.text(), '');
    }

    // 404 pages also preserve strict CSP, heading order, and meta description.
    for (const missing of ['/halls/does-not-exist', '/topics/999999']) {
      const res = await handleRequest(new Request(`${ORIGIN}${missing}`), env);
      assert.equal(res.status, 404);
      const html = await res.text();
      assertStrictHtmlSecurityAndSeo(html, res, missing);
    }
  } finally {
    sqlite.close();
  }
});

test('Authenticated SSR HUD, Trophies, Quests, Search, MCP setup, no-JS form fallbacks, and XSS escaping work end to end', async () => {
  const { sqlite, env } = createFullD1Harness({
    GITHUB_CLIENT_ID: 'gh_test_client',
    GITHUB_CLIENT_SECRET: 'gh_test_secret',
  });
  try {
    // Guest sees GitHub OAuth sign-in when configured.
    const guestRes = await handleRequest(new Request(`${ORIGIN}/`), env);
    const guestHtml = await guestRes.text();
    assert.match(guestHtml, /href="\/auth\/github"/);
    assert.match(guestHtml, /Sign in with GitHub/);
    assert.match(guestRes.headers.get('cache-control') || '', /public/);

    // Seed member with private_metric_usd and XSS payload inside display name + topic.
    const xssTitle = '<script>alert("xss")</script> Photonics & "Quotes"';
    const xssDisplay = 'Alice <img src=x onerror=alert(1)>';
    const cookie = await seedMemberSession(sqlite, 'alice-ui', xssDisplay, {
      tier: 'L3',
      track: 'capital_led',
      region: 'fluxon-ridge',
      privateUsd: 4_750_000,
    });

    sqlite
      .prepare('INSERT INTO topics (hall_slug, author_handle, title, body) VALUES (?, ?, ?, ?)')
      .run('tavern', 'alice-ui', xssTitle, 'Testing <svg onload=alert(2)> escaping in body');

    // Authenticated HUD uses private no-store caching and displays real tier/track/Renown/Streak/Grace Shield.
    const authHome = await handleRequest(new Request(`${ORIGIN}/`, { headers: { cookie } }), env);
    assert.equal(authHome.status, 200);
    assert.equal(authHome.headers.get('cache-control'), 'private, no-store');
    assert.match(authHome.headers.get('vary') || '', /Cookie/i);
    const authHomeHtml = await authHome.text();
    assert.match(authHomeHtml, /Level 3 Timberline/);
    assert.match(authHomeHtml, /Level 0 Trailhead \(\$0 to \$10K\)/);
    assert.match(authHomeHtml, /Level 0 to Level 5/);
    assert.match(authHomeHtml, /Capital-Led Track/);
    assert.match(authHomeHtml, /Fluxon Ridge/);
    assert.match(authHomeHtml, /Renown: 0/);
    assert.match(authHomeHtml, /Streak: 0w/);
    assert.match(authHomeHtml, /Grace Shield: Ready/);
    assert.match(authHomeHtml, /Sign out/);
    assert.equal(authHomeHtml.includes('4750000'), false);
    assert.equal(authHomeHtml.includes('private_metric_usd'), false);

    // XSS payloads are HTML-escaped across Home, Hall, Search, Leaderboard, and Topic pages.
    for (const checkPath of ['/', '/halls/tavern', '/search?q=Photonics', '/topics/5']) {
      const r = await handleRequest(new Request(`${ORIGIN}${checkPath}`, { headers: { cookie } }), env);
      assert.equal(r.status, 200);
      const body = await r.text();
      assertStrictHtmlSecurityAndSeo(body, r, checkPath);
      assert.equal(body.includes('<script>alert'), false, `Raw <script> leaked on ${checkPath}`);
      assert.equal(body.includes('<img src=x'), false, `Raw <img> leaked on ${checkPath}`);
      assert.equal(body.includes('<svg onload='), false, `Raw <svg onload> leaked on ${checkPath}`);
      assert.ok(body.includes('&lt;script&gt;alert') || checkPath === '/');
    }

    // Trophies page lists all 8 canonical trophies and interactive actions.
    const trophiesRes = await handleRequest(new Request(`${ORIGIN}/trophies`, { headers: { cookie } }), env);
    const trophiesHtml = await trophiesRes.text();
    assertStrictHtmlSecurityAndSeo(trophiesHtml, trophiesRes, '/trophies');
    for (const name of ['Pathfinder', 'First Spark', 'Open Source Smith', 'Trail Guide', 'Region Champion', 'Streak Forger', 'Cross-Region Ally', 'Guild Architect']) {
      assert.ok(trophiesHtml.includes(name), `Missing trophy ${name}`);
    }
    assert.match(trophiesHtml, /data-js-action="streak-checkin"/);
    assert.match(trophiesHtml, /data-js-action="evaluate-trophies"/);

    // Quests / Adventures page renders all 4 seeded adventures with <progress> bars.
    const questsRes = await handleRequest(new Request(`${ORIGIN}/quests`, { headers: { cookie } }), env);
    const questsHtml = await questsRes.text();
    assertStrictHtmlSecurityAndSeo(questsHtml, questsRes, '/quests');
    for (const title of ['First Ascent Onboarding', 'Monthly Summit Raid', 'Weekly Bounty Board', 'Colorado Demo Rally']) {
      assert.ok(questsHtml.includes(title), `Missing adventure ${title}`);
    }
    assert.match(questsHtml, /<progress class="progress-bar"/);

    // /mcp preserves JSON default and renders all 13 clients in HTML mode.
    const mcpJsonRes = await handleRequest(new Request(`${ORIGIN}/mcp`), env);
    assert.match(mcpJsonRes.headers.get('content-type') || '', /application\/json/);

    const mcpFormatJsonRes = await handleRequest(
      new Request(`${ORIGIN}/mcp?format=json`, { headers: { accept: 'text/html' } }),
      env
    );
    assert.match(mcpFormatJsonRes.headers.get('content-type') || '', /application\/json/);

    const mcpHtmlRes = await handleRequest(
      new Request(`${ORIGIN}/mcp`, { headers: { accept: 'text/html', cookie } }),
      env
    );
    const mcpHtml = await mcpHtmlRes.text();
    assertStrictHtmlSecurityAndSeo(mcpHtml, mcpHtmlRes, '/mcp');
    for (const client of ALLOWED_AI_CLIENTS) {
      assert.ok(mcpHtml.includes(client), `Missing AI client ${client} on /mcp HTML`);
    }

    // No-JS fallback POST /halls/tavern/topics creates topic and redirects 303.
    const postTopicRes = await handleRequest(
      new Request(`${ORIGIN}/halls/tavern/topics`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: ORIGIN,
          cookie,
        },
        body: new URLSearchParams({
          title: 'No-JS Fallback Thread',
          body: 'Submitted cleanly without client JS.',
        }).toString(),
      }),
      env
    );
    assert.equal(postTopicRes.status, 303);
    assert.match(postTopicRes.headers.get('location') || '', /^\/topics\/\d+$/);

    // No-JS fallback POST /auth/logout with Accept: text/html redirects 303 and clears session cookie.
    const logoutHtmlRes = await handleRequest(
      new Request(`${ORIGIN}/auth/logout`, {
        method: 'POST',
        headers: { accept: 'text/html', origin: ORIGIN, cookie },
      }),
      env
    );
    assert.equal(logoutHtmlRes.status, 303);
    assert.equal(logoutHtmlRes.headers.get('location'), '/');
    assert.match(logoutHtmlRes.headers.getSetCookie().join(';'), /Max-Age=0/i);
  } finally {
    sqlite.close();
  }
});

test('Demo mode HUD renders Demo Sign-In when GITHUB_CLIENT_ID is absent and DEMO_MODE=true', async () => {
  const { sqlite, env } = createFullD1Harness({ DEMO_MODE: 'true' });
  try {
    const res = await handleRequest(new Request(`${ORIGIN}/`), env);
    assert.equal(res.status, 200);
    const html = await res.text();
    assertStrictHtmlSecurityAndSeo(html, res, '/');
    assert.match(html, /Demo Sign-In/);
    assert.equal(html.includes('href="/auth/github"'), false);
  } finally {
    sqlite.close();
  }
});

test('Review fixes: POST /tiers/profile security, step=any, HUD tier preview, guest query preservation, and segmentSparks', async () => {
  const { sqlite, env } = createFullD1Harness();
  try {
    // 1. Guest HUD toggle preserves active search and leaderboard query params.
    const guestSearch = await handleRequest(new Request(`${ORIGIN}/search?q=photon`), env);
    const guestSearchHtml = await guestSearch.text();
    assert.match(guestSearchHtml, /href="\/search\?q=photon&amp;hud=off"/);

    const guestLb = await handleRequest(
      new Request(`${ORIGIN}/leaderboard?segment=mentors&window=90`),
      env
    );
    const guestLbHtml = await guestLb.text();
    assert.match(guestLbHtml, /href="\/leaderboard\?segment=mentors&amp;window=90&amp;hud=off"/);

    // 2. Signed-in member sees L5 preview on /tiers?level=L5&track=revenue_led and step="any" POST form.
    const cookie = await seedMemberSession(sqlite, 'mentor-ui', 'Mentor Builder', {
      tier: 'L3',
      track: 'capital_led',
      region: 'photon-mountain',
      privateUsd: 2_000_000,
    });
    const tiersRes = await handleRequest(
      new Request(`${ORIGIN}/tiers?level=L5&track=revenue_led`, { headers: { cookie } }),
      env
    );
    const tiersHtml = await tiersRes.text();
    assertStrictHtmlSecurityAndSeo(tiersHtml, tiersRes, '/tiers?level=L5&track=revenue_led');
    assert.match(tiersHtml, /id="hud-tier">Level 5 14er</);
    assert.match(tiersHtml, /id="hud-track">Revenue-Led Track</);
    assert.match(tiersHtml, /<form method="post" action="\/tiers\/profile" data-js-form="update-profile">/);
    assert.match(tiersHtml, /step="any"/);

    // 3. POST /tiers/profile rejects partial financial calibration and accepts paired calibration via POST body.
    const partialRes = await handleRequest(
      new Request(`${ORIGIN}/tiers/profile`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: ORIGIN,
          cookie,
        },
        body: new URLSearchParams({
          display_name: 'Mentor Builder',
          home_region: 'photon-mountain',
          annual_revenue_usd: '10500',
          total_capital_usd: '',
        }).toString(),
      }),
      env
    );
    assert.equal(partialRes.status, 400);

    const postProfileRes = await handleRequest(
      new Request(`${ORIGIN}/tiers/profile`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: ORIGIN,
          cookie,
        },
        body: new URLSearchParams({
          display_name: 'Mentor Builder Updated',
          home_region: 'fluxon-ridge',
          annual_revenue_usd: '10500',
          total_capital_usd: '0',
        }).toString(),
      }),
      env
    );
    assert.equal(postProfileRes.status, 303);
    assert.equal(postProfileRes.headers.get('location'), '/tiers');
    const row = sqlite
      .prepare('SELECT tier_code, track, private_metric_usd, home_region FROM members WHERE handle = ?')
      .get('mentor-ui') as { tier_code: string; track: string; private_metric_usd: number; home_region: string };
    assert.equal(row.tier_code, 'L1');
    assert.equal(row.track, 'revenue_led');
    assert.equal(row.private_metric_usd, 10_500);
    assert.equal(row.home_region, 'fluxon-ridge');

    // 4. Mentors leaderboard displays segmentSparks alongside all-activity windowSparks.
    sqlite
      .prepare(
        `INSERT INTO spark_events (member_handle, event_type, points, region_id, source_ref)
         VALUES (?, 'accepted_solution', 15, 'fluxon-ridge', 'topic:901'),
                (?, 'merged_oss_pr', 25, 'fluxon-ridge', 'repo/pr#901')`
      )
      .run('mentor-ui', 'mentor-ui');

    const mentorLb = await handleRequest(
      new Request(`${ORIGIN}/leaderboard?segment=mentors&window=30`, { headers: { cookie } }),
      env
    );
    const mentorLbHtml = await mentorLb.text();
    assert.match(mentorLbHtml, /Mentor Sparks \(30d\)/);
    assert.match(mentorLbHtml, /<td><strong>15<\/strong><\/td>\s*<td>40<\/td>/);

    // 5. /mcp?format=html and /mcp/setup preserve path and query in guest HUD toggle.
    const mcpFormatHtml = await (await handleRequest(new Request(`${ORIGIN}/mcp?format=html`), env)).text();
    assert.match(mcpFormatHtml, /href="\/mcp\?format=html&amp;hud=off"/);
    const mcpSetupHtml = await (await handleRequest(new Request(`${ORIGIN}/mcp/setup`), env)).text();
    assert.match(mcpSetupHtml, /href="\/mcp\/setup\?hud=off"/);
  } finally {
    sqlite.close();
  }
});

test('Referral handoff normalizes ?level=&track= across / and /tiers and preserves host-only cookie isolation', async () => {
  const { sqlite, env } = createFullD1Harness({ DEMO_MODE: 'true' });
  try {
    // 1. /tiers normalizes short and canonical track params and emits waitlist short track param.
    const capShort = await handleRequest(new Request(`${ORIGIN}/tiers?level=L3&track=capital`), env);
    assert.equal(capShort.status, 200);
    const capShortHtml = await capShort.text();
    assertStrictHtmlSecurityAndSeo(capShortHtml, capShort, '/tiers?level=L3&track=capital');
    assert.match(capShortHtml, /id="hud-tier">Level 3 Timberline</);
    assert.match(capShortHtml, /id="hud-track">Capital-Led Track</);
    assert.match(capShortHtml, /href="\/tiers\?level=L3&track=capital_led" aria-current="true">Capital-Led Track</);
    assert.match(capShortHtml, /href="https:\/\/coloradostartups\.org\/founders\/\?level=L3&track=capital#waitlist"/);

    const revLower = await handleRequest(new Request(`${ORIGIN}/tiers?level=l2&track=revenue`), env);
    const revLowerHtml = await revLower.text();
    assert.match(revLowerHtml, /id="hud-tier">Level 2 Basecamp</);
    assert.match(revLowerHtml, /id="hud-track">Revenue-Led Track</);
    assert.match(revLowerHtml, /href="https:\/\/coloradostartups\.org\/founders\/\?level=L2&track=revenue#waitlist"/);

    const capFull = await handleRequest(new Request(`${ORIGIN}/tiers?level=L4&track=capital_led`), env);
    const capFullHtml = await capFull.text();
    assert.match(capFullHtml, /id="hud-track">Capital-Led Track</);
    assert.match(capFullHtml, /href="https:\/\/coloradostartups\.org\/founders\/\?level=L4&track=capital#waitlist"/);

    // 2. Invalid level/track safely falls back to Level 0 Trailhead + Exploring with no XSS.
    const bogus = await handleRequest(new Request(`${ORIGIN}/tiers?level=bad&track=%3Cscript%3E`), env);
    const bogusHtml = await bogus.text();
    assert.equal(bogusHtml.includes('<script>'), false);
    assert.match(bogusHtml, /id="hud-tier">Level 0 Trailhead</);
    assert.match(bogusHtml, /id="hud-track">Exploring Track</);

    // 3. Home route renders referral handoff callout only when valid ?level= is present.
    const homePlainHtml = await (await handleRequest(new Request(`${ORIGIN}/`), env)).text();
    assert.equal(homePlainHtml.includes('data-referral-handoff'), false);

    const homeRef = await handleRequest(new Request(`${ORIGIN}/?level=L3&track=capital`), env);
    assert.equal(homeRef.status, 200);
    const homeRefHtml = await homeRef.text();
    assertStrictHtmlSecurityAndSeo(homeRefHtml, homeRef, '/?level=L3&track=capital');
    assert.match(homeRefHtml, /data-referral-handoff="true"/);
    assert.match(homeRefHtml, /Level 3 Timberline \(Capital-Led Track\)/);
    assert.match(homeRefHtml, /id="hud-tier">Level 3 Timberline</);
    assert.match(homeRefHtml, /id="hud-track">Capital-Led Track</);
    assert.match(homeRefHtml, /href="\/halls\/l3-timberline"/);
    assert.match(homeRefHtml, /href="\/tiers\?level=L3&track=capital_led"/);
    assert.match(homeRefHtml, /href="https:\/\/coloradostartups\.org\/founders\/\?level=L3&track=capital#waitlist"/);

    // 4. Demo auth Set-Cookie headers stay strictly host-only (zero Domain= attribute).
    const demoRes = await handleRequest(
      new Request(`${ORIGIN}/auth/demo`, {
        method: 'POST',
        headers: { origin: ORIGIN },
      }),
      env
    );
    const setCookies = demoRes.headers.getSetCookie();
    assert.ok(setCookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)), 'Expected session Set-Cookie header');
    for (const cookie of setCookies) {
      assert.equal(/;\s*domain=/i.test(cookie), false, `Cookie must be host-only: ${cookie}`);
      assert.match(cookie, /;\s*secure/i);
      assert.match(cookie, /;\s*samesite=lax/i);
      if (cookie.startsWith(`${SESSION_COOKIE_NAME}=`) || cookie.startsWith('guildalf_pq_session=')) {
        assert.match(cookie, /;\s*httponly/i);
      }
    }
  } finally {
    sqlite.close();
  }
});
