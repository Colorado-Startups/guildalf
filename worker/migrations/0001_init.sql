-- Guildalf D1 Schema (Apache-2.0)
-- Server-only private_metric_usd is never exposed in public queries or serializers.

CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  handle TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  tier_code TEXT NOT NULL DEFAULT 'L0' CHECK (tier_code IN ('L0', 'L1', 'L2', 'L3', 'L4', 'L5')),
  track TEXT NOT NULL DEFAULT 'exploring' CHECK (track IN ('exploring', 'revenue_led', 'capital_led')),
  home_region TEXT NOT NULL DEFAULT 'photon-mountain',
  private_metric_usd INTEGER NOT NULL DEFAULT 0,
  hud_hidden INTEGER NOT NULL DEFAULT 0,
  sparks_opt_out INTEGER NOT NULL DEFAULT 0,
  is_ai_agent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS halls (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('level', 'region', 'guild')),
  tier_code TEXT,
  region_id TEXT,
  summary TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 100
);

CREATE TABLE IF NOT EXISTS topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hall_slug TEXT NOT NULL REFERENCES halls(slug),
  author_handle TEXT NOT NULL REFERENCES members(handle),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  accepted_reply_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id INTEGER NOT NULL REFERENCES topics(id),
  author_handle TEXT NOT NULL REFERENCES members(handle),
  body TEXT NOT NULL,
  is_accepted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS spark_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_handle TEXT NOT NULL REFERENCES members(handle),
  event_type TEXT NOT NULL CHECK (event_type IN ('accepted_solution', 'peer_kudos', 'region_event', 'merged_oss_pr', 'welcome_newcomer')),
  points INTEGER NOT NULL,
  region_id TEXT,
  source_ref TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS kudos_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  giver_handle TEXT NOT NULL REFERENCES members(handle),
  receiver_handle TEXT NOT NULL REFERENCES members(handle),
  topic_id INTEGER,
  awarded_on TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  member_handle TEXT NOT NULL REFERENCES members(handle),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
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

CREATE INDEX IF NOT EXISTS idx_topics_hall ON topics(hall_slug, pinned DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_replies_topic ON replies(topic_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_sparks_member_date ON spark_events(member_handle, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_spark_events_dedup ON spark_events(member_handle, event_type, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_kudos_pair ON kudos_log(giver_handle, receiver_handle, awarded_on);
CREATE INDEX IF NOT EXISTS idx_sessions_member ON sessions(member_handle, expires_at);
CREATE INDEX IF NOT EXISTS idx_moderation_flags_status ON moderation_flags(status, created_at DESC);
