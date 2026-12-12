// SPDX-License-Identifier: Apache-2.0
// Guildalf Streamable HTTP MCP discovery (GET /mcp) and JSON-RPC 2.0 handler (POST /mcp).

import {
  ALLOWED_AI_CLIENTS,
  ANTI_GAMING,
  CANONICAL_REGIONS,
  CANONICAL_TIERS,
  CO_BRAND_LINE,
  KARMA_WEIGHTS,
  REGION_SPECS,
  SERVICE_VERSION,
  readBoundedText,
} from './domain.ts';
import { listHalls, listSparksLeaderboard, listTopics, type WorkerEnv } from './db.ts';

const READ_ONLY_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export interface ProtectedResourceMetadata {
  resource: string;
  authorization_servers: string[];
  bearer_methods_supported: string[];
  scopes_supported: string[];
  resource_name: string;
  resource_documentation: string;
  resource_policy_uri: string;
  resource_tos_uri: string;
}

export const MCP_TOOLS = [
  {
    name: 'list_halls',
    description: 'List Guildalf community halls across L0-L5 founder tiers, 6 Colorado regions, and general guild halls.',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['level', 'region', 'guild'],
          description: 'Optional hall category filter.',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_TOOL_ANNOTATIONS,
  },
  {
    name: 'list_topics',
    description: 'Read recent topics in Guildalf, optionally scoped to a specific hall slug.',
    inputSchema: {
      type: 'object',
      properties: {
        hall_slug: { type: 'string', description: 'Optional hall slug (e.g. l0-trailhead, photon-mountain).' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum topics to return (default 20).' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_TOOL_ANNOTATIONS,
  },
  {
    name: 'get_founder_tiers',
    description: 'Return the canonical Decision 131 L0-L5 mountain progression ladder, dual tracks, and private-dollar policy.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY_TOOL_ANNOTATIONS,
  },
  {
    name: 'get_sparks_leaderboard',
    description: 'Return rolling 30-day and quarterly Sparks Karma standings for opted-in members (zero financial figures).',
    inputSchema: {
      type: 'object',
      properties: {
        window_days: { type: 'integer', minimum: 7, maximum: 90, description: 'Rolling window in days (default 30).' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max members to return (default 25).' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_TOOL_ANNOTATIONS,
  },
] as const;

export function buildProtectedResourceMetadata(env: WorkerEnv): ProtectedResourceMetadata {
  const siteUrl = (env.SITE_URL || 'https://community.coloradostartups.org').replace(/\/+$/, '');
  const communityName = env.COMMUNITY_NAME || 'Colorado Startups';
  return {
    resource: `${siteUrl}/mcp`,
    authorization_servers: [siteUrl],
    bearer_methods_supported: ['header'],
    scopes_supported: ['guildalf:read', 'halls:read', 'topics:read', 'sparks:read'],
    resource_name: `Guildalf (${communityName})`,
    resource_documentation: `${siteUrl}/mcp`,
    resource_policy_uri: `${siteUrl}/tiers`,
    resource_tos_uri: 'https://github.com/Colorado-Startups/guildalf/blob/main/LICENSE',
  };
}

export function buildMcpCard(env: WorkerEnv): Record<string, unknown> {
  const siteUrl = (env.SITE_URL || 'https://community.coloradostartups.org').replace(/\/+$/, '');
  return {
    service: 'guildalf',
    version: SERVICE_VERSION,
    community: env.COMMUNITY_NAME || 'Colorado Startups',
    mcp_protocol_version: env.MCP_PROTOCOL_VERSION || '2025-06-18',
    mcp_endpoint: `${siteUrl}/mcp`,
    oauth_protected_resource: `${siteUrl}/.well-known/oauth-protected-resource`,
    stack: ['GitHub', 'Cloudflare Workers + D1 + R2 + Email', 'AI Desktop MCP'],
    privacy: {
      public_financial_figures: false,
      exposed_profile_fields: ['handle', 'displayName', 'tierCode', 'tierName', 'track', 'homeRegion', 'sparks30d'],
    },
    tiers: CANONICAL_TIERS,
    regions: CANONICAL_REGIONS,
    co_brand_line: CO_BRAND_LINE,
    karma: {
      currency: 'Sparks',
      reset_window_days: 30,
      quarterly_window_days: 90,
      opt_out_supported: true,
      weights: KARMA_WEIGHTS,
      anti_gaming: ANTI_GAMING,
    },
    tools: MCP_TOOLS.map((t) => t.name),
    allowed_ai_clients: ALLOWED_AI_CLIENTS,
    ai_disclosure: 'Guildalf AI stewards are explicitly labeled as AI agents wherever they appear.',
  };
}

function rpcOk(id: unknown, result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? null, result }), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function rpcError(id: unknown, code: number, message: string, httpStatus = 200): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }), {
    status: httpStatus,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export async function handleMcpPost(request: Request, env: WorkerEnv): Promise<Response> {
  const bodyResult = await readBoundedText(request);
  if (!bodyResult.ok) {
    return rpcError(null, -32600, bodyResult.error, bodyResult.status);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyResult.text);
  } catch {
    return rpcError(null, -32700, 'Parse error', 400);
  }
  if (!isPlainObject(parsed)) {
    return rpcError(null, -32600, 'Invalid Request', 400);
  }

  const id = parsed.id ?? null;
  const method = typeof parsed.method === 'string' ? parsed.method : '';
  if (!method) {
    return rpcError(id, -32600, 'Invalid Request', 400);
  }

  if (method === 'initialize') {
    return rpcOk(id, {
      protocolVersion: env.MCP_PROTOCOL_VERSION || '2025-06-18',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'guildalf', version: SERVICE_VERSION },
    });
  }

  if (method === 'notifications/initialized') {
    return new Response(null, { status: 204 });
  }

  if (method === 'tools/list') {
    return rpcOk(id, { tools: MCP_TOOLS });
  }

  if (method === 'tools/call') {
    if (parsed.params !== undefined && !isPlainObject(parsed.params)) {
      return rpcError(id, -32602, 'Invalid params');
    }
    const params = isPlainObject(parsed.params) ? parsed.params : {};
    const toolName = typeof params.name === 'string' ? params.name : '';
    if (params.arguments !== undefined && !isPlainObject(params.arguments)) {
      return rpcError(id, -32602, 'Invalid tool arguments');
    }
    const args = isPlainObject(params.arguments) ? params.arguments : {};

    if (toolName === 'list_halls') {
      const cat = typeof args.category === 'string' ? args.category : undefined;
      if (cat && !['level', 'region', 'guild'].includes(cat)) {
        return rpcError(id, -32602, 'Invalid hall category filter');
      }
      const halls = await listHalls(env, cat);
      return rpcOk(id, { content: [{ type: 'text', text: JSON.stringify({ halls, coBrand: CO_BRAND_LINE }) }] });
    }

    if (toolName === 'list_topics') {
      const hallSlug = typeof args.hall_slug === 'string' ? args.hall_slug : undefined;
      const limit = typeof args.limit === 'number' ? args.limit : 20;
      const topics = await listTopics(env, { hallSlug, limit });
      return rpcOk(id, { content: [{ type: 'text', text: JSON.stringify({ topics }) }] });
    }

    if (toolName === 'get_founder_tiers') {
      return rpcOk(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              tiers: CANONICAL_TIERS,
              regions: REGION_SPECS,
              privacy: 'Public badges show tier crest and track only. Financial figures stay private.',
            }),
          },
        ],
      });
    }

    if (toolName === 'get_sparks_leaderboard') {
      const windowDays = typeof args.window_days === 'number' ? args.window_days : 30;
      const limit = typeof args.limit === 'number' ? args.limit : 25;
      const leaderboard = await listSparksLeaderboard(env, windowDays, limit);
      return rpcOk(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ windowDays, leaderboard, weights: KARMA_WEIGHTS, antiGaming: ANTI_GAMING }),
          },
        ],
      });
    }

    return rpcError(id, -32602, `Unknown tool: ${toolName}`);
  }

  return rpcError(id, -32601, `Method not found: ${method}`);
}
