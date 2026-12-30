// SPDX-License-Identifier: Apache-2.0
// Guildalf Cloudflare Worker router (SSR Guild Halls, JSON APIs, /mcp, and HMAC webhooks on D1).

import {
  CANONICAL_REGIONS,
  CANONICAL_TIERS,
  CO_BRAND_LINE,
  KARMA_WEIGHTS,
  LEGACY_REGION_ALIASES,
  REGION_SPECS,
  SERVICE_VERSION,
  clampInt,
  normalizeRegionId,
  normalizeTrackParam,
  parseReferralLevelParam,
  readBoundedText,
  verifyHmacSha256Hex,
} from './domain.ts';
import {
  acceptReply,
  createModerationFlag,
  createReply,
  createTopic,
  getHallBySlug,
  getOverviewStats,
  getTopicDetail,
  givePeerKudos,
  listHalls,
  listSparksLeaderboard,
  listTopics,
  recordSparkEvent,
  recordWelcomeNewcomer,
  searchTopics,
  updateMemberProfile,
  type AuthenticatedMember,
  type UpdateMemberProfileInput,
  type WorkerEnv,
} from './db.ts';
import {
  handleDemoLogin,
  handleGitHubCallback,
  handleGitHubLoginStart,
  handleLogout,
  maybeRotateLegacySessionCookie,
  readAuthenticatedMember,
  verifyCsrfRequest,
} from './auth.ts';
import {
  APP_CSS,
  renderHallPage,
  renderHallsIndexPage,
  renderHomePage,
  renderLeaderboardPage,
  renderLoginPage,
  renderMcpPage,
  renderNotFoundPage,
  renderQuestsPage,
  renderSearchPage,
  renderSecurityPage,
  renderTiersPage,
  renderTopicPage,
  renderTrophiesPage,
  type ViewerContext,
} from './html.ts';
import {
  handlePqAuthRequest,
  inspectGuildPqTls,
  isPqAuthRoute,
  pruneGuildPqAuthRecords,
} from './pq-auth.ts';
import {
  emitQuestBadgeBridgeEvent,
  handleBadgeBridgeSync,
} from './badge-bridge.ts';
import { APP_JS } from './static-app.ts';
import { FAVICON_SVG, getFaviconIcoBytes, getKeeperPngBytes } from './keeper-asset.ts';
import {
  AGENT_CARD_PATH,
  buildMcpCard,
  handleAgentCardRequest,
  handleMcpPost,
  handleServerCardRequest,
} from './mcp.ts';
import {
  ADVENTURE_KINDS,
  TROPHY_CATALOG,
  contributeToAdventure,
  evaluateMemberTrophies,
  getMemberTrophies,
  listAdventures,
  listBounties,
  listSegmentedLeaderboard,
  parseLeaderboardSegment,
  syncMemberStreak,
  type AdventureKind,
} from './gamification.ts';
import { handleDiscourseWebhook } from './discourse-bridge.ts';
import { handleMediaServe, handleMediaUpload } from './media.ts';
import { handleInboundEmail, type ForwardableEmailMessageLike } from './email.ts';

export * from './domain.ts';
export * from './db.ts';
export * from './auth.ts';
export * from './pq-auth.ts';
export * from './badge-bridge.ts';
export * from './mcp.ts';
export * from './gamification.ts';
export * from './discourse-bridge.ts';
export * from './media.ts';
export * from './email.ts';
export { APP_JS } from './static-app.ts';
export { APP_CSS } from './html.ts';
export { FAVICON_SVG, getFaviconIcoBytes, getKeeperPngBytes } from './keeper-asset.ts';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function parsePositiveIntId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

async function parseJsonObjectBody(
  request: Request
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const bodyResult = await readBoundedText(request);
  if (!bodyResult.ok) {
    return { ok: false, status: bodyResult.status, error: bodyResult.error };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyResult.text);
  } catch {
    return { ok: false, status: 400, error: 'invalid_json' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: 'invalid_json_object' };
  }
  return { ok: true, data: parsed as Record<string, unknown> };
}

async function requireAuthenticatedMutation(
  request: Request,
  env: WorkerEnv
): Promise<{ ok: true; member: AuthenticatedMember } | { ok: false; response: Response }> {
  const member = await readAuthenticatedMember(request, env);
  if (!member) {
    return { ok: false, response: jsonResponse({ error: 'unauthorized' }, 401) };
  }
  const csrf = await verifyCsrfRequest(request, env);
  if (!csrf.ok) {
    return { ok: false, response: jsonResponse({ error: 'csrf_origin_mismatch' }, 403) };
  }
  return { ok: true, member };
}

function buildProfileUpdateInput(
  data: Record<string, unknown>
): { ok: true; input: UpdateMemberProfileInput } | { ok: false; error: string } {
  const base: {
    displayName?: string;
    homeRegion?: string;
    hudHidden?: boolean;
    sparksOptOut?: boolean;
  } = {};

  if (data.display_name !== undefined) {
    if (typeof data.display_name !== 'string') return { ok: false, error: 'invalid_display_name' };
    const trimmed = data.display_name.trim();
    if (!trimmed || trimmed.length > 80) return { ok: false, error: 'invalid_display_name' };
    base.displayName = trimmed;
  }

  if (data.home_region !== undefined) {
    if (typeof data.home_region !== 'string' || !CANONICAL_REGIONS.includes(data.home_region)) {
      return { ok: false, error: 'unknown_region_id' };
    }
    base.homeRegion = data.home_region;
  }

  if (data.hud_hidden !== undefined) {
    if (typeof data.hud_hidden !== 'boolean') return { ok: false, error: 'invalid_hud_hidden' };
    base.hudHidden = data.hud_hidden;
  }

  if (data.sparks_opt_out !== undefined) {
    if (typeof data.sparks_opt_out !== 'boolean') return { ok: false, error: 'invalid_sparks_opt_out' };
    base.sparksOptOut = data.sparks_opt_out;
  }

  const hasRevenue = data.annual_revenue_usd !== undefined;
  const hasCapital = data.total_capital_usd !== undefined;
  if (hasRevenue !== hasCapital) {
    return { ok: false, error: 'incomplete_stage_calibration' };
  }

  if (hasRevenue && hasCapital) {
    if (
      typeof data.annual_revenue_usd !== 'number' ||
      !Number.isFinite(data.annual_revenue_usd) ||
      data.annual_revenue_usd < 0 ||
      typeof data.total_capital_usd !== 'number' ||
      !Number.isFinite(data.total_capital_usd) ||
      data.total_capital_usd < 0
    ) {
      return { ok: false, error: 'invalid_financial_metric' };
    }
    return {
      ok: true,
      input: {
        ...base,
        annualRevenueUsd: data.annual_revenue_usd,
        totalCapitalUsd: data.total_capital_usd,
      },
    };
  }

  return { ok: true, input: base };
}

const HTML_CSP =
  "default-src 'self'; style-src 'self'; script-src 'self' https://static.cloudflareinsights.com; img-src 'self'; connect-src 'self' https://cloudflareinsights.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self' https://github.com";

function htmlResponse(html: string, status = 200, isPrivate = false): Response {
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': isPrivate ? 'private, no-store' : 'public, max-age=30',
      vary: 'Cookie',
      'content-security-policy': HTML_CSP,
      'x-content-type-options': 'nosniff',
    },
  });
}

async function loadViewerContext(
  request: Request,
  env: WorkerEnv,
  url: URL
): Promise<{ viewer: ViewerContext; hudHidden: boolean; isPrivate: boolean }> {
  const member = await readAuthenticatedMember(request, env);
  const hasCookie = Boolean(request.headers.get('cookie'));
  const hudParam = url.searchParams.get('hud');
  const hudHidden =
    hudParam === 'off' ? true : hudParam === 'on' ? false : Boolean(member?.hudHidden);

  let totalRenown = 0;
  let currentStreak = 0;
  let graceShieldAvailable = true;
  if (member) {
    const trophies = await getMemberTrophies(env, member.handle);
    if (trophies) {
      totalRenown = trophies.totalRenown;
      currentStreak = trophies.streak.currentStreak;
      graceShieldAvailable = trophies.graceShieldAvailable;
    }
  }

  const siteUrl = (env.SITE_URL || 'https://community.coloradostartups.org').replace(/\/+$/, '');
  const communityName = env.COMMUNITY_NAME || 'Colorado Startups';

  return {
    viewer: {
      member,
      totalRenown,
      currentStreak,
      graceShieldAvailable,
      githubOAuthConfigured: Boolean(env.GITHUB_CLIENT_ID),
      demoModeEnabled: env.DEMO_MODE === 'true' && !env.GITHUB_CLIENT_ID,
      siteUrl,
      communityName,
      pqAuthEnabled: true,
      webseidonSsoEnabled: Boolean(env.WEBSEIDON_SSO_ISSUER?.trim()),
      webseidonIssuer: env.WEBSEIDON_SSO_ISSUER?.trim() || null,
      totpConfigured: Boolean(env.PQ_KEM_PRIVATE_SEED_V1?.trim()),
      passwordAuthEnabled: Boolean(env.PASSWORD_PEPPER?.trim()),
      emailDeliveryEnabled: Boolean(env.RESEND_API_KEY?.trim()),
      badgeBridgeConfigured: Boolean(env.QUEST_BADGE_BRIDGE_WEBHOOK_URL?.trim()),
      pqTlsStatus: inspectGuildPqTls(request, env).headerValue,
    },
    hudHidden,
    isPrivate: Boolean(member) || hasCookie,
  };
}

async function handleGitHubWebhook(
  request: Request,
  env: WorkerEnv,
  emitBridgeBestEffort: (payload: Parameters<typeof emitQuestBadgeBridgeEvent>[1]) => void
): Promise<Response> {
  const bodyResult = await readBoundedText(request);
  if (!bodyResult.ok) return jsonResponse({ error: bodyResult.error }, bodyResult.status);

  const valid = await verifyHmacSha256Hex(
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

  if (recorded.status === 'awarded') {
    await syncMemberStreak(env, login);
    const evaluated = await evaluateMemberTrophies(env, login);
    for (const badge of evaluated.newlyUnlocked) {
      emitBridgeBestEffort({
        memberHandle: login,
        event: 'badge_unlocked',
        badgeSlug: badge.slug,
        badgeName: badge.name,
      });
    }
  }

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

async function handleEventsWebhook(
  request: Request,
  env: WorkerEnv,
  emitBridgeBestEffort: (payload: Parameters<typeof emitQuestBadgeBridgeEvent>[1]) => void
): Promise<Response> {
  const bodyResult = await readBoundedText(request);
  if (!bodyResult.ok) return jsonResponse({ error: bodyResult.error }, bodyResult.status);

  const valid = await verifyHmacSha256Hex(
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
  const rawRegionId = typeof payload.region_id === 'string' ? payload.region_id.trim() : '';
  const regionId = normalizeRegionId(rawRegionId);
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

  if (recorded.status === 'awarded') {
    await syncMemberStreak(env, handle);
    const evaluated = await evaluateMemberTrophies(env, handle);
    for (const badge of evaluated.newlyUnlocked) {
      emitBridgeBestEffort({
        memberHandle: handle,
        event: 'badge_unlocked',
        badgeSlug: badge.slug,
        badgeName: badge.name,
      });
    }
  }

  return jsonResponse({
    status: recorded.status,
    event_type: 'region_event',
    handle,
    region_id: regionId,
    points: recorded.points,
    storage: env.DB ? 'd1' : 'memory',
  });
}

export async function routeRequest(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil(promise: Promise<unknown>): void }
): Promise<Response> {
  const url = new URL(request.url);
  const mainSiteUrl = (env.MAIN_SITE_URL || 'https://coloradostartups.org').replace(/\/+$/, '');
  const isRead = request.method === 'GET' || request.method === 'HEAD';

  const emitBridgeBestEffort = (
    payload: Parameters<typeof emitQuestBadgeBridgeEvent>[1]
  ) => {
    const promise = emitQuestBadgeBridgeEvent(env, payload).catch((err) => {
      console.error(
        JSON.stringify({
          message: 'badge_bridge_emit_failed',
          error: err instanceof Error ? err.message : String(err),
        })
      );
    });
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(promise);
    }
  };

  try {
    if (url.pathname === '/app.js') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      return new Response(APP_JS, {
        status: 200,
        headers: {
          'content-type': 'application/javascript; charset=utf-8',
          'cache-control': 'public, max-age=3600, must-revalidate',
          'x-content-type-options': 'nosniff',
        },
      });
    }

    if (url.pathname === '/styles.css') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      return new Response(APP_CSS, {
        status: 200,
        headers: {
          'content-type': 'text/css; charset=utf-8',
          'cache-control': 'public, max-age=3600, must-revalidate',
          'x-content-type-options': 'nosniff',
        },
      });
    }

    if (url.pathname === '/favicon.ico') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      return new Response(getFaviconIcoBytes().slice(), {
        status: 200,
        headers: {
          'content-type': 'image/x-icon',
          'cache-control': 'public, max-age=86400',
          'x-content-type-options': 'nosniff',
        },
      });
    }

    if (url.pathname === '/favicon.svg') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      return new Response(FAVICON_SVG, {
        status: 200,
        headers: {
          'content-type': 'image/svg+xml; charset=utf-8',
          'cache-control': 'public, max-age=86400',
          'x-content-type-options': 'nosniff',
        },
      });
    }

    if (url.pathname === '/assets/keeper.png') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      return new Response(getKeeperPngBytes().slice(), {
        status: 200,
        headers: {
          'content-type': 'image/png',
          'cache-control': 'public, max-age=86400',
          'x-content-type-options': 'nosniff',
        },
      });
    }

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

    if (url.pathname === AGENT_CARD_PATH || url.pathname === `${AGENT_CARD_PATH}/`) {
      const cardRes = await handleAgentCardRequest(request, env);
      if (cardRes) return cardRes;
    }

    if (url.pathname === '/mcp/server-card' || (url.pathname.startsWith('/mcp/') && url.pathname.includes('server-card'))) {
      const serverCardRes = await handleServerCardRequest(request, env);
      if (serverCardRes) return serverCardRes;
    }

    if (url.pathname === '/mcp') {
      if (isRead) {
        const formatParam = url.searchParams.get('format');
        const accept = request.headers.get('accept') || '';
        const wantsHtml =
          formatParam === 'html' ||
          (formatParam !== 'json' &&
            accept.includes('text/html') &&
            !accept.includes('application/json') &&
            !accept.includes('text/event-stream'));
        if (wantsHtml) {
          const ctx = await loadViewerContext(request, env, url);
          const res = htmlResponse(
            renderMcpPage({
              siteUrl: ctx.viewer.siteUrl,
              hudHidden: ctx.hudHidden,
              mainSiteUrl,
              viewer: ctx.viewer,
              pathWithQuery: `${url.pathname}${url.search}`,
            }),
            200,
            ctx.isPrivate
          );
          res.headers.set('vary', 'Cookie, Accept');
          return res;
        }
        const res = jsonResponse(buildMcpCard(env, request.url));
        res.headers.set('vary', 'Accept');
        return res;
      }
      if (request.method === 'POST') return await handleMcpPost(request, env);
      return jsonResponse({ error: 'method_not_allowed' }, 405);
    }

    if (url.pathname === '/mcp/setup') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      const ctx = await loadViewerContext(request, env, url);
      return htmlResponse(
        renderMcpPage({
          siteUrl: ctx.viewer.siteUrl,
          hudHidden: ctx.hudHidden,
          mainSiteUrl,
          viewer: ctx.viewer,
          pathWithQuery: `${url.pathname}${url.search}`,
        }),
        200,
        ctx.isPrivate
      );
    }

    if (isPqAuthRoute(url.pathname)) {
      return await handlePqAuthRequest(request, env, ctx);
    }

    if (url.pathname === '/api/bridge/badges/sync') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      return await handleBadgeBridgeSync(request, env);
    }

    if (url.pathname === '/auth/github') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      return handleGitHubLoginStart(request, env);
    }

    if (url.pathname === '/auth/callback') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      return await handleGitHubCallback(request, env);
    }

    if (url.pathname === '/auth/logout') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      return await handleLogout(request, env);
    }

    if (url.pathname === '/auth/demo') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      return await handleDemoLogin(request, env);
    }

    if (url.pathname === '/api/me') {
      if (isRead) {
        const member = await readAuthenticatedMember(request, env);
        if (!member) return jsonResponse({ error: 'unauthorized' }, 401);
        return jsonResponse({ member, privacy: { public_financial_figures: false } });
      }
      if (request.method === 'POST' || request.method === 'PATCH') {
        const auth = await requireAuthenticatedMutation(request, env);
        if (!auth.ok) return auth.response;
        const body = await parseJsonObjectBody(request);
        if (!body.ok) return jsonResponse({ error: body.error }, body.status);
        const validated = buildProfileUpdateInput(body.data);
        if (!validated.ok) return jsonResponse({ error: validated.error }, 400);
        const updated = await updateMemberProfile(env, auth.member.handle, validated.input);
        if (!updated) return jsonResponse({ error: 'member_not_found' }, 404);
        if (validated.input.annualRevenueUsd !== undefined) {
          emitBridgeBestEffort({
            memberHandle: auth.member.handle,
            event: 'tier_updated',
            tierCode: updated.tierCode,
            track: updated.track,
          });
        }
        return jsonResponse({ member: updated, privacy: { public_financial_figures: false } });
      }
      return jsonResponse({ error: 'method_not_allowed' }, 405);
    }

    if (url.pathname === '/api/halls') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      const category = url.searchParams.get('category') || undefined;
      return jsonResponse({ halls: await listHalls(env, category), co_brand_line: CO_BRAND_LINE });
    }

    if (url.pathname === '/api/topics') {
      if (isRead) {
        const rawHallSlug = url.searchParams.get('hall') || '';
        const hallSlug = rawHallSlug ? normalizeRegionId(rawHallSlug) : undefined;
        return jsonResponse({ topics: await listTopics(env, { hallSlug }) });
      }
      if (request.method === 'POST') {
        const auth = await requireAuthenticatedMutation(request, env);
        if (!auth.ok) return auth.response;
        const body = await parseJsonObjectBody(request);
        if (!body.ok) return jsonResponse({ error: body.error }, body.status);
        const hallSlug = typeof body.data.hall_slug === 'string' ? body.data.hall_slug.trim() : '';
        const title = typeof body.data.title === 'string' ? body.data.title.trim() : '';
        const topicBody = typeof body.data.body === 'string' ? body.data.body.trim() : '';
        if (!hallSlug) return jsonResponse({ error: 'missing_hall_slug' }, 400);
        if (!title || title.length > 200) return jsonResponse({ error: 'invalid_topic_title' }, 400);
        if (!topicBody || topicBody.length > 20_000) {
          return jsonResponse({ error: 'invalid_topic_body' }, 400);
        }
        const created = await createTopic(env, {
          hallSlug,
          authorHandle: auth.member.handle,
          title,
          body: topicBody,
        });
        if (!created.ok) return jsonResponse({ error: created.error }, created.status);
        return jsonResponse({ topic: created.topic }, 201);
      }
      return jsonResponse({ error: 'method_not_allowed' }, 405);
    }

    const topicRepliesMatch = /^\/api\/topics\/([^/]+)\/replies$/.exec(url.pathname);
    if (topicRepliesMatch) {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      const auth = await requireAuthenticatedMutation(request, env);
      if (!auth.ok) return auth.response;
      const topicId = parsePositiveIntId(topicRepliesMatch[1]);
      if (!topicId) return jsonResponse({ error: 'invalid_topic_id' }, 400);
      const body = await parseJsonObjectBody(request);
      if (!body.ok) return jsonResponse({ error: body.error }, body.status);
      const replyBody = typeof body.data.body === 'string' ? body.data.body.trim() : '';
      if (!replyBody || replyBody.length > 20_000) {
        return jsonResponse({ error: 'invalid_reply_body' }, 400);
      }
      const created = await createReply(env, {
        topicId,
        authorHandle: auth.member.handle,
        body: replyBody,
      });
      if (!created.ok) return jsonResponse({ error: created.error }, created.status);
      return jsonResponse({ reply: created.reply }, 201);
    }

    const replyAcceptMatch = /^\/api\/replies\/([^/]+)\/accept$/.exec(url.pathname);
    if (replyAcceptMatch) {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      const auth = await requireAuthenticatedMutation(request, env);
      if (!auth.ok) return auth.response;
      const replyId = parsePositiveIntId(replyAcceptMatch[1]);
      if (!replyId) return jsonResponse({ error: 'invalid_reply_id' }, 400);
      const accepted = await acceptReply(env, { replyId, actorHandle: auth.member.handle });
      if (!accepted.ok) return jsonResponse({ error: accepted.error }, accepted.status);
      for (const badgeSlug of accepted.unlockedBadges) {
        emitBridgeBestEffort({
          memberHandle: accepted.replyAuthorHandle,
          event: 'badge_unlocked',
          badgeSlug,
          badgeName: null,
        });
      }
      return jsonResponse({
        ok: true,
        topic_id: accepted.topicId,
        reply_id: accepted.replyId,
        reply_author_handle: accepted.replyAuthorHandle,
        award: accepted.award,
        mentor_boost: {
          applied: accepted.mentorBoost.applied,
          multiplier: accepted.mentorBoost.multiplier,
          base_points: accepted.mentorBoost.basePoints,
          bonus_points: accepted.mentorBoost.bonusPoints,
          total_points: accepted.mentorBoost.totalPoints,
          helper_tier: accepted.mentorBoost.helperTier,
          recipient_tier: accepted.mentorBoost.recipientTier,
        },
        unlocked_badges: accepted.unlockedBadges,
      });
    }

    if (url.pathname === '/api/kudos') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      const auth = await requireAuthenticatedMutation(request, env);
      if (!auth.ok) return auth.response;
      const body = await parseJsonObjectBody(request);
      if (!body.ok) return jsonResponse({ error: body.error }, body.status);
      const receiverHandle =
        typeof body.data.receiver_handle === 'string' ? body.data.receiver_handle.trim() : '';
      if (!receiverHandle) return jsonResponse({ error: 'missing_receiver_handle' }, 400);
      let topicId: number | null = null;
      if (body.data.topic_id !== undefined && body.data.topic_id !== null) {
        if (
          typeof body.data.topic_id !== 'number' ||
          !Number.isInteger(body.data.topic_id) ||
          body.data.topic_id < 1
        ) {
          return jsonResponse({ error: 'invalid_topic_id' }, 400);
        }
        topicId = body.data.topic_id;
      }
      const result = await givePeerKudos(env, {
        giverHandle: auth.member.handle,
        receiverHandle,
        topicId,
      });
      if (!result.ok) return jsonResponse({ error: result.error }, result.status);
      return jsonResponse(
        {
          ok: true,
          kudos_id: result.kudosId,
          receiver_handle: result.receiverHandle,
          awarded_on: result.awardedOn,
          points: result.points,
          status: result.awardStatus,
        },
        201
      );
    }

    if (url.pathname === '/api/welcome') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      const auth = await requireAuthenticatedMutation(request, env);
      if (!auth.ok) return auth.response;
      const body = await parseJsonObjectBody(request);
      if (!body.ok) return jsonResponse({ error: body.error }, body.status);
      const newcomerHandle =
        typeof body.data.newcomer_handle === 'string' ? body.data.newcomer_handle.trim() : '';
      if (!newcomerHandle) return jsonResponse({ error: 'missing_newcomer_handle' }, 400);
      const result = await recordWelcomeNewcomer(env, {
        welcomerHandle: auth.member.handle,
        newcomerHandle,
        regionId: auth.member.homeRegion,
      });
      if (!result.ok) return jsonResponse({ error: result.error }, result.status);
      if (result.status === 'duplicate') {
        return jsonResponse({ error: 'already_welcomed_member', status: 'duplicate', points: 0 }, 409);
      }
      return jsonResponse({
        ok: true,
        handle: auth.member.handle,
        newcomer_handle: newcomerHandle,
        points: result.points,
        status: result.status,
        prior_count_today: result.priorCountToday,
      });
    }

    if (url.pathname === '/api/search') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      const q = url.searchParams.get('q') || '';
      const limit = Number.parseInt(url.searchParams.get('limit') || '20', 10) || 20;
      return jsonResponse(await searchTopics(env, q, { limit }));
    }

    if (url.pathname === '/api/flags') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      const auth = await requireAuthenticatedMutation(request, env);
      if (!auth.ok) return auth.response;
      const body = await parseJsonObjectBody(request);
      if (!body.ok) return jsonResponse({ error: body.error }, body.status);
      const targetType = body.data.target_type;
      if (targetType !== 'topic' && targetType !== 'reply') {
        return jsonResponse({ error: 'invalid_target_type' }, 400);
      }
      if (
        typeof body.data.target_id !== 'number' ||
        !Number.isInteger(body.data.target_id) ||
        body.data.target_id < 1
      ) {
        return jsonResponse({ error: 'invalid_target_id' }, 400);
      }
      const reason = typeof body.data.reason === 'string' ? body.data.reason.trim() : '';
      if (!reason || reason.length > 500) return jsonResponse({ error: 'invalid_flag_reason' }, 400);
      const result = await createModerationFlag(env, {
        targetType,
        targetId: body.data.target_id,
        reporterHandle: auth.member.handle,
        reason,
      });
      if (!result.ok) return jsonResponse({ error: result.error }, result.status);
      return jsonResponse({ ok: true, flag: result.flag }, 201);
    }

    if (url.pathname === '/api/tiers') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      return jsonResponse({
        tiers: CANONICAL_TIERS,
        regions: REGION_SPECS,
        privacy: { public_financial_figures: false },
      });
    }

    if (url.pathname === '/api/trophies') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      const hasHandleParam = url.searchParams.has('handle');
      const requestedHandle = (url.searchParams.get('handle') || '').trim();
      if (hasHandleParam && !requestedHandle) {
        return jsonResponse({ error: 'invalid_handle' }, 400);
      }
      const targetHandle =
        requestedHandle || (await readAuthenticatedMember(request, env))?.handle || null;

      if (!targetHandle) {
        return jsonResponse({
          catalog: TROPHY_CATALOG,
          member: null,
          grace_shield_available: null,
          privacy: { public_financial_figures: false },
        });
      }

      const memberTrophies = await getMemberTrophies(env, targetHandle);
      if (!memberTrophies) {
        if (hasHandleParam) {
          return jsonResponse({ error: 'member_not_found' }, 404);
        }
        return jsonResponse({
          catalog: TROPHY_CATALOG,
          member: null,
          grace_shield_available: null,
          privacy: { public_financial_figures: false },
        });
      }

      return jsonResponse({
        catalog: TROPHY_CATALOG,
        member: {
          handle: memberTrophies.handle,
          total_renown: memberTrophies.totalRenown,
          earned_badges: memberTrophies.earnedBadges,
          streak: {
            current_streak: memberTrophies.streak.currentStreak,
            longest_streak: memberTrophies.streak.longestStreak,
            grace_shield_available: memberTrophies.graceShieldAvailable,
            active_weeks: memberTrophies.streak.activeWeeks,
          },
        },
        grace_shield_available: memberTrophies.graceShieldAvailable,
        privacy: { public_financial_figures: false },
      });
    }

    if (url.pathname === '/api/trophies/evaluate') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      const auth = await requireAuthenticatedMutation(request, env);
      if (!auth.ok) return auth.response;
      const streak = await syncMemberStreak(env, auth.member.handle);
      const evaluated = await evaluateMemberTrophies(env, auth.member.handle);
      for (const badge of evaluated.newlyUnlocked) {
        emitBridgeBestEffort({
          memberHandle: auth.member.handle,
          event: 'badge_unlocked',
          badgeSlug: badge.slug,
          badgeName: badge.name,
          tierCode: auth.member.tierCode,
          track: auth.member.track,
        });
      }
      return jsonResponse({
        ok: true,
        handle: evaluated.handle,
        total_renown: evaluated.totalRenown,
        earned_badges: evaluated.earnedBadges,
        newly_unlocked: evaluated.newlyUnlocked,
        streak: {
          iso_week: streak.isoWeek,
          current_streak: streak.currentStreak,
          longest_streak: streak.longestStreak,
          grace_shield_available: streak.graceShieldAvailable,
          shield_applied: streak.shieldApplied,
        },
        privacy: { public_financial_figures: false },
      });
    }

    if (url.pathname === '/api/streak/checkin') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      const auth = await requireAuthenticatedMutation(request, env);
      if (!auth.ok) return auth.response;
      const streak = await syncMemberStreak(env, auth.member.handle);
      const evaluated = await evaluateMemberTrophies(env, auth.member.handle);
      for (const badge of evaluated.newlyUnlocked) {
        emitBridgeBestEffort({
          memberHandle: auth.member.handle,
          event: 'badge_unlocked',
          badgeSlug: badge.slug,
          badgeName: badge.name,
          tierCode: auth.member.tierCode,
          track: auth.member.track,
        });
      }
      return jsonResponse({
        ok: true,
        handle: auth.member.handle,
        iso_week: streak.isoWeek,
        current_streak: streak.currentStreak,
        longest_streak: streak.longestStreak,
        grace_shield_available: streak.graceShieldAvailable,
        shield_applied: streak.shieldApplied,
        active_weeks: streak.activeWeeks,
        newly_unlocked: evaluated.newlyUnlocked,
        total_renown: evaluated.totalRenown,
        privacy: { public_financial_figures: false },
      });
    }

    if (url.pathname === '/api/adventures') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      const rawKind = url.searchParams.get('kind');
      let filterKind: AdventureKind | undefined;
      if (rawKind !== null && rawKind !== '') {
        if (!ADVENTURE_KINDS.includes(rawKind as AdventureKind)) {
          return jsonResponse({ error: 'invalid_adventure_kind' }, 400);
        }
        filterKind = rawKind as AdventureKind;
      }
      const authMember = await readAuthenticatedMember(request, env);
      const adventures = await listAdventures(env, authMember?.handle, filterKind);
      return jsonResponse({
        adventures,
        privacy: { public_financial_figures: false },
      });
    }

    if (url.pathname === '/api/bounties') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      const authMember = await readAuthenticatedMember(request, env);
      const bounties = await listBounties(env, authMember?.handle);
      return jsonResponse({
        adventures: bounties.adventures,
        open_quests: bounties.openQuests,
        privacy: { public_financial_figures: false },
      });
    }

    const adventureContribMatch = /^\/api\/adventures\/([^/]+)\/contribute$/.exec(url.pathname);
    if (adventureContribMatch) {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      const auth = await requireAuthenticatedMutation(request, env);
      if (!auth.ok) return auth.response;
      let slug = '';
      try {
        slug = decodeURIComponent(adventureContribMatch[1]).trim();
      } catch {
        return jsonResponse({ error: 'invalid_adventure_slug' }, 400);
      }
      if (!/^[a-z0-9-]{1,80}$/.test(slug)) {
        return jsonResponse({ error: 'invalid_adventure_slug' }, 400);
      }
      const body = await parseJsonObjectBody(request);
      if (!body.ok) return jsonResponse({ error: body.error }, body.status);
      const rawDelta = body.data.delta === undefined ? 1 : body.data.delta;
      if (typeof rawDelta !== 'number' || !Number.isInteger(rawDelta) || rawDelta < 1 || rawDelta > 5) {
        return jsonResponse({ error: 'invalid_contribution_delta' }, 400);
      }
      let note: string | null = null;
      if (body.data.note !== undefined && body.data.note !== null) {
        if (typeof body.data.note !== 'string' || body.data.note.trim().length > 500) {
          return jsonResponse({ error: 'invalid_contribution_note' }, 400);
        }
        note = body.data.note.trim() || null;
      }
      const result = await contributeToAdventure(env, {
        slug,
        memberHandle: auth.member.handle,
        delta: rawDelta,
        note,
      });
      if (!result.ok) return jsonResponse({ error: result.error }, result.status);
      for (const badge of result.unlockedBadges) {
        emitBridgeBestEffort({
          memberHandle: auth.member.handle,
          event: 'badge_unlocked',
          badgeSlug: badge.slug,
          badgeName: badge.name,
          tierCode: auth.member.tierCode,
          track: auth.member.track,
        });
      }
      if (result.completedNow) {
        emitBridgeBestEffort({
          memberHandle: auth.member.handle,
          event: 'quest_completed',
          tierCode: auth.member.tierCode,
          track: auth.member.track,
        });
      }
      return jsonResponse({
        ok: true,
        adventure: result.adventure,
        member_progress: result.memberProgress,
        completed_now: result.completedNow,
        award: result.award,
        unlocked_badges: result.unlockedBadges,
        total_renown: result.totalRenown,
        note: result.note,
      });
    }

    if (url.pathname === '/api/leaderboard') {
      if (!isRead) return jsonResponse({ error: 'method_not_allowed' }, 405);
      const parsedSegment = parseLeaderboardSegment(url.searchParams.get('segment'));
      if (!parsedSegment.ok) {
        return jsonResponse({ error: parsedSegment.error }, 400);
      }
      const hasSegment = url.searchParams.has('segment');
      const hasWindow = url.searchParams.has('window');
      const windowRaw = url.searchParams.get('window') ?? url.searchParams.get('days');
      const windowDays = clampInt(
        windowRaw ? Number.parseInt(windowRaw, 10) : 30,
        30,
        7,
        90
      );
      const limitRaw = url.searchParams.get('limit');
      const limit = clampInt(limitRaw ? Number.parseInt(limitRaw, 10) : 25, 25, 1, 100);
      const members = await listSegmentedLeaderboard(env, {
        segment: parsedSegment.segment,
        windowDays,
        limit,
        legacyWindowAlias: !hasSegment && !hasWindow,
      });
      return jsonResponse({
        segment: parsedSegment.segment,
        window_days: windowDays,
        limit,
        members,
        weights: KARMA_WEIGHTS,
        privacy: { public_financial_figures: false },
      });
    }

    if (url.pathname === '/webhooks/github') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      return await handleGitHubWebhook(request, env, emitBridgeBestEffort);
    }

    if (url.pathname === '/webhooks/events') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      return await handleEventsWebhook(request, env, emitBridgeBestEffort);
    }

    if (url.pathname === '/webhooks/discourse') {
      if (request.method === 'POST') {
        return await handleDiscourseWebhook(request, env);
      }
      const response = jsonResponse({ error: 'method_not_allowed' }, 405);
      response.headers.set('Allow', 'POST');
      return response;
    }

    if (url.pathname === '/api/media') {
      if (request.method !== 'POST') {
        const response = jsonResponse({ error: 'method_not_allowed' }, 405);
        response.headers.set('Allow', 'POST');
        return response;
      }
      if (!env.MEDIA) {
        return jsonResponse({ error: 'media_bucket_not_configured' }, 503);
      }
      const auth = await requireAuthenticatedMutation(request, env);
      if (!auth.ok) return auth.response;
      return await handleMediaUpload(request, env, auth.member.handle);
    }

    if (url.pathname.startsWith('/api/media/')) {
      if (!isRead) {
        const response = jsonResponse({ error: 'method_not_allowed' }, 405);
        response.headers.set('Allow', 'GET, HEAD');
        return response;
      }
      if (!env.MEDIA) {
        return jsonResponse({ error: 'media_bucket_not_configured' }, 503);
      }
      return await handleMediaServe(request, env, url.pathname.slice('/api/media/'.length));
    }

    if (url.pathname === '/cdn-cgi/rum') {
      if (request.method === 'POST') {
        return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
      }
      const response = jsonResponse({ error: 'method_not_allowed' }, 405);
      response.headers.set('Allow', 'POST');
      return response;
    }

    const hallTopicFormMatch = /^\/halls\/([^/]+)\/topics$/.exec(url.pathname);
    if (hallTopicFormMatch && request.method === 'POST') {
      const auth = await requireAuthenticatedMutation(request, env);
      if (!auth.ok) return auth.response;
      let hallSlug = '';
      try {
        hallSlug = decodeURIComponent(hallTopicFormMatch[1]).trim();
      } catch {
        return jsonResponse({ error: 'invalid_hall_slug' }, 400);
      }
      const bodyResult = await readBoundedText(request);
      if (!bodyResult.ok) return jsonResponse({ error: bodyResult.error }, bodyResult.status);
      const formParams = new URLSearchParams(bodyResult.text);
      const title = (formParams.get('title') || '').trim();
      const topicBody = (formParams.get('body') || '').trim();
      if (!title || title.length > 200) return jsonResponse({ error: 'invalid_topic_title' }, 400);
      if (!topicBody || topicBody.length > 20_000) return jsonResponse({ error: 'invalid_topic_body' }, 400);
      const created = await createTopic(env, {
        hallSlug,
        authorHandle: auth.member.handle,
        title,
        body: topicBody,
      });
      if (!created.ok) return jsonResponse({ error: created.error }, created.status);
      return new Response(null, {
        status: 303,
        headers: {
          location: `/topics/${created.topic.id}`,
          'cache-control': 'no-store',
        },
      });
    }

    if (url.pathname === '/tiers/profile') {
      if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);
      const auth = await requireAuthenticatedMutation(request, env);
      if (!auth.ok) return auth.response;
      const bodyResult = await readBoundedText(request);
      if (!bodyResult.ok) return jsonResponse({ error: bodyResult.error }, bodyResult.status);
      const formParams = new URLSearchParams(bodyResult.text);
      const payload: Record<string, unknown> = {};
      const displayNameRaw = formParams.get('display_name');
      if (displayNameRaw !== null) payload.display_name = displayNameRaw;
      const regionRaw = formParams.get('home_region');
      if (regionRaw !== null) payload.home_region = regionRaw;
      const revRaw = (formParams.get('annual_revenue_usd') || '').trim();
      const capRaw = (formParams.get('total_capital_usd') || '').trim();
      if ((revRaw !== '') !== (capRaw !== '')) {
        return jsonResponse({ error: 'incomplete_stage_calibration' }, 400);
      }
      if (revRaw !== '' && capRaw !== '') {
        payload.annual_revenue_usd = Number(revRaw);
        payload.total_capital_usd = Number(capRaw);
      }
      payload.hud_hidden = formParams.has('hud_hidden');
      payload.sparks_opt_out = formParams.has('sparks_opt_out');
      const validated = buildProfileUpdateInput(payload);
      if (!validated.ok) return jsonResponse({ error: validated.error }, 400);
      const updated = await updateMemberProfile(env, auth.member.handle, validated.input);
      if (!updated) return jsonResponse({ error: 'member_not_found' }, 404);
      if (validated.input.annualRevenueUsd !== undefined) {
        emitBridgeBestEffort({
          memberHandle: auth.member.handle,
          event: 'tier_updated',
          tierCode: updated.tierCode,
          track: updated.track,
        });
      }
      return new Response(null, {
        status: 303,
        headers: {
          location: '/tiers',
          'cache-control': 'no-store',
        },
      });
    }

    if (isRead) {
      const pathWithQuery = `${url.pathname}${url.search}`;
      if (url.pathname === '/login') {
        const ctxView = await loadViewerContext(request, env, url);
        const res = htmlResponse(
          renderLoginPage({
            hudHidden: ctxView.hudHidden,
            mainSiteUrl,
            viewer: ctxView.viewer,
            pathWithQuery,
          }),
          200,
          true
        );
        if (ctxView.viewer.pqTlsStatus) {
          res.headers.set('X-PQ-TLS-Status', ctxView.viewer.pqTlsStatus);
        }
        return res;
      }

      if (url.pathname === '/security') {
        const ctxView = await loadViewerContext(request, env, url);
        const res = htmlResponse(
          renderSecurityPage({
            hudHidden: ctxView.hudHidden,
            mainSiteUrl,
            viewer: ctxView.viewer,
            pathWithQuery,
          }),
          200,
          true
        );
        if (ctxView.viewer.pqTlsStatus) {
          res.headers.set('X-PQ-TLS-Status', ctxView.viewer.pqTlsStatus);
        }
        return res;
      }

      if (url.pathname === '/' || url.pathname === '') {
        const [ctx, stats, halls, topics] = await Promise.all([
          loadViewerContext(request, env, url),
          getOverviewStats(env),
          listHalls(env),
          listTopics(env, { limit: 12 }),
        ]);
        const tab = url.searchParams.get('tab') || 'all';
        const referralTier = parseReferralLevelParam(url.searchParams.get('level'));
        const rawTrack = url.searchParams.get('track');
        const referralTrack = rawTrack
          ? normalizeTrackParam(rawTrack, 'exploring')
          : referralTier
            ? 'revenue_led'
            : undefined;
        return htmlResponse(
          renderHomePage({
            tab,
            referralTier: referralTier?.code,
            referralTrack,
            hudHidden: ctx.hudHidden,
            mainSiteUrl,
            stats,
            halls,
            topics,
            viewer: ctx.viewer,
            pathWithQuery,
          }),
          200,
          ctx.isPrivate
        );
      }

      if (url.pathname === '/halls') {
        const [ctx, halls] = await Promise.all([loadViewerContext(request, env, url), listHalls(env)]);
        return htmlResponse(
          renderHallsIndexPage({ halls, hudHidden: ctx.hudHidden, mainSiteUrl, viewer: ctx.viewer }),
          200,
          ctx.isPrivate
        );
      }

      if (url.pathname === '/tiers') {
        const ctx = await loadViewerContext(request, env, url);
        const selectedTier = url.searchParams.get('level') || ctx.viewer.member?.tierCode || 'L0';
        const rawTrack = url.searchParams.get('track');
        const selectedTrack = rawTrack
          ? normalizeTrackParam(rawTrack, 'exploring')
          : ctx.viewer.member?.track || 'revenue_led';
        return htmlResponse(
          renderTiersPage({
            selectedTier,
            selectedTrack,
            hudHidden: ctx.hudHidden,
            mainSiteUrl,
            viewer: ctx.viewer,
            pathWithQuery,
          }),
          200,
          ctx.isPrivate
        );
      }

      if (url.pathname === '/leaderboard') {
        const ctx = await loadViewerContext(request, env, url);
        const parsedSeg = parseLeaderboardSegment(url.searchParams.get('segment'));
        const segment = parsedSeg.ok ? parsedSeg.segment : 'overall';
        const windowRaw = url.searchParams.get('window') ?? url.searchParams.get('days');
        const windowDays = windowRaw === '90' ? 90 : clampInt(windowRaw ? Number.parseInt(windowRaw, 10) : 30, 30, 7, 90);
        const members = env.DB
          ? await listSegmentedLeaderboard(env, { segment, windowDays, limit: 50 })
          : [];
        return htmlResponse(
          renderLeaderboardPage({
            members,
            segment,
            windowDays,
            hudHidden: ctx.hudHidden,
            mainSiteUrl,
            viewer: ctx.viewer,
            pathWithQuery,
          }),
          200,
          ctx.isPrivate
        );
      }

      if (url.pathname === '/trophies') {
        const ctx = await loadViewerContext(request, env, url);
        const requestedHandle = (url.searchParams.get('handle') || '').trim();
        const targetHandle = requestedHandle || ctx.viewer.member?.handle || null;
        const memberTrophies = targetHandle ? await getMemberTrophies(env, targetHandle) : null;
        return htmlResponse(
          renderTrophiesPage({
            catalog: TROPHY_CATALOG,
            earnedBadges: memberTrophies?.earnedBadges ?? [],
            totalRenown: memberTrophies?.totalRenown ?? 0,
            streak: memberTrophies?.streak ?? null,
            targetHandle: memberTrophies ? memberTrophies.handle : null,
            hudHidden: ctx.hudHidden,
            mainSiteUrl,
            viewer: ctx.viewer,
            pathWithQuery,
          }),
          200,
          ctx.isPrivate
        );
      }

      if (url.pathname === '/quests' || url.pathname === '/adventures') {
        const ctx = await loadViewerContext(request, env, url);
        const memberHandle = ctx.viewer.member?.handle;
        const [adventures, bounties] = await Promise.all([
          listAdventures(env, memberHandle),
          listBounties(env, memberHandle),
        ]);
        return htmlResponse(
          renderQuestsPage({
            adventures,
            openQuests: bounties.openQuests,
            hudHidden: ctx.hudHidden,
            mainSiteUrl,
            viewer: ctx.viewer,
          }),
          200,
          ctx.isPrivate
        );
      }

      if (url.pathname === '/search') {
        const ctx = await loadViewerContext(request, env, url);
        const q = url.searchParams.get('q') || '';
        const searchRes = await searchTopics(env, q, { limit: 20 });
        return htmlResponse(
          renderSearchPage({
            query: searchRes.query,
            results: searchRes.results,
            engine: searchRes.engine,
            hudHidden: ctx.hudHidden,
            mainSiteUrl,
            viewer: ctx.viewer,
            pathWithQuery,
          }),
          200,
          ctx.isPrivate
        );
      }

      if (url.pathname.startsWith('/halls/')) {
        const ctx = await loadViewerContext(request, env, url);
        const slug = url.pathname.slice('/halls/'.length).replace(/\/+$/, '');
        if (Object.hasOwn(LEGACY_REGION_ALIASES, slug)) {
          return new Response(null, {
            status: 301,
            headers: {
              location: `/halls/${LEGACY_REGION_ALIASES[slug]}${url.search}`,
              'cache-control': 'public, max-age=3600',
            },
          });
        }
        const hall = await getHallBySlug(env, slug);
        if (!hall) {
          return htmlResponse(
            renderNotFoundPage({
              heading: 'Hall not found',
              message: 'That Guildalf hall does not exist.',
              hudHidden: ctx.hudHidden,
              mainSiteUrl,
              viewer: ctx.viewer,
            }),
            404,
            ctx.isPrivate
          );
        }
        const topics = await listTopics(env, { hallSlug: slug, limit: 25 });
        return htmlResponse(
          renderHallPage({ hall, topics, hudHidden: ctx.hudHidden, mainSiteUrl, viewer: ctx.viewer }),
          200,
          ctx.isPrivate
        );
      }

      if (url.pathname.startsWith('/topics/')) {
        const ctx = await loadViewerContext(request, env, url);
        const idNum = Number.parseInt(url.pathname.slice('/topics/'.length).replace(/\/+$/, ''), 10);
        const detail = await getTopicDetail(env, idNum);
        if (!detail) {
          return htmlResponse(
            renderNotFoundPage({
              heading: 'Topic not found',
              message: 'That Guildalf discussion thread could not be found.',
              hudHidden: ctx.hudHidden,
              mainSiteUrl,
              viewer: ctx.viewer,
            }),
            404,
            ctx.isPrivate
          );
        }
        return htmlResponse(
          renderTopicPage({
            topic: detail.topic,
            replies: detail.replies,
            hudHidden: ctx.hudHidden,
            mainSiteUrl,
            viewer: ctx.viewer,
          }),
          200,
          ctx.isPrivate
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

export async function handleRequest(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil(promise: Promise<unknown>): void }
): Promise<Response> {
  const routed = await routeRequest(request, env, ctx);
  const response = await maybeRotateLegacySessionCookie(request, env, routed);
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
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx?: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<Response> {
    return handleRequest(request, env, ctx);
  },
  async email(
    message: ForwardableEmailMessageLike,
    env: WorkerEnv,
    _ctx?: unknown
  ): Promise<void> {
    await handleInboundEmail(message, env);
  },
  async scheduled(
    _controller: unknown,
    env: WorkerEnv,
    ctx?: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<void> {
    const task = pruneGuildPqAuthRecords(env);
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(task);
    } else {
      await task;
    }
  },
};
