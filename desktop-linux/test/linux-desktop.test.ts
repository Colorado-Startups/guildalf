// SPDX-License-Identifier: Apache-2.0
// Unit tests for Guildalf Free Linux Desktop frontend, CSP hygiene, ZIP CRC32, Wax Seal, and Rust manifest guards.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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

    // Verify committed desktop-linux/dist/ is up to date and CSP-clean too.
    assert.deepEqual(auditDistHygiene(join(LINUX_ROOT, 'dist')), []);
    for (const file of built.files) {
      assert.equal(
        readFileSync(join(LINUX_ROOT, 'dist', file), 'utf8'),
        readFileSync(join(tmpDist, file), 'utf8'),
        `desktop-linux/dist/${file} is stale; re-run node desktop-linux/prepare-bundle.mjs`
      );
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

test('13-surface MCP ZIP generator emits valid CRC32 entries and blocks PRC hosts', async () => {
  const { buildMcpBundleZip, crc32, SURFACE_IDS, validateMcpUrl } = await import(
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
    hostname: 'community.coloradostartups.org',
    workerUrl: 'https://community.coloradostartups.org',
  });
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

test('Tauri Linux manifests, capabilities, icon RGBA, and public-repo content rules hold', () => {
  const tauriConf = JSON.parse(readText('src-tauri/tauri.conf.json'));
  assert.equal(tauriConf.identifier, 'org.coloradostartups.guildalf');
  assert.equal(tauriConf.version, '1.0.0');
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
