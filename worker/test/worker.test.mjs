import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { handleRequest, signHmacSha256 } from '../src/index.ts';

const TEST_ENV = {
  COMMUNITY_NAME: 'Colorado Startups',
  DISCOURSE_BASE_URL: 'https://forum.example.org',
  MCP_PROTOCOL_VERSION: '2025-06-18',
  GITHUB_WEBHOOK_SECRET: 'test-github-webhook-secret',
  EVENTS_WEBHOOK_SECRET: 'test-events-webhook-secret',
  DISCOURSE_API_KEY: 'test-discourse-api-key',
  DISCOURSE_API_USERNAME: 'communitas-bot',
};

test('GET /health returns 200 ok status', async () => {
  const res = await worker.fetch(new Request('https://bridge.example.org/health'), TEST_ENV);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'communitas-bridge');
  assert.equal(body.version, '0.1.0');
});

test('GET /mcp returns Communitas MCP metadata card with 6 regions, 6 tiers, and allowed AI clients', async () => {
  const res = await worker.fetch(new Request('https://bridge.example.org/mcp'), TEST_ENV);
  assert.equal(res.status, 200);
  const card = await res.json();

  assert.equal(card.discourse_mcp_endpoint, 'https://forum.example.org/mcp');
  assert.equal(card.privacy.public_financial_figures, false);
  assert.equal(card.tiers.length, 6);
  assert.equal(card.tiers[0].name, 'Trailhead');
  assert.equal(card.tiers[5].name, '14er');
  assert.deepEqual(card.regions, [
    'aero-plateau',
    'fusion-canyon',
    'genome-basin',
    'photon-mountain',
    'space-peak',
    'therma-mesa',
  ]);
  assert.equal(card.karma.weights.merged_oss_pr, 25);
  assert.equal(card.karma.weights.region_event, 20);
  assert.ok(card.allowed_ai_clients.includes('gemini'));
  assert.ok(card.allowed_ai_clients.includes('claude'));
  assert.ok(card.allowed_ai_clients.includes('m365_copilot'));
  assert.ok(!card.allowed_ai_clients.includes('openai'));
  assert.ok(!card.allowed_ai_clients.includes('grok'));
});

test('POST /webhooks/github rejects invalid HMAC signature', async () => {
  const req = new Request('https://bridge.example.org/webhooks/github', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-github-event': 'pull_request',
      'x-hub-signature-256': 'sha256=deadbeef',
    },
    body: JSON.stringify({ action: 'closed', pull_request: { merged: true } }),
  });

  const res = await handleRequest(req, TEST_ENV);
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.error, 'invalid_signature');
});

test('POST /webhooks/github skips unmerged PRs with 202', async () => {
  const rawBody = JSON.stringify({
    action: 'closed',
    pull_request: { number: 12, merged: false, user: { login: 'founder-a' } },
    repository: { full_name: 'Colorado-Startups/communitas' },
  });
  const sig = await signHmacSha256(TEST_ENV.GITHUB_WEBHOOK_SECRET, rawBody);

  const req = new Request('https://bridge.example.org/webhooks/github', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-github-event': 'pull_request',
      'x-hub-signature-256': sig,
    },
    body: rawBody,
  });

  const res = await handleRequest(req, TEST_ENV);
  assert.equal(res.status, 202);
  const body = await res.json();
  assert.equal(body.status, 'skipped');
});

test('POST /webhooks/github forwards merged PR to Discourse score_events.json for +25 Sparks', async () => {
  const captured = [];
  const mockFetch = async (url, init) => {
    captured.push({ url, init, parsed: JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: 99 }), { status: 201 });
  };

  const rawBody = JSON.stringify({
    action: 'closed',
    pull_request: { number: 42, merged: true, user: { login: 'builder-co' } },
    repository: { full_name: 'Colorado-Startups/communitas' },
  });
  const sig = await signHmacSha256(TEST_ENV.GITHUB_WEBHOOK_SECRET, rawBody);

  const req = new Request('https://bridge.example.org/webhooks/github', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-github-event': 'pull_request',
      'x-hub-signature-256': sig,
    },
    body: rawBody,
  });

  const res = await handleRequest(req, TEST_ENV, mockFetch);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'awarded');
  assert.equal(body.points, 25);

  assert.equal(captured.length, 1);
  assert.equal(captured[0].url, 'https://forum.example.org/gamification/score_events.json');
  assert.equal(captured[0].init.headers['Api-Key'], TEST_ENV.DISCOURSE_API_KEY);
  assert.equal(captured[0].init.headers['Api-Username'], TEST_ENV.DISCOURSE_API_USERNAME);
  assert.equal(captured[0].parsed.username, 'builder-co');
  assert.equal(captured[0].parsed.points, 25);
  assert.match(captured[0].parsed.description, /communitas:merged_oss_pr:Colorado-Startups\/communitas#42/);
});

test('POST /webhooks/events validates region and awards +20 Sparks on Luma/Events check-in', async () => {
  const captured = [];
  const mockFetch = async (url, init) => {
    captured.push({ url, parsed: JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: 100 }), { status: 201 });
  };

  const rawBody = JSON.stringify({
    event_id: 'luma-evt-2026-12',
    region_id: 'photon-mountain',
    discourse_username: 'boulder-founder',
    checked_in: true,
  });
  const sig = await signHmacSha256(TEST_ENV.EVENTS_WEBHOOK_SECRET, rawBody);

  const req = new Request('https://bridge.example.org/webhooks/events', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-communitas-signature-256': sig,
    },
    body: rawBody,
  });

  const res = await handleRequest(req, TEST_ENV, mockFetch);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'awarded');
  assert.equal(body.points, 20);
  assert.equal(body.region_id, 'photon-mountain');
  assert.equal(captured[0].parsed.points, 20);
  assert.match(captured[0].parsed.description, /communitas:region_event:photon-mountain:luma-evt-2026-12/);
});

test('POST /webhooks/events rejects unknown region id', async () => {
  const rawBody = JSON.stringify({
    event_id: 'luma-evt-bad',
    region_id: 'unknown-region',
    discourse_username: 'boulder-founder',
    checked_in: true,
  });
  const sig = await signHmacSha256(TEST_ENV.EVENTS_WEBHOOK_SECRET, rawBody);

  const req = new Request('https://bridge.example.org/webhooks/events', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-communitas-signature-256': sig,
    },
    body: rawBody,
  });

  const res = await handleRequest(req, TEST_ENV);
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error, 'unknown_region_id');
});

test('unknown path returns 404 and wrong method returns 405', async () => {
  const notFound = await worker.fetch(new Request('https://bridge.example.org/nope'), TEST_ENV);
  assert.equal(notFound.status, 404);

  const wrongMethod = await worker.fetch(new Request('https://bridge.example.org/health', { method: 'POST' }), TEST_ENV);
  assert.equal(wrongMethod.status, 405);
});
