// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ANTI_GAMING,
  SESSION_COOKIE_NAME,
  TROPHY_CATALOG,
  addIsoWeeks,
  awardStageDownMentorBonus,
  computeStageDownMentorPoints,
  evaluateMemberTrophies,
  handleRequest,
  listSegmentedLeaderboard,
  parseLeaderboardSegment,
  signHmacSha256Hex,
  syncMemberStreak,
  toIsoWeek,
  type D1DatabaseLike,
  type D1PreparedLike,
  type WorkerEnv,
} from '../src/index.ts';

interface GamificationTestEnv extends WorkerEnv {
  DB: D1DatabaseLike;
  SITE_URL: string;
  SESSION_SECRET: string;
  GITHUB_WEBHOOK_SECRET: string;
  EVENTS_WEBHOOK_SECRET: string;
}

const ORIGIN = 'https://community.coloradostartups.org';
const TEST_SESSION_SECRET = 'test-gamification-secret-0123456789abcdef0123456789';
const TEST_GH_SECRET = 'test-gh-webhook-secret';
const TEST_EVENTS_SECRET = 'test-events-webhook-secret';

function createD1Harness(): { sqlite: DatabaseSync; env: GamificationTestEnv } {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0001_init.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0002_seed_colorado.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0003_trophies_adventures.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0004_update_region_summaries.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0005_therma_caldera_helios_mesa.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0006_hero_agent_disclosure.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0007_decision_152_regions.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(__dirname, '../migrations/0008_level_labels.sql'), 'utf8'));

  const db: D1DatabaseLike = {
    prepare(query: string): D1PreparedLike {
      let params: SQLInputValue[] = [];
      const stmt: D1PreparedLike = {
        bind(...values: unknown[]) {
          params = values as SQLInputValue[];
          return stmt;
        },
        async all<T = Record<string, unknown>>() {
          return { results: sqlite.prepare(query).all(...params) as T[] };
        },
        async first<T = Record<string, unknown>>() {
          return (sqlite.prepare(query).get(...params) as T | undefined) ?? null;
        },
        async run() {
          const info = sqlite.prepare(query).run(...params);
          return {
            success: true,
            meta: {
              changes: Number(info.changes || 0),
              last_row_id: Number(info.lastInsertRowid || 0),
            },
          };
        },
      };
      return stmt;
    },
  };

  return {
    sqlite,
    env: {
      DB: db,
      COMMUNITY_NAME: 'Colorado Startups',
      SITE_URL: ORIGIN,
      MAIN_SITE_URL: 'https://coloradostartups.org',
      SESSION_SECRET: TEST_SESSION_SECRET,
      GITHUB_WEBHOOK_SECRET: TEST_GH_SECRET,
      EVENTS_WEBHOOK_SECRET: TEST_EVENTS_SECRET,
    },
  };
}

async function issueSessionCookie(
  sqlite: DatabaseSync,
  env: GamificationTestEnv,
  handle: string
): Promise<string> {
  const rawToken = createHash('sha256').update(`session:${handle}:${Math.random()}`).digest('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  sqlite
    .prepare(
      `INSERT INTO sessions (token_hash, member_handle, expires_at)
       VALUES (?, ?, '2099-01-01T00:00:00Z')`
    )
    .run(tokenHash, handle);

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.SESSION_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawToken));
  const sigHex = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${SESSION_COOKIE_NAME}=${rawToken}.${sigHex}`;
}

async function seedMember(
  sqlite: DatabaseSync,
  env: GamificationTestEnv,
  options: {
    handle: string;
    displayName?: string;
    tierCode?: 'L0' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
    track?: 'exploring' | 'revenue_led' | 'capital_led';
    homeRegion?: string;
    privateMetricUsd?: number;
    sparksOptOut?: number;
    isAiAgent?: number;
  }
): Promise<string> {
  sqlite
    .prepare(
      `INSERT INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, hud_hidden, sparks_opt_out, is_ai_agent)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .run(
      options.handle,
      options.displayName ?? options.handle,
      options.tierCode ?? 'L0',
      options.track ?? 'exploring',
      options.homeRegion ?? 'photon-mountain',
      options.privateMetricUsd ?? 0,
      options.sparksOptOut ?? 0,
      options.isAiAgent ?? 0
    );
  return issueSessionCookie(sqlite, env, options.handle);
}

test('All 8 canonical trophies evaluate idempotently and accumulate Renown accurately', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    assert.equal(TROPHY_CATALOG.length, 8);
    const dbBadges = sqlite
      .prepare('SELECT slug, renown_value FROM badges ORDER BY slug')
      .all() as Array<{ slug: string; renown_value: number }>;
    assert.equal(dbBadges.length, 8);
    for (const row of dbBadges) {
      const spec = TROPHY_CATALOG.find((t) => t.slug === row.slug);
      assert.ok(spec, `Missing ${row.slug} in TROPHY_CATALOG`);
      assert.equal(spec.renownValue, row.renown_value);
    }

    const aliceCookie = await seedMember(sqlite, env, {
      handle: 'alice-all8',
      displayName: 'alice-all8',
      tierCode: 'L0',
      track: 'exploring',
      homeRegion: 'photon-mountain',
      privateMetricUsd: 0,
    });
    const bobCookie = await seedMember(sqlite, env, {
      handle: 'bob-space',
      displayName: 'Bob Space',
      homeRegion: 'fluxon-ridge',
    });
    const carolCookie = await seedMember(sqlite, env, {
      handle: 'carol-fusion',
      displayName: 'Carol Fusion',
      homeRegion: 'plasma-prairie',
    });

    // Fresh unconfigured member starts with 0 badges and 0 Renown.
    const initialEval = await evaluateMemberTrophies(env, 'alice-all8');
    assert.equal(initialEval.totalRenown, 0);
    assert.deepEqual(initialEval.earnedBadges, []);

    // 1. Pathfinder via POST /api/me (+25 Renown)
    const meRes = await handleRequest(
      new Request(`${ORIGIN}/api/me`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
        body: JSON.stringify({
          display_name: 'Alice Founder',
          home_region: 'photon-mountain',
          annual_revenue_usd: 18_000,
          total_capital_usd: 0,
        }),
      }),
      env
    );
    assert.equal(meRes.status, 200);
    let evalNow = await evaluateMemberTrophies(env, 'alice-all8');
    assert.ok(evalNow.earnedBadges.some((b) => b.slug === 'pathfinder'));
    assert.equal(evalNow.totalRenown, 25);

    // 2 & 3. First Spark (+25) + Open Source Smith (+50) via GitHub webhook
    const prBody = JSON.stringify({
      action: 'closed',
      pull_request: { number: 42, merged: true, user: { login: 'alice-all8' } },
      repository: { full_name: 'Colorado-Startups/guildalf' },
    });
    const prSig = await signHmacSha256Hex(TEST_GH_SECRET, prBody);
    const prRes = await handleRequest(
      new Request(`${ORIGIN}/webhooks/github`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'pull_request',
          'x-hub-signature-256': prSig,
        },
        body: prBody,
      }),
      env
    );
    assert.equal(prRes.status, 200);
    evalNow = await evaluateMemberTrophies(env, 'alice-all8');
    assert.ok(evalNow.earnedBadges.some((b) => b.slug === 'first-spark'));
    assert.ok(evalNow.earnedBadges.some((b) => b.slug === 'open-source-smith'));
    assert.equal(evalNow.totalRenown, 100);

    // 4. Trail Guide (+50) via accepted reply
    const bobTopicRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: bobCookie },
        body: JSON.stringify({
          hall_slug: 'quest-board',
          title: 'How to set up D1 migrations?',
          body: 'Need help with wrangler migrations.',
        }),
      }),
      env
    );
    const bobTopicId = ((await bobTopicRes.json()) as { topic: { id: number } }).topic.id;
    const aliceReplyRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${bobTopicId}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
        body: JSON.stringify({ body: 'Run wrangler d1 migrations apply --remote.' }),
      }),
      env
    );
    const aliceReplyId = ((await aliceReplyRes.json()) as { reply: { id: number } }).reply.id;
    const acceptRes = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${aliceReplyId}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: bobCookie },
      }),
      env
    );
    assert.equal(acceptRes.status, 200);
    evalNow = await evaluateMemberTrophies(env, 'alice-all8');
    assert.ok(evalNow.earnedBadges.some((b) => b.slug === 'trail-guide'));
    assert.equal(evalNow.totalRenown, 150);

    // 5. Region Champion (+40) via Events webhook
    const evtBody = JSON.stringify({
      event_id: 'boulder-q1-summit',
      region_id: 'photon-mountain',
      member_handle: 'alice-all8',
      checked_in: true,
    });
    const evtSig = await signHmacSha256Hex(TEST_EVENTS_SECRET, evtBody);
    const evtRes = await handleRequest(
      new Request(`${ORIGIN}/webhooks/events`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-guildalf-signature-256': evtSig },
        body: evtBody,
      }),
      env
    );
    assert.equal(evtRes.status, 200);
    evalNow = await evaluateMemberTrophies(env, 'alice-all8');
    assert.ok(evalNow.earnedBadges.some((b) => b.slug === 'region-champion'));
    assert.equal(evalNow.totalRenown, 190);

    // 6. Cross-Region Ally (+35) via cross-region peer kudos
    const kudosRes = await handleRequest(
      new Request(`${ORIGIN}/api/kudos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
        body: JSON.stringify({ receiver_handle: 'bob-space' }),
      }),
      env
    );
    assert.equal(kudosRes.status, 201);
    evalNow = await evaluateMemberTrophies(env, 'alice-all8');
    assert.ok(evalNow.earnedBadges.some((b) => b.slug === 'cross-region-ally'));
    assert.equal(evalNow.totalRenown, 225);

    // 7. Streak Forger (+35) via 3 consecutive ISO weeks
    await syncMemberStreak(env, 'alice-all8', '2026-W40');
    await syncMemberStreak(env, 'alice-all8', '2026-W41');
    await syncMemberStreak(env, 'alice-all8', '2026-W42');
    evalNow = await evaluateMemberTrophies(env, 'alice-all8');
    assert.ok(evalNow.earnedBadges.some((b) => b.slug === 'streak-forger'));
    assert.equal(evalNow.totalRenown, 260);

    // 8. Guild Architect (+75) via high-signal topic with >= 2 distinct non-author replies
    const archTopicRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: aliceCookie },
        body: JSON.stringify({
          hall_slug: 'tavern',
          title: 'Colorado founder telemetry architecture guide',
          body: 'Sharing our D1 + Workers pattern.',
        }),
      }),
      env
    );
    const archTopicId = ((await archTopicRes.json()) as { topic: { id: number } }).topic.id;
    await handleRequest(
      new Request(`${ORIGIN}/api/topics/${archTopicId}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: bobCookie },
        body: JSON.stringify({ body: 'Helpful pattern for Fluxon Ridge.' }),
      }),
      env
    );
    await handleRequest(
      new Request(`${ORIGIN}/api/topics/${archTopicId}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: carolCookie },
        body: JSON.stringify({ body: 'Adopted in Plasma Prairie too.' }),
      }),
      env
    );

    // Carol's 2nd reply immediately unlocks Guild Architect for Alice without extra evaluation calls.
    const aliceTrophiesRes = await handleRequest(
      new Request(`${ORIGIN}/api/trophies?handle=alice-all8`),
      env
    );
    const aliceTrophiesBody = (await aliceTrophiesRes.json()) as {
      member: { total_renown: number; earned_badges: Array<{ slug: string }> };
    };
    assert.ok(aliceTrophiesBody.member.earned_badges.some((b) => b.slug === 'guild-architect'));
    assert.equal(aliceTrophiesBody.member.total_renown, 335);

    // Evaluate concurrently on a new SQLite-seeded PR event to confirm idempotent single-unlock reporting.
    sqlite
      .prepare(
        `INSERT INTO spark_events (member_handle, event_type, points, region_id, source_ref)
         VALUES ('bob-space', 'merged_oss_pr', 25, 'fluxon-ridge', 'Colorado-Startups/guildalf#90')`
      )
      .run();
    const concurrentEvals = await Promise.all(
      Array.from({ length: 4 }, () => evaluateMemberTrophies(env, 'bob-space'))
    );
    const smithUnlocks = concurrentEvals.filter((res) =>
      res.newlyUnlocked.some((b) => b.slug === 'open-source-smith')
    );
    assert.equal(smithUnlocks.length, 1);

    const finalEval = await evaluateMemberTrophies(env, 'alice-all8');
    assert.equal(finalEval.earnedBadges.length, 8);
    assert.equal(finalEval.totalRenown, 335);
    assert.deepEqual(finalEval.newlyUnlocked, []);

    const badgeCountRow = sqlite
      .prepare('SELECT COUNT(*) AS c FROM member_badges WHERE member_handle = ?')
      .get('alice-all8') as { c: number };
    assert.equal(badgeCountRow.c, 8);
  } finally {
    sqlite.close();
  }
});

test('Stage-Down Mentor 1.5x boost rewards L3-L5 helping L0-L2 (23 Sparks), blocks same-tier, and deduplicates', async () => {
  // Pure math checks
  assert.deepEqual(computeStageDownMentorPoints(15, 'L4', 'L0'), {
    applied: true,
    multiplier: 1.5,
    basePoints: 15,
    bonusPoints: 8,
    totalPoints: 23,
    helperTier: 'L4',
    recipientTier: 'L0',
  });
  assert.equal(computeStageDownMentorPoints(15, 'L3', 'L2').totalPoints, 23);
  assert.equal(computeStageDownMentorPoints(15, 'L5', 'L1').bonusPoints, 8);
  assert.equal(computeStageDownMentorPoints(15, 'L2', 'L0').applied, false);
  assert.equal(computeStageDownMentorPoints(15, 'L4', 'L3').applied, false);
  assert.equal(computeStageDownMentorPoints(15, 'L4', 'L4').applied, false);

  const { sqlite, env } = createD1Harness();
  try {
    const l0Cookie = await seedMember(sqlite, env, {
      handle: 'l0-asker',
      displayName: 'L0 Asker',
      tierCode: 'L0',
      track: 'exploring',
    });
    const l4Cookie = await seedMember(sqlite, env, {
      handle: 'l4-mentor',
      displayName: 'L4 Mentor',
      tierCode: 'L4',
      track: 'revenue_led',
      privateMetricUsd: 25_000_000,
    });
    const l4PeerCookie = await seedMember(sqlite, env, {
      handle: 'l4-peer',
      displayName: 'L4 Peer',
      tierCode: 'L4',
      track: 'revenue_led',
    });

    // 1. L4 mentor helps L0 founder -> 23 Sparks (15 base + 8 stage-down mentor boost)
    const t1Res = await handleRequest(
      new Request(`${ORIGIN}/api/topics`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: l0Cookie },
        body: JSON.stringify({
          hall_slug: 'l0-trailhead',
          title: 'Pricing first enterprise pilot',
          body: 'How should an L0 founder structure pilot pricing?',
        }),
      }),
      env
    );
    const t1Id = ((await t1Res.json()) as { topic: { id: number } }).topic.id;

    const r1Res = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${t1Id}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: l4Cookie },
        body: JSON.stringify({ body: 'Anchor pilot to annual value with a 60-day success exit.' }),
      }),
      env
    );
    const r1Id = ((await r1Res.json()) as { reply: { id: number } }).reply.id;

    const accept1 = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${r1Id}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: l0Cookie },
      }),
      env
    );
    assert.equal(accept1.status, 200);
    const accept1Raw = await accept1.text();
    assert.equal(accept1Raw.includes('25000000'), false);
    assert.equal(accept1Raw.includes('private_metric_usd'), false);

    const accept1Body = JSON.parse(accept1Raw) as {
      award: { status: string; points: number };
      mentor_boost: { applied: boolean; multiplier: number; bonus_points: number; total_points: number };
    };
    assert.equal(accept1Body.award.status, 'awarded');
    assert.equal(accept1Body.award.points, 23);
    assert.equal(accept1Body.mentor_boost.applied, true);
    assert.equal(accept1Body.mentor_boost.multiplier, 1.5);
    assert.equal(accept1Body.mentor_boost.bonus_points, 8);
    assert.equal(accept1Body.mentor_boost.total_points, 23);

    // Concurrent replay of awardStageDownMentorBonus on the same topic never double-awards.
    const dupBonusResults = await Promise.all(
      Array.from({ length: 4 }, () =>
        awardStageDownMentorBonus(env, {
          helperHandle: 'l4-mentor',
          recipientHandle: 'l0-asker',
          basePoints: 15,
          sourceRef: `topic:${t1Id}`,
        })
      )
    );
    assert.equal(
      dupBonusResults.every((r) => r.applied === false && r.status === 'duplicate' && r.bonusPoints === 0),
      true
    );

    // 2. Same-tier L4 mentor helping L4 peer -> 15 Sparks (no stage-down boost)
    const t2Res = await handleRequest(
      new Request(`${ORIGIN}/api/topics`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: l4PeerCookie },
        body: JSON.stringify({
          hall_slug: 'l4-alpine',
          title: 'Multi-region VP Sales comp',
          body: 'Comparing OTE structures at L4.',
        }),
      }),
      env
    );
    const t2Id = ((await t2Res.json()) as { topic: { id: number } }).topic.id;
    const r2Res = await handleRequest(
      new Request(`${ORIGIN}/api/topics/${t2Id}/replies`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: l4Cookie },
        body: JSON.stringify({ body: '50/50 base/variable with 4x quota.' }),
      }),
      env
    );
    const r2Id = ((await r2Res.json()) as { reply: { id: number } }).reply.id;

    const accept2 = await handleRequest(
      new Request(`${ORIGIN}/api/replies/${r2Id}/accept`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: l4PeerCookie },
      }),
      env
    );
    const accept2Body = (await accept2.json()) as {
      award: { points: number };
      mentor_boost: { applied: boolean; bonus_points: number; total_points: number };
    };
    assert.equal(accept2Body.award.points, 15);
    assert.equal(accept2Body.mentor_boost.applied, false);
    assert.equal(accept2Body.mentor_boost.bonus_points, 0);
    assert.equal(accept2Body.mentor_boost.total_points, 15);

    const sumRow = sqlite
      .prepare('SELECT COALESCE(SUM(points), 0) AS total FROM spark_events WHERE member_handle = ?')
      .get('l4-mentor') as { total: number };
    assert.equal(sumRow.total, 38);
  } finally {
    sqlite.close();
  }
});

test('Streak Forger enforces max 1 Grace Shield per 30 days atomically under Promise.all concurrency', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    const cookie = await seedMember(sqlite, env, {
      handle: 'streak-founder',
      displayName: 'Streak Founder',
    });

    // Active in 2025-W47, skipped 2025-W48, then concurrent check-ins in 2025-W49.
    const week1 = await syncMemberStreak(env, 'streak-founder', '2025-W47');
    assert.equal(week1.currentStreak, 1);
    assert.equal(week1.graceShieldAvailable, true);

    const raceResults = await Promise.all(
      Array.from({ length: 6 }, () => syncMemberStreak(env, 'streak-founder', '2025-W49'))
    );
    const shieldAppliedCount = raceResults.filter((r) => r.shieldApplied).length;
    assert.equal(shieldAppliedCount, 1);

    for (const res of raceResults) {
      assert.equal(res.currentStreak, 3);
      assert.equal(res.longestStreak, 3);
      assert.equal(res.graceShieldAvailable, false);
    }

    const ledgerRows = (
      sqlite
        .prepare('SELECT iso_week, shield_used FROM streak_ledger WHERE member_handle = ? ORDER BY iso_week')
        .all('streak-founder') as Array<{ iso_week: string; shield_used: number }>
    ).map((r) => ({ iso_week: String(r.iso_week), shield_used: Number(r.shield_used) }));
    assert.deepEqual(ledgerRows, [
      { iso_week: '2025-W47', shield_used: 0 },
      { iso_week: '2025-W48', shield_used: 1 },
      { iso_week: '2025-W49', shield_used: 0 },
    ]);

    // Streak Forger badge unlocks at >= 3 weeks.
    const trophyRes = await evaluateMemberTrophies(env, 'streak-founder');
    assert.ok(trophyRes.earnedBadges.some((b) => b.slug === 'streak-forger'));

    // Second missed week (skip 2025-W50, sync 2025-W51) within 30 days CANNOT use another Grace Shield.
    const secondGap = await syncMemberStreak(env, 'streak-founder', '2025-W51');
    assert.equal(secondGap.shieldApplied, false);
    assert.equal(secondGap.currentStreak, 1);
    assert.equal(secondGap.longestStreak, 3);
    assert.equal(secondGap.graceShieldAvailable, false);

    // After 30 days pass on the prior shield, Grace Shield becomes available again across year boundary.
    sqlite
      .prepare(
        `UPDATE streak_ledger
         SET created_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-31 days')
         WHERE member_handle = ? AND shield_used = 1`
      )
      .run('streak-founder');

    // 2025-W51 was active; skip 2025-W52 and sync 2026-W01 across the ISO year boundary.
    const nextAfterGap = addIsoWeeks('2025-W51', 2);
    assert.equal(nextAfterGap, '2026-W01');
    const recovered = await syncMemberStreak(env, 'streak-founder', nextAfterGap);
    assert.equal(recovered.shieldApplied, true);
    assert.equal(recovered.currentStreak, 3);
    assert.equal(recovered.longestStreak, 3);
    assert.equal(recovered.graceShieldAvailable, false);

    // HTTP POST /api/streak/checkin and GET /api/trophies?handle=...
    const checkinRes = await handleRequest(
      new Request(`${ORIGIN}/api/streak/checkin`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie },
      }),
      env
    );
    assert.equal(checkinRes.status, 200);
    const checkinBody = (await checkinRes.json()) as {
      ok: boolean;
      iso_week: string;
      grace_shield_available: boolean;
      total_renown: number;
    };
    assert.equal(checkinBody.ok, true);
    assert.equal(checkinBody.iso_week, toIsoWeek(new Date()));
    assert.equal(checkinBody.grace_shield_available, false);
    assert.ok(checkinBody.total_renown >= 35);

    const trophiesGet = await handleRequest(
      new Request(`${ORIGIN}/api/trophies?handle=streak-founder`),
      env
    );
    assert.equal(trophiesGet.status, 200);
    const trophiesBody = (await trophiesGet.json()) as {
      catalog: unknown[];
      grace_shield_available: boolean;
      member: { handle: string; total_renown: number; streak: { longest_streak: number } };
    };
    assert.equal(trophiesBody.catalog.length, 8);
    assert.equal(trophiesBody.grace_shield_available, false);
    assert.equal(trophiesBody.member.handle, 'streak-founder');
    assert.equal(trophiesBody.member.streak.longest_streak, 3);

    // Concurrent calls bridging two distinct gaps in the same 30-day window allow at most 1 shield total.
    await seedMember(sqlite, env, { handle: 'dual-gap-user', displayName: 'Dual Gap' });
    sqlite
      .prepare(
        `INSERT INTO streak_ledger (member_handle, iso_week, shield_used)
         VALUES ('dual-gap-user', '2026-W40', 0), ('dual-gap-user', '2026-W42', 0)`
      )
      .run();
    const dualRace = await Promise.all([
      syncMemberStreak(env, 'dual-gap-user', '2026-W42'),
      syncMemberStreak(env, 'dual-gap-user', '2026-W44'),
      syncMemberStreak(env, 'dual-gap-user', '2026-W44'),
    ]);
    assert.equal(dualRace.filter((r) => r.shieldApplied).length, 1);
    const shieldCount = sqlite
      .prepare('SELECT COUNT(*) AS c FROM streak_ledger WHERE member_handle = ? AND shield_used = 1')
      .get('dual-gap-user') as { c: number };
    assert.equal(shieldCount.c, 1);
  } finally {
    sqlite.close();
  }
});

test('Summit Raid and Weekly Bounties enforce atomic single-winner completion under concurrent Promise.all', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    const cookies: string[] = [];
    for (let i = 1; i <= 5; i++) {
      cookies.push(
        await seedMember(sqlite, env, {
          handle: `raider-${i}`,
          displayName: `Raider ${i}`,
          homeRegion: 'photon-mountain',
        })
      );
    }

    // Create an unsolved topic in quest-board and confirm GET /api/bounties lists it.
    const questRes = await handleRequest(
      new Request(`${ORIGIN}/api/topics`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: cookies[0] },
        body: JSON.stringify({
          hall_slug: 'quest-board',
          title: 'Open D1 index optimization bounty',
          body: 'How should we index streak_ledger?',
        }),
      }),
      env
    );
    const questTopicId = ((await questRes.json()) as { topic: { id: number } }).topic.id;

    const bountiesRes = await handleRequest(new Request(`${ORIGIN}/api/bounties`), env);
    assert.equal(bountiesRes.status, 200);
    const bountiesBody = (await bountiesRes.json()) as {
      adventures: Array<{ slug: string }>;
      open_quests: Array<{ id: number }>;
    };
    assert.ok(bountiesBody.adventures.some((a) => a.slug === 'monthly-summit-raid'));
    assert.ok(bountiesBody.adventures.some((a) => a.slug === 'weekly-bounty-board'));
    assert.ok(bountiesBody.open_quests.some((q) => q.id === questTopicId));

    // Advance monthly-summit-raid to 22/25 via one authenticated request.
    sqlite
      .prepare("UPDATE adventures SET current_value = 22 WHERE slug = 'monthly-summit-raid'")
      .run();

    // Input validation checks
    const badDelta = await handleRequest(
      new Request(`${ORIGIN}/api/adventures/monthly-summit-raid/contribute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: cookies[0] },
        body: JSON.stringify({ delta: 6 }),
      }),
      env
    );
    assert.equal(badDelta.status, 400);

    // 5 concurrent raiders submit delta=3 when 3 remains (22 -> 25).
    const raidRace = await Promise.all(
      cookies.map((cookie, idx) =>
        handleRequest(
          new Request(`${ORIGIN}/api/adventures/monthly-summit-raid/contribute`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
            body: JSON.stringify({ delta: 3, note: `Shipped PR #${idx + 1}` }),
          }),
          env
        )
      )
    );
    const raidStatuses = raidRace.map((r) => r.status).sort((a, b) => a - b);
    assert.deepEqual(raidStatuses, [200, 409, 409, 409, 409]);

    const winnerResponse = raidRace.find((r) => r.status === 200)!;
    const winnerBody = (await winnerResponse.json()) as {
      ok: boolean;
      completed_now: boolean;
      adventure: { status: string; currentValue: number; progressPct: number };
      award: { status: string; points: number };
      unlocked_badges: Array<{ slug: string }>;
    };
    assert.equal(winnerBody.ok, true);
    assert.equal(winnerBody.completed_now, true);
    assert.equal(winnerBody.adventure.status, 'completed');
    assert.equal(winnerBody.adventure.currentValue, 25);
    assert.equal(winnerBody.adventure.progressPct, 100);
    assert.equal(winnerBody.award.status, 'awarded');
    assert.equal(winnerBody.award.points, 25);
    assert.ok(winnerBody.unlocked_badges.some((b) => b.slug === 'guild-architect'));

    // Strictly 1 bounty completion spark event in DB across all raiders.
    const bountyRows = sqlite
      .prepare(
        `SELECT member_handle, points FROM spark_events
         WHERE source_ref = 'adventure-complete:monthly-summit-raid'`
      )
      .all() as Array<{ member_handle: string; points: number }>;
    assert.equal(bountyRows.length, 1);
    assert.equal(bountyRows[0].points, 25);

    // GET /api/adventures shows caller progress when authenticated.
    const advRes = await handleRequest(
      new Request(`${ORIGIN}/api/adventures`, {
        headers: { cookie: `session_ignored=1; ${cookies[0]}` },
      }),
      env
    );
    const advJson = (await advRes.json()) as {
      adventures: Array<{ slug: string; status: string; progressPct: number }>;
    };
    const raid = advJson.adventures.find((a) => a.slug === 'monthly-summit-raid')!;
    assert.equal(raid.status, 'completed');
    assert.equal(raid.progressPct, 100);

    // Opted-out member completing weekly-bounty-board honors sparks_opt_out (0 Sparks awarded).
    const optedOutCookie = await seedMember(sqlite, env, {
      handle: 'quiet-contributor',
      displayName: 'Quiet Contributor',
      sparksOptOut: 1,
    });
    sqlite
      .prepare("UPDATE adventures SET current_value = 4 WHERE slug = 'weekly-bounty-board'")
      .run();
    const quietComplete = await handleRequest(
      new Request(`${ORIGIN}/api/adventures/weekly-bounty-board/contribute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: optedOutCookie },
        body: JSON.stringify({ delta: 1, note: 'Silent fix' }),
      }),
      env
    );
    assert.equal(quietComplete.status, 200);
    const quietBody = (await quietComplete.json()) as {
      completed_now: boolean;
      award: { status: string; points: number };
      note: string | null;
    };
    assert.equal(quietBody.completed_now, true);
    assert.equal(quietBody.award.status, 'opted_out');
    assert.equal(quietBody.award.points, 0);
    assert.equal(quietBody.note, 'Silent fix');

    // Final delta > remaining target only credits the accepted delta to member_progress.
    sqlite
      .prepare("UPDATE adventures SET current_value = 2 WHERE slug = 'demo-rally'")
      .run();
    const cappedRallyRes = await handleRequest(
      new Request(`${ORIGIN}/api/adventures/demo-rally/contribute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: cookies[1] },
        body: JSON.stringify({ delta: 3 }),
      }),
      env
    );
    assert.equal(cappedRallyRes.status, 200);
    const cappedRallyBody = (await cappedRallyRes.json()) as {
      completed_now: boolean;
      adventure: { currentValue: number; status: string };
      member_progress: { progress: number };
    };
    assert.equal(cappedRallyBody.completed_now, true);
    assert.equal(cappedRallyBody.adventure.currentValue, 3);
    assert.equal(cappedRallyBody.adventure.status, 'completed');
    assert.equal(cappedRallyBody.member_progress.progress, 1);

    // Onboarding (first-ascent) completes per member without closing for other members, and never awards Region Champion.
    const onboardCookieA = await seedMember(sqlite, env, {
      handle: 'onboard-a',
      displayName: 'Onboard A',
      homeRegion: 'plasma-prairie',
    });
    const onboardCookieB = await seedMember(sqlite, env, {
      handle: 'onboard-b',
      displayName: 'Onboard B',
      homeRegion: 'fluxon-ridge',
    });

    const onboardA = await handleRequest(
      new Request(`${ORIGIN}/api/adventures/first-ascent/contribute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: onboardCookieA },
        body: JSON.stringify({ delta: 4 }),
      }),
      env
    );
    assert.equal(onboardA.status, 200);
    const onboardABody = (await onboardA.json()) as {
      completed_now: boolean;
      unlocked_badges: Array<{ slug: string }>;
    };
    assert.equal(onboardABody.completed_now, true);
    assert.ok(onboardABody.unlocked_badges.some((b) => b.slug === 'pathfinder'));
    assert.equal(
      onboardABody.unlocked_badges.some((b) => b.slug === 'region-champion'),
      false
    );

    // Second founder can still complete first-ascent independently; first founder cannot repeat.
    const onboardB = await handleRequest(
      new Request(`${ORIGIN}/api/adventures/first-ascent/contribute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: onboardCookieB },
        body: JSON.stringify({ delta: 4 }),
      }),
      env
    );
    assert.equal(onboardB.status, 200);
    assert.equal(((await onboardB.json()) as { completed_now: boolean }).completed_now, true);

    const onboardARepeat = await handleRequest(
      new Request(`${ORIGIN}/api/adventures/first-ascent/contribute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: onboardCookieA },
        body: JSON.stringify({ delta: 1 }),
      }),
      env
    );
    assert.equal(onboardARepeat.status, 409);

    // Raid/bounty completion awards overall Sparks without polluting mentors accepted-solution counts.
    const mentorsAfterRaid = await listSegmentedLeaderboard(env, { segment: 'mentors' });
    assert.equal(mentorsAfterRaid.length, 0);
  } finally {
    sqlite.close();
  }
});

test('Shared adventures enforce per-member 5-cap under Promise.all, reject expired ends_at, require multi-member raid completion, and withhold Guild Architect on partial progress', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    assert.equal(ANTI_GAMING.adventureSharedMaxProgressPerMember, 5);

    const memberCookies: string[] = [];
    for (let i = 1; i <= 5; i++) {
      memberCookies.push(
        await seedMember(sqlite, env, {
          handle: `guild-member-${i}`,
          displayName: `Guild Member ${i}`,
          homeRegion: 'photon-mountain',
        })
      );
    }

    // 1. Expired ends_at returns 409 adventure_not_active.
    sqlite
      .prepare("UPDATE adventures SET ends_at = '2020-01-01T00:00:00Z' WHERE slug = 'demo-rally'")
      .run();
    const expiredRes = await handleRequest(
      new Request(`${ORIGIN}/api/adventures/demo-rally/contribute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: memberCookies[0] },
        body: JSON.stringify({ delta: 1 }),
      }),
      env
    );
    assert.equal(expiredRes.status, 409);
    assert.equal(((await expiredRes.json()) as { error: string }).error, 'adventure_not_active');

    // 2. Partial progress (delta: 3) on uncompleted weekly-bounty-board (0/5) does NOT unlock guild-architect.
    const partialBountyRes = await handleRequest(
      new Request(`${ORIGIN}/api/adventures/weekly-bounty-board/contribute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: memberCookies[0] },
        body: JSON.stringify({ delta: 3 }),
      }),
      env
    );
    assert.equal(partialBountyRes.status, 200);
    const partialBody = (await partialBountyRes.json()) as {
      completed_now: boolean;
      unlocked_badges: Array<{ slug: string }>;
    };
    assert.equal(partialBody.completed_now, false);
    assert.equal(
      partialBody.unlocked_badges.some((b) => b.slug === 'guild-architect'),
      false
    );

    const evalPartial = await evaluateMemberTrophies(env, 'guild-member-1');
    assert.equal(
      evalPartial.earnedBadges.some((b) => b.slug === 'guild-architect'),
      false
    );

    // 3. Concurrent Promise.all requests from one member cannot exceed adventureSharedMaxProgressPerMember (5).
    const soloSpam = await Promise.all(
      Array.from({ length: 5 }, () =>
        handleRequest(
          new Request(`${ORIGIN}/api/adventures/monthly-summit-raid/contribute`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: memberCookies[0] },
            body: JSON.stringify({ delta: 3 }),
          }),
          env
        )
      )
    );
    assert.deepEqual(soloSpam.map((r) => r.status).sort((a, b) => a - b), [200, 429, 429, 429, 429]);

    const topOff = await handleRequest(
      new Request(`${ORIGIN}/api/adventures/monthly-summit-raid/contribute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: memberCookies[0] },
        body: JSON.stringify({ delta: 2 }),
      }),
      env
    );
    assert.equal(topOff.status, 200);
    assert.equal(((await topOff.json()) as { member_progress: { progress: number } }).member_progress.progress, 5);

    const overCap = await handleRequest(
      new Request(`${ORIGIN}/api/adventures/monthly-summit-raid/contribute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: memberCookies[0] },
        body: JSON.stringify({ delta: 1 }),
      }),
      env
    );
    assert.equal(overCap.status, 429);
    assert.equal(((await overCap.json()) as { error: string }).error, 'adventure_contribution_cap_reached');

    // Concurrent delta: 2 race on a fresh member never exceeds cap (4 <= 5).
    const twoStepRace = await Promise.all(
      Array.from({ length: 5 }, () =>
        handleRequest(
          new Request(`${ORIGIN}/api/adventures/monthly-summit-raid/contribute`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: memberCookies[1] },
            body: JSON.stringify({ delta: 2 }),
          }),
          env
        )
      )
    );
    assert.deepEqual(twoStepRace.map((r) => r.status).sort((a, b) => a - b), [200, 200, 429, 429, 429]);
    const member2Final = await handleRequest(
      new Request(`${ORIGIN}/api/adventures/monthly-summit-raid/contribute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: memberCookies[1] },
        body: JSON.stringify({ delta: 1 }),
      }),
      env
    );
    assert.equal(member2Final.status, 200);

    // 4. Multi-member collaboration (members 3, 4, 5 each contribute 5) completes monthly-summit-raid (10 -> 25).
    for (let idx = 2; idx <= 4; idx++) {
      const res = await handleRequest(
        new Request(`${ORIGIN}/api/adventures/monthly-summit-raid/contribute`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: memberCookies[idx] },
          body: JSON.stringify({ delta: 5 }),
        }),
        env
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        completed_now: boolean;
        adventure: { currentValue: number; status: string };
      };
      if (idx === 4) {
        assert.equal(body.completed_now, true);
        assert.equal(body.adventure.currentValue, 25);
        assert.equal(body.adventure.status, 'completed');
      } else {
        assert.equal(body.completed_now, false);
      }
    }
  } finally {
    sqlite.close();
  }
});

test('Segmented leaderboards, opt-out exclusion, AI disclosure, zero private_metric_usd leakage, and MCP tools', async () => {
  const { sqlite, env } = createD1Harness();
  try {
    await seedMember(sqlite, env, {
      handle: 'l0-newcomer',
      displayName: 'L0 Newcomer',
      tierCode: 'L0',
      track: 'exploring',
      homeRegion: 'photon-mountain',
      privateMetricUsd: 1234,
    });
    await seedMember(sqlite, env, {
      handle: 'l4-photon-mentor',
      displayName: 'L4 Photon Mentor',
      tierCode: 'L4',
      track: 'revenue_led',
      homeRegion: 'photon-mountain',
      privateMetricUsd: 42_000_000,
    });
    await seedMember(sqlite, env, {
      handle: 'l2-space-builder',
      displayName: 'L2 Space Builder',
      tierCode: 'L2',
      track: 'capital_led',
      homeRegion: 'fluxon-ridge',
      privateMetricUsd: 750_000,
    });
    await seedMember(sqlite, env, {
      handle: 'opted-out-builder',
      displayName: 'Opted Out',
      tierCode: 'L3',
      track: 'revenue_led',
      homeRegion: 'photon-mountain',
      privateMetricUsd: 5_555_555,
      sparksOptOut: 1,
    });
    await seedMember(sqlite, env, {
      handle: 'bot-builder',
      displayName: 'Bot Builder (AI)',
      tierCode: 'L1',
      track: 'exploring',
      homeRegion: 'photon-mountain',
      sparksOptOut: 0,
      isAiAgent: 1,
    });

    // Seed spark_events across segments.
    sqlite
      .prepare(
        `INSERT INTO spark_events (member_handle, event_type, points, region_id, source_ref)
         VALUES
           ('l0-newcomer', 'region_event', 20, 'photon-mountain', 'evt:1'),
           ('l4-photon-mentor', 'accepted_solution', 15, 'photon-mountain', 'topic:100'),
           ('l4-photon-mentor', 'accepted_solution', 8, 'photon-mountain', 'mentor-boost:topic:100'),
           ('l2-space-builder', 'merged_oss_pr', 25, 'fluxon-ridge', 'repo#10'),
           ('l2-space-builder', 'merged_oss_pr', 25, 'fluxon-ridge', 'repo#11'),
           ('bot-builder', 'merged_oss_pr', 25, 'photon-mountain', 'repo#12')`
      )
      .run();

    // Award a badge to l4-photon-mentor to test renown surfacing.
    await evaluateMemberTrophies(env, 'l4-photon-mentor');

    // 1. Overall includes opted-in human & disclosed AI-powered Hero Agent, excludes opted-out, never leaks private_metric_usd.
    const overallRes = await handleRequest(new Request(`${ORIGIN}/api/leaderboard`), env);
    assert.equal(overallRes.status, 200);
    const overallText = await overallRes.text();
    for (const secretNumber of ['42000000', '750000', '5555555', 'private_metric_usd']) {
      assert.equal(overallText.includes(secretNumber), false, `Leaked ${secretNumber}`);
    }
    const overallBody = JSON.parse(overallText) as {
      segment: string;
      members: Array<{ handle: string; isAiAgent: boolean; renown: number; sparks30d: number }>;
    };
    assert.equal(overallBody.segment, 'overall');
    assert.equal(overallBody.members.some((m) => m.handle === 'opted-out-builder'), false);
    const botRow = overallBody.members.find((m) => m.handle === 'bot-builder');
    assert.ok(botRow);
    assert.equal(botRow.isAiAgent, true);
    const mentorRow = overallBody.members.find((m) => m.handle === 'l4-photon-mentor');
    assert.ok(mentorRow);
    assert.ok(mentorRow.renown >= 75);

    // 2. Newcomers segment (L0 & L1 only)
    const newcomers = await listSegmentedLeaderboard(env, { segment: 'newcomers' });
    assert.deepEqual(
      newcomers.map((m) => m.handle).sort(),
      ['bot-builder', 'l0-newcomer']
    );

    // 3. Mentors segment
    const mentorsRes = await handleRequest(
      new Request(`${ORIGIN}/api/leaderboard?segment=mentors&window=30&limit=10`),
      env
    );
    const mentorsBody = (await mentorsRes.json()) as {
      members: Array<{
        handle: string;
        segmentSparks: number;
        acceptedSolutions: number;
        mentorAssists: number;
      }>;
    };
    assert.equal(mentorsBody.members.length, 1);
    assert.equal(mentorsBody.members[0].handle, 'l4-photon-mentor');
    assert.equal(mentorsBody.members[0].segmentSparks, 23);
    assert.equal(mentorsBody.members[0].acceptedSolutions, 1);
    assert.equal(mentorsBody.members[0].mentorAssists, 1);

    // 4. Builders segment
    const builders = await listSegmentedLeaderboard(env, { segment: 'builders' });
    assert.equal(builders[0].handle, 'l2-space-builder');
    assert.equal(builders[0].segmentSparks, 50);
    assert.equal(builders[0].mergedPrs, 2);

    // 5. Region segment
    const photonMembers = await listSegmentedLeaderboard(env, {
      segment: 'region:photon-mountain',
    });
    assert.equal(
      photonMembers.every((m) => m.homeRegion === 'photon-mountain'),
      true
    );
    assert.equal(photonMembers.some((m) => m.handle === 'l2-space-builder'), false);

    // 6. Invalid segment returns 400
    const badSegRes = await handleRequest(
      new Request(`${ORIGIN}/api/leaderboard?segment=region:unknown`),
      env
    );
    assert.equal(badSegRes.status, 400);

    // 7. MCP tools/call on list_trophies, list_adventures, and get_segmented_leaderboard
    for (const call of [
      { name: 'list_trophies', arguments: { handle: 'l4-photon-mentor' } },
      { name: 'list_adventures', arguments: { kind: 'bounty', include_open_quests: true } },
      { name: 'get_segmented_leaderboard', arguments: { segment: 'builders', window_days: 30, limit: 5 } },
    ]) {
      const mcpRes = await handleRequest(
        new Request(`${ORIGIN}/mcp`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: call.name, method: 'tools/call', params: call }),
        }),
        env
      );
      assert.equal(mcpRes.status, 200);
      const raw = await mcpRes.text();
      assert.equal(raw.includes('private_metric_usd'), false);
      assert.equal(raw.includes('42000000'), false);
      const rpc = JSON.parse(raw) as { result: { content: Array<{ text: string }> } };
      assert.ok(rpc.result.content[0].text.length > 0);
    }

    // 8. HEAD parity and 401/403/405 enforcement + POST /api/trophies/evaluate
    const newcomerCookie = await issueSessionCookie(sqlite, env, 'l0-newcomer');

    for (const readPath of ['/api/trophies', '/api/adventures', '/api/bounties', '/api/leaderboard']) {
      const headRes = await handleRequest(new Request(`${ORIGIN}${readPath}`, { method: 'HEAD' }), env);
      assert.equal(headRes.status, 200);
      assert.equal(await headRes.text(), '');
    }

    for (const postPath of [
      '/api/trophies/evaluate',
      '/api/streak/checkin',
      '/api/adventures/monthly-summit-raid/contribute',
    ]) {
      const getMethodRes = await handleRequest(new Request(`${ORIGIN}${postPath}`), env);
      assert.equal(getMethodRes.status, 405);

      const unauthPostRes = await handleRequest(
        new Request(`${ORIGIN}${postPath}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN },
          body: JSON.stringify({}),
        }),
        env
      );
      assert.equal(unauthPostRes.status, 401);

      const csrfPostRes = await handleRequest(
        new Request(`${ORIGIN}${postPath}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://evil.example',
            cookie: newcomerCookie,
          },
          body: JSON.stringify({}),
        }),
        env
      );
      assert.equal(csrfPostRes.status, 403);
    }

    const evalHttpRes = await handleRequest(
      new Request(`${ORIGIN}/api/trophies/evaluate`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: newcomerCookie },
      }),
      env
    );
    assert.equal(evalHttpRes.status, 200);
    const evalHttpBody = (await evalHttpRes.json()) as {
      ok: boolean;
      handle: string;
      total_renown: number;
      earned_badges: Array<{ slug: string }>;
    };
    assert.equal(evalHttpBody.ok, true);
    assert.equal(evalHttpBody.handle, 'l0-newcomer');
    assert.ok(evalHttpBody.total_renown >= 90);
    assert.ok(evalHttpBody.earned_badges.some((b) => b.slug === 'region-champion'));

    // Legacy ?days=7 leaderboard uses the 7-day window in sparks30d for backward compatibility.
    await seedMember(sqlite, env, {
      handle: 'older-builder',
      displayName: 'Older Builder',
      tierCode: 'L1',
      track: 'revenue_led',
      homeRegion: 'fluxon-ridge',
    });
    sqlite
      .prepare(
        `INSERT INTO spark_events (member_handle, event_type, points, region_id, source_ref, created_at)
         VALUES ('older-builder', 'merged_oss_pr', 25, 'fluxon-ridge', 'repo#older', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-12 days'))`
      )
      .run();
    const legacy7dRes = await handleRequest(new Request(`${ORIGIN}/api/leaderboard?days=7`), env);
    assert.equal(legacy7dRes.status, 200);
    const legacy7dBody = (await legacy7dRes.json()) as {
      window_days: number;
      members: Array<{ handle: string; sparks30d: number; sparks90d: number }>;
    };
    assert.equal(legacy7dBody.window_days, 7);
    const older7d = legacy7dBody.members.find((m) => m.handle === 'older-builder');
    assert.ok(older7d);
    assert.equal(older7d.sparks30d, 0);
    assert.equal(older7d.sparks90d, 25);

    assert.deepEqual(parseLeaderboardSegment('region:fusion-canyon'), {
      ok: true,
      segment: 'region:plasma-prairie',
      regionId: 'plasma-prairie',
    });
  } finally {
    sqlite.close();
  }
});
