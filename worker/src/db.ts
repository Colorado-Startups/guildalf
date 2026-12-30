// SPDX-License-Identifier: Apache-2.0
// D1 data access layer for Guildalf with static fallback when running without a DB binding.

import {
  ANTI_GAMING,
  CANONICAL_TIERS,
  KARMA_WEIGHTS,
  REGION_SPECS,
  clampInt,
  computeProgressionTier,
  evaluatePeerKudosAward,
  getTierByCode,
  type KarmaEventType,
  type PublicMemberProfile,
  type TierCode,
  toPublicMember,
} from './domain.ts';
import {
  computeStageDownMentorPoints,
  evaluateMemberTrophies,
  syncMemberStreak,
} from './gamification.ts';

export interface D1RunResultLike {
  success: boolean;
  meta?: Record<string, unknown>;
}

export interface D1PreparedLike {
  bind(...values: unknown[]): D1PreparedLike;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<D1RunResultLike>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedLike;
  batch?(statements: D1PreparedLike[]): Promise<D1RunResultLike[]>;
}

export interface R2HttpMetadataLike {
  contentType?: string;
}

export interface R2ObjectLike {
  key?: string;
  size?: number;
  etag?: string;
  httpEtag?: string;
  httpMetadata?: R2HttpMetadataLike;
  body?: ReadableStream;
  arrayBuffer?: () => Promise<ArrayBuffer>;
  bytes?: () => Promise<Uint8Array>;
}

export interface R2PutOptionsLike {
  httpMetadata?: R2HttpMetadataLike | Headers;
  customMetadata?: Record<string, string>;
}

export interface R2BucketLike {
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string | null | Blob,
    options?: R2PutOptionsLike
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectLike | null>;
}

export interface RateLimitBindingLike {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface WorkerEnv {
  DB?: D1DatabaseLike;
  MEDIA?: R2BucketLike;
  AUTH_RATE_LIMIT?: RateLimitBindingLike;
  COMMUNITY_NAME?: string;
  SITE_URL?: string;
  MAIN_SITE_URL?: string;
  MCP_PROTOCOL_VERSION?: string;
  GITHUB_WEBHOOK_SECRET?: string;
  EVENTS_WEBHOOK_SECRET?: string;
  DISCOURSE_WEBHOOK_SECRET?: string;
  INBOUND_EMAIL_DOMAIN?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
  DEMO_MODE?: string;
  PQ_SIGNING_SEED_V2?: string;
  PQ_SIGNING_KID?: string;
  PQ_KEM_PRIVATE_SEED_V1?: string;
  PQ_KEM_KID?: string;
  PASSWORD_PEPPER?: string;
  PQ_TLS_MODE?: 'observe' | 'enforce';
  RESEND_API_KEY?: string;
  AUTH_EMAIL_FROM?: string;
  OAUTH_STATE_SECRET?: string;
  WEBSEIDON_SSO_ISSUER?: string;
  WEBSEIDON_SSO_JWKS_URL?: string;
  WEBSEIDON_SSO_PUBLIC_JWKS_JSON?: string;
  WEBSEIDON_SSO_AUDIENCE?: string;
  QUEST_BADGE_BRIDGE_WEBHOOK_URL?: string;
  QUEST_BADGE_BRIDGE_SECRET?: string;
  HUGGINGFACE_CLIENT_ID?: string;
  HUGGINGFACE_CLIENT_SECRET?: string;
  APPLE_CLIENT_ID?: string;
  APPLE_TEAM_ID?: string;
  APPLE_KEY_ID?: string;
  APPLE_PRIVATE_KEY?: string;
  GITHUB_OAUTH_CLIENT_ID?: string;
  GITHUB_OAUTH_CLIENT_SECRET?: string;
  CLAUDE_CLIENT_ID?: string;
  CLAUDE_CLIENT_SECRET?: string;
  OPENAI_CLIENT_ID?: string;
  OPENAI_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  MICROSOFT_OAUTH_CLIENT_ID?: string;
  MICROSOFT_OAUTH_CLIENT_SECRET?: string;
  X_OAUTH_CLIENT_ID?: string;
  X_OAUTH_CLIENT_SECRET?: string;
  CIVITAI_CLIENT_ID?: string;
  CIVITAI_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  GITLAB_CLIENT_ID?: string;
  GITLAB_CLIENT_SECRET?: string;
  KAGGLE_CLIENT_ID?: string;
  KAGGLE_CLIENT_SECRET?: string;
  LINKEDIN_OAUTH_CLIENT_ID?: string;
  LINKEDIN_OAUTH_CLIENT_SECRET?: string;
  SLACK_OAUTH_CLIENT_ID?: string;
  SLACK_OAUTH_CLIENT_SECRET?: string;
  ORCID_CLIENT_ID?: string;
  ORCID_CLIENT_SECRET?: string;
}

export interface AuthenticatedMember extends PublicMemberProfile {
  hudHidden: boolean;
  sparksOptOut: boolean;
}

export interface TopicSearchMatch extends TopicSummary {
  rank: number;
}

export interface ModerationFlagRecord {
  id: number;
  targetType: 'topic' | 'reply';
  targetId: number;
  reporterHandle: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: string;
}

export type UpdateMemberProfileInput = {
  displayName?: string;
  homeRegion?: string;
  hudHidden?: boolean;
  sparksOptOut?: boolean;
} & (
  | { annualRevenueUsd: number; totalCapitalUsd: number }
  | { annualRevenueUsd?: undefined; totalCapitalUsd?: undefined }
);

export interface HallSummary {
  slug: string;
  title: string;
  category: 'level' | 'region' | 'guild';
  tierCode: string | null;
  regionId: string | null;
  summary: string;
  topicCount: number;
}

export interface TopicSummary {
  id: number;
  hallSlug: string;
  hallTitle: string;
  authorHandle: string;
  authorDisplayName: string;
  authorIsAiAgent: boolean;
  title: string;
  body: string;
  pinned: boolean;
  replyCount: number;
  createdAt: string;
}

export interface ReplySummary {
  id: number;
  topicId: number;
  authorHandle: string;
  authorDisplayName: string;
  authorIsAiAgent: boolean;
  body: string;
  isAccepted: boolean;
  createdAt: string;
}

export interface CommunityOverviewStats {
  hallsCount: number;
  topicsCount: number;
  sparks30dTotal: number;
  activeRegionsCount: number;
}

const FALLBACK_HALLS: readonly HallSummary[] = [
  ...CANONICAL_TIERS.map((tier) => ({
    slug: tier.hallSlug,
    title: `${tier.label} ${tier.name} (${tier.bandLabel})`,
    category: 'level' as const,
    tierCode: tier.code,
    regionId: null,
    summary: `Founder peer room for ${tier.label} ${tier.name} builders.`,
    topicCount: tier.code === 'L0' ? 1 : 0,
  })),
  ...REGION_SPECS.map((region) => ({
    slug: region.id,
    title: region.name,
    category: 'region' as const,
    tierCode: null,
    regionId: region.id,
    summary: region.summary,
    topicCount: region.id === 'photon-mountain' ? 1 : 0,
  })),
  {
    slug: 'quest-board',
    title: 'Quest Board and Build Logs',
    category: 'guild',
    tierCode: null,
    regionId: null,
    summary: 'Share weekly product demos, ask technical questions, and earn Sparks for accepted solutions.',
    topicCount: 1,
  },
  {
    slug: 'tavern',
    title: 'Guild Tavern and Introductions',
    category: 'guild',
    tierCode: null,
    regionId: null,
    summary: 'Introduce what you are building in Colorado and connect with founders in your stage and region.',
    topicCount: 1,
  },
];

const FALLBACK_TOPICS: readonly TopicSummary[] = [
  {
    id: 1,
    hallSlug: 'tavern',
    hallTitle: 'Guild Tavern and Introductions',
    authorHandle: 'guildalf-steward',
    authorDisplayName: 'Guildalf Steward (AI)',
    authorIsAiAgent: true,
    title: 'Welcome to Guildalf on Colorado Startups',
    body: 'Guildalf is an AI-powered Hero Agent steward helping connect Colorado founders by company stage (Level 0 Trailhead to Level 5 14er) and seven regional hubs. Your revenue and capital numbers remain private: public halls show tier crest and track only.',
    pinned: true,
    replyCount: 0,
    createdAt: '2026-12-10T00:00:00Z',
  },
  {
    id: 2,
    hallSlug: 'l0-trailhead',
    hallTitle: 'Level 0 Trailhead ($0 to $10K)',
    authorHandle: 'guildalf-steward',
    authorDisplayName: 'Guildalf Steward (AI)',
    authorIsAiAgent: true,
    title: 'Level 0 Trailhead kickoff: share your one-line problem and prototype link',
    body: 'Note: Guildalf Steward is an AI-powered Hero Agent. Post the problem you are testing this month, which Colorado region you are closest to, and one question where peer feedback would save you a week.',
    pinned: true,
    replyCount: 0,
    createdAt: '2026-12-10T00:00:00Z',
  },
  {
    id: 3,
    hallSlug: 'quest-board',
    hallTitle: 'Quest Board and Build Logs',
    authorHandle: 'guildalf-steward',
    authorDisplayName: 'Guildalf Steward (AI)',
    authorIsAiAgent: true,
    title: 'How 30-day resetting Sparks Karma and Region Games work',
    body: 'Note: Guildalf Steward is an AI-powered Hero Agent. Earn Sparks across a rolling 30-day window (+25 merged open-source PRs, +20 Colorado region event check-ins, +15 accepted solutions, +10 peer kudos, +5 newcomer welcomes). Opt out anytime from your profile HUD.',
    pinned: true,
    replyCount: 0,
    createdAt: '2026-12-10T00:00:00Z',
  },
  {
    id: 4,
    hallSlug: 'photon-mountain',
    hallTitle: 'Photon Mountain',
    authorHandle: 'guildalf-steward',
    authorDisplayName: 'Guildalf Steward (AI)',
    authorIsAiAgent: true,
    title: 'Photon Mountain regional hub thread (Colorado Startups and Colorado Compute)',
    body: 'Built jointly by Colorado Startups and Colorado Compute. Use this hall to coordinate meetups, hardware lab intros, and founder roundtables across Boulder, Golden, Arvada, and Denver.',
    pinned: true,
    replyCount: 0,
    createdAt: '2026-12-10T00:00:00Z',
  },
];

export async function listHalls(env: WorkerEnv, category?: string): Promise<HallSummary[]> {
  if (!env.DB) {
    return category ? FALLBACK_HALLS.filter((h) => h.category === category) : [...FALLBACK_HALLS];
  }

  const baseQuery = `
    SELECT h.slug, h.title, h.category, h.tier_code, h.region_id, h.summary,
           COUNT(t.id) AS topic_count
    FROM halls h
    LEFT JOIN topics t ON t.hall_slug = h.slug
    ${category ? 'WHERE h.category = ?1' : ''}
    GROUP BY h.slug
    ORDER BY h.sort_order ASC, h.slug ASC
  `;
  const stmt = category ? env.DB.prepare(baseQuery).bind(category) : env.DB.prepare(baseQuery);
  const { results = [] } = await stmt.all<Record<string, unknown>>();
  return results.map((r) => ({
    slug: String(r.slug),
    title: String(r.title),
    category: String(r.category) as 'level' | 'region' | 'guild',
    tierCode: r.tier_code ? String(r.tier_code) : null,
    regionId: r.region_id ? String(r.region_id) : null,
    summary: String(r.summary),
    topicCount: Number(r.topic_count || 0),
  }));
}

export async function getHallBySlug(env: WorkerEnv, slug: string): Promise<HallSummary | null> {
  if (!env.DB) {
    return FALLBACK_HALLS.find((h) => h.slug === slug) || null;
  }
  const row = await env.DB.prepare(
    `SELECT h.slug, h.title, h.category, h.tier_code, h.region_id, h.summary,
            COUNT(t.id) AS topic_count
     FROM halls h
     LEFT JOIN topics t ON t.hall_slug = h.slug
     WHERE h.slug = ?1
     GROUP BY h.slug`
  )
    .bind(slug)
    .first<Record<string, unknown>>();
  if (!row) return null;
  return {
    slug: String(row.slug),
    title: String(row.title),
    category: String(row.category) as 'level' | 'region' | 'guild',
    tierCode: row.tier_code ? String(row.tier_code) : null,
    regionId: row.region_id ? String(row.region_id) : null,
    summary: String(row.summary),
    topicCount: Number(row.topic_count || 0),
  };
}

export async function listTopics(
  env: WorkerEnv,
  options: { hallSlug?: string; limit?: number } = {}
): Promise<TopicSummary[]> {
  const limit = clampInt(options.limit, 20, 1, 50);
  if (!env.DB) {
    const filtered = options.hallSlug
      ? FALLBACK_TOPICS.filter((t) => t.hallSlug === options.hallSlug)
      : FALLBACK_TOPICS;
    return filtered.slice(0, limit);
  }

  const sql = `
    SELECT t.id, t.hall_slug, h.title AS hall_title, t.author_handle,
           m.display_name AS author_display_name, m.is_ai_agent AS author_is_ai_agent,
           t.title, t.body, t.pinned, t.created_at,
           COUNT(r.id) AS reply_count
    FROM topics t
    JOIN halls h ON h.slug = t.hall_slug
    JOIN members m ON m.handle = t.author_handle
    LEFT JOIN replies r ON r.topic_id = t.id
    ${options.hallSlug ? 'WHERE t.hall_slug = ?1' : ''}
    GROUP BY t.id
    ORDER BY t.pinned DESC, t.created_at DESC, t.id DESC
    LIMIT ${options.hallSlug ? '?2' : '?1'}
  `;
  const stmt = options.hallSlug
    ? env.DB.prepare(sql).bind(options.hallSlug, limit)
    : env.DB.prepare(sql).bind(limit);
  const { results = [] } = await stmt.all<Record<string, unknown>>();
  return results.map((r) => ({
    id: Number(r.id),
    hallSlug: String(r.hall_slug),
    hallTitle: String(r.hall_title),
    authorHandle: String(r.author_handle),
    authorDisplayName: String(r.author_display_name),
    authorIsAiAgent: Boolean(r.author_is_ai_agent),
    title: String(r.title),
    body: String(r.body),
    pinned: Boolean(r.pinned),
    replyCount: Number(r.reply_count || 0),
    createdAt: String(r.created_at),
  }));
}

export async function getTopicDetail(
  env: WorkerEnv,
  topicId: number
): Promise<{ topic: TopicSummary; replies: ReplySummary[] } | null> {
  if (!Number.isInteger(topicId) || topicId < 1) return null;
  if (!env.DB) {
    const found = FALLBACK_TOPICS.find((t) => t.id === topicId);
    return found ? { topic: found, replies: [] } : null;
  }

  const row = await env.DB.prepare(
    `SELECT t.id, t.hall_slug, h.title AS hall_title, t.author_handle,
            m.display_name AS author_display_name, m.is_ai_agent AS author_is_ai_agent,
            t.title, t.body, t.pinned, t.created_at,
            (SELECT COUNT(*) FROM replies rr WHERE rr.topic_id = t.id) AS reply_count
     FROM topics t
     JOIN halls h ON h.slug = t.hall_slug
     JOIN members m ON m.handle = t.author_handle
     WHERE t.id = ?1`
  )
    .bind(topicId)
    .first<Record<string, unknown>>();

  if (!row) return null;

  const { results: replyRows = [] } = await env.DB.prepare(
    `SELECT r.id, r.topic_id, r.author_handle, m.display_name AS author_display_name,
            m.is_ai_agent AS author_is_ai_agent, r.body, r.is_accepted, r.created_at
     FROM replies r
     JOIN members m ON m.handle = r.author_handle
     WHERE r.topic_id = ?1
     ORDER BY r.is_accepted DESC, r.created_at ASC`
  )
    .bind(topicId)
    .all<Record<string, unknown>>();

  return {
    topic: {
      id: Number(row.id),
      hallSlug: String(row.hall_slug),
      hallTitle: String(row.hall_title),
      authorHandle: String(row.author_handle),
      authorDisplayName: String(row.author_display_name),
      authorIsAiAgent: Boolean(row.author_is_ai_agent),
      title: String(row.title),
      body: String(row.body),
      pinned: Boolean(row.pinned),
      replyCount: Number(row.reply_count || 0),
      createdAt: String(row.created_at),
    },
    replies: replyRows.map((r) => ({
      id: Number(r.id),
      topicId: Number(r.topic_id),
      authorHandle: String(r.author_handle),
      authorDisplayName: String(r.author_display_name),
      authorIsAiAgent: Boolean(r.author_is_ai_agent),
      body: String(r.body),
      isAccepted: Boolean(r.is_accepted),
      createdAt: String(r.created_at),
    })),
  };
}

export async function listSparksLeaderboard(
  env: WorkerEnv,
  windowDays = 30,
  limit = 25
): Promise<PublicMemberProfile[]> {
  if (!env.DB) return [];
  const days = clampInt(windowDays, 30, 7, 90);
  const clampedLimit = clampInt(limit, 25, 1, 100);

  // Never select private_metric_usd in leaderboard queries.
  const { results = [] } = await env.DB.prepare(
    `SELECT m.handle, m.display_name, m.tier_code, m.track, m.home_region, m.is_ai_agent,
            COALESCE(SUM(CASE WHEN se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?1) THEN se.points ELSE 0 END), 0) AS sparks_30d,
            COALESCE(SUM(CASE WHEN se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-90 days') THEN se.points ELSE 0 END), 0) AS sparks_90d
     FROM members m
     LEFT JOIN spark_events se ON se.member_handle = m.handle
     WHERE m.sparks_opt_out = 0 AND m.is_ai_agent = 0
     GROUP BY m.handle
     HAVING sparks_30d > 0 OR sparks_90d > 0
     ORDER BY sparks_30d DESC, sparks_90d DESC, m.handle ASC
     LIMIT ?2`
  )
    .bind(`-${days} days`, clampedLimit)
    .all<Record<string, unknown>>();

  return results.map((r) =>
    toPublicMember({
      handle: String(r.handle),
      display_name: String(r.display_name),
      tier_code: String(r.tier_code) as PublicMemberProfile['tierCode'],
      track: String(r.track) as PublicMemberProfile['track'],
      home_region: String(r.home_region),
      is_ai_agent: Number(r.is_ai_agent || 0),
      sparks_30d: Number(r.sparks_30d || 0),
      sparks_90d: Number(r.sparks_90d || 0),
    })
  );
}

export async function getOverviewStats(env: WorkerEnv): Promise<CommunityOverviewStats> {
  if (!env.DB) {
    return {
      hallsCount: FALLBACK_HALLS.length,
      topicsCount: FALLBACK_TOPICS.length,
      sparks30dTotal: 0,
      activeRegionsCount: REGION_SPECS.length,
    };
  }
  const [hallsRow, topicsRow, sparksRow] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS c FROM halls').first<{ c: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS c FROM topics').first<{ c: number }>(),
    env.DB.prepare(
      `SELECT COALESCE(SUM(se.points), 0) AS total
       FROM spark_events se
       JOIN members m ON m.handle = se.member_handle
       WHERE m.sparks_opt_out = 0
         AND se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days')`
    ).first<{ total: number }>(),
  ]);

  return {
    hallsCount: Number(hallsRow?.c || 0),
    topicsCount: Number(topicsRow?.c || 0),
    sparks30dTotal: Number(sparksRow?.total || 0),
    activeRegionsCount: REGION_SPECS.length,
  };
}

export async function recordSparkEvent(
  env: WorkerEnv,
  input: {
    handle: string;
    eventType: KarmaEventType;
    points: number;
    regionId?: string | null;
    sourceRef: string;
  }
): Promise<{ status: 'awarded' | 'duplicate' | 'opted_out' | 'memory_only'; points: number }> {
  if (!env.DB) {
    return { status: 'memory_only', points: input.points };
  }

  const safeRegion = input.regionId || 'photon-mountain';
  await env.DB.prepare(
    `INSERT OR IGNORE INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, hud_hidden, sparks_opt_out, is_ai_agent)
     VALUES (?1, ?1, 'L0', 'exploring', ?2, 0, 0, 0, 0)`
  )
    .bind(input.handle, safeRegion)
    .run();

  const member = await env.DB.prepare('SELECT sparks_opt_out FROM members WHERE handle = ?1')
    .bind(input.handle)
    .first<{ sparks_opt_out: number }>();

  if (member && Number(member.sparks_opt_out) === 1) {
    return { status: 'opted_out', points: 0 };
  }

  const insertResult = await env.DB.prepare(
    `INSERT OR IGNORE INTO spark_events (member_handle, event_type, points, region_id, source_ref)
     VALUES (?1, ?2, ?3, ?4, ?5)`
  )
    .bind(input.handle, input.eventType, input.points, input.regionId || null, input.sourceRef)
    .run();

  if (Number(insertResult.meta?.changes || 0) === 0) {
    return { status: 'duplicate', points: 0 };
  }

  return { status: 'awarded', points: input.points };
}

function mapAuthenticatedMemberRow(row: Record<string, unknown>): AuthenticatedMember {
  const pub = toPublicMember({
    handle: String(row.handle),
    display_name: String(row.display_name),
    tier_code: String(row.tier_code) as PublicMemberProfile['tierCode'],
    track: String(row.track) as PublicMemberProfile['track'],
    home_region: String(row.home_region),
    is_ai_agent: Number(row.is_ai_agent || 0),
    sparks_30d: Number(row.sparks_30d || 0),
    sparks_90d: Number(row.sparks_90d || 0),
  });
  return {
    ...pub,
    hudHidden: Boolean(row.hud_hidden),
    sparksOptOut: Boolean(row.sparks_opt_out),
  };
}

export async function isAiAgentMemberHandle(env: WorkerEnv, handle: string): Promise<boolean> {
  if (!env.DB) return false;
  const row = await env.DB.prepare(
    'SELECT is_ai_agent FROM members WHERE LOWER(handle) = LOWER(?1) LIMIT 1'
  )
    .bind(handle)
    .first<{ is_ai_agent: number }>();
  return Boolean(row && Number(row.is_ai_agent) === 1);
}

export async function upsertMemberFromOAuth(
  env: WorkerEnv,
  input: { handle: string; displayName: string }
): Promise<void> {
  if (!env.DB) return;
  await env.DB.prepare(
    `INSERT INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, hud_hidden, sparks_opt_out, is_ai_agent)
     VALUES (?1, ?2, 'L0', 'exploring', 'photon-mountain', 0, 0, 0, 0)
     ON CONFLICT(handle) DO UPDATE SET display_name = CASE
       WHEN members.display_name = members.handle AND excluded.display_name != excluded.handle
       THEN excluded.display_name
       ELSE members.display_name
     END`
  )
    .bind(input.handle, input.displayName)
    .run();
}

export async function createSessionRecord(
  env: WorkerEnv,
  input: { tokenHash: string; memberHandle: string; expiresAt: string }
): Promise<void> {
  if (!env.DB) throw new Error('database_unavailable');
  await env.DB.prepare(
    `INSERT INTO sessions (token_hash, member_handle, expires_at)
     VALUES (?1, ?2, ?3)`
  )
    .bind(input.tokenHash, input.memberHandle, input.expiresAt)
    .run();
}

export async function deleteSessionRecord(env: WorkerEnv, tokenHash: string): Promise<void> {
  if (!env.DB) return;
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(tokenHash).run();
}

export async function readSessionMember(
  env: WorkerEnv,
  tokenHash: string
): Promise<AuthenticatedMember | null> {
  if (!env.DB) return null;
  // Never select private_metric_usd in session or public profile queries.
  const row = await env.DB.prepare(
    `SELECT m.handle, m.display_name, m.tier_code, m.track, m.home_region,
            m.hud_hidden, m.sparks_opt_out, m.is_ai_agent,
            COALESCE(SUM(CASE WHEN se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days') THEN se.points ELSE 0 END), 0) AS sparks_30d,
            COALESCE(SUM(CASE WHEN se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-90 days') THEN se.points ELSE 0 END), 0) AS sparks_90d
     FROM sessions s
     JOIN members m ON m.handle = s.member_handle
     LEFT JOIN spark_events se ON se.member_handle = m.handle
     WHERE s.token_hash = ?1
       AND s.expires_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
     GROUP BY m.handle`
  )
    .bind(tokenHash)
    .first<Record<string, unknown>>();
  return row ? mapAuthenticatedMemberRow(row) : null;
}

export async function readSessionExpiry(
  env: WorkerEnv,
  tokenHash: string
): Promise<string | null> {
  if (!env.DB) return null;
  const row = await env.DB.prepare(
    `SELECT expires_at
     FROM sessions
     WHERE token_hash = ?1
       AND expires_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`
  )
    .bind(tokenHash)
    .first<{ expires_at?: unknown }>();
  return typeof row?.expires_at === 'string' && row.expires_at ? row.expires_at : null;
}

export async function getMemberProfile(
  env: WorkerEnv,
  handle: string
): Promise<AuthenticatedMember | null> {
  if (!env.DB) return null;
  // Never select private_metric_usd in profile queries.
  const row = await env.DB.prepare(
    `SELECT m.handle, m.display_name, m.tier_code, m.track, m.home_region,
            m.hud_hidden, m.sparks_opt_out, m.is_ai_agent,
            COALESCE(SUM(CASE WHEN se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days') THEN se.points ELSE 0 END), 0) AS sparks_30d,
            COALESCE(SUM(CASE WHEN se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-90 days') THEN se.points ELSE 0 END), 0) AS sparks_90d
     FROM members m
     LEFT JOIN spark_events se ON se.member_handle = m.handle
     WHERE m.handle = ?1
     GROUP BY m.handle`
  )
    .bind(handle)
    .first<Record<string, unknown>>();
  return row ? mapAuthenticatedMemberRow(row) : null;
}

export async function updateMemberProfile(
  env: WorkerEnv,
  handle: string,
  input: UpdateMemberProfileInput
): Promise<AuthenticatedMember | null> {
  const hasRevenue = input.annualRevenueUsd !== undefined;
  const hasCapital = input.totalCapitalUsd !== undefined;
  if (hasRevenue !== hasCapital) {
    throw new Error('incomplete_stage_calibration');
  }
  if (!env.DB) return null;

  const assignments: string[] = [];
  const params: unknown[] = [];

  if (input.displayName !== undefined) {
    params.push(input.displayName);
    assignments.push(`display_name = ?${params.length}`);
  }
  if (input.homeRegion !== undefined) {
    params.push(input.homeRegion);
    assignments.push(`home_region = ?${params.length}`);
  }
  if (input.annualRevenueUsd !== undefined && input.totalCapitalUsd !== undefined) {
    if (
      typeof input.annualRevenueUsd !== 'number' ||
      !Number.isFinite(input.annualRevenueUsd) ||
      input.annualRevenueUsd < 0 ||
      typeof input.totalCapitalUsd !== 'number' ||
      !Number.isFinite(input.totalCapitalUsd) ||
      input.totalCapitalUsd < 0
    ) {
      throw new Error('invalid_financial_metric');
    }
    const rev = input.annualRevenueUsd;
    const cap = input.totalCapitalUsd;
    const { tier, track } = computeProgressionTier(rev, cap);
    const privateMetricUsd = Math.trunc(Math.max(rev, cap));

    params.push(tier.code);
    assignments.push(`tier_code = ?${params.length}`);
    params.push(track);
    assignments.push(`track = ?${params.length}`);
    params.push(privateMetricUsd);
    assignments.push(`private_metric_usd = ?${params.length}`);
  }
  if (input.hudHidden !== undefined) {
    params.push(input.hudHidden ? 1 : 0);
    assignments.push(`hud_hidden = ?${params.length}`);
  }
  if (input.sparksOptOut !== undefined) {
    params.push(input.sparksOptOut ? 1 : 0);
    assignments.push(`sparks_opt_out = ?${params.length}`);
  }

  if (assignments.length > 0) {
    params.push(handle);
    await env.DB.prepare(
      `UPDATE members SET ${assignments.join(', ')} WHERE handle = ?${params.length}`
    )
      .bind(...params)
      .run();
  }

  const profileUpdated =
    input.displayName !== undefined ||
    input.homeRegion !== undefined ||
    (hasRevenue && hasCapital);
  if (profileUpdated && handle !== 'guildalf-steward') {
    await evaluateMemberTrophies(env, handle, { profileConfigured: true });
  }

  return getMemberProfile(env, handle);
}

async function syncGamificationForMember(env: WorkerEnv, handle: string): Promise<string[]> {
  if (!handle || handle === 'guildalf-steward') return [];
  await syncMemberStreak(env, handle);
  const evaluation = await evaluateMemberTrophies(env, handle);
  return evaluation.newlyUnlocked.map((b) => b.slug);
}

export async function createTopic(
  env: WorkerEnv,
  input: { hallSlug: string; authorHandle: string; title: string; body: string }
): Promise<{ ok: true; topic: TopicSummary } | { ok: false; status: number; error: string }> {
  if (!env.DB) return { ok: false, status: 503, error: 'database_unavailable' };

  const hall = await env.DB.prepare('SELECT slug, title FROM halls WHERE slug = ?1')
    .bind(input.hallSlug)
    .first<{ slug: string; title: string }>();
  if (!hall) {
    return { ok: false, status: 400, error: 'unknown_hall_slug' };
  }

  const inserted = await env.DB.prepare(
    `INSERT INTO topics (hall_slug, author_handle, title, body)
     VALUES (?1, ?2, ?3, ?4)
     RETURNING id, hall_slug, author_handle, title, body, pinned, created_at`
  )
    .bind(input.hallSlug, input.authorHandle, input.title, input.body)
    .first<Record<string, unknown>>();

  if (!inserted) {
    return { ok: false, status: 500, error: 'topic_create_failed' };
  }

  const author = await env.DB.prepare('SELECT display_name, is_ai_agent FROM members WHERE handle = ?1')
    .bind(input.authorHandle)
    .first<{ display_name: string; is_ai_agent: number }>();

  if (!author || Number(author.is_ai_agent) === 0) {
    await syncGamificationForMember(env, input.authorHandle);
  }

  return {
    ok: true,
    topic: {
      id: Number(inserted.id),
      hallSlug: String(inserted.hall_slug),
      hallTitle: String(hall.title),
      authorHandle: String(inserted.author_handle),
      authorDisplayName: author ? String(author.display_name) : input.authorHandle,
      authorIsAiAgent: Boolean(author?.is_ai_agent),
      title: String(inserted.title),
      body: String(inserted.body),
      pinned: Boolean(inserted.pinned),
      replyCount: 0,
      createdAt: String(inserted.created_at),
    },
  };
}

export async function createReply(
  env: WorkerEnv,
  input: { topicId: number; authorHandle: string; body: string }
): Promise<{ ok: true; reply: ReplySummary } | { ok: false; status: number; error: string }> {
  if (!env.DB) return { ok: false, status: 503, error: 'database_unavailable' };

  const topic = await env.DB.prepare('SELECT id, author_handle FROM topics WHERE id = ?1')
    .bind(input.topicId)
    .first<{ id: number; author_handle: string }>();
  if (!topic) {
    return { ok: false, status: 404, error: 'topic_not_found' };
  }

  const inserted = await env.DB.prepare(
    `INSERT INTO replies (topic_id, author_handle, body)
     VALUES (?1, ?2, ?3)
     RETURNING id, topic_id, author_handle, body, is_accepted, created_at`
  )
    .bind(input.topicId, input.authorHandle, input.body)
    .first<Record<string, unknown>>();

  if (!inserted) {
    return { ok: false, status: 500, error: 'reply_create_failed' };
  }

  const author = await env.DB.prepare('SELECT display_name, is_ai_agent FROM members WHERE handle = ?1')
    .bind(input.authorHandle)
    .first<{ display_name: string; is_ai_agent: number }>();

  if (!author || Number(author.is_ai_agent) === 0) {
    await syncGamificationForMember(env, input.authorHandle);
  }
  // Re-evaluate topic author trophies (e.g., Guild Architect at >= 2 distinct non-author replies) without granting a streak check-in.
  if (topic.author_handle !== input.authorHandle && topic.author_handle !== 'guildalf-steward') {
    await evaluateMemberTrophies(env, topic.author_handle);
  }

  return {
    ok: true,
    reply: {
      id: Number(inserted.id),
      topicId: Number(inserted.topic_id),
      authorHandle: String(inserted.author_handle),
      authorDisplayName: author ? String(author.display_name) : input.authorHandle,
      authorIsAiAgent: Boolean(author?.is_ai_agent),
      body: String(inserted.body),
      isAccepted: Boolean(inserted.is_accepted),
      createdAt: String(inserted.created_at),
    },
  };
}

export async function acceptReply(
  env: WorkerEnv,
  input: { replyId: number; actorHandle: string }
): Promise<
  | {
      ok: true;
      topicId: number;
      replyId: number;
      replyAuthorHandle: string;
      award: { status: string; points: number };
      mentorBoost: {
        applied: boolean;
        multiplier: number;
        basePoints: number;
        bonusPoints: number;
        totalPoints: number;
        helperTier: TierCode;
        recipientTier: TierCode;
      };
      unlockedBadges: string[];
    }
  | { ok: false; status: number; error: string }
> {
  if (!env.DB) return { ok: false, status: 503, error: 'database_unavailable' };

  const row = await env.DB.prepare(
    `SELECT r.id AS reply_id, r.topic_id, r.author_handle AS reply_author_handle, r.is_accepted,
            t.author_handle AS topic_author_handle, t.accepted_reply_id,
            m.home_region AS reply_author_region, m.tier_code AS reply_author_tier,
            asker.tier_code AS topic_author_tier
     FROM replies r
     JOIN topics t ON t.id = r.topic_id
     JOIN members m ON m.handle = r.author_handle
     JOIN members asker ON asker.handle = t.author_handle
     WHERE r.id = ?1`
  )
    .bind(input.replyId)
    .first<Record<string, unknown>>();

  if (!row) {
    return { ok: false, status: 404, error: 'reply_not_found' };
  }

  const topicId = Number(row.topic_id);
  const topicAuthor = String(row.topic_author_handle);
  const replyAuthor = String(row.reply_author_handle);

  if (input.actorHandle !== topicAuthor && input.actorHandle !== 'guildalf-steward') {
    return { ok: false, status: 403, error: 'forbidden_accept_reply' };
  }

  if (replyAuthor === input.actorHandle || replyAuthor === topicAuthor) {
    return { ok: false, status: 400, error: 'self_accept_blocked' };
  }

  const replyRegion = row.reply_author_region ? String(row.reply_author_region) : null;
  let helperTier = getTierByCode(row.reply_author_tier ? String(row.reply_author_tier) : 'L0').code;
  let recipientTier = getTierByCode(row.topic_author_tier ? String(row.topic_author_tier) : 'L0').code;
  const baseSourceRef = `topic:${topicId}`;
  const mentorSourceRef = `mentor-boost:${baseSourceRef}`;
  const mentorCalc = computeStageDownMentorPoints(KARMA_WEIGHTS.accepted_solution, 'L4', 'L0');

  const claimStmt = env.DB.prepare(
    `UPDATE topics
     SET accepted_reply_id = ?1
     WHERE id = ?2 AND accepted_reply_id IS NULL`
  ).bind(input.replyId, topicId);

  const baseSparkStmt = env.DB.prepare(
    `INSERT OR IGNORE INTO spark_events (member_handle, event_type, points, region_id, source_ref)
     SELECT ?1, 'accepted_solution', ?2, ?3, ?4
     WHERE EXISTS (
       SELECT 1 FROM topics WHERE id = ?5 AND accepted_reply_id = ?6
     )
     AND EXISTS (
       SELECT 1 FROM replies WHERE id = ?6 AND topic_id = ?5 AND is_accepted = 0
     )
     AND EXISTS (
       SELECT 1 FROM members WHERE handle = ?1 AND sparks_opt_out = 0
     )`
  ).bind(
    replyAuthor,
    KARMA_WEIGHTS.accepted_solution,
    replyRegion,
    baseSourceRef,
    topicId,
    input.replyId
  );

  // Evaluate live member tiers inside the write statement so tier updates between lookup and commit cannot skew awards.
  const mentorSparkStmt = env.DB.prepare(
    `INSERT OR IGNORE INTO spark_events (member_handle, event_type, points, region_id, source_ref)
     SELECT ?1, 'accepted_solution', ?2, ?3, ?4
     WHERE EXISTS (
       SELECT 1 FROM topics WHERE id = ?5 AND accepted_reply_id = ?6
     )
     AND EXISTS (
       SELECT 1 FROM replies WHERE id = ?6 AND topic_id = ?5 AND is_accepted = 0
     )
     AND EXISTS (
       SELECT 1
       FROM members helper
       JOIN members recipient ON recipient.handle = ?8
       WHERE helper.handle = ?1
         AND helper.sparks_opt_out = 0
         AND helper.is_ai_agent = 0
         AND helper.tier_code IN ('L3', 'L4', 'L5')
         AND recipient.tier_code IN ('L0', 'L1', 'L2')
     )
     AND EXISTS (
       SELECT 1 FROM spark_events
       WHERE member_handle = ?1 AND event_type = 'accepted_solution' AND source_ref = ?7
     )`
  ).bind(
    replyAuthor,
    mentorCalc.bonusPoints,
    replyRegion,
    mentorSourceRef,
    topicId,
    input.replyId,
    baseSourceRef,
    topicAuthor
  );

  // Mark the reply last so is_accepted = 1 acts as the completion marker for retry repair.
  const markReplyStmt = env.DB.prepare(
    `UPDATE replies
     SET is_accepted = 1
     WHERE id = ?1
       AND topic_id = ?2
       AND is_accepted = 0
       AND EXISTS (
         SELECT 1 FROM topics WHERE id = ?2 AND accepted_reply_id = ?1
       )`
  ).bind(input.replyId, topicId);

  let claimChanges = 0;
  let baseChanges = 0;
  let mentorChanges = 0;
  let markChanges = 0;

  if (typeof env.DB.batch === 'function') {
    const statements: D1PreparedLike[] = [claimStmt, baseSparkStmt, mentorSparkStmt, markReplyStmt];
    const results = await env.DB.batch(statements);
    if (results.length !== statements.length || !results.every((res) => Boolean(res?.success))) {
      throw new Error('accept_reply_batch_failed');
    }
    claimChanges = Number(results[0]?.meta?.changes || 0);
    baseChanges = Number(results[1]?.meta?.changes || 0);
    mentorChanges = Number(results[2]?.meta?.changes || 0);
    markChanges = Number(results[3]?.meta?.changes || 0);
  } else {
    const claimResult = await claimStmt.run();
    claimChanges = Number(claimResult.meta?.changes || 0);

    if (claimChanges === 0) {
      const current = await env.DB.prepare(
        `SELECT t.accepted_reply_id, r.is_accepted
         FROM replies r
         JOIN topics t ON t.id = r.topic_id
         WHERE r.id = ?1 AND t.id = ?2`
      )
        .bind(input.replyId, topicId)
        .first<{ accepted_reply_id: number | null; is_accepted: number }>();

      if (
        !current ||
        current.accepted_reply_id === null ||
        Number(current.accepted_reply_id) !== input.replyId ||
        Number(current.is_accepted) !== 0
      ) {
        return { ok: false, status: 409, error: 'topic_already_accepted' };
      }
    }

    try {
      const baseResult = await baseSparkStmt.run();
      baseChanges = Number(baseResult.meta?.changes || 0);
      const mentorResultRun = await mentorSparkStmt.run();
      mentorChanges = Number(mentorResultRun.meta?.changes || 0);
      const markResult = await markReplyStmt.run();
      markChanges = Number(markResult.meta?.changes || 0);
    } catch (error) {
      if (claimChanges > 0) {
        try {
          // Guard rollback on is_accepted = 0 so a concurrent retry finalizing acceptance cannot lose sparks or claim.
          if (mentorChanges > 0) {
            await env.DB.prepare(
              `DELETE FROM spark_events
               WHERE member_handle = ?1
                 AND event_type = 'accepted_solution'
                 AND source_ref = ?2
                 AND EXISTS (
                   SELECT 1 FROM topics WHERE id = ?3 AND accepted_reply_id = ?4
                 )
                 AND EXISTS (
                   SELECT 1 FROM replies WHERE id = ?4 AND topic_id = ?3 AND is_accepted = 0
                 )`
            )
              .bind(replyAuthor, mentorSourceRef, topicId, input.replyId)
              .run();
          }
          if (baseChanges > 0) {
            await env.DB.prepare(
              `DELETE FROM spark_events
               WHERE member_handle = ?1
                 AND event_type = 'accepted_solution'
                 AND source_ref = ?2
                 AND EXISTS (
                   SELECT 1 FROM topics WHERE id = ?3 AND accepted_reply_id = ?4
                 )
                 AND EXISTS (
                   SELECT 1 FROM replies WHERE id = ?4 AND topic_id = ?3 AND is_accepted = 0
                 )`
            )
              .bind(replyAuthor, baseSourceRef, topicId, input.replyId)
              .run();
          }
          await env.DB.prepare(
            `UPDATE topics
             SET accepted_reply_id = NULL
             WHERE id = ?1
               AND accepted_reply_id = ?2
               AND NOT EXISTS (
                 SELECT 1 FROM replies WHERE id = ?2 AND topic_id = ?1 AND is_accepted = 1
               )`
          )
            .bind(topicId, input.replyId)
            .run();
        } catch {
          // Best-effort compensating rollback; preserve original error.
        }
      }
      throw error;
    }
  }

  if (markChanges === 0) {
    return { ok: false, status: 409, error: 'topic_already_accepted' };
  }

  let baseAward: { status: 'awarded' | 'duplicate' | 'opted_out'; points: number };
  if (baseChanges > 0) {
    baseAward = { status: 'awarded', points: KARMA_WEIGHTS.accepted_solution };
  } else {
    const optOutRow = await env.DB.prepare('SELECT sparks_opt_out FROM members WHERE handle = ?1')
      .bind(replyAuthor)
      .first<{ sparks_opt_out: number }>();
    baseAward =
      optOutRow && Number(optOutRow.sparks_opt_out) === 1
        ? { status: 'opted_out', points: 0 }
        : { status: 'duplicate', points: 0 };
  }

  const latestTiers = await env.DB.prepare(
    `SELECT helper.tier_code AS helper_tier, recipient.tier_code AS recipient_tier
     FROM members helper
     JOIN members recipient ON recipient.handle = ?2
     WHERE helper.handle = ?1`
  )
    .bind(replyAuthor, topicAuthor)
    .first<{ helper_tier: string; recipient_tier: string }>();
  if (latestTiers) {
    helperTier = getTierByCode(latestTiers.helper_tier).code;
    recipientTier = getTierByCode(latestTiers.recipient_tier).code;
  }

  const mentorApplied = mentorChanges > 0;
  const mentorResult = mentorApplied
    ? {
        applied: true,
        multiplier: mentorCalc.multiplier,
        basePoints: KARMA_WEIGHTS.accepted_solution,
        bonusPoints: mentorCalc.bonusPoints,
        totalPoints: KARMA_WEIGHTS.accepted_solution + mentorCalc.bonusPoints,
        helperTier,
        recipientTier,
      }
    : {
        applied: false,
        multiplier: 1,
        basePoints: baseAward.points,
        bonusPoints: 0,
        totalPoints: baseAward.points,
        helperTier,
        recipientTier,
      };

  const unlockedBadges = await syncGamificationForMember(env, replyAuthor);
  if (topicAuthor !== replyAuthor && topicAuthor !== 'guildalf-steward') {
    await evaluateMemberTrophies(env, topicAuthor);
  }

  const totalPoints =
    (baseAward.status === 'awarded' ? baseAward.points : 0) +
    (mentorResult.applied ? mentorResult.bonusPoints : 0);
  const awardStatus =
    baseAward.status === 'awarded' || mentorResult.applied ? 'awarded' : baseAward.status;

  return {
    ok: true,
    topicId,
    replyId: input.replyId,
    replyAuthorHandle: replyAuthor,
    award: { status: awardStatus, points: totalPoints },
    mentorBoost: {
      applied: mentorResult.applied,
      multiplier: mentorResult.multiplier,
      basePoints: mentorResult.basePoints,
      bonusPoints: mentorResult.bonusPoints,
      totalPoints: mentorResult.totalPoints,
      helperTier: mentorResult.helperTier,
      recipientTier: mentorResult.recipientTier,
    },
    unlockedBadges,
  };
}

export async function givePeerKudos(
  env: WorkerEnv,
  input: { giverHandle: string; receiverHandle: string; topicId?: number | null }
): Promise<
  | {
      ok: true;
      kudosId: number;
      receiverHandle: string;
      awardedOn: string;
      points: number;
      awardStatus: string;
    }
  | { ok: false; status: number; error: string }
> {
  if (!env.DB) return { ok: false, status: 503, error: 'database_unavailable' };

  if (input.giverHandle === input.receiverHandle) {
    return { ok: false, status: 400, error: 'self_award_blocked' };
  }

  const receiver = await env.DB.prepare(
    'SELECT handle, sparks_opt_out, home_region FROM members WHERE handle = ?1'
  )
    .bind(input.receiverHandle)
    .first<{ handle: string; sparks_opt_out: number; home_region: string }>();

  if (!receiver) {
    return { ok: false, status: 404, error: 'receiver_not_found' };
  }

  if (input.topicId !== undefined && input.topicId !== null) {
    const topic = await env.DB.prepare('SELECT id FROM topics WHERE id = ?1')
      .bind(input.topicId)
      .first<{ id: number }>();
    if (!topic) {
      return { ok: false, status: 404, error: 'topic_not_found' };
    }
  }

  const precheck = evaluatePeerKudosAward({
    giverHandle: input.giverHandle,
    receiverHandle: input.receiverHandle,
    giverCountToday: 0,
    pairCountPast7Days: 0,
    receiverOptedOut: Boolean(receiver.sparks_opt_out),
  });
  if (!precheck.allowed) {
    return { ok: false, status: 400, error: precheck.reason || 'kudos_rejected' };
  }

  // Enforce opt-out, daily cap, and 7-day pair cap inside the write statement so concurrent requests cannot race.
  const insertKudosStmt = env.DB.prepare(
    `INSERT INTO kudos_log (giver_handle, receiver_handle, topic_id, awarded_on)
     SELECT ?1, ?2, ?3, strftime('%Y-%m-%d', 'now')
     WHERE EXISTS (
       SELECT 1 FROM members
       WHERE handle = ?2 AND sparks_opt_out = 0
     )
     AND (
       SELECT COUNT(*) FROM kudos_log
       WHERE giver_handle = ?1 AND awarded_on = strftime('%Y-%m-%d', 'now')
     ) < ?4
     AND (
       SELECT COUNT(*) FROM kudos_log
       WHERE giver_handle = ?1
         AND receiver_handle = ?2
         AND created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-7 days')
     ) < ?5`
  ).bind(
    input.giverHandle,
    input.receiverHandle,
    input.topicId ?? null,
    ANTI_GAMING.peerKudosDailyCap,
    ANTI_GAMING.peerKudosPairWeeklyCap
  );

  // Relationally link the Spark award to either the new kudos_log row or a stranded row in the 7-day window.
  const insertSparkStmt = env.DB.prepare(
    `INSERT OR IGNORE INTO spark_events (member_handle, event_type, points, region_id, source_ref)
     SELECT k.receiver_handle, 'peer_kudos', ?1, m.home_region, 'kudos:' || k.id
     FROM kudos_log k
     JOIN members m ON m.handle = k.receiver_handle
     WHERE k.giver_handle = ?2
       AND k.receiver_handle = ?3
       AND k.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-7 days')
       AND m.sparks_opt_out = 0
       AND NOT EXISTS (
         SELECT 1 FROM spark_events se
         WHERE se.member_handle = k.receiver_handle
           AND se.event_type = 'peer_kudos'
           AND se.source_ref = 'kudos:' || k.id
       )
     ORDER BY k.id DESC
     LIMIT 1`
  ).bind(precheck.points, input.giverHandle, input.receiverHandle);

  const deleteUnrewardedKudos = async (id: number): Promise<void> => {
    await env.DB!.prepare(
      `DELETE FROM kudos_log
       WHERE id = ?1
         AND giver_handle = ?2
         AND receiver_handle = ?3
         AND NOT EXISTS (
           SELECT 1 FROM spark_events se
           WHERE se.member_handle = ?3
             AND se.event_type = 'peer_kudos'
             AND se.source_ref = ?4
         )`
    )
      .bind(id, input.giverHandle, input.receiverHandle, `kudos:${id}`)
      .run();
  };

  let kudosChanges = 0;
  let sparkChanges = 0;
  let kudosId = 0;
  let awardedOn = '';

  if (typeof env.DB.batch === 'function') {
    const statements: D1PreparedLike[] = [insertKudosStmt, insertSparkStmt];
    const results = await env.DB.batch(statements);
    if (results.length !== statements.length || !results.every((res) => Boolean(res?.success))) {
      throw new Error('give_peer_kudos_batch_failed');
    }
    kudosChanges = Number(results[0]?.meta?.changes || 0);
    sparkChanges = Number(results[1]?.meta?.changes || 0);
    if (kudosChanges > 0) {
      kudosId = Number(results[0]?.meta?.last_row_id || 0);
    }
  } else {
    const kudosResult = await insertKudosStmt.run();
    kudosChanges = Number(kudosResult.meta?.changes || 0);

    if (kudosChanges > 0) {
      kudosId = Number(kudosResult.meta?.last_row_id || 0);
      if (kudosId <= 0) {
        const latest = await env.DB.prepare(
          `SELECT id, awarded_on FROM kudos_log
           WHERE giver_handle = ?1 AND receiver_handle = ?2
           ORDER BY id DESC LIMIT 1`
        )
          .bind(input.giverHandle, input.receiverHandle)
          .first<{ id: number; awarded_on: string }>();
        if (latest) {
          kudosId = Number(latest.id);
          awardedOn = String(latest.awarded_on);
        }
      }
    } else {
      const stranded = await env.DB.prepare(
        `SELECT k.id, k.awarded_on
         FROM kudos_log k
         JOIN members m ON m.handle = k.receiver_handle
         WHERE k.giver_handle = ?1
           AND k.receiver_handle = ?2
           AND k.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-7 days')
           AND m.sparks_opt_out = 0
           AND NOT EXISTS (
             SELECT 1 FROM spark_events se
             WHERE se.member_handle = k.receiver_handle
               AND se.event_type = 'peer_kudos'
               AND se.source_ref = 'kudos:' || k.id
           )
         ORDER BY k.id DESC
         LIMIT 1`
      )
        .bind(input.giverHandle, input.receiverHandle)
        .first<{ id: number; awarded_on: string }>();
      if (stranded) {
        kudosId = Number(stranded.id);
        awardedOn = String(stranded.awarded_on);
      }
    }

    if (kudosId > 0) {
      const targetedSparkStmt = env.DB.prepare(
        `INSERT OR IGNORE INTO spark_events (member_handle, event_type, points, region_id, source_ref)
         SELECT k.receiver_handle, 'peer_kudos', ?1, m.home_region, 'kudos:' || k.id
         FROM kudos_log k
         JOIN members m ON m.handle = k.receiver_handle
         WHERE k.id = ?2
           AND k.giver_handle = ?3
           AND k.receiver_handle = ?4
           AND m.sparks_opt_out = 0
           AND NOT EXISTS (
             SELECT 1 FROM spark_events se
             WHERE se.member_handle = k.receiver_handle
               AND se.event_type = 'peer_kudos'
               AND se.source_ref = 'kudos:' || k.id
           )`
      ).bind(precheck.points, kudosId, input.giverHandle, input.receiverHandle);

      try {
        const sparkResult = await targetedSparkStmt.run();
        sparkChanges = Number(sparkResult.meta?.changes || 0);
      } catch (error) {
        if (kudosChanges > 0 && kudosId > 0) {
          try {
            // Guard rollback on NOT EXISTS spark_events so a concurrent retry cannot lose its kudos_log row.
            await deleteUnrewardedKudos(kudosId);
          } catch {
            // Best-effort compensating rollback; preserve original error.
          }
        }
        throw error;
      }

      if (kudosChanges > 0 && sparkChanges === 0) {
        const receiverNow = await env.DB.prepare('SELECT sparks_opt_out FROM members WHERE handle = ?1')
          .bind(input.receiverHandle)
          .first<{ sparks_opt_out: number }>();
        if (!receiverNow || Number(receiverNow.sparks_opt_out) === 1) {
          try {
            await deleteUnrewardedKudos(kudosId);
          } catch {
            // Best-effort compensating cleanup when receiver opted out mid-flight.
          }
          return !receiverNow
            ? { ok: false, status: 404, error: 'receiver_not_found' }
            : { ok: false, status: 400, error: 'receiver_opted_out' };
        }
      }
    }
  }

  if (kudosChanges === 0 && sparkChanges === 0) {
    const [memberRow, todayRow, pairRow] = await Promise.all([
      env.DB.prepare('SELECT sparks_opt_out FROM members WHERE handle = ?1')
        .bind(input.receiverHandle)
        .first<{ sparks_opt_out: number }>(),
      env.DB.prepare(
        `SELECT COUNT(*) AS c FROM kudos_log
         WHERE giver_handle = ?1 AND awarded_on = strftime('%Y-%m-%d', 'now')`
      )
        .bind(input.giverHandle)
        .first<{ c: number }>(),
      env.DB.prepare(
        `SELECT COUNT(*) AS c FROM kudos_log
         WHERE giver_handle = ?1
           AND receiver_handle = ?2
           AND created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-7 days')`
      )
        .bind(input.giverHandle, input.receiverHandle)
        .first<{ c: number }>(),
    ]);
    if (!memberRow) {
      return { ok: false, status: 404, error: 'receiver_not_found' };
    }
    const diag = evaluatePeerKudosAward({
      giverHandle: input.giverHandle,
      receiverHandle: input.receiverHandle,
      giverCountToday: Number(todayRow?.c || 0),
      pairCountPast7Days: Number(pairRow?.c || 0),
      receiverOptedOut: Boolean(memberRow.sparks_opt_out),
    });
    if (diag.reason === 'receiver_opted_out') {
      return { ok: false, status: 400, error: 'receiver_opted_out' };
    }
    return { ok: false, status: 429, error: diag.reason || 'kudos_cap_reached' };
  }

  if (kudosId > 0 && !awardedOn) {
    const kudosRow = await env.DB.prepare('SELECT id, awarded_on FROM kudos_log WHERE id = ?1')
      .bind(kudosId)
      .first<{ id: number; awarded_on: string }>();
    if (kudosRow) {
      awardedOn = String(kudosRow.awarded_on);
    }
  } else if (kudosId <= 0) {
    const resolved = await env.DB.prepare(
      `SELECT k.id, k.awarded_on
       FROM kudos_log k
       JOIN spark_events se
         ON se.member_handle = k.receiver_handle
        AND se.event_type = 'peer_kudos'
        AND se.source_ref = 'kudos:' || k.id
       WHERE k.giver_handle = ?1
         AND k.receiver_handle = ?2
         AND k.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-7 days')
       ORDER BY k.id DESC
       LIMIT 1`
    )
      .bind(input.giverHandle, input.receiverHandle)
      .first<{ id: number; awarded_on: string }>();
    if (resolved) {
      kudosId = Number(resolved.id);
      awardedOn = String(resolved.awarded_on);
    }
  }

  const award =
    sparkChanges > 0
      ? { status: 'awarded', points: precheck.points }
      : { status: 'duplicate', points: 0 };

  await syncGamificationForMember(env, input.giverHandle);
  if (input.receiverHandle !== 'guildalf-steward') {
    await evaluateMemberTrophies(env, input.receiverHandle);
  }

  return {
    ok: true,
    kudosId,
    receiverHandle: input.receiverHandle,
    awardedOn,
    points: award.points,
    awardStatus: award.status,
  };
}

export async function recordWelcomeNewcomer(
  env: WorkerEnv,
  input: { welcomerHandle: string; newcomerHandle: string; regionId?: string | null }
): Promise<
  | { ok: true; points: number; status: string; priorCountToday: number }
  | { ok: false; status: number; error: string }
> {
  if (!env.DB) return { ok: false, status: 503, error: 'database_unavailable' };

  if (input.welcomerHandle === input.newcomerHandle) {
    return { ok: false, status: 400, error: 'self_award_blocked' };
  }

  const newcomer = await env.DB.prepare('SELECT handle FROM members WHERE handle = ?1')
    .bind(input.newcomerHandle)
    .first<{ handle: string }>();
  if (!newcomer) {
    return { ok: false, status: 404, error: 'member_not_found' };
  }

  const sourceRef = `welcome:${input.newcomerHandle}`;
  // Atomically enforce opt-out, per-newcomer deduplication, diminishing tier, and 10/day cap.
  const inserted = await env.DB.prepare(
    `INSERT OR IGNORE INTO spark_events (member_handle, event_type, points, region_id, source_ref)
     SELECT
       ?1,
       'welcome_newcomer',
       CASE
         WHEN (
           SELECT COUNT(*) FROM spark_events
           WHERE member_handle = ?1
             AND event_type = 'welcome_newcomer'
             AND created_at >= strftime('%Y-%m-%d', 'now') || 'T00:00:00Z'
         ) >= ?4 THEN ?5
         ELSE ?6
       END,
       ?2,
       ?3
     WHERE (
       SELECT sparks_opt_out FROM members WHERE handle = ?1
     ) = 0
     AND (
       SELECT COUNT(*) FROM spark_events
       WHERE member_handle = ?1
         AND event_type = 'welcome_newcomer'
         AND created_at >= strftime('%Y-%m-%d', 'now') || 'T00:00:00Z'
     ) < ?7
     RETURNING id, points`
  )
    .bind(
      input.welcomerHandle,
      input.regionId ?? null,
      sourceRef,
      ANTI_GAMING.welcomeNewcomerDiminishingAfter,
      ANTI_GAMING.welcomeNewcomerDiminishingWeight,
      KARMA_WEIGHTS.welcome_newcomer,
      ANTI_GAMING.welcomeNewcomerDailyCap
    )
    .first<{ id: number; points: number }>();

  if (!inserted) {
    const [welcomerRow, existingRow] = await Promise.all([
      env.DB.prepare('SELECT sparks_opt_out FROM members WHERE handle = ?1')
        .bind(input.welcomerHandle)
        .first<{ sparks_opt_out: number }>(),
      env.DB.prepare(
        `SELECT id FROM spark_events
         WHERE member_handle = ?1 AND event_type = 'welcome_newcomer' AND source_ref = ?2`
      )
        .bind(input.welcomerHandle, sourceRef)
        .first<{ id: number }>(),
    ]);
    if (!welcomerRow) {
      return { ok: false, status: 404, error: 'member_not_found' };
    }
    if (Number(welcomerRow.sparks_opt_out) === 1) {
      return { ok: true, points: 0, status: 'opted_out', priorCountToday: 0 };
    }
    if (existingRow) {
      return { ok: false, status: 409, error: 'already_welcomed_member' };
    }
    return { ok: false, status: 429, error: 'daily_welcome_cap_reached' };
  }

  const priorRow = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM spark_events
     WHERE member_handle = ?1
       AND event_type = 'welcome_newcomer'
       AND created_at >= strftime('%Y-%m-%d', 'now') || 'T00:00:00Z'
       AND id < ?2`
  )
    .bind(input.welcomerHandle, Number(inserted.id))
    .first<{ c: number }>();

  await syncGamificationForMember(env, input.welcomerHandle);

  return {
    ok: true,
    points: Number(inserted.points),
    status: 'awarded',
    priorCountToday: Number(priorRow?.c || 0),
  };
}

export function sanitizeSearchTokens(rawQuery: string): string[] {
  return (rawQuery.trim().slice(0, 200).match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 8);
}

export async function searchTopics(
  env: WorkerEnv,
  rawQuery: string,
  options: { limit?: number } = {}
): Promise<{
  query: string;
  tokens: string[];
  results: TopicSearchMatch[];
  engine: 'fts5' | 'memory_like';
}> {
  const limit = clampInt(options.limit, 20, 1, 50);
  const trimmed = rawQuery.trim().slice(0, 200);
  const tokens = sanitizeSearchTokens(trimmed);

  if (tokens.length === 0) {
    return { query: trimmed, tokens: [], results: [], engine: env.DB ? 'fts5' : 'memory_like' };
  }

  if (!env.DB) {
    const lowerTokens = tokens.map((tok) => tok.toLowerCase());
    const matches = FALLBACK_TOPICS.map((topic) => {
      const titleLower = topic.title.toLowerCase();
      const bodyLower = topic.body.toLowerCase();
      const hallLower = topic.hallSlug.toLowerCase();
      const combined = `${titleLower} ${bodyLower} ${hallLower}`;
      if (!lowerTokens.every((tok) => combined.includes(tok))) return null;
      let score = 0;
      for (const tok of lowerTokens) {
        if (titleLower.includes(tok)) score += 10;
        if (bodyLower.includes(tok)) score += 2;
        if (hallLower.includes(tok)) score += 1;
      }
      return { ...topic, rank: -score };
    })
      .filter((item): item is TopicSearchMatch => item !== null)
      .sort((a, b) => a.rank - b.rank || a.id - b.id)
      .slice(0, limit);

    return { query: trimmed, tokens, results: matches, engine: 'memory_like' };
  }

  const ftsQuery = tokens.map((tok) => `"${tok}"*`).join(' ');
  const { results = [] } = await env.DB.prepare(
    `SELECT t.id, t.hall_slug, h.title AS hall_title, t.author_handle,
            m.display_name AS author_display_name, m.is_ai_agent AS author_is_ai_agent,
            t.title, t.body, t.pinned, t.created_at,
            (SELECT COUNT(*) FROM replies rr WHERE rr.topic_id = t.id) AS reply_count,
            bm25(topics_fts, 10.0, 2.0, 1.0) AS rank
     FROM topics_fts
     JOIN topics t ON t.id = topics_fts.rowid
     JOIN halls h ON h.slug = t.hall_slug
     JOIN members m ON m.handle = t.author_handle
     WHERE topics_fts MATCH ?1
     ORDER BY rank ASC, t.created_at DESC, t.id DESC
     LIMIT ?2`
  )
    .bind(ftsQuery, limit)
    .all<Record<string, unknown>>();

  return {
    query: trimmed,
    tokens,
    results: results.map((r) => ({
      id: Number(r.id),
      hallSlug: String(r.hall_slug),
      hallTitle: String(r.hall_title),
      authorHandle: String(r.author_handle),
      authorDisplayName: String(r.author_display_name),
      authorIsAiAgent: Boolean(r.author_is_ai_agent),
      title: String(r.title),
      body: String(r.body),
      pinned: Boolean(r.pinned),
      replyCount: Number(r.reply_count || 0),
      createdAt: String(r.created_at),
      rank: Number(r.rank || 0),
    })),
    engine: 'fts5',
  };
}

export async function createModerationFlag(
  env: WorkerEnv,
  input: {
    targetType: 'topic' | 'reply';
    targetId: number;
    reporterHandle: string;
    reason: string;
  }
): Promise<{ ok: true; flag: ModerationFlagRecord } | { ok: false; status: number; error: string }> {
  if (!env.DB) return { ok: false, status: 503, error: 'database_unavailable' };

  const targetSql =
    input.targetType === 'topic'
      ? 'SELECT id FROM topics WHERE id = ?1'
      : 'SELECT id FROM replies WHERE id = ?1';

  const target = await env.DB.prepare(targetSql).bind(input.targetId).first<{ id: number }>();
  if (!target) {
    return { ok: false, status: 404, error: 'target_not_found' };
  }

  const inserted = await env.DB.prepare(
    `INSERT INTO moderation_flags (target_type, target_id, reporter_handle, reason, status)
     VALUES (?1, ?2, ?3, ?4, 'open')
     RETURNING id, target_type, target_id, reporter_handle, reason, status, created_at`
  )
    .bind(input.targetType, input.targetId, input.reporterHandle, input.reason)
    .first<Record<string, unknown>>();

  if (!inserted) {
    return { ok: false, status: 500, error: 'flag_insert_failed' };
  }

  return {
    ok: true,
    flag: {
      id: Number(inserted.id),
      targetType: String(inserted.target_type) as 'topic' | 'reply',
      targetId: Number(inserted.target_id),
      reporterHandle: String(inserted.reporter_handle),
      reason: String(inserted.reason),
      status: String(inserted.status) as 'open' | 'resolved' | 'dismissed',
      createdAt: String(inserted.created_at),
    },
  };
}
