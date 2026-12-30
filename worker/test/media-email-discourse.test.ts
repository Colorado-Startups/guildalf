// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import worker, {
  MAX_EMAIL_REPLY_CHARS,
  MAX_MEDIA_BYTES,
  SESSION_COOKIE_NAME,
  buildSignedReplyAddress,
  extractSafeReplyPlainText,
  getKeeperPngBytes,
  handleInboundEmail,
  handleRequest,
  sniffSafeRasterImage,
  verifySignedReplyAddress,
  type D1DatabaseLike,
  type D1PreparedLike,
  type ForwardableEmailMessageLike,
  type R2BucketLike,
  type R2ObjectLike,
  type R2PutOptionsLike,
  type WorkerEnv,
} from '../src/index.ts';
import { signHmacSha256Hex } from '../src/domain.ts';

// Compile-time verification that @cloudflare/workers-types interfaces satisfy Guildalf contracts.
const _verifyR2Contract: (bucket: R2Bucket) => R2BucketLike = (bucket) => bucket;
const _verifyWorkerContract: ExportedHandler<WorkerEnv> = worker;
void _verifyR2Contract;
void _verifyWorkerContract;

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const ORIGIN = 'https://guild.example.org';
const TEST_SESSION_SECRET = 'test-s4b-session-secret-0123456789abcdef0123456789abcdef';
const TEST_DISCOURSE_SECRET = 'test-s4b-discourse-secret-0123456789abcdef';

interface StoredR2Entry {
  bytes: Uint8Array;
  httpMetadata?: { contentType?: string };
}

interface MemoryR2Harness {
  bucket: R2BucketLike;
  store: Map<string, StoredR2Entry>;
}

function createMemoryR2Harness(): MemoryR2Harness {
  const store = new Map<string, StoredR2Entry>();
  const bucket: R2BucketLike = {
    async put(
      key: string,
      value: ReadableStream | ArrayBuffer | ArrayBufferView | string | null | Blob,
      options?: R2PutOptionsLike
    ) {
      let bytes: Uint8Array;
      if (value instanceof Uint8Array) {
        bytes = value.slice();
      } else if (ArrayBuffer.isView(value)) {
        bytes = new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value.slice(0));
      } else if (typeof value === 'string') {
        bytes = new TextEncoder().encode(value);
      } else if (value === null) {
        bytes = new Uint8Array(0);
      } else if (value instanceof Blob) {
        bytes = new Uint8Array(await value.arrayBuffer());
      } else {
        bytes = new Uint8Array(await new Response(value).arrayBuffer());
      }

      const contentType =
        options?.httpMetadata && !(options.httpMetadata instanceof Headers)
          ? options.httpMetadata.contentType
          : undefined;
      store.set(key, {
        bytes,
        httpMetadata: contentType ? { contentType } : undefined,
      });
      return { key, size: bytes.byteLength };
    },
    async get(key: string): Promise<R2ObjectLike | null> {
      const entry = store.get(key);
      if (!entry) return null;
      return {
        key,
        size: entry.bytes.byteLength,
        httpMetadata: entry.httpMetadata,
        async bytes() {
          return entry.bytes.slice();
        },
        async arrayBuffer() {
          return entry.bytes.slice().buffer;
        },
      };
    },
  };
  return { bucket, store };
}

function createD1Harness(overrides: Partial<WorkerEnv> = {}): {
  sqlite: DatabaseSync;
  env: WorkerEnv;
} {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0001_init.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0002_seed_colorado.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0003_trophies_adventures.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0004_update_region_summaries.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0005_therma_caldera_helios_mesa.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0006_hero_agent_disclosure.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0007_decision_152_regions.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0008_level_labels.sql'), 'utf8'));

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
      COMMUNITY_NAME: 'My Guild',
      SITE_URL: ORIGIN,
      MAIN_SITE_URL: 'https://example.org',
      SESSION_SECRET: TEST_SESSION_SECRET,
      DISCOURSE_WEBHOOK_SECRET: TEST_DISCOURSE_SECRET,
      ...overrides,
    },
  };
}

async function createMemberAndCookie(
  sqlite: DatabaseSync,
  secret: string,
  handle: string,
  displayName = handle
): Promise<string> {
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, hud_hidden, sparks_opt_out, is_ai_agent)
       VALUES (?, ?, 'L1', 'revenue_led', 'photon-mountain', 25000, 0, 0, 0)`
    )
    .run(handle, displayName);

  const rawToken = createHash('sha256').update(`s4b-session:${handle}`).digest('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  sqlite
    .prepare(
      `INSERT OR REPLACE INTO sessions (token_hash, member_handle, expires_at)
       VALUES (?, ?, '2099-01-01T00:00:00Z')`
    )
    .run(tokenHash, handle);

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawToken));
  const sigHex = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${SESSION_COOKIE_NAME}=${rawToken}.${sigHex}`;
}

function createMinimalJpegBytes(): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
}

function createMinimalWebpBytes(): Uint8Array {
  return new Uint8Array([
    0x52, 0x49, 0x46, 0x46, // RIFF
    0x18, 0x00, 0x00, 0x00, // size
    0x57, 0x45, 0x42, 0x50, // WEBP
    0x56, 0x50, 0x38, 0x20, // VP8
    0x00, 0x00, 0x00, 0x00,
  ]);
}

function makeEmailStream(rawMime: string): { stream: ReadableStream<Uint8Array>; size: number } {
  const bytes = new TextEncoder().encode(rawMime);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  return { stream, size: bytes.byteLength };
}

function createMockEmailMessage(input: {
  from: string;
  to: string;
  rawMime: string;
  headers?: Record<string, string>;
  rawSizeOverride?: number;
}): { message: ForwardableEmailMessageLike; rejectedReasons: string[] } {
  const rejectedReasons: string[] = [];
  const { stream, size } = makeEmailStream(input.rawMime);
  const headers = new Headers(input.headers);
  const message: ForwardableEmailMessageLike = {
    from: input.from,
    to: input.to,
    headers,
    raw: stream,
    rawSize: input.rawSizeOverride ?? size,
    setReject(reason: string) {
      rejectedReasons.push(reason);
    },
  };
  return { message, rejectedReasons };
}

test('POST /webhooks/discourse wires end-to-end handleRequest (503, 401, 200/202) and GET returns 405', async () => {
  const getRes = await handleRequest(new Request(`${ORIGIN}/webhooks/discourse`, { method: 'GET' }), {});
  assert.equal(getRes.status, 405);
  assert.equal(getRes.headers.get('allow'), 'POST');

  const unconfiguredRes = await handleRequest(
    new Request(`${ORIGIN}/webhooks/discourse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
    {}
  );
  assert.equal(unconfiguredRes.status, 503);
  assert.equal(((await unconfiguredRes.json()) as { error: string }).error, 'webhook_secret_not_configured');

  const { sqlite, env } = createD1Harness();
  const payload = JSON.stringify({
    topic: { id: 901, author_username: 'asker-co', category_slug: 'photon-mountain' },
    post: { id: 902, topic_id: 901, username: 'helper-co' },
  });

  const badSigRes = await handleRequest(
    new Request(`${ORIGIN}/webhooks/discourse`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-discourse-event': 'topic_solved',
        'x-discourse-event-signature': 'sha256=' + '0'.repeat(64),
      },
      body: payload,
    }),
    env
  );
  assert.equal(badSigRes.status, 401);

  const validSig = await signHmacSha256Hex(TEST_DISCOURSE_SECRET, payload);
  const okRes = await handleRequest(
    new Request(`${ORIGIN}/webhooks/discourse`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-discourse-event': 'topic_solved',
        'x-discourse-event-signature': validSig,
      },
      body: payload,
    }),
    env
  );
  assert.equal(okRes.status, 200);
  const okJson = (await okRes.json()) as { status: string; handle: string; points: number };
  assert.equal(okJson.status, 'awarded');
  assert.equal(okJson.handle, 'helper-co');
  assert.equal(okJson.points, 15);

  const replayRes = await handleRequest(
    new Request(`${ORIGIN}/webhooks/discourse`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-discourse-event': 'topic_solved',
        'x-discourse-event-signature': validSig,
      },
      body: payload,
    }),
    env
  );
  assert.equal(replayRes.status, 200);
  const replayJson = (await replayRes.json()) as { status: string; points: number };
  assert.equal(replayJson.status, 'duplicate');
  assert.equal(replayJson.points, 0);

  const row = sqlite
    .prepare(`SELECT points, source_ref FROM spark_events WHERE member_handle = 'helper-co'`)
    .get() as { points: number; source_ref: string } | undefined;
  assert.equal(row?.points, 15);
  assert.equal(row?.source_ref, 'discourse:topic_solved:901');
});

test('sniffSafeRasterImage validates PNG/JPEG/WebP magic bytes and blocks SVG, XML, HTML, PDF, and polyglots', () => {
  const png = sniffSafeRasterImage(getKeeperPngBytes());
  assert.deepEqual(png, { ext: 'png', contentType: 'image/png' });

  const jpeg = sniffSafeRasterImage(createMinimalJpegBytes());
  assert.deepEqual(jpeg, { ext: 'jpg', contentType: 'image/jpeg' });

  const webp = sniffSafeRasterImage(createMinimalWebpBytes());
  assert.deepEqual(webp, { ext: 'webp', contentType: 'image/webp' });

  assert.equal(sniffSafeRasterImage(new TextEncoder().encode('<svg onload=alert(1)>')), null);
  assert.equal(sniffSafeRasterImage(new TextEncoder().encode('  <?xml version="1.0"?><svg/>')), null);
  assert.equal(sniffSafeRasterImage(new TextEncoder().encode('<!DOCTYPE html><script>alert(1)</script>')), null);
  assert.equal(sniffSafeRasterImage(new TextEncoder().encode('%PDF-1.7\n')), null);
  assert.equal(sniffSafeRasterImage(new TextEncoder().encode('GIF89a\x01\x00\x01\x00')), null);

  // Polyglot: valid PNG header followed by SVG/script XSS payload must fail closed.
  const polyglot = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...new TextEncoder().encode('<svg onload=alert(1)>'),
  ]);
  assert.equal(sniffSafeRasterImage(polyglot), null);
});

test('R2 media endpoints return 503 cleanly when env.MEDIA is unbound (cardless free tier)', async () => {
  const { env } = createD1Harness();

  const healthRes = await handleRequest(new Request(`${ORIGIN}/health`), env);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { storage: { d1: boolean; r2: boolean } };
  assert.equal(healthJson.storage.r2, false);

  const postRes = await handleRequest(
    new Request(`${ORIGIN}/api/media`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'image/png' },
      body: getKeeperPngBytes().slice(),
    }),
    env
  );
  assert.equal(postRes.status, 503);
  assert.equal(((await postRes.json()) as { error: string }).error, 'media_bucket_not_configured');

  const getRes = await handleRequest(
    new Request(`${ORIGIN}/api/media/media/alice/sample.png`),
    env
  );
  assert.equal(getRes.status, 503);
  assert.equal(((await getRes.json()) as { error: string }).error, 'media_bucket_not_configured');

  const headRes = await handleRequest(
    new Request(`${ORIGIN}/api/media/media/alice/sample.png`, { method: 'HEAD' }),
    env
  );
  assert.equal(headRes.status, 503);
  assert.equal(await headRes.text(), '');
});

test('R2 media upload & serve enforce auth/CSRF, size caps, magic-byte validation, XSS/traversal blocks, and security headers', async () => {
  const r2 = createMemoryR2Harness();
  const { sqlite, env } = createD1Harness({ MEDIA: r2.bucket });
  const cookie = await createMemberAndCookie(sqlite, TEST_SESSION_SECRET, 'alice-co', 'Alice');

  const healthRes = await handleRequest(new Request(`${ORIGIN}/health`), env);
  assert.equal(((await healthRes.json()) as { storage: { r2: boolean } }).storage.r2, true);

  // Method guards
  const badUploadMethod = await handleRequest(new Request(`${ORIGIN}/api/media`, { method: 'GET' }), env);
  assert.equal(badUploadMethod.status, 405);
  assert.equal(badUploadMethod.headers.get('allow'), 'POST');

  const badServeMethod = await handleRequest(
    new Request(`${ORIGIN}/api/media/media/alice-co/test.png`, { method: 'DELETE' }),
    env
  );
  assert.equal(badServeMethod.status, 405);
  assert.equal(badServeMethod.headers.get('allow'), 'GET, HEAD');

  // Unauthenticated (401) and CSRF origin mismatch (403)
  const unauthRes = await handleRequest(
    new Request(`${ORIGIN}/api/media`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'image/png' },
      body: getKeeperPngBytes().slice(),
    }),
    env
  );
  assert.equal(unauthRes.status, 401);

  const csrfRes = await handleRequest(
    new Request(`${ORIGIN}/api/media`, {
      method: 'POST',
      headers: {
        cookie,
        origin: 'https://attacker.example',
        'content-type': 'image/png',
      },
      body: getKeeperPngBytes().slice(),
    }),
    env
  );
  assert.equal(csrfRes.status, 403);

  // Oversized upload -> 413
  const oversized = new Uint8Array(MAX_MEDIA_BYTES + 1);
  oversized.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const tooLargeRes = await handleRequest(
    new Request(`${ORIGIN}/api/media`, {
      method: 'POST',
      headers: { cookie, origin: ORIGIN, 'content-type': 'image/png' },
      body: oversized,
    }),
    env
  );
  assert.equal(tooLargeRes.status, 413);

  // Spoofed SVG sent with Content-Type: image/png -> 415
  const spoofedSvgRes = await handleRequest(
    new Request(`${ORIGIN}/api/media`, {
      method: 'POST',
      headers: { cookie, origin: ORIGIN, 'content-type': 'image/png' },
      body: '<svg onload=alert(1)><script>alert(1)</script></svg>',
    }),
    env
  );
  assert.equal(spoofedSvgRes.status, 415);
  assert.equal(((await spoofedSvgRes.json()) as { error: string }).error, 'unsupported_media_type');
  assert.equal(r2.store.size, 0);

  // Valid PNG bytes sent with Content-Type: image/svg+xml or mismatched image/jpeg -> 415
  const mismatchSvgHeaderRes = await handleRequest(
    new Request(`${ORIGIN}/api/media`, {
      method: 'POST',
      headers: { cookie, origin: ORIGIN, 'content-type': 'image/svg+xml' },
      body: getKeeperPngBytes().slice(),
    }),
    env
  );
  assert.equal(mismatchSvgHeaderRes.status, 415);

  const mismatchJpegHeaderRes = await handleRequest(
    new Request(`${ORIGIN}/api/media`, {
      method: 'POST',
      headers: { cookie, origin: ORIGIN, 'content-type': 'image/jpeg' },
      body: getKeeperPngBytes().slice(),
    }),
    env
  );
  assert.equal(mismatchJpegHeaderRes.status, 415);

  // Valid PNG, JPEG, and WebP uploads & safe serves
  const fixtures: Array<{ bytes: Uint8Array; ext: string; contentType: string; sendHeader?: string }> = [
    { bytes: getKeeperPngBytes().slice(), ext: 'png', contentType: 'image/png', sendHeader: 'image/png' },
    { bytes: createMinimalJpegBytes(), ext: 'jpg', contentType: 'image/jpeg', sendHeader: 'image/jpeg' },
    { bytes: createMinimalWebpBytes(), ext: 'webp', contentType: 'image/webp' },
  ];

  for (const fixture of fixtures) {
    const headers: Record<string, string> = { cookie, origin: ORIGIN };
    if (fixture.sendHeader) {
      headers['content-type'] = fixture.sendHeader;
    }
    const uploadRes = await handleRequest(
      new Request(`${ORIGIN}/api/media`, {
        method: 'POST',
        headers,
        body: fixture.bytes.slice(),
      }),
      env
    );
    assert.equal(uploadRes.status, 201);
    const uploaded = (await uploadRes.json()) as {
      ok: boolean;
      key: string;
      url: string;
      content_type: string;
      bytes: number;
    };
    assert.equal(uploaded.ok, true);
    assert.ok(uploaded.key.startsWith('media/alice-co/'));
    assert.ok(uploaded.key.endsWith(`.${fixture.ext}`));
    assert.equal(uploaded.url, `/api/media/${uploaded.key}`);
    assert.equal(uploaded.content_type, fixture.contentType);
    assert.equal(uploaded.bytes, fixture.bytes.byteLength);

    const serveRes = await handleRequest(new Request(`${ORIGIN}${uploaded.url}`), env);
    assert.equal(serveRes.status, 200);
    assert.equal(serveRes.headers.get('content-type'), fixture.contentType);
    assert.equal(serveRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(serveRes.headers.get('content-security-policy'), "sandbox; default-src 'none'");
    assert.equal(serveRes.headers.get('cache-control'), 'public, max-age=86400');
    const servedBytes = new Uint8Array(await serveRes.arrayBuffer());
    assert.deepEqual(servedBytes, fixture.bytes);

    const headRes = await handleRequest(new Request(`${ORIGIN}${uploaded.url}`, { method: 'HEAD' }), env);
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('content-type'), fixture.contentType);
    assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(await headRes.text(), '');
  }

  // Path traversal & unsafe key rejections -> 400
  const unsafePaths = [
    '/api/media/media/alice-co/../secret.png',
    '/api/media/media/alice-co/%2e%2e/secret.png',
    '/api/media/media/alice-co/..img.png',
    '/api/media/media/alice-co/.hidden.png',
    '/api/media/media/alice-co/xss.svg',
    '/api/media/media/alice-co/sub/file.png',
    '/api/media/other/alice-co/file.png',
    '/api/media/media/alice-co/bad%00.png',
  ];
  for (const unsafePath of unsafePaths) {
    const res = await handleRequest(new Request(`${ORIGIN}${unsafePath}`), env);
    assert.equal(res.status, 400, `Expected 400 for ${unsafePath}`);
    assert.equal(((await res.json()) as { error: string }).error, 'invalid_media_key');
  }

  // Fail-closed serve: if an SVG payload or bad metadata exists directly in R2, refuse to serve it.
  r2.store.set('media/alice-co/smuggled.png', {
    bytes: new TextEncoder().encode('<svg onload=alert(1)></svg>'),
    httpMetadata: { contentType: 'image/png' },
  });
  const smuggledRes = await handleRequest(
    new Request(`${ORIGIN}/api/media/media/alice-co/smuggled.png`),
    env
  );
  assert.equal(smuggledRes.status, 415);

  r2.store.set('media/alice-co/bad-meta.png', {
    bytes: getKeeperPngBytes().slice(),
    httpMetadata: { contentType: 'image/svg+xml' },
  });
  const badMetaRes = await handleRequest(
    new Request(`${ORIGIN}/api/media/media/alice-co/bad-meta.png`),
    env
  );
  assert.equal(badMetaRes.status, 415);
});

test('buildSignedReplyAddress and verifySignedReplyAddress enforce subdomain-only, non-PRC, and HMAC expiry rules', async () => {
  const { env } = createD1Harness({
    INBOUND_EMAIL_DOMAIN: 'guild.coloradostartups.org',
    SITE_URL: 'https://community.coloradostartups.org',
  });

  const signedAddress = await buildSignedReplyAddress(1, 'AliceCo', env);
  assert.match(signedAddress, /^reply\+1\.AliceCo\.[0-9a-z]+_[0-9a-f]{24}@guild\.coloradostartups\.org$/);

  const verified = await verifySignedReplyAddress(signedAddress, env);
  assert.equal(verified.ok, true);
  if (verified.ok) {
    assert.equal(verified.topicId, 1);
    assert.equal(verified.handle, 'AliceCo');
    assert.equal(verified.domain, 'guild.coloradostartups.org');
  }

  // MTA lowercasing of recipient address still verifies cleanly.
  const lowerVerified = await verifySignedReplyAddress(signedAddress.toLowerCase(), env);
  assert.equal(lowerVerified.ok, true);

  // Reject apex domains (<3 labels) so apex Google Workspace MX is never touched.
  const apex1 = await verifySignedReplyAddress('user@coloradostartups.org', env);
  assert.deepEqual(apex1, { ok: false, reason: 'apex_domain_rejected' });
  const apex2 = await verifySignedReplyAddress('user@example.org', env);
  assert.deepEqual(apex2, { ok: false, reason: 'apex_domain_rejected' });
  const apexEnv = { ...env, INBOUND_EMAIL_DOMAIN: 'coloradostartups.org' };
  await assert.rejects(() => buildSignedReplyAddress(1, 'alice', apexEnv), /apex_domain_rejected/);
  const apexSiteEnv: WorkerEnv = { SITE_URL: 'https://example.org', SESSION_SECRET: TEST_SESSION_SECRET };
  await assert.rejects(() => buildSignedReplyAddress(1, 'alice', apexSiteEnv), /apex_domain_rejected/);

  // Reject .cn and PRC domains.
  const cnDomain = await verifySignedReplyAddress(
    signedAddress.replace('@guild.coloradostartups.org', '@guild.example.cn'),
    env
  );
  assert.deepEqual(cnDomain, { ok: false, reason: 'disallowed_prc_domain' });
  const prcDomain = await verifySignedReplyAddress(
    signedAddress.replace('@guild.coloradostartups.org', '@mail.deepseek.com'),
    env
  );
  assert.deepEqual(prcDomain, { ok: false, reason: 'disallowed_prc_domain' });

  // Reject tampered / forged signatures.
  const tamperedHandle = signedAddress.replace('.AliceCo.', '.mallory.');
  assert.deepEqual(await verifySignedReplyAddress(tamperedHandle, env), {
    ok: false,
    reason: 'invalid_reply_token',
  });
  const forgedSig = signedAddress.slice(0, signedAddress.indexOf('_') + 1) + 'f'.repeat(24) + '@guild.coloradostartups.org';
  assert.deepEqual(await verifySignedReplyAddress(forgedSig, env), {
    ok: false,
    reason: 'invalid_reply_token',
  });

  // Reject expired tokens.
  const expiredAddress = await buildSignedReplyAddress(1, 'alice-co', env, {
    nowMs: 1_700_000_000_000,
    ttlSeconds: 60,
  });
  assert.deepEqual(await verifySignedReplyAddress(expiredAddress, env, 1_700_000_120_000), {
    ok: false,
    reason: 'expired_token',
  });

  // Fallback to EVENTS_WEBHOOK_SECRET and SITE_URL subdomain when INBOUND_EMAIL_DOMAIN & SESSION_SECRET are absent.
  const fallbackEnv: WorkerEnv = {
    SITE_URL: 'https://guild.example.org',
    EVENTS_WEBHOOK_SECRET: 'events-hmac-secret-0123456789abcdef',
  };
  const fallbackAddr = await buildSignedReplyAddress(3, 'builder-co', fallbackEnv);
  assert.ok(fallbackAddr.endsWith('@guild.example.org'));
  assert.equal((await verifySignedReplyAddress(fallbackAddr, fallbackEnv)).ok, true);
});

test('worker.email parses multipart MIME via postal-mime, deduplicates retries, blocks apex/forged/empty/AI, and stores zero PII', async () => {
  const { sqlite, env } = createD1Harness({
    SITE_URL: 'https://guild.example.org',
  });

  // Seed a mixed-case member to ensure case-insensitive MTA lowercasing still satisfies SQLite FK constraints.
  sqlite
    .prepare(
      `INSERT INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, hud_hidden, sparks_opt_out, is_ai_agent)
       VALUES ('FounderMixed', 'Mixed Case Founder', 'L2', 'revenue_led', 'photon-mountain', 0, 0, 0, 0)`
    )
    .run();

  const replyToAddress = await buildSignedReplyAddress(1, 'FounderMixed', env);
  const secretPersonalEmail = 'secret-founder-address@personal-mailbox.example';
  const rawMessageId = `<unique-mail-42@${'personal-sender-domain.example'}>`;

  const multipartMime = [
    `From: "Founder" <${secretPersonalEmail}>`,
    `To: ${replyToAddress.toLowerCase()}`,
    'Subject: Re: Welcome to Guildalf',
    `Message-ID: ${rawMessageId}`,
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="bound-s4b"',
    '',
    '--bound-s4b',
    'Content-Type: text/plain; charset="utf-8"',
    '',
    'Great kickoff! <script>alert(1)</script> Looking forward to Photon Mountain.',
    '--bound-s4b',
    'Content-Type: text/html; charset="utf-8"',
    '',
    '<p>Great kickoff! <script>alert(1)</script> Looking forward to <b>Photon Mountain</b>.</p>',
    '--bound-s4b--',
    '',
  ].join('\r\n');

  const capturedLogs: string[] = [];
  const origLog = console.log;
  const origError = console.error;
  console.log = (...args: unknown[]) => {
    capturedLogs.push(args.map((a) => String(a)).join(' '));
  };
  console.error = (...args: unknown[]) => {
    capturedLogs.push(args.map((a) => String(a)).join(' '));
  };

  try {
    // 1. Valid multipart delivery -> creates reply with stripped angle brackets/scripts.
    const delivery1 = createMockEmailMessage({
      from: secretPersonalEmail,
      to: replyToAddress.toLowerCase(),
      rawMime: multipartMime,
      headers: { 'message-id': rawMessageId },
    });
    await worker.email(delivery1.message, env, {});
    assert.deepEqual(delivery1.rejectedReasons, []);

    const repliesAfter1 = sqlite
      .prepare('SELECT id, topic_id, author_handle, body FROM replies WHERE topic_id = 1')
      .all() as Array<{ id: number; topic_id: number; author_handle: string; body: string }>;
    assert.equal(repliesAfter1.length, 1);
    assert.equal(repliesAfter1[0].author_handle, 'FounderMixed');
    assert.equal(repliesAfter1[0].body, 'Great kickoff!  Looking forward to Photon Mountain.');
    assert.ok(!repliesAfter1[0].body.includes('<'));
    assert.ok(!repliesAfter1[0].body.includes('>'));

    // 2. Retry delivery with identical Message-ID -> deduplicated, no duplicate reply!
    const deliveryRetry = createMockEmailMessage({
      from: secretPersonalEmail,
      to: replyToAddress.toLowerCase(),
      rawMime: multipartMime,
      headers: { 'message-id': rawMessageId },
    });
    await worker.email(deliveryRetry.message, env, {});
    assert.deepEqual(deliveryRetry.rejectedReasons, []);
    const repliesAfterRetry = sqlite
      .prepare('SELECT COUNT(*) AS c FROM replies WHERE topic_id = 1')
      .get() as { c: number };
    assert.equal(repliesAfterRetry.c, 1);

    // 3. HTML-only email strips HTML/scripts safely and respects MAX_EMAIL_REPLY_CHARS.
    const oversizedHtml =
      '<div>' +
      '<script>evil()</script>' +
      'A'.repeat(MAX_EMAIL_REPLY_CHARS + 500) +
      '</div>';
    const htmlOnlyMime = [
      `From: ${secretPersonalEmail}`,
      `To: ${replyToAddress}`,
      'Subject: Re: HTML Only',
      'Message-ID: <html-only-99@other.example>',
      'Content-Type: text/html; charset="utf-8"',
      '',
      oversizedHtml,
    ].join('\r\n');
    const htmlDelivery = createMockEmailMessage({
      from: secretPersonalEmail,
      to: replyToAddress,
      rawMime: htmlOnlyMime,
      headers: { 'message-id': '<html-only-99@other.example>' },
    });
    await worker.email(htmlDelivery.message, env, {});
    assert.deepEqual(htmlDelivery.rejectedReasons, []);
    const secondReply = sqlite
      .prepare('SELECT body FROM replies WHERE topic_id = 1 ORDER BY id DESC LIMIT 1')
      .get() as { body: string };
    assert.equal(secondReply.body.length, MAX_EMAIL_REPLY_CHARS);
    assert.ok(!secondReply.body.includes('evil'));

    // 4. Reject apex domain, PRC/.cn domain, forged signature, expired token, empty body, missing member, AI member, missing topic.
    const apexMsg = createMockEmailMessage({
      from: secretPersonalEmail,
      to: 'reply+1.FounderMixed.abc@example.org',
      rawMime: 'Content-Type: text/plain\r\n\r\nhello',
    });
    await worker.email(apexMsg.message, env, {});
    assert.equal(apexMsg.rejectedReasons.length, 1);

    const cnMsg = createMockEmailMessage({
      from: secretPersonalEmail,
      to: replyToAddress.replace('@guild.example.org', '@guild.example.cn'),
      rawMime: 'Content-Type: text/plain\r\n\r\nhello',
    });
    await worker.email(cnMsg.message, env, {});
    assert.equal(cnMsg.rejectedReasons.length, 1);

    const forgedMsg = createMockEmailMessage({
      from: secretPersonalEmail,
      to: replyToAddress.replace('.FounderMixed.', '.other.'),
      rawMime: 'Content-Type: text/plain\r\n\r\nhello',
    });
    await worker.email(forgedMsg.message, env, {});
    assert.equal(forgedMsg.rejectedReasons.length, 1);

    const expiredAddr = await buildSignedReplyAddress(1, 'FounderMixed', env, {
      ttlSeconds: -3600,
    });
    const expiredMsg = createMockEmailMessage({
      from: secretPersonalEmail,
      to: expiredAddr,
      rawMime: 'Content-Type: text/plain\r\n\r\nhello',
    });
    await worker.email(expiredMsg.message, env, {});
    assert.equal(expiredMsg.rejectedReasons.length, 1);

    const emptyMsg = createMockEmailMessage({
      from: secretPersonalEmail,
      to: replyToAddress,
      rawMime: 'Subject: empty\r\nContent-Type: text/plain\r\n\r\n   \r\n',
    });
    await worker.email(emptyMsg.message, env, {});
    assert.equal(emptyMsg.rejectedReasons.length, 1);

    const unknownMemberAddr = await buildSignedReplyAddress(1, 'ghost-member', env);
    const unknownMemberMsg = createMockEmailMessage({
      from: secretPersonalEmail,
      to: unknownMemberAddr,
      rawMime: 'Content-Type: text/plain\r\n\r\nhello',
    });
    await worker.email(unknownMemberMsg.message, env, {});
    assert.equal(unknownMemberMsg.rejectedReasons.length, 1);

    const aiMemberAddr = await buildSignedReplyAddress(1, 'guildalf-steward', env);
    const aiMemberMsg = createMockEmailMessage({
      from: secretPersonalEmail,
      to: aiMemberAddr,
      rawMime: 'Content-Type: text/plain\r\n\r\nhello',
    });
    await worker.email(aiMemberMsg.message, env, {});
    assert.equal(aiMemberMsg.rejectedReasons.length, 1);

    const missingTopicAddr = await buildSignedReplyAddress(999999, 'FounderMixed', env);
    const missingTopicMsg = createMockEmailMessage({
      from: secretPersonalEmail,
      to: missingTopicAddr,
      rawMime: 'Content-Type: text/plain\r\n\r\nhello',
    });
    await worker.email(missingTopicMsg.message, env, {});
    assert.equal(missingTopicMsg.rejectedReasons.length, 1);

    const autoReplied = createMockEmailMessage({
      from: secretPersonalEmail,
      to: replyToAddress,
      headers: { 'auto-submitted': 'auto-replied' },
      rawMime: 'Content-Type: text/plain\r\n\r\nOut of office',
    });
    const autoOutcome = await handleInboundEmail(autoReplied.message, env);
    assert.equal(autoOutcome.ok, false);
    assert.equal(autoReplied.rejectedReasons.length, 1);

    const prcSender = createMockEmailMessage({
      from: 'user@mail.deepseek.com',
      to: replyToAddress,
      rawMime: 'Content-Type: text/plain\r\n\r\nhello',
    });
    await worker.email(prcSender.message, env, {});
    assert.equal(prcSender.rejectedReasons.length, 1);

    const oversizedEmail = createMockEmailMessage({
      from: secretPersonalEmail,
      to: replyToAddress,
      rawMime: 'Content-Type: text/plain\r\n\r\nhello',
      rawSizeOverride: 3 * 1024 * 1024,
    });
    await worker.email(oversizedEmail.message, env, {});
    assert.equal(oversizedEmail.rejectedReasons.length, 1);

    // Fallback dedup without Message-ID header prevents duplicate replies on retry.
    const noMsgIdMime = [
      `From: ${secretPersonalEmail}`,
      `To: ${replyToAddress}`,
      'Date: Sat, 12 Dec 2026 04:00:00 +0000',
      'Subject: Re: No MsgId',
      'Content-Type: text/plain; charset="utf-8"',
      '',
      'Idempotent reply without message-id header.',
    ].join('\r\n');
    const noId1 = createMockEmailMessage({
      from: secretPersonalEmail,
      to: replyToAddress,
      rawMime: noMsgIdMime,
    });
    const noId2 = createMockEmailMessage({
      from: secretPersonalEmail,
      to: replyToAddress,
      rawMime: noMsgIdMime,
    });
    const noIdOut1 = await handleInboundEmail(noId1.message, env);
    const noIdOut2 = await handleInboundEmail(noId2.message, env);
    assert.equal(noIdOut1.ok, true);
    assert.equal(noIdOut1.ok && noIdOut1.status, 'posted');
    assert.equal(noIdOut2.ok, true);
    assert.equal(noIdOut2.ok && noIdOut2.status, 'duplicate');
    const finalReplyCount = sqlite
      .prepare('SELECT COUNT(*) AS c FROM replies WHERE topic_id = 1')
      .get() as { c: number };
    assert.equal(finalReplyCount.c, 3);

    // 5. ZERO PII check across every relevant D1 table and all console logs.
    const allRepliesJson = JSON.stringify(sqlite.prepare('SELECT * FROM replies').all());
    const allTopicsJson = JSON.stringify(sqlite.prepare('SELECT * FROM topics').all());
    const allMembersJson = JSON.stringify(sqlite.prepare('SELECT * FROM members').all());
    const allSparksJson = JSON.stringify(sqlite.prepare('SELECT * FROM spark_events').all());
    const allDedupJson = JSON.stringify(
      sqlite.prepare('SELECT * FROM inbound_email_deliveries').all()
    );
    const allLogs = capturedLogs.join('\n');

    for (const surface of [
      allRepliesJson,
      allTopicsJson,
      allMembersJson,
      allSparksJson,
      allDedupJson,
      allLogs,
    ]) {
      assert.equal(surface.includes(secretPersonalEmail), false);
      assert.equal(surface.includes('personal-mailbox.example'), false);
      assert.equal(surface.includes('personal-sender-domain.example'), false);
      assert.equal(surface.includes('unique-mail-42'), false);
    }

    // Confirm extractSafeReplyPlainText strips HTML tags and residual broken angle brackets safely.
    const sanitizedResidual = extractSafeReplyPlainText({
      text: 'Hello <svg onload=alert(1)> and broken <script tag',
    });
    assert.ok(!sanitizedResidual.includes('<'));
    assert.ok(!sanitizedResidual.includes('>'));
    assert.equal(sanitizedResidual, 'Hello  and broken script tag');
  } finally {
    console.log = origLog;
    console.error = origError;
  }
});

test('extractSafeReplyPlainText strips signatures, quoted headers, HTML containers, and inline emails', () => {
  // RFC 3676 "-- " and stripped "--" signatures.
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'Sounds good, see you Thursday.',
        '',
        '-- ',
        'Jane Founder',
        'jane.founder@personal-mailbox.example',
        '(303) 555-0199',
      ].join('\n'),
    }),
    'Sounds good, see you Thursday.'
  );
  assert.equal(
    extractSafeReplyPlainText({
      text: 'Count me in!\n--\nAlex Builder\nalex@personal-mailbox.example',
    }),
    'Count me in!'
  );

  // Un-delimited sign-off + contact tail.
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'We can share the prototype notes tomorrow.',
        '',
        'Best regards,',
        'Jane Founder',
        'CEO, Rocky Labs',
        'jane.founder@personal-mailbox.example',
        '(303) 555-0199',
      ].join('\n'),
    }),
    'We can share the prototype notes tomorrow.'
  );

  // Un-delimited blank-line-separated contact lines strip email & phone without deleting preceding lines.
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'Shipping the fix this afternoon.',
        '',
        'Jane Founder',
        'CEO, Rocky Labs',
        'jane.founder@personal-mailbox.example',
        '(303) 555-0199',
      ].join('\n'),
    }),
    'Shipping the fix this afternoon.\n\nJane Founder\nCEO, Rocky Labs'
  );

  // Mobile footers.
  assert.equal(
    extractSafeReplyPlainText({
      text: 'On my way!\n\nSent from my iPhone\njane.founder@personal-mailbox.example',
    }),
    'On my way!'
  );
  assert.equal(
    extractSafeReplyPlainText({
      text: 'Ack.\n\nGet Outlook for iOS\njane.founder@personal-mailbox.example',
    }),
    'Ack.'
  );

  // Single-line and 2-line wrapped Gmail attribution + quoted lines.
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'Great update!',
        '',
        'On Mon, Dec 28, 2026 at 9:15 AM jane.founder@personal-mailbox.example wrote:',
        '> Earlier message with quoted@quoted-sender.example',
      ].join('\n'),
    }),
    'Great update!'
  );
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'Agreed on the timeline.',
        '',
        'On Mon, Dec 28, 2026 at 9:15 AM Jane Founder',
        '<jane.founder@personal-mailbox.example> wrote:',
        '> Follow-up context',
      ].join('\n'),
    }),
    'Agreed on the timeline.'
  );

  // Outlook divider and quoted header blocks (including leaked reply+ signed token).
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'Looping back with numbers.',
        '',
        '-----Original Message-----',
        'From: Jane Founder <jane.founder@personal-mailbox.example>',
        'Sent: Monday, December 28, 2026 9:10 AM',
        'To: reply+1.FounderMixed.abc123_0123456789abcdef01234567@guild.example.org',
        'Subject: Re: Welcome',
      ].join('\n'),
    }),
    'Looping back with numbers.'
  );
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'Thanks for flagging.',
        '',
        'From: Quoted Sender <quoted@quoted-sender.example>',
        'Date: Mon, Dec 28, 2026',
        'To: reply+1.FounderMixed.abc123_0123456789abcdef01234567@guild.example.org',
        'Subject: Re: Thread',
      ].join('\n'),
    }),
    'Thanks for flagging.'
  );

  // Confidentiality notice footer.
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'Ready for review.',
        '',
        'Confidentiality Notice: This email is intended only for the recipient.',
        'Contact privacy@personal-mailbox.example if received in error.',
      ].join('\n'),
    }),
    'Ready for review.'
  );

  // HTML-only containers: gmail_signature, gmail_quote, nested blockquote, mailto, entity-encoded &#64;.
  assert.equal(
    extractSafeReplyPlainText({
      html: [
        '<p>Here is my HTML reply.</p>',
        '<div class="gmail_signature" data-smartmail="gmail_signature">',
        'Jane Founder | <a href="mailto:jane.founder@personal-mailbox.example">email</a>',
        '</div>',
        '<div class="gmail_quote"><div class="gmail_attr">On Mon wrote:</div>',
        '<blockquote><div>Nested quote from quoted@quoted-sender.example</div></blockquote>',
        '</div>',
      ].join(''),
    }),
    'Here is my HTML reply.'
  );
  assert.equal(
    extractSafeReplyPlainText({
      html: '<p>Ping &lt;jane.founder&#64;personal-mailbox.example&gt; about the demo.</p>',
    }),
    'Ping [email redacted] about the demo.'
  );
  // Padded numeric, &commat;, and &period; entity obfuscation cannot bypass email redaction.
  assert.equal(
    extractSafeReplyPlainText({
      html: '<p>Reach jane&#064;personal-mailbox&#46;example or alt&commat;personal-mailbox&period;example or x&#x0040;personal-mailbox&#x2e;example.</p>',
    }),
    'Reach [email redacted] or [email redacted] or [email redacted].'
  );
  // HTML comment spoofed closer, '>' in quoted attribute, and <pre class="moz-signature">.
  assert.equal(
    extractSafeReplyPlainText({
      html: [
        '<p>Clean body before signature.</p>',
        '<div title="a > b" class="gmail_signature"><!-- </div> -->jane.founder@personal-mailbox.example</div>',
        '<pre class="moz-signature">Jane | moz@personal-mailbox.example</pre>',
        '<section class="gmail_quote"><span class="gmail_attr">On Mon, Dec 28 wrote:</span>quoted@quoted-sender.example</section>',
      ].join(''),
    }),
    'Clean body before signature.'
  );
  // Preserve legitimate prose that happens to mention "On ...", "wrote:", "From: @handle", or "M:".
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'On Monday we shipped the feature.',
        'Everyone wrote:',
        'From: @alice-co we learned a helpful tip.',
        'M: meeting moved to Friday',
      ].join('\n'),
    }),
    [
      'On Monday we shipped the feature.',
      'Everyone wrote:',
      'From: @alice-co we learned a helpful tip.',
      'M: meeting moved to Friday',
    ].join('\n')
  );
  // Single-letter contact prefixes with contact-shaped values are still stripped.
  assert.equal(
    extractSafeReplyPlainText({
      text: ['See you soon.', '', 'Thanks,', 'Jane', 'M: (303) 555-0199'].join('\n'),
    }),
    'See you soon.'
  );

  // Devin Review regressions: inline answers after single-line and wrapped attributions.
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'Answers inline below:',
        '',
        'On Mon, Dec 28, 2026 at 9:15 AM quoted@quoted-sender.example wrote:',
        '> Does Friday work for the demo?',
        'Yes, Friday works.',
        '> Who will share the deck?',
        'I will share it.',
      ].join('\n'),
    }),
    'Answers inline below:\n\nYes, Friday works.\nI will share it.'
  );
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'Answers inline below:',
        '',
        'On Mon, Dec 28, 2026 at 9:15 AM Jane Founder',
        '<quoted@quoted-sender.example> wrote:',
        '> Can we confirm the venue?',
        'Confirmed for Boulder.',
      ].join('\n'),
    }),
    'Answers inline below:\n\nConfirmed for Boulder.'
  );

  // Devin Review regression: ordinary From:/To: itinerary labels in prose are preserved.
  assert.equal(
    extractSafeReplyPlainText({
      text: ['Travel plan:', 'From: Denver', 'To: Boston', 'Leave after 10 a.m.'].join('\n'),
    }),
    ['Travel plan:', 'From: Denver', 'To: Boston', 'Leave after 10 a.m.'].join('\n')
  );

  // Devin Review regression: opening "Thanks!" followed by prose containing an email is preserved (redacted).
  assert.equal(
    extractSafeReplyPlainText({
      text: 'Thanks!\n\nPlease send the slides to events@example.org after the meeting.',
    }),
    'Thanks!\n\nPlease send the slides to [email redacted] after the meeting.'
  );

  // Devin Review regression: short closing instruction directly above un-delimited contact fields is preserved.
  assert.equal(
    extractSafeReplyPlainText({
      text: [
        'Please update the event page.',
        '',
        'Move the event to Friday',
        'Jane Founder',
        'Phone: 303-555-0199',
      ].join('\n'),
    }),
    'Please update the event page.\n\nMove the event to Friday\nJane Founder'
  );

  // Defense-in-depth inline email redaction preserves @mentions and package@version tokens.
  assert.equal(
    extractSafeReplyPlainText({
      text: 'Cc @alice-co using postal-mime@4.2.1; write to direct@personal-mailbox.example for details.',
    }),
    'Cc @alice-co using postal-mime@4.2.1; write to [email redacted] for details.'
  );

  // Signature-only, quote-only, and email-only bodies become empty.
  assert.equal(
    extractSafeReplyPlainText({
      text: '-- \nJane Founder\njane.founder@personal-mailbox.example',
    }),
    ''
  );
  assert.equal(
    extractSafeReplyPlainText({
      text: 'On Mon, Dec 28, 2026 at 9:15 AM Jane wrote:\n> previous text',
    }),
    ''
  );
  assert.equal(
    extractSafeReplyPlainText({
      text: 'jane.founder@personal-mailbox.example',
    }),
    ''
  );

  // Length cap remains strictly enforced.
  const longText = 'B'.repeat(MAX_EMAIL_REPLY_CHARS + 400);
  assert.equal(extractSafeReplyPlainText({ text: longText }).length, MAX_EMAIL_REPLY_CHARS);
});

test('worker.email prevents signature and quoted-header PII leakage in D1 storage, rendered topic HTML, and logs', async () => {
  const { sqlite, env } = createD1Harness({
    SITE_URL: 'https://guild.example.org',
  });

  sqlite
    .prepare(
      `INSERT INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, hud_hidden, sparks_opt_out, is_ai_agent)
       VALUES ('FounderMixed', 'Mixed Case Founder', 'L2', 'revenue_led', 'photon-mountain', 0, 0, 0, 0)`
    )
    .run();

  const replyToAddress = await buildSignedReplyAddress(1, 'FounderMixed', env);
  const senderEmail = 'jane.founder@personal-mailbox.example';
  const quotedEmail = 'quoted.sender@quoted-sender.example';
  const sigPhone = '(303) 555-0199';

  const capturedLogs: string[] = [];
  const origLog = console.log;
  const origError = console.error;
  console.log = (...args: unknown[]) => {
    capturedLogs.push(args.map((a) => String(a)).join(' '));
  };
  console.error = (...args: unknown[]) => {
    capturedLogs.push(args.map((a) => String(a)).join(' '));
  };

  try {
    // 1. Multipart MIME with plain-text signature + quoted header and HTML gmail_signature/gmail_quote/mailto.
    const multipartMime = [
      `From: "Jane Founder" <${senderEmail}>`,
      `To: ${replyToAddress}`,
      'Subject: Re: Welcome',
      'Message-ID: <sig-privacy-1@personal-mailbox.example>',
      'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="sig-bound"',
      '',
      '--sig-bound',
      'Content-Type: text/plain; charset="utf-8"',
      '',
      'Multipart clean reply body.',
      '',
      '-- ',
      'Jane Founder',
      senderEmail,
      sigPhone,
      '',
      `On Mon, Dec 28, 2026 at 9:15 AM ${quotedEmail} wrote:`,
      `> Quoted reply sent to ${replyToAddress}`,
      '--sig-bound',
      'Content-Type: text/html; charset="utf-8"',
      '',
      `<p>Multipart clean reply body.</p><div class="gmail_signature"><a href="mailto:${senderEmail}">${senderEmail}</a> ${sigPhone}</div><div class="gmail_quote"><blockquote>${quotedEmail}</blockquote></div>`,
      '--sig-bound--',
      '',
    ].join('\r\n');
    const d1 = createMockEmailMessage({
      from: senderEmail,
      to: replyToAddress,
      rawMime: multipartMime,
      headers: { 'message-id': '<sig-privacy-1@personal-mailbox.example>' },
    });
    await worker.email(d1.message, env, {});
    assert.deepEqual(d1.rejectedReasons, []);

    // 2. Plain-text MIME with Outlook From/Sent/To/Subject headers leaking sender email and replyToAddress.
    const outlookMime = [
      `From: ${senderEmail}`,
      `To: ${replyToAddress}`,
      'Subject: Re: Welcome',
      'Message-ID: <sig-privacy-2@personal-mailbox.example>',
      'Content-Type: text/plain; charset="utf-8"',
      '',
      'Outlook clean reply body.',
      '',
      `From: Quoted Sender <${quotedEmail}>`,
      'Sent: Monday, December 28, 2026 9:00 AM',
      `To: ${replyToAddress}`,
      'Subject: Re: Welcome',
    ].join('\r\n');
    const d2 = createMockEmailMessage({
      from: senderEmail,
      to: replyToAddress,
      rawMime: outlookMime,
      headers: { 'message-id': '<sig-privacy-2@personal-mailbox.example>' },
    });
    await worker.email(d2.message, env, {});
    assert.deepEqual(d2.rejectedReasons, []);

    // 3. Plain-text MIME with un-delimited Best, signature block.
    const undelimitedMime = [
      `From: ${senderEmail}`,
      `To: ${replyToAddress}`,
      'Subject: Re: Welcome',
      'Message-ID: <sig-privacy-3@personal-mailbox.example>',
      'Content-Type: text/plain; charset="utf-8"',
      '',
      'Undelimited clean reply body.',
      '',
      'Best,',
      'Jane Founder',
      senderEmail,
      sigPhone,
    ].join('\r\n');
    const d3 = createMockEmailMessage({
      from: senderEmail,
      to: replyToAddress,
      rawMime: undelimitedMime,
      headers: { 'message-id': '<sig-privacy-3@personal-mailbox.example>' },
    });
    await worker.email(d3.message, env, {});
    assert.deepEqual(d3.rejectedReasons, []);

    // 4. HTML-only MIME with gmail_signature and entity-encoded &#64; personal email.
    const htmlOnlyMime = [
      `From: ${senderEmail}`,
      `To: ${replyToAddress}`,
      'Subject: Re: Welcome',
      'Message-ID: <sig-privacy-4@personal-mailbox.example>',
      'Content-Type: text/html; charset="utf-8"',
      '',
      '<p>HTML clean reply body.</p><div class="gmail_signature">jane.founder&#64;personal-mailbox.example</div>',
    ].join('\r\n');
    const d4 = createMockEmailMessage({
      from: senderEmail,
      to: replyToAddress,
      rawMime: htmlOnlyMime,
      headers: { 'message-id': '<sig-privacy-4@personal-mailbox.example>' },
    });
    await worker.email(d4.message, env, {});
    assert.deepEqual(d4.rejectedReasons, []);

    // 5. Signature-only MIME is rejected as empty and not stored.
    const sigOnlyMime = [
      `From: ${senderEmail}`,
      `To: ${replyToAddress}`,
      'Subject: Re: Welcome',
      'Message-ID: <sig-privacy-5@personal-mailbox.example>',
      'Content-Type: text/plain; charset="utf-8"',
      '',
      '-- ',
      'Jane',
      senderEmail,
    ].join('\r\n');
    const d5 = createMockEmailMessage({
      from: senderEmail,
      to: replyToAddress,
      rawMime: sigOnlyMime,
      headers: { 'message-id': '<sig-privacy-5@personal-mailbox.example>' },
    });
    await worker.email(d5.message, env, {});
    assert.equal(d5.rejectedReasons.length, 1);

    // Fetch public rendered HTML topic page.
    const topicRes = await handleRequest(new Request(`${ORIGIN}/topics/1`), env);
    assert.equal(topicRes.status, 200);
    const topicHtml = await topicRes.text();

    const repliesRows = sqlite.prepare('SELECT id, body FROM replies WHERE topic_id = 1 ORDER BY id ASC').all() as Array<{
      id: number;
      body: string;
    }>;
    assert.equal(repliesRows.length, 4);

    for (const expectedBody of [
      'Multipart clean reply body.',
      'Outlook clean reply body.',
      'Undelimited clean reply body.',
      'HTML clean reply body.',
    ]) {
      assert.ok(topicHtml.includes(expectedBody), `Expected rendered HTML to include: ${expectedBody}`);
    }

    const repliesJson = JSON.stringify(repliesRows);
    const dedupJson = JSON.stringify(sqlite.prepare('SELECT * FROM inbound_email_deliveries').all());
    const allLogs = capturedLogs.join('\n');

    const forbiddenValues = [
      senderEmail,
      quotedEmail,
      'personal-mailbox.example',
      'quoted-sender.example',
      sigPhone,
      'reply+1.',
    ];
    for (const surface of [repliesJson, dedupJson, topicHtml, allLogs]) {
      for (const secret of forbiddenValues) {
        assert.equal(surface.includes(secret), false, `Found leaked value "${secret}"`);
      }
    }
  } finally {
    console.log = origLog;
    console.error = origError;
  }
});
