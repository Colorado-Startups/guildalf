// SPDX-License-Identifier: Apache-2.0
// Unit tests for Guildalf Free Linux Desktop frontend, CSP hygiene, ZIP CRC32, Wax Seal, and Rust manifest guards.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { auditDistHygiene, prepareBundle } from '../prepare-bundle.mjs';

const LINUX_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const readText = (rel: string): string => readFileSync(join(LINUX_ROOT, rel), 'utf8');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'target' || entry.name === 'gen') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function parseZipEntries(zip: Uint8Array): Map<string, { crc32: number; data: Uint8Array }> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const dec = new TextDecoder();
  const entries = new Map<string, { crc32: number; data: Uint8Array }>();

  let pos = 0;
  while (pos + 4 <= zip.length) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x04034b50) break;
    const method = view.getUint16(pos + 8, true);
    assert.equal(method, 0, 'Expected STORED ZIP entry');
    const crc = view.getUint32(pos + 14, true);
    const compSize = view.getUint32(pos + 18, true);
    const uncompSize = view.getUint32(pos + 22, true);
    assert.equal(compSize, uncompSize);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const nameStart = pos + 30;
    const name = dec.decode(zip.subarray(nameStart, nameStart + nameLen));
    const dataStart = nameStart + nameLen + extraLen;
    const data = zip.subarray(dataStart, dataStart + compSize);
    entries.set(name, { crc32: crc, data });
    pos = dataStart + compSize;
  }

  let eocdOffset = -1;
  for (let i = zip.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, 'Missing ZIP End of Central Directory');
  const cdCount = view.getUint16(eocdOffset + 10, true);
  assert.equal(cdCount, entries.size);
  return entries;
}

test('prepare-bundle builds dist cleanly with Brand Navy #001970 and strict CSP hygiene', () => {
  const tmpDist = mkdtempSync(join(tmpdir(), 'guildalf-linux-dist-'));
  try {
    const built = prepareBundle({ distDir: tmpDist });
    assert.ok(built.files.includes('index.html'));
    assert.ok(built.files.includes('approve.html'));
    assert.ok(built.files.includes('app.js'));
    assert.ok(built.files.includes('approve.js'));
    assert.deepEqual(auditDistHygiene(tmpDist), []);

    // Verify committed desktop-linux/dist/ matches freshly built bundle with zero extra files.
    assert.deepEqual(auditDistHygiene(join(LINUX_ROOT, 'dist')), []);
    const committedDistFiles = readdirSync(join(LINUX_ROOT, 'dist')).sort();
    assert.deepEqual(committedDistFiles, [...built.files].sort());
    for (const file of built.files) {
      const content = readFileSync(join(LINUX_ROOT, 'dist', file), 'utf8');
      assert.equal(
        content,
        readFileSync(join(tmpDist, file), 'utf8'),
        `desktop-linux/dist/${file} is stale; re-run node desktop-linux/prepare-bundle.mjs`
      );
      assert.ok(!/\/Users\/|\/home\/|sourceURL=\//i.test(content), `Path leak in dist/${file}`);
    }

    const css = readText('dist/styles.css').toLowerCase();
    assert.ok(css.includes('#001970'), 'Brand Navy #001970 must be defined in styles.css');

    for (const htmlFile of ['dist/index.html', 'dist/approve.html']) {
      const html = readText(htmlFile);
      assert.ok(!/\sstyle\s*=/i.test(html), `${htmlFile} must not contain inline style=`);
      assert.ok(!/\sonclick\s*=/i.test(html), `${htmlFile} must not contain onclick=`);
    }
  } finally {
    rmSync(tmpDist, { recursive: true, force: true });
  }
});

test('13-surface MCP ZIP generator emits valid CRC32 entries, M365 PNGs, and blocks PRC hosts', async () => {
  const { buildGuildConfigEntries, buildMcpBundleZip, crc32, SURFACE_IDS, validateMcpUrl } = await import(
    pathToFileURL(join(LINUX_ROOT, 'dist/mcp-zip.js')).href
  );

  assert.equal(SURFACE_IDS.length, 13);
  assert.throws(() => validateMcpUrl('https://api.deepseek.com/mcp'));
  assert.throws(() => validateMcpUrl('https://evil.cn/mcp'));
  assert.throws(() => validateMcpUrl('http://remote.example.org/mcp'));
  assert.doesNotThrow(() => validateMcpUrl('http://127.0.0.1:8787/mcp'));

  const zipBytes = buildMcpBundleZip({
    communityName: 'Colorado Founders',
    mcpUrl: 'https://community.coloradostartups.org/mcp',
    forumMode: 'cloudflare',
    repoUrl: 'https://github.com/Colorado-Startups/guildalf',
  });
  const parsed = parseZipEntries(zipBytes);
  assert.ok(parsed.has('README.md'));
  for (const surface of SURFACE_IDS) {
    const hasSurface = Array.from(parsed.keys()).some((k) => k.startsWith(`${surface}/`));
    assert.ok(hasSurface, `Missing surface directory in ZIP: ${surface}/`);
  }
  for (const [name, entry] of parsed.entries()) {
    assert.equal(entry.crc32, crc32(entry.data), `CRC32 mismatch on ZIP entry ${name}`);
  }

  const m365Manifest = JSON.parse(
    new TextDecoder().decode(parsed.get('m365-copilot/m365-copilot-manifest.json')!.data)
  );
  assert.equal(m365Manifest.manifestVersion, '1.30');
  assert.equal(typeof m365Manifest.description?.short, 'string');
  assert.equal(typeof m365Manifest.description?.full, 'string');
  assert.equal(m365Manifest.developer?.name, 'Colorado Startups');
  assert.deepEqual(m365Manifest.icons, { color: 'color.png', outline: 'outline.png' });

  const assertValidPng = (entryName: string, w: number, h: number, rgba: readonly [number, number, number, number]) => {
    const pngBytes = parsed.get(entryName)?.data;
    assert.ok(pngBytes, `Missing ${entryName}`);
    const buf = Buffer.from(pngBytes);
    assert.equal(buf.readUInt32BE(0), 0x89504e47);
    assert.equal(buf.readUInt32BE(16), w);
    assert.equal(buf.readUInt32BE(20), h);
    assert.equal(buf[24], 8);
    assert.equal(buf[25], 6);
    const idatLen = buf.readUInt32BE(33);
    assert.equal(buf.subarray(37, 41).toString('ascii'), 'IDAT');
    const inflated = inflateSync(buf.subarray(41, 41 + idatLen));
    assert.equal(inflated.length, h * (1 + w * 4));
    assert.equal(inflated[0], 0);
    assert.deepEqual([inflated[1], inflated[2], inflated[3], inflated[4]], [...rgba]);
  };
  assertValidPng('m365-copilot/color.png', 192, 192, [0, 25, 112, 255]);
  assertValidPng('m365-copilot/outline.png', 32, 32, [255, 255, 255, 255]);

  const cfgEntries = buildGuildConfigEntries({
    scriptName: 'co-guild',
    d1Name: 'custom_founders_db',
    communityName: 'Colorado Founders',
    workersUrl: 'https://co-guild.example.workers.dev/',
    d1DatabaseId: 'd1-uuid-99',
    r2Bucket: 'guild-media',
    forumMode: 'hybrid_discourse',
  });
  assert.ok(cfgEntries['guild.config.yaml'].includes('primary_domain: "co-guild.example.workers.dev"'));
  assert.ok(cfgEntries['guild.config.yaml'].includes('discourse-bridge'));
  const wrangler = JSON.parse(cfgEntries['wrangler.jsonc']);
  assert.equal(wrangler.name, 'co-guild');
  assert.equal(wrangler.d1_databases[0].database_name, 'custom_founders_db');
  assert.equal(wrangler.d1_databases[0].database_id, 'd1-uuid-99');
  assert.equal(wrangler.r2_buckets[0].bucket_name, 'guild-media');
});

test('5-quest 800 XP state machine strips secrets and enforces prerequisites', async () => {
  const { completeQuest, createQuestState, resetQuest, summarizeProgress } = await import(
    pathToFileURL(join(LINUX_ROOT, 'dist/quests.js')).href
  );

  let state = createQuestState('Colorado Founders');
  assert.equal(summarizeProgress(state).rank.code, 'L0');
  assert.throws(() =>
    completeQuest(state, 'Q2', { githubOrg: 'Colorado-Startups', repoName: 'my-guild', branch: 'main' })
  );

  state = completeQuest(state, 'Q1', {
    mcpMode: 'remote_https',
    mcpUrl: 'https://community.coloradostartups.org/mcp',
    configuredClients: ['claude', 'antigravity'],
    apiToken: 'must-strip',
  });
  assert.equal(state.completed.Q1?.summary.apiToken, undefined);
  assert.equal(summarizeProgress(state).earnedXp, 150);
  assert.equal(summarizeProgress(state).rank.code, 'L1');

  state = completeQuest(state, 'Q2', { githubOrg: 'Colorado-Startups', repoName: 'my-guild', branch: 'main' });
  state = completeQuest(state, 'Q3', {
    cloudflareAccountId: '0123456789abcdef0123456789abcdef',
    d1DatabaseId: 'db-uuid-1',
    scriptName: 'co-guild',
    d1Name: 'custom_founders_db',
    hostname: 'community.coloradostartups.org',
    workerUrl: 'https://community.coloradostartups.org',
  });
  assert.equal(state.completed.Q3?.summary.scriptName, 'co-guild');
  assert.equal(state.completed.Q3?.summary.d1Name, 'custom_founders_db');
  for (const badInt of [Number.NaN, Number.POSITIVE_INFINITY, 15.5]) {
    assert.throws(() =>
      completeQuest(state, 'Q4', {
        tiersCount: 6,
        karmaWindowDays: badInt,
        peerKudosDailyCap: 3,
        privateDollarsHidden: true,
        forumMode: 'cloudflare',
        trophiesEnabled: true,
      })
    );
    assert.throws(() =>
      completeQuest(state, 'Q4', {
        tiersCount: 6,
        karmaWindowDays: 30,
        peerKudosDailyCap: badInt,
        privateDollarsHidden: true,
        forumMode: 'cloudflare',
        trophiesEnabled: true,
      })
    );
  }
  state = completeQuest(state, 'Q4', {
    tiersCount: 6,
    karmaWindowDays: 30,
    peerKudosDailyCap: 3,
    privateDollarsHidden: true,
    forumMode: 'cloudflare',
    trophiesEnabled: true,
  });
  state = completeQuest(state, 'Q5', {
    enabledAdventures: ['first-ascent', 'summit-raids'],
    mcpUrl: 'https://community.coloradostartups.org/mcp',
  });

  const summary = summarizeProgress(state);
  assert.equal(summary.earnedXp, 800);
  assert.equal(summary.totalXp, 800);
  assert.equal(summary.rank.code, 'L5');
  assert.equal(summary.rank.name, '14er');
  assert.equal(summary.finished, true);

  state = resetQuest(state, 'Q3');
  assert.equal(summarizeProgress(state).earnedXp, 300);
  assert.equal(summarizeProgress(state).rank.code, 'L2');
});

test('Wax Seal digest helper verifies matching SHA-256 and blocks tampering', async () => {
  const { sha256Hex, verifyApprovalEnvelope } = await import(
    pathToFileURL(join(LINUX_ROOT, 'dist/approve.js')).href
  );
  const payload = 'Deploy Guildalf Worker: my-guild\nD1 Database: guildalf-db';
  const digest = await sha256Hex(payload);
  assert.equal(digest.length, 64);

  const ok = await verifyApprovalEnvelope({ payload, digest_sha256: digest });
  assert.equal(ok.ok, true);
  assert.equal(ok.computedSha256, digest);

  const tampered = await verifyApprovalEnvelope({ payload: `${payload}\nEXTRA`, digest_sha256: digest });
  assert.equal(tampered.ok, false);

  const badDigest = await verifyApprovalEnvelope({ payload, digest_sha256: 'not-hex' });
  assert.equal(badDigest.ok, false);
});

test('app helpers format structured Tauri ConnectError objects and preserve deployed /mcp URL across reopen', async () => {
  const { formatInvokeError, resolveHydratedMcpUrl, resolveQ3CompletionInputs } = await import(
    pathToFileURL(join(LINUX_ROOT, 'dist/app.js')).href
  );
  const { completeQuest, createQuestState } = await import(
    pathToFileURL(join(LINUX_ROOT, 'dist/quests.js')).href
  );

  assert.equal(
    formatInvokeError({ kind: 'not-configured', detail: 'OAuth client ID awaits registration.' }),
    'not-configured: OAuth client ID awaits registration.'
  );
  assert.equal(
    formatInvokeError({ kind: 'denied' }),
    'Cloudflare sign-in was cancelled on the consent screen'
  );
  assert.ok(!formatInvokeError({ custom: 1 }).includes('[object Object]'));

  assert.throws(() =>
    resolveQ3CompletionInputs({
      cloudflareAccountId: 'bad',
      d1DatabaseId: 'db-1',
      workerUrl: 'https://my-guild.workers.dev',
    })
  );
  assert.throws(() =>
    resolveQ3CompletionInputs({
      cloudflareAccountId: '0123456789abcdef0123456789abcdef',
      d1DatabaseId: '',
      workerUrl: 'https://my-guild.workers.dev',
    })
  );
  const ok = resolveQ3CompletionInputs({
    cloudflareAccountId: '0123456789abcdef0123456789abcdef',
    d1DatabaseId: 'db-uuid-1',
    scriptName: 'My-Guild',
    d1Name: 'Custom_Founders_DB',
    workerUrl: 'https://my-guild.workers.dev/',
    r2Bucket: 'guild-media',
  });
  assert.equal(ok.scriptName, 'my-guild');
  assert.equal(ok.d1Name, 'custom_founders_db');
  assert.equal(ok.hostname, 'my-guild.workers.dev');
  assert.equal(ok.workerUrl, 'https://my-guild.workers.dev');

  // Reopen hydration between Q3 & Q5 uses deployed Q3 worker URL over default Q1 URL.
  let s = createQuestState('Colorado Founders');
  s = completeQuest(s, 'Q1', {
    mcpMode: 'remote_https',
    mcpUrl: 'https://community.coloradostartups.org/mcp',
    configuredClients: ['claude'],
  });
  s = completeQuest(s, 'Q2', { githubOrg: 'Colorado-Startups', repoName: 'co-guild', branch: 'main' });
  s = completeQuest(s, 'Q3', {
    cloudflareAccountId: '0123456789abcdef0123456789abcdef',
    d1DatabaseId: 'db-uuid-1',
    scriptName: 'co-guild',
    d1Name: 'guild_db',
    hostname: 'co-guild.example.workers.dev',
    workerUrl: 'https://co-guild.example.workers.dev',
  });
  assert.equal(resolveHydratedMcpUrl(s), 'https://co-guild.example.workers.dev/mcp');

  // If Q1 targeted a non-default live custom host and user did not deploy via cfDeployBtn, keep Q1 host.
  let sCustom = createQuestState('Colorado Founders');
  sCustom = completeQuest(sCustom, 'Q1', {
    mcpMode: 'remote_https',
    mcpUrl: 'https://custom.example.org/mcp',
    configuredClients: ['claude'],
  });
  sCustom = completeQuest(sCustom, 'Q2', { githubOrg: 'Colorado-Startups', repoName: 'co-guild', branch: 'main' });
  sCustom = completeQuest(sCustom, 'Q3', {
    cloudflareAccountId: '0123456789abcdef0123456789abcdef',
    d1DatabaseId: 'db-uuid-1',
    hostname: 'co-guild.example.workers.dev',
    workerUrl: 'https://co-guild.example.workers.dev',
  });
  assert.equal(resolveHydratedMcpUrl(sCustom), 'https://custom.example.org/mcp');

  // Explicit deployedMcpUrl from cfDeployBtn or Q5 final URL takes priority.
  assert.equal(
    resolveHydratedMcpUrl({ ...sCustom, deployedMcpUrl: 'https://deployed.example.workers.dev/mcp' }),
    'https://deployed.example.workers.dev/mcp'
  );
  sCustom = completeQuest(sCustom, 'Q4', {
    tiersCount: 6,
    karmaWindowDays: 30,
    peerKudosDailyCap: 3,
    privateDollarsHidden: true,
    forumMode: 'cloudflare',
    trophiesEnabled: true,
  });
  sCustom = completeQuest(sCustom, 'Q5', {
    enabledAdventures: ['first-ascent'],
    mcpUrl: 'https://final.example.org/mcp',
  });
  assert.equal(resolveHydratedMcpUrl(sCustom), 'https://final.example.org/mcp');
});

test('Tauri Linux manifests, capabilities, icon RGBA, and public-repo content rules hold', () => {
  const tauriConf = JSON.parse(readText('src-tauri/tauri.conf.json'));
  assert.equal(tauriConf.identifier, 'org.coloradostartups.guildalf');
  assert.equal(tauriConf.version, '1.0.0');
  assert.equal(tauriConf.build.beforeBuildCommand, 'node prepare-bundle.mjs');
  assert.equal(tauriConf.build.frontendDist, '../dist');
  assert.deepEqual(tauriConf.bundle.targets, ['appimage', 'deb']);
  assert.match(tauriConf.app.security.csp, /tauri: http:\/\/tauri\.localhost/);
  assert.match(tauriConf.app.security.csp, /script-src 'self'/);

  const cargoToml = readText('src-tauri/Cargo.toml');
  assert.match(cargoToml, /name = "guildalf-desktop"/);
  assert.match(cargoToml, /license = "Apache-2\.0"/);
  assert.match(cargoToml, /edition = "2024"/);
  const cargoLock = readText('src-tauri/Cargo.lock');
  assert.match(cargoLock, /name = "guildalf-desktop"/);

  const defCap = JSON.parse(readText('src-tauri/capabilities/default.json'));
  assert.ok(!defCap.permissions.includes('core:webview:allow-create-webview-window'));
  assert.ok(!defCap.permissions.includes('core:window:allow-destroy'));

  const approveCap = JSON.parse(readText('src-tauri/capabilities/approve.json'));
  assert.deepEqual(approveCap.windows, ['approve-*']);
  assert.deepEqual(approveCap.permissions.sort(), [
    'allow-approve-answer',
    'allow-approve-ready',
    'core:event:allow-listen',
    'core:event:allow-unlisten',
  ]);

  const iconPath = join(LINUX_ROOT, 'src-tauri/icons/icon.png');
  assert.ok(existsSync(iconPath));
  const png = readFileSync(iconPath);
  assert.equal(png.readUInt32BE(0), 0x89504e47);
  assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.equal(png.readUInt32BE(16), 512);
  assert.equal(png.readUInt32BE(20), 512);
  assert.equal(png[24], 8, 'icon.png bit depth must be 8');
  assert.equal(png[25], 6, 'icon.png color type must be 6 (RGBA)');

  const leakPrice = new RegExp('\\$' + '9' + '9\\b|\\bUSD\\s+9' + '9\\b', 'i');
  const leakPro = new RegExp('\\bg' + 'uildalf-p' + 'ro\\b|\\bc' + 'ommunitas-p' + 'ro\\b', 'i');
  const pollWord = new RegExp('\\b(' + 'vo' + 't(?:e|es|ed|ing|er|ers)|' + 'bal' + 'lots?)\\b', 'i');
  const franchiseWord = new RegExp(
    '\\b(war' + 'craft|hun' + 'ger\\s+games|tol' + 'kien|zel' + 'da|iron' + 'forge|mor' + 'ia|ere' + 'bor|gan' + 'dalf)\\b',
    'i'
  );
  const gplOrDiscourse = new RegExp('G' + 'PL-2\\.0|discourse\\/plugin|discourse\\/theme-component', 'i');
  const textExts = new Set(['.ts', '.js', '.mjs', '.html', '.css', '.rs', '.toml', '.lock', '.json', '.md']);

  for (const full of walkFiles(LINUX_ROOT)) {
    if (!textExts.has(extname(full))) continue;
    const text = readFileSync(full, 'utf8');
    assert.ok(!text.includes('\u2014'), `Em dash found in ${full}`);
    assert.ok(!text.includes(' \u2013 '), `Spaced en dash found in ${full}`);
    assert.ok(!leakPrice.test(text), `Paid pricing leak found in ${full}`);
    assert.ok(!leakPro.test(text), `Commercial repo leak found in ${full}`);
    assert.ok(!pollWord.test(text), `Forbidden poll word found in ${full}`);
    assert.ok(!franchiseWord.test(text), `Forbidden franchise word found in ${full}`);
    assert.ok(!gplOrDiscourse.test(text), `GPL/discourse leak in ${full}`);
  }
});
