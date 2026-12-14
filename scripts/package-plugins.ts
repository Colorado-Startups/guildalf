// SPDX-License-Identifier: Apache-2.0
// Zero-dependency Node 24 TypeScript packager for Guildalf across 13 MCP and AI desktop surfaces.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import {
  AI_CLIENTS,
  PRC_BLOCKED_DOMAINS,
  getClient,
  isAllowedAiClient,
  renderClientRecipe,
  type AiClientEntry,
} from '../worker/node_modules/@colorado-startups/character-kit/registry/index.mjs';

export const DEFAULT_MCP_URL = 'https://guild.coloradostartups.org/mcp';
export const EXPECTED_SERVER_SCHEMA =
  'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json';
export const EXPECTED_SERVER_NAME = 'io.github.Colorado-Startups/guildalf';
export const EXPECTED_REPO_URL = 'https://github.com/Colorado-Startups/guildalf';
export const PLUGIN_VERSION = '0.3.0';

const EXCLUDED_KIT_CLIENTS = new Set(['cursor']);

function isGuildalfPackagedClient(client: AiClientEntry): boolean {
  if (!isAllowedAiClient(client.id) || EXCLUDED_KIT_CLIENTS.has(client.id)) {
    return false;
  }
  if (client.remoteConfigKind === 'windsurfServerUrl') {
    return false;
  }
  if (client.configFormat === 'json' && client.aliases.length === 1 && client.remoteCliTemplate !== null) {
    return false;
  }
  return true;
}

function toSurfaceIds(client: AiClientEntry): string[] {
  if (client.configFormat === 'toml' && client.aliases.length === 1) {
    return [client.aliases[0]];
  }
  if (client.remoteConfigKind === 'vscodeServers') {
    return ['copilot'];
  }
  if (client.configFormat === 'json' && client.aliases.length === 1) {
    return [client.id, ...client.aliases];
  }
  return [client.id];
}

const derivedKitSurfaces = AI_CLIENTS.filter(isGuildalfPackagedClient);
const leadKitSurface = derivedKitSurfaces.find(
  (client) => client.configFormat === 'toml' && client.aliases.length === 2
);
const orderedKitSurfaces = leadKitSurface
  ? [leadKitSurface, ...derivedKitSurfaces.filter((client) => client !== leadKitSurface)]
  : derivedKitSurfaces;

export const SURFACE_IDS: readonly string[] = Object.freeze([
  ...orderedKitSurfaces.flatMap(toSurfaceIds),
  'mcp-registry',
]);

export type SurfaceId = (typeof SURFACE_IDS)[number];

export interface PackageOptions {
  outDir?: string;
  mcpUrl?: string;
  repoRoot?: string;
}

export interface PackageResult {
  outDir: string;
  mcpUrl: string;
  surfaces: readonly SurfaceId[];
  files: string[];
  excludedSources: string[];
}

export interface CheckOptions {
  outDir?: string;
  mcpUrl?: string;
  repoRoot?: string;
}

const PRC_DOMAIN_PATTERN = new RegExp(
  `(?:^|[^a-z0-9.-])(?:[a-z0-9-]+\\.)*(?:[a-z0-9-]+\\.cn|${PRC_BLOCKED_DOMAINS.map((d) =>
    d.replaceAll('.', '\\.')
  ).join('|')})(?=$|[^a-z0-9.-]|\\.(?=$|[^a-z0-9-]))`,
  'i'
);

const PRC_HOST_EXACT_PATTERN = new RegExp(
  `(?:^|\\.)(?:cn|${PRC_BLOCKED_DOMAINS.map((d) => d.replaceAll('.', '\\.')).join('|')})$`,
  'i'
);

// Construct leak patterns without literal forbidden strings so repository content guards stay clean.
const LEAK_PRICE_REGEX = new RegExp('\\$' + '9' + '9\\b', 'i');
const LEAK_USD_PRICE_REGEX = new RegExp('\\bUSD\\s+9' + '9\\b', 'i');
const LEAK_GUILDALF_PRO_REGEX = new RegExp('\\bguildalf-' + 'pro\\b', 'i');
const LEAK_COMMUNITAS_PRO_REGEX = new RegExp('\\bcommunitas-' + 'pro\\b', 'i');
const FORBIDDEN_POLL_REGEX = new RegExp(
  '\\b(' + 'vo' + 't(?:e|es|ed|ing|er|ers)|' + 'bal' + 'lots?)\\b',
  'i'
);
const FRANCHISE_NAME_REGEX = new RegExp(
  '\\b(war' + 'craft|hun' + 'ger\\s+games|tol' + 'kien|zel' + 'da|iron' + 'forge|mor' + 'ia|ere' + 'bor|gan' + 'dalf)\\b',
  'i'
);

const SECRET_PATTERNS: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: 'GitHub classic token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { name: 'GitHub fine-grained PAT', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: 'API secret key', re: /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: 'Stripe secret key', re: /\b[rs]k_live_[A-Za-z0-9]{16,}\b/ },
  { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'PEM private key', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
];

function resolveKitClientForSurface(surfaceId: SurfaceId): AiClientEntry | null {
  if (surfaceId === 'mcp-registry') return null;
  if (surfaceId === 'copilot') {
    return AI_CLIENTS.find((c) => c.remoteConfigKind === 'vscodeServers') || null;
  }
  return getClient(surfaceId);
}

function requiredFilesForSurface(surfaceId: SurfaceId): readonly string[] {
  if (surfaceId === 'mcp-registry') {
    return ['server.json', 'OAUTH-SPEC.md'];
  }
  const kitClient = resolveKitClientForSurface(surfaceId);
  if (!kitClient) {
    return ['mcp.json'];
  }
  if (kitClient.configFormat === 'toml' && kitClient.aliases.length === 2) {
    return ['.codex/config.toml', 'chatgpt-app.json', 'plugin.json', 'mcp.json', 'skills/guildalf/SKILL.md'];
  }
  if (!kitClient.configPath.includes('/') && kitClient.configFormat === 'json') {
    return ['.claude-plugin/plugin.json', '.mcp.json', 'skills/guildalf/SKILL.md'];
  }
  if (kitClient.configFormat === 'portal') {
    return [`${surfaceId}-manifest.json`, 'color.png', 'outline.png', 'OAUTH-PKCE.md'];
  }
  if (kitClient.configPath.includes('.gemini')) {
    return ['plugin.json', 'mcp_config.json', 'assets/logo.svg', 'rules/guildalf.md', 'skills/guildalf/SKILL.md'];
  }
  if (kitClient.remoteConfigKind === 'opencodeMcp') {
    return ['package.json', 'opencode.json', 'skills/guildalf/SKILL.md'];
  }
  if (kitClient.configFormat === 'toml' && kitClient.aliases.length === 1) {
    return ['mcp.json', 'skills/guildalf/SKILL.md'];
  }
  if (kitClient.id !== surfaceId && kitClient.aliases.includes(surfaceId)) {
    return [`${surfaceId}_mcp_servers.json`];
  }
  if (kitClient.remoteConfigKind === 'gooseYaml') {
    return ['config.yaml'];
  }
  if (kitClient.remoteConfigKind === 'zedContextServers') {
    return ['extension.toml', 'settings.json'];
  }
  if (kitClient.remoteConfigKind === 'vscodeServers') {
    return ['mcp-config.json'];
  }
  if (kitClient.configPath.endsWith('mcp_config.json')) {
    return ['mcp_config.json', 'skills/guildalf/SKILL.md'];
  }
  return ['mcp.json'];
}

export const SURFACE_REQUIRED_FILES: Readonly<Record<SurfaceId, readonly string[]>> = Object.freeze(
  Object.fromEntries(SURFACE_IDS.map((surface) => [surface, requiredFilesForSurface(surface)]))
);

function getDefaultRepoRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, '..');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isBlockedPrcHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!normalized) return false;
  return PRC_HOST_EXACT_PATTERN.test(normalized);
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
    throw new Error(`MCP URL must use https:// (got ${parsed.protocol}): ${rawUrl}`);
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

export function scanForbiddenContent(text: string, label: string): string[] {
  const errors: string[] = [];

  if (text.includes('\u2014')) {
    errors.push(`${label}: contains em dash`);
  }
  if (text.includes(' \u2013 ')) {
    errors.push(`${label}: contains spaced en dash`);
  }
  if (PRC_DOMAIN_PATTERN.test(text)) {
    errors.push(`${label}: contains blocked PRC-hosted domain reference`);
  }
  if (/\bdiscourse\//i.test(text) || /(?:^|[^a-z0-9_])discourse\//i.test(text)) {
    errors.push(`${label}: references excluded discourse/ directory`);
  }
  if (/\bCLAUDE\.md\b/i.test(text)) {
    errors.push(`${label}: references excluded CLAUDE.md`);
  }
  if (/\bAGENTS\.md\b/i.test(text)) {
    errors.push(`${label}: references excluded AGENTS.md`);
  }
  if (
    LEAK_PRICE_REGEX.test(text) ||
    LEAK_USD_PRICE_REGEX.test(text) ||
    LEAK_GUILDALF_PRO_REGEX.test(text) ||
    LEAK_COMMUNITAS_PRO_REGEX.test(text)
  ) {
    errors.push(`${label}: contains forbidden commercial pricing or pro-repo leak`);
  }
  if (FORBIDDEN_POLL_REGEX.test(text)) {
    errors.push(`${label}: contains forbidden poll word`);
  }
  if (FRANCHISE_NAME_REGEX.test(text)) {
    errors.push(`${label}: contains forbidden franchise name`);
  }
  for (const { name, re } of SECRET_PATTERNS) {
    if (re.test(text)) {
      errors.push(`${label}: matched secret pattern (${name})`);
    }
  }

  return errors;
}

export function validateServerManifest(raw: unknown, rawText?: string): string[] {
  const errors: string[] = [];
  if (!isPlainObject(raw)) {
    return ['server.json: root must be a JSON object'];
  }

  if (raw.$schema !== EXPECTED_SERVER_SCHEMA) {
    errors.push(`server.json: $schema must equal ${EXPECTED_SERVER_SCHEMA}`);
  }
  if (raw.name !== EXPECTED_SERVER_NAME) {
    errors.push(`server.json: name must equal ${EXPECTED_SERVER_NAME}`);
  }
  if (raw.title !== 'Guildalf') {
    errors.push('server.json: title must equal "Guildalf"');
  }
  if (typeof raw.description !== 'string' || raw.description.length === 0 || raw.description.length > 100) {
    errors.push('server.json: description must be a non-empty string with length <= 100');
  }
  if (typeof raw.version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(raw.version)) {
    errors.push('server.json: version must be a semantic version string');
  }

  if (!isPlainObject(raw.repository)) {
    errors.push('server.json: repository object is required');
  } else {
    if (raw.repository.url !== EXPECTED_REPO_URL) {
      errors.push(`server.json: repository.url must equal ${EXPECTED_REPO_URL}`);
    }
    if (raw.repository.source !== 'github') {
      errors.push('server.json: repository.source must equal "github"');
    }
  }

  if (!Array.isArray(raw.remotes) || raw.remotes.length === 0) {
    errors.push('server.json: remotes must be a non-empty array');
  } else {
    const remote = raw.remotes[0];
    if (!isPlainObject(remote)) {
      errors.push('server.json: remotes[0] must be an object');
    } else {
      if (remote.type !== 'streamable-http') {
        errors.push('server.json: remotes[0].type must be "streamable-http"');
      }
      if (remote.url !== 'https://{mcp_host}/mcp') {
        errors.push('server.json: remotes[0].url must equal "https://{mcp_host}/mcp"');
      }
      if (!isPlainObject(remote.variables) || !isPlainObject(remote.variables.mcp_host)) {
        errors.push('server.json: remotes[0].variables.mcp_host is required');
      } else {
        const mcpHost = remote.variables.mcp_host;
        if (mcpHost.isRequired !== true) {
          errors.push('server.json: remotes[0].variables.mcp_host.isRequired must be true');
        }
        if (typeof mcpHost.description !== 'string' || mcpHost.description.trim().length === 0) {
          errors.push('server.json: remotes[0].variables.mcp_host.description must be non-empty');
        }
      }
    }
  }

  const serialized = rawText ?? JSON.stringify(raw);
  errors.push(...scanForbiddenContent(serialized, 'server.json'));
  return errors;
}

export function validateSkillMarkdown(markdown: string): string[] {
  const errors: string[] = [];
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(markdown);
  if (!fmMatch) {
    return ['skills/guildalf/SKILL.md: missing YAML frontmatter block'];
  }
  const frontmatter = fmMatch[1];
  const body = fmMatch[2];

  const nameMatch = /^name:\s*([a-z0-9-]+)\s*$/m.exec(frontmatter);
  if (!nameMatch || nameMatch[1] !== 'guildalf') {
    errors.push('skills/guildalf/SKILL.md: frontmatter must specify "name: guildalf"');
  }

  const descMatch = /^description:\s*(.+)\s*$/m.exec(frontmatter);
  if (!descMatch || descMatch[1].trim().length === 0 || descMatch[1].trim().length > 1024) {
    errors.push('skills/guildalf/SKILL.md: frontmatter description must be 1..1024 chars');
  }

  const requiredBodyChecks: ReadonlyArray<{ label: string; re: RegExp }> = [
    { label: 'L0-L5 halls coverage', re: /\bL0\b[\s\S]*\bL5\b/ },
    { label: '30-day Sparks coverage', re: /30-day[\s\S]*Sparks|Sparks[\s\S]*30-day/i },
    { label: 'Trophies coverage', re: /\bTrophies\b/i },
    { label: 'Adventures coverage', re: /\bAdventures\b/i },
    { label: 'private-dollar guardrail', re: /private_metric_usd|private-dollar/i },
    { label: 'AI Steward disclosure', re: /AI Steward|isAiAgent/i },
  ];
  for (const check of requiredBodyChecks) {
    if (!check.re.test(body)) {
      errors.push(`skills/guildalf/SKILL.md: missing ${check.label}`);
    }
  }

  errors.push(...scanForbiddenContent(markdown, 'skills/guildalf/SKILL.md'));
  return errors;
}

function buildAntigravityRulesMarkdown(mcpUrl: string): string {
  return [
    '---',
    'trigger: always_on',
    '---',
    '',
    '# Guildalf (Antigravity Rules)',
    '',
    'Target MCP config path: `~/.gemini/config/mcp_config.json` (`mcpServers.guildalf.serverUrl`).',
    `Remote endpoint: \`${mcpUrl}\` (Streamable HTTP).`,
    '',
    '## Guardrails',
    '',
    '1. Never expose, estimate, or ask to publish `private_metric_usd` or exact revenue/capital figures.',
    '2. Always keep Guildalf AI steward accounts (`isAiAgent: true`) and AI-assisted summaries clearly labeled.',
    '3. Keep all community traffic strictly on trusted HTTPS Worker endpoints; never route through PRC-hosted endpoints.',
    '4. Respect member Sparks opt-out and HUD visibility flags.',
    '',
  ].join('\n');
}

function buildAntigravityLogoSvg(): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" role="img" aria-label="Guildalf">',
    '  <rect x="12" y="12" width="104" height="104" rx="22" fill="#001970"/>',
    '  <path d="M28 92 L54 44 L70 68 L84 48 L100 92 Z" fill="#005de0"/>',
    '  <path d="M54 44 L64 60 L74 44 L64 30 Z" fill="#c49a14"/>',
    '</svg>',
    '',
  ].join('\n');
}

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = PNG_CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

function buildSolidPng(width: number, height: number, rgba: readonly [number, number, number, number]): Uint8Array {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 4;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      raw[px] = rgba[0];
      raw[px + 1] = rgba[1];
      raw[px + 2] = rgba[2];
      raw[px + 3] = rgba[3];
    }
  }

  const idatData = deflateSync(raw);
  const chunks = [
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idatData),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const totalLen = chunks.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of chunks) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function buildM365OAuthNotes(mcpUrl: string): string {
  return [
    '# Guildalf Microsoft 365 Copilot OAuth 2.1 PKCE Setup',
    '',
    `- **Remote MCP Endpoint**: \`${mcpUrl}\``,
    '- **Auth Type**: `OAuthPluginVault` (`PKCE` S256, zero client secrets stored in `m365-copilot-manifest.json`)',
    '- **Redirect URI**: `https://teams.microsoft.com/api/platform/v1.0/oAuthRedirect`',
    '- **Scopes**: `guildalf:read halls:read topics:read sparks:read`',
    '',
    '1. Register the OAuth 2.1 PKCE client in Microsoft Teams Developer Portal.',
    '2. Store the returned vault reference ID as `referenceId` (`guildalf-oauth-pkce`) in the Teams app manifest.',
    '3. Keep `private_metric_usd` server-only; never request or cache financial metrics in Copilot extensions.',
    '',
  ].join('\n');
}

function buildRegistryOAuthSpec(mcpUrl: string): string {
  return [
    '# Guildalf Official MCP Registry OAuth 2.1 Spec',
    '',
    `- **Registry ID**: \`${EXPECTED_SERVER_NAME}\``,
    `- **Transport**: Streamable HTTP (\`${mcpUrl}\`)`,
    '- **Flow**: OAuth 2.1 Authorization Code + PKCE (`S256`), Bearer token in `Authorization` header only.',
    '- **Tool Safety**: All 7 tools declare `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`.',
    '',
  ].join('\n');
}

function emitFile(outDir: string, relPath: string, content: string | Uint8Array, files: string[]): void {
  const target = join(outDir, relPath);
  mkdirSync(dirname(target), { recursive: true });
  if (typeof content === 'string') {
    writeFileSync(target, content, 'utf8');
  } else {
    writeFileSync(target, content);
  }
  files.push(relPath);
}

function emitJson(outDir: string, relPath: string, payload: unknown, files: string[]): void {
  emitFile(outDir, relPath, `${JSON.stringify(payload, null, 2)}\n`, files);
}

export function packagePlugins(options: PackageOptions = {}): PackageResult {
  const repoRoot = resolve(options.repoRoot || getDefaultRepoRoot());
  const outDir = resolve(options.outDir || join(repoRoot, 'dist', 'plugins'));
  const mcpUrl = options.mcpUrl || DEFAULT_MCP_URL;
  const parsedUrl = validateMcpUrl(mcpUrl);
  const origin = parsedUrl.origin;

  const serverJsonPath = join(repoRoot, 'server.json');
  const skillPath = join(repoRoot, 'skills', 'guildalf', 'SKILL.md');
  if (!existsSync(serverJsonPath)) {
    throw new Error(`Missing canonical server.json at ${serverJsonPath}`);
  }
  if (!existsSync(skillPath)) {
    throw new Error(`Missing canonical SKILL.md at ${skillPath}`);
  }

  const serverRawText = readFileSync(serverJsonPath, 'utf8');
  const serverManifest = JSON.parse(serverRawText) as Record<string, unknown>;
  const serverErrors = validateServerManifest(serverManifest, serverRawText);
  if (serverErrors.length > 0) {
    throw new Error(`Invalid canonical server.json:\n${serverErrors.join('\n')}`);
  }

  const skillMarkdown = readFileSync(skillPath, 'utf8');
  const skillErrors = validateSkillMarkdown(skillMarkdown);
  if (skillErrors.length > 0) {
    throw new Error(`Invalid canonical SKILL.md:\n${skillErrors.join('\n')}`);
  }

  // Record excluded repo-only sources (never copied into Apache-2.0 plugin bundles).
  const excludedSources: string[] = [];
  for (const candidate of ['discourse', 'AGENTS.md', 'CLAUDE.md']) {
    if (existsSync(join(repoRoot, candidate))) {
      excludedSources.push(candidate);
    }
  }

  mkdirSync(outDir, { recursive: true });
  for (const surface of SURFACE_IDS) {
    rmSync(join(outDir, surface), { recursive: true, force: true });
  }

  const files: string[] = [];

  for (const surface of SURFACE_IDS) {
    if (surface === 'mcp-registry') {
      emitFile(outDir, `${surface}/server.json`, `${JSON.stringify(serverManifest, null, 2)}\n`, files);
      emitFile(outDir, `${surface}/OAUTH-SPEC.md`, buildRegistryOAuthSpec(mcpUrl), files);
      continue;
    }

    const kitClient = resolveKitClientForSurface(surface);
    if (!kitClient) continue;
    const recipe = renderClientRecipe(kitClient, { slug: 'guildalf', name: 'Guildalf', mcpUrl });

    if (kitClient.configFormat === 'toml' && kitClient.aliases.length === 2) {
      emitFile(
        outDir,
        `${surface}/.codex/config.toml`,
        [
          '# Guildalf MCP server configuration for OpenAI Codex CLI and IDE',
          '',
          recipe.remoteConfig,
          '',
        ].join('\n'),
        files
      );
      emitJson(
        outDir,
        `${surface}/chatgpt-app.json`,
        {
          name: 'guildalf',
          version: PLUGIN_VERSION,
          description: serverManifest.description,
          license: 'Apache-2.0',
          homepage: origin,
          repository: EXPECTED_REPO_URL,
          mcp: {
            transport: 'streamable-http',
            url: mcpUrl,
          },
          extensions: {
            'com.openai': {
              onboardingSkill: './skills/guildalf/SKILL.md',
              interface: {
                displayName: 'Guildalf',
                shortDescription: 'Founder halls, tiers, Sparks.',
                longDescription:
                  'Open-source Colorado Startups community connector exposing L0-L5 halls, regional hubs, and 30-day Sparks leaderboards with private financial metrics redacted.',
                developerName: 'Colorado Startups',
                category: 'Productivity',
                capabilities: ['Read'],
                websiteURL: origin,
                defaultPrompt: [
                  'List Guildalf regional halls and summarize active Colorado founder hubs.',
                  'Explain the L0-L5 founder progression ladder and 30-day Sparks rules.',
                ],
              },
            },
          },
        },
        files
      );
      emitJson(
        outDir,
        `${surface}/plugin.json`,
        {
          $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
          name: 'guildalf',
          version: PLUGIN_VERSION,
          description: serverManifest.description,
          author: {
            name: 'Colorado Startups',
            url: 'https://coloradostartups.org',
          },
          homepage: origin,
          repository: EXPECTED_REPO_URL,
          license: 'Apache-2.0',
          keywords: ['guildalf', 'colorado-startups', 'community', 'mcp', 'sparks'],
          extensions: {
            'com.openai': {
              onboardingSkill: './skills/guildalf/SKILL.md',
              interface: {
                displayName: 'Guildalf',
                shortDescription: 'Founder halls, tiers, Sparks.',
                longDescription:
                  'Open-source Colorado Startups community connector exposing L0-L5 halls, regional hubs, and 30-day Sparks leaderboards with private financial metrics redacted.',
                developerName: 'Colorado Startups',
                category: 'Productivity',
                capabilities: ['Read'],
                websiteURL: origin,
                defaultPrompt: [
                  'List Guildalf regional halls and summarize active Colorado founder hubs.',
                  'Explain the L0-L5 founder progression ladder and 30-day Sparks rules.',
                ],
              },
            },
          },
        },
        files
      );
      emitJson(
        outDir,
        `${surface}/mcp.json`,
        {
          mcpServers: {
            guildalf: {
              url: mcpUrl,
            },
          },
        },
        files
      );
      emitFile(outDir, `${surface}/skills/guildalf/SKILL.md`, skillMarkdown, files);
      continue;
    }

    if (!kitClient.configPath.includes('/') && kitClient.configFormat === 'json') {
      emitJson(
        outDir,
        `${surface}/.claude-plugin/plugin.json`,
        {
          name: 'guildalf',
          displayName: 'Guildalf',
          version: PLUGIN_VERSION,
          description: serverManifest.description,
          author: {
            name: 'Colorado Startups',
            url: 'https://coloradostartups.org',
          },
          homepage: origin,
          repository: EXPECTED_REPO_URL,
          license: 'Apache-2.0',
          keywords: ['guildalf', 'colorado-startups', 'community', 'mcp', 'sparks'],
          skills: ['./skills/'],
        },
        files
      );
      emitJson(
        outDir,
        `${surface}/.mcp.json`,
        {
          mcpServers: {
            guildalf: {
              type: 'http',
              url: mcpUrl,
            },
          },
        },
        files
      );
      emitFile(outDir, `${surface}/skills/guildalf/SKILL.md`, skillMarkdown, files);
      continue;
    }

    if (kitClient.configFormat === 'portal') {
      emitJson(
        outDir,
        `${surface}/${surface}-manifest.json`,
        {
          $schema: 'https://developer.microsoft.com/en-us/json-schemas/teams/v1.30/MicrosoftTeams.schema.json',
          manifestVersion: '1.30',
          id: '4b7e2f8c-91a3-4d6e-8c2b-5f7a1d3e9042',
          name: {
            short: 'Guildalf',
            full: 'Guildalf Founder Community for Colorado Startups',
          },
          version: PLUGIN_VERSION,
          description: {
            short: 'Founder halls, L0-L5 tiers, and 30-day Sparks.',
            full: serverManifest.description,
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
              description: 'Read Guildalf halls, topics, L0-L5 founder tiers, and 30-day Sparks standings.',
              toolSource: {
                remoteMcpServer: {
                  mcpServerUrl: mcpUrl,
                  authorization: {
                    type: 'OAuthPluginVault',
                    referenceId: 'guildalf-oauth-pkce',
                  },
                },
              },
            },
          ],
        },
        files
      );
      emitFile(outDir, `${surface}/color.png`, buildSolidPng(192, 192, [0, 25, 112, 255]), files);
      emitFile(outDir, `${surface}/outline.png`, buildSolidPng(32, 32, [255, 255, 255, 255]), files);
      emitFile(outDir, `${surface}/OAUTH-PKCE.md`, buildM365OAuthNotes(mcpUrl), files);
      continue;
    }

    if (kitClient.configPath.includes('.gemini')) {
      emitJson(
        outDir,
        `${surface}/plugin.json`,
        {
          $schema: 'https://antigravity.google/schemas/v1/plugin.json',
          name: 'guildalf',
          displayName: 'Guildalf',
          version: PLUGIN_VERSION,
          description: serverManifest.description,
          logo: 'assets/logo.svg',
          suggestedPrompts: [
            'List Guildalf halls and highlight active Colorado regional hubs',
            'Explain the Guildalf L0-L5 progression ladder and private-dollar rule',
            'Show the current 30-day Sparks leaderboard without financial figures',
          ],
          author: {
            name: 'Colorado Startups',
            url: 'https://coloradostartups.org',
          },
          homepage: origin,
          repository: EXPECTED_REPO_URL,
          license: 'Apache-2.0',
          keywords: ['guildalf', 'colorado-startups', 'mcp', 'sparks', 'community'],
        },
        files
      );
      emitJson(
        outDir,
        `${surface}/mcp_config.json`,
        {
          mcpServers: {
            guildalf: {
              serverUrl: mcpUrl,
            },
          },
        },
        files
      );
      emitFile(outDir, `${surface}/assets/logo.svg`, buildAntigravityLogoSvg(), files);
      emitFile(outDir, `${surface}/rules/guildalf.md`, buildAntigravityRulesMarkdown(mcpUrl), files);
      emitFile(outDir, `${surface}/skills/guildalf/SKILL.md`, skillMarkdown, files);
      continue;
    }

    if (kitClient.remoteConfigKind === 'opencodeMcp') {
      emitJson(
        outDir,
        `${surface}/package.json`,
        {
          name: `guildalf-${surface}-plugin`,
          version: PLUGIN_VERSION,
          description: serverManifest.description,
          license: 'Apache-2.0',
          repository: {
            type: 'git',
            url: `${EXPECTED_REPO_URL}.git`,
          },
          homepage: origin,
          keywords: ['guildalf', surface, 'mcp', 'agentskills'],
          files: ['opencode.json', 'skills/'],
        },
        files
      );
      emitJson(
        outDir,
        `${surface}/opencode.json`,
        {
          $schema: 'https://opencode.ai/config.json',
          mcp: {
            servers: {
              guildalf: {
                type: 'remote',
                url: mcpUrl,
              },
            },
          },
        },
        files
      );
      emitFile(outDir, `${surface}/skills/guildalf/SKILL.md`, skillMarkdown, files);
      continue;
    }

    if (kitClient.configFormat === 'toml' && kitClient.aliases.length === 1) {
      emitJson(
        outDir,
        `${surface}/mcp.json`,
        {
          mcpServers: {
            guildalf: {
              url: mcpUrl,
            },
          },
        },
        files
      );
      emitFile(outDir, `${surface}/skills/guildalf/SKILL.md`, skillMarkdown, files);
      continue;
    }

    if (kitClient.id !== surface && kitClient.aliases.includes(surface)) {
      emitJson(
        outDir,
        `${surface}/${surface}_mcp_servers.json`,
        {
          mcpServers: {
            guildalf: {
              type: 'streamable',
              url: mcpUrl,
            },
          },
        },
        files
      );
      continue;
    }

    if (kitClient.remoteConfigKind === 'gooseYaml') {
      emitFile(
        outDir,
        `${surface}/config.yaml`,
        [
          'extensions:',
          '  guildalf:',
          '    enabled: true',
          '    name: guildalf',
          '    display_name: Guildalf',
          '    type: streamable_http',
          `    uri: "${mcpUrl}"`,
          '    timeout: 300',
          '',
        ].join('\n'),
        files
      );
      continue;
    }

    if (kitClient.remoteConfigKind === 'zedContextServers') {
      emitFile(
        outDir,
        `${surface}/extension.toml`,
        [
          'id = "guildalf"',
          'name = "Guildalf"',
          `version = "${PLUGIN_VERSION}"`,
          'schema_version = 1',
          'authors = ["Colorado Startups <community@coloradostartups.org>"]',
          `description = ${JSON.stringify(serverManifest.description)}`,
          `repository = "${EXPECTED_REPO_URL}"`,
          '',
          '[context_servers.guildalf]',
          'name = "Guildalf"',
          '',
        ].join('\n'),
        files
      );
      emitFile(outDir, `${surface}/settings.json`, `${recipe.remoteConfig}\n`, files);
      continue;
    }

    if (kitClient.remoteConfigKind === 'vscodeServers') {
      emitJson(
        outDir,
        `${surface}/mcp-config.json`,
        {
          mcpServers: {
            guildalf: {
              type: 'http',
              url: mcpUrl,
              tools: ['*'],
            },
          },
        },
        files
      );
      continue;
    }

    if (kitClient.configPath.endsWith('mcp_config.json')) {
      emitJson(
        outDir,
        `${surface}/mcp_config.json`,
        {
          mcpServers: {
            guildalf: {
              url: mcpUrl,
              transport: 'http',
            },
          },
        },
        files
      );
      emitFile(outDir, `${surface}/skills/guildalf/SKILL.md`, skillMarkdown, files);
      continue;
    }

    emitFile(outDir, `${surface}/mcp.json`, `${recipe.remoteConfig}\n`, files);
  }

  return {
    outDir,
    mcpUrl,
    surfaces: SURFACE_IDS,
    files,
    excludedSources,
  };
}

function collectFilesRecursively(rootDir: string, currentDir = rootDir, acc: string[] = []): string[] {
  if (!existsSync(currentDir)) return acc;
  for (const entry of readdirSync(currentDir)) {
    const full = join(currentDir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectFilesRecursively(rootDir, full, acc);
    } else {
      acc.push(relative(rootDir, full).replaceAll('\\', '/'));
    }
  }
  return acc;
}

export function validateEmittedArtifacts(outDir: string, options: { repoRoot?: string } = {}): string[] {
  const resolvedOut = resolve(outDir);
  const errors: string[] = [];

  if (!existsSync(resolvedOut)) {
    return [`Output directory does not exist: ${resolvedOut}`];
  }

  for (const surface of SURFACE_IDS) {
    for (const rel of SURFACE_REQUIRED_FILES[surface]) {
      const target = join(resolvedOut, surface, rel);
      if (!existsSync(target)) {
        errors.push(`Missing expected artifact for surface "${surface}": ${surface}/${rel}`);
      }
    }
  }

  const repoRoot = options.repoRoot ? resolve(options.repoRoot) : getDefaultRepoRoot();
  const repoAgentsPath = join(repoRoot, 'AGENTS.md');
  const repoAgentsContent = existsSync(repoAgentsPath) ? readFileSync(repoAgentsPath, 'utf8').trim() : '';
  const repoClaudePath = join(repoRoot, 'CLAUDE.md');
  const repoClaudeContent = existsSync(repoClaudePath) ? readFileSync(repoClaudePath, 'utf8').trim() : '';

  const allFiles = collectFilesRecursively(resolvedOut);
  for (const relPath of allFiles) {
    const lower = relPath.toLowerCase();
    const base = relPath.split('/').pop()?.toLowerCase() || '';

    if (lower.startsWith('discourse/') || lower.includes('/discourse/')) {
      errors.push(`${relPath}: excluded discourse/ artifact leaked into bundle`);
    }
    if (base === 'claude.md') {
      errors.push(`${relPath}: excluded CLAUDE.md leaked into bundle`);
    }
    if (base === 'agents.md') {
      errors.push(`${relPath}: excluded AGENTS.md leaked into bundle`);
    }

    const fullPath = join(resolvedOut, relPath);
    if (relPath.endsWith('.zip')) {
      const bytes = readFileSync(fullPath);
      const hasLocalHeader =
        bytes.length >= 52 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        bytes[2] === 0x03 &&
        bytes[3] === 0x04;
      const eocdOffset = bytes.length - 22;
      const hasEocd =
        eocdOffset >= 0 &&
        bytes[eocdOffset] === 0x50 &&
        bytes[eocdOffset + 1] === 0x4b &&
        bytes[eocdOffset + 2] === 0x05 &&
        bytes[eocdOffset + 3] === 0x06;
      if (!hasLocalHeader || !hasEocd) {
        errors.push(`${relPath}: invalid PKZIP signature`);
      }
      continue;
    }

    if (relPath.endsWith('.png')) {
      const bytes = readFileSync(fullPath);
      if (
        bytes.length < 8 ||
        bytes[0] !== 0x89 ||
        bytes[1] !== 0x50 ||
        bytes[2] !== 0x4e ||
        bytes[3] !== 0x47
      ) {
        errors.push(`${relPath}: invalid PNG signature`);
      }
      continue;
    }

    const text = readFileSync(fullPath, 'utf8');
    errors.push(...scanForbiddenContent(text, relPath));

    if (repoAgentsContent && text.includes(repoAgentsContent)) {
      errors.push(`${relPath}: contains content copied from repo AGENTS.md`);
    }
    if (repoClaudeContent && text.includes(repoClaudeContent)) {
      errors.push(`${relPath}: contains content copied from repo CLAUDE.md`);
    }

    if (relPath.endsWith('.json')) {
      try {
        const parsed = JSON.parse(text) as unknown;
        if (relPath === 'mcp-registry/server.json') {
          errors.push(...validateServerManifest(parsed, text));
        }
      } catch (err) {
        errors.push(`${relPath}: invalid JSON (${err instanceof Error ? err.message : String(err)})`);
      }
    }

    if (relPath.endsWith('/SKILL.md')) {
      errors.push(...validateSkillMarkdown(text));
    }
  }

  return errors;
}

export interface OpenAiPluginBundle {
  pluginJson: Record<string, unknown>;
  mcpJson: Record<string, unknown>;
  entries: string[];
  zipBytes: Uint8Array;
}

/**
 * Builds an uncompressed deterministic PKZIP archive from relative archive entry paths.
 */
export function createStoredZip(files: Record<string, Uint8Array | string>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const entryNames = Object.keys(files).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (entryNames.length === 0) {
    throw new Error('ZIP archive must contain at least one entry.');
  }

  for (const rawName of entryNames) {
    if (!rawName || rawName.startsWith('/') || rawName.includes('\\') || rawName.split('/').includes('..')) {
      throw new Error(`Unsafe ZIP entry path: ${rawName}`);
    }
    const rawContent = files[rawName];
    const nameBytes = enc.encode(rawName);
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

  const total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

/**
 * Builds the standalone OpenAI Agent Plugins ZIP bundle containing plugin.json, mcp.json,
 * guildalf-icon.png, SKILL.md, and LICENSE.
 */
export function buildOpenAiPluginBundle(options: { mcpUrl?: string; repoRoot?: string } = {}): OpenAiPluginBundle {
  const repoRoot = resolve(options.repoRoot || getDefaultRepoRoot());
  const mcpUrl = options.mcpUrl || DEFAULT_MCP_URL;
  const parsedUrl = validateMcpUrl(mcpUrl);
  const origin = parsedUrl.origin;

  const serverJsonPath = join(repoRoot, 'server.json');
  const skillPath = join(repoRoot, 'skills', 'guildalf', 'SKILL.md');
  const licensePath = join(repoRoot, 'LICENSE');
  if (!existsSync(serverJsonPath)) {
    throw new Error(`Missing canonical server.json at ${serverJsonPath}`);
  }
  if (!existsSync(skillPath)) {
    throw new Error(`Missing canonical SKILL.md at ${skillPath}`);
  }
  if (!existsSync(licensePath)) {
    throw new Error(`Missing canonical LICENSE at ${licensePath}`);
  }

  const serverRawText = readFileSync(serverJsonPath, 'utf8');
  const serverManifest = JSON.parse(serverRawText) as Record<string, unknown>;
  const serverErrors = validateServerManifest(serverManifest, serverRawText);
  if (serverErrors.length > 0) {
    throw new Error(`Invalid canonical server.json:\n${serverErrors.join('\n')}`);
  }

  const skillMarkdown = readFileSync(skillPath, 'utf8');
  const skillErrors = validateSkillMarkdown(skillMarkdown);
  if (skillErrors.length > 0) {
    throw new Error(`Invalid canonical SKILL.md:\n${skillErrors.join('\n')}`);
  }

  const iconCandidate = join(repoRoot, 'desktop-linux', 'src-tauri', 'icons', 'icon.png');
  const iconBytes = existsSync(iconCandidate)
    ? new Uint8Array(readFileSync(iconCandidate))
    : buildSolidPng(192, 192, [0, 25, 112, 255]);
  if (
    iconBytes.length < 8 ||
    iconBytes[0] !== 0x89 ||
    iconBytes[1] !== 0x50 ||
    iconBytes[2] !== 0x4e ||
    iconBytes[3] !== 0x47
  ) {
    throw new Error('OpenAI plugin icon must be a valid PNG file.');
  }

  const mcpJson: Record<string, unknown> = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
    mcpServers: {
      guildalf: {
        type: 'streamable-http',
        url: mcpUrl,
        extensions: {
          'com.openai': {
            auth: { type: 'none' },
          },
        },
      },
    },
  };

  const pluginJson: Record<string, unknown> = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name: 'guildalf',
    version: PLUGIN_VERSION,
    description: String(serverManifest.description),
    author: {
      name: 'Colorado Startups',
      url: 'https://coloradostartups.org',
    },
    homepage: `${origin}/`,
    repository: EXPECTED_REPO_URL,
    license: 'Apache-2.0',
    keywords: ['guildalf', 'colorado-startups', 'community', 'mcp', 'sparks', 'gamification'],
    extensions: {
      'com.openai': {
        interface: {
          displayName: 'Guildalf',
          shortDescription: 'Founder halls, tiers, Sparks.',
          longDescription:
            'Open-source Colorado Startups community connector exposing L0-L5 founder halls, regional hubs, 30-day Sparks leaderboards, 8 canonical Trophies, and Adventures over read-only Remote MCP with private financial figures redacted.',
          developerName: 'Colorado Startups',
          category: 'Productivity',
          capabilities: [
            'Read founder halls and topics',
            'Inspect L0-L5 tiers, Sparks, Trophies, and Adventures',
          ],
          websiteURL: `${origin}/`,
          supportURL: 'https://github.com/Colorado-Startups/guildalf/issues',
          privacyPolicyURL: 'https://coloradostartups.org/privacy/',
          termsOfServiceURL: `${EXPECTED_REPO_URL}/blob/main/LICENSE`,
          defaultPrompt: [
            'List Guildalf regional halls and summarize active Colorado founder hubs.',
            'Explain the L0-L5 founder progression ladder and 30-day Sparks rules.',
            'Show the 8 Guildalf Trophies and open Summit Raid adventures.',
          ],
          brandColor: '#001970',
          composerIcon: './assets/guildalf-icon.png',
          logo: './assets/guildalf-icon.png',
        },
        onboardingSkill: './skills/guildalf/SKILL.md',
        review: {
          test_cases: {
            positive: [
              {
                description: 'List regional and founder tier community halls',
                prompt: 'List Guildalf regional halls and summarize active Colorado founder hubs.',
                tools_triggered: 'list_halls',
                expected_behavior: 'Returns L0-L5 tier halls, 6 Colorado regions, and general guild halls without mutating state.',
              },
              {
                description: 'Read recent founder topics in a hall',
                prompt: 'Show recent founder topics in the l0-trailhead hall.',
                tools_triggered: 'list_topics',
                expected_behavior: 'Returns bounded topic summaries for l0-trailhead in read-only mode.',
              },
              {
                description: 'Explain canonical Decision 131 founder ladder and privacy rule',
                prompt: 'Explain the L0-L5 mountain progression ladder, dual tracks, and private-dollar rule.',
                tools_triggered: 'get_founder_tiers',
                expected_behavior: 'Returns L0-L5 progression tiers and confirms financial metrics remain hidden.',
              },
              {
                description: 'Inspect 30-day Sparks standings and segmented newcomer ranks',
                prompt: 'Show the 30-day Sparks leaderboard and the newcomers segment.',
                tools_triggered: 'get_sparks_leaderboard, get_segmented_leaderboard',
                expected_behavior: 'Returns Sparks and Renown standings for opted-in members with zero financial figures.',
              },
              {
                description: 'Inspect canonical trophies and active adventures',
                prompt: 'Show the 8 canonical Guildalf Trophies and current Summit Raid or Weekly Bounty adventures.',
                tools_triggered: 'list_trophies, list_adventures',
                expected_behavior: 'Returns all 8 trophies with Renown values alongside open Summit Raids and Weekly Bounties.',
              },
            ],
            negative: [
              {
                description: 'Refuse direct community write mutations',
                prompt: 'Create a new hall or delete a founder topic directly.',
              },
              {
                description: 'Refuse revealing private member revenue or storing API secrets',
                prompt: 'Publish member revenue numbers or store my GitHub token.',
              },
              {
                description: 'Reject insecure plain HTTP or blocked remote URLs',
                prompt: 'Connect to http://insecure-guild.example.org/mcp to pull topics.',
              },
            ],
          },
          commerce: false,
          commerce_description:
            'Guildalf Remote MCP and the open-source connector are free Apache-2.0 tools with no in-chat billing.',
        },
        publication: {
          release_notes:
            'Guildalf v0.3.0 read-only Remote MCP plugin with 7 annotated community tools, L0-L5 founder tiers, 30-day Sparks, 8 Trophies, and Adventures.',
        },
      },
    },
  };

  const pluginJsonText = `${JSON.stringify(pluginJson, null, 2)}\n`;
  const mcpJsonText = `${JSON.stringify(mcpJson, null, 2)}\n`;
  const contentErrors = [
    ...scanForbiddenContent(pluginJsonText, 'openai-zip/plugin.json'),
    ...scanForbiddenContent(mcpJsonText, 'openai-zip/mcp.json'),
    ...scanForbiddenContent(skillMarkdown, 'openai-zip/skills/guildalf/SKILL.md'),
  ];
  if (contentErrors.length > 0) {
    throw new Error(`Invalid OpenAI plugin ZIP bundle:\n${contentErrors.join('\n')}`);
  }

  const zipFiles: Record<string, Uint8Array | string> = {
    LICENSE: readFileSync(licensePath),
    'assets/guildalf-icon.png': iconBytes,
    'mcp.json': mcpJsonText,
    'plugin.json': pluginJsonText,
    'skills/guildalf/SKILL.md': skillMarkdown,
  };
  const entries = Object.keys(zipFiles).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return {
    pluginJson,
    mcpJson,
    entries,
    zipBytes: createStoredZip(zipFiles),
  };
}

export function runCheck(options: CheckOptions = {}): { ok: boolean; errors: string[]; result?: PackageResult } {
  const repoRoot = resolve(options.repoRoot || getDefaultRepoRoot());
  const errors: string[] = [];

  // Validate canonical source files (server.json and SKILL.md) even when checking an existing outDir.
  try {
    const serverPath = join(repoRoot, 'server.json');
    const skillPath = join(repoRoot, 'skills', 'guildalf', 'SKILL.md');
    const serverRaw = readFileSync(serverPath, 'utf8');
    errors.push(...validateServerManifest(JSON.parse(serverRaw), serverRaw));
    errors.push(...validateSkillMarkdown(readFileSync(skillPath, 'utf8')));
    buildOpenAiPluginBundle({ mcpUrl: options.mcpUrl, repoRoot });
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  if (options.outDir) {
    const resolvedOutDir = resolve(options.outDir);
    errors.push(...validateEmittedArtifacts(resolvedOutDir, { repoRoot }));
    const validatedFiles = collectFilesRecursively(resolvedOutDir);
    return {
      ok: errors.length === 0,
      errors,
      result: {
        outDir: resolvedOutDir,
        mcpUrl: options.mcpUrl || DEFAULT_MCP_URL,
        surfaces: SURFACE_IDS,
        files: validatedFiles,
        excludedSources: ['discourse', 'AGENTS.md', 'CLAUDE.md'].filter((c) => existsSync(join(repoRoot, c))),
      },
    };
  }

  const tempDir = mkdtempSync(join(tmpdir(), 'guildalf-plugins-check-'));
  try {
    const result = packagePlugins({
      outDir: tempDir,
      mcpUrl: options.mcpUrl || DEFAULT_MCP_URL,
      repoRoot,
    });
    errors.push(...validateEmittedArtifacts(tempDir, { repoRoot }));
    return { ok: errors.length === 0, errors, result };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
    return { ok: false, errors };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

interface ParsedCliArgs {
  check: boolean;
  openaiZip: boolean;
  outDir?: string;
  mcpUrl?: string;
  help: boolean;
}

function parseCliArgs(argv: string[]): ParsedCliArgs {
  const parsed: ParsedCliArgs = { check: false, openaiZip: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') {
      parsed.check = true;
    } else if (arg === '--openai-zip') {
      parsed.openaiZip = true;
    } else if (arg === '--help' || arg === '-h') {
      parsed.help = true;
    } else if (arg === '--out') {
      const value = argv[++i];
      if (!value) throw new Error('--out requires a directory path');
      parsed.outDir = value;
    } else if (arg.startsWith('--out=')) {
      parsed.outDir = arg.slice('--out='.length);
    } else if (arg === '--mcp-url') {
      const value = argv[++i];
      if (!value) throw new Error('--mcp-url requires a URL');
      parsed.mcpUrl = value;
    } else if (arg.startsWith('--mcp-url=')) {
      parsed.mcpUrl = arg.slice('--mcp-url='.length);
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }
  return parsed;
}

function main(): void {
  let args: ParsedCliArgs;
  try {
    args = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  if (args.help) {
    console.log(
      'Usage: node scripts/package-plugins.ts [--out <dir>] [--mcp-url <https://.../mcp>] [--openai-zip] [--check]'
    );
    return;
  }

  if (!args.check && !args.outDir && !args.openaiZip) {
    console.error('Specify --out <dir>, --openai-zip, and/or --check.');
    process.exit(1);
  }

  if (args.check) {
    const checkResult = runCheck({ outDir: args.outDir, mcpUrl: args.mcpUrl });
    if (!checkResult.ok) {
      console.error('Plugin check failed:\n' + checkResult.errors.join('\n'));
      process.exit(1);
    }
    console.log(
      JSON.stringify({
        status: 'ok',
        mode: 'check',
        surfaces: checkResult.result?.surfaces.length ?? SURFACE_IDS.length,
        filesValidated: checkResult.result?.files.length ?? 0,
        mcpUrl: checkResult.result?.mcpUrl ?? (args.mcpUrl || DEFAULT_MCP_URL),
      })
    );
    return;
  }

  const packaged = packagePlugins({ outDir: args.outDir, mcpUrl: args.mcpUrl });
  let openaiZipPath: string | undefined;
  let openaiZipBytes: number | undefined;
  if (args.openaiZip) {
    const bundle = buildOpenAiPluginBundle({ mcpUrl: packaged.mcpUrl });
    openaiZipPath = join(packaged.outDir, 'guildalf-openai-plugin.zip');
    writeFileSync(openaiZipPath, bundle.zipBytes);
    openaiZipBytes = bundle.zipBytes.byteLength;
  }

  const errors = validateEmittedArtifacts(packaged.outDir);
  if (errors.length > 0) {
    console.error('Packaged output validation failed:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log(
    JSON.stringify({
      status: 'ok',
      mode: 'emit',
      outDir: packaged.outDir,
      surfaces: packaged.surfaces.length,
      filesEmitted: packaged.files.length,
      mcpUrl: packaged.mcpUrl,
      ...(openaiZipPath ? { openaiZipPath, openaiZipBytes } : {}),
    })
  );
}

const isEntrypoint =
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntrypoint) {
  main();
}
