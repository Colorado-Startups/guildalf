-- Guildalf Migration 0003: Trophies, Adventures, Streak Ledger, and FTS5 Search (Apache-2.0)
-- Note: sessions and moderation_flags now originate in 0001_init.sql and are retained below
-- with IF NOT EXISTS for backwards-compatible upgrades from pre-#80 databases.

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  member_handle TEXT NOT NULL REFERENCES members(handle),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS badges (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  icon TEXT NOT NULL,
  renown_value INTEGER NOT NULL DEFAULT 25
);

CREATE TABLE IF NOT EXISTS member_badges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_handle TEXT NOT NULL REFERENCES members(handle),
  badge_slug TEXT NOT NULL REFERENCES badges(slug),
  source_ref TEXT,
  earned_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE(member_handle, badge_slug)
);

CREATE TABLE IF NOT EXISTS adventures (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('onboarding', 'bounty', 'raid', 'cup', 'rally')),
  summary TEXT NOT NULL,
  target_value INTEGER NOT NULL DEFAULT 1,
  current_value INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
  hall_slug TEXT,
  bounty_sparks INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ends_at TEXT,
  rewards_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS adventure_progress (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_handle TEXT NOT NULL REFERENCES members(handle),
  adventure_slug TEXT NOT NULL REFERENCES adventures(slug),
  progress INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  UNIQUE(member_handle, adventure_slug)
);

CREATE TABLE IF NOT EXISTS streak_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_handle TEXT NOT NULL REFERENCES members(handle),
  iso_week TEXT NOT NULL,
  shield_used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE(member_handle, iso_week)
);

CREATE TABLE IF NOT EXISTS moderation_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL CHECK (target_type IN ('topic', 'reply')),
  target_id INTEGER NOT NULL,
  reporter_handle TEXT NOT NULL REFERENCES members(handle),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_member ON sessions(member_handle, expires_at);
CREATE INDEX IF NOT EXISTS idx_member_badges_handle ON member_badges(member_handle, earned_at DESC);
CREATE INDEX IF NOT EXISTS idx_adventures_status ON adventures(status, kind);
CREATE INDEX IF NOT EXISTS idx_moderation_flags_status ON moderation_flags(status, created_at DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS topics_fts USING fts5(
  title,
  body,
  hall_slug,
  content='topics',
  content_rowid='id'
);

CREATE TRIGGER IF NOT EXISTS topics_fts_ai AFTER INSERT ON topics BEGIN
  INSERT INTO topics_fts(rowid, title, body, hall_slug)
  VALUES (new.id, new.title, new.body, new.hall_slug);
END;

CREATE TRIGGER IF NOT EXISTS topics_fts_ad AFTER DELETE ON topics BEGIN
  INSERT INTO topics_fts(topics_fts, rowid, title, body, hall_slug)
  VALUES ('delete', old.id, old.title, old.body, old.hall_slug);
END;

CREATE TRIGGER IF NOT EXISTS topics_fts_au AFTER UPDATE ON topics BEGIN
  INSERT INTO topics_fts(topics_fts, rowid, title, body, hall_slug)
  VALUES ('delete', old.id, old.title, old.body, old.hall_slug);
  INSERT INTO topics_fts(rowid, title, body, hall_slug)
  VALUES (new.id, new.title, new.body, new.hall_slug);
END;

INSERT INTO topics_fts(topics_fts) VALUES ('rebuild');

INSERT OR IGNORE INTO badges (slug, name, category, description, icon, renown_value)
VALUES
  ('pathfinder', 'Pathfinder', 'onboarding', 'Completed your Guild profile, region selection, and first guild hall visit.', 'compass', 25),
  ('first-spark', 'First Spark', 'karma', 'Earned your first Sparks Karma contribution in the community.', 'spark', 25),
  ('open-source-smith', 'Open Source Smith', 'contribution', 'Merged an open-source pull request linked to the guild ecosystem.', 'hammer', 50),
  ('trail-guide', 'Trail Guide', 'mentorship', 'Authored an accepted solution or helped multiple builders advance.', 'beacon', 50),
  ('region-champion', 'Region Champion', 'region', 'Checked in at a regional builder event or hosted a local roundtable.', 'mountain', 40),
  ('streak-forger', 'Streak Forger', 'consistency', 'Maintained multi-week community participation across the streak ledger.', 'flame', 35),
  ('cross-region-ally', 'Cross-Region Ally', 'collaboration', 'Collaborated with builders or offered peer kudos across different regions.', 'bridge', 35),
  ('guild-architect', 'Guild Architect', 'stewardship', 'Launched high-signal topics, quest bounties, or guild architecture improvements.', 'keystone', 75);

INSERT OR IGNORE INTO adventures (slug, title, kind, summary, target_value, current_value, status, hall_slug, bounty_sparks, rewards_json)
VALUES
  ('first-ascent', 'First Ascent Onboarding', 'onboarding', 'Set your founder stage, pick a home region, introduce yourself in Tavern, and earn your first Spark.', 4, 0, 'active', 'tavern', 15, '{"badge":"pathfinder"}'),
  ('monthly-summit-raid', 'Monthly Summit Raid', 'raid', 'Coordinated community goal across all six regions to ship open-source PRs and accepted solutions.', 25, 0, 'active', 'quest-board', 25, '{"badge":"guild-architect"}'),
  ('weekly-bounty-board', 'Weekly Bounty Board', 'bounty', 'Answer open technical questions in Quest Board and earn accepted-solution Sparks.', 5, 0, 'active', 'quest-board', 15, '{"badge":"trail-guide"}'),
  ('demo-rally', 'Colorado Demo Rally', 'rally', 'Share a weekly product demo or prototype update and check in with your regional hub.', 3, 0, 'active', 'l0-trailhead', 20, '{"badge":"region-champion"}');
