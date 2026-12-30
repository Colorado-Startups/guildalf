// SPDX-License-Identifier: Apache-2.0
// Guildalf S2b Gamification: 8 canonical Trophies, Renown, Stage-Down Mentor 1.5x Boost,
// Streak Forger (1 Grace Shield / 30 days), Summit Raids, Bounties, and Segmented Leaderboards.

import {
  ANTI_GAMING,
  CANONICAL_REGIONS,
  clampInt,
  getTierByCode,
  normalizeRegionId,
  toPublicMember,
  type PublicMemberProfile,
  type TierCode,
} from './domain.ts';
import { recordSparkEvent, type TopicSummary, type WorkerEnv } from './db.ts';

export type TrophySlug =
  | 'pathfinder'
  | 'first-spark'
  | 'open-source-smith'
  | 'trail-guide'
  | 'region-champion'
  | 'streak-forger'
  | 'cross-region-ally'
  | 'guild-architect';

export interface TrophySpec {
  slug: TrophySlug;
  name: string;
  category: string;
  description: string;
  icon: string;
  renownValue: number;
  criteria: string;
}

export interface EarnedBadgeRecord {
  slug: TrophySlug;
  name: string;
  category: string;
  description: string;
  icon: string;
  renownValue: number;
  sourceRef: string | null;
  earnedAt: string;
}

export interface TrophyEvaluationResult {
  handle: string;
  totalRenown: number;
  earnedBadges: EarnedBadgeRecord[];
  newlyUnlocked: EarnedBadgeRecord[];
}

export interface StageDownMentorResult {
  applied: boolean;
  multiplier: number;
  basePoints: number;
  bonusPoints: number;
  totalPoints: number;
  helperTier: TierCode;
  recipientTier: TierCode;
}

export interface StageDownMentorAwardResult extends StageDownMentorResult {
  status: 'awarded' | 'duplicate' | 'opted_out' | 'ineligible' | 'memory_only';
}

export interface StreakWeekEntry {
  isoWeek: string;
  shieldUsed: boolean;
  createdAt: string;
}

export interface StreakSummary {
  handle: string;
  currentStreak: number;
  longestStreak: number;
  graceShieldAvailable: boolean;
  activeWeeks: StreakWeekEntry[];
}

export interface StreakSyncResult extends StreakSummary {
  isoWeek: string;
  shieldApplied: boolean;
}

export type AdventureKind = 'onboarding' | 'bounty' | 'raid' | 'cup' | 'rally';
export type AdventureStatus = 'active' | 'completed' | 'archived';

export interface AdventureMemberProgress {
  progress: number;
  completedAt: string | null;
}

export interface AdventureSummary {
  slug: string;
  title: string;
  kind: AdventureKind;
  summary: string;
  targetValue: number;
  currentValue: number;
  progressPct: number;
  status: AdventureStatus;
  hallSlug: string | null;
  bountySparks: number;
  startsAt: string;
  endsAt: string | null;
  rewards: Record<string, unknown>;
  memberProgress?: AdventureMemberProgress | null;
}

export interface BountyBoardSummary {
  adventures: AdventureSummary[];
  openQuests: TopicSummary[];
}

export type AdventureContributionResult =
  | {
      ok: true;
      adventure: AdventureSummary;
      memberProgress: AdventureMemberProgress;
      completedNow: boolean;
      award: { status: string; points: number };
      unlockedBadges: EarnedBadgeRecord[];
      totalRenown: number;
      note: string | null;
    }
  | { ok: false; status: number; error: string };

export type LeaderboardSegment =
  | 'overall'
  | 'newcomers'
  | 'mentors'
  | 'builders'
  | `region:${string}`;

export interface SegmentedLeaderboardEntry extends PublicMemberProfile {
  renown: number;
  segment: LeaderboardSegment;
  segmentSparks: number;
  windowSparks: number;
  acceptedSolutions: number;
  mentorAssists: number;
  mergedPrs: number;
}

export const TROPHY_CATALOG: readonly TrophySpec[] = [
  {
    slug: 'pathfinder',
    name: 'Pathfinder',
    category: 'onboarding',
    description: 'Completed your Guild profile, region selection, and first guild hall visit.',
    icon: 'compass',
    renownValue: 25,
    criteria: 'Configure your Guild profile with a canonical region and post or advance onboarding.',
  },
  {
    slug: 'first-spark',
    name: 'First Spark',
    category: 'karma',
    description: 'Earned your first Sparks Karma contribution in the community.',
    icon: 'spark',
    renownValue: 25,
    criteria: 'Earn at least 1 positive Sparks Karma event.',
  },
  {
    slug: 'open-source-smith',
    name: 'Open Source Smith',
    category: 'contribution',
    description: 'Merged an open-source pull request linked to the guild ecosystem.',
    icon: 'hammer',
    renownValue: 50,
    criteria: 'Earn a merged open-source pull request Sparks event.',
  },
  {
    slug: 'trail-guide',
    name: 'Trail Guide',
    category: 'mentorship',
    description: 'Authored an accepted solution or helped multiple builders advance.',
    icon: 'beacon',
    renownValue: 50,
    criteria: 'Author an accepted solution, earn a stage-down mentor boost, or welcome 3+ newcomers.',
  },
  {
    slug: 'region-champion',
    name: 'Region Champion',
    category: 'region',
    description: 'Checked in at a regional builder event or hosted a local roundtable.',
    icon: 'mountain',
    renownValue: 40,
    criteria: 'Record a verified regional event check-in or complete a regional rally.',
  },
  {
    slug: 'streak-forger',
    name: 'Streak Forger',
    category: 'consistency',
    description: 'Maintained multi-week community participation across the streak ledger.',
    icon: 'flame',
    renownValue: 35,
    criteria: 'Reach a streak of at least 3 consecutive ISO weeks (up to 1 Grace Shield per 30 days).',
  },
  {
    slug: 'cross-region-ally',
    name: 'Cross-Region Ally',
    category: 'collaboration',
    description: 'Collaborated with builders or offered peer kudos across different regions.',
    icon: 'bridge',
    renownValue: 35,
    criteria: 'Give or receive cross-region kudos or earn Sparks across 2 or more regions.',
  },
  {
    slug: 'guild-architect',
    name: 'Guild Architect',
    category: 'stewardship',
    description: 'Launched high-signal topics, quest bounties, or guild architecture improvements.',
    icon: 'keystone',
    renownValue: 75,
    criteria: 'Complete a Summit Raid or bounty, author a high-signal topic, or land 3+ accepted solutions.',
  },
] as const;

export const ADVENTURE_KINDS: readonly AdventureKind[] = [
  'onboarding',
  'bounty',
  'raid',
  'cup',
  'rally',
] as const;

const TROPHY_SPEC_MAP = new Map<string, TrophySpec>(TROPHY_CATALOG.map((t) => [t.slug, t]));

const FALLBACK_ADVENTURES: readonly AdventureSummary[] = [
  {
    slug: 'first-ascent',
    title: 'First Ascent Onboarding',
    kind: 'onboarding',
    summary: 'Set your founder stage, pick a home region, introduce yourself in Tavern, and earn your first Spark.',
    targetValue: 4,
    currentValue: 0,
    progressPct: 0,
    status: 'active',
    hallSlug: 'tavern',
    bountySparks: 15,
    startsAt: '2026-12-10T00:00:00Z',
    endsAt: null,
    rewards: { badge: 'pathfinder' },
  },
  {
    slug: 'monthly-summit-raid',
    title: 'Monthly Summit Raid',
    kind: 'raid',
    summary: 'Coordinated community goal across all seven regions to ship open-source PRs and accepted solutions.',
    targetValue: 25,
    currentValue: 0,
    progressPct: 0,
    status: 'active',
    hallSlug: 'quest-board',
    bountySparks: 25,
    startsAt: '2026-12-10T00:00:00Z',
    endsAt: null,
    rewards: { badge: 'guild-architect' },
  },
  {
    slug: 'weekly-bounty-board',
    title: 'Weekly Bounty Board',
    kind: 'bounty',
    summary: 'Answer open technical questions in Quest Board and earn accepted-solution Sparks.',
    targetValue: 5,
    currentValue: 0,
    progressPct: 0,
    status: 'active',
    hallSlug: 'quest-board',
    bountySparks: 15,
    startsAt: '2026-12-10T00:00:00Z',
    endsAt: null,
    rewards: { badge: 'trail-guide' },
  },
  {
    slug: 'demo-rally',
    title: 'Colorado Demo Rally',
    kind: 'rally',
    summary: 'Share a weekly product demo or prototype update and check in with your regional hub.',
    targetValue: 3,
    currentValue: 0,
    progressPct: 0,
    status: 'active',
    hallSlug: 'l0-trailhead',
    bountySparks: 20,
    startsAt: '2026-12-10T00:00:00Z',
    endsAt: null,
    rewards: { badge: 'region-champion' },
  },
];

const TIER_RANK_MAP: Readonly<Record<TierCode, number>> = {
  L0: 0,
  L1: 1,
  L2: 2,
  L3: 3,
  L4: 4,
  L5: 5,
};

const WEEK_MS = 7 * 86_400_000;

export async function hasGamificationTables(env: WorkerEnv): Promise<boolean> {
  if (!env.DB) return false;
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM sqlite_master
     WHERE type = 'table'
       AND name IN ('badges', 'member_badges', 'adventures', 'adventure_progress', 'streak_ledger')`
  ).first<{ c: number }>();
  return Number(row?.c || 0) === 5;
}

export function getTierRank(tier: string | undefined): number {
  const spec = getTierByCode(tier);
  return TIER_RANK_MAP[spec.code];
}

export function isStageDownMentorEligible(
  helperTier: string | undefined,
  recipientTier: string | undefined
): boolean {
  const helperRank = getTierRank(helperTier);
  const recipientRank = getTierRank(recipientTier);
  return helperRank >= 3 && recipientRank <= 2 && helperRank > recipientRank;
}

export function computeStageDownMentorPoints(
  basePoints: number,
  helperTier: string | undefined,
  recipientTier: string | undefined
): StageDownMentorResult {
  const helperSpec = getTierByCode(helperTier);
  const recipientSpec = getTierByCode(recipientTier);
  const safeBase = Math.max(0, Math.round(Number.isFinite(basePoints) ? basePoints : 0));
  const applied = safeBase > 0 && isStageDownMentorEligible(helperSpec.code, recipientSpec.code);
  const multiplier = applied ? 1.5 : 1;
  const totalPoints = applied ? Math.round(safeBase * 1.5) : safeBase;
  const bonusPoints = Math.max(0, totalPoints - safeBase);

  return {
    applied,
    multiplier,
    basePoints: safeBase,
    bonusPoints,
    totalPoints,
    helperTier: helperSpec.code,
    recipientTier: recipientSpec.code,
  };
}

export async function awardStageDownMentorBonus(
  env: WorkerEnv,
  input: {
    helperHandle: string;
    recipientHandle: string;
    basePoints: number;
    sourceRef: string;
    regionId?: string | null;
  }
): Promise<StageDownMentorAwardResult> {
  const safeBase = Math.max(0, Math.round(Number.isFinite(input.basePoints) ? input.basePoints : 0));
  if (!input.helperHandle || !input.recipientHandle || input.helperHandle === input.recipientHandle) {
    return {
      applied: false,
      status: 'ineligible',
      multiplier: 1,
      basePoints: safeBase,
      bonusPoints: 0,
      totalPoints: safeBase,
      helperTier: 'L0',
      recipientTier: 'L0',
    };
  }
  if (!env.DB) {
    return {
      applied: false,
      status: 'memory_only',
      multiplier: 1,
      basePoints: safeBase,
      bonusPoints: 0,
      totalPoints: safeBase,
      helperTier: 'L0',
      recipientTier: 'L0',
    };
  }

  const { results = [] } = await env.DB.prepare(
    `SELECT handle, tier_code, home_region, sparks_opt_out, is_ai_agent
     FROM members
     WHERE handle IN (?1, ?2)`
  )
    .bind(input.helperHandle, input.recipientHandle)
    .all<{
      handle: string;
      tier_code: TierCode;
      home_region: string;
      sparks_opt_out: number;
      is_ai_agent: number;
    }>();

  const helper = results.find((r) => r.handle === input.helperHandle);
  const recipient = results.find((r) => r.handle === input.recipientHandle);
  if (!helper || !recipient || Number(helper.is_ai_agent) === 1) {
    const calc = computeStageDownMentorPoints(
      safeBase,
      helper?.tier_code,
      recipient?.tier_code
    );
    return { ...calc, applied: false, multiplier: 1, bonusPoints: 0, totalPoints: safeBase, status: 'ineligible' };
  }

  const calc = computeStageDownMentorPoints(safeBase, helper.tier_code, recipient.tier_code);
  if (!calc.applied || calc.bonusPoints <= 0) {
    return { ...calc, status: 'ineligible' };
  }

  if (Number(helper.sparks_opt_out) === 1) {
    return {
      applied: false,
      status: 'opted_out',
      multiplier: 1,
      basePoints: calc.basePoints,
      bonusPoints: 0,
      totalPoints: calc.basePoints,
      helperTier: calc.helperTier,
      recipientTier: calc.recipientTier,
    };
  }

  const dedupRef = input.sourceRef.startsWith('mentor-boost:')
    ? input.sourceRef
    : `mentor-boost:${input.sourceRef}`;

  const awarded = await recordSparkEvent(env, {
    handle: input.helperHandle,
    eventType: 'accepted_solution',
    points: calc.bonusPoints,
    regionId: input.regionId ?? helper.home_region,
    sourceRef: dedupRef,
  });

  if (awarded.status !== 'awarded') {
    return {
      applied: false,
      status: awarded.status,
      multiplier: 1,
      basePoints: calc.basePoints,
      bonusPoints: 0,
      totalPoints: calc.basePoints,
      helperTier: calc.helperTier,
      recipientTier: calc.recipientTier,
    };
  }

  return {
    applied: true,
    status: 'awarded',
    multiplier: calc.multiplier,
    basePoints: calc.basePoints,
    bonusPoints: awarded.points,
    totalPoints: calc.basePoints + awarded.points,
    helperTier: calc.helperTier,
    recipientTier: calc.recipientTier,
  };
}

export function toIsoWeek(date: Date = new Date()): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const isoYear = utc.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${isoYear}-W${String(weekNo).padStart(2, '0')}`;
}

export function isoWeekToMondayMs(isoWeek: string): number | null {
  const trimmed = isoWeek.trim();
  const match = /^(\d{4})-W(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const week = Number.parseInt(match[2], 10);
  if (week < 1 || week > 53) return null;

  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1MondayMs = jan4.getTime() - (jan4Day - 1) * 86_400_000;
  const targetMondayMs = week1MondayMs + (week - 1) * WEEK_MS;
  if (toIsoWeek(new Date(targetMondayMs)) !== trimmed) {
    return null;
  }
  return targetMondayMs;
}

export function addIsoWeeks(isoWeek: string, deltaWeeks: number): string {
  const mondayMs = isoWeekToMondayMs(isoWeek);
  if (mondayMs === null) {
    throw new Error(`Invalid ISO week: ${isoWeek}`);
  }
  return toIsoWeek(new Date(mondayMs + deltaWeeks * WEEK_MS));
}

function computeStreakRuns(
  sortedMondayMs: number[],
  referenceMondayMs: number
): { currentStreak: number; longestStreak: number } {
  if (sortedMondayMs.length === 0) {
    return { currentStreak: 0, longestStreak: 0 };
  }

  let longestStreak = 1;
  let run = 1;
  for (let i = 1; i < sortedMondayMs.length; i++) {
    if (sortedMondayMs[i] - sortedMondayMs[i - 1] === WEEK_MS) {
      run += 1;
      if (run > longestStreak) longestStreak = run;
    } else {
      run = 1;
    }
  }

  let endIdx = -1;
  for (let i = sortedMondayMs.length - 1; i >= 0; i--) {
    if (sortedMondayMs[i] === referenceMondayMs || sortedMondayMs[i] === referenceMondayMs - WEEK_MS) {
      endIdx = i;
      break;
    }
    if (sortedMondayMs[i] < referenceMondayMs - WEEK_MS) {
      break;
    }
  }

  if (endIdx < 0) {
    return { currentStreak: 0, longestStreak };
  }

  let currentStreak = 1;
  for (let i = endIdx; i > 0; i--) {
    if (sortedMondayMs[i] - sortedMondayMs[i - 1] === WEEK_MS) {
      currentStreak += 1;
    } else {
      break;
    }
  }

  return { currentStreak, longestStreak };
}

export async function getMemberStreakSummary(
  env: WorkerEnv,
  handle: string,
  referenceIsoWeek?: string
): Promise<StreakSummary> {
  const refWeek = referenceIsoWeek || toIsoWeek(new Date());
  const refMondayMs = isoWeekToMondayMs(refWeek) ?? (isoWeekToMondayMs(toIsoWeek(new Date())) as number);

  if (!env.DB || !(await hasGamificationTables(env))) {
    return {
      handle,
      currentStreak: 0,
      longestStreak: 0,
      graceShieldAvailable: true,
      activeWeeks: [],
    };
  }

  const [ledgerRes, recentShieldRow] = await Promise.all([
    env.DB.prepare(
      `SELECT iso_week, shield_used, created_at
       FROM streak_ledger
       WHERE member_handle = ?1`
    )
      .bind(handle)
      .all<{ iso_week: string; shield_used: number; created_at: string }>(),
    env.DB.prepare(
      `SELECT COUNT(*) AS c
       FROM streak_ledger
       WHERE member_handle = ?1
         AND shield_used = 1
         AND created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days')`
    )
      .bind(handle)
      .first<{ c: number }>(),
  ]);

  const parsedWeeks = (ledgerRes.results ?? [])
    .map((row) => ({
      isoWeek: String(row.iso_week),
      shieldUsed: Boolean(row.shield_used),
      createdAt: String(row.created_at),
      mondayMs: isoWeekToMondayMs(String(row.iso_week)),
    }))
    .filter((entry): entry is StreakWeekEntry & { mondayMs: number } => entry.mondayMs !== null)
    .sort((a, b) => a.mondayMs - b.mondayMs);

  const uniqueMondays: number[] = [];
  for (const w of parsedWeeks) {
    if (uniqueMondays.length === 0 || uniqueMondays[uniqueMondays.length - 1] !== w.mondayMs) {
      uniqueMondays.push(w.mondayMs);
    }
  }

  const { currentStreak, longestStreak } = computeStreakRuns(uniqueMondays, refMondayMs);

  return {
    handle,
    currentStreak,
    longestStreak,
    graceShieldAvailable: Number(recentShieldRow?.c || 0) === 0,
    activeWeeks: parsedWeeks.map(({ isoWeek, shieldUsed, createdAt }) => ({
      isoWeek,
      shieldUsed,
      createdAt,
    })),
  };
}

export async function syncMemberStreak(
  env: WorkerEnv,
  handle: string,
  isoWeek?: string
): Promise<StreakSyncResult> {
  const targetWeek = isoWeek ? isoWeek.trim() : toIsoWeek(new Date());
  if (isoWeekToMondayMs(targetWeek) === null) {
    throw new Error(`Invalid ISO week: ${targetWeek}`);
  }

  if (!env.DB || !(await hasGamificationTables(env))) {
    return {
      handle,
      isoWeek: targetWeek,
      currentStreak: 0,
      longestStreak: 0,
      graceShieldAvailable: true,
      shieldApplied: false,
      activeWeeks: [],
    };
  }

  const member = await env.DB.prepare('SELECT handle, is_ai_agent FROM members WHERE handle = ?1')
    .bind(handle)
    .first<{ handle: string; is_ai_agent: number }>();

  if (!member || Number(member.is_ai_agent) === 1) {
    return {
      handle,
      isoWeek: targetWeek,
      currentStreak: 0,
      longestStreak: 0,
      graceShieldAvailable: true,
      shieldApplied: false,
      activeWeeks: [],
    };
  }

  await env.DB.prepare(
    `INSERT OR IGNORE INTO streak_ledger (member_handle, iso_week, shield_used)
     VALUES (?1, ?2, 0)`
  )
    .bind(handle, targetWeek)
    .run();

  const prevWeek = addIsoWeeks(targetWeek, -1);
  const prevPrevWeek = addIsoWeeks(targetWeek, -2);

  // Atomically bridge at most one single-week gap per 30-day rolling window.
  const shieldInsert = await env.DB.prepare(
    `INSERT OR IGNORE INTO streak_ledger (member_handle, iso_week, shield_used)
     SELECT ?1, ?2, 1
     WHERE EXISTS (
       SELECT 1 FROM streak_ledger WHERE member_handle = ?1 AND iso_week = ?3
     )
     AND NOT EXISTS (
       SELECT 1 FROM streak_ledger WHERE member_handle = ?1 AND iso_week = ?2
     )
     AND (
       SELECT COUNT(*) FROM streak_ledger
       WHERE member_handle = ?1
         AND shield_used = 1
         AND created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days')
     ) = 0`
  )
    .bind(handle, prevWeek, prevPrevWeek)
    .run();

  const shieldApplied = Number(shieldInsert.meta?.changes || 0) > 0;
  const summary = await getMemberStreakSummary(env, handle, targetWeek);

  return {
    ...summary,
    isoWeek: targetWeek,
    shieldApplied,
  };
}

async function listMemberEarnedBadges(
  env: WorkerEnv,
  handle: string
): Promise<EarnedBadgeRecord[]> {
  if (!env.DB || !(await hasGamificationTables(env))) return [];
  const { results = [] } = await env.DB.prepare(
    `SELECT b.slug, b.name, b.category, b.description, b.icon, b.renown_value,
            mb.source_ref, mb.earned_at
     FROM member_badges mb
     JOIN badges b ON b.slug = mb.badge_slug
     WHERE mb.member_handle = ?1
     ORDER BY mb.earned_at ASC, b.slug ASC`
  )
    .bind(handle)
    .all<Record<string, unknown>>();

  return results.map((r) => ({
    slug: String(r.slug) as TrophySlug,
    name: String(r.name),
    category: String(r.category),
    description: String(r.description),
    icon: String(r.icon),
    renownValue: Number(r.renown_value || 0),
    sourceRef: r.source_ref ? String(r.source_ref) : null,
    earnedAt: String(r.earned_at),
  }));
}

export async function awardMemberBadge(
  env: WorkerEnv,
  handle: string,
  badgeSlug: TrophySlug,
  sourceRef: string
): Promise<boolean> {
  if (!env.DB || !(await hasGamificationTables(env))) return false;
  const result = await env.DB.prepare(
    `INSERT OR IGNORE INTO member_badges (member_handle, badge_slug, source_ref)
     SELECT ?1, slug, ?3
     FROM badges
     WHERE slug = ?2`
  )
    .bind(handle, badgeSlug, sourceRef)
    .run();
  return Number(result.meta?.changes || 0) > 0;
}

export async function evaluateMemberTrophies(
  env: WorkerEnv,
  handle: string,
  options: { profileConfigured?: boolean } = {}
): Promise<TrophyEvaluationResult> {
  if (!env.DB || !(await hasGamificationTables(env))) {
    return { handle, totalRenown: 0, earnedBadges: [], newlyUnlocked: [] };
  }

  const member = await env.DB.prepare(
    `SELECT handle, display_name, tier_code, track, home_region, is_ai_agent
     FROM members
     WHERE handle = ?1`
  )
    .bind(handle)
    .first<{
      handle: string;
      display_name: string;
      tier_code: TierCode;
      track: string;
      home_region: string;
      is_ai_agent: number;
    }>();

  if (!member) {
    return { handle, totalRenown: 0, earnedBadges: [], newlyUnlocked: [] };
  }

  const [
    sparksAgg,
    topicsAgg,
    repliesAgg,
    kudosAgg,
    adventureAgg,
    streakSummary,
  ] = await Promise.all([
    env.DB.prepare(
      `SELECT
         COUNT(*) AS total_events,
         COALESCE(SUM(CASE WHEN points > 0 THEN 1 ELSE 0 END), 0) AS positive_events,
         COALESCE(SUM(CASE WHEN event_type = 'merged_oss_pr' AND points > 0 THEN 1 ELSE 0 END), 0) AS merged_pr_events,
         COALESCE(SUM(CASE WHEN event_type = 'accepted_solution' AND (source_ref IS NULL OR source_ref NOT LIKE 'adventure-complete:%') AND points > 0 THEN 1 ELSE 0 END), 0) AS accepted_spark_events,
         COALESCE(SUM(CASE WHEN event_type = 'accepted_solution' AND source_ref LIKE 'mentor-boost:%' AND points > 0 THEN 1 ELSE 0 END), 0) AS mentor_boost_events,
         COALESCE(SUM(CASE WHEN event_type = 'region_event' AND (source_ref IS NULL OR source_ref NOT LIKE 'adventure-complete:%') AND points > 0 THEN 1 ELSE 0 END), 0) AS region_event_count,
         COALESCE(SUM(CASE WHEN event_type = 'welcome_newcomer' AND points > 0 THEN 1 ELSE 0 END), 0) AS welcome_count,
         COUNT(DISTINCT CASE WHEN region_id IS NOT NULL AND region_id != '' THEN region_id END) AS distinct_spark_regions
       FROM spark_events
       WHERE member_handle = ?1`
    )
      .bind(handle)
      .first<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT
         COUNT(*) AS topic_count,
         COALESCE(SUM(CASE WHEN accepted_reply_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS solved_topic_count,
         COALESCE(SUM(CASE WHEN (
           SELECT COUNT(DISTINCT r.author_handle)
           FROM replies r
           WHERE r.topic_id = topics.id AND r.author_handle != topics.author_handle
         ) >= 2 THEN 1 ELSE 0 END), 0) AS multi_reply_topic_count
       FROM topics
       WHERE author_handle = ?1`
    )
      .bind(handle)
      .first<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT
         COUNT(*) AS reply_count,
         COALESCE(SUM(CASE WHEN is_accepted = 1 THEN 1 ELSE 0 END), 0) AS accepted_reply_count
       FROM replies
       WHERE author_handle = ?1`
    )
      .bind(handle)
      .first<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN k.giver_handle = ?1 AND recv.home_region != giver.home_region THEN 1 ELSE 0 END), 0) AS cross_given,
         COALESCE(SUM(CASE WHEN k.receiver_handle = ?1 AND giver.home_region != recv.home_region THEN 1 ELSE 0 END), 0) AS cross_received,
         COUNT(DISTINCT CASE WHEN k.giver_handle = ?1 THEN recv.home_region END) AS given_distinct_regions
       FROM kudos_log k
       JOIN members giver ON giver.handle = k.giver_handle
       JOIN members recv ON recv.handle = k.receiver_handle
       WHERE k.giver_handle = ?1 OR k.receiver_handle = ?1`
    )
      .bind(handle)
      .first<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT
         COUNT(*) AS adventure_entries,
         COALESCE(SUM(CASE WHEN a.kind IN ('raid', 'bounty') AND ap.completed_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS raid_or_bounty_high_signal,
         COALESCE(SUM(CASE WHEN a.kind = 'rally' AND ap.completed_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS completed_rally_count
       FROM adventure_progress ap
       JOIN adventures a ON a.slug = ap.adventure_slug
       WHERE ap.member_handle = ?1 AND ap.progress > 0`
    )
      .bind(handle)
      .first<Record<string, unknown>>(),
    getMemberStreakSummary(env, handle),
  ]);

  const positiveSparks = Number(sparksAgg?.positive_events || 0);
  const mergedPrs = Number(sparksAgg?.merged_pr_events || 0);
  const acceptedSparkEvents = Number(sparksAgg?.accepted_spark_events || 0);
  const mentorBoosts = Number(sparksAgg?.mentor_boost_events || 0);
  const regionEvents = Number(sparksAgg?.region_event_count || 0);
  const welcomeCount = Number(sparksAgg?.welcome_count || 0);
  const distinctSparkRegions = Number(sparksAgg?.distinct_spark_regions || 0);

  const topicCount = Number(topicsAgg?.topic_count || 0);
  const solvedTopicCount = Number(topicsAgg?.solved_topic_count || 0);
  const multiReplyTopicCount = Number(topicsAgg?.multi_reply_topic_count || 0);

  const replyCount = Number(repliesAgg?.reply_count || 0);
  const acceptedReplies = Number(repliesAgg?.accepted_reply_count || 0);

  const crossGiven = Number(kudosAgg?.cross_given || 0);
  const crossReceived = Number(kudosAgg?.cross_received || 0);
  const givenDistinctRegions = Number(kudosAgg?.given_distinct_regions || 0);

  const adventureEntries = Number(adventureAgg?.adventure_entries || 0);
  const raidOrBountyHighSignal = Number(adventureAgg?.raid_or_bounty_high_signal || 0);
  const completedRallies = Number(adventureAgg?.completed_rally_count || 0);

  const hasValidProfile =
    member.display_name.trim().length > 0 && CANONICAL_REGIONS.includes(member.home_region);
  const hasProfileCustomization =
    Boolean(options.profileConfigured) ||
    member.tier_code !== 'L0' ||
    member.track !== 'exploring' ||
    member.home_region !== 'photon-mountain' ||
    topicCount >= 1 ||
    replyCount >= 1 ||
    positiveSparks >= 1 ||
    streakSummary.activeWeeks.length >= 1 ||
    adventureEntries >= 1;

  const candidates: Array<{ slug: TrophySlug; qualified: boolean; sourceRef: string }> = [
    {
      slug: 'pathfinder',
      qualified: hasValidProfile && hasProfileCustomization,
      sourceRef: 'profile:setup',
    },
    {
      slug: 'first-spark',
      qualified: positiveSparks >= 1,
      sourceRef: 'sparks:first',
    },
    {
      slug: 'open-source-smith',
      qualified: mergedPrs >= 1,
      sourceRef: 'sparks:merged_oss_pr',
    },
    {
      slug: 'trail-guide',
      qualified: acceptedReplies >= 1 || acceptedSparkEvents >= 1 || mentorBoosts >= 1 || welcomeCount >= 3,
      sourceRef: 'mentorship:trail_guide',
    },
    {
      slug: 'region-champion',
      qualified: regionEvents >= 1 || completedRallies >= 1,
      sourceRef: 'region:event',
    },
    {
      slug: 'streak-forger',
      qualified: streakSummary.longestStreak >= 3 || streakSummary.currentStreak >= 3,
      sourceRef: 'streak:3w',
    },
    {
      slug: 'cross-region-ally',
      qualified: crossGiven >= 1 || crossReceived >= 1 || givenDistinctRegions >= 2 || distinctSparkRegions >= 2,
      sourceRef: 'kudos:cross_region',
    },
    {
      slug: 'guild-architect',
      qualified:
        raidOrBountyHighSignal >= 1 ||
        multiReplyTopicCount >= 1 ||
        solvedTopicCount >= 2 ||
        acceptedReplies >= 3 ||
        (topicCount >= 2 && positiveSparks >= 2),
      sourceRef: 'stewardship:architect',
    },
  ];

  const unlockedSet = new Set<TrophySlug>();
  for (const item of candidates) {
    if (!item.qualified) continue;
    const inserted = await awardMemberBadge(env, handle, item.slug, item.sourceRef);
    if (inserted) {
      unlockedSet.add(item.slug);
    }
  }

  const earnedBadges = await listMemberEarnedBadges(env, handle);
  const newlyUnlocked = earnedBadges.filter((b) => unlockedSet.has(b.slug));
  const totalRenown = earnedBadges.reduce((sum, b) => sum + b.renownValue, 0);

  return {
    handle,
    totalRenown,
    earnedBadges,
    newlyUnlocked,
  };
}

export async function getMemberTrophies(
  env: WorkerEnv,
  handle: string
): Promise<{
  handle: string;
  totalRenown: number;
  earnedBadges: EarnedBadgeRecord[];
  streak: StreakSummary;
  graceShieldAvailable: boolean;
} | null> {
  if (!env.DB) return null;

  const member = await env.DB.prepare('SELECT handle FROM members WHERE handle = ?1')
    .bind(handle)
    .first<{ handle: string }>();
  if (!member) return null;

  const [earnedBadges, streak] = await Promise.all([
    listMemberEarnedBadges(env, handle),
    getMemberStreakSummary(env, handle),
  ]);
  const totalRenown = earnedBadges.reduce((sum, b) => sum + b.renownValue, 0);

  return {
    handle,
    totalRenown,
    earnedBadges,
    streak,
    graceShieldAvailable: streak.graceShieldAvailable,
  };
}

function parseRewardsJson(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function mapAdventureRow(
  row: Record<string, unknown>,
  progressMap?: Map<string, AdventureMemberProgress>
): AdventureSummary {
  const slug = String(row.slug);
  const targetValue = Math.max(1, Number(row.target_value || 1));
  const currentValue = Math.max(0, Number(row.current_value || 0));
  const progressPct = Math.min(100, Math.round((currentValue / targetValue) * 100));
  const base: AdventureSummary = {
    slug,
    title: String(row.title),
    kind: String(row.kind) as AdventureKind,
    summary: String(row.summary),
    targetValue,
    currentValue,
    progressPct,
    status: String(row.status) as AdventureStatus,
    hallSlug: row.hall_slug ? String(row.hall_slug) : null,
    bountySparks: Number(row.bounty_sparks || 0),
    startsAt: String(row.starts_at),
    endsAt: row.ends_at ? String(row.ends_at) : null,
    rewards: parseRewardsJson(row.rewards_json),
  };
  if (progressMap) {
    const memberProgress = progressMap.get(slug) ?? null;
    base.memberProgress = memberProgress;
    if (base.kind === 'onboarding' && memberProgress) {
      base.currentValue = Math.min(targetValue, memberProgress.progress);
      base.progressPct = Math.min(100, Math.round((base.currentValue / targetValue) * 100));
      if (memberProgress.completedAt) {
        base.status = 'completed';
      }
    }
  }
  return base;
}

export async function listAdventures(
  env: WorkerEnv,
  memberHandle?: string,
  filterKind?: AdventureKind
): Promise<AdventureSummary[]> {
  if (!env.DB || !(await hasGamificationTables(env))) {
    const items = filterKind
      ? FALLBACK_ADVENTURES.filter((a) => a.kind === filterKind)
      : [...FALLBACK_ADVENTURES];
    return memberHandle ? items.map((a) => ({ ...a, memberProgress: null })) : items;
  }

  const sql = `
    SELECT slug, title, kind, summary, target_value, current_value, status,
           hall_slug, bounty_sparks, starts_at, ends_at, rewards_json
    FROM adventures
    ${filterKind ? 'WHERE kind = ?1' : ''}
    ORDER BY
      CASE status WHEN 'active' THEN 0 WHEN 'completed' THEN 1 ELSE 2 END ASC,
      starts_at ASC,
      slug ASC
  `;
  const stmt = filterKind ? env.DB.prepare(sql).bind(filterKind) : env.DB.prepare(sql);
  const { results = [] } = await stmt.all<Record<string, unknown>>();

  let progressMap: Map<string, AdventureMemberProgress> | undefined;
  if (memberHandle) {
    progressMap = new Map();
    const { results: progressRows = [] } = await env.DB.prepare(
      `SELECT adventure_slug, progress, completed_at
       FROM adventure_progress
       WHERE member_handle = ?1`
    )
      .bind(memberHandle)
      .all<{ adventure_slug: string; progress: number; completed_at: string | null }>();
    for (const row of progressRows) {
      progressMap.set(String(row.adventure_slug), {
        progress: Number(row.progress || 0),
        completedAt: row.completed_at ? String(row.completed_at) : null,
      });
    }
  }

  return results.map((row) => mapAdventureRow(row, progressMap));
}

export async function listBounties(
  env: WorkerEnv,
  memberHandle?: string
): Promise<BountyBoardSummary> {
  const allAdventures = await listAdventures(env, memberHandle);
  const nowMs = Date.now();
  const bountyAndRaid = allAdventures.filter(
    (a) =>
      a.status === 'active' &&
      (a.kind === 'bounty' || a.kind === 'raid') &&
      (!a.endsAt || Date.parse(a.endsAt) > nowMs)
  );

  if (!env.DB) {
    return { adventures: bountyAndRaid, openQuests: [] };
  }

  const { results = [] } = await env.DB.prepare(
    `SELECT t.id, t.hall_slug, h.title AS hall_title, t.author_handle,
            m.display_name AS author_display_name, m.is_ai_agent AS author_is_ai_agent,
            t.title, t.body, t.pinned, t.created_at,
            COUNT(r.id) AS reply_count
     FROM topics t
     JOIN halls h ON h.slug = t.hall_slug
     JOIN members m ON m.handle = t.author_handle
     LEFT JOIN replies r ON r.topic_id = t.id
     WHERE t.hall_slug = 'quest-board'
       AND t.accepted_reply_id IS NULL
       AND t.pinned = 0
     GROUP BY t.id
     ORDER BY t.created_at DESC, t.id DESC
     LIMIT 25`
  ).all<Record<string, unknown>>();

  const openQuests: TopicSummary[] = results.map((r) => ({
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

  return { adventures: bountyAndRaid, openQuests };
}

export async function contributeToAdventure(
  env: WorkerEnv,
  input: {
    slug: string;
    memberHandle: string;
    delta: number;
    note?: string | null;
  }
): Promise<AdventureContributionResult> {
  if (!env.DB || !(await hasGamificationTables(env))) {
    return { ok: false, status: 503, error: 'database_unavailable' };
  }

  if (!Number.isInteger(input.delta) || input.delta < 1 || input.delta > 5) {
    return { ok: false, status: 400, error: 'invalid_contribution_delta' };
  }

  let cleanNote: string | null = null;
  if (input.note !== undefined && input.note !== null) {
    if (typeof input.note !== 'string' || input.note.trim().length > 500) {
      return { ok: false, status: 400, error: 'invalid_contribution_note' };
    }
    cleanNote = input.note.trim() || null;
  }

  const [member, existingAdventure] = await Promise.all([
    env.DB.prepare('SELECT handle, home_region, sparks_opt_out FROM members WHERE handle = ?1')
      .bind(input.memberHandle)
      .first<{ handle: string; home_region: string; sparks_opt_out: number }>(),
    env.DB.prepare(
      `SELECT slug, title, kind, summary, target_value, current_value, status,
              hall_slug, bounty_sparks, starts_at, ends_at, rewards_json,
              CASE
                WHEN ends_at IS NOT NULL AND ends_at <= strftime('%Y-%m-%dT%H:%M:%SZ', 'now') THEN 1
                ELSE 0
              END AS is_expired
       FROM adventures
       WHERE slug = ?1`
    )
      .bind(input.slug)
      .first<Record<string, unknown>>(),
  ]);

  if (!member) {
    return { ok: false, status: 404, error: 'member_not_found' };
  }
  if (!existingAdventure) {
    return { ok: false, status: 404, error: 'adventure_not_found' };
  }
  if (String(existingAdventure.status) !== 'active' || Number(existingAdventure.is_expired) === 1) {
    return { ok: false, status: 409, error: 'adventure_not_active' };
  }

  const kind = String(existingAdventure.kind) as AdventureKind;
  const targetValue = Math.max(1, Number(existingAdventure.target_value || 1));

  let adventureRow: Record<string, unknown> = existingAdventure;
  let memberProgress: AdventureMemberProgress;
  let completedNow = false;

  if (kind === 'onboarding') {
    // Onboarding adventures stay active for all members; track and complete per member atomically.
    const existingProgress = await env.DB.prepare(
      `SELECT progress, completed_at
       FROM adventure_progress
       WHERE member_handle = ?1 AND adventure_slug = ?2`
    )
      .bind(input.memberHandle, input.slug)
      .first<{ progress: number; completed_at: string | null }>();

    if (existingProgress?.completed_at) {
      return { ok: false, status: 409, error: 'adventure_already_completed' };
    }

    const updatedProgress = await env.DB.prepare(
      `INSERT INTO adventure_progress (member_handle, adventure_slug, progress, completed_at)
       VALUES (
         ?1,
         ?2,
         MIN(?4, ?3),
         CASE WHEN MIN(?4, ?3) >= ?4 THEN strftime('%Y-%m-%dT%H:%M:%SZ', 'now') ELSE NULL END
       )
       ON CONFLICT(member_handle, adventure_slug) DO UPDATE SET
         progress = MIN(?4, adventure_progress.progress + excluded.progress),
         completed_at = CASE
           WHEN MIN(?4, adventure_progress.progress + excluded.progress) >= ?4
           THEN strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
           ELSE NULL
         END
       WHERE adventure_progress.completed_at IS NULL
       RETURNING progress, completed_at`
    )
      .bind(input.memberHandle, input.slug, input.delta, targetValue)
      .first<{ progress: number; completed_at: string | null }>();

    if (!updatedProgress) {
      return { ok: false, status: 409, error: 'adventure_already_completed' };
    }

    completedNow = Boolean(updatedProgress.completed_at);
    memberProgress = {
      progress: Number(updatedProgress.progress || 0),
      completedAt: updatedProgress.completed_at ? String(updatedProgress.completed_at) : null,
    };
    adventureRow = {
      ...existingAdventure,
      current_value: memberProgress.progress,
      status: completedNow ? 'completed' : 'active',
    };
  } else {
    // Shared raids/bounties/rallies enforce an atomic per-member cap and expiry check alongside the CAS update.
    const memberCap = ANTI_GAMING.adventureSharedMaxProgressPerMember;
    await env.DB.prepare(
      `INSERT INTO adventure_progress (member_handle, adventure_slug, progress)
       VALUES (?1, ?2, 0)
       ON CONFLICT(member_handle, adventure_slug) DO NOTHING`
    )
      .bind(input.memberHandle, input.slug)
      .run();

    let updated: Record<string, unknown> | null = null;
    let finalProgress = 0;

    for (let attempt = 0; attempt < 10; attempt++) {
      const latest =
        attempt === 0
          ? existingAdventure
          : await env.DB.prepare(
              `SELECT slug, title, kind, summary, target_value, current_value, status,
                      hall_slug, bounty_sparks, starts_at, ends_at, rewards_json,
                      CASE
                        WHEN ends_at IS NOT NULL AND ends_at <= strftime('%Y-%m-%dT%H:%M:%SZ', 'now') THEN 1
                        ELSE 0
                      END AS is_expired
               FROM adventures
               WHERE slug = ?1`
            )
              .bind(input.slug)
              .first<Record<string, unknown>>();

      if (!latest || String(latest.status) !== 'active' || Number(latest.is_expired) === 1) {
        return { ok: false, status: 409, error: 'adventure_not_active' };
      }

      const prevValue = Math.max(0, Number(latest.current_value || 0));
      const latestTarget = Math.max(1, Number(latest.target_value || 1));
      const acceptedDelta = Math.min(input.delta, Math.max(0, latestTarget - prevValue));
      if (acceptedDelta <= 0) {
        return { ok: false, status: 409, error: 'adventure_not_active' };
      }

      const reserved = await env.DB.prepare(
        `UPDATE adventure_progress
         SET progress = progress + ?3
         WHERE member_handle = ?1
           AND adventure_slug = ?2
           AND progress + ?3 <= ?4
         RETURNING progress`
      )
        .bind(input.memberHandle, input.slug, acceptedDelta, memberCap)
        .first<{ progress: number }>();

      if (!reserved) {
        return { ok: false, status: 429, error: 'adventure_contribution_cap_reached' };
      }

      updated = await env.DB.prepare(
        `UPDATE adventures
         SET
           current_value = current_value + ?3,
           status = CASE WHEN current_value + ?3 >= target_value THEN 'completed' ELSE 'active' END
         WHERE slug = ?1
           AND status = 'active'
           AND (ends_at IS NULL OR ends_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
           AND current_value = ?2
           AND current_value + ?3 <= target_value
         RETURNING slug, title, kind, summary, target_value, current_value, status,
                   hall_slug, bounty_sparks, starts_at, ends_at, rewards_json`
      )
        .bind(input.slug, prevValue, acceptedDelta)
        .first<Record<string, unknown>>();

      if (updated) {
        finalProgress = Number(reserved.progress || acceptedDelta);
        break;
      }

      // CAS missed (concurrent write or expiry): refund the reserved delta before retrying or returning.
      await env.DB.prepare(
        `UPDATE adventure_progress
         SET progress = MAX(0, progress - ?3)
         WHERE member_handle = ?1 AND adventure_slug = ?2`
      )
        .bind(input.memberHandle, input.slug, acceptedDelta)
        .run();
    }

    if (!updated) {
      return { ok: false, status: 409, error: 'adventure_not_active' };
    }

    adventureRow = updated;
    completedNow = String(updated.status) === 'completed';

    let completedAt: string | null = null;
    if (completedNow) {
      const completedRow = await env.DB.prepare(
        `UPDATE adventure_progress
         SET completed_at = COALESCE(completed_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
         WHERE member_handle = ?1 AND adventure_slug = ?2
         RETURNING progress, completed_at`
      )
        .bind(input.memberHandle, input.slug)
        .first<{ progress: number; completed_at: string | null }>();
      if (completedRow) {
        finalProgress = Number(completedRow.progress || finalProgress);
        completedAt = completedRow.completed_at ? String(completedRow.completed_at) : null;
      }
    } else {
      const progressRow = await env.DB.prepare(
        `SELECT progress, completed_at
         FROM adventure_progress
         WHERE member_handle = ?1 AND adventure_slug = ?2`
      )
        .bind(input.memberHandle, input.slug)
        .first<{ progress: number; completed_at: string | null }>();
      if (progressRow) {
        finalProgress = Number(progressRow.progress || finalProgress);
        completedAt = progressRow.completed_at ? String(progressRow.completed_at) : null;
      }
    }

    memberProgress = {
      progress: finalProgress,
      completedAt,
    };
  }

  await syncMemberStreak(env, input.memberHandle);

  let award: { status: string; points: number } = { status: 'in_progress', points: 0 };
  const unlockedFromReward = new Set<TrophySlug>();

  if (completedNow) {
    const bountySparks = Math.max(0, Number(adventureRow.bounty_sparks || 0));
    if (bountySparks > 0) {
      const eventType =
        kind === 'rally' || kind === 'cup' || kind === 'onboarding'
          ? 'region_event'
          : 'accepted_solution';
      award = await recordSparkEvent(env, {
        handle: input.memberHandle,
        eventType,
        points: bountySparks,
        regionId: member.home_region,
        sourceRef: `adventure-complete:${input.slug}`,
      });
    } else {
      award = { status: 'completed_no_bounty', points: 0 };
    }

    const rewards = parseRewardsJson(adventureRow.rewards_json);
    const rewardBadgeRaw = typeof rewards.badge === 'string' ? rewards.badge.trim() : '';
    if (rewardBadgeRaw && TROPHY_SPEC_MAP.has(rewardBadgeRaw)) {
      const rewardSlug = rewardBadgeRaw as TrophySlug;
      const inserted = await awardMemberBadge(
        env,
        input.memberHandle,
        rewardSlug,
        `adventure:${input.slug}`
      );
      if (inserted) {
        unlockedFromReward.add(rewardSlug);
      }
    }
  }

  const trophyEval = await evaluateMemberTrophies(env, input.memberHandle);
  const unlockedMap = new Map<TrophySlug, EarnedBadgeRecord>();
  for (const badge of trophyEval.earnedBadges) {
    if (unlockedFromReward.has(badge.slug)) {
      unlockedMap.set(badge.slug, badge);
    }
  }
  for (const badge of trophyEval.newlyUnlocked) {
    unlockedMap.set(badge.slug, badge);
  }

  const adventure = mapAdventureRow(adventureRow);
  adventure.memberProgress = memberProgress;

  return {
    ok: true,
    adventure,
    memberProgress,
    completedNow,
    award,
    unlockedBadges: Array.from(unlockedMap.values()),
    totalRenown: trophyEval.totalRenown,
    note: cleanNote,
  };
}

export function parseLeaderboardSegment(
  raw?: string | null
): { ok: true; segment: LeaderboardSegment; regionId?: string } | { ok: false; error: string } {
  const trimmed = (raw ?? 'overall').trim();
  if (!trimmed || trimmed === 'overall') {
    return { ok: true, segment: 'overall' };
  }
  if (trimmed === 'newcomers' || trimmed === 'mentors' || trimmed === 'builders') {
    return { ok: true, segment: trimmed };
  }
  if (trimmed.startsWith('region:')) {
    const regionId = normalizeRegionId(trimmed.slice('region:'.length));
    if (CANONICAL_REGIONS.includes(regionId)) {
      return { ok: true, segment: `region:${regionId}`, regionId };
    }
  }
  return { ok: false, error: 'invalid_leaderboard_segment' };
}

export async function listSegmentedLeaderboard(
  env: WorkerEnv,
  options: {
    segment?: string;
    windowDays?: number;
    limit?: number;
    legacyWindowAlias?: boolean;
  } = {}
): Promise<SegmentedLeaderboardEntry[]> {
  if (!env.DB) return [];

  const parsed = parseLeaderboardSegment(options.segment);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }

  const days = clampInt(options.windowDays, 30, 7, 90);
  const clampedLimit = clampInt(options.limit, 25, 1, 100);
  const hasGamification = await hasGamificationTables(env);

  const renownSelect = hasGamification
    ? `(SELECT COALESCE(SUM(b.renown_value), 0)
        FROM member_badges mb
        JOIN badges b ON b.slug = mb.badge_slug
        WHERE mb.member_handle = m.handle) AS renown`
    : '0 AS renown';

  let whereExtra = '';
  let havingClause = 'window_sparks > 0 OR sparks_90d > 0';
  let orderByClause = 'window_sparks DESC, sparks_90d DESC, renown DESC, m.handle ASC';
  const bindings: unknown[] = [`-${days} days`];

  if (parsed.segment === 'newcomers') {
    whereExtra = "AND m.tier_code IN ('L0', 'L1')";
  } else if (parsed.segment === 'mentors') {
    havingClause = 'mentor_sparks > 0';
    orderByClause =
      'mentor_sparks DESC, mentor_assists DESC, accepted_solutions DESC, sparks_90d DESC, renown DESC, m.handle ASC';
  } else if (parsed.segment === 'builders') {
    havingClause = 'builder_sparks > 0';
    orderByClause =
      'builder_sparks DESC, merged_prs DESC, sparks_90d DESC, renown DESC, m.handle ASC';
  } else if (parsed.regionId) {
    bindings.push(parsed.regionId);
    whereExtra = `AND m.home_region = ?${bindings.length}`;
  }

  bindings.push(clampedLimit);
  const limitParam = `?${bindings.length}`;

  // Never select private_metric_usd in leaderboard queries.
  const { results = [] } = await env.DB.prepare(
    `SELECT m.handle, m.display_name, m.tier_code, m.track, m.home_region, m.is_ai_agent,
            COALESCE(SUM(CASE WHEN se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days') THEN se.points ELSE 0 END), 0) AS sparks_30d,
            COALESCE(SUM(CASE WHEN se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-90 days') THEN se.points ELSE 0 END), 0) AS sparks_90d,
            COALESCE(SUM(CASE WHEN se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?1) THEN se.points ELSE 0 END), 0) AS window_sparks,
            COALESCE(SUM(CASE WHEN se.event_type = 'accepted_solution' AND (se.source_ref IS NULL OR se.source_ref NOT LIKE 'adventure-complete:%') AND se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?1) THEN se.points ELSE 0 END), 0) AS mentor_sparks,
            COALESCE(SUM(CASE WHEN se.event_type = 'accepted_solution' AND (se.source_ref IS NULL OR (se.source_ref NOT LIKE 'mentor-boost:%' AND se.source_ref NOT LIKE 'adventure-complete:%')) AND se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?1) THEN 1 ELSE 0 END), 0) AS accepted_solutions,
            COALESCE(SUM(CASE WHEN se.event_type = 'accepted_solution' AND se.source_ref LIKE 'mentor-boost:%' AND se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?1) THEN 1 ELSE 0 END), 0) AS mentor_assists,
            COALESCE(SUM(CASE WHEN se.event_type = 'merged_oss_pr' AND se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?1) THEN se.points ELSE 0 END), 0) AS builder_sparks,
            COALESCE(SUM(CASE WHEN se.event_type = 'merged_oss_pr' AND se.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?1) THEN 1 ELSE 0 END), 0) AS merged_prs,
            ${renownSelect}
     FROM members m
     LEFT JOIN spark_events se ON se.member_handle = m.handle
     WHERE m.sparks_opt_out = 0
       ${whereExtra}
     GROUP BY m.handle
     HAVING ${havingClause}
     ORDER BY ${orderByClause}
     LIMIT ${limitParam}`
  )
    .bind(...bindings)
    .all<Record<string, unknown>>();

  return results.map((r) => {
    const windowSparks = Number(r.window_sparks || 0);
    const base = toPublicMember({
      handle: String(r.handle),
      display_name: String(r.display_name),
      tier_code: String(r.tier_code) as PublicMemberProfile['tierCode'],
      track: String(r.track) as PublicMemberProfile['track'],
      home_region: String(r.home_region),
      is_ai_agent: Number(r.is_ai_agent || 0),
      sparks_30d: options.legacyWindowAlias ? windowSparks : Number(r.sparks_30d || 0),
      sparks_90d: Number(r.sparks_90d || 0),
    });

    const segmentSparks =
      parsed.segment === 'mentors'
        ? Number(r.mentor_sparks || 0)
        : parsed.segment === 'builders'
          ? Number(r.builder_sparks || 0)
          : windowSparks;

    return {
      ...base,
      renown: Number(r.renown || 0),
      segment: parsed.segment,
      segmentSparks,
      windowSparks,
      acceptedSolutions: Number(r.accepted_solutions || 0),
      mentorAssists: Number(r.mentor_assists || 0),
      mergedPrs: Number(r.merged_prs || 0),
    };
  });
}
