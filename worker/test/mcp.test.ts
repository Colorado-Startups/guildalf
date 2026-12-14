// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { handleRequest } from '../src/index.ts';
import {
  MCP_TOOLS,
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
      tools: Array<{ name: string; annotations: typeof EXPECTED_ANNOTATIONS & { title?: string } }>;
    };
  };
  assert.equal(payload.jsonrpc, '2.0');
  assert.equal(payload.id, 'mcp-tools-1');
  assert.equal(payload.result.tools.length, 7);
  for (const tool of payload.result.tools) {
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

test('buildMcpCard advertises MCP endpoint without bare protected-resource field while keeping public_financial_figures false', () => {
  const card = buildMcpCard({ SITE_URL: 'https://guild.example.org/' }) as Record<string, unknown>;
  assert.equal(card.mcp_endpoint, 'https://guild.example.org/mcp');
  assert.equal(Object.hasOwn(card, 'oauth_protected_resource'), false);
  const privacy = card.privacy as { public_financial_figures: boolean };
  assert.equal(privacy.public_financial_figures, false);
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
