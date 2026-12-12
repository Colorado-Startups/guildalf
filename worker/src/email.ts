// SPDX-License-Identifier: Apache-2.0
// Subdomain-only Cloudflare Email Routing handler with postal-mime and zero-PII HMAC reply tokens.

import PostalMime from 'postal-mime';
import { createReply, type WorkerEnv } from './db.ts';
import { DEFAULT_SITE_URL } from './domain.ts';

export const MAX_INBOUND_EMAIL_BYTES = 2 * 1024 * 1024;
export const MAX_EMAIL_REPLY_CHARS = 10_000;
export const DEFAULT_REPLY_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

const HANDLE_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9_-]{0,38})$/;
const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TOKEN_RE = /^([0-9a-z]{1,10})_([0-9a-f]{24})$/;

const PRC_DOMAINS = [
  'deepseek.com',
  'moonshot.ai',
  'moonshot.cn',
  'zhipuai.cn',
  'bigmodel.cn',
  'baichuan-ai.com',
  'minimax.chat',
  'minimaxi.com',
  '01.ai',
  'aliyun.com',
  'alibabacloud.com',
  'aliyuncs.com',
  'volces.com',
  'bytedance.com',
  'baidu.com',
  'tencent.com',
  'sensetime.com',
  'lingyiwanwu.com',
] as const;

export interface ForwardableEmailMessageLike {
  readonly from: string;
  readonly to: string;
  readonly headers: Pick<Headers, 'get'>;
  readonly raw: ReadableStream<Uint8Array>;
  readonly rawSize?: number;
  setReject(reason: string): void;
}

export interface SignedReplyAddressOptions {
  ttlSeconds?: number;
  nowMs?: number;
}

export type DomainRejectionReason =
  | 'invalid_inbound_domain'
  | 'disallowed_prc_domain'
  | 'apex_domain_rejected';

export type VerifyReplyAddressError =
  | DomainRejectionReason
  | 'invalid_recipient_address'
  | 'inbound_domain_mismatch'
  | 'email_secret_unconfigured'
  | 'invalid_reply_token'
  | 'expired_token';

export type VerifyReplyAddressResult =
  | {
      ok: true;
      topicId: number;
      handle: string;
      domain: string;
      expiresAtSec: number;
    }
  | {
      ok: false;
      reason: VerifyReplyAddressError;
    };

export type InboundEmailResult =
  | {
      ok: true;
      status: 'posted' | 'duplicate';
      topicId: number;
      handle: string;
      replyId?: number;
    }
  | {
      ok: false;
      status: 'rejected';
      reason: string;
    };

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

async function constantTimeEqualHex(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const encoder = new TextEncoder();
  const [aDigest, bDigest] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const aBytes = new Uint8Array(aDigest);
  const bBytes = new Uint8Array(bDigest);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function normalizeDomain(rawDomain: string): string {
  return rawDomain.trim().toLowerCase().replace(/\.+$/, '');
}

export function isPrcOrCnDomain(hostname: string): boolean {
  const normalized = normalizeDomain(hostname);
  if (!normalized) return false;
  if (normalized === 'cn' || normalized.endsWith('.cn')) {
    return true;
  }
  return PRC_DOMAINS.some(
    (domain) => normalized === domain || normalized.endsWith(`.${domain}`)
  );
}

function validateSubdomainHostname(rawDomain: string): DomainRejectionReason | null {
  const domain = normalizeDomain(rawDomain);
  if (!domain || domain.length > 253 || /[\s@<>]/.test(domain) || domain.includes('..')) {
    return 'invalid_inbound_domain';
  }
  const labels = domain.split('.');
  if (labels.some((label) => !DOMAIN_LABEL_RE.test(label))) {
    return 'invalid_inbound_domain';
  }
  if (domain === 'localhost' || labels.every((label) => /^\d+$/.test(label))) {
    return 'invalid_inbound_domain';
  }
  if (isPrcOrCnDomain(domain)) {
    return 'disallowed_prc_domain';
  }
  if (labels.length < 3) {
    return 'apex_domain_rejected';
  }
  return null;
}

export function resolveInboundEmailDomain(
  env: WorkerEnv
): { ok: true; domain: string } | { ok: false; reason: DomainRejectionReason } {
  let candidate = env.INBOUND_EMAIL_DOMAIN?.trim() || '';
  if (!candidate) {
    const siteUrlRaw = env.SITE_URL?.trim() || DEFAULT_SITE_URL;
    try {
      candidate = new URL(siteUrlRaw).hostname;
    } catch {
      return { ok: false, reason: 'invalid_inbound_domain' };
    }
  }
  const normalized = normalizeDomain(candidate);
  const rejection = validateSubdomainHostname(normalized);
  if (rejection) {
    return { ok: false, reason: rejection };
  }
  return { ok: true, domain: normalized };
}

function resolveEmailHmacSecret(env: WorkerEnv): string | null {
  const sessionSecret = env.SESSION_SECRET?.trim();
  if (sessionSecret) return sessionSecret;
  const eventsSecret = env.EVENTS_WEBHOOK_SECRET?.trim();
  if (eventsSecret) return eventsSecret;
  return null;
}

async function signReplyToken(
  secret: string,
  topicId: number,
  normalizedHandle: string,
  exp36: string
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const payload = `guildalf-reply-v1:${topicId}:${normalizedHandle}:${exp36}`;
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return bytesToHex(new Uint8Array(sig).subarray(0, 12));
}

function extractEmailParts(rawAddress: string): { localPart: string; domain: string } | null {
  const trimmed = rawAddress.trim();
  if (!trimmed || /[\s<>\x00-\x1f\x7f]/.test(trimmed)) {
    return null;
  }
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || atIndex !== trimmed.lastIndexOf('@')) {
    return null;
  }
  const localPart = trimmed.slice(0, atIndex);
  const domain = normalizeDomain(trimmed.slice(atIndex + 1));
  if (!localPart || !domain) {
    return null;
  }
  return { localPart, domain };
}

/**
 * Generates an HMAC-SHA256 signed subdomain reply-to address (`reply+<topicId>.<handle>.<sig>@<subdomain>`).
 * Rejects apex domains (<3 labels) and .cn/PRC domains so apex MX routing is never touched.
 */
export async function buildSignedReplyAddress(
  topicId: number,
  handle: string,
  env: WorkerEnv,
  options: SignedReplyAddressOptions = {}
): Promise<string> {
  if (!Number.isSafeInteger(topicId) || topicId < 1) {
    throw new Error('invalid_topic_id');
  }
  const cleanHandle = handle.trim();
  if (!HANDLE_RE.test(cleanHandle)) {
    throw new Error('invalid_member_handle');
  }
  const domainRes = resolveInboundEmailDomain(env);
  if (!domainRes.ok) {
    throw new Error(domainRes.reason);
  }
  const secret = resolveEmailHmacSecret(env);
  if (!secret) {
    throw new Error('email_secret_unconfigured');
  }

  const nowMs = options.nowMs ?? Date.now();
  const ttlSeconds = options.ttlSeconds ?? DEFAULT_REPLY_TOKEN_TTL_SECONDS;
  if (!Number.isFinite(ttlSeconds)) {
    throw new Error('invalid_token_ttl');
  }
  const expiresAtSec = Math.max(0, Math.floor(nowMs / 1000 + ttlSeconds));
  const exp36 = expiresAtSec.toString(36);
  const sigHex = await signReplyToken(secret, topicId, cleanHandle.toLowerCase(), exp36);
  return `reply+${topicId}.${cleanHandle}.${exp36}_${sigHex}@${domainRes.domain}`;
}

/**
 * Verifies an inbound recipient email address against subdomain-only rules and HMAC-SHA256 reply tokens.
 */
export async function verifySignedReplyAddress(
  recipientEmail: string,
  env: WorkerEnv,
  nowMs: number = Date.now()
): Promise<VerifyReplyAddressResult> {
  const parts = extractEmailParts(recipientEmail);
  if (!parts) {
    return { ok: false, reason: 'invalid_recipient_address' };
  }

  const recipientDomainError = validateSubdomainHostname(parts.domain);
  if (recipientDomainError) {
    return { ok: false, reason: recipientDomainError };
  }

  const configuredDomain = resolveInboundEmailDomain(env);
  if (!configuredDomain.ok) {
    return { ok: false, reason: configuredDomain.reason };
  }
  if (parts.domain !== configuredDomain.domain) {
    return { ok: false, reason: 'inbound_domain_mismatch' };
  }

  const secret = resolveEmailHmacSecret(env);
  if (!secret) {
    return { ok: false, reason: 'email_secret_unconfigured' };
  }

  if (!parts.localPart.toLowerCase().startsWith('reply+')) {
    return { ok: false, reason: 'invalid_reply_token' };
  }
  const tokenBody = parts.localPart.slice('reply+'.length);
  const segments = tokenBody.split('.');
  if (segments.length !== 3) {
    return { ok: false, reason: 'invalid_reply_token' };
  }

  const [topicIdRaw, handleRaw, sigTokenRaw] = segments;
  if (!/^[1-9]\d{0,11}$/.test(topicIdRaw)) {
    return { ok: false, reason: 'invalid_reply_token' };
  }
  const topicId = Number.parseInt(topicIdRaw, 10);
  if (!Number.isSafeInteger(topicId) || topicId < 1) {
    return { ok: false, reason: 'invalid_reply_token' };
  }

  if (!HANDLE_RE.test(handleRaw)) {
    return { ok: false, reason: 'invalid_reply_token' };
  }

  const tokenMatch = TOKEN_RE.exec(sigTokenRaw.toLowerCase());
  if (!tokenMatch) {
    return { ok: false, reason: 'invalid_reply_token' };
  }

  const [, exp36, providedSigHex] = tokenMatch;
  const expectedSigHex = await signReplyToken(secret, topicId, handleRaw.toLowerCase(), exp36);
  const validSig = await constantTimeEqualHex(providedSigHex, expectedSigHex);
  if (!validSig) {
    return { ok: false, reason: 'invalid_reply_token' };
  }

  const expiresAtSec = Number.parseInt(exp36, 36);
  const currentSec = Math.floor(nowMs / 1000);
  if (!Number.isFinite(expiresAtSec) || currentSec > expiresAtSec) {
    return { ok: false, reason: 'expired_token' };
  }

  return {
    ok: true,
    topicId,
    handle: handleRaw,
    domain: parts.domain,
    expiresAtSec,
  };
}

function sanitizeAndNormalizeBody(raw: string, isHtml: boolean): string {
  let text = raw.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, '');
  if (isHtml) {
    text = text.replace(/<(?:br\s*\/?>|\/p>|\/div>|\/li>|\/h[1-6]>|\/tr>)/gi, '\n');
  }
  text = text.replace(/<[^>]*>/g, '');
  if (isHtml) {
    text = text
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'");
  }
  return text
    .replace(/[<>]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_EMAIL_REPLY_CHARS)
    .trim();
}

/**
 * Extracts bounded plain text from a parsed email, stripping HTML tags and residual angle brackets.
 */
export function extractSafeReplyPlainText(parsed: { text?: string; html?: string }): string {
  if (typeof parsed.text === 'string' && parsed.text.trim()) {
    const plain = sanitizeAndNormalizeBody(parsed.text, false);
    if (plain) return plain;
  }
  if (typeof parsed.html === 'string' && parsed.html.trim()) {
    return sanitizeAndNormalizeBody(parsed.html, true);
  }
  return '';
}

async function readBoundedEmailStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel('payload_too_large').catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function rejectMessageForReason(reason: VerifyReplyAddressError): string {
  switch (reason) {
    case 'apex_domain_rejected':
      return 'Apex domain recipients are not accepted';
    case 'disallowed_prc_domain':
      return 'Disallowed recipient domain';
    case 'inbound_domain_mismatch':
      return 'Recipient subdomain mismatch';
    case 'expired_token':
      return 'Reply token has expired';
    case 'email_secret_unconfigured':
      return 'Inbound email service is not configured';
    default:
      return 'Invalid reply recipient address';
  }
}

/**
 * Processes an inbound Cloudflare Email Routing message into a deduplicated D1 topic reply.
 * Never persists or logs personal email addresses.
 */
export async function handleInboundEmail(
  message: ForwardableEmailMessageLike,
  env: WorkerEnv
): Promise<InboundEmailResult> {
  const senderParts = extractEmailParts(message.from || '');
  if (!senderParts || isPrcOrCnDomain(senderParts.domain)) {
    message.setReject('Disallowed or missing sender domain');
    console.log(
      JSON.stringify({ message: 'rejected_inbound_email', reason: 'disallowed_sender_domain' })
    );
    return { ok: false, status: 'rejected', reason: 'disallowed_sender_domain' };
  }

  const autoSubmitted = message.headers.get('auto-submitted')?.trim().toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') {
    message.setReject('Automated messages are not accepted');
    console.log(
      JSON.stringify({ message: 'rejected_inbound_email', reason: 'auto_submitted_rejected' })
    );
    return { ok: false, status: 'rejected', reason: 'auto_submitted_rejected' };
  }

  const verified = await verifySignedReplyAddress(message.to || '', env);
  if (!verified.ok) {
    message.setReject(rejectMessageForReason(verified.reason));
    console.log(JSON.stringify({ message: 'rejected_inbound_email', reason: verified.reason }));
    return { ok: false, status: 'rejected', reason: verified.reason };
  }

  if (!env.DB) {
    message.setReject('Database unavailable');
    console.log(JSON.stringify({ message: 'rejected_inbound_email', reason: 'database_unavailable' }));
    return { ok: false, status: 'rejected', reason: 'database_unavailable' };
  }

  if (typeof message.rawSize === 'number' && message.rawSize > MAX_INBOUND_EMAIL_BYTES) {
    message.setReject('Email exceeds maximum allowed size');
    console.log(JSON.stringify({ message: 'rejected_inbound_email', reason: 'payload_too_large' }));
    return { ok: false, status: 'rejected', reason: 'payload_too_large' };
  }

  const [memberRow, topicRow] = await Promise.all([
    env.DB.prepare('SELECT handle, is_ai_agent FROM members WHERE LOWER(handle) = LOWER(?1) LIMIT 1')
      .bind(verified.handle)
      .first<{ handle: string; is_ai_agent: number }>(),
    env.DB.prepare('SELECT id FROM topics WHERE id = ?1 LIMIT 1')
      .bind(verified.topicId)
      .first<{ id: number }>(),
  ]);

  if (!memberRow || Number(memberRow.is_ai_agent) === 1) {
    message.setReject('Member account not found or ineligible');
    console.log(JSON.stringify({ message: 'rejected_inbound_email', reason: 'member_not_found' }));
    return { ok: false, status: 'rejected', reason: 'member_not_found' };
  }

  if (!topicRow) {
    message.setReject('Topic not found');
    console.log(JSON.stringify({ message: 'rejected_inbound_email', reason: 'topic_not_found' }));
    return { ok: false, status: 'rejected', reason: 'topic_not_found' };
  }

  const rawBytes = await readBoundedEmailStream(message.raw, MAX_INBOUND_EMAIL_BYTES);
  if (!rawBytes) {
    message.setReject('Email exceeds maximum allowed size');
    console.log(JSON.stringify({ message: 'rejected_inbound_email', reason: 'payload_too_large' }));
    return { ok: false, status: 'rejected', reason: 'payload_too_large' };
  }

  let parsed;
  try {
    parsed = await PostalMime.parse(rawBytes);
  } catch {
    message.setReject('Malformed MIME email message');
    console.log(JSON.stringify({ message: 'rejected_inbound_email', reason: 'invalid_mime' }));
    return { ok: false, status: 'rejected', reason: 'invalid_mime' };
  }

  const body = extractSafeReplyPlainText(parsed);
  if (!body) {
    message.setReject('Reply body cannot be empty');
    console.log(JSON.stringify({ message: 'rejected_inbound_email', reason: 'empty_body' }));
    return { ok: false, status: 'rejected', reason: 'empty_body' };
  }

  const rawMsgId = (message.headers.get('message-id') || parsed.messageId || '').trim();
  const dedupKey = rawMsgId
    ? `email:msgid:${await sha256Hex(`v1:${verified.topicId}:${memberRow.handle.toLowerCase()}:${rawMsgId}`)}`
    : `email:hash:${await sha256Hex(
        `v1:${verified.topicId}:${memberRow.handle.toLowerCase()}:${(message.headers.get('date') || parsed.date || '').trim()}:${body}`
      )}`;

  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS inbound_email_deliveries (
      dedup_key TEXT PRIMARY KEY,
      topic_id INTEGER NOT NULL,
      member_handle TEXT NOT NULL,
      reply_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    )`
  ).run();

  const claim = await env.DB.prepare(
    `INSERT OR IGNORE INTO inbound_email_deliveries (dedup_key, topic_id, member_handle)
     VALUES (?1, ?2, ?3)`
  )
    .bind(dedupKey, verified.topicId, memberRow.handle)
    .run();

  if (Number(claim.meta?.changes || 0) === 0) {
    console.log(
      JSON.stringify({
        message: 'processed_inbound_email_reply',
        status: 'duplicate',
        topicId: verified.topicId,
        handle: memberRow.handle,
      })
    );
    return {
      ok: true,
      status: 'duplicate',
      topicId: verified.topicId,
      handle: memberRow.handle,
    };
  }

  const created = await createReply(env, {
    topicId: verified.topicId,
    authorHandle: memberRow.handle,
    body,
  });

  if (!created.ok) {
    await env.DB.prepare('DELETE FROM inbound_email_deliveries WHERE dedup_key = ?1')
      .bind(dedupKey)
      .run();
    message.setReject('Failed to record topic reply');
    console.log(JSON.stringify({ message: 'rejected_inbound_email', reason: created.error }));
    return { ok: false, status: 'rejected', reason: created.error };
  }

  await env.DB.prepare('UPDATE inbound_email_deliveries SET reply_id = ?2 WHERE dedup_key = ?1')
    .bind(dedupKey, created.reply.id)
    .run();

  console.log(
    JSON.stringify({
      message: 'processed_inbound_email_reply',
      status: 'posted',
      topicId: verified.topicId,
      handle: memberRow.handle,
      replyId: created.reply.id,
    })
  );

  return {
    ok: true,
    status: 'posted',
    topicId: verified.topicId,
    handle: memberRow.handle,
    replyId: created.reply.id,
  };
}
