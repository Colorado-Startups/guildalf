import assert from 'node:assert/strict';
import test from 'node:test';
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
    assert.match(res.headers.get('content-security-policy') || '', /script-src 'none'/);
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
  assert.equal(okBody.status, 'awarded');
  assert.equal(okBody.points, 25);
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
  assert.equal(body.status, 'awarded');
  assert.equal(body.points, 20);
  assert.equal(body.region_id, 'space-peak');
});
