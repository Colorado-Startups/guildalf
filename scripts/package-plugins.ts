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
import { buildProtectedResourceMetadata } from '../worker/src/mcp.ts';

export const DEFAULT_MCP_URL = 'https://community.coloradostartups.org/mcp';
export const EXPECTED_SERVER_SCHEMA =
  'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json';
export const EXPECTED_SERVER_NAME = 'io.github.Colorado-Startups/guildalf';
export const EXPECTED_REPO_URL = 'https://github.com/Colorado-Startups/guildalf';
export const PLUGIN_VERSION = '0.3.0';

export const SURFACE_IDS = [
  'openai',
  'claude',
  'm365-copilot',
  'antigravity',
  'devin',
  'opencode',
  'grok-build',
  'lmstudio',
  'anythingllm',
  'goose',
  'zed',
  'copilot',
  'mcp-registry',
] as const;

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

const PRC_DOMAINS = [
  'deepseek.com',
  'moonshot.cn',
  'moonshot.ai',
  'zhipuai.cn',
  'bigmodel.cn',
  'baichuan-ai.com',
  'minimax.chat',
  'minimaxi.com',
  'aliyuncs.com',
  'volces.com',
  'bytedance.com',
  'baidu.com',
  'tencent.com',
  'sensetime.com',
  'lingyiwanwu.com',
] as const;

const PRC_DOMAIN_PATTERN = new RegExp(
  `(?:https?:\\/\\/|@|\\b[a-z0-9-]+(?:\\.[a-z0-9-]+)*)\\.(?:cn|${PRC_DOMAINS.map((d) =>
    d.replaceAll('.', '\\.')
  ).join('|')})(?=$|[^a-z0-9-])`,
  'i'
);

const PRC_HOST_EXACT_PATTERN = new RegExp(
  `(?:^|\\.)(?:cn|${PRC_DOMAINS.map((d) => d.replaceAll('.', '\\.')).join('|')})$`,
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

export const SURFACE_REQUIRED_FILES: Readonly<Record<SurfaceId, readonly string[]>> = {
  openai: ['.codex/config.toml', 'chatgpt-app.json', 'skills/guildalf/SKILL.md'],
  claude: ['.claude-plugin/plugin.json', '.mcp.json', 'skills/guildalf/SKILL.md'],
  'm365-copilot': ['m365-copilot-manifest.json', 'OAUTH-PKCE.md'],
  antigravity: ['plugin.json', 'mcp_config.json', 'rules/AGENTS.md', 'skills/guildalf/SKILL.md'],
  devin: ['mcp_config.json', 'skills/guildalf/SKILL.md'],
  opencode: ['package.json', 'opencode.json', 'skills/guildalf/SKILL.md'],
  'grok-build': ['mcp.json', 'skills/guildalf/SKILL.md'],
  lmstudio: ['mcp.json'],
  anythingllm: ['anythingllm_mcp_servers.json'],
  goose: ['config.yaml'],
  zed: ['extension.toml', 'settings.json'],
  copilot: ['mcp-config.json'],
  'mcp-registry': ['server.json', '.well-known/oauth-protected-resource', 'OAUTH-SPEC.md'],
};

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

function buildM365OAuthNotes(mcpUrl: string, protectedResourceUrl: string): string {
  return [
    '# Guildalf Microsoft 365 Copilot OAuth 2.1 PKCE Setup',
    '',
    `- **Remote MCP Endpoint**: \`${mcpUrl}\``,
    `- **RFC 9728 Protected Resource Metadata**: \`${protectedResourceUrl}\``,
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

function buildRegistryOAuthSpec(mcpUrl: string, protectedResourceUrl: string): string {
  return [
    '# Guildalf Official MCP Registry and RFC 9728 OAuth 2.1 Spec',
    '',
    `- **Registry ID**: \`${EXPECTED_SERVER_NAME}\``,
    `- **Transport**: Streamable HTTP (\`${mcpUrl}\`)`,
    `- **Protected Resource Metadata (RFC 9728)**: \`${protectedResourceUrl}\``,
    '- **Flow**: OAuth 2.1 Authorization Code + PKCE (`S256`), Bearer token in `Authorization` header only.',
    '- **Tool Safety**: All 4 tools declare `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`.',
    '',
  ].join('\n');
}

function emitFile(outDir: string, relPath: string, content: string, files: string[]): void {
  const target = join(outDir, relPath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content, 'utf8');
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
  const protectedResourceUrl = `${origin}/.well-known/oauth-protected-resource`;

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
  const baseMeta = buildProtectedResourceMetadata({ SITE_URL: origin });
  const protectedResourcePayload = {
    ...baseMeta,
    resource: mcpUrl,
  };

  // 1) OpenAI ChatGPT / Codex
  emitFile(
    outDir,
    'openai/.codex/config.toml',
    [
      '# Guildalf MCP server configuration for OpenAI Codex CLI and IDE',
      '',
      '[mcp_servers.guildalf]',
      `url = "${mcpUrl}"`,
      '',
    ].join('\n'),
    files
  );
  emitJson(
    outDir,
    'openai/chatgpt-app.json',
    {
      $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
      name: 'guildalf',
      version: PLUGIN_VERSION,
      description: serverManifest.description,
      license: 'Apache-2.0',
      homepage: origin,
      repository: EXPECTED_REPO_URL,
      mcp: {
        transport: 'streamable-http',
        url: mcpUrl,
        oauth_protected_resource: protectedResourceUrl,
      },
      extensions: {
        'com.openai': {
          onboardingSkill: './skills/guildalf/SKILL.md',
          interface: {
            displayName: 'Guildalf',
            shortDescription: 'Founder halls, L0-L5 mountain tiers, and 30-day Sparks.',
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
  emitFile(outDir, 'openai/skills/guildalf/SKILL.md', skillMarkdown, files);

  // 2) Claude Desktop / Cowork
  emitJson(
    outDir,
    'claude/.claude-plugin/plugin.json',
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
    'claude/.mcp.json',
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
  emitFile(outDir, 'claude/skills/guildalf/SKILL.md', skillMarkdown, files);

  // 3) Microsoft 365 Copilot
  emitJson(
    outDir,
    'm365-copilot/m365-copilot-manifest.json',
    {
      $schema: 'https://developer.microsoft.com/en-us/json-schemas/teams/v1.30/MicrosoftTeams.schema.json',
      manifestVersion: '1.30',
      name: {
        short: 'Guildalf',
        full: 'Guildalf Founder Community for Colorado Startups',
      },
      version: PLUGIN_VERSION,
      description: {
        short: 'Founder halls, L0-L5 tiers, and 30-day Sparks.',
        full: serverManifest.description,
      },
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
  emitFile(outDir, 'm365-copilot/OAUTH-PKCE.md', buildM365OAuthNotes(mcpUrl, protectedResourceUrl), files);

  // 4) Antigravity Desktop
  emitJson(
    outDir,
    'antigravity/plugin.json',
    {
      $schema: 'https://antigravity.google/schemas/v1/plugin.json',
      name: 'guildalf',
      displayName: 'Guildalf',
      version: PLUGIN_VERSION,
      description: serverManifest.description,
      suggestedPrompts: [
        'List Guildalf halls and highlight active Colorado regional hubs',
        'Explain the Guildalf L0-L5 progression ladder and private-dollar rule',
        'Show the current 30-day Sparks leaderboard without financial figures',
      ],
      category: ['Community', 'Developer Tools'],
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
    'antigravity/mcp_config.json',
    {
      mcpServers: {
        guildalf: {
          serverUrl: mcpUrl,
        },
      },
    },
    files
  );
  emitFile(outDir, 'antigravity/rules/AGENTS.md', buildAntigravityRulesMarkdown(mcpUrl), files);
  emitFile(outDir, 'antigravity/skills/guildalf/SKILL.md', skillMarkdown, files);

  // 5) Devin Desktop
  emitJson(
    outDir,
    'devin/mcp_config.json',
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
  emitFile(outDir, 'devin/skills/guildalf/SKILL.md', skillMarkdown, files);

  // 6) OpenCode Desktop
  emitJson(
    outDir,
    'opencode/package.json',
    {
      name: 'guildalf-opencode-plugin',
      version: PLUGIN_VERSION,
      description: serverManifest.description,
      license: 'Apache-2.0',
      repository: {
        type: 'git',
        url: `${EXPECTED_REPO_URL}.git`,
      },
      homepage: origin,
      keywords: ['guildalf', 'opencode', 'mcp', 'agentskills'],
      files: ['opencode.json', 'skills/'],
    },
    files
  );
  emitJson(
    outDir,
    'opencode/opencode.json',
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
  emitFile(outDir, 'opencode/skills/guildalf/SKILL.md', skillMarkdown, files);

  // 7) Grok Build
  emitJson(
    outDir,
    'grok-build/mcp.json',
    {
      mcpServers: {
        guildalf: {
          url: mcpUrl,
        },
      },
    },
    files
  );
  emitFile(outDir, 'grok-build/skills/guildalf/SKILL.md', skillMarkdown, files);

  // 8) LM Studio
  emitJson(
    outDir,
    'lmstudio/mcp.json',
    {
      mcpServers: {
        guildalf: {
          url: mcpUrl,
        },
      },
    },
    files
  );

  // 9) AnythingLLM
  emitJson(
    outDir,
    'anythingllm/anythingllm_mcp_servers.json',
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

  // 10) Goose Desktop
  emitFile(
    outDir,
    'goose/config.yaml',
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

  // 11) Zed Desktop
  emitFile(
    outDir,
    'zed/extension.toml',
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
  emitJson(
    outDir,
    'zed/settings.json',
    {
      context_servers: {
        guildalf: {
          url: mcpUrl,
        },
      },
    },
    files
  );

  // 12) GitHub / VS Code Copilot CLI
  emitJson(
    outDir,
    'copilot/mcp-config.json',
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

  // 13) Official MCP Registry & Enterprise
  emitFile(outDir, 'mcp-registry/server.json', `${JSON.stringify(serverManifest, null, 2)}\n`, files);
  emitJson(outDir, 'mcp-registry/.well-known/oauth-protected-resource', protectedResourcePayload, files);
  emitFile(outDir, 'mcp-registry/OAUTH-SPEC.md', buildRegistryOAuthSpec(mcpUrl, protectedResourceUrl), files);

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
    if (base === 'agents.md' && relPath !== 'antigravity/rules/AGENTS.md') {
      errors.push(`${relPath}: excluded AGENTS.md leaked outside antigravity/rules/AGENTS.md`);
    }

    const fullPath = join(resolvedOut, relPath);
    const text = readFileSync(fullPath, 'utf8');
    errors.push(...scanForbiddenContent(text, relPath));

    if (repoAgentsContent && text.includes(repoAgentsContent)) {
      errors.push(`${relPath}: contains content copied from repo AGENTS.md`);
    }
    if (repoClaudeContent && text.includes(repoClaudeContent)) {
      errors.push(`${relPath}: contains content copied from repo CLAUDE.md`);
    }

    if (relPath.endsWith('.json') || relPath === 'mcp-registry/.well-known/oauth-protected-resource') {
      try {
        const parsed = JSON.parse(text) as unknown;
        if (relPath === 'mcp-registry/server.json') {
          errors.push(...validateServerManifest(parsed, text));
        }
        if (relPath === 'mcp-registry/.well-known/oauth-protected-resource') {
          if (!isPlainObject(parsed) || typeof parsed.resource !== 'string' || !Array.isArray(parsed.authorization_servers)) {
            errors.push(`${relPath}: invalid RFC 9728 protected resource metadata payload`);
          }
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

export function runCheck(options: CheckOptions = {}): { ok: boolean; errors: string[]; result?: PackageResult } {
  const repoRoot = resolve(options.repoRoot || getDefaultRepoRoot());
  const errors: string[] = [];

  const tempDir = options.outDir ? undefined : mkdtempSync(join(tmpdir(), 'guildalf-plugins-check-'));
  const targetOutDir = resolve(options.outDir || (tempDir as string));

  try {
    const result = packagePlugins({
      outDir: targetOutDir,
      mcpUrl: options.mcpUrl || DEFAULT_MCP_URL,
      repoRoot,
    });
    errors.push(...validateEmittedArtifacts(targetOutDir, { repoRoot }));
    return { ok: errors.length === 0, errors, result };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
    return { ok: false, errors };
  } finally {
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }
}

interface ParsedCliArgs {
  check: boolean;
  outDir?: string;
  mcpUrl?: string;
  help: boolean;
}

function parseCliArgs(argv: string[]): ParsedCliArgs {
  const parsed: ParsedCliArgs = { check: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') {
      parsed.check = true;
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
      'Usage: node scripts/package-plugins.ts [--out <dir>] [--mcp-url <https://.../mcp>] [--check]'
    );
    return;
  }

  if (!args.check && !args.outDir) {
    console.error('Specify --out <dir> and/or --check.');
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
    })
  );
}

const isEntrypoint =
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntrypoint) {
  main();
}
