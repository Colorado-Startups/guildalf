-- Guildalf Migration 0009: Post-Quantum Auth SDK & Signed Quest Badge Bridge (Apache-2.0)
-- Adopts @colorado-startups/post-quantum-encrypted-logins D1 tables alongside
-- Guildalf-only handle linking, optional Webseidon ML-DSA-65 SSO replay guards,
-- and PII-free Quest/Tier Badge Bridge delivery tracking.
-- Strictly excludes founders_waitlist and any website-coupled tables.
-- No raw IP addresses or financial dollar figures are stored in auth/bridge tables.

CREATE TABLE IF NOT EXISTS community_members (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  display_name TEXT,
  company TEXT,
  role TEXT,
  region TEXT,
  bio TEXT,
  website_url TEXT,
  linkedin_url TEXT,
  email_verified_at TEXT,
  consent_terms_at TEXT,
  consent_privacy_at TEXT,
  consent_version TEXT,
  resend_contact_id TEXT,
  resend_synced INTEGER NOT NULL DEFAULT 0 CHECK (resend_synced IN (0, 1)),
  resend_sync_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (resend_sync_status IN ('pending', 'reserving', 'synced', 'cap_deferred', 'suppressed', 'skipped', 'error', 'failed')),
  resend_synced_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_community_members_resend_synced
  ON community_members(resend_synced);
CREATE INDEX IF NOT EXISTS idx_community_members_resend_status
  ON community_members(resend_sync_status);
CREATE INDEX IF NOT EXISTS idx_community_members_created_at
  ON community_members(created_at);

CREATE TABLE IF NOT EXISTS member_sessions (
  token_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_member_sessions_member_id
  ON member_sessions(member_id);
CREATE INDEX IF NOT EXISTS idx_member_sessions_expires_at
  ON member_sessions(expires_at);

CREATE TABLE IF NOT EXISTS member_auth_tokens (
  token_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'magic_login', 'password_reset')),
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_member_auth_tokens_member_purpose
  ON member_auth_tokens(member_id, purpose);
CREATE INDEX IF NOT EXISTS idx_member_auth_tokens_expires_at
  ON member_auth_tokens(expires_at);

CREATE TABLE IF NOT EXISTS member_preferences (
  member_id TEXT PRIMARY KEY REFERENCES community_members(id) ON DELETE CASCADE,
  newsletter_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (newsletter_opt_in IN (0, 1)),
  product_updates_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (product_updates_opt_in IN (0, 1)),
  events_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (events_opt_in IN (0, 1)),
  profile_visibility TEXT NOT NULL DEFAULT 'private'
    CHECK (profile_visibility IN ('private', 'community')),
  reopted_in_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS member_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  source_channel TEXT NOT NULL,
  source_detail TEXT,
  recorded_at TEXT NOT NULL,
  UNIQUE (member_id, source_channel)
);

CREATE INDEX IF NOT EXISTS idx_member_sources_channel
  ON member_sources(source_channel);

CREATE TABLE IF NOT EXISTS email_suppressions (
  email_sha256 TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS member_quests (
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  quest_id TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  PRIMARY KEY (member_id, quest_id)
);

CREATE INDEX IF NOT EXISTS idx_member_quests_quest_id
  ON member_quests(quest_id);

CREATE TABLE IF NOT EXISTS member_oauth_identities (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_subject TEXT NOT NULL,
  provider_username TEXT,
  provider_email TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  ai_client_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_used_at TEXT,
  UNIQUE (provider, provider_subject)
);

CREATE INDEX IF NOT EXISTS idx_member_oauth_member_id
  ON member_oauth_identities(member_id);

CREATE TABLE IF NOT EXISTS member_passkeys (
  credential_id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  cose_alg INTEGER NOT NULL,
  public_key_cose TEXT NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0,
  aaguid TEXT,
  transports TEXT,
  backup_eligible INTEGER NOT NULL DEFAULT 0 CHECK (backup_eligible IN (0, 1)),
  backup_state INTEGER NOT NULL DEFAULT 0 CHECK (backup_state IN (0, 1)),
  nickname TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_member_passkeys_member_id
  ON member_passkeys(member_id);

CREATE TABLE IF NOT EXISTS member_webauthn_challenges (
  challenge_hash TEXT PRIMARY KEY,
  member_id TEXT REFERENCES community_members(id) ON DELETE CASCADE,
  ceremony TEXT NOT NULL CHECK (ceremony IN ('registration', 'authentication')),
  rp_id TEXT NOT NULL,
  expected_origin TEXT NOT NULL,
  require_post_quantum INTEGER NOT NULL DEFAULT 0 CHECK (require_post_quantum IN (0, 1)),
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_member_webauthn_challenges_member_id
  ON member_webauthn_challenges(member_id);
CREATE INDEX IF NOT EXISTS idx_member_webauthn_challenges_expires_at
  ON member_webauthn_challenges(expires_at);

CREATE TABLE IF NOT EXISTS member_totp_factors (
  member_id TEXT PRIMARY KEY REFERENCES community_members(id) ON DELETE CASCADE,
  encrypted_secret TEXT NOT NULL,
  algorithm TEXT NOT NULL DEFAULT 'SHA-1' CHECK (algorithm IN ('SHA-1', 'SHA-256', 'SHA-512')),
  digits INTEGER NOT NULL DEFAULT 6 CHECK (digits IN (6, 8)),
  period INTEGER NOT NULL DEFAULT 30,
  verified_at TEXT,
  last_used_step INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS member_recovery_codes (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (member_id, code_hash)
);

CREATE INDEX IF NOT EXISTS idx_member_recovery_codes_member_id
  ON member_recovery_codes(member_id);

CREATE TABLE IF NOT EXISTS ai_oauth_clients (
  client_id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL,
  ai_client_id TEXT,
  redirect_uris TEXT NOT NULL,
  allowed_scopes TEXT NOT NULL,
  token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none'
    CHECK (token_endpoint_auth_method = 'none'),
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_oauth_clients_last_used
  ON ai_oauth_clients(last_used_at);

CREATE TABLE IF NOT EXISTS ai_oauth_auth_codes (
  code_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES ai_oauth_clients(client_id) ON DELETE CASCADE,
  ai_client_id TEXT,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  code_challenge_method TEXT NOT NULL CHECK (code_challenge_method = 'S256'),
  scopes TEXT NOT NULL,
  resource TEXT,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_oauth_auth_codes_expires_at
  ON ai_oauth_auth_codes(expires_at);
CREATE INDEX IF NOT EXISTS idx_ai_oauth_auth_codes_member_id
  ON ai_oauth_auth_codes(member_id);

CREATE TABLE IF NOT EXISTS ai_pairing_codes (
  code_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  ai_client_id TEXT NOT NULL,
  label TEXT,
  scopes TEXT NOT NULL,
  resource TEXT,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_pairing_codes_member_id
  ON ai_pairing_codes(member_id);
CREATE INDEX IF NOT EXISTS idx_ai_pairing_codes_expires_at
  ON ai_pairing_codes(expires_at);

CREATE TABLE IF NOT EXISTS ai_client_grants (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  client_id TEXT REFERENCES ai_oauth_clients(client_id) ON DELETE SET NULL,
  ai_client_id TEXT,
  label TEXT,
  link_method TEXT NOT NULL CHECK (link_method IN ('oauth21_dcr', 'pairing_code')),
  scopes TEXT NOT NULL,
  refresh_scopes TEXT,
  resource TEXT,
  access_token_hash TEXT NOT NULL UNIQUE,
  refresh_token_hash TEXT UNIQUE,
  access_expires_at TEXT NOT NULL,
  refresh_expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_ai_client_grants_member_id
  ON ai_client_grants(member_id);
CREATE INDEX IF NOT EXISTS idx_ai_client_grants_member_client
  ON ai_client_grants(member_id, ai_client_id);

CREATE TABLE IF NOT EXISTS federation_auth_codes (
  code_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  code_challenge_method TEXT NOT NULL CHECK (code_challenge_method = 'S256'),
  scopes TEXT NOT NULL,
  nonce TEXT,
  auth_time INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_federation_auth_codes_expires_at
  ON federation_auth_codes(expires_at);
CREATE INDEX IF NOT EXISTS idx_federation_auth_codes_member_id
  ON federation_auth_codes(member_id);

-- Guildalf PQ auth identity link (maps community_members.id -> PII-free members.handle).
CREATE TABLE IF NOT EXISTS guild_member_auth_links (
  community_member_id TEXT PRIMARY KEY REFERENCES community_members(id) ON DELETE CASCADE,
  member_handle TEXT NOT NULL UNIQUE REFERENCES members(handle) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Optional Webseidon ML-DSA-65 SSO subject link (never stores emails in Guildalf members).
CREATE TABLE IF NOT EXISTS federated_sso_identities (
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  member_handle TEXT NOT NULL REFERENCES members(handle) ON DELETE CASCADE,
  last_jti TEXT,
  last_verified_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (issuer, subject)
);

CREATE INDEX IF NOT EXISTS idx_federated_sso_member_handle
  ON federated_sso_identities(member_handle);

-- Single-use assertion jti replay guard for Webseidon PQ SSO.
CREATE TABLE IF NOT EXISTS federated_sso_replay_jtis (
  issuer TEXT NOT NULL,
  jti TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (issuer, jti)
);

CREATE INDEX IF NOT EXISTS idx_federated_sso_replay_expires_at
  ON federated_sso_replay_jtis(expires_at);

-- Signed one-way Quest & Tier Badge Bridge delivery log (strictly PII-free and zero dollar figures).
CREATE TABLE IF NOT EXISTS quest_badge_bridge_deliveries (
  delivery_id TEXT PRIMARY KEY,
  member_handle TEXT NOT NULL REFERENCES members(handle) ON DELETE CASCADE,
  federated_issuer TEXT,
  federated_subject TEXT,
  event_kind TEXT NOT NULL CHECK (event_kind IN ('badge_unlocked', 'tier_updated', 'quest_completed')),
  badge_slug TEXT,
  tier_code TEXT NOT NULL CHECK (tier_code IN ('L0', 'L1', 'L2', 'L3', 'L4', 'L5')),
  track TEXT NOT NULL CHECK (track IN ('exploring', 'revenue_led', 'capital_led')),
  payload_sha256 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed', 'skipped')),
  http_status INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  delivered_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_quest_badge_bridge_member_created
  ON quest_badge_bridge_deliveries(member_handle, created_at DESC);
