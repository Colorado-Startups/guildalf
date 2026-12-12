// SPDX-License-Identifier: Apache-2.0
// Guildalf Cloudflare Worker router (SSR Guild Halls, JSON APIs, /mcp, and HMAC webhooks on D1).

import {
  CANONICAL_REGIONS,
  CANONICAL_TIERS,
  CO_BRAND_LINE,
  KARMA_WEIGHTS,
  REGION_SPECS,
  SERVICE_VERSION,
  readBoundedText,
  verifyHmacSha256,
} from './domain.ts';
import {
  getHallBySlug,
  getOverviewStats,
  getTopicDetail,
  listHalls,
  listSparksLeaderboard,
  listTopics,
  recordSparkEvent,
  type WorkerEnv,
} from './db.ts';
import {
  renderHallPage,
  renderHomePage,
  renderLeaderboardPage,
  renderTiersPage,
  renderTopicPage,
} from './html.ts';
import { buildMcpCard, buildProtectedResourceMetadata, handleMcpPost } from './mcp.ts';

export * from './domain.ts';
export * from './db.ts';
export * from './mcp.ts';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=30',
      'content-security-policy':
        "default-src 'self'; style-src 'unsafe-inline'; script-src https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
    },
  });
}

async function handleGitHubWebhook(request: Request, env: WorkerEnv): Promise<Response> {
  const bodyResult = await readBoundedText(request);
  if (!bodyResult.ok) return jsonResponse({ error: bodyResult.error }, bodyResult.status);

  const valid = await verifyHmacSha256(
    env.GITHUB_WEBHOOK_SECRET,
    bodyResult.text,
    request.headers.get('x-hub-signature-256')
  );
  if (!valid) return jsonResponse({ error: 'invalid_signature' }, 401);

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
  const login = typeof user?.login === 'string' ? user.login.trim() : '';
  const prNumber = typeof pr.number === 'number' ? pr.number : 0;
  const repoFullName = typeof repo?.full_name === 'string' ? repo.full_name : 'unknown/repo';
  if (!login) return jsonResponse({ error: 'missing_pr_author' }, 400);

  const recorded = await recordSparkEvent(env, {
    handle: login,
    eventType: 'merged_oss_pr',
    points: KARMA_WEIGHTS.merged_oss_pr,
    sourceRef: `${repoFullName}#${prNumber}`,
  });

  console.log(
    JSON.stringify({
      message: 'processed_merged_pr_karma',
      handle: login,
      repo: repoFullName,
      pr: prNumber,
      status: recorded.status,
      points: recorded.points,
    })
  );

  return jsonResponse({
    status: recorded.status,
    event_type: 'merged_oss_pr',
    handle: login,
    points: recorded.points,
    storage: env.DB ? 'd1' : 'memory',
  });
}

async function handleEventsWebhook(request: Request, env: WorkerEnv): Promise<Response> {
  const bodyResult = await readBoundedText(request);
  if (!bodyResult.ok) return jsonResponse({ error: bodyResult.error }, bodyResult.status);

  const valid = await verifyHmacSha256(
    env.EVENTS_WEBHOOK_SECRET,
    bodyResult.text,
    request.headers.get('x-guildalf-signature-256')
  );
  if (!valid) return jsonResponse({ error: 'invalid_signature' }, 401);

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(bodyResult.text) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'invalid_json' }, 400);
  }

  const checkedIn = payload.checked_in === true;
  const handle =
    typeof payload.member_handle === 'string'
      ? payload.member_handle.trim()
      : typeof payload.handle === 'string'
        ? payload.handle.trim()
        : '';
  const regionId = typeof payload.region_id === 'string' ? payload.region_id.trim() : '';
  const eventId = typeof payload.event_id === 'string' ? payload.event_id.trim() : '';

  if (!checkedIn) return jsonResponse({ status: 'skipped', reason: 'not_checked_in' }, 202);
  if (!handle || !eventId) return jsonResponse({ error: 'missing_required_fields' }, 400);
  if (!CANONICAL_REGIONS.includes(regionId)) return jsonResponse({ error: 'unknown_region_id' }, 400);

  const recorded = await recordSparkEvent(env, {
    handle,
    eventType: 'region_event',
    points: KARMA_WEIGHTS.region_event,
    regionId,
    sourceRef: `${regionId}:${eventId}`,
  });

  return jsonResponse({
    status: recorded.status,
    event_type: 'region_event',
    handle,
    region_id: regionId,
    points: recorded.points,
    storage: env.DB ? 'd1' : 'memory',
  });
}

export async function routeRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const mainSiteUrl = (env.MAIN_SITE_URL || 'https://coloradostartups.org').replace(/\/+$/, '');
  const hudHidden = url.searchParams.get('hud') === 'off';
  const isRead = request.method === 'GET' || request.method === 'HEAD';

  try {
    if (url.pathname === '/health') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      return jsonResponse({
        status: 'ok',
        service: 'guildalf',
        version: SERVICE_VERSION,
        storage: { d1: Boolean(env.DB), r2: Boolean(env.MEDIA) },
        timestamp: new Date().toISOString(),
      });
    }

    if (url.pathname === '/mcp') {
      if (isRead) return jsonResponse(buildMcpCard(env));
      if (request.method === 'POST') return await handleMcpPost(request, env);
      return jsonResponse({ error: 'method_not_allowed' }, 405);
    }

    if (
      url.pathname === '/.well-known/oauth-protected-resource' ||
      url.pathname === '/.well-known/oauth-protected-resource/mcp'
    ) {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      return jsonResponse(buildProtectedResourceMetadata(env));
    }

    if (url.pathname === '/api/halls') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      const category = url.searchParams.get('category') || undefined;
      return jsonResponse({ halls: await listHalls(env, category), co_brand_line: CO_BRAND_LINE });
    }

    if (url.pathname === '/api/topics') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      const hallSlug = url.searchParams.get('hall') || undefined;
      return jsonResponse({ topics: await listTopics(env, { hallSlug }) });
    }

    if (url.pathname === '/api/tiers') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      return jsonResponse({
        tiers: CANONICAL_TIERS,
        regions: REGION_SPECS,
        privacy: { public_financial_figures: false },
      });
    }

    if (url.pathname === '/api/leaderboard') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      const days = Number.parseInt(url.searchParams.get('days') || '30', 10) || 30;
      return jsonResponse({
        window_days: days,
        members: await listSparksLeaderboard(env, days),
        weights: KARMA_WEIGHTS,
      });
    }

    if (url.pathname === '/webhooks/github') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      return await handleGitHubWebhook(request, env);
    }

    if (url.pathname === '/webhooks/events') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      return await handleEventsWebhook(request, env);
    }

    if (url.pathname === '/cdn-cgi/rum') {
      if (request.method === 'POST') {
        return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
      }
      const response = jsonResponse({ error: 'method_not_allowed' }, 405);
      response.headers.set('Allow', 'POST');
      return response;
    }

    if (isRead) {
      if (url.pathname === '/' || url.pathname === '') {
        const [stats, halls, topics] = await Promise.all([
          getOverviewStats(env),
          listHalls(env),
          listTopics(env, { limit: 12 }),
        ]);
        const tab = url.searchParams.get('tab') || 'all';
        return htmlResponse(renderHomePage({ tab, hudHidden, mainSiteUrl, stats, halls, topics }));
      }

      if (url.pathname === '/tiers') {
        const selectedTier = url.searchParams.get('level') || 'L0';
        const selectedTrack = url.searchParams.get('track') || 'revenue_led';
        return htmlResponse(renderTiersPage({ selectedTier, selectedTrack, hudHidden, mainSiteUrl }));
      }

      if (url.pathname === '/leaderboard') {
        const members = await listSparksLeaderboard(env, 30, 50);
        return htmlResponse(renderLeaderboardPage({ members, hudHidden, mainSiteUrl }));
      }

      if (url.pathname.startsWith('/halls/')) {
        const slug = url.pathname.slice('/halls/'.length).replace(/\/+$/, '');
        const hall = await getHallBySlug(env, slug);
        if (!hall) return htmlResponse('<h1>Hall not found</h1><p><a href="/">Back to Guildalf</a></p>', 404);
        const topics = await listTopics(env, { hallSlug: slug, limit: 25 });
        return htmlResponse(renderHallPage({ hall, topics, hudHidden, mainSiteUrl }));
      }

      if (url.pathname.startsWith('/topics/')) {
        const idNum = Number.parseInt(url.pathname.slice('/topics/'.length).replace(/\/+$/, ''), 10);
        const detail = await getTopicDetail(env, idNum);
        if (!detail) return htmlResponse('<h1>Topic not found</h1><p><a href="/">Back to Guildalf</a></p>', 404);
        return htmlResponse(
          renderTopicPage({ topic: detail.topic, replies: detail.replies, hudHidden, mainSiteUrl })
        );
      }
    }

    return jsonResponse({ error: 'not_found' }, 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({ message: 'worker_unhandled_error', path: url.pathname, error: message }));
    return jsonResponse({ error: 'internal_server_error' }, 500);
  }
}

export async function handleRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const response = await routeRequest(request, env);
  if (request.method === 'HEAD') {
    return new Response(null, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }
  return response;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRequest(request, env);
  },
};
