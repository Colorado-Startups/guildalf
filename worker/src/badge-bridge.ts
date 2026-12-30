// SPDX-License-Identifier: Apache-2.0
// Signed one-way Quest & Tier Badge Bridge emitting strictly PII-free
// level crest, track, and badge updates (zero emails, zero financial figures).

import {
  signTokenV2,
  verifyTokenDual,
  type MlDsa65VerifyKey,
} from '@colorado-startups/post-quantum-encrypted-logins/core';
import { sha256Hex } from '@colorado-startups/post-quantum-encrypted-logins/cloudflare-d1';
import {
  formatLevelLabel,
  getTierByCode,
  signHmacSha256Hex,
  verifyHmacSha256Hex,
  type FounderTrack,
  type TierCode,
} from './domain.ts';
import { readAuthenticatedMember, verifyCsrfRequest } from './auth.ts';
import { getMemberProfile, type WorkerEnv } from './db.ts';
import { getMemberTrophies } from './gamification.ts';
import { loadGuildMlDsaKeyEntry, resolveGuildRpAndIssuer } from './pq-auth.ts';

export const BADGE_BRIDGE_SCHEMA = 'guildalf.quest-badge-bridge/v1';
export const BADGE_BRIDGE_AUDIENCE = 'webseidon-badge-bridge';
export const BADGE_BRIDGE_PQ_HEADER = 'X-Guildalf-PQ-Signature';
export const BADGE_BRIDGE_HMAC_HEADER = 'X-Guildalf-Signature-256';
export const BADGE_BRIDGE_DELIVERY_HEADER = 'X-Guildalf-Delivery-Id';
export const BADGE_BRIDGE_EVENT_HEADER = 'X-Guildalf-Event';

export type BadgeBridgeEventKind = 'badge_unlocked' | 'tier_updated' | 'quest_completed';

export interface QuestBadgeBridgePayload {
  schema: typeof BADGE_BRIDGE_SCHEMA;
  delivery_id: string;
  event: BadgeBridgeEventKind;
  issued_at: string;
  guild_issuer: string;
  member_handle: string;
  federated_issuer: string | null;
  federated_subject: string | null;
  tier_code: TierCode;
  tier_label: string;
  tier_name: string;
  track: FounderTrack;
  badge_slug: string | null;
  badge_name: string | null;
  total_renown: number;
  earned_badges: string[];
  privacy: {
    public_financial_figures: false;
    pii_excluded: true;
  };
}

export interface BadgeBridgeEmitOptions {
  fetchImpl?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  now?: () => Date;
  guildIssuer?: string;
}

export interface BadgeBridgeEmitResult {
  ok: boolean;
  status: 'disabled' | 'delivered' | 'failed' | 'skipped' | 'unconfigured_signing_key' | 'invalid_webhook_url';
  delivery_id?: string;
  http_status?: number | null;
  payload?: QuestBadgeBridgePayload;
}

const FORBIDDEN_BRIDGE_KEYS = [
  'private_metric_usd',
  'annual_revenue_usd',
  'total_capital_usd',
  'password_hash',
  '"email"',
  '"email_normalized"',
];
const EMAIL_SUBSTRING_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);

function randomDeliveryId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `br_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function assertPiiFreeBridgePayload(serializedJson: string): void {
  for (const forbidden of FORBIDDEN_BRIDGE_KEYS) {
    if (serializedJson.includes(forbidden)) {
      throw new Error(`bridge_payload_privacy_violation:${forbidden}`);
    }
  }
  if (EMAIL_SUBSTRING_RE.test(serializedJson)) {
    throw new Error('bridge_payload_email_leak_blocked');
  }
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  const ipv6 = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (ipv6.includes(':')) {
    if (
      ipv6 === '::' ||
      ipv6 === '::1' ||
      /^fe[89ab][0-9a-f]:/.test(ipv6) ||
      /^f[cd][0-9a-f]{2}:/.test(ipv6) ||
      ipv6.startsWith('::ffff:')
    ) {
      return true;
    }
  }
  return false;
}

function isAllowedWebhookUrl(raw: string, allowLoopback: boolean): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.username !== '' || parsed.password !== '') return false;
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (allowLoopback && (parsed.protocol === 'http:' || parsed.protocol === 'https:') && LOOPBACK_HOSTS.has(host)) {
    return true;
  }
  if (parsed.protocol !== 'https:') return false;
  if (isPrivateOrLocalHostname(host)) return false;
  return true;
}

function resolveDefaultGuildIssuer(env: WorkerEnv): string {
  if (env.SITE_URL) {
    try {
      return new URL(env.SITE_URL).origin;
    } catch {
      // Fallback below.
    }
  }
  return 'https://guild.coloradostartups.org';
}

export async function buildQuestBadgeBridgePayload(
  env: WorkerEnv,
  input: {
    memberHandle: string;
    event: BadgeBridgeEventKind;
    badgeSlug?: string | null;
    badgeName?: string | null;
    tierCode?: TierCode;
    track?: FounderTrack;
    guildIssuer?: string;
    now?: Date;
  }
): Promise<QuestBadgeBridgePayload | null> {
  const profile = await getMemberProfile(env, input.memberHandle);
  if (!profile) return null;

  const trophies = await getMemberTrophies(env, input.memberHandle);
  const earnedSlugs = trophies ? trophies.earnedBadges.map((b) => b.slug) : [];
  const totalRenown = trophies ? trophies.totalRenown : 0;

  let federatedIssuer: string | null = null;
  let federatedSubject: string | null = null;
  if (env.DB) {
    try {
      const fedRow = await env.DB.prepare(
        `SELECT issuer, subject FROM federated_sso_identities
         WHERE member_handle = ?1
         ORDER BY last_verified_at DESC
         LIMIT 1`
      )
        .bind(input.memberHandle)
        .first<{ issuer: string; subject: string }>();
      if (fedRow) {
        federatedIssuer = fedRow.issuer;
        federatedSubject = fedRow.subject;
      }
    } catch {
      // Optional table on pre-0009 databases; continue standalone.
    }
  }

  const tier = getTierByCode(input.tierCode ?? profile.tierCode);
  const track = input.track ?? profile.track;
  const issuedAt = (input.now ?? new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const payload: QuestBadgeBridgePayload = {
    schema: BADGE_BRIDGE_SCHEMA,
    delivery_id: randomDeliveryId(),
    event: input.event,
    issued_at: issuedAt,
    guild_issuer: input.guildIssuer ?? resolveDefaultGuildIssuer(env),
    member_handle: profile.handle,
    federated_issuer: federatedIssuer,
    federated_subject: federatedSubject,
    tier_code: tier.code,
    tier_label: formatLevelLabel(tier.code),
    tier_name: tier.name,
    track,
    badge_slug: input.badgeSlug ?? null,
    badge_name: input.badgeName ?? null,
    total_renown: totalRenown,
    earned_badges: earnedSlugs,
    privacy: {
      public_financial_figures: false,
      pii_excluded: true,
    },
  };

  assertPiiFreeBridgePayload(JSON.stringify(payload));
  return payload;
}

export async function signQuestBadgeBridgePayload(
  env: WorkerEnv,
  payload: QuestBadgeBridgePayload,
  canonicalBody: string,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): Promise<{ payloadSha256: string; pqSignature: string | null; hmacSignature: string | null }> {
  assertPiiFreeBridgePayload(canonicalBody);
  const payloadSha256 = await sha256Hex(canonicalBody);

  let pqSignature: string | null = null;
  if (env.PQ_SIGNING_SEED_V2?.trim()) {
    const dsaEntry = await loadGuildMlDsaKeyEntry(env);
    if (!dsaEntry) {
      throw new Error('pq_signing_key_unavailable');
    }
    pqSignature = await signTokenV2(
      {
        iss: payload.guild_issuer,
        aud: BADGE_BRIDGE_AUDIENCE,
        delivery_id: payload.delivery_id,
        event: payload.event,
        payload_sha256: payloadSha256,
        member_handle: payload.member_handle,
        federated_subject: payload.federated_subject,
        tier_code: payload.tier_code,
        badge_slug: payload.badge_slug,
      },
      { kid: dsaEntry.kid, privateKey: dsaEntry.privateKey },
      { nowSeconds, ttlSeconds: 300 }
    );
  }

  let hmacSignature: string | null = null;
  const hmacSecret = env.QUEST_BADGE_BRIDGE_SECRET?.trim();
  if (hmacSecret) {
    hmacSignature = await signHmacSha256Hex(hmacSecret, canonicalBody);
  }

  return { payloadSha256, pqSignature, hmacSignature };
}

export async function verifyQuestBadgeBridgeWebhook(input: {
  rawBody: string;
  expectedIssuer: string;
  pqSignature?: string | null;
  hmacSignature?: string | null;
  mlDsa65Keys?: readonly MlDsa65VerifyKey[];
  hmacSecret?: string;
  nowSeconds?: number;
}): Promise<{ ok: boolean; payload?: QuestBadgeBridgePayload; verifiedWith?: ('ml-dsa-65' | 'hmac-sha256')[]; error?: string }> {
  try {
    assertPiiFreeBridgePayload(input.rawBody);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'privacy_violation' };
  }

  const verifiedWith: ('ml-dsa-65' | 'hmac-sha256')[] = [];
  const bodySha = await sha256Hex(input.rawBody);

  if (input.mlDsa65Keys && input.mlDsa65Keys.length > 0) {
    if (!input.pqSignature) {
      return { ok: false, error: 'pq_signature_required' };
    }
    const pqRes = await verifyTokenDual<Record<string, unknown>>(
      input.pqSignature,
      { mlDsa65Keys: input.mlDsa65Keys },
      {
        expectedIss: input.expectedIssuer,
        expectedAud: BADGE_BRIDGE_AUDIENCE,
        allowV1: false,
        nowSeconds: input.nowSeconds,
      }
    );
    if (!pqRes.ok) {
      return { ok: false, error: `pq_signature_invalid:${pqRes.code}` };
    }
    if (pqRes.payload.payload_sha256 !== bodySha) {
      return { ok: false, error: 'payload_digest_mismatch' };
    }
    verifiedWith.push('ml-dsa-65');
  }

  if (input.hmacSignature && input.hmacSecret) {
    const hmacOk = await verifyHmacSha256Hex(input.hmacSecret, input.rawBody, input.hmacSignature);
    if (!hmacOk) {
      return { ok: false, error: 'hmac_signature_invalid' };
    }
    verifiedWith.push('hmac-sha256');
  }

  if (verifiedWith.length === 0) {
    return { ok: false, error: 'no_valid_signature' };
  }

  try {
    const parsed = JSON.parse(input.rawBody) as QuestBadgeBridgePayload;
    return { ok: true, payload: parsed, verifiedWith };
  } catch {
    return { ok: false, error: 'invalid_json' };
  }
}

export async function emitQuestBadgeBridgeEvent(
  env: WorkerEnv,
  input: {
    memberHandle: string;
    event: BadgeBridgeEventKind;
    badgeSlug?: string | null;
    badgeName?: string | null;
    tierCode?: TierCode;
    track?: FounderTrack;
  },
  options: BadgeBridgeEmitOptions = {}
): Promise<BadgeBridgeEmitResult> {
  const nowDate = options.now ? options.now() : new Date();
  const payload = await buildQuestBadgeBridgePayload(env, {
    ...input,
    guildIssuer: options.guildIssuer,
    now: nowDate,
  });
  if (!payload) {
    return { ok: true, status: 'skipped' };
  }

  const webhookUrl = env.QUEST_BADGE_BRIDGE_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return { ok: true, status: 'disabled', delivery_id: payload.delivery_id, payload };
  }

  if (!isAllowedWebhookUrl(webhookUrl, Boolean(options.fetchImpl))) {
    return { ok: false, status: 'invalid_webhook_url', delivery_id: payload.delivery_id, payload };
  }

  const canonicalBody = JSON.stringify(payload);
  let signed: Awaited<ReturnType<typeof signQuestBadgeBridgePayload>>;
  try {
    signed = await signQuestBadgeBridgePayload(
      env,
      payload,
      canonicalBody,
      Math.floor(nowDate.getTime() / 1000)
    );
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'badge_bridge_signing_error',
        delivery_id: payload.delivery_id,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return {
      ok: false,
      status: 'unconfigured_signing_key',
      delivery_id: payload.delivery_id,
      payload,
    };
  }
  if (!signed.pqSignature && !signed.hmacSignature) {
    return {
      ok: false,
      status: 'unconfigured_signing_key',
      delivery_id: payload.delivery_id,
      payload,
    };
  }

  if (env.DB) {
    try {
      await env.DB.prepare(
        `INSERT INTO quest_badge_bridge_deliveries
           (delivery_id, member_handle, federated_issuer, federated_subject, event_kind, badge_slug, tier_code, track, payload_sha256, status)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pending')`
      )
        .bind(
          payload.delivery_id,
          payload.member_handle,
          payload.federated_issuer,
          payload.federated_subject,
          payload.event,
          payload.badge_slug,
          payload.tier_code,
          payload.track,
          signed.payloadSha256
        )
        .run();
    } catch {
      // Optional table on pre-0009 databases; continue delivery attempt.
    }
  }

  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    [BADGE_BRIDGE_DELIVERY_HEADER]: payload.delivery_id,
    [BADGE_BRIDGE_EVENT_HEADER]: payload.event,
  });
  if (signed.pqSignature) headers.set(BADGE_BRIDGE_PQ_HEADER, signed.pqSignature);
  if (signed.hmacSignature) headers.set(BADGE_BRIDGE_HMAC_HEADER, signed.hmacSignature);

  const fetchFn = options.fetchImpl ?? ((u, i) => fetch(u, i));
  let httpStatus: number | null = null;
  let delivered = false;
  try {
    const res = await fetchFn(webhookUrl, {
      method: 'POST',
      headers,
      body: canonicalBody,
      redirect: 'error',
    });
    httpStatus = res.status;
    delivered = res.ok;
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'badge_bridge_delivery_error',
        delivery_id: payload.delivery_id,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    delivered = false;
  }

  if (env.DB) {
    try {
      await env.DB.prepare(
        `UPDATE quest_badge_bridge_deliveries
         SET status = ?1,
             http_status = ?2,
             delivered_at = CASE WHEN ?1 = 'delivered' THEN strftime('%Y-%m-%dT%H:%M:%SZ', 'now') ELSE delivered_at END
         WHERE delivery_id = ?3`
      )
        .bind(delivered ? 'delivered' : 'failed', httpStatus, payload.delivery_id)
        .run();
    } catch {
      // Non-blocking audit update.
    }
  }

  return {
    ok: delivered,
    status: delivered ? 'delivered' : 'failed',
    delivery_id: payload.delivery_id,
    http_status: httpStatus,
    payload,
  };
}

export async function handleBadgeBridgeSync(
  request: Request,
  env: WorkerEnv,
  options: BadgeBridgeEmitOptions = {}
): Promise<Response> {
  const rp = resolveGuildRpAndIssuer(request, env);
  if (!rp) {
    return new Response(JSON.stringify({ error: 'forbidden_rp_or_issuer' }), {
      status: 403,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  const member = await readAuthenticatedMember(request, env);
  if (!member) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  const csrf = await verifyCsrfRequest(request, env);
  if (!csrf.ok) {
    return new Response(JSON.stringify({ error: 'csrf_origin_mismatch' }), {
      status: 403,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  const trophies = await getMemberTrophies(env, member.handle);
  const latestBadge = trophies?.earnedBadges[0] ?? null;
  const result = await emitQuestBadgeBridgeEvent(
    env,
    {
      memberHandle: member.handle,
      event: latestBadge ? 'badge_unlocked' : 'tier_updated',
      badgeSlug: latestBadge?.slug ?? null,
      badgeName: latestBadge?.name ?? null,
      tierCode: member.tierCode,
      track: member.track,
    },
    { ...options, guildIssuer: rp.issuer }
  );

  const statusCode =
    result.status === 'delivered' || result.status === 'disabled' || result.status === 'skipped'
      ? 200
      : result.status === 'unconfigured_signing_key'
        ? 503
        : 502;

  return new Response(
    JSON.stringify({
      ok: result.ok,
      status: result.status,
      delivery_id: result.delivery_id ?? null,
      http_status: result.http_status ?? null,
      payload: result.payload ?? null,
      privacy: {
        public_financial_figures: false,
        pii_excluded: true,
      },
    }),
    {
      status: statusCode,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    }
  );
}
