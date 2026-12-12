// SPDX-License-Identifier: Apache-2.0
// Optional R2 raster media upload and safe serve (PNG, JPEG, WebP only; blocks SVG/HTML XSS).

import type { R2ObjectLike, WorkerEnv } from './db.ts';

export const MAX_MEDIA_BYTES = 2 * 1024 * 1024;
export const SAFE_MEDIA_KEY_RE =
  /^media\/[a-z0-9][a-z0-9._-]{0,38}\/[a-z0-9._-]+\.(png|jpg|webp)$/i;

export type AllowedImageExtension = 'png' | 'jpg' | 'webp';
export type AllowedImageContentType = 'image/png' | 'image/jpeg' | 'image/webp';

export interface SniffedRasterImage {
  ext: AllowedImageExtension;
  contentType: AllowedImageContentType;
}

const ALLOWED_MEDIA_CONTENT_TYPES = new Set<string>([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const POLYGLOT_MARKUP_RE = /<(?:svg|script|html|iframe|object|embed|!doctype)\b/i;
const XML_PROLOG_RE = /<\?xml\b/i;

function jsonMediaError(error: string, status: number, allow?: string): Response {
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  };
  if (allow) {
    headers.Allow = allow;
  }
  return new Response(JSON.stringify({ error }), { status, headers });
}

function jsonMediaSuccess(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function matchesPrefix(bytes: Uint8Array, prefix: readonly number[]): boolean {
  if (bytes.byteLength < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

function hasWebpMagic(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  return (
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  );
}

/**
 * Pure magic-byte raster image sniffer supporting only PNG, JPEG, and WebP.
 * Rejects SVG, XML, HTML, scripts, PDFs, and raster/markup polyglots.
 */
export function sniffSafeRasterImage(bytes: Uint8Array): SniffedRasterImage | null {
  if (!bytes || bytes.byteLength < 3) {
    return null;
  }

  let candidate: SniffedRasterImage | null = null;
  if (matchesPrefix(bytes, PNG_MAGIC)) {
    candidate = { ext: 'png', contentType: 'image/png' };
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    candidate = { ext: 'jpg', contentType: 'image/jpeg' };
  } else if (hasWebpMagic(bytes)) {
    candidate = { ext: 'webp', contentType: 'image/webp' };
  }

  if (!candidate) {
    return null;
  }

  const headText = new TextDecoder('latin1').decode(
    bytes.subarray(0, Math.min(bytes.byteLength, 4096))
  );
  if (XML_PROLOG_RE.test(headText)) {
    return null;
  }

  const fullText =
    bytes.byteLength <= 4096 ? headText : new TextDecoder('latin1').decode(bytes);
  if (POLYGLOT_MARKUP_RE.test(fullText)) {
    return null;
  }

  return candidate;
}

export function validateSafeMediaKey(rawKey: string): string | null {
  if (!rawKey || typeof rawKey !== 'string') return null;
  if (/[%\x00-\x1f\x7f\\]/.test(rawKey) || rawKey.includes('..')) {
    return null;
  }
  if (!SAFE_MEDIA_KEY_RE.test(rawKey)) {
    return null;
  }
  const lastSlash = rawKey.lastIndexOf('/');
  const filename = lastSlash >= 0 ? rawKey.slice(lastSlash + 1) : rawKey;
  if (!filename || filename.startsWith('.')) {
    return null;
  }
  return rawKey;
}

function sanitizeHandleForMediaKey(handle: string): string {
  const cleaned = handle
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, 39);
  return cleaned || 'member';
}

async function readBoundedStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number; error: string }> {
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
        return { ok: false, status: 413, error: 'payload_too_large' };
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
  return { ok: true, bytes: out };
}

async function readBoundedRequestBody(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number; error: string }> {
  const rawLength = request.headers.get('content-length')?.trim();
  if (rawLength && /^\d+$/.test(rawLength)) {
    const parsedLength = Number.parseInt(rawLength, 10);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return { ok: false, status: 413, error: 'payload_too_large' };
    }
  }

  if (request.body) {
    return readBoundedStream(request.body as ReadableStream<Uint8Array>, maxBytes);
  }

  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    return { ok: false, status: 413, error: 'payload_too_large' };
  }
  return { ok: true, bytes: new Uint8Array(buffer) };
}

async function readR2ObjectBytes(
  object: R2ObjectLike,
  maxBytes: number
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number; error: string }> {
  if (typeof object.size === 'number' && object.size > maxBytes) {
    return { ok: false, status: 413, error: 'payload_too_large' };
  }
  if (typeof object.bytes === 'function') {
    const bytes = await object.bytes();
    if (bytes.byteLength > maxBytes) {
      return { ok: false, status: 413, error: 'payload_too_large' };
    }
    return { ok: true, bytes };
  }
  if (typeof object.arrayBuffer === 'function') {
    const buffer = await object.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      return { ok: false, status: 413, error: 'payload_too_large' };
    }
    return { ok: true, bytes: new Uint8Array(buffer) };
  }
  if (object.body) {
    return readBoundedStream(object.body as ReadableStream<Uint8Array>, maxBytes);
  }
  return { ok: false, status: 415, error: 'unsupported_media_type' };
}

export async function handleMediaUpload(
  request: Request,
  env: WorkerEnv,
  memberHandle: string
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonMediaError('method_not_allowed', 405, 'POST');
  }
  if (!env.MEDIA) {
    return jsonMediaError('media_bucket_not_configured', 503);
  }

  const rawContentType = request.headers.get('content-type');
  const declaredType = rawContentType
    ? rawContentType.split(';', 1)[0].trim().toLowerCase()
    : '';
  if (
    declaredType &&
    declaredType !== 'application/octet-stream' &&
    !ALLOWED_MEDIA_CONTENT_TYPES.has(declaredType)
  ) {
    return jsonMediaError('unsupported_media_type', 415);
  }

  const bodyResult = await readBoundedRequestBody(request, MAX_MEDIA_BYTES);
  if (!bodyResult.ok) {
    return jsonMediaError(bodyResult.error, bodyResult.status);
  }
  if (bodyResult.bytes.byteLength === 0) {
    return jsonMediaError('empty_media_body', 400);
  }

  const sniffed = sniffSafeRasterImage(bodyResult.bytes);
  if (!sniffed) {
    return jsonMediaError('unsupported_media_type', 415);
  }
  if (
    declaredType &&
    declaredType !== 'application/octet-stream' &&
    declaredType !== sniffed.contentType
  ) {
    return jsonMediaError('unsupported_media_type', 415);
  }

  const safeHandle = sanitizeHandleForMediaKey(memberHandle);
  const key = `media/${safeHandle}/${Date.now()}-${crypto.randomUUID()}.${sniffed.ext}`;

  await env.MEDIA.put(key, bodyResult.bytes, {
    httpMetadata: { contentType: sniffed.contentType },
  });

  return jsonMediaSuccess(
    {
      ok: true,
      key,
      url: `/api/media/${key}`,
      content_type: sniffed.contentType,
      bytes: bodyResult.bytes.byteLength,
    },
    201
  );
}

export async function handleMediaServe(
  request: Request,
  env: WorkerEnv,
  rawKey: string
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonMediaError('method_not_allowed', 405, 'GET, HEAD');
  }
  if (!env.MEDIA) {
    return jsonMediaError('media_bucket_not_configured', 503);
  }

  const key = validateSafeMediaKey(rawKey);
  if (!key) {
    return jsonMediaError('invalid_media_key', 400);
  }

  const object = await env.MEDIA.get(key);
  if (!object) {
    return jsonMediaError('media_not_found', 404);
  }

  const rawMetaType = object.httpMetadata?.contentType;
  const metaType = rawMetaType ? rawMetaType.split(';', 1)[0].trim().toLowerCase() : '';
  if (metaType && !ALLOWED_MEDIA_CONTENT_TYPES.has(metaType)) {
    return jsonMediaError('unsupported_media_type', 415);
  }

  const stored = await readR2ObjectBytes(object, MAX_MEDIA_BYTES);
  if (!stored.ok) {
    return jsonMediaError(stored.error, stored.status);
  }

  const sniffed = sniffSafeRasterImage(stored.bytes);
  if (!sniffed) {
    return jsonMediaError('unsupported_media_type', 415);
  }
  if (metaType && metaType !== sniffed.contentType) {
    return jsonMediaError('unsupported_media_type', 415);
  }
  const keyExt = key.slice(key.lastIndexOf('.') + 1).toLowerCase();
  if (keyExt !== sniffed.ext) {
    return jsonMediaError('unsupported_media_type', 415);
  }

  return new Response(request.method === 'HEAD' ? null : stored.bytes.slice(), {
    status: 200,
    headers: {
      'content-type': sniffed.contentType,
      'x-content-type-options': 'nosniff',
      'content-security-policy': "sandbox; default-src 'none'",
      'cache-control': 'public, max-age=86400',
    },
  });
}
