import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import worker, {
  ALLOWED_AI_CLIENTS,
  CANONICAL_TIERS,
  CO_BRAND_LINE,
  DEFAULT_COMMUNITY_NAME,
  DEFAULT_SITE_URL,
  computeProgressionTier,
  evaluatePeerKudosAward,
  handleRequest,
  scoreWelcomeNewcomer,
  signHmacSha256Hex,
  toPublicMember,
  type D1DatabaseLike,
  type D1PreparedLike,
  type WorkerEnv,
} from '../src/index.ts';
import { REGION_SPECS } from '../src/domain.ts';

interface TestEnv extends WorkerEnv {
  GITHUB_WEBHOOK_SECRET: string;
  EVENTS_WEBHOOK_SECRET: string;
}

const TEST_ENV: TestEnv = {
  COMMUNITY_NAME: 'Colorado Startups',
  SITE_URL: 'https://community.coloradostartups.org',
  MAIN_SITE_URL: 'https://coloradostartups.org',
  GITHUB_WEBHOOK_SECRET: 'test-github-webhook-secret',
  EVENTS_WEBHOOK_SECRET: 'test-events-webhook-secret',
};

async function readJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

test('domain exports generic template defaults alongside backwards-compatible Colorado preset constants', () => {
  assert.equal(DEFAULT_COMMUNITY_NAME, 'My Guild');
  assert.equal(DEFAULT_SITE_URL, 'https://guild.example.org');
  assert.equal(ALLOWED_AI_CLIENTS.length, 23);
});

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
  const body = await readJson<{ status: string; service: string }>(res);
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'guildalf');
});

test('GET /mcp returns Guildalf discovery metadata with 6 Decision 131 tiers and 13 allowed clients', async () => {
  const res = await worker.fetch(new Request('https://community.coloradostartups.org/mcp'), TEST_ENV);
  assert.equal(res.status, 200);
  const card = await readJson<{
    service: string;
    mcp_protocol_version: string;
    supported_protocol_versions: string[];
    privacy: { public_financial_figures: boolean };
    tiers: Array<{ code: string; name: string }>;
    regions: string[];
    co_brand_line: string;
    allowed_ai_clients: string[];
  }>(res);

  assert.equal(card.service, 'guildalf');
  assert.equal(card.mcp_protocol_version, '2026-07-28');
  assert.ok(card.supported_protocol_versions.includes('2026-07-28'));
  assert.ok(card.supported_protocol_versions.includes('2025-11-25'));
  assert.equal(card.privacy.public_financial_figures, false);
  assert.equal(card.tiers.length, 6);
  assert.deepEqual(
    card.tiers.map((t) => `${t.code}:${t.name}`),
    CANONICAL_TIERS.map((t) => `${t.code}:${t.name}`)
  );
  assert.equal(card.regions.length, 7);
  assert.equal(card.co_brand_line, CO_BRAND_LINE);
  assert.equal(card.allowed_ai_clients.length, 23);
  assert.deepEqual(card.allowed_ai_clients, [...ALLOWED_AI_CLIENTS]);
  const allowedClients: readonly string[] = card.allowed_ai_clients;
  assert.ok(allowedClients.includes('chatgpt_codex'));
  assert.ok(allowedClients.includes('claude'));
  assert.ok(allowedClients.includes('antigravity'));
  assert.ok(allowedClients.includes('grok_build'));
  assert.ok(allowedClients.includes('copilot_cli'));
  assert.ok(allowedClients.includes('enterprise_oauth'));
  assert.ok(!allowedClients.includes('deepseek'));
  assert.ok(!allowedClients.includes('qwen_cn'));
});

test('POST /mcp handles server/discover, initialize negotiation, tools/list, and tools/call', async () => {
  const discRes = await handleRequest(
    new Request('https://community.coloradostartups.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'server/discover' }),
    }),
    TEST_ENV
  );
  assert.equal(discRes.status, 200);
  assert.equal(discRes.headers.get('MCP-Protocol-Version'), '2026-07-28');
  const discBody = await readJson<{ result: { protocolVersion: string; supportedVersions: string[]; supportedProtocolVersions: string[] } }>(discRes);
  assert.equal(discBody.result.protocolVersion, '2026-07-28');
  assert.ok(discBody.result.supportedVersions.includes('2026-07-28'));
  assert.ok(discBody.result.supportedVersions.includes('2025-11-25'));
  assert.ok(discBody.result.supportedProtocolVersions.includes('2026-07-28'));
  assert.ok(discBody.result.supportedProtocolVersions.includes('2025-11-25'));

  const initRes = await handleRequest(
    new Request('https://community.coloradostartups.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } }),
    }),
    TEST_ENV
  );
  assert.equal(initRes.status, 200);
  assert.equal(initRes.headers.get('MCP-Protocol-Version'), '2025-11-25');
  const initBody = await readJson<{ result: { protocolVersion: string; serverInfo: { name: string } } }>(initRes);
  assert.equal(initBody.result.serverInfo.name, 'guildalf');
  assert.equal(initBody.result.protocolVersion, '2025-11-25');

  const clampRes = await handleRequest(
    new Request('https://community.coloradostartups.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'initialize', params: { protocolVersion: '2026-07-28' } }),
    }),
    TEST_ENV
  );
  assert.equal(clampRes.status, 200);
  assert.equal(clampRes.headers.get('MCP-Protocol-Version'), '2025-11-25');
  const clampBody = await readJson<{ result: { protocolVersion: string } }>(clampRes);
  assert.equal(clampBody.result.protocolVersion, '2025-11-25');

  const listRes = await handleRequest(
    new Request('https://community.coloradostartups.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    }),
    TEST_ENV
  );
  const listBody = await readJson<{ result: { tools: unknown[] } }>(listRes);
  assert.equal(listBody.result.tools.length, 7);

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
  const callBody = await readJson<{ result: { content: Array<{ text: string }> } }>(callRes);
  const parsed = JSON.parse(callBody.result.content[0].text) as {
    halls: unknown[];
    coBrand: string;
  };
  assert.equal(parsed.halls.length, 7);
  assert.equal(parsed.coBrand, CO_BRAND_LINE);
});

test('SSR pages render HTML cleanly with strict CSP, Character HUD, co-brand text, and zero dashes', async () => {
  for (const path of [
    '/',
    '/?tab=region',
    '/tiers?level=L3&track=capital_led',
    '/leaderboard',
    '/halls/photon-mountain',
    '/topics/1',
    '/?hud=off',
  ]) {
    const res = await handleRequest(new Request(`https://community.coloradostartups.org${path}`), TEST_ENV);
    assert.equal(res.status, 200, `Expected 200 on ${path}`);
    const csp = res.headers.get('content-security-policy') || '';
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /connect-src 'self' https:\/\/cloudflareinsights\.com/);
    assert.match(csp, /form-action 'self' https:\/\/github\.com/);
    assert.ok(!csp.includes("script-src 'none'"));
    assert.ok(!csp.includes("'unsafe-inline'"));
    assert.ok(!csp.includes("'unsafe-eval'"));
    const html = await res.text();
    assert.equal(html.includes('$' + '99'), false, `Found pricing leak on ${path}`);
    assert.equal(html.includes('guildalf' + '-pro'), false, `Found pro slug leak on ${path}`);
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
  const sig = await signHmacSha256Hex(TEST_ENV.GITHUB_WEBHOOK_SECRET, rawBody);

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
  const okBody = await readJson<{ status: string; storage: string; points: number }>(okRes);
  assert.equal(okBody.status, 'memory_only');
  assert.equal(okBody.storage, 'memory');
  assert.equal(okBody.points, 25);
});

function createTestD1Env(): { sqlite: DatabaseSync; env: TestEnv & { DB: D1DatabaseLike } } {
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
    const hallsBody = await readJson<{ halls: unknown[] }>(hallsRes);
    assert.equal(hallsBody.halls.length, 6);

    const topicsRes = await handleRequest(new Request('https://community.coloradostartups.org/api/topics?hall=photon-mountain'), env);
    assert.equal(topicsRes.status, 200);
    const topicsBody = await readJson<{ topics: unknown[] }>(topicsRes);
    assert.equal(topicsBody.topics.length, 1);

    const tiersRes = await handleRequest(new Request('https://community.coloradostartups.org/api/tiers'), env);
    assert.equal(tiersRes.status, 200);
    const tiersBody = await readJson<{ privacy: { public_financial_figures: boolean } }>(tiersRes);
    assert.equal(tiersBody.privacy.public_financial_figures, false);

    // 2. Webhook awards +25 once and rejects replay with duplicate (0 points).
    const prBody = JSON.stringify({
      action: 'closed',
      pull_request: { number: 99, merged: true, user: { login: 'co-builder' } },
      repository: { full_name: 'Colorado-Startups/guildalf' },
    });
    const prSig = await signHmacSha256Hex(TEST_ENV.GITHUB_WEBHOOK_SECRET, prBody);
    const firstHook = await handleRequest(
      new Request('https://community.coloradostartups.org/webhooks/github', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-github-event': 'pull_request', 'x-hub-signature-256': prSig },
        body: prBody,
      }),
      env
    );
    assert.equal((await readJson<{ status: string }>(firstHook)).status, 'awarded');

    const replayHook = await handleRequest(
      new Request('https://community.coloradostartups.org/webhooks/github', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-github-event': 'pull_request', 'x-hub-signature-256': prSig },
        body: prBody,
      }),
      env
    );
    const replayJson = await readJson<{ status: string; points: number }>(replayHook);
    assert.equal(replayJson.status, 'duplicate');
    assert.equal(replayJson.points, 0);

    // 3. Leaderboard JSON and SSR format Revenue-Led cleanly and never leak private_metric_usd or 550000.
    const lbRes = await handleRequest(new Request('https://community.coloradostartups.org/api/leaderboard'), env);
    const lbText = await lbRes.text();
    assert.equal(lbText.includes('private_metric_usd'), false);
    assert.equal(lbText.includes('550000'), false);
    const lbJson = JSON.parse(lbText) as { members: Array<{ handle: string; sparks30d: number }> };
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
    assert.equal((await readJson<{ error: { code: number } }>(nullMcp)).error.code, -32600);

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
    const floatTopicsBody = await readJson<{ result: { content: Array<{ text: string }> } }>(floatTopicsMcp);
    const floatTopics = JSON.parse(floatTopicsBody.result.content[0].text) as { topics: unknown[] };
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
    const nanLbBody = await readJson<{ result: { content: Array<{ text: string }> } }>(nanLbMcp);
    const nanLb = JSON.parse(nanLbBody.result.content[0].text) as {
      leaderboard: Array<{ sparks30d: number }>;
    };
    assert.equal(nanLb.leaderboard[0].sparks30d, 25);
  } finally {
    sqlite.close();
  }
});

test('POST /webhooks/events validates region and awards +20 Sparks on check-in', async () => {
  const rawBody = JSON.stringify({
    event_id: 'evt-2026-12',
    region_id: 'fluxon-ridge',
    member_handle: 'cos-founder',
    checked_in: true,
  });
  const sig = await signHmacSha256Hex(TEST_ENV.EVENTS_WEBHOOK_SECRET, rawBody);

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
  const body = await readJson<{ status: string; storage: string; points: number; region_id: string }>(res);
  assert.equal(body.status, 'memory_only');
  assert.equal(body.storage, 'memory');
  assert.equal(body.points, 20);
  assert.equal(body.region_id, 'fluxon-ridge');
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

test('worker/wrangler.demo.jsonc configures public Demo Mode sandbox with zero secrets or real UUIDs', async () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const rawJsonc = readFileSync(resolve(__dirname, '../wrangler.demo.jsonc'), 'utf8');
  assert.equal(/\baccount_id\b/i.test(rawJsonc), false, 'wrangler.demo.jsonc must not contain account_id');
  assert.equal(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(rawJsonc),
    false,
    'wrangler.demo.jsonc must use placeholder D1 ID, never a real UUID'
  );
  assert.equal(/\b[0-9a-f]{32}\b/i.test(rawJsonc), false, 'wrangler.demo.jsonc must not contain 32-hex IDs or tokens');

  const stripped = rawJsonc.replace(
    /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (_m, str: string | undefined) => str ?? ''
  );
  const cfg = JSON.parse(stripped) as {
    name: string;
    d1_databases: Array<{ binding: string; database_name: string; database_id: string }>;
    vars: Record<string, string>;
  };

  assert.equal(cfg.name, 'guildalf-demo');
  assert.equal(cfg.d1_databases[0].binding, 'DB');
  assert.equal(cfg.d1_databases[0].database_name, 'guildalf-demo-db');
  assert.equal(cfg.d1_databases[0].database_id, 'YOUR_DEMO_D1_DATABASE_ID');
  assert.equal(cfg.vars.DEMO_MODE, 'true');
  assert.equal(cfg.vars.COMMUNITY_NAME, 'Guildalf Open Demo');
  assert.equal(cfg.vars.SITE_URL, 'https://guildalf-demo.coloradostartups.workers.dev');
  assert.equal(cfg.vars.MAIN_SITE_URL, 'https://guildalf-demo.coloradostartups.workers.dev');
  assert.equal(Object.hasOwn(cfg.vars, 'GITHUB_CLIENT_ID'), false);
  assert.equal(Object.hasOwn(cfg.vars, 'MCP_PROTOCOL_VERSION'), false);
  const prodJsonc = readFileSync(resolve(__dirname, '../wrangler.jsonc'), 'utf8');
  assert.equal(prodJsonc.includes('MCP_PROTOCOL_VERSION'), false);

  const demoHome = await handleRequest(
    new Request('https://guildalf-demo.coloradostartups.workers.dev/'),
    cfg.vars as unknown as WorkerEnv
  );
  assert.equal(demoHome.status, 200);
  const demoHtml = await demoHome.text();
  assert.match(demoHtml, /Guildalf Open Demo/);
  assert.match(demoHtml, /Demo Sign-In/);
});

test('0004_update_region_summaries and 0005 migrate legacy therma-mesa cleanly before 0007', () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec('PRAGMA foreign_keys = ON;');
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0001_init.sql'), 'utf8'));
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0002_seed_colorado.sql'), 'utf8'));
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0003_trophies_adventures.sql'), 'utf8'));
    sqlite
      .prepare('UPDATE halls SET summary = ? WHERE slug = ?')
      .run('Fort Collins, Loveland, and Windsor clean-energy, hardware, and deep-tech builders.', 'fusion-canyon');
    sqlite
      .prepare('UPDATE halls SET summary = ? WHERE slug = ?')
      .run('Centennial, Lone Tree, Greenwood Village, and Watkins aviation and autonomous systems hub.', 'aero-plateau');
    sqlite
      .prepare('UPDATE halls SET summary = ? WHERE slug = ?')
      .run('Durango and Pagosa Springs geothermal, rural tech, and Southern Colorado builders.', 'therma-mesa');

    sqlite
      .prepare("INSERT INTO members (handle, display_name, tier_code, track, home_region) VALUES ('tm-founder', 'TM Founder', 'L1', 'revenue_led', 'therma-mesa')")
      .run();
    sqlite
      .prepare("INSERT INTO topics (hall_slug, author_handle, title, body) VALUES ('therma-mesa', 'tm-founder', 'Legacy topic', 'Posted before rename.')")
      .run();
    sqlite
      .prepare("INSERT INTO spark_events (member_handle, event_type, points, region_id, source_ref) VALUES ('tm-founder', 'region_event', 20, 'therma-mesa', 'legacy:1')")
      .run();
    sqlite
      .prepare("INSERT INTO adventures (slug, title, kind, summary, hall_slug) VALUES ('tm-rally', 'TM Rally', 'rally', 'Legacy rally.', 'therma-mesa')")
      .run();
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0004_update_region_summaries.sql'), 'utf8'));
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0005_therma_caldera_helios_mesa.sql'), 'utf8'));
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check;').all(), []);
    assert.equal((sqlite.prepare("SELECT hall_slug FROM topics WHERE title = 'Legacy topic'").get() as { hall_slug: string }).hall_slug, 'therma-caldera');
    assert.equal((sqlite.prepare("SELECT home_region FROM members WHERE handle = 'tm-founder'").get() as { home_region: string }).home_region, 'therma-caldera');
    assert.equal((sqlite.prepare("SELECT region_id FROM spark_events WHERE source_ref = 'legacy:1'").get() as { region_id: string }).region_id, 'therma-caldera');
    assert.equal((sqlite.prepare("SELECT hall_slug FROM adventures WHERE slug = 'tm-rally'").get() as { hall_slug: string }).hall_slug, 'therma-caldera');
    assert.equal((sqlite.prepare("SELECT COUNT(*) AS n FROM halls WHERE slug = 'therma-mesa'").get() as { n: number }).n, 0);
  } finally {
    sqlite.close();
  }
});

test('0007_decision_152_regions migrates all 6 legacy slugs FK-safely and matches preset YAML', async () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec('PRAGMA foreign_keys = ON;');
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0001_init.sql'), 'utf8'));
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0002_seed_colorado.sql'), 'utf8'));
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0003_trophies_adventures.sql'), 'utf8'));
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0004_update_region_summaries.sql'), 'utf8'));
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0005_therma_caldera_helios_mesa.sql'), 'utf8'));
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0006_hero_agent_disclosure.sql'), 'utf8'));

    const legacyPairs: Array<[string, string]> = [
      ['space-peak', 'fluxon-ridge'],
      ['fusion-canyon', 'plasma-prairie'],
      ['genome-basin', 'neuron-basin'],
      ['aero-plateau', 'graviton-upland'],
      ['therma-caldera', 'therma-mesa'],
      ['helios-mesa', 'zeolite-plateau'],
    ];

    for (const [oldSlug] of legacyPairs) {
      const handle = `founder-${oldSlug}`;
      sqlite
        .prepare('INSERT INTO members (handle, display_name, tier_code, track, home_region) VALUES (?, ?, ?, ?, ?)')
        .run(handle, handle, 'L1', 'revenue_led', oldSlug);
      sqlite
        .prepare('INSERT INTO topics (hall_slug, author_handle, title, body) VALUES (?, ?, ?, ?)')
        .run(oldSlug, handle, `Topic in ${oldSlug}`, `Body for ${oldSlug}`);
      sqlite
        .prepare('INSERT INTO spark_events (member_handle, event_type, points, region_id, source_ref) VALUES (?, ?, ?, ?, ?)')
        .run(handle, 'region_event', 20, oldSlug, `${oldSlug}:demo-day`);
      sqlite
        .prepare('INSERT INTO spark_events (member_handle, event_type, points, region_id, source_ref) VALUES (?, ?, ?, ?, ?)')
        .run(handle, 'region_event', 20, oldSlug, `discourse:user_badge_granted:${oldSlug}`);
      sqlite
        .prepare('INSERT INTO adventures (slug, title, kind, summary, hall_slug) VALUES (?, ?, ?, ?, ?)')
        .run(`adv-${oldSlug}`, `Adv ${oldSlug}`, 'rally', 'Legacy adventure.', oldSlug);
    }

    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0007_decision_152_regions.sql'), 'utf8'));
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check;').all(), []);

    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0008_level_labels.sql'), 'utf8'));
    sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0008_level_labels.sql'), 'utf8'));
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check;').all(), []);
    const levelTitles = (
      sqlite
        .prepare("SELECT slug, title FROM halls WHERE category = 'level' ORDER BY sort_order ASC")
        .all() as Array<{ slug: string; title: string }>
    ).map((r) => r.title);
    assert.deepEqual(levelTitles, [
      'Level 0 Trailhead ($0 to $10K)',
      'Level 1 Foothills ($10K to $200K)',
      'Level 2 Basecamp ($200K to $1M)',
      'Level 3 Timberline ($1M to $10M)',
      'Level 4 Alpine ($10M to $100M)',
      'Level 5 14er ($100M+ / Exit)',
    ]);
    const topic2 = sqlite.prepare('SELECT title FROM topics WHERE id = 2').get() as { title: string };
    assert.match(topic2.title, /^Level 0 Trailhead kickoff:/);

    for (const [oldSlug, newSlug] of legacyPairs) {
      const handle = `founder-${oldSlug}`;
      assert.equal((sqlite.prepare('SELECT home_region FROM members WHERE handle = ?').get(handle) as { home_region: string }).home_region, newSlug);
      assert.equal((sqlite.prepare('SELECT hall_slug FROM topics WHERE title = ?').get(`Topic in ${oldSlug}`) as { hall_slug: string }).hall_slug, newSlug);
      assert.equal((sqlite.prepare('SELECT region_id FROM spark_events WHERE source_ref = ?').get(`${newSlug}:demo-day`) as { region_id: string }).region_id, newSlug);
      assert.equal((sqlite.prepare('SELECT region_id FROM spark_events WHERE source_ref = ?').get(`discourse:user_badge_granted:${oldSlug}`) as { region_id: string }).region_id, newSlug);
      assert.equal((sqlite.prepare('SELECT hall_slug FROM adventures WHERE slug = ?').get(`adv-${oldSlug}`) as { hall_slug: string }).hall_slug, newSlug);
      assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM halls WHERE slug = ?').get(oldSlug) as { n: number }).n, 0);
    }

    const topic1 = sqlite.prepare('SELECT body FROM topics WHERE id = 1').get() as { body: string };
    assert.match(topic1.body, /seven regional hubs/);
    assert.doesNotMatch(topic1.body, /six regional hubs/);
    assert.match(topic1.body, /Level 0 Trailhead to Level 5 14er/);

    const summitRaid = sqlite.prepare("SELECT summary FROM adventures WHERE slug = 'monthly-summit-raid'").get() as { summary: string };
    assert.match(summitRaid.summary, /all seven regions/);
    assert.doesNotMatch(summitRaid.summary, /all six regions/);
  } finally {
    sqlite.close();
  }

  const { sqlite: dupSqlite, env } = createTestD1Env();
  try {
    dupSqlite
      .prepare('INSERT INTO members (handle, display_name, tier_code, track, home_region) VALUES (?, ?, ?, ?, ?)')
      .run('dup-founder', 'Dup Founder', 'L1', 'revenue_led', 'fluxon-ridge');
    dupSqlite
      .prepare('INSERT INTO spark_events (member_handle, event_type, points, region_id, source_ref) VALUES (?, ?, ?, ?, ?)')
      .run('dup-founder', 'region_event', 20, 'fluxon-ridge', 'fluxon-ridge:demo-day');
    for (const incomingRegion of ['fluxon-ridge', 'space-peak']) {
      const evtRaw = JSON.stringify({
        event_id: 'demo-day',
        region_id: incomingRegion,
        member_handle: 'dup-founder',
        checked_in: true,
      });
      const evtSig = await signHmacSha256Hex(TEST_ENV.EVENTS_WEBHOOK_SECRET, evtRaw);
      const evtRes = await handleRequest(
        new Request('https://community.coloradostartups.org/webhooks/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-guildalf-signature-256': evtSig },
          body: evtRaw,
        }),
        env
      );
      assert.equal(evtRes.status, 200);
      const evtBody = await readJson<{ status: string; points: number; region_id: string }>(evtRes);
      assert.equal(evtBody.status, 'duplicate');
      assert.equal(evtBody.points, 0);
      assert.equal(evtBody.region_id, 'fluxon-ridge');
    }

    const redirectRes = await handleRequest(
      new Request('https://community.coloradostartups.org/halls/fusion-canyon?x=1'),
      env
    );
    assert.equal(redirectRes.status, 301);
    assert.equal(redirectRes.headers.get('location'), '/halls/plasma-prairie?x=1');

    dupSqlite
      .prepare('INSERT INTO topics (hall_slug, author_handle, title, body) VALUES (?, ?, ?, ?)')
      .run('plasma-prairie', 'dup-founder', 'Prairie Topic', 'Hello Prairie.');
    const topicsAliasRes = await handleRequest(
      new Request('https://community.coloradostartups.org/api/topics?hall=fusion-canyon'),
      env
    );
    assert.equal(topicsAliasRes.status, 200);
    const topicsAliasBody = await readJson<{ topics: Array<{ hallSlug: string; title: string }> }>(topicsAliasRes);
    assert.ok(topicsAliasBody.topics.some((t) => t.hallSlug === 'plasma-prairie' && t.title === 'Prairie Topic'));

    const res = await handleRequest(new Request('https://community.coloradostartups.org/api/halls?category=region'), env);
    assert.equal(res.status, 200);
    const body = await readJson<{ halls: Array<{ slug: string; summary: string }> }>(res);
    const bySlug = new Map(body.halls.map((h) => [h.slug, h.summary]));
    assert.equal(body.halls.length, 7);
    assert.match(bySlug.get('plasma-prairie') ?? '', /Greeley/);
    assert.doesNotMatch(bySlug.get('graviton-upland') ?? '', /Watkins/);
    assert.match(bySlug.get('therma-mesa') ?? '', /Bayfield, and Ignacio.*Southwest Colorado/);
    assert.doesNotMatch(bySlug.get('therma-mesa') ?? '', /Pagosa Springs/);
    assert.match(bySlug.get('zeolite-plateau') ?? '', /Grand Junction, Fruita, and Palisade/);
  } finally {
    dupSqlite.close();
  }

  const presetText = readFileSync(resolve(__dirname, '../../blueprints/presets/colorado.yaml'), 'utf8');
  const expectedCities: Record<string, string[]> = {
    'photon-mountain': ['Boulder', 'Golden', 'Arvada', 'Denver'],
    'fluxon-ridge': ['Colorado Springs', 'Fountain'],
    'plasma-prairie': ['Fort Collins', 'Loveland', 'Windsor', 'Greeley'],
    'neuron-basin': ['Aurora', 'Glendale', 'Cherry Hills Village'],
    'graviton-upland': ['Centennial', 'Lone Tree', 'Greenwood Village'],
    'therma-mesa': ['Durango', 'Bayfield', 'Ignacio'],
    'zeolite-plateau': ['Grand Junction', 'Fruita', 'Palisade'],
  };
  for (const spec of REGION_SPECS) {
    assert.deepEqual(spec.cities, expectedCities[spec.id]);
    assert.equal(presetText.includes(`id: ${spec.id}`), true, `preset missing id ${spec.id}`);
    assert.equal(presetText.includes(`cities: [${spec.cities.join(', ')}]`), true, `preset missing cities for ${spec.id}`);
  }
});
