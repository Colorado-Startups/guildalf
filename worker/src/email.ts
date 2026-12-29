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

const EMAIL_ADDRESS_RE =
  /(?:mailto:\s*)?[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9.-]{1,251}\.[a-z]{2,24}\b/i;
const EMAIL_ADDRESS_RE_GLOBAL =
  /(?:mailto:\s*)?[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9.-]{1,251}\.[a-z]{2,24}\b/gi;
const SIGNATURE_DELIMITER_RE = /^--[ \t]*$/;
const OUTLOOK_RULE_RE = /^_{6,}[ \t]*$/;
const FORWARDED_DIVIDER_RE =
  /^(?:-{2,}\s*(?:original\s+message|forwarded\s+message)\s*-{2,}|begin\s+forwarded\s+message:)$/i;
const MOBILE_FOOTER_RE =
  /^(?:sent\s+(?:from|via)\s+(?:my\s+)?(?:iphone|ipad|ipod|android|galaxy|pixel|mobile|mail|outlook|yahoo|gmail|proton\s*mail|apple\s+mail|spark|superhuman|blackberry|windows\s+mail)\b|get\s+outlook\s+for\s+(?:ios|android|mac|windows)\b)/i;
const DISCLAIMER_FOOTER_RE =
  /^(?:confidentiality\s+notice\s*:|this\s+(?:e-?mail|message)\s+(?:and\s+any\s+attachments?\s+)?(?:is|are)\s+(?:confidential|intended\s+only\b))/i;
const QUOTE_ATTR_SINGLE_RE =
  /^(?:on\s+.{3,220}|in\s+a\s+message\s+dated\s+.{3,220})\bwrote:$/i;
const QUOTE_ATTR_START_RE = /^on\s+.{3,220}$/i;
const QUOTE_ATTR_END_RE = /^.{0,220}\bwrote:$/i;
const QUOTE_CUE_RE =
  /(?:\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,\s|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b|\b\d{4}[/-]\d{1,2}[/-]\d{1,2}\b|\b\d{1,2}:\d{2}\b|\b20\d{2}\b)/i;
const HEADER_BLOCK_START_RE = /^(?:from|sender|reply-to):\s+\S/i;
const HEADER_BLOCK_CONT_RE = /^(?:sent|date|to|cc|bcc|subject|reply-to):\s+\S/i;
const HEADER_LABEL_RE = /^(?:from|to|cc|bcc|reply-to|sender|delivered-to|return-path):\s+\S/i;
const SIGNOFF_LINE_RE =
  /^(?:best|best\s+regards|kind\s+regards|warm\s+regards|regards|thanks|thank\s+you|many\s+thanks|cheers|sincerely|respectfully|all\s+the\s+best|yours\s+truly|thanks\s+again|warmly)[,!]?$/i;
const CONTACT_WORD_FIELD_RE =
  /^(?:e-?mail|tel|telephone|phone|mobile|mob|cell|office|direct|fax|web|website)\s*[:|]\s*\S/i;
const CONTACT_SHORT_FIELD_RE =
  /^[emtpw]\s*[:|]\s*(?:mailto:\s*|(?:https?:\/\/|www\.)\S|[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9.-]{1,251}\.[a-z]{2,24}\b|\+?\(?\d[\d().\s-]{6,})/i;
const BARE_PHONE_LINE_RE = /^(?:\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}|\+\d[\d\s().-]{6,20})$/;
const CONTAINER_TAGS = new Set(['div', 'table', 'pre', 'p', 'section', 'span']);

function isContactFieldLine(line: string): boolean {
  return CONTACT_WORD_FIELD_RE.test(line) || CONTACT_SHORT_FIELD_RE.test(line);
}

const QUOTE_OR_SIGNATURE_CLASSES = new Set([
  'gmail_quote',
  'gmail_quote_container',
  'gmail_signature',
  'gmail_attr',
  'gmail_extra',
  'moz-signature',
  'moz-cite-prefix',
  'outlookmessageheader',
  'yahoo_quoted',
  'protonmail_quote',
  'protonmail_signature_block',
  'appleoriginalcontents',
]);

const QUOTE_OR_SIGNATURE_IDS = new Set([
  'signature',
  'divrplyfwdmsg',
  'appendonsend',
  'mail-editor-reference-message-container',
  'isforwardcontent',
  'isreplycontent',
]);

function isQuoteOrSignatureContainer(attrs: string): boolean {
  if (/\bdata-smartmail\s*=\s*(?:"gmail_signature"|'gmail_signature'|gmail_signature\b)/i.test(attrs)) {
    return true;
  }
  const classMatch = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
  if (classMatch) {
    const classValue = (classMatch[1] ?? classMatch[2] ?? classMatch[3] ?? '').toLowerCase();
    for (const token of classValue.split(/\s+/)) {
      if (QUOTE_OR_SIGNATURE_CLASSES.has(token)) {
        return true;
      }
    }
  }
  const idMatch = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
  if (idMatch) {
    const idValue = (idMatch[1] ?? idMatch[2] ?? idMatch[3] ?? '').toLowerCase();
    if (QUOTE_OR_SIGNATURE_IDS.has(idValue)) {
      return true;
    }
  }
  return false;
}

function stripHtmlCommentsLinear(html: string): string {
  const parts: string[] = [];
  let pos = 0;
  while (pos < html.length) {
    const start = html.indexOf('<!--', pos);
    if (start === -1) {
      parts.push(html.slice(pos));
      break;
    }
    if (start > pos) {
      parts.push(html.slice(pos, start));
    }
    const end = html.indexOf('-->', start + 4);
    if (end === -1) {
      // Unclosed comment: drop remainder fail-closed.
      break;
    }
    pos = end + 3;
  }
  return parts.join('');
}

function stripHtmlQuoteAndSignatureContainers(html: string): string {
  const src = stripHtmlCommentsLinear(html);
  const parts: string[] = [];
  let pos = 0;
  let skipTag = '';
  let skipDepth = 0;

  while (pos < src.length) {
    const lt = src.indexOf('<', pos);
    if (lt === -1) {
      if (skipDepth === 0) {
        parts.push(src.slice(pos));
      }
      break;
    }
    if (skipDepth === 0 && lt > pos) {
      parts.push(src.slice(pos, lt));
    }

    // Quote-aware scan for closing '>' so '>' inside quoted attributes does not truncate tags.
    let end = lt + 1;
    let quote = '';
    while (end < src.length) {
      const ch = src[end];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      end += 1;
    }
    if (end >= src.length) {
      if (skipDepth === 0) {
        parts.push(src.slice(lt));
      }
      break;
    }

    const inner = src.slice(lt + 1, end);
    const tagMatch = /^(\/?)([a-z][a-z0-9]*)\b([\s\S]*)$/i.exec(inner);
    if (tagMatch) {
      const isClose = tagMatch[1] === '/';
      const tag = tagMatch[2].toLowerCase();
      const attrs = tagMatch[3] || '';
      const isSelfClosing = !isClose && /\/\s*$/.test(attrs);

      if (skipDepth === 0) {
        if (
          !isClose &&
          !isSelfClosing &&
          (tag === 'blockquote' ||
            (CONTAINER_TAGS.has(tag) && isQuoteOrSignatureContainer(attrs)))
        ) {
          parts.push('\n');
          skipTag = tag;
          skipDepth = 1;
        } else {
          parts.push(src.slice(lt, end + 1));
        }
      } else if (tag === skipTag) {
        if (isClose) {
          skipDepth -= 1;
          if (skipDepth === 0) {
            skipTag = '';
          }
        } else if (!isSelfClosing) {
          skipDepth += 1;
        }
      }
    } else if (skipDepth === 0) {
      parts.push(src.slice(lt, end + 1));
    }

    pos = end + 1;
  }

  return parts.join('');
}

function isBareSignatureEmailLine(line: string): boolean {
  if (!EMAIL_ADDRESS_RE.test(line) || line.length > 120) return false;
  if (/[.!?]\s+\S|[.!?]$/.test(line)) return false;
  const withoutEmail = line.replace(EMAIL_ADDRESS_RE_GLOBAL, '').trim();
  if (!withoutEmail || !/[a-z]/i.test(withoutEmail)) return true;
  if (
    /^[^<>]{1,50}<\s*(?:mailto:\s*)?[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9.-]{1,251}\.[a-z]{2,24}\s*>$/i.test(
      line
    )
  ) {
    return true;
  }
  if (line.includes('|')) {
    const parts = line
      .split('|')
      .map((p) => p.trim())
      .filter(Boolean);
    return parts.some((p) => !/[a-z]/i.test(p.replace(EMAIL_ADDRESS_RE_GLOBAL, '')));
  }
  return false;
}

function hasFollowingQuotedLine(lines: string[], startIndex: number): boolean {
  let blanksSkipped = 0;
  for (let j = startIndex; j < lines.length; j++) {
    const t = lines[j].trim();
    if (!t) {
      blanksSkipped += 1;
      if (blanksSkipped > 2) return false;
      continue;
    }
    return /^\s*>/.test(lines[j]);
  }
  return false;
}

const MAIL_ONLY_HEADER_RE = /^(?:sent|date|subject|reply-to):\s+\S/i;

function stripSignaturesAndQuotedReplies(input: string): string {
  const normalized = input.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  const lines = normalized.split('\n');
  const kept: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (
      SIGNATURE_DELIMITER_RE.test(trimmed) ||
      OUTLOOK_RULE_RE.test(trimmed) ||
      FORWARDED_DIVIDER_RE.test(trimmed) ||
      MOBILE_FOOTER_RE.test(trimmed) ||
      DISCLAIMER_FOOTER_RE.test(trimmed)
    ) {
      break;
    }

    if (
      QUOTE_ATTR_SINGLE_RE.test(trimmed) &&
      (QUOTE_CUE_RE.test(trimmed) ||
        EMAIL_ADDRESS_RE.test(trimmed) ||
        /^in\s+a\s+message\s+dated\b/i.test(trimmed))
    ) {
      if (hasFollowingQuotedLine(lines, i + 1)) {
        continue;
      }
      break;
    }

    if (
      i + 1 < lines.length &&
      QUOTE_ATTR_START_RE.test(trimmed) &&
      QUOTE_ATTR_END_RE.test(lines[i + 1].trim()) &&
      (QUOTE_CUE_RE.test(trimmed) ||
        EMAIL_ADDRESS_RE.test(trimmed) ||
        EMAIL_ADDRESS_RE.test(lines[i + 1].trim()))
    ) {
      if (hasFollowingQuotedLine(lines, i + 2)) {
        i += 1;
        continue;
      }
      break;
    }

    if (HEADER_BLOCK_START_RE.test(trimmed)) {
      if (EMAIL_ADDRESS_RE.test(trimmed)) {
        break;
      }
      let checked = 0;
      let contMatches = 0;
      let hasEmailInCont = false;
      let hasMailOnlyHeader = false;
      for (let j = i + 1; j < lines.length && checked < 3; j++) {
        const nextTrimmed = lines[j].trim();
        if (!nextTrimmed) continue;
        checked += 1;
        if (HEADER_BLOCK_CONT_RE.test(nextTrimmed)) {
          contMatches += 1;
          if (EMAIL_ADDRESS_RE.test(nextTrimmed)) {
            hasEmailInCont = true;
          }
          if (MAIL_ONLY_HEADER_RE.test(nextTrimmed)) {
            hasMailOnlyHeader = true;
          }
        }
      }
      if ((contMatches >= 1 && hasEmailInCont) || (contMatches >= 2 && hasMailOnlyHeader)) {
        break;
      }
    }

    if (/^\s*>/.test(rawLine) || (HEADER_LABEL_RE.test(trimmed) && EMAIL_ADDRESS_RE.test(trimmed))) {
      continue;
    }

    kept.push(rawLine);
  }

  // Pass A: Remove trailing un-delimited closing sign-off + contiguous signature-shaped contact tail.
  while (kept.length > 0 && kept[kept.length - 1].trim() === '') kept.pop();
  const scanStart = Math.max(0, kept.length - 10);
  for (let s = scanStart; s < kept.length; s++) {
    if (s === 0 || !kept.slice(0, s).some((l) => l.trim() !== '')) continue;
    const candidate = kept[s].trim();
    if (!SIGNOFF_LINE_RE.test(candidate)) continue;
    const isSeparated = kept[s - 1].trim() === '' || kept.length - s <= 8;
    if (!isSeparated) continue;
    const tail = kept
      .slice(s + 1)
      .map((l) => l.trim())
      .filter(Boolean);
    if (tail.length < 1 || tail.length > 8) continue;
    const hasStandaloneContact = tail.some(
      (t) => isContactFieldLine(t) || isBareSignatureEmailLine(t)
    );
    const allSignatureShaped = tail.every(
      (t) =>
        isContactFieldLine(t) ||
        isBareSignatureEmailLine(t) ||
        BARE_PHONE_LINE_RE.test(t) ||
        (t.length <= 80 && !/[.!?]\s+\S|[.!?]$/.test(t))
    );
    if (hasStandaloneContact && allSignatureShaped) {
      kept.length = s;
      break;
    }
  }

  // Pass B: Remove trailing contact lines (with optional trailing bare phone lines) without deleting preceding prose.
  while (kept.length > 0 && kept[kept.length - 1].trim() === '') kept.pop();
  let cursor = kept.length;
  while (cursor > 0) {
    const last = kept[cursor - 1].trim();
    if (!last || BARE_PHONE_LINE_RE.test(last)) {
      cursor -= 1;
      continue;
    }
    const isContactLine = isContactFieldLine(last);
    const isBareEmailLine = isBareSignatureEmailLine(last);
    if (isContactLine || isBareEmailLine) {
      cursor -= 1;
      kept.length = cursor;
      continue;
    }
    break;
  }

  return kept.join('\n');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&commat;/gi, '@')
    .replace(/&period;/gi, '.')
    .replace(/&#(\d+);/g, (match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      if (code === 0xa0) return ' ';
      if (code >= 0x20 && code <= 0x7e) return String.fromCharCode(code);
      return match;
    })
    .replace(/&#x([0-9a-f]+);/gi, (match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      if (code === 0xa0) return ' ';
      if (code >= 0x20 && code <= 0x7e) return String.fromCharCode(code);
      return match;
    })
    .replace(/&amp;/gi, '&');
}

function sanitizeAndNormalizeBody(raw: string, isHtml: boolean): string {
  let text = raw.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, '');
  if (isHtml) {
    text = stripHtmlQuoteAndSignatureContainers(text);
    text = text.replace(/<(?:br\s*\/?>|hr\b[^>]*>|\/p>|\/div>|\/li>|\/h[1-6]>|\/tr>)/gi, '\n');
    text = text.replace(/<[^>]*>/g, '');
    text = decodeHtmlEntities(text);
    text = stripSignaturesAndQuotedReplies(text);
  } else {
    text = stripSignaturesAndQuotedReplies(text);
    text = text.replace(/<[^>]*>/g, '');
  }
  text = text
    .replace(EMAIL_ADDRESS_RE_GLOBAL, '[email redacted]')
    .replace(/[<>]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.replace(/\[email redacted\]/g, '').replace(/[\s\p{P}\p{S}]+/gu, '') === '') {
    return '';
  }
  return text.slice(0, MAX_EMAIL_REPLY_CHARS).trim();
}

/**
 * Extracts bounded plain text from a parsed email, stripping signatures, quoted headers,
 * HTML markup, residual angle brackets, and inline personal email addresses.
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
