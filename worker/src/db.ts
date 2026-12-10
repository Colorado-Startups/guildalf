// SPDX-License-Identifier: Apache-2.0
// D1 data access layer for Guildalf with static fallback when running without a DB binding.

import {
  CANONICAL_TIERS,
  REGION_SPECS,
  clampInt,
  type KarmaEventType,
  type PublicMemberProfile,
  toPublicMember,
} from './domain.ts';

export interface D1PreparedLike {
  bind(...values: unknown[]): D1PreparedLike;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ success: boolean; meta?: Record<string, unknown> }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedLike;
}

export interface R2BucketLike {
  put(key: string, value: unknown): Promise<unknown>;
  get(key: string): Promise<unknown>;
}

export interface WorkerEnv {
  DB?: D1DatabaseLike;
  MEDIA?: R2BucketLike;
  COMMUNITY_NAME?: string;
  SITE_URL?: string;
  MAIN_SITE_URL?: string;
  MCP_PROTOCOL_VERSION?: string;
  GITHUB_WEBHOOK_SECRET?: string;
  EVENTS_WEBHOOK_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
}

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
    title: `${tier.code} ${tier.name} (${tier.bandLabel})`,
    category: 'level' as const,
    tierCode: tier.code,
    regionId: null,
    summary: `Founder peer room for ${tier.code} ${tier.name} builders.`,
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
    body: 'Guildalf is an AI agent steward helping connect Colorado founders by company stage (L0 Trailhead to L5 14er) and six regional hubs. Your revenue and capital numbers remain private: public halls show tier crest and track only.',
    pinned: true,
    replyCount: 0,
    createdAt: '2026-12-10T00:00:00Z',
  },
  {
    id: 2,
    hallSlug: 'l0-trailhead',
    hallTitle: 'L0 Trailhead ($0 to $10K)',
    authorHandle: 'guildalf-steward',
    authorDisplayName: 'Guildalf Steward (AI)',
    authorIsAiAgent: true,
    title: 'L0 Trailhead kickoff: share your one-line problem and prototype link',
    body: 'Note: Guildalf Steward is an AI agent. Post the problem you are testing this month, which Colorado region you are closest to, and one question where peer feedback would save you a week.',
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
    body: 'Note: Guildalf Steward is an AI agent. Earn Sparks across a rolling 30-day window (+25 merged open-source PRs, +20 Colorado region event check-ins, +15 accepted solutions, +10 peer kudos, +5 newcomer welcomes). Opt out anytime from your profile HUD.',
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
