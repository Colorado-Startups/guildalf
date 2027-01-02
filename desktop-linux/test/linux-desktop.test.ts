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
      assert.ok(!/(?:^|["'\s(=`:,])\/(?:Users|home)\/|file:\/\/\/(?:Users|home)\/|sourceURL=\//i.test(content), `Path leak in dist/${file}`);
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

  assert.equal(SURFACE_IDS.length, 33);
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
    if (name.endsWith('.json')) {
      assert.doesNotThrow(
        () => JSON.parse(new TextDecoder().decode(entry.data)),
        `Expected valid JSON in ZIP entry ${name}`
      );
    }
  }
  assert.equal(
    parsed.has(`mcp-registry/.well-known/${['oauth', 'protected', 'resource'].join('-')}`),
    false
  );
  const grokMcp = JSON.parse(new TextDecoder().decode(parsed.get('grok-build/mcp.json')!.data));
  assert.equal(grokMcp.mcpServers.guildalf.url, 'https://community.coloradostartups.org/mcp');
  const agMcp = JSON.parse(new TextDecoder().decode(parsed.get('antigravity/mcp_config.json')!.data));
  assert.equal(agMcp.mcpServers.guildalf.serverUrl, 'https://community.coloradostartups.org/mcp');
  const copilotMcp = JSON.parse(new TextDecoder().decode(parsed.get('copilot/mcp-config.json')!.data));
  assert.equal(copilotMcp.mcpServers.guildalf.type, 'http');
  assert.deepEqual(copilotMcp.mcpServers.guildalf.tools, ['*']);
  const claudeMcp = JSON.parse(new TextDecoder().decode(parsed.get('claude/.mcp.json')!.data));
  assert.equal(claudeMcp.mcpServers.guildalf.type, 'http');
  const devinMcp = JSON.parse(new TextDecoder().decode(parsed.get('devin/mcp_config.json')!.data));
  assert.equal(devinMcp.mcpServers.guildalf.transport, 'http');
  const anythingMcp = JSON.parse(new TextDecoder().decode(parsed.get('anythingllm/anythingllm_mcp_servers.json')!.data));
  assert.equal(anythingMcp.mcpServers.guildalf.type, 'streamable');
  const chatgptApp = JSON.parse(new TextDecoder().decode(parsed.get('openai/chatgpt-app.json')!.data));
  assert.equal(Object.hasOwn(chatgptApp.mcp, 'oauth_protected_resource'), false);

  const hermesYaml = new TextDecoder().decode(parsed.get('hermes/config.yaml')!.data);
  assert.match(hermesYaml, /^mcp_servers:/m);
  assert.equal(hermesYaml.includes('extensions:'), false);
  assert.ok(hermesYaml.includes('https://community.coloradostartups.org/mcp'));

  assert.equal(parsed.has('kilo/kilo.jsonc'), true);
  assert.equal(parsed.has('kilo/opencode.json'), false);
  const registryServer = JSON.parse(new TextDecoder().decode(parsed.get('mcp-registry/server.json')!.data));
  assert.ok(registryServer.description.length > 0 && registryServer.description.length <= 100);
  const kiloCfg = JSON.parse(new TextDecoder().decode(parsed.get('kilo/kilo.jsonc')!.data));
  assert.equal(kiloCfg.mcp.guildalf.type, 'remote');
  assert.equal(kiloCfg.mcp.guildalf.url, 'https://community.coloradostartups.org/mcp');
  assert.equal(Object.hasOwn(kiloCfg.mcp, 'servers'), false);

  assert.equal(parsed.has('boodlebox/SETUP.md'), true);
  assert.equal(parsed.has('boodlebox/boodlebox-manifest.json'), false);
  const boodleSetup = new TextDecoder().decode(parsed.get('boodlebox/SETUP.md')!.data);
  assert.ok(boodleSetup.includes('BoodleBox'));
  assert.ok(boodleSetup.includes('Banks > Connectors'));
  assert.ok(boodleSetup.includes('https://community.coloradostartups.org/mcp'));
  assert.equal(boodleSetup.includes('MicrosoftTeams.schema.json'), false);

  const escapedUrl = 'https://community.coloradostartups.org/mcp?tenant=ACME\\north';
  const escapedZip = parseZipEntries(
    buildMcpBundleZip({
      communityName: 'Colorado Founders',
      mcpUrl: escapedUrl,
      forumMode: 'cloudflare',
    })
  );
  const escapedKilo = JSON.parse(new TextDecoder().decode(escapedZip.get('kilo/kilo.jsonc')!.data));
  assert.equal(escapedKilo.mcp.guildalf.url, escapedUrl);
  const escapedHermes = new TextDecoder().decode(escapedZip.get('hermes/config.yaml')!.data);
  assert.ok(escapedHermes.includes(`url: ${JSON.stringify(escapedUrl)}`));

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

  for (const testUrl of ['http://127.0.0.1:8787/mcp', 'https://guild.example.org/mcp?tenant=demo']) {
    const customZip = buildMcpBundleZip({
      communityName: 'Colorado Founders',
      mcpUrl: testUrl,
      forumMode: 'cloudflare',
    });
    const customParsed = parseZipEntries(customZip);
    for (const surface of SURFACE_IDS) {
      assert.ok(
        Array.from(customParsed.keys()).some((k) => k.startsWith(`${surface}/`)),
        `Missing surface ${surface}/ for ${testUrl}`
      );
    }
    for (const [name, entry] of customParsed.entries()) {
      if (name.endsWith('.json')) {
        assert.doesNotThrow(
          () => JSON.parse(new TextDecoder().decode(entry.data)),
          `Expected valid JSON in ${name} for ${testUrl}`
        );
      }
    }
    const zedSettings = JSON.parse(new TextDecoder().decode(customParsed.get('zed/settings.json')!.data));
    assert.equal(zedSettings.context_servers.guildalf.url, testUrl);
    const lmMcp = JSON.parse(new TextDecoder().decode(customParsed.get('lmstudio/mcp.json')!.data));
    assert.equal(lmMcp.mcpServers.guildalf.url, testUrl);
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

test('shouldHydrateMcpFromKeyring and initApp preserve edited or non-default MCP URL across credential saves', async () => {
  const { initApp, shouldHydrateMcpFromKeyring } = await import(
    pathToFileURL(join(LINUX_ROOT, 'dist/app.js')).href
  );
  const { DEFAULT_MCP_URL } = await import(pathToFileURL(join(LINUX_ROOT, 'dist/mcp-zip.js')).href);
  const { completeQuest, createQuestState } = await import(
    pathToFileURL(join(LINUX_ROOT, 'dist/quests.js')).href
  );

  assert.equal(
    shouldHydrateMcpFromKeyring({
      hydrateUrls: true,
      mcpUrlEdited: false,
      currentMcpUrl: DEFAULT_MCP_URL,
      hydratedMcpUrl: DEFAULT_MCP_URL,
    }),
    true
  );
  assert.equal(
    shouldHydrateMcpFromKeyring({
      hydrateUrls: false,
      mcpUrlEdited: false,
      currentMcpUrl: DEFAULT_MCP_URL,
      hydratedMcpUrl: DEFAULT_MCP_URL,
    }),
    false
  );
  assert.equal(
    shouldHydrateMcpFromKeyring({
      hydrateUrls: true,
      mcpUrlEdited: true,
      currentMcpUrl: DEFAULT_MCP_URL,
      hydratedMcpUrl: DEFAULT_MCP_URL,
    }),
    false
  );
  assert.equal(
    shouldHydrateMcpFromKeyring({
      hydrateUrls: true,
      mcpUrlEdited: false,
      currentMcpUrl: 'http://127.0.0.1:8787/mcp',
      hydratedMcpUrl: 'http://127.0.0.1:8787/mcp',
    }),
    false
  );

  const flushMicrotasks = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };

  interface MockEl {
    tagName: string;
    id: string;
    name: string;
    type: string;
    value: string;
    checked: boolean;
    textContent: string;
    className: string;
    max: number;
    children: MockEl[];
    attributes: Record<string, string>;
    listeners: Record<string, Array<() => void>>;
    classes: Set<string>;
    classList: { toggle: (name: string, force?: boolean) => void };
    append: (...nodes: MockEl[]) => void;
    replaceChildren: (...nodes: MockEl[]) => void;
    addEventListener: (ev: string, fn: () => void) => void;
    dispatch: (ev: string) => void;
    setAttribute: (k: string, v: string) => void;
  }

  const makeMockDom = () => {
    const byIdMap = new Map<string, MockEl>();
    const allElements: MockEl[] = [];

    const createEl = (tagName: string, id = ''): MockEl => {
      const classes = new Set<string>();
      const el: MockEl = {
        tagName,
        id,
        name: '',
        type: '',
        value: '',
        checked: false,
        textContent: '',
        className: '',
        max: 0,
        children: [],
        attributes: {},
        listeners: {},
        classes,
        classList: {
          toggle(name: string, force?: boolean) {
            if (force === undefined) {
              if (classes.has(name)) classes.delete(name);
              else classes.add(name);
            } else if (force) {
              classes.add(name);
            } else {
              classes.delete(name);
            }
          },
        },
        append(...nodes: MockEl[]) {
          el.children.push(...nodes);
        },
        replaceChildren(...nodes: MockEl[]) {
          el.children = [...nodes];
        },
        addEventListener(ev: string, fn: () => void) {
          el.listeners[ev] ??= [];
          el.listeners[ev].push(fn);
        },
        dispatch(ev: string) {
          for (const fn of el.listeners[ev] ?? []) fn();
        },
        setAttribute(k: string, v: string) {
          el.attributes[k] = v;
        },
      };
      if (id) byIdMap.set(id, el);
      allElements.push(el);
      return el;
    };

    const ids: Array<[string, string, string]> = [
      ['activityLog', 'pre', ''],
      ['communityName', 'input', 'Colorado Founders'],
      ['workerUrlOut', 'input', ''],
      ['repoUrlOut', 'input', ''],
      ['surfaceGrid', 'div', ''],
      ['adventureGrid', 'div', ''],
      ['mcpUrlInput', 'input', DEFAULT_MCP_URL],
      ['mcpModeSelect', 'select', 'remote_https'],
      ['scriptNameInput', 'input', 'my-guild'],
      ['d1NameInput', 'input', 'guildalf-db'],
      ['d1IdInput', 'input', ''],
      ['r2BucketInput', 'input', ''],
      ['cfAccountIdInput', 'input', ''],
      ['cfAccountSelect', 'select', ''],
      ['ghOrgName', 'input', ''],
      ['ghRepoName', 'input', 'my-guild'],
      ['ghPrivateRepo', 'input', ''],
      ['ghDeviceCodeOut', 'p', ''],
      ['karmaWindowInput', 'input', '30'],
      ['kudosCapInput', 'input', '3'],
      ['forumModeSelect', 'select', 'cloudflare'],
      ['allowOverwriteInput', 'input', ''],
      ['cfApiTokenInput', 'input', ''],
      ['webhookSecretInput', 'input', ''],
      ['eventsSecretInput', 'input', ''],
      ['sessionSecretInput', 'input', ''],
      ['bundlePreviewOut', 'p', ''],
      ['xpBadge', 'span', ''],
      ['progressPct', 'span', ''],
      ['xpBar', 'progress', ''],
      ['runtimeChip', 'span', ''],
      ['badge-Q1', 'span', ''],
      ['badge-Q2', 'span', ''],
      ['badge-Q3', 'span', ''],
      ['badge-Q4', 'span', ''],
      ['badge-Q5', 'span', ''],
      ['status-cf-api-token', 'span', ''],
      ['status-webhook-hmac-secret', 'span', ''],
      ['status-events-hmac-secret', 'span', ''],
      ['status-session-secret', 'span', ''],
      ['completeQ1Btn', 'button', ''],
      ['exportZipQ1Btn', 'button', ''],
      ['exportZipQ5Btn', 'button', ''],
      ['exportGuildConfigBtn', 'button', ''],
      ['copyMcpBtn', 'button', ''],
      ['ghStartBtn', 'button', ''],
      ['ghPollBtn', 'button', ''],
      ['ghDisconnectBtn', 'button', ''],
      ['ghSeedRepoBtn', 'button', ''],
      ['completeQ2Btn', 'button', ''],
      ['cfConnectBtn', 'button', ''],
      ['cfDisconnectBtn', 'button', ''],
      ['cfAccountsBtn', 'button', ''],
      ['saveCfTokenBtn', 'button', ''],
      ['delCfTokenBtn', 'button', ''],
      ['saveWebhookSecretBtn', 'button', ''],
      ['saveEventsSecretBtn', 'button', ''],
      ['saveSessionSecretBtn', 'button', ''],
      ['cfDeployBtn', 'button', ''],
      ['completeQ3Btn', 'button', ''],
      ['completeQ4Btn', 'button', ''],
      ['completeQ5Btn', 'button', ''],
      ['resetProgressBtn', 'button', ''],
    ];
    for (const [id, tag, val] of ids) {
      const el = createEl(tag, id);
      el.value = val;
    }

    const doc = {
      getElementById(id: string) {
        return byIdMap.get(id) ?? null;
      },
      createElement(tag: string) {
        return createEl(tag);
      },
      querySelector(_selector: string) {
        return null;
      },
      querySelectorAll(selector: string) {
        if (selector === 'input[name="surface"]') {
          return allElements.filter((e) => e.tagName === 'input' && e.name === 'surface');
        }
        if (selector === 'input[name="surface"]:checked') {
          return allElements.filter((e) => e.tagName === 'input' && e.name === 'surface' && e.checked);
        }
        if (selector === 'input[name="adventure"]') {
          return allElements.filter((e) => e.tagName === 'input' && e.name === 'adventure');
        }
        if (selector === 'input[name="adventure"]:checked') {
          return allElements.filter((e) => e.tagName === 'input' && e.name === 'adventure' && e.checked);
        }
        const questMatch = /^\[data-quest="([^"]+)"\]$/.exec(selector);
        if (questMatch) return [];
        return [];
      },
    };
    return { doc, getEl: (id: string) => byIdMap.get(id)! };
  };

  const g = globalThis as Record<string, unknown>;
  const origDoc = g.document;
  const origStorage = g.localStorage;
  const origTauri = g.__TAURI__;

  try {
    // 1. Fresh state: startup hydrates mcpUrlInput from Keyring, then user edits mcpUrlInput and saves/deletes secrets without clobbering.
    const store = new Map<string, string>();
    const keyring = new Map<string, string>([
      ['cf-worker-url', 'https://deployed.example.workers.dev'],
      ['gh-repo-url', 'https://github.com/Colorado-Startups/my-guild'],
    ]);
    const dom1 = makeMockDom();
    g.document = dom1.doc;
    g.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };
    g.__TAURI__ = {
      core: {
        async invoke(cmd: string, args: Record<string, unknown> = {}) {
          const name = String(args.name ?? '');
          if (cmd === 'secret_get') return keyring.get(name) ?? null;
          if (cmd === 'secret_has') return keyring.has(name);
          if (cmd === 'secret_set') {
            keyring.set(name, String(args.value ?? ''));
            return null;
          }
          if (cmd === 'secret_delete') {
            keyring.delete(name);
            return null;
          }
          return null;
        },
      },
    };

    initApp();
    await flushMicrotasks();
    assert.equal(dom1.getEl('workerUrlOut').value, 'https://deployed.example.workers.dev');
    assert.equal(dom1.getEl('mcpUrlInput').value, 'https://deployed.example.workers.dev/mcp');
    assert.equal(dom1.getEl('status-webhook-hmac-secret').textContent, 'Not set');

    // User enters a custom MCP endpoint without clicking Complete Q1, then saves webhook secret.
    dom1.getEl('mcpUrlInput').value = 'https://custom-guild.example.org/mcp';
    dom1.getEl('mcpUrlInput').dispatch('input');
    dom1.getEl('webhookSecretInput').value = 'whsec_test_123';
    dom1.getEl('saveWebhookSecretBtn').dispatch('click');
    await flushMicrotasks();

    assert.equal(dom1.getEl('status-webhook-hmac-secret').textContent, 'Saved in OS Keyring (write-only)');
    assert.equal(dom1.getEl('mcpUrlInput').value, 'https://custom-guild.example.org/mcp');
    assert.match(dom1.getEl('bundlePreviewOut').textContent, /https:\/\/custom-guild\.example\.org\/mcp/);

    // Deleting API token also updates indicators only without touching mcpUrlInput.
    dom1.getEl('cfApiTokenInput').value = 'cf_tok_temp';
    dom1.getEl('saveCfTokenBtn').dispatch('click');
    await flushMicrotasks();
    assert.equal(dom1.getEl('status-cf-api-token').textContent, 'Saved in OS Keyring (write-only)');
    assert.equal(dom1.getEl('mcpUrlInput').value, 'https://custom-guild.example.org/mcp');

    dom1.getEl('delCfTokenBtn').dispatch('click');
    await flushMicrotasks();
    assert.equal(dom1.getEl('status-cf-api-token').textContent, 'Not set');
    assert.equal(dom1.getEl('mcpUrlInput').value, 'https://custom-guild.example.org/mcp');

    // 2. Non-default saved Q1 state (local_preview) must not be overwritten by Keyring cf-worker-url on startup.
    const savedState = completeQuest(createQuestState('Colorado Founders'), 'Q1', {
      mcpMode: 'local_preview',
      mcpUrl: 'http://127.0.0.1:8787/mcp',
      configuredClients: ['claude'],
    });
    store.set('guildalf.desktop.questState.v1', JSON.stringify(savedState));
    const dom2 = makeMockDom();
    g.document = dom2.doc;
    initApp();
    await flushMicrotasks();
    assert.equal(dom2.getEl('mcpUrlInput').value, 'http://127.0.0.1:8787/mcp');
    assert.equal(dom2.getEl('workerUrlOut').value, 'https://deployed.example.workers.dev');
  } finally {
    g.document = origDoc;
    g.localStorage = origStorage;
    g.__TAURI__ = origTauri;
  }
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

  assert.deepEqual(tauriConf.bundle.icon, ['icons/32x32.png', 'icons/128x128.png', 'icons/icon.png']);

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

  for (const [iconRel, expectedSize] of [
    ['src-tauri/icons/32x32.png', 32],
    ['src-tauri/icons/128x128.png', 128],
    ['src-tauri/icons/icon.png', 512],
  ] as const) {
    const iconPath = join(LINUX_ROOT, iconRel);
    assert.ok(existsSync(iconPath), `Missing ${iconRel}`);
    const png = readFileSync(iconPath);
    assert.equal(png.readUInt32BE(0), 0x89504e47);
    assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
    assert.equal(png.readUInt32BE(16), expectedSize);
    assert.equal(png.readUInt32BE(20), expectedSize);
    assert.equal(png[24], 8, `${iconRel} bit depth must be 8`);
    assert.equal(png[25], 6, `${iconRel} color type must be 6 (RGBA)`);
  }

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

test('linux-release.yml enforces ubuntu-22.04, NO_STRIP, SHA-pinned actions, appimage+deb, and no PR trigger', () => {
  const workflowPath = resolve(LINUX_ROOT, '..', '.github/workflows/linux-release.yml');
  assert.ok(existsSync(workflowPath), 'Missing .github/workflows/linux-release.yml');
  const yml = readFileSync(workflowPath, 'utf8');

  assert.match(yml, /tags:\s*\n\s*-\s*["']?linux-v\*["']?/);
  assert.match(yml, /workflow_dispatch:/);
  assert.equal(/\bpull_request:/i.test(yml), false, 'linux-release.yml must not run on pull_request');
  assert.match(yml, /runs-on:\s*ubuntu-22\.04/);
  assert.match(yml, /timeout-minutes:\s*60/);
  assert.match(yml, /NO_STRIP:\s*true/);
  assert.match(yml, /--bundles appimage,deb -- --locked/);
  assert.match(yml, /cargo test --locked --manifest-path desktop-linux\/src-tauri\/Cargo\.toml/);
  assert.match(yml, /SHA256SUMS/);
  assert.match(yml, /name:\s*linux-packages/);
  assert.match(yml, /if-no-files-found:\s*error/);

  const allowedUses = new Set([
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1',
    'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
  ]);
  const usesMatches = Array.from(yml.matchAll(/uses:\s*([^\s#]+)/g), (m) => m[1]);
  assert.equal(usesMatches.length, 3);
  for (const ref of usesMatches) {
    assert.ok(allowedUses.has(ref), `Disallowed or unpinned action ref in linux-release.yml: ${ref}`);
  }
});

test('starter Worker JS handles server/discover, initialize clamping, batch, and MCP-Protocol-Version headers at runtime', async () => {
  const rs = readText('src-tauri/src/cloudflare.rs');
  const marker = 'pub fn build_starter_guildalf_worker_js';
  const startFn = rs.indexOf(marker);
  assert.ok(startFn >= 0, 'Missing build_starter_guildalf_worker_js');
  const openQuote = rs.indexOf('"const COMMUNITY_NAME = {safe_comm};', startFn);
  const closeQuote = rs.indexOf('\n    )\n}', openQuote);
  assert.ok(openQuote > 0 && closeQuote > openQuote, 'Could not locate starter worker format literal');

  // Unescape Rust format!(...) template literal into executable ESM Worker source.
  const rawTemplate = rs.slice(openQuote + 1, closeQuote).replace(/"\s*$/, '');
  const workerJs = rawTemplate
    .replace(/\\\r?\n[ \t]*/g, '')
    .replace(/\\n/g, '\n')
    .replace(/\\"/g, '"')
    .replace(/\{\{/g, '{')
    .replace(/\}\}/g, '}')
    .replace(/\{safe_comm\}/g, JSON.stringify('Colorado Founders'))
    .replace(/\{clean\}/g, 'my-guild');

  const mod = await import(`data:text/javascript;base64,${Buffer.from(workerJs, 'utf8').toString('base64')}`);
  const postMcp = (body: unknown, env: Record<string, unknown> = {}) =>
    mod.default.fetch(
      new Request('https://my-guild.workers.dev/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      env,
    );

  // 1. Dual-spec server/discover returns 2026-07-28 + MCP-Protocol-Version header.
  const discoverRes = await postMcp({ jsonrpc: '2.0', id: 1, method: 'server/discover' });
  assert.equal(discoverRes.status, 200);
  assert.equal(discoverRes.headers.get('MCP-Protocol-Version'), '2026-07-28');
  const discoverJson = await discoverRes.json() as { result: { protocolVersion: string; supportedVersions: string[]; supportedProtocolVersions: string[] } };
  assert.equal(discoverJson.result.protocolVersion, '2026-07-28');
  assert.ok(discoverJson.result.supportedVersions.includes('2026-07-28'));
  assert.ok(discoverJson.result.supportedVersions.includes('2025-11-25'));
  assert.ok(discoverJson.result.supportedProtocolVersions.includes('2026-07-28'));
  assert.ok(discoverJson.result.supportedProtocolVersions.includes('2025-11-25'));

  // 2. initialize defaults to 2025-11-25 and emits matching header.
  const initDefault = await postMcp({ jsonrpc: '2.0', id: 2, method: 'initialize', params: {} });
  assert.equal(initDefault.status, 200);
  assert.equal(initDefault.headers.get('MCP-Protocol-Version'), '2025-11-25');
  const initDefaultJson = await initDefault.json() as { result: { protocolVersion: string } };
  assert.equal(initDefaultJson.result.protocolVersion, '2025-11-25');

  // 3. initialize clamps 2026-07-28 down to 2025-11-25 (legacy negotiation only).
  const initClamp = await postMcp({
    jsonrpc: '2.0',
    id: 3,
    method: 'initialize',
    params: { protocolVersion: '2026-07-28' },
  });
  assert.equal(initClamp.status, 200);
  assert.equal(initClamp.headers.get('MCP-Protocol-Version'), '2025-11-25');
  const initClampJson = await initClamp.json() as { result: { protocolVersion: string } };
  assert.equal(initClampJson.result.protocolVersion, '2025-11-25');

  // 4. Batch request with initialize emits MCP-Protocol-Version header.
  const batchRes = await postMcp([
    { jsonrpc: '2.0', id: 4, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { jsonrpc: '2.0', id: 5, method: 'ping' },
  ]);
  assert.equal(batchRes.status, 200);
  assert.equal(batchRes.headers.get('MCP-Protocol-Version'), '2025-06-18');
  const batchJson = await batchRes.json() as Array<{ id: number; result: Record<string, unknown> }>;
  assert.equal(batchJson.length, 2);
});
