// SPDX-License-Identifier: Apache-2.0
// Browser-safe 13-surface MCP ZIP generator + CRC32 + stored ZIP builder powered by character-kit registry.

import {
  PRC_BLOCKED_DOMAINS,
  getClient,
  renderClientRecipe,
  resolveClientId,
  type AiClientEntry,
} from '@colorado-startups/character-kit/registry';
import { ALLOWED_SURFACES, type ForumMode, type SurfaceId } from './quests.ts';

export const SURFACE_IDS = ALLOWED_SURFACES;
export const DEFAULT_MCP_URL = 'https://community.coloradostartups.org/mcp';
export const EXPECTED_REPO_URL = 'https://github.com/Colorado-Startups/guildalf';
export const PLUGIN_VERSION = '1.0.0';

export interface SurfaceDescriptor {
  readonly id: SurfaceId;
  readonly label: string;
  readonly configPath: string;
}

const OPENAI_CLIENT_ID = resolveClientId('chatgpt');
const RECIPE_URL_PLACEHOLDER = 'https://mcp.invalid/mcp-placeholder';

function resolveKitClientForSurface(surfaceId: SurfaceId): AiClientEntry | null {
  if (surfaceId === 'mcp-registry') return null;
  if (surfaceId === 'copilot') return getClient('vscode');
  return getClient(surfaceId);
}

function isMicrosoftDocHost(docUrl: string): boolean {
  try {
    const host = new URL(docUrl).hostname.toLowerCase();
    return host === 'microsoft.com' || host.endsWith('.microsoft.com');
  } catch {
    return false;
  }
}

function defaultConfigFileForSurface(surfaceId: SurfaceId, kitClient: AiClientEntry | null): string {
  if (surfaceId === 'mcp-registry') return 'server.json';
  if (!kitClient) return 'mcp.json';
  if (kitClient.configFormat === 'portal') {
    return isMicrosoftDocHost(kitClient.docUrl) ? `${surfaceId}-manifest.json` : 'SETUP.md';
  }
  if (kitClient.remoteConfigKind === 'vscodeServers') return 'mcp-config.json';
  if (kitClient.id === OPENAI_CLIENT_ID) return 'mcp.json';
  if (kitClient.id === 'codex') return 'config.toml';
  if (kitClient.remoteConfigKind === 'tomlMcpServers') return 'mcp.json';
  if (kitClient.id !== surfaceId && kitClient.aliases.includes(surfaceId)) {
    return kitClient.configFormat === 'json' && kitClient.remoteConfigKind === 'mcpServers'
      ? `${surfaceId}_mcp_servers.json`
      : 'mcp.json';
  }
  const basename = kitClient.configPath.split('/').pop() || 'mcp.json';
  return !kitClient.configPath.includes('/') && kitClient.configFormat === 'json' ? '.mcp.json' : basename;
}

export const SURFACE_CATALOG: readonly SurfaceDescriptor[] = Object.freeze(
  SURFACE_IDS.map((id) => {
    const kitClient = resolveKitClientForSurface(id);
    if (id === 'mcp-registry' || !kitClient) {
      return { id, label: 'Official MCP Registry', configPath: `${id}/server.json` };
    }
    const parts = kitClient.name.split(' / ');
    const label =
      parts.length > 1 && kitClient.aliases.includes(id)
        ? parts[1]
        : parts.length > 1 && kitClient.id === id
          ? parts[0]
          : kitClient.name;
    return {
      id,
      label,
      configPath: `${id}/${defaultConfigFileForSurface(id, kitClient)}`,
    };
  })
);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function zlibStore(raw: Uint8Array): Uint8Array {
  const maxBlock = 65535;
  const blocks = Math.max(1, Math.ceil(raw.length / maxBlock));
  const out = new Uint8Array(2 + blocks * 5 + raw.length + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let pos = 2;
  let offset = 0;
  for (let i = 0; i < blocks; i++) {
    const len = Math.min(maxBlock, raw.length - offset);
    const isLast = i === blocks - 1;
    out[pos++] = isLast ? 0x01 : 0x00;
    out[pos++] = len & 0xff;
    out[pos++] = (len >>> 8) & 0xff;
    const nlen = len ^ 0xffff;
    out[pos++] = nlen & 0xff;
    out[pos++] = (nlen >>> 8) & 0xff;
    out.set(raw.subarray(offset, offset + len), pos);
    pos += len;
    offset += len;
  }
  const adler = adler32(raw);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(pos, adler, false);
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)), false);
  return chunk;
}

export function buildSolidPng(
  width: number,
  height: number,
  rgba: readonly [number, number, number, number]
): Uint8Array {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const stride = 1 + width * 4;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const px = row + 1 + x * 4;
      raw[px] = rgba[0];
      raw[px + 1] = rgba[1];
      raw[px + 2] = rgba[2];
      raw[px + 3] = rgba[3];
    }
  }

  const parts = [signature, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlibStore(raw)), pngChunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function createStoredZip(files: Record<string, string | Uint8Array>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const [rawName, rawContent] of Object.entries(files)) {
    const cleanName = rawName.replace(/^\/+/, '');
    if (!cleanName || cleanName.includes('..') || cleanName.includes('\\')) {
      throw new Error(`Unsafe ZIP entry name: ${rawName}`);
    }
    const nameBytes = enc.encode(cleanName);
    const data = rawContent instanceof Uint8Array ? rawContent : enc.encode(String(rawContent));
    const crc = crc32(data);

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    localParts.push(lh, data);
    centralParts.push(ch);
    offset += lh.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centralParts.length, true);
  ev.setUint16(10, centralParts.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + 22);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

export function isBlockedPrcHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!normalized) return false;
  if (normalized === 'cn' || normalized.endsWith('.cn')) return true;
  return PRC_BLOCKED_DOMAINS.some((d) => normalized === d || normalized.endsWith(`.${d}`));
}

export function validateMcpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid MCP URL: ${rawUrl}`);
  }
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
    throw new Error(`MCP URL must use https:// (or http://localhost for preview): ${rawUrl}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('MCP URL must not embed credentials.');
  }
  if (isBlockedPrcHost(parsed.hostname)) {
    throw new Error(`Blocked PRC-hosted domain in MCP URL: ${parsed.hostname}`);
  }
  if (/[\r\n"']/.test(rawUrl)) {
    throw new Error('MCP URL contains unsafe control or quote characters.');
  }
  return parsed;
}

export interface BundleBuildInput {
  communityName: string;
  mcpUrl: string;
  forumMode?: ForumMode;
  repoUrl?: string;
}

function buildSkillMarkdown(communityName: string, mcpUrl: string): string {
  return [
    '---',
    'name: guildalf',
    'description: Open-source founder community connector for Level 0 to Level 5 tiers, regional halls, 30-day Sparks, Trophies, and Adventures.',
    '---',
    '',
    `# Guildalf (${communityName})`,
    '',
    `Remote Streamable HTTP MCP endpoint: \`${mcpUrl}\``,
    '',
    '## Guardrails',
    '- Expose Level 0 to Level 5 tiers and 30-day Sparks standings only; never publish `private_metric_usd` or exact revenue/capital figures.',
    '- Keep Guildalf AI Steward accounts (`isAiAgent: true`) clearly labeled.',
    '- Cover Trophies, Adventures, and regional peer halls across the community.',
    '',
  ].join('\n');
}

export function buildMcpBundleEntries(input: BundleBuildInput): Record<string, string | Uint8Array> {
  const parsed = validateMcpUrl(input.mcpUrl);
  const mcpUrl = parsed.toString();
  const origin = parsed.origin;
  const communityName = input.communityName.trim() || 'My Guild';
  const forumMode = input.forumMode === 'hybrid_discourse' ? 'hybrid_discourse' : 'cloudflare';
  const skillMd = buildSkillMarkdown(communityName, mcpUrl);

  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  const m365Description =
    'Open-source (Apache-2.0) founder halls, Level 0 to Level 5 tiers, and 30-day Sparks via Streamable HTTP MCP.';

  const entries: Record<string, string | Uint8Array> = {
    'README.md': [
      `# ${communityName} MCP 13-Surface Bundle`,
      '',
      `Remote /mcp endpoint: ${mcpUrl}`,
      `Forum mode: ${forumMode}`,
      input.repoUrl ? `GitHub Guild Vault: ${input.repoUrl}` : 'GitHub Guild Vault: configure in Quest 2',
      '',
      'Includes Apache-2.0 client configs for all 13 verified AI desktop surfaces.',
      '',
    ].join('\n'),
  };

  for (const surfaceId of SURFACE_IDS) {
    if (surfaceId === 'mcp-registry') {
      entries[`${surfaceId}/server.json`] = json({
        $schema: 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
        name: 'io.github.Colorado-Startups/guildalf',
        title: 'Guildalf',
        description: 'Guildalf (Hero Agent): founder halls, Level 0 to Level 5 tiers, and 30-day Sparks over MCP.',
        repository: { url: EXPECTED_REPO_URL, source: 'github' },
        version: PLUGIN_VERSION,
        websiteUrl: origin,
        remotes: [{ type: 'streamable-http', url: mcpUrl }],
      });
      continue;
    }

    const kitClient = resolveKitClientForSurface(surfaceId);
    if (!kitClient) continue;
    const recipe = renderClientRecipe(kitClient, {
      slug: 'guildalf',
      name: communityName,
      mcpUrl: RECIPE_URL_PLACEHOLDER,
    });
    const renderRemoteConfig = () =>
      recipe.remoteConfig.replaceAll(RECIPE_URL_PLACEHOLDER, () => JSON.stringify(mcpUrl).slice(1, -1));

    if (kitClient.configFormat === 'portal') {
      if (!isMicrosoftDocHost(kitClient.docUrl)) {
        entries[`${surfaceId}/SETUP.md`] = [
          `# ${communityName} ${kitClient.name} Setup`,
          '',
          `- Remote MCP Endpoint: \`${mcpUrl}\``,
          `- Portal Path: \`${kitClient.configPath}\``,
          `- Documentation: ${kitClient.docUrl}`,
          '',
          '## Setup Steps',
          '',
          ...recipe.steps.map((step, index) => `${index + 1}. ${step}`),
          '',
        ].join('\n');
        continue;
      }
      entries[`${surfaceId}/${surfaceId}-manifest.json`] = json({
        $schema: 'https://developer.microsoft.com/en-us/json-schemas/teams/v1.30/MicrosoftTeams.schema.json',
        manifestVersion: '1.30',
        id: '4b7e2f8c-91a3-4d6e-8c2b-5f7a1d3e9042',
        name: { short: 'Guildalf', full: `${communityName} Founder Community` },
        version: PLUGIN_VERSION,
        description: {
          short: 'Founder halls, Level 0 to Level 5 tiers, and 30-day Sparks.',
          full: m365Description,
        },
        icons: {
          color: 'color.png',
          outline: 'outline.png',
        },
        accentColor: '#001970',
        developer: {
          name: 'Colorado Startups',
          websiteUrl: 'https://coloradostartups.org',
          privacyUrl: `${origin}/tiers`,
          termsOfUseUrl: `${EXPECTED_REPO_URL}/blob/main/LICENSE`,
        },
        agentConnectors: [
          {
            id: 'guildalf-mcp',
            displayName: 'Guildalf',
            description: 'Read Guildalf halls, topics, Level 0 to Level 5 founder tiers, and 30-day Sparks standings.',
            toolSource: {
              remoteMcpServer: {
                mcpServerUrl: mcpUrl,
                authorization: { type: 'OAuthPluginVault', referenceId: 'guildalf-oauth-pkce' },
              },
            },
          },
        ],
      });
      entries[`${surfaceId}/color.png`] = buildSolidPng(192, 192, [0, 25, 112, 255]);
      entries[`${surfaceId}/outline.png`] = buildSolidPng(32, 32, [255, 255, 255, 255]);
      entries[`${surfaceId}/OAUTH-PKCE.md`] = `# M365 Copilot PKCE Setup\n\nEndpoint: ${mcpUrl}\n`;
      continue;
    }

    if (kitClient.id === OPENAI_CLIENT_ID) {
      entries[`${surfaceId}/.codex/config.toml`] = `${renderRemoteConfig()}\n`;
      entries[`${surfaceId}/chatgpt-app.json`] = json({
        name: 'guildalf',
        displayName: communityName,
        version: PLUGIN_VERSION,
        mcp: { type: 'streamable-http', url: mcpUrl },
      });
      entries[`${surfaceId}/plugin.json`] = json({
        $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
        name: 'guildalf',
        version: PLUGIN_VERSION,
        license: 'Apache-2.0',
        homepage: origin,
        repository: EXPECTED_REPO_URL,
      });
      entries[`${surfaceId}/mcp.json`] = json({ mcpServers: { guildalf: { url: mcpUrl } } });
      entries[`${surfaceId}/skills/guildalf/SKILL.md`] = skillMd;
      continue;
    }

    if (kitClient.id === 'codex') {
      entries[`${surfaceId}/config.toml`] = `${renderRemoteConfig()}\n`;
      entries[`${surfaceId}/skills/guildalf/SKILL.md`] = skillMd;
      continue;
    }

    if (kitClient.remoteConfigKind === 'tomlMcpServers') {
      entries[`${surfaceId}/mcp.json`] = json({ mcpServers: { guildalf: { url: mcpUrl } } });
      entries[`${surfaceId}/skills/guildalf/SKILL.md`] = skillMd;
      continue;
    }

    if (kitClient.configFormat === 'yaml') {
      if (kitClient.remoteConfigKind === 'hermesYaml') {
        entries[`${surfaceId}/config.yaml`] = `${renderRemoteConfig()}\n`;
        continue;
      }
      entries[`${surfaceId}/config.yaml`] = [
        'extensions:',
        '  guildalf:',
        '    enabled: true',
        '    name: guildalf',
        `    display_name: ${JSON.stringify(communityName)}`,
        '    type: streamable_http',
        `    uri: ${JSON.stringify(mcpUrl)}`,
        '    timeout: 300',
        '',
      ].join('\n');
      continue;
    }

    if (kitClient.remoteConfigKind === 'zedContextServers') {
      entries[`${surfaceId}/extension.toml`] = [
        'id = "guildalf"',
        `name = ${JSON.stringify(communityName)}`,
        `version = "${PLUGIN_VERSION}"`,
        'schema_version = 1',
        `repository = "${EXPECTED_REPO_URL}"`,
        '',
        '[context_servers.guildalf]',
        'name = "Guildalf"',
        '',
      ].join('\n');
      entries[`${surfaceId}/settings.json`] = `${renderRemoteConfig()}\n`;
      continue;
    }

    if (kitClient.remoteConfigKind === 'opencodeMcp') {
      const configFile = kitClient.configPath.split('/').pop() || 'mcp.json';
      if (configFile !== 'opencode.json') {
        entries[`${surfaceId}/${configFile}`] = `${renderRemoteConfig()}\n`;
        entries[`${surfaceId}/skills/guildalf/SKILL.md`] = skillMd;
        continue;
      }
      entries[`${surfaceId}/package.json`] = json({
        name: `guildalf-${surfaceId}-plugin`,
        version: PLUGIN_VERSION,
        license: 'Apache-2.0',
        homepage: origin,
        files: ['opencode.json', 'skills/'],
      });
      entries[`${surfaceId}/opencode.json`] = json({
        $schema: 'https://opencode.ai/config.json',
        mcp: { servers: { guildalf: { type: 'remote', url: mcpUrl } } },
      });
      entries[`${surfaceId}/skills/guildalf/SKILL.md`] = skillMd;
      continue;
    }

    if (kitClient.remoteConfigKind === 'vscodeServers') {
      entries[`${surfaceId}/mcp-config.json`] = json({
        mcpServers: { guildalf: { type: 'http', url: mcpUrl, tools: ['*'] } },
      });
      continue;
    }

    if (kitClient.aliases.includes('agy')) {
      entries[`${surfaceId}/plugin.json`] = json({
        $schema: 'https://antigravity.google/schemas/v1/plugin.json',
        name: 'guildalf',
        displayName: communityName,
        version: PLUGIN_VERSION,
        license: 'Apache-2.0',
        repository: EXPECTED_REPO_URL,
      });
      entries[`${surfaceId}/mcp_config.json`] = json({ mcpServers: { guildalf: { serverUrl: mcpUrl } } });
      entries[`${surfaceId}/skills/guildalf/SKILL.md`] = skillMd;
      continue;
    }

    if (!kitClient.configPath.includes('/') && kitClient.configFormat === 'json') {
      entries[`${surfaceId}/.claude-plugin/plugin.json`] = json({
        name: 'guildalf',
        displayName: communityName,
        version: PLUGIN_VERSION,
        license: 'Apache-2.0',
        homepage: origin,
        repository: EXPECTED_REPO_URL,
        skills: ['./skills/'],
      });
      entries[`${surfaceId}/.mcp.json`] = json({ mcpServers: { guildalf: { type: 'http', url: mcpUrl } } });
      entries[`${surfaceId}/skills/guildalf/SKILL.md`] = skillMd;
      continue;
    }

    if (kitClient.id !== surfaceId && kitClient.aliases.includes(surfaceId)) {
      entries[`${surfaceId}/${surfaceId}_mcp_servers.json`] = json({
        mcpServers: { guildalf: { type: 'streamable', url: mcpUrl } },
      });
      continue;
    }

    if (kitClient.configPath.endsWith('mcp_config.json')) {
      entries[`${surfaceId}/mcp_config.json`] = json({
        mcpServers: { guildalf: { url: mcpUrl, transport: 'http' } },
      });
      entries[`${surfaceId}/skills/guildalf/SKILL.md`] = skillMd;
      continue;
    }

    const configFile = defaultConfigFileForSurface(surfaceId, kitClient);
    entries[`${surfaceId}/${configFile}`] = `${renderRemoteConfig()}\n`;
  }

  return entries;
}

export function buildMcpBundleZip(input: BundleBuildInput): Uint8Array {
  return createStoredZip(buildMcpBundleEntries(input));
}

export interface GuildConfigExportInput {
  scriptName: string;
  d1Name?: string;
  communityName: string;
  workersUrl: string;
  d1DatabaseId: string;
  r2Bucket?: string;
  forumMode: ForumMode;
}

export function buildGuildConfigEntries(input: GuildConfigExportInput): Record<string, string> {
  const cleanName = input.scriptName.trim().toLowerCase() || 'my-guild';
  const cleanD1Name = (input.d1Name ?? '').trim().toLowerCase() || `${cleanName}-db`;
  const cleanComm = input.communityName.trim() || 'My Guild';
  const parsed = new URL(input.workersUrl.trim());
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('workersUrl must be a valid credential-free https:// URL');
  }
  const siteUrl = parsed.toString().replace(/\/+$/, '');
  const d1Id = input.d1DatabaseId.trim();
  if (!d1Id) {
    throw new Error('d1DatabaseId is required to export wrangler.jsonc');
  }
  const mode: ForumMode = input.forumMode === 'hybrid_discourse' ? 'hybrid_discourse' : 'cloudflare';
  const adventures = ['first-ascent', 'summit-raids', 'weekly-bounties', 'region-cup', 'demo-rally', 'mentor-boost'];
  if (mode === 'hybrid_discourse') adventures.push('discourse-bridge');

  const guildConfigYaml = [
    '# Guildalf Founder Community Configuration',
    `community_name: ${JSON.stringify(cleanComm)}`,
    `primary_domain: ${JSON.stringify(parsed.hostname)}`,
    `forum_mode: "${mode}"`,
    'decision_ref: "Decision 131"',
    '',
    'tiers:',
    '  - { code: L0, name: Trailhead, hall: l0-trailhead, band: "$0 to $10K" }',
    '  - { code: L1, name: Foothills, hall: l1-foothills, band: "$10K to $200K" }',
    '  - { code: L2, name: Basecamp, hall: l2-basecamp, band: "$200K to $1M" }',
    '  - { code: L3, name: Timberline, hall: l3-timberline, band: "$1M to $10M" }',
    '  - { code: L4, name: Alpine, hall: l4-alpine, band: "$10M to $100M" }',
    '  - { code: L5, name: 14er, hall: l5-14er, band: "$100M+ / Exit" }',
    '',
    'adventures:',
    ...adventures.map((a) => `  - ${a}`),
    '',
  ].join('\n');

  const wranglerObj: Record<string, unknown> = {
    name: cleanName,
    main: 'src/index.ts',
    compatibility_date: '2026-12-10',
    compatibility_flags: ['nodejs_compat'],
    observability: {
      enabled: true,
      logs: { enabled: true, head_sampling_rate: 1 },
      traces: { enabled: true, head_sampling_rate: 0.1 },
    },
    d1_databases: [
      {
        binding: 'DB',
        database_name: cleanD1Name,
        database_id: d1Id,
        migrations_dir: 'migrations',
      },
    ],
    vars: {
      COMMUNITY_NAME: cleanComm,
      SITE_URL: siteUrl,
    },
  };
  const r2 = input.r2Bucket?.trim();
  if (r2) {
    wranglerObj.r2_buckets = [{ binding: 'MEDIA', bucket_name: r2 }];
  }

  return {
    'guild.config.yaml': guildConfigYaml,
    'wrangler.jsonc': `${JSON.stringify(wranglerObj, null, 2)}\n`,
  };
}

export function buildGuildConfigZip(input: GuildConfigExportInput): Uint8Array {
  return createStoredZip(buildGuildConfigEntries(input));
}
