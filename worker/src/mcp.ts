// SPDX-License-Identifier: Apache-2.0
// Guildalf Streamable HTTP MCP discovery (GET /mcp) and JSON-RPC 2.0 handler (POST /mcp).

import {
  AGENT_CARD_MEDIA_TYPE,
  AGENT_CARD_PATH,
  DEFAULT_PROTOCOL_VERSION,
  DUAL_SPEC_PROTOCOL_VERSIONS,
  LATEST_PROTOCOL_VERSION,
  SERVER_CARD_MEDIA_TYPE,
  SERVER_CARD_SCHEMA,
  SUPPORTED_PROTOCOL_VERSIONS,
  buildAgentCard,
  buildServerCard,
  createAgentCardHandler,
  createServerCardHandler,
  type AgentCardDocument,
  type AgentCardInput,
  type CardFederationInput,
  type ServerCardDocument,
  type ServerCardInput,
} from '@colorado-startups/character-kit/worker';
import {
  ALLOWED_AI_CLIENTS,
  ANTI_GAMING,
  CANONICAL_REGIONS,
  CANONICAL_TIERS,
  CO_BRAND_LINE,
  DEFAULT_SITE_URL,
  KARMA_WEIGHTS,
  REGION_SPECS,
  SERVICE_VERSION,
  readBoundedText,
} from './domain.ts';

export {
  AGENT_CARD_MEDIA_TYPE,
  AGENT_CARD_PATH,
  SERVER_CARD_MEDIA_TYPE,
  SERVER_CARD_SCHEMA,
};
import { listHalls, listSparksLeaderboard, listTopics, type WorkerEnv } from './db.ts';
import {
  ADVENTURE_KINDS,
  TROPHY_CATALOG,
  getMemberTrophies,
  listAdventures,
  listBounties,
  listSegmentedLeaderboard,
  parseLeaderboardSegment,
  type AdventureKind,
} from './gamification.ts';

const READ_ONLY_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const TOOL_TITLE_LIST = {
  list_halls: 'List Community Halls',
  list_topics: 'List Hall Topics',
  get_founder_tiers: 'Get Founder Tiers',
  get_sparks_leaderboard: 'Get Sparks Leaderboard',
  list_trophies: 'List Guild Trophies',
  list_adventures: 'List Guild Adventures',
  get_segmented_leaderboard: 'Get Segmented Leaderboard',
} as const;

function readOnlyAnnotations(title: string) {
  return {
    title,
    ...READ_ONLY_TOOL_ANNOTATIONS,
  } as const;
}

export const MCP_TOOLS = [
  {
    name: 'list_halls',
    title: TOOL_TITLE_LIST.list_halls,
    description: 'List Guildalf community halls across Level 0 to Level 5 founder tiers, 7 Colorado regions, and general guild halls.',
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
    annotations: readOnlyAnnotations(TOOL_TITLE_LIST.list_halls),
  },
  {
    name: 'list_topics',
    title: TOOL_TITLE_LIST.list_topics,
    description: 'Read recent topics in Guildalf, optionally scoped to a specific hall slug.',
    inputSchema: {
      type: 'object',
      properties: {
        hall_slug: { type: 'string', description: 'Optional hall slug (e.g. l0-trailhead, photon-mountain).' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum topics to return (default 20).' },
      },
      additionalProperties: false,
    },
    annotations: readOnlyAnnotations(TOOL_TITLE_LIST.list_topics),
  },
  {
    name: 'get_founder_tiers',
    title: TOOL_TITLE_LIST.get_founder_tiers,
    description: 'Return the canonical Decision 131 Level 0 to Level 5 mountain progression ladder, dual tracks, and private-dollar policy.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: readOnlyAnnotations(TOOL_TITLE_LIST.get_founder_tiers),
  },
  {
    name: 'get_sparks_leaderboard',
    title: TOOL_TITLE_LIST.get_sparks_leaderboard,
    description: 'Return rolling 30-day and quarterly Sparks Karma standings for opted-in members (zero financial figures).',
    inputSchema: {
      type: 'object',
      properties: {
        window_days: { type: 'integer', minimum: 7, maximum: 90, description: 'Rolling window in days (default 30).' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max members to return (default 25).' },
      },
      additionalProperties: false,
    },
    annotations: readOnlyAnnotations(TOOL_TITLE_LIST.get_sparks_leaderboard),
  },
  {
    name: 'list_trophies',
    title: TOOL_TITLE_LIST.list_trophies,
    description: 'List the 8 canonical Guildalf trophies with Renown values and optional member trophy and streak status.',
    inputSchema: {
      type: 'object',
      properties: {
        handle: {
          type: 'string',
          description: 'Optional member handle to inspect earned trophies, total Renown, and streak status.',
        },
      },
      additionalProperties: false,
    },
    annotations: readOnlyAnnotations(TOOL_TITLE_LIST.list_trophies),
  },
  {
    name: 'list_adventures',
    title: TOOL_TITLE_LIST.list_adventures,
    description: 'List Summit Raids, Weekly Bounties, onboarding quests, and regional rallies with progress and bounty Sparks.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['onboarding', 'bounty', 'raid', 'cup', 'rally'],
          description: 'Optional adventure kind filter.',
        },
        handle: {
          type: 'string',
          description: 'Optional member handle to attach personal adventure progress.',
        },
        include_open_quests: {
          type: 'boolean',
          description: 'Include unclaimed Quest Board topics alongside adventures (default false).',
        },
      },
      additionalProperties: false,
    },
    annotations: readOnlyAnnotations(TOOL_TITLE_LIST.list_adventures),
  },
  {
    name: 'get_segmented_leaderboard',
    title: TOOL_TITLE_LIST.get_segmented_leaderboard,
    description: 'Return segmented Sparks Karma and Renown standings (overall, newcomers, mentors, builders, or region:<id>) with AI disclosure and zero dollar metrics.',
    inputSchema: {
      type: 'object',
      properties: {
        segment: {
          type: 'string',
          description: 'Segment: overall, newcomers, mentors, builders, or region:<region_id>.',
        },
        window_days: {
          type: 'integer',
          minimum: 7,
          maximum: 90,
          description: 'Rolling window in days (default 30).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Max members to return (default 25).',
        },
      },
      additionalProperties: false,
    },
    annotations: readOnlyAnnotations(TOOL_TITLE_LIST.get_segmented_leaderboard),
  },
] as const;

const MAX_CARD_HANDLER_CACHE = 32;
const agentCardHandlerCache = new Map<string, ReturnType<typeof createAgentCardHandler>>();
const serverCardHandlerCache = new Map<string, ReturnType<typeof createServerCardHandler>>();

function setBoundedCache<K, V>(cache: Map<K, V>, key: K, value: V): void {
  if (cache.size >= MAX_CARD_HANDLER_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function resolveCardSiteOrigin(env: WorkerEnv, requestUrl?: string): string {
  const configured = env.SITE_URL?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      const isLoopbackHttp =
        parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
      if (isLoopbackHttp) {
        return DEFAULT_SITE_URL;
      }
      return configured.replace(/\/+$/, '');
    } catch {
      return configured.replace(/\/+$/, '');
    }
  }
  if (requestUrl) {
    try {
      const parsed = new URL(requestUrl);
      if (parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall through to DEFAULT_SITE_URL.
    }
  }
  return DEFAULT_SITE_URL;
}

function buildOptionalFederationMetadata(env: WorkerEnv): CardFederationInput | undefined {
  const rawIssuer = env.WEBSEIDON_SSO_ISSUER?.trim();
  if (!rawIssuer) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(rawIssuer);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'https:') {
    return undefined;
  }
  const jwksUrl = env.WEBSEIDON_SSO_JWKS_URL?.trim() || `${parsed.origin}/.well-known/jwks.json`;
  const audience = env.WEBSEIDON_SSO_AUDIENCE?.trim() || 'guildalf';
  return {
    issuer: parsed.origin,
    jwksUrl,
    audience,
    signingAlgorithms: ['ML-DSA-65'],
  };
}

function buildGuildalfAgentCardInput(env: WorkerEnv, requestUrl?: string): AgentCardInput {
  const siteOrigin = resolveCardSiteOrigin(env, requestUrl);
  const federation = buildOptionalFederationMetadata(env);
  return {
    slug: 'guildalf',
    name: 'Guildalf',
    role: 'Community Hall Keeper (AI Hero Agent)',
    description:
      'Guildalf (Hero Agent): open-source community steward for founder halls, Level 0 to Level 5 progression tiers, quests, trophies, and 30-day Sparks.',
    version: SERVICE_VERSION,
    a2aUrl: `${siteOrigin}/mcp`,
    mcpUrl: `${siteOrigin}/mcp`,
    avatarUrl: `${siteOrigin}/assets/keeper.png`,
    protocolBinding: 'JSONRPC',
    serverCardUrl: `${siteOrigin}/mcp/server-card`,
    authSchemes: ['oauth2'],
    mcpApps: false,
    skills: MCP_TOOLS.map((tool) => ({
      id: tool.name,
      name: tool.annotations.title,
      description: tool.description,
      tags: ['mcp', 'read-only', 'community'],
    })),
    ...(federation ? { federation } : {}),
  };
}

function buildGuildalfServerCardInput(env: WorkerEnv, requestUrl?: string): ServerCardInput {
  const siteOrigin = resolveCardSiteOrigin(env, requestUrl);
  const federation = buildOptionalFederationMetadata(env);
  return {
    name: 'io.github.Colorado-Startups/guildalf',
    title: 'Guildalf',
    description:
      'Guildalf (Hero Agent): founder halls, Level 0 to Level 5 tiers, quests, trophies, and 30-day Sparks over MCP.',
    version: SERVICE_VERSION,
    remoteUrl: `${siteOrigin}/mcp`,
    agentCardUrl: `${siteOrigin}${AGENT_CARD_PATH}`,
    ...(federation ? { federation } : {}),
  };
}

function cardCacheKey(env: WorkerEnv, requestUrl?: string): string {
  const siteOrigin = resolveCardSiteOrigin(env, requestUrl);
  const fed = buildOptionalFederationMetadata(env);
  return `${siteOrigin}|${fed ? `${fed.issuer}|${fed.jwksUrl}|${fed.audience}` : 'standalone'}`;
}

export function buildGuildalfAgentCard(env: WorkerEnv, requestUrl?: string): AgentCardDocument {
  return buildAgentCard(buildGuildalfAgentCardInput(env, requestUrl));
}

export function buildGuildalfServerCard(env: WorkerEnv, requestUrl?: string): ServerCardDocument {
  return buildServerCard(buildGuildalfServerCardInput(env, requestUrl));
}

export async function handleAgentCardRequest(
  request: Request,
  env: WorkerEnv
): Promise<Response | null> {
  const key = cardCacheKey(env, request.url);
  let handler = agentCardHandlerCache.get(key);
  if (!handler) {
    handler = createAgentCardHandler(buildGuildalfAgentCardInput(env, request.url));
    setBoundedCache(agentCardHandlerCache, key, handler);
  }
  return await handler(request, {});
}

export async function handleServerCardRequest(
  request: Request,
  env: WorkerEnv
): Promise<Response | null> {
  const key = cardCacheKey(env, request.url);
  let handler = serverCardHandlerCache.get(key);
  if (!handler) {
    const serverCardInput = buildGuildalfServerCardInput(env, request.url);
    handler = createServerCardHandler({
      default: serverCardInput,
      guildalf: serverCardInput,
    });
    setBoundedCache(serverCardHandlerCache, key, handler);
  }
  return await handler(request, {});
}

export function buildMcpCard(env: WorkerEnv, requestUrl?: string): Record<string, unknown> {
  const siteUrl = (env.SITE_URL || 'https://community.coloradostartups.org').replace(/\/+$/, '');
  const cardOrigin = resolveCardSiteOrigin(env, requestUrl);
  return {
    service: 'guildalf',
    version: SERVICE_VERSION,
    community: env.COMMUNITY_NAME || 'Colorado Startups',
    mcp_protocol_version: (DUAL_SPEC_PROTOCOL_VERSIONS as readonly string[]).includes(env.MCP_PROTOCOL_VERSION || '')
      ? env.MCP_PROTOCOL_VERSION
      : LATEST_PROTOCOL_VERSION,
    supported_protocol_versions: [...DUAL_SPEC_PROTOCOL_VERSIONS],
    mcp_endpoint: `${siteUrl}/mcp`,
    agent_card_url: `${cardOrigin}${AGENT_CARD_PATH}`,
    server_card_url: `${cardOrigin}/mcp/server-card`,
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
    ai_disclosure: 'Guildalf stewards are explicitly labeled as AI-powered Hero Agents wherever they appear.',
  };
}

function rpcOk(id: unknown, result: unknown, extraHeaders?: Readonly<Record<string, string>>): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? null, result }), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders },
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

const HANDLE_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/;

function hasOnlyAllowedKeys(obj: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(obj).every((key) => allowedSet.has(key));
}

function validateOptionalHandle(raw: unknown): { ok: true; handle?: string } | { ok: false } {
  if (raw === undefined) return { ok: true };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  if (!HANDLE_RE.test(trimmed)) return { ok: false };
  return { ok: true, handle: trimmed };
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

  if (method === 'server/discover') {
    return rpcOk(
      id,
      {
        protocolVersion: LATEST_PROTOCOL_VERSION,
        supportedVersions: [...DUAL_SPEC_PROTOCOL_VERSIONS],
        supportedProtocolVersions: [...DUAL_SPEC_PROTOCOL_VERSIONS],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'guildalf', version: SERVICE_VERSION },
        _meta: { 'io.modelcontextprotocol/protocolVersion': LATEST_PROTOCOL_VERSION },
      },
      { 'MCP-Protocol-Version': LATEST_PROTOCOL_VERSION }
    );
  }

  if (method === 'initialize') {
    const reqParams = isPlainObject(parsed.params) ? parsed.params : {};
    const requested = typeof reqParams.protocolVersion === 'string' ? reqParams.protocolVersion : '';
    const envFallback = env.MCP_PROTOCOL_VERSION && SUPPORTED_PROTOCOL_VERSIONS.includes(env.MCP_PROTOCOL_VERSION as typeof SUPPORTED_PROTOCOL_VERSIONS[number])
      ? env.MCP_PROTOCOL_VERSION
      : DEFAULT_PROTOCOL_VERSION;
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested as typeof SUPPORTED_PROTOCOL_VERSIONS[number])
      ? requested
      : envFallback;
    return rpcOk(
      id,
      {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'guildalf', version: SERVICE_VERSION },
      },
      { 'MCP-Protocol-Version': protocolVersion }
    );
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

    if (toolName === 'list_trophies') {
      if (!hasOnlyAllowedKeys(args, ['handle'])) {
        return rpcError(id, -32602, 'Unexpected arguments for list_trophies');
      }
      const handleCheck = validateOptionalHandle(args.handle);
      if (!handleCheck.ok) {
        return rpcError(id, -32602, 'Invalid member handle');
      }
      const member = handleCheck.handle ? await getMemberTrophies(env, handleCheck.handle) : null;
      return rpcOk(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              catalog: TROPHY_CATALOG,
              handle: handleCheck.handle ?? null,
              found: handleCheck.handle ? Boolean(member) : null,
              member,
              privacy: { public_financial_figures: false },
            }),
          },
        ],
      });
    }

    if (toolName === 'list_adventures') {
      if (!hasOnlyAllowedKeys(args, ['kind', 'handle', 'include_open_quests'])) {
        return rpcError(id, -32602, 'Unexpected arguments for list_adventures');
      }
      let kind: AdventureKind | undefined;
      if (args.kind !== undefined) {
        if (typeof args.kind !== 'string' || !ADVENTURE_KINDS.includes(args.kind as AdventureKind)) {
          return rpcError(id, -32602, 'Invalid adventure kind filter');
        }
        kind = args.kind as AdventureKind;
      }
      const handleCheck = validateOptionalHandle(args.handle);
      if (!handleCheck.ok) {
        return rpcError(id, -32602, 'Invalid member handle');
      }
      if (args.include_open_quests !== undefined && typeof args.include_open_quests !== 'boolean') {
        return rpcError(id, -32602, 'Invalid include_open_quests flag');
      }
      const includeOpenQuests = args.include_open_quests === true;
      const adventures = await listAdventures(env, handleCheck.handle, kind);
      const openQuests = includeOpenQuests
        ? (await listBounties(env, handleCheck.handle)).openQuests
        : undefined;
      return rpcOk(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              adventures,
              ...(openQuests !== undefined ? { openQuests } : {}),
              privacy: { public_financial_figures: false },
            }),
          },
        ],
      });
    }

    if (toolName === 'get_segmented_leaderboard') {
      if (!hasOnlyAllowedKeys(args, ['segment', 'window_days', 'limit'])) {
        return rpcError(id, -32602, 'Unexpected arguments for get_segmented_leaderboard');
      }
      if (args.segment !== undefined && typeof args.segment !== 'string') {
        return rpcError(id, -32602, 'Invalid leaderboard segment');
      }
      const parsedSegment = parseLeaderboardSegment(
        typeof args.segment === 'string' ? args.segment : 'overall'
      );
      if (!parsedSegment.ok) {
        return rpcError(id, -32602, 'Invalid leaderboard segment');
      }
      let windowDays = 30;
      if (args.window_days !== undefined) {
        if (
          typeof args.window_days !== 'number' ||
          !Number.isInteger(args.window_days) ||
          args.window_days < 7 ||
          args.window_days > 90
        ) {
          return rpcError(id, -32602, 'Invalid window_days');
        }
        windowDays = args.window_days;
      }
      let limit = 25;
      if (args.limit !== undefined) {
        if (
          typeof args.limit !== 'number' ||
          !Number.isInteger(args.limit) ||
          args.limit < 1 ||
          args.limit > 100
        ) {
          return rpcError(id, -32602, 'Invalid limit');
        }
        limit = args.limit;
      }
      const leaderboard = await listSegmentedLeaderboard(env, {
        segment: parsedSegment.segment,
        windowDays,
        limit,
      });
      return rpcOk(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              segment: parsedSegment.segment,
              windowDays,
              limit,
              leaderboard,
              weights: KARMA_WEIGHTS,
              privacy: { public_financial_figures: false },
            }),
          },
        ],
      });
    }

    return rpcError(id, -32602, `Unknown tool: ${toolName}`);
  }

  return rpcError(id, -32601, `Method not found: ${method}`);
}
