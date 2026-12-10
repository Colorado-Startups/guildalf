// SPDX-License-Identifier: Apache-2.0
// Communitas Cloudflare Worker bridge:
// - GET  /health           : liveness check
// - GET  /mcp              : official Discourse MCP metadata card
// - POST /webhooks/github  : verified GitHub merged-PR -> +25 Sparks Karma
// - POST /webhooks/events  : verified Luma/Events check-in -> +20 Sparks Karma

import { timingSafeEqual } from 'node:crypto';

export interface WorkerEnv {
  COMMUNITY_NAME?: string;
  DISCOURSE_BASE_URL?: string;
  MCP_PROTOCOL_VERSION?: string;
  GITHUB_WEBHOOK_SECRET?: string;
  EVENTS_WEBHOOK_SECRET?: string;
  DISCOURSE_API_KEY?: string;
  DISCOURSE_API_USERNAME?: string;
}

const MAX_BODY_BYTES = 256 * 1024;
const SERVICE_VERSION = '0.1.0';

export const CANONICAL_REGIONS = [
  'aero-plateau',
  'fusion-canyon',
  'genome-basin',
  'photon-mountain',
  'space-peak',
  'therma-mesa',
] as const;

export const CANONICAL_TIERS = [
  { code: 'L0', name: 'Trailhead' },
  { code: 'L1', name: 'Basecamp' },
  { code: 'L2', name: 'Timberline' },
  { code: 'L3', name: 'Ridgeline' },
  { code: 'L4', name: 'Summit' },
  { code: 'L5', name: '14er' },
] as const;

export const KARMA_WEIGHTS = {
  accepted_solution: 15,
  peer_kudos: 10,
  region_event: 20,
  merged_oss_pr: 25,
  welcome_newcomer: 5,
} as const;

export const ALLOWED_AI_CLIENTS = [
  'gemini',
  'claude',
  'm365_copilot',
  'antigravity',
  'opencode',
  'goose',
  'zed',
] as const;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function signHmacSha256(secret: string, body: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  return `sha256=${bytesToHex(new Uint8Array(sig))}`;
}

export async function verifyHmacSha256(secret: string | undefined, body: string, providedHeader: string | null): Promise<boolean> {
  if (!secret || !providedHeader) return false;
  const expected = await signHmacSha256(secret, body);
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(providedHeader)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  return timingSafeEqual(new Uint8Array(providedHash), new Uint8Array(expectedHash));
}

async function readBoundedText(request: Request): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const contentLength = request.headers.get('content-length');
  if (contentLength && Number.parseInt(contentLength, 10) > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: 'payload_too_large' };
  }
  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: 'payload_too_large' };
  }
  return { ok: true, text: new TextDecoder().decode(buffer) };
}

interface ScoreEventDispatch {
  discourseUserId?: number;
  discourseUsername: string;
  points: number;
  eventType: keyof typeof KARMA_WEIGHTS;
  description: string;
  date: string;
}

async function dispatchDiscourseScoreEvent(
  env: WorkerEnv,
  event: ScoreEventDispatch,
  fetchImpl: typeof fetch
): Promise<{ ok: boolean; status: number; endpoint: string }> {
  const baseUrl = (env.DISCOURSE_BASE_URL || '').replace(/\/+$/, '');
  if (!baseUrl) {
    throw new Error('DISCOURSE_BASE_URL is not configured');
  }
  const apiKey = env.DISCOURSE_API_KEY || '';
  const apiUsername = env.DISCOURSE_API_USERNAME || 'system';
  if (!apiKey) {
    throw new Error('DISCOURSE_API_KEY secret is not configured');
  }

  const endpoint = `${baseUrl}/gamification/score_events.json`;
  const payload = {
    user_id: event.discourseUserId,
    username: event.discourseUsername,
    date: event.date,
    points: event.points,
    description: `communitas:${event.eventType}:${event.description}`,
  };

  const upstream = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'Api-Key': apiKey,
      'Api-Username': apiUsername,
    },
    body: JSON.stringify(payload),
  });

  return { ok: upstream.ok, status: upstream.status, endpoint };
}

function buildMcpCard(env: WorkerEnv): Record<string, unknown> {
  const baseUrl = (env.DISCOURSE_BASE_URL || 'https://forum.example.org').replace(/\/+$/, '');
  return {
    service: 'communitas-bridge',
    version: SERVICE_VERSION,
    community: env.COMMUNITY_NAME || 'Colorado Startups',
    mcp_protocol_version: env.MCP_PROTOCOL_VERSION || '2025-06-18',
    discourse_mcp_endpoint: `${baseUrl}/mcp`,
    auth: 'user_oauth_or_api_key',
    privacy: {
      public_financial_figures: false,
      exposed_profile_fields: ['tier_code', 'tier_name', 'track', 'region_id', 'sparks_30d'],
    },
    tiers: CANONICAL_TIERS,
    regions: CANONICAL_REGIONS,
    karma: {
      currency: 'Sparks',
      reset_window_days: 30,
      weights: KARMA_WEIGHTS,
    },
    allowed_ai_clients: ALLOWED_AI_CLIENTS,
  };
}

async function handleGitHubWebhook(request: Request, env: WorkerEnv, fetchImpl: typeof fetch): Promise<Response> {
  const bodyResult = await readBoundedText(request);
  if (!bodyResult.ok) {
    return jsonResponse({ error: bodyResult.error }, bodyResult.status);
  }

  const valid = await verifyHmacSha256(
    env.GITHUB_WEBHOOK_SECRET,
    bodyResult.text,
    request.headers.get('x-hub-signature-256')
  );
  if (!valid) {
    return jsonResponse({ error: 'invalid_signature' }, 401);
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(bodyResult.text) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'invalid_json' }, 400);
  }

  const eventName = request.headers.get('x-github-event') || 'pull_request';
  const action = payload.action;
  const pr = payload.pull_request as Record<string, unknown> | undefined;
  if (eventName !== 'pull_request' || action !== 'closed' || pr?.merged !== true) {
    return jsonResponse({ status: 'skipped', reason: 'not_a_merged_pr' }, 202);
  }

  const user = pr.user as Record<string, unknown> | undefined;
  const repo = payload.repository as Record<string, unknown> | undefined;
  const login = typeof user?.login === 'string' ? user.login : '';
  const prNumber = typeof pr.number === 'number' ? pr.number : 0;
  const repoFullName = typeof repo?.full_name === 'string' ? repo.full_name : 'unknown/repo';

  if (!login) {
    return jsonResponse({ error: 'missing_pr_author' }, 400);
  }

  const today = new Date().toISOString().slice(0, 10);
  const dispatch = await dispatchDiscourseScoreEvent(
    env,
    {
      discourseUsername: login,
      points: KARMA_WEIGHTS.merged_oss_pr,
      eventType: 'merged_oss_pr',
      description: `${repoFullName}#${prNumber}`,
      date: today,
    },
    fetchImpl
  );

  if (!dispatch.ok) {
    return jsonResponse({ error: 'discourse_upstream_error', upstream_status: dispatch.status }, 502);
  }

  console.log(
    JSON.stringify({
      message: 'awarded_merged_pr_karma',
      username: login,
      repo: repoFullName,
      pr: prNumber,
      points: KARMA_WEIGHTS.merged_oss_pr,
    })
  );

  return jsonResponse({
    status: 'awarded',
    event_type: 'merged_oss_pr',
    username: login,
    points: KARMA_WEIGHTS.merged_oss_pr,
  });
}

async function handleEventsWebhook(request: Request, env: WorkerEnv, fetchImpl: typeof fetch): Promise<Response> {
  const bodyResult = await readBoundedText(request);
  if (!bodyResult.ok) {
    return jsonResponse({ error: bodyResult.error }, bodyResult.status);
  }

  const valid = await verifyHmacSha256(
    env.EVENTS_WEBHOOK_SECRET,
    bodyResult.text,
    request.headers.get('x-communitas-signature-256')
  );
  if (!valid) {
    return jsonResponse({ error: 'invalid_signature' }, 401);
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(bodyResult.text) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'invalid_json' }, 400);
  }

  const checkedIn = payload.checked_in === true;
  const username = typeof payload.discourse_username === 'string' ? payload.discourse_username.trim() : '';
  const regionId = typeof payload.region_id === 'string' ? payload.region_id.trim() : '';
  const eventId = typeof payload.event_id === 'string' ? payload.event_id.trim() : '';

  if (!checkedIn) {
    return jsonResponse({ status: 'skipped', reason: 'not_checked_in' }, 202);
  }
  if (!username || !eventId) {
    return jsonResponse({ error: 'missing_required_fields' }, 400);
  }
  if (!(CANONICAL_REGIONS as readonly string[]).includes(regionId)) {
    return jsonResponse({ error: 'unknown_region_id' }, 400);
  }

  const today = new Date().toISOString().slice(0, 10);
  const dispatch = await dispatchDiscourseScoreEvent(
    env,
    {
      discourseUsername: username,
      points: KARMA_WEIGHTS.region_event,
      eventType: 'region_event',
      description: `${regionId}:${eventId}`,
      date: today,
    },
    fetchImpl
  );

  if (!dispatch.ok) {
    return jsonResponse({ error: 'discourse_upstream_error', upstream_status: dispatch.status }, 502);
  }

  console.log(
    JSON.stringify({
      message: 'awarded_region_event_karma',
      username,
      region_id: regionId,
      event_id: eventId,
      points: KARMA_WEIGHTS.region_event,
    })
  );

  return jsonResponse({
    status: 'awarded',
    event_type: 'region_event',
    username,
    region_id: regionId,
    points: KARMA_WEIGHTS.region_event,
  });
}

export async function handleRequest(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<Response> {
  const url = new URL(request.url);
  try {
    if (url.pathname === '/health') {
      if (request.method !== 'GET') return jsonResponse({ error: 'method_not_allowed' }, 405);
      return jsonResponse({
        status: 'ok',
        service: 'communitas-bridge',
        version: SERVICE_VERSION,
        timestamp: new Date().toISOString(),
      });
    }

    if (url.pathname === '/mcp') {
      if (request.method !== 'GET') return jsonResponse({ error: 'method_not_allowed' }, 405);
      return jsonResponse(buildMcpCard(env));
    }

    if (url.pathname === '/webhooks/github') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      return await handleGitHubWebhook(request, env, fetchImpl);
    }

    if (url.pathname === '/webhooks/events') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      return await handleEventsWebhook(request, env, fetchImpl);
    }

    return jsonResponse({ error: 'not_found' }, 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({ message: 'worker_unhandled_error', path: url.pathname, error: message }));
    return jsonResponse({ error: 'internal_server_error' }, 500);
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRequest(request, env, globalThis.fetch);
  },
};
