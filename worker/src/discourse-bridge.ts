// SPDX-License-Identifier: Apache-2.0
// Isolated Apache-2.0 webhook bridge from optional Discourse Adventure to Guildalf D1 Sparks Karma.

import { recordSparkEvent, type WorkerEnv } from './db.ts';
import {
  CANONICAL_REGIONS,
  KARMA_WEIGHTS,
  readBoundedText,
  scoreWelcomeNewcomer,
  verifyHmacSha256,
  type KarmaEventType,
} from './domain.ts';

export const DISCOURSE_BRIDGE_VERSION = '0.2.0';

export type DiscourseSupportedEvent = 'topic_solved' | 'post_created' | 'user_badge_granted';

export interface DiscourseBridgeEnv extends WorkerEnv {
  DISCOURSE_WEBHOOK_SECRET?: string;
}

export interface ParsedDiscourseKarmaEvent {
  discourseEvent: DiscourseSupportedEvent;
  handle: string;
  eventType: KarmaEventType;
  points: number;
  regionId: string | null;
  sourceRef: string;
  eventId: string;
}

export type DiscourseParseResult =
  | { ok: true; action: 'award'; event: ParsedDiscourseKarmaEvent }
  | { ok: true; action: 'skip'; reason: string }
  | { ok: false; status: number; error: string };

const BADGE_EVENT_MAP: Readonly<Record<string, KarmaEventType>> = {
  solved: 'accepted_solution',
  'accepted-solution': 'accepted_solution',
  'first-solution': 'accepted_solution',
  'nice-answer': 'accepted_solution',
  'good-answer': 'accepted_solution',
  'great-answer': 'accepted_solution',
  welcome: 'welcome_newcomer',
  welcomer: 'welcome_newcomer',
  'newcomer-welcome': 'welcome_newcomer',
  'guild-welcomer': 'welcome_newcomer',
  'region-event': 'region_event',
  'meetup-attendee': 'region_event',
  'event-checkin': 'region_event',
  'peer-kudos': 'peer_kudos',
  'thank-you': 'peer_kudos',
  helpful: 'peer_kudos',
  appreciated: 'peer_kudos',
  admired: 'peer_kudos',
  'guildalf-kudos': 'peer_kudos',
  'sparks-kudos': 'peer_kudos',
  'merged-oss-pr': 'merged_oss_pr',
  'oss-contributor': 'merged_oss_pr',
  'open-source-contributor': 'merged_oss_pr',
};

const VALID_KARMA_EVENT_TYPES = new Set<string>(Object.keys(KARMA_WEIGHTS));

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function firstString(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed) return trimmed;
    }
  }
  return '';
}

function firstEntityId(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isSafeInteger(candidate) && candidate > 0) {
      return String(candidate);
    }
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed) return trimmed;
    }
  }
  return '';
}

function isSystemOrBotHandle(handle: string, userObj?: Record<string, unknown>): boolean {
  const lower = handle.toLowerCase();
  if (lower === 'system' || lower === 'discobot' || lower === 'guildalf-steward') {
    return true;
  }
  if (userObj?.is_ai_agent === true) {
    return true;
  }
  if (typeof userObj?.id === 'number' && userObj.id <= 0) {
    return true;
  }
  return false;
}

/** Normalizes `X-Discourse-Event-Signature` to lowercase `sha256=<hex>` when valid. */
export function resolveDiscourseSignature(rawHeader: string | null): string | null {
  if (!rawHeader) return null;
  const trimmed = rawHeader.trim();
  if (!/^sha256=[0-9a-f]{64}$/i.test(trimmed)) {
    return null;
  }
  return `sha256=${trimmed.slice(7).toLowerCase()}`;
}

/** Resolves canonical Discourse event name from headers and optional payload fallback. */
export function parseDiscourseEventName(
  headers: Pick<Headers, 'get'>,
  payload?: Record<string, unknown>
): string | null {
  const eventHeader = firstString(headers.get('x-discourse-event'));
  const typeHeader = firstString(headers.get('x-discourse-event-type'));
  const bodyEvent = firstString(payload?.event);
  const raw = (eventHeader || typeHeader || bodyEvent).toLowerCase();

  if (!raw) return null;
  if (raw === 'solved' || raw === 'accepted_solution' || (typeHeader.toLowerCase() === 'solved' && raw === 'accepted')) {
    return 'topic_solved';
  }
  return raw;
}

/** Extracts a canonical Colorado region slug from Discourse category, topic, tags, or payload fields. */
export function extractDiscourseRegionId(payload: Record<string, unknown>): string | null {
  const topic = asRecord(payload.topic);
  const post = asRecord(payload.post);
  const userBadge = asRecord(payload.user_badge);
  const badge = asRecord(userBadge?.badge) || asRecord(payload.badge);

  const candidates = [
    firstString(payload.region_id),
    firstString(topic?.region_id),
    firstString(post?.region_id),
    firstString(topic?.category_slug),
    firstString(post?.category_slug),
    firstString(payload.category_slug),
    firstString(badge?.slug),
  ];

  for (const candidate of candidates) {
    const normalized = candidate.toLowerCase();
    if (CANONICAL_REGIONS.includes(normalized)) {
      return normalized;
    }
  }

  for (const tagList of [topic?.tags, post?.tags, payload.tags]) {
    if (!Array.isArray(tagList)) continue;
    for (const tag of tagList) {
      const normalized = typeof tag === 'string' ? tag.trim().toLowerCase() : '';
      if (CANONICAL_REGIONS.includes(normalized)) {
        return normalized;
      }
    }
  }

  return null;
}

/** Maps a Discourse badge slug/name or explicit Guildalf override to a canonical KarmaEventType. */
export function mapBadgeToKarmaEventType(
  badgeSlugOrName: string,
  explicitEventType?: string
): KarmaEventType | null {
  if (explicitEventType && VALID_KARMA_EVENT_TYPES.has(explicitEventType)) {
    return explicitEventType as KarmaEventType;
  }
  const normalized = badgeSlugOrName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!normalized) return null;
  if (CANONICAL_REGIONS.includes(normalized)) {
    return 'region_event';
  }
  return BADGE_EVENT_MAP[normalized] ?? null;
}

function parseTopicSolvedPayload(
  payload: Record<string, unknown>,
  eventIdHeader?: string | null
): DiscourseParseResult {
  const topic = asRecord(payload.topic);
  const post = asRecord(payload.post);
  const solved = asRecord(payload.solved);
  const solutionUser =
    asRecord(solved?.solution_user) ||
    asRecord(post?.user) ||
    asRecord(topic?.accepted_answer) ||
    asRecord(payload.user);

  const handle = firstString(
    solved?.solution_username,
    solutionUser?.username,
    post?.username,
    solved?.username,
    payload.username
  );
  if (!handle) {
    return { ok: false, status: 400, error: 'missing_member_handle' };
  }
  if (isSystemOrBotHandle(handle, solutionUser)) {
    return { ok: true, action: 'skip', reason: 'system_or_bot_user' };
  }

  const topicAuthor = firstString(
    topic?.author_username,
    asRecord(topic?.created_by)?.username,
    payload.topic_author_username
  );
  if (topicAuthor && topicAuthor === handle) {
    return { ok: true, action: 'skip', reason: 'self_award_blocked' };
  }

  const entityId = firstEntityId(
    topic?.id,
    solved?.topic_id,
    post?.topic_id,
    payload.topic_id,
    post?.id,
    solved?.id,
    payload.id,
    eventIdHeader
  );
  if (!entityId) {
    return { ok: false, status: 400, error: 'missing_event_id' };
  }

  return {
    ok: true,
    action: 'award',
    event: {
      discourseEvent: 'topic_solved',
      handle,
      eventType: 'accepted_solution',
      points: KARMA_WEIGHTS.accepted_solution,
      regionId: extractDiscourseRegionId(payload),
      sourceRef: `discourse:topic_solved:${entityId}`,
      eventId: entityId,
    },
  };
}

function parsePostCreatedPayload(
  payload: Record<string, unknown>,
  eventIdHeader?: string | null,
  priorWelcomesToday = 0
): DiscourseParseResult {
  const post = asRecord(payload.post) || payload;
  const topic = asRecord(payload.topic);
  const userObj = asRecord(post.user) || asRecord(payload.user);

  const handle = firstString(post.username, userObj?.username, payload.username);
  const topicAuthor = firstString(
    post.topic_author_username,
    topic?.author_username,
    asRecord(topic?.created_by)?.username,
    payload.topic_author_username,
    payload.newcomer_handle
  );

  const postNumber = typeof post.post_number === 'number' ? post.post_number : undefined;
  const explicitWelcome =
    payload.is_welcome === true ||
    payload.welcome_newcomer === true ||
    post.is_welcome === true ||
    post.newcomer_welcome === true ||
    topic?.is_welcome === true ||
    Boolean(firstString(payload.newcomer_handle));

  const categorySlug = firstString(
    post.category_slug,
    topic?.category_slug,
    payload.category_slug
  ).toLowerCase();
  const topicSlug = firstString(
    post.topic_slug,
    topic?.slug,
    topic?.title,
    payload.topic_slug
  ).toLowerCase();

  const inWelcomeHall =
    ['tavern', 'guild-tavern', 'welcome', 'introductions'].includes(categorySlug) ||
    /\b(welcome|intro|introductions|tavern|newcomer)\b/i.test(topicSlug);

  const isWelcomeReply =
    explicitWelcome || (inWelcomeHall && (postNumber === undefined || postNumber > 1));

  if (!isWelcomeReply) {
    return { ok: true, action: 'skip', reason: 'not_a_welcome_post' };
  }
  if (!handle) {
    return { ok: false, status: 400, error: 'missing_member_handle' };
  }
  if (isSystemOrBotHandle(handle, userObj)) {
    return { ok: true, action: 'skip', reason: 'system_or_bot_user' };
  }
  if (topicAuthor && topicAuthor === handle) {
    return { ok: true, action: 'skip', reason: 'self_award_blocked' };
  }

  const entityId = firstEntityId(post.id, payload.post_id, payload.id, eventIdHeader);
  if (!entityId) {
    return { ok: false, status: 400, error: 'missing_event_id' };
  }

  const points = scoreWelcomeNewcomer(priorWelcomesToday);
  if (points <= 0) {
    return { ok: true, action: 'skip', reason: 'daily_welcome_cap_reached' };
  }

  return {
    ok: true,
    action: 'award',
    event: {
      discourseEvent: 'post_created',
      handle,
      eventType: 'welcome_newcomer',
      points,
      regionId: extractDiscourseRegionId(payload),
      sourceRef: `discourse:post_created:${entityId}`,
      eventId: entityId,
    },
  };
}

function parseUserBadgeGrantedPayload(
  payload: Record<string, unknown>,
  eventIdHeader?: string | null,
  priorWelcomesToday = 0
): DiscourseParseResult {
  const userBadge = asRecord(payload.user_badge) || payload;
  const badge = asRecord(userBadge.badge) || asRecord(payload.badge);
  const userObj = asRecord(userBadge.user) || asRecord(payload.user);
  const grantedBy = asRecord(userBadge.granted_by) || asRecord(payload.granted_by);

  const badgeIdentifier = firstString(
    badge?.slug,
    userBadge.badge_slug,
    badge?.name,
    userBadge.badge_name,
    payload.badge_slug,
    payload.badge_name
  );
  const explicitEventType = firstString(
    userBadge.guildalf_event_type,
    badge?.guildalf_event_type,
    payload.guildalf_event_type
  );
  const eventType = mapBadgeToKarmaEventType(badgeIdentifier, explicitEventType);
  if (!eventType) {
    return { ok: true, action: 'skip', reason: 'unmapped_badge' };
  }

  const handle = firstString(userObj?.username, userBadge.username, payload.username);
  if (!handle) {
    return { ok: false, status: 400, error: 'missing_member_handle' };
  }
  if (isSystemOrBotHandle(handle, userObj)) {
    return { ok: true, action: 'skip', reason: 'system_or_bot_user' };
  }

  const giverHandle = firstString(
    grantedBy?.username,
    userBadge.granted_by_username,
    payload.giver_handle
  );
  if (giverHandle && giverHandle === handle) {
    return { ok: true, action: 'skip', reason: 'self_award_blocked' };
  }

  const entityId = firstEntityId(userBadge.id, payload.user_badge_id, payload.id, eventIdHeader);
  if (!entityId) {
    return { ok: false, status: 400, error: 'missing_event_id' };
  }

  const points =
    eventType === 'welcome_newcomer'
      ? scoreWelcomeNewcomer(priorWelcomesToday)
      : KARMA_WEIGHTS[eventType];
  if (points <= 0) {
    return { ok: true, action: 'skip', reason: 'daily_welcome_cap_reached' };
  }

  return {
    ok: true,
    action: 'award',
    event: {
      discourseEvent: 'user_badge_granted',
      handle,
      eventType,
      points,
      regionId: extractDiscourseRegionId(payload),
      sourceRef: `discourse:user_badge_granted:${entityId}`,
      eventId: entityId,
    },
  };
}

/** Pure parser converting verified Discourse webhook JSON into a Guildalf Karma award or skip decision. */
export function parseDiscourseWebhookPayload(input: {
  eventName: string | null;
  eventIdHeader?: string | null;
  payload: Record<string, unknown>;
  priorWelcomesToday?: number;
}): DiscourseParseResult {
  const { eventName, eventIdHeader, payload, priorWelcomesToday = 0 } = input;
  if (eventName === 'topic_solved') {
    return parseTopicSolvedPayload(payload, eventIdHeader);
  }
  if (eventName === 'post_created') {
    return parsePostCreatedPayload(payload, eventIdHeader, priorWelcomesToday);
  }
  if (eventName === 'user_badge_granted') {
    return parseUserBadgeGrantedPayload(payload, eventIdHeader, priorWelcomesToday);
  }
  return { ok: true, action: 'skip', reason: 'unsupported_event' };
}

async function resolveD1WelcomeScoring(
  env: DiscourseBridgeEnv,
  event: ParsedDiscourseKarmaEvent
): Promise<{ action: 'award'; points: number } | { action: 'duplicate' } | { action: 'skip'; reason: string }> {
  if (!env.DB) {
    return { action: 'award', points: event.points };
  }

  const existing = await env.DB.prepare(
    `SELECT 1 AS found
     FROM spark_events
     WHERE member_handle = ?1 AND event_type = ?2 AND source_ref = ?3
     LIMIT 1`
  )
    .bind(event.handle, event.eventType, event.sourceRef)
    .first<{ found: number }>();

  if (existing) {
    return { action: 'duplicate' };
  }

  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS c
     FROM spark_events
     WHERE member_handle = ?1
       AND event_type = 'welcome_newcomer'
       AND created_at >= strftime('%Y-%m-%dT00:00:00Z', 'now')`
  )
    .bind(event.handle)
    .first<{ c: number }>();

  const points = scoreWelcomeNewcomer(Number(row?.c || 0));
  if (points <= 0) {
    return { action: 'skip', reason: 'daily_welcome_cap_reached' };
  }
  return { action: 'award', points };
}

/**
 * Handles signed Discourse webhook requests (`POST /webhooks/discourse`) across the HTTP boundary.
 * Verifies `X-Discourse-Event-Signature` (`sha256=<hex>`), filters private fields, and writes
 * deduplicated Sparks events (`sourceRef = "discourse:<event>:<id>"`) into D1.
 */
export async function handleDiscourseWebhook(
  request: Request,
  env: DiscourseBridgeEnv
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'method_not_allowed' }, 405);
  }

  const bodyResult = await readBoundedText(request);
  if (!bodyResult.ok) {
    return jsonResponse({ error: bodyResult.error }, bodyResult.status);
  }

  const signature = resolveDiscourseSignature(request.headers.get('x-discourse-event-signature'));
  const valid = await verifyHmacSha256(env.DISCOURSE_WEBHOOK_SECRET, bodyResult.text, signature);
  if (!valid) {
    return jsonResponse({ error: 'invalid_signature' }, 401);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return jsonResponse({ error: 'invalid_json' }, 400);
  }

  const payload = asRecord(parsedJson);
  if (!payload) {
    return jsonResponse({ error: 'invalid_json' }, 400);
  }

  const eventName = parseDiscourseEventName(request.headers, payload);
  const eventIdHeader = request.headers.get('x-discourse-event-id');
  const priorWelcomesHint =
    !env.DB && typeof payload.prior_welcomes_today === 'number'
      ? Math.max(0, Math.trunc(payload.prior_welcomes_today))
      : 0;

  const parsed = parseDiscourseWebhookPayload({
    eventName,
    eventIdHeader,
    payload,
    priorWelcomesToday: priorWelcomesHint,
  });

  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error }, parsed.status);
  }
  if (parsed.action === 'skip') {
    return jsonResponse({ status: 'skipped', reason: parsed.reason }, 202);
  }

  const event = parsed.event;
  let finalPoints = event.points;

  if (event.eventType === 'welcome_newcomer' && env.DB) {
    const scoring = await resolveD1WelcomeScoring(env, event);
    if (scoring.action === 'duplicate') {
      return jsonResponse({
        status: 'duplicate',
        discourse_event: event.discourseEvent,
        event_type: event.eventType,
        handle: event.handle,
        region_id: event.regionId,
        source_ref: event.sourceRef,
        points: 0,
        storage: 'd1',
      });
    }
    if (scoring.action === 'skip') {
      return jsonResponse({ status: 'skipped', reason: scoring.reason }, 202);
    }
    finalPoints = scoring.points;
  }

  const recorded = await recordSparkEvent(env, {
    handle: event.handle,
    eventType: event.eventType,
    points: finalPoints,
    regionId: event.regionId,
    sourceRef: event.sourceRef,
  });

  console.log(
    JSON.stringify({
      message: 'processed_discourse_webhook_karma',
      discourseEvent: event.discourseEvent,
      eventType: event.eventType,
      handle: event.handle,
      sourceRef: event.sourceRef,
      status: recorded.status,
      points: recorded.points,
    })
  );

  return jsonResponse({
    status: recorded.status,
    discourse_event: event.discourseEvent,
    event_type: event.eventType,
    handle: event.handle,
    region_id: event.regionId,
    source_ref: event.sourceRef,
    points: recorded.points,
    storage: env.DB ? 'd1' : 'memory',
  });
}
