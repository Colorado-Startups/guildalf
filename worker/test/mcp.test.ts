// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { handleRequest } from '../src/index.ts';
import {
  AGENT_CARD_MEDIA_TYPE,
  AGENT_CARD_PATH,
  MCP_TOOLS,
  SERVER_CARD_MEDIA_TYPE,
  SERVER_CARD_SCHEMA,
  buildGuildalfAgentCard,
  buildGuildalfServerCard,
  buildMcpCard,
  handleMcpPost,
} from '../src/mcp.ts';

const EXPECTED_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

test('every MCP tool declares read-only, non-destructive, idempotent, closed-world annotations', () => {
  assert.equal(MCP_TOOLS.length, 7);
  const names = MCP_TOOLS.map((tool) => tool.name);
  assert.deepEqual(names, [
    'list_halls',
    'list_topics',
    'get_founder_tiers',
    'get_sparks_leaderboard',
    'list_trophies',
    'list_adventures',
    'get_segmented_leaderboard',
  ]);

  for (const tool of MCP_TOOLS) {
    assert.equal(typeof tool.title, 'string');
    assert.ok(tool.title.trim().length > 0, `Missing top-level title for ${tool.name}`);
    assert.equal(tool.title, tool.annotations.title, `title mismatch for ${tool.name}`);
    assert.equal(typeof tool.annotations.title, 'string');
    assert.ok(tool.annotations.title.trim().length > 0, `Missing annotations.title for ${tool.name}`);
    const { title: _title, ...hintFlags } = tool.annotations;
    assert.deepEqual(hintFlags, EXPECTED_ANNOTATIONS, `Unexpected annotations for ${tool.name}`);
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.inputSchema.additionalProperties, false);
  }
});

test('POST /mcp tools/list includes annotations on every returned tool', async () => {
  const response = await handleMcpPost(
    new Request('https://community.coloradostartups.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'mcp-tools-1', method: 'tools/list' }),
    }),
    { SITE_URL: 'https://community.coloradostartups.org' }
  );

  assert.equal(response.status, 200);
  const payload = (await response.json()) as {
    jsonrpc: string;
    id: string;
    result: {
      tools: Array<{ name: string; title?: string; annotations: typeof EXPECTED_ANNOTATIONS & { title?: string } }>;
    };
  };
  assert.equal(payload.jsonrpc, '2.0');
  assert.equal(payload.id, 'mcp-tools-1');
  assert.equal(payload.result.tools.length, 7);
  for (const tool of payload.result.tools) {
    assert.equal(typeof tool.title, 'string');
    assert.ok((tool.title ?? '').trim().length > 0);
    assert.equal(tool.title, tool.annotations.title);
    assert.equal(typeof tool.annotations.title, 'string');
    assert.ok((tool.annotations.title ?? '').trim().length > 0);
    const { title: _title, ...hintFlags } = tool.annotations;
    assert.deepEqual(hintFlags, EXPECTED_ANNOTATIONS);
  }
});

test('POST /mcp validates arguments strictly on list_trophies, list_adventures, and get_segmented_leaderboard', async () => {
  const env = { SITE_URL: 'https://community.coloradostartups.org' };

  const trophiesRes = await handleMcpPost(
    new Request('https://community.coloradostartups.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 't1',
        method: 'tools/call',
        params: { name: 'list_trophies', arguments: {} },
      }),
    }),
    env
  );
  assert.equal(trophiesRes.status, 200);
  const trophiesPayload = (await trophiesRes.json()) as {
    result: { content: Array<{ text: string }> };
  };
  const trophiesData = JSON.parse(trophiesPayload.result.content[0].text) as {
    catalog: Array<{ slug: string }>;
    privacy: { public_financial_figures: boolean };
  };
  assert.equal(trophiesData.catalog.length, 8);
  assert.equal(trophiesData.privacy.public_financial_figures, false);

  const adventuresRes = await handleMcpPost(
    new Request('https://community.coloradostartups.org/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'a1',
        method: 'tools/call',
        params: { name: 'list_adventures', arguments: { kind: 'raid' } },
      }),
    }),
    env
  );
  const adventuresPayload = (await adventuresRes.json()) as {
    result: { content: Array<{ text: string }> };
  };
  const adventuresData = JSON.parse(adventuresPayload.result.content[0].text) as {
    adventures: Array<{ slug: string; kind: string }>;
  };
  assert.equal(adventuresData.adventures.length, 1);
  assert.equal(adventuresData.adventures[0].slug, 'monthly-summit-raid');

  const invalidCalls = [
    { name: 'list_trophies', arguments: { unexpected: 1 } },
    { name: 'list_trophies', arguments: { handle: 'bad handle!' } },
    { name: 'list_adventures', arguments: { kind: 'invalid_kind' } },
    { name: 'list_adventures', arguments: { include_open_quests: 'yes' } },
    { name: 'get_segmented_leaderboard', arguments: { segment: 'region:invalid-place' } },
    { name: 'get_segmented_leaderboard', arguments: { window_days: 30.5 } },
    { name: 'get_segmented_leaderboard', arguments: { limit: 500 } },
  ];

  for (const params of invalidCalls) {
    const res = await handleMcpPost(
      new Request('https://community.coloradostartups.org/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'bad', method: 'tools/call', params }),
      }),
      env
    );
    const body = (await res.json()) as { error?: { code: number } };
    assert.equal(body.error?.code, -32602, `Expected -32602 for ${JSON.stringify(params)}`);
  }
});

test('buildMcpCard advertises MCP, agent-card, and server-card URLs without bare protected-resource field while keeping public_financial_figures false', () => {
  const card = buildMcpCard({ SITE_URL: 'https://guild.example.org/' }) as Record<string, unknown>;
  assert.equal(card.mcp_endpoint, 'https://guild.example.org/mcp');
  assert.equal(card.agent_card_url, `https://guild.example.org${AGENT_CARD_PATH}`);
  assert.equal(card.server_card_url, 'https://guild.example.org/mcp/server-card');
  assert.equal(Object.hasOwn(card, 'oauth_protected_resource'), false);
  const privacy = card.privacy as { public_financial_figures: boolean };
  assert.equal(privacy.public_financial_figures, false);
});

test('GET/HEAD/OPTIONS/POST/304 on /.well-known/agent-card.json serve A2A v1.0 card with optional PQ federation', async () => {
  const standaloneEnv = { SITE_URL: 'https://guild.coloradostartups.org' };
  const url = `https://guild.coloradostartups.org${AGENT_CARD_PATH}`;

  const getRes = await handleRequest(new Request(url), standaloneEnv);
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers.get('content-type'), AGENT_CARD_MEDIA_TYPE);
  assert.equal(getRes.headers.get('access-control-allow-origin'), '*');
  assert.equal(getRes.headers.get('x-content-type-options'), 'nosniff');
  const etag = getRes.headers.get('etag');
  assert.ok(etag && etag.startsWith('"sc-'));

  const text = await getRes.text();
  assert.equal(text.includes('\u2014'), false);
  assert.equal(text.includes('private_metric_usd'), false);
  const card = JSON.parse(text) as Record<string, unknown>;
  assert.equal(card.schemaVersion, 'a2a/1.0');
  assert.equal(card.slug, 'guildalf');
  assert.equal(card.mcpUrl, 'https://guild.coloradostartups.org/mcp');
  assert.equal(card.serverCardUrl, 'https://guild.coloradostartups.org/mcp/server-card');
  assert.equal(card.avatarUrl, 'https://guild.coloradostartups.org/assets/keeper.png');
  const skills = card.skills as Array<{ id: string }>;
  assert.equal(skills.length, MCP_TOOLS.length);
  assert.deepEqual(skills.map((s) => s.id), MCP_TOOLS.map((t) => t.name));
  const caps = card.capabilities as Record<string, unknown>;
  assert.equal(caps.humanApprovalGate, true);
  assert.equal(caps.pqFederation, undefined);
  assert.equal(Object.hasOwn(card, 'federation'), false);

  const notMod = await handleRequest(
    new Request(url, { headers: { 'if-none-match': etag } }),
    standaloneEnv
  );
  assert.equal(notMod.status, 304);

  const headRes = await handleRequest(new Request(url, { method: 'HEAD' }), standaloneEnv);
  assert.equal(headRes.status, 200);
  assert.equal(await headRes.text(), '');

  const optRes = await handleRequest(new Request(url, { method: 'OPTIONS' }), standaloneEnv);
  assert.equal(optRes.status, 204);
  assert.equal(optRes.headers.get('access-control-allow-origin'), '*');

  const postRes = await handleRequest(new Request(url, { method: 'POST' }), standaloneEnv);
  assert.equal(postRes.status, 405);

  const fedEnv = {
    SITE_URL: 'https://guild.coloradostartups.org',
    WEBSEIDON_SSO_ISSUER: 'https://coloradostartups.org',
    WEBSEIDON_SSO_AUDIENCE: 'guildalf',
  };
  const fedRes = await handleRequest(new Request(url), fedEnv);
  assert.equal(fedRes.status, 200);
  const fedCard = (await fedRes.json()) as {
    capabilities: { pqFederation?: boolean };
    federation?: { issuer: string; jwksUrl: string; audience: string; signingAlgorithms: string[] };
  };
  assert.equal(fedCard.capabilities.pqFederation, true);
  assert.equal(fedCard.federation?.issuer, 'https://coloradostartups.org');
  assert.equal(fedCard.federation?.jwksUrl, 'https://coloradostartups.org/.well-known/jwks.json');
  assert.equal(fedCard.federation?.audience, 'guildalf');
  assert.deepEqual(fedCard.federation?.signingAlgorithms, ['ML-DSA-65']);

  // Loopback HTTP SITE_URL falls back safely to DEFAULT_SITE_URL instead of throwing.
  const localCard = buildGuildalfAgentCard({ SITE_URL: 'http://127.0.0.1:8787' });
  assert.equal(localCard.mcpUrl, 'https://guild.example.org/mcp');
});

test('GET/HEAD/OPTIONS/POST/304 on /mcp/server-card and /mcp/guildalf/server-card serve SEP-2127 cards and 404 unknown targets', async () => {
  const env = { SITE_URL: 'https://guild.coloradostartups.org' };
  for (const path of ['/mcp/server-card', '/mcp/guildalf/server-card']) {
    const url = `https://guild.coloradostartups.org${path}`;
    const getRes = await handleRequest(new Request(url), env);
    assert.equal(getRes.status, 200, path);
    assert.equal(getRes.headers.get('content-type'), SERVER_CARD_MEDIA_TYPE);
    assert.equal(getRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(getRes.headers.get('x-content-type-options'), 'nosniff');
    const etag = getRes.headers.get('etag');
    assert.ok(etag && etag.startsWith('"sc-'));

    const card = (await getRes.json()) as {
      $schema: string;
      name: string;
      remotes: Array<{ type: string; url: string }>;
      agentCardUrl: string;
    };
    assert.equal(card.$schema, SERVER_CARD_SCHEMA);
    assert.equal(card.name, 'io.github.Colorado-Startups/guildalf');
    assert.deepEqual(card.remotes, [
      { type: 'streamable-http', url: 'https://guild.coloradostartups.org/mcp' },
    ]);
    assert.equal(card.agentCardUrl, `https://guild.coloradostartups.org${AGENT_CARD_PATH}`);

    const notMod = await handleRequest(new Request(url, { headers: { 'if-none-match': etag } }), env);
    assert.equal(notMod.status, 304);

    const headRes = await handleRequest(new Request(url, { method: 'HEAD' }), env);
    assert.equal(headRes.status, 200);
    assert.equal(await headRes.text(), '');

    const optRes = await handleRequest(new Request(url, { method: 'OPTIONS' }), env);
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('access-control-allow-origin'), '*');

    const postRes = await handleRequest(new Request(url, { method: 'POST' }), env);
    assert.equal(postRes.status, 405);
  }

  const unknownRes = await handleRequest(
    new Request('https://guild.coloradostartups.org/mcp/unknown/server-card'),
    env
  );
  assert.equal(unknownRes.status, 404);

  // Loopback HTTP SITE_URL falls back cleanly on server card builder too.
  const localServerCard = buildGuildalfServerCard({ SITE_URL: 'http://localhost:8787' });
  assert.equal(localServerCard.remotes[0].url, 'https://guild.example.org/mcp');
});

test('GET /mcp aligns agent_card_url and server_card_url with HTTPS request origin when SITE_URL is unset', async () => {
  const previewOrigin = 'https://guild-preview.example.org';
  const mcpRes = await handleRequest(new Request(`${previewOrigin}/mcp`), {});
  assert.equal(mcpRes.status, 200);
  const mcpCard = (await mcpRes.json()) as {
    agent_card_url: string;
    server_card_url: string;
  };
  assert.equal(mcpCard.agent_card_url, `${previewOrigin}${AGENT_CARD_PATH}`);
  assert.equal(mcpCard.server_card_url, `${previewOrigin}/mcp/server-card`);

  const serverCardRes = await handleRequest(new Request(mcpCard.server_card_url), {});
  assert.equal(serverCardRes.status, 200);
  const serverCard = (await serverCardRes.json()) as { agentCardUrl: string; remotes: Array<{ url: string }> };
  assert.equal(serverCard.agentCardUrl, mcpCard.agent_card_url);
  assert.equal(serverCard.remotes[0].url, `${previewOrigin}/mcp`);
});

test('GET and HEAD on removed bare protected resource paths return 404', async () => {
  const env = {
    SITE_URL: 'https://guild.example.org',
    COMMUNITY_NAME: 'Colorado Startups',
  };
  const basePath = `/.well-known/${['oauth', 'protected', 'resource'].join('-')}`;

  for (const path of [basePath, `${basePath}/mcp`]) {
    const getRes = await handleRequest(new Request(`https://guild.example.org${path}`), env);
    assert.equal(getRes.status, 404, `Expected 404 on GET ${path}`);

    const headRes = await handleRequest(new Request(`https://guild.example.org${path}`, { method: 'HEAD' }), env);
    assert.equal(headRes.status, 404, `Expected 404 on HEAD ${path}`);

    const postRes = await handleRequest(new Request(`https://guild.example.org${path}`, { method: 'POST' }), env);
    assert.equal(postRes.status, 404, `Expected 404 on POST ${path}`);
  }
});
