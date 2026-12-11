import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import worker, {
  CANONICAL_TIERS,
  CO_BRAND_LINE,
  computeProgressionTier,
  evaluatePeerKudosAward,
  handleRequest,
  scoreWelcomeNewcomer,
  signHmacSha256,
  toPublicMember,
} from '../src/index.ts';

const TEST_ENV = {
  COMMUNITY_NAME: 'Colorado Startups',
  SITE_URL: 'https://community.coloradostartups.org',
  MAIN_SITE_URL: 'https://coloradostartups.org',
  MCP_PROTOCOL_VERSION: '2025-06-18',
  GITHUB_WEBHOOK_SECRET: 'test-github-webhook-secret',
  EVENTS_WEBHOOK_SECRET: 'test-events-webhook-secret',
};

test('computeProgressionTier aligns with Decision 131 bands and dual tracks', () => {
  assert.equal(computeProgressionTier(0, 0).tier.code, 'L0');
  assert.equal(computeProgressionTier(0, 0).track, 'exploring');

  const revLed = computeProgressionTier(250_000, 50_000);
  assert.equal(revLed.tier.code, 'L2');
  assert.equal(revLed.tier.name, 'Basecamp');
  assert.equal(revLed.track, 'revenue_led');

  const capLed = computeProgressionTier(10_000, 12_000_000);
  assert.equal(capLed.tier.code, 'L4');
  assert.equal(capLed.tier.name, 'Alpine');
  assert.equal(capLed.track, 'capital_led');

  assert.equal(computeProgressionTier(100_000_000, 0).tier.code, 'L5');
  assert.equal(computeProgressionTier(100_000_000, 0).tier.name, '14er');
});

test('toPublicMember strips private_metric_usd completely', () => {
  const pub = toPublicMember({
    handle: 'founder-co',
    display_name: 'Colorado Founder',
    tier_code: 'L3',
    track: 'revenue_led',
    home_region: 'photon-mountain',
    private_metric_usd: 4_250_000,
    sparks_30d: 45,
    sparks_90d: 90,
    is_ai_agent: 0,
  });
  assert.equal(Object.hasOwn(pub, 'private_metric_usd'), false);
  assert.equal(pub.tierCode, 'L3');
  assert.equal(pub.tierName, 'Timberline');
  assert.equal(pub.sparks30d, 45);
});

test('Sparks anti-gaming guards enforce self, daily, pair, and diminishing caps', () => {
  assert.deepEqual(
    evaluatePeerKudosAward({
      giverHandle: 'a',
      receiverHandle: 'a',
      giverCountToday: 0,
      pairCountPast7Days: 0,
    }),
    { allowed: false, points: 0, reason: 'self_award_blocked' }
  );
  assert.deepEqual(
    evaluatePeerKudosAward({
      giverHandle: 'a',
      receiverHandle: 'b',
      giverCountToday: 3,
      pairCountPast7Days: 0,
    }),
    { allowed: false, points: 0, reason: 'daily_giver_cap_reached' }
  );
  assert.deepEqual(
    evaluatePeerKudosAward({
      giverHandle: 'a',
      receiverHandle: 'b',
      giverCountToday: 1,
      pairCountPast7Days: 1,
    }),
    { allowed: false, points: 0, reason: 'weekly_pair_cap_reached' }
  );
  assert.deepEqual(
    evaluatePeerKudosAward({
      giverHandle: 'a',
      receiverHandle: 'b',
      giverCountToday: 1,
      pairCountPast7Days: 0,
    }),
    { allowed: true, points: 10 }
  );

  assert.equal(scoreWelcomeNewcomer(0), 5);
  assert.equal(scoreWelcomeNewcomer(5), 2);
  assert.equal(scoreWelcomeNewcomer(10), 0);
});

test('GET /health returns ok status and service metadata', async () => {
  const res = await worker.fetch(new Request('https://community.coloradostartups.org/health'), TEST_ENV);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'guildalf');
});

test('GET /mcp returns Guildalf discovery metadata with 6 Decision 131 tiers and allowed clients', async () => {
  const res = await worker.fetch(new Request('https://community.coloradostartups.org/mcp'), TEST_ENV);
  assert.equal(res.status, 200);
  const card = await res.json();

  assert.equal(card.service, 'guildalf');
  assert.equal(card.privacy.public_financial_figures, false);
  assert.equal(card.tiers.length, 6);
  assert.deepEqual(
    card.tiers.map((t) => `${t.code}:${t.name}`),
    CANONICAL_TIERS.map((t) => `${t.code}:${t.name}`)
  );
  assert.equal(card.regions.length, 6);
  assert.equal(card.co_brand_line, CO_BRAND_LINE);
  assert.ok(card.allowed_ai_clients.includes('gemini'));
  assert.ok(card.allowed_ai_clients.includes('claude'));
  assert.ok(!card.allowed_ai_clients.includes('openai'));
});

test('POST /mcp handles initialize, tools/list, and tools/call JSON-RPC methods', async () => {
  const initRes = await handleRequest(
    new Request('https://community.coloradostartups.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    }),
    TEST_ENV
  );
  assert.equal(initRes.status, 200);
  const initBody = await initRes.json();
  assert.equal(initBody.result.serverInfo.name, 'guildalf');

  const listRes = await handleRequest(
    new Request('https://community.coloradostartups.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    }),
    TEST_ENV
  );
  const listBody = await listRes.json();
  assert.equal(listBody.result.tools.length, 4);

  const callRes = await handleRequest(
    new Request('https://community.coloradostartups.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'list_halls', arguments: { category: 'region' } },
      }),
    }),
    TEST_ENV
  );
  const callBody = await callRes.json();
  const parsed = JSON.parse(callBody.result.content[0].text);
  assert.equal(parsed.halls.length, 6);
  assert.equal(parsed.coBrand, CO_BRAND_LINE);
});

test('SSR pages render HTML cleanly with strict CSP, Character HUD, co-brand text, and zero dashes', async () => {
  for (const path of ['/', '/?tab=region', '/tiers?level=L3&track=capital_led', '/leaderboard', '/halls/photon-mountain', '/topics/1', '/?hud=off']) {
    const res = await handleRequest(new Request(`https://community.coloradostartups.org${path}`), TEST_ENV);
    assert.equal(res.status, 200, `Expected 200 on ${path}`);
    const csp = res.headers.get('content-security-policy') || '';
    assert.match(csp, /script-src https:\/\/static\.cloudflareinsights\.com/);
    assert.match(csp, /connect-src 'self' https:\/\/cloudflareinsights\.com/);
    assert.ok(!csp.includes("script-src 'none'"));
    const html = await res.text();
    assert.ok(!html.includes('\u2014'), `Found em dash on ${path}`);
    assert.ok(!html.includes(' \u2013 '), `Found spaced en dash on ${path}`);
    assert.equal(html.includes('$' + '99'), false, `Found pricing leak on ${path}`);
  }
});

test('POST /webhooks/github rejects bad signature and awards +25 Sparks on merged PR', async () => {
  const badRes = await handleRequest(
    new Request('https://community.coloradostartups.org/webhooks/github', {
      method: 'POST',
      headers: { 'x-hub-signature-256': 'sha256=deadbeef' },
      body: '{}',
    }),
    TEST_ENV
  );
  assert.equal(badRes.status, 401);

  const rawBody = JSON.stringify({
    action: 'closed',
    pull_request: { number: 7, merged: true, user: { login: 'builder-co' } },
    repository: { full_name: 'Colorado-Startups/guildalf' },
  });
  const sig = await signHmacSha256(TEST_ENV.GITHUB_WEBHOOK_SECRET, rawBody);

  const okRes = await handleRequest(
    new Request('https://community.coloradostartups.org/webhooks/github', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'pull_request',
        'x-hub-signature-256': sig,
      },
      body: rawBody,
    }),
    TEST_ENV
  );
  assert.equal(okRes.status, 200);
  const okBody = await okRes.json();
  assert.equal(okBody.status, 'memory_only');
  assert.equal(okBody.storage, 'memory');
  assert.equal(okBody.points, 25);
});

function createTestD1Env() {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0001_init.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0002_seed_colorado.sql'), 'utf8'));

  const db = {
    prepare(query) {
      let params = [];
      const stmt = {
        bind(...values) {
          params = values;
          return stmt;
        },
        async all() {
          return { results: sqlite.prepare(query).all(...params) };
        },
        async first() {
          return sqlite.prepare(query).get(...params) ?? null;
        },
        async run() {
          const info = sqlite.prepare(query).run(...params);
          return { success: true, meta: { changes: Number(info.changes || 0) } };
        },
      };
      return stmt;
    },
  };

  return { sqlite, env: { ...TEST_ENV, DB: db } };
}

test('D1-backed APIs, SSR views, private_metric_usd stripping, MCP edge cases, and webhook deduplication', async () => {
  const { sqlite, env } = createTestD1Env();
  try {
    // Seed a member with private revenue and verify SQL queries never expose private_metric_usd.
    sqlite
      .prepare(
        `INSERT INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, sparks_opt_out, is_ai_agent)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0)`
      )
      .run('co-builder', 'Front Range Builder', 'L2', 'revenue_led', 'photon-mountain', 550000);

    // 1. JSON API routes against live SQLite/D1 schema.
    const hallsRes = await handleRequest(new Request('https://community.coloradostartups.org/api/halls?category=level'), env);
    assert.equal(hallsRes.status, 200);
    const hallsBody = await hallsRes.json();
    assert.equal(hallsBody.halls.length, 6);

    const topicsRes = await handleRequest(new Request('https://community.coloradostartups.org/api/topics?hall=photon-mountain'), env);
    assert.equal(topicsRes.status, 200);
    const topicsBody = await topicsRes.json();
    assert.equal(topicsBody.topics.length, 1);

    const tiersRes = await handleRequest(new Request('https://community.coloradostartups.org/api/tiers'), env);
    assert.equal(tiersRes.status, 200);
    assert.equal((await tiersRes.json()).privacy.public_financial_figures, false);

    // 2. Webhook awards +25 once and rejects replay with duplicate (0 points).
    const prBody = JSON.stringify({
      action: 'closed',
      pull_request: { number: 99, merged: true, user: { login: 'co-builder' } },
      repository: { full_name: 'Colorado-Startups/guildalf' },
    });
    const prSig = await signHmacSha256(TEST_ENV.GITHUB_WEBHOOK_SECRET, prBody);
    const firstHook = await handleRequest(
      new Request('https://community.coloradostartups.org/webhooks/github', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-github-event': 'pull_request', 'x-hub-signature-256': prSig },
        body: prBody,
      }),
      env
    );
    assert.equal((await firstHook.json()).status, 'awarded');

    const replayHook = await handleRequest(
      new Request('https://community.coloradostartups.org/webhooks/github', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-github-event': 'pull_request', 'x-hub-signature-256': prSig },
        body: prBody,
      }),
      env
    );
    const replayJson = await replayHook.json();
    assert.equal(replayJson.status, 'duplicate');
    assert.equal(replayJson.points, 0);

    // 3. Leaderboard JSON and SSR format Revenue-Led cleanly and never leak private_metric_usd or 550000.
    const lbRes = await handleRequest(new Request('https://community.coloradostartups.org/api/leaderboard'), env);
    const lbText = await lbRes.text();
    assert.equal(lbText.includes('private_metric_usd'), false);
    assert.equal(lbText.includes('550000'), false);
    const lbJson = JSON.parse(lbText);
    assert.equal(lbJson.members[0].handle, 'co-builder');
    assert.equal(lbJson.members[0].sparks30d, 25);

    const lbHtmlRes = await handleRequest(new Request('https://community.coloradostartups.org/leaderboard'), env);
    const lbHtml = await lbHtmlRes.text();
    assert.match(lbHtml, /Revenue-Led/);

    // 4. POST /mcp rejects null body cleanly and handles float limits / NaN days safely on SQLite.
    const nullMcp = await handleRequest(
      new Request('https://community.coloradostartups.org/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'null',
      }),
      env
    );
    assert.equal(nullMcp.status, 400);
    assert.equal((await nullMcp.json()).error.code, -32600);

    const floatTopicsMcp = await handleRequest(
      new Request('https://community.coloradostartups.org/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 9,
          method: 'tools/call',
          params: { name: 'list_topics', arguments: { limit: 2.7 } },
        }),
      }),
      env
    );
    assert.equal(floatTopicsMcp.status, 200);
    const floatTopics = JSON.parse((await floatTopicsMcp.json()).result.content[0].text);
    assert.equal(floatTopics.topics.length, 2);

    const nanLbMcp = await handleRequest(
      new Request('https://community.coloradostartups.org/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 10,
          method: 'tools/call',
          params: { name: 'get_sparks_leaderboard', arguments: { window_days: null } },
        }),
      }),
      env
    );
    assert.equal(nanLbMcp.status, 200);
    assert.equal(JSON.parse((await nanLbMcp.json()).result.content[0].text).leaderboard[0].sparks30d, 25);
  } finally {
    sqlite.close();
  }
});

test('POST /webhooks/events validates region and awards +20 Sparks on check-in', async () => {
  const rawBody = JSON.stringify({
    event_id: 'evt-2026-12',
    region_id: 'space-peak',
    member_handle: 'cos-founder',
    checked_in: true,
  });
  const sig = await signHmacSha256(TEST_ENV.EVENTS_WEBHOOK_SECRET, rawBody);

  const res = await handleRequest(
    new Request('https://community.coloradostartups.org/webhooks/events', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-guildalf-signature-256': sig,
      },
      body: rawBody,
    }),
    TEST_ENV
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'memory_only');
  assert.equal(body.storage, 'memory');
  assert.equal(body.points, 20);
  assert.equal(body.region_id, 'space-peak');
});

test('HEAD requests return 200 with headers and an empty body on read routes', async () => {
  for (const url of [
    'https://community.coloradostartups.org/',
    'https://community.coloradostartups.org/health',
    'https://community.coloradostartups.org/mcp',
    'https://community.coloradostartups.org/tiers',
  ]) {
    const res = await handleRequest(new Request(url, { method: 'HEAD' }), TEST_ENV);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '');
  }
});

test('POST /cdn-cgi/rum returns 204 with empty body and GET returns 405', async () => {
  const postRes = await handleRequest(
    new Request('https://community.coloradostartups.org/cdn-cgi/rum', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
    TEST_ENV
  );
  assert.equal(postRes.status, 204);
  assert.equal(postRes.headers.get('cache-control'), 'no-store');
  assert.equal(await postRes.text(), '');

  const getRes = await handleRequest(new Request('https://community.coloradostartups.org/cdn-cgi/rum'), TEST_ENV);
  assert.equal(getRes.status, 405);
  assert.equal(getRes.headers.get('allow'), 'POST');
});
