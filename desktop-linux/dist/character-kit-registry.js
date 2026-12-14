// SPDX-License-Identifier: Apache-2.0
// Pure portable ESM interface over registry/ai-clients.json (Cloudflare Workers, webviews, and Node >=24).

const registryData = {
  "schemaVersion": "1.0.0",
  "checkedAt": "2026-12-14",
  "clients": [
    {
      "id": "devin",
      "aliases": [],
      "name": "Devin Desktop",
      "configPath": "~/.config/devin/mcp_config.json",
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://docs.devin.ai",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": "devin mcp add -s user {slug} {url}",
      "stdioCliTemplate": "devin mcp add -s user {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Copy and run devin mcp add in your terminal.",
        "Register {name} under user scope for Devin Desktop.",
        "Approve sign-in in the {name} app window when prompted."
      ]
    },
    {
      "id": "claude",
      "aliases": ["claude-desktop", "claude-code", "cowork"],
      "name": "Claude Desktop / Cowork / Code",
      "configPath": "claude_desktop_config.json",
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://support.claude.com",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": "claude mcp add --transport http {slug} {url}",
      "stdioCliTemplate": "claude mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Open Customize, Connectors, and Add custom connector.",
        "Paste your {name} MCP URL and keep OAuth with DCR enabled.",
        "Click Connect and approve sign-in in the {name} app window."
      ]
    },
    {
      "id": "antigravity",
      "aliases": ["gemini", "agy"],
      "name": "Antigravity / Gemini",
      "configPath": "~/.gemini/config/mcp_config.json",
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://antigravity.google/docs",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": "agy mcp add --type http {slug} {url}",
      "stdioCliTemplate": "agy mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Run agy mcp add or open Connected Apps.",
        "Paste your {name} MCP URL and continue OAuth sign-in.",
        "Approve sign-in in the {name} app window when connected."
      ]
    },
    {
      "id": "zed",
      "aliases": [],
      "name": "Zed",
      "configPath": "~/.config/zed/settings.json",
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://zed.dev/docs/assistant/model-context-protocol",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "zedContextServers",
      "stepsTemplate": [
        "Open ~/.config/zed/settings.json in Zed.",
        "Paste context_servers.{slug} with your {name} MCP URL.",
        "Open Agent Panel and approve sign-in when prompted."
      ]
    },
    {
      "id": "opencode",
      "aliases": [],
      "name": "OpenCode",
      "configPath": "~/.config/opencode/opencode.json",
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://opencode.ai/docs/mcp-servers",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": "opencode mcp add --global --url {url} {slug}",
      "stdioCliTemplate": "opencode mcp add --global {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "opencodeMcp",
      "stepsTemplate": [
        "Run opencode mcp add or edit mcp.{slug} in opencode.json.",
        "Keep type remote for OAuth connections.",
        "Approve OAuth sign-in in the {name} app window."
      ]
    },
    {
      "id": "goose",
      "aliases": [],
      "name": "Goose",
      "configPath": "~/.config/goose/config.yaml",
      "configFormat": "yaml",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://block.github.io/goose/docs/getting-started/using-extensions",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": "goose://extension?url={encodedUrl}&type=streamable_http&id={slug}&name={encodedName}",
      "remoteConfigKind": "gooseYaml",
      "stepsTemplate": [
        "Click Launch in Goose or copy the YAML snippet into ~/.config/goose/config.yaml.",
        "Confirm type streamable_http with uri set to your {name} MCP URL.",
        "Approve sign-in in the {name} app window when Goose connects."
      ]
    },
    {
      "id": "ollama",
      "aliases": ["ollmcp"],
      "name": "Ollama",
      "configPath": "~/.ollama/mcp_config.json",
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://ollama.com",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": "ollmcp mcp add --transport http {slug} {url}",
      "stdioCliTemplate": "ollmcp mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Run ollmcp mcp add or pair via your configured MCP host.",
        "Use your {name} MCP URL or stdio package command.",
        "Approve sign-in in the {name} app window when connected."
      ]
    },
    {
      "id": "m365-copilot",
      "aliases": ["copilot"],
      "name": "Microsoft 365 Copilot",
      "configPath": "Teams Developer Portal",
      "configFormat": "portal",
      "transports": ["streamable-http"],
      "storeSafe": true,
      "docUrl": "https://learn.microsoft.com/microsoft-365-copilot/extensibility/",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Register OAuth in Teams Developer Portal using your {name} metadata.",
        "Build and upload the Microsoft 365 Copilot agent ZIP package.",
        "Approve sign-in in the {name} app window."
      ]
    },
    {
      "id": "openai",
      "aliases": ["chatgpt", "codex"],
      "name": "OpenAI ChatGPT / Codex CLI",
      "configPath": "~/.codex/config.toml",
      "configFormat": "toml",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://developers.openai.com/codex/mcp",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": "codex mcp add {slug} --url {url}",
      "stdioCliTemplate": "codex mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "tomlMcpServers",
      "stepsTemplate": [
        "Run codex mcp add or add an MCP connector in ChatGPT Settings.",
        "Point the connector to your {name} /mcp address.",
        "Approve OAuth sign-in in the {name} app window."
      ]
    },
    {
      "id": "grok",
      "aliases": ["grok-build"],
      "name": "xAI Grok Build",
      "configPath": "~/.grok/config.toml",
      "configFormat": "toml",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://docs.x.ai",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": "grok mcp add --transport http {slug} {url}",
      "stdioCliTemplate": "grok mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "tomlMcpServers",
      "stepsTemplate": [
        "Run grok mcp add --transport http {slug} <url> or edit ~/.grok/config.toml.",
        "Keep [mcp_servers.{slug}] pointed at your {name} /mcp URL.",
        "Approve sign-in in the {name} app window when Grok connects."
      ]
    },
    {
      "id": "github-copilot",
      "aliases": ["vscode", "copilot-vscode"],
      "name": "GitHub Copilot",
      "configPath": ".vscode/mcp.json",
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://code.visualstudio.com/docs/copilot/chat/mcp-servers",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "vscodeServers",
      "stepsTemplate": [
        "Open .vscode/mcp.json or your VS Code MCP settings.",
        "Add servers.{slug} with type http and your {name} MCP URL.",
        "Start the server and approve sign-in when prompted."
      ]
    },
    {
      "id": "cursor",
      "aliases": [],
      "name": "Cursor",
      "configPath": "~/.cursor/mcp.json",
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://docs.cursor.com/context/model-context-protocol",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Open Cursor Settings, MCP, and edit ~/.cursor/mcp.json.",
        "Paste mcpServers.{slug} with your {name} /mcp URL.",
        "Approve sign-in in the {name} app window when Cursor connects."
      ]
    },
    {
      "id": "windsurf",
      "aliases": [],
      "name": "Windsurf",
      "configPath": "~/.codeium/windsurf/mcp_config.json",
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://docs.windsurf.com/windsurf/mcp",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "windsurfServerUrl",
      "stepsTemplate": [
        "Open ~/.codeium/windsurf/mcp_config.json in Windsurf.",
        "Paste mcpServers.{slug} with serverUrl set to your {name} URL.",
        "Approve sign-in on first connection."
      ]
    },
    {
      "id": "lmstudio",
      "aliases": ["anythingllm"],
      "name": "LM Studio / AnythingLLM",
      "configPath": "~/.lmstudio/mcp.json",
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "docUrl": "https://lmstudio.ai/docs/app/plugins/mcp",
      "checkedAt": "2026-12-14",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Open ~/.lmstudio/mcp.json or AnythingLLM MCP settings.",
        "Paste mcpServers.{slug} with your {name} URL or stdio command.",
        "Approve sign-in when your local host connects."
      ]
    }
  ]
};

export const REGISTRY_VERSION = registryData.schemaVersion;
export const CHECKED_AT = registryData.checkedAt;
export const AI_CLIENTS = Object.freeze(registryData.clients);

export const PRC_EXCLUDED_TOKENS = new Set([
  'deepseek',
  'qwen',
  'kimi',
  'moonshot',
  'zhipu',
  'zhipuai',
  'bigmodel',
  'glm',
  'minimax',
  'minimaxi',
  'ernie',
  'doubao',
  'trae',
  'baidu',
  'alibaba',
  'aliyun',
  'alibabacloud',
  'aliyuncs',
  'tencent',
  'bytedance',
  'volces',
  'baichuan',
  'sensetime',
  'lingyiwanwu',
]);

export const PRC_BLOCKED_DOMAINS = Object.freeze([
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
]);

const VALID_CONFIG_FORMATS = new Set(['json', 'toml', 'yaml', 'portal']);
const VALID_TRANSPORTS = new Set(['streamable-http', 'stdio']);
const VALID_REMOTE_KINDS = new Set([
  'mcpServers',
  'zedContextServers',
  'opencodeMcp',
  'gooseYaml',
  'tomlMcpServers',
  'vscodeServers',
  'windsurfServerUrl',
]);
const ALLOWED_DEEPLINK_VARS = new Set(['slug', 'encodedUrl', 'encodedName']);
const FORBIDDEN_URL_SCHEMES = new Set(['javascript', 'data', 'vbscript', 'file', 'blob', 'about', 'http']);
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PACKAGE_RE = /^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SCHEME_RE = /^([a-z][a-z0-9+.-]{1,31}):\/\//;
const PLACEHOLDER_RE = /\{([a-zA-Z0-9_]+)\}/g;
const UNSAFE_CLI_CHARS = new Set(['`', '$', '\\', ';', '|', '&', '<', '>', '(', ')', '{', '}', '!', '*', '?', '"', "'", '\r', '\n', '\t', ' ']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasControlOrLoneSurrogate(text) {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) {
      return true;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (Number.isNaN(next) || next < 0xdc00 || next > 0xdfff) {
        return true;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function tokenizeWords(input) {
  const words = [];
  let current = '';
  const lower = input.toLowerCase();
  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower.charCodeAt(i);
    const isAlnum = (ch >= 48 && ch <= 57) || (ch >= 97 && ch <= 122);
    if (isAlnum) {
      current += lower[i];
    } else if (current) {
      words.push(current);
      current = '';
    }
  }
  if (current) words.push(current);
  return words;
}

function stripTrailingDots(value) {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 46) {
    end -= 1;
  }
  return value.slice(0, end);
}

function isBlockedPrcHost(hostname) {
  const normalized = stripTrailingDots(String(hostname || '').trim().toLowerCase());
  if (!normalized) return false;
  if (normalized === 'cn' || normalized.endsWith('.cn')) return true;
  if (PRC_BLOCKED_DOMAINS.some((domain) => normalized === domain || normalized.endsWith(`.${domain}`))) {
    return true;
  }
  return normalized.split('.').some((label) => (
    label.split('-').some((part) => PRC_EXCLUDED_TOKENS.has(part))
  ));
}

function hasUnsafeCliOrControlChars(text) {
  if (hasControlOrLoneSurrogate(text)) return true;
  for (let i = 0; i < text.length; i += 1) {
    if (UNSAFE_CLI_CHARS.has(text[i])) {
      return true;
    }
  }
  return false;
}

const UNSAFE_URI_CHARS = new Set(['`', '$', '\\', ';', '|', '<', '>', '{', '}', '"', "'", ' ']);

function hasUnsafeUriOrControlChars(text) {
  if (hasControlOrLoneSurrogate(text)) return true;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) <= 32 || UNSAFE_URI_CHARS.has(text[i])) {
      return true;
    }
  }
  return false;
}

function isSafeHttpsUrl(rawUrl, opts = {}) {
  if (typeof rawUrl !== 'string' || rawUrl.slice(0, 8).toLowerCase() !== 'https://') {
    return false;
  }
  const unsafe = opts.allowQueryChars ? hasUnsafeUriOrControlChars(rawUrl) : hasUnsafeCliOrControlChars(rawUrl);
  if (unsafe) {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return false;
  }
  return Boolean(parsed.hostname) && !isBlockedPrcHost(parsed.hostname);
}

export function isAllowedAiClient(nameOrId) {
  if (typeof nameOrId !== 'string') return false;
  const raw = nameOrId.trim();
  if (!raw || hasControlOrLoneSurrogate(raw)) return false;
  const words = tokenizeWords(raw);
  if (words.length === 0) return false;
  if (words.some((w) => PRC_EXCLUDED_TOKENS.has(w))) return false;
  const lower = raw.toLowerCase();
  const tokens = lower.split(/[\s/?#:@()[\],;'"<>=\\]+/);
  return !tokens.some((token) => token && isBlockedPrcHost(token));
}

function buildLookup(clients) {
  const byId = new Map();
  const aliasToId = new Map();
  for (const client of clients) {
    byId.set(client.id, client);
    aliasToId.set(client.id, client.id);
    if (Array.isArray(client.aliases)) {
      for (const alias of client.aliases) {
        aliasToId.set(alias, client.id);
      }
    }
  }
  return { byId, aliasToId };
}

const DEFAULT_LOOKUP = buildLookup(AI_CLIENTS);

export function resolveClientId(idOrAlias) {
  const clean = String(idOrAlias || '').trim().toLowerCase();
  if (!clean) return null;
  return DEFAULT_LOOKUP.aliasToId.get(clean) || null;
}

export function getClient(idOrAlias) {
  const canonical = resolveClientId(idOrAlias);
  return canonical ? (DEFAULT_LOOKUP.byId.get(canonical) || null) : null;
}

export function filterClientsForApp(ids) {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new TypeError('filterClientsForApp requires a non-empty array of client IDs');
  }
  const seen = new Set();
  const out = [];
  for (const rawId of ids) {
    if (!isAllowedAiClient(rawId)) {
      throw new TypeError(`China-hosted AI platforms remain excluded: ${rawId}`);
    }
    const resolved = getClient(rawId);
    if (!resolved) {
      throw new TypeError(`Unknown AI client ID: ${rawId}`);
    }
    if (!seen.has(resolved.id)) {
      seen.add(resolved.id);
      out.push(resolved);
    }
  }
  return out;
}

function escapeTomlString(value) {
  return String(value)
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll('\t', '\\t');
}

function escapeYamlDoubleQuoted(value) {
  return escapeTomlString(value);
}

function fillTemplate(template, vars) {
  if (template === null || template === undefined) return null;
  return String(template).replace(PLACEHOLDER_RE, (match, key) => (
    Object.hasOwn(vars, key) ? String(vars[key]) : match
  ));
}

function assertSafeNullableText(value, label) {
  if (value === null) return;
  if (typeof value !== 'string' || !value.trim() || hasControlOrLoneSurrogate(value)) {
    throw new TypeError(`${label} must be null or a non-empty string without control characters`);
  }
}

function assertSafeDeeplinkTemplate(template, label) {
  if (template === null) return;
  if (typeof template !== 'string' || !template.trim() || hasControlOrLoneSurrogate(template)) {
    throw new TypeError(`${label} must be null or a safe deeplink URI template`);
  }
  for (let i = 0; i < template.length; i += 1) {
    if (template.charCodeAt(i) <= 32) {
      throw new TypeError(`${label} cannot contain whitespace`);
    }
  }
  const lower = template.toLowerCase();
  const schemeMatch = SCHEME_RE.exec(lower);
  if (!schemeMatch) {
    throw new TypeError(`${label} must include an explicit URI scheme (e.g. goose://)`);
  }
  const scheme = schemeMatch[1];
  if (FORBIDDEN_URL_SCHEMES.has(scheme)) {
    throw new TypeError(`${label} uses forbidden scheme: ${scheme}`);
  }
  if (scheme === 'https') {
    const sampleUrl = template.replace(PLACEHOLDER_RE, 'demo');
    if (!isSafeHttpsUrl(sampleUrl, { allowQueryChars: true })) {
      throw new TypeError(`${label} https:// target must be a safe non-PRC host`);
    }
  }
  for (const match of template.matchAll(PLACEHOLDER_RE)) {
    if (!ALLOWED_DEEPLINK_VARS.has(match[1])) {
      throw new TypeError(`${label} contains unsafe deeplink placeholder: {${match[1]}}`);
    }
  }
}

function validateClientEntry(client) {
  if (!isPlainObject(client) || typeof client.id !== 'string' || !SLUG_RE.test(client.id)) {
    throw new TypeError(`Invalid client id: ${client?.id}`);
  }
  if (typeof client.name !== 'string' || !client.name.trim() || hasControlOrLoneSurrogate(client.name)) {
    throw new TypeError(`Client ${client.id} name must be a non-empty string without control characters`);
  }
  if (!isAllowedAiClient(client.id) || !isAllowedAiClient(client.name)) {
    throw new TypeError(`Client violates PRC guardrail: ${client.id}`);
  }
  if (!DATE_RE.test(String(client.checkedAt || ''))) {
    throw new TypeError(`Client ${client.id} checkedAt must use YYYY-MM-DD`);
  }
  if (!isSafeHttpsUrl(client.docUrl, { allowQueryChars: true })) {
    throw new TypeError(`Client ${client.id} docUrl must be a safe https:// URL`);
  }
  if (typeof client.configPath !== 'string' || !client.configPath.trim() || hasControlOrLoneSurrogate(client.configPath)) {
    throw new TypeError(`Client ${client.id} configPath must be a non-empty string without control characters`);
  }
  if (!VALID_CONFIG_FORMATS.has(client.configFormat)) {
    throw new TypeError(`Client ${client.id} has invalid configFormat: ${client.configFormat}`);
  }
  if (!VALID_REMOTE_KINDS.has(client.remoteConfigKind)) {
    throw new TypeError(`Client ${client.id} has invalid remoteConfigKind: ${client.remoteConfigKind}`);
  }
  if (!Array.isArray(client.transports) || client.transports.length === 0 || !client.transports.every((t) => VALID_TRANSPORTS.has(t))) {
    throw new TypeError(`Client ${client.id} has invalid transports`);
  }
  if (typeof client.storeSafe !== 'boolean') {
    throw new TypeError(`Client ${client.id} storeSafe must be boolean`);
  }
  if (!Array.isArray(client.aliases)) {
    throw new TypeError(`Client ${client.id} aliases must be an array`);
  }
  for (const alias of client.aliases) {
    if (typeof alias !== 'string' || !SLUG_RE.test(alias) || !isAllowedAiClient(alias)) {
      throw new TypeError(`Client ${client.id} has invalid alias: ${alias}`);
    }
  }
  assertSafeNullableText(client.remoteCliTemplate, `Client ${client.id} remoteCliTemplate`);
  assertSafeNullableText(client.stdioCliTemplate, `Client ${client.id} stdioCliTemplate`);
  assertSafeDeeplinkTemplate(client.deeplinkTemplate, `Client ${client.id} deeplinkTemplate`);
  if (!Array.isArray(client.stepsTemplate)) {
    throw new TypeError(`Client ${client.id} stepsTemplate must be an array`);
  }
  for (let i = 0; i < client.stepsTemplate.length; i += 1) {
    const step = client.stepsTemplate[i];
    if (typeof step !== 'string' || !step.trim() || hasControlOrLoneSurrogate(step)) {
      throw new TypeError(`Client ${client.id} stepsTemplate[${i}] must be a non-empty string without control characters`);
    }
  }
}

function renderRemoteConfig(client, { slug, name, url }) {
  switch (client.remoteConfigKind) {
    case 'mcpServers':
      return JSON.stringify({ mcpServers: { [slug]: { url } } }, null, 2);
    case 'zedContextServers':
      return JSON.stringify({ context_servers: { [slug]: { url } } }, null, 2);
    case 'opencodeMcp':
      return JSON.stringify({ mcp: { [slug]: { type: 'remote', url } } }, null, 2);
    case 'vscodeServers':
      return JSON.stringify({ servers: { [slug]: { type: 'http', url } } }, null, 2);
    case 'windsurfServerUrl':
      return JSON.stringify({ mcpServers: { [slug]: { serverUrl: url } } }, null, 2);
    case 'tomlMcpServers':
      return `[mcp_servers.${slug}]\nurl = "${escapeTomlString(url)}"`;
    case 'gooseYaml':
      return [
        'extensions:',
        `  ${slug}:`,
        `    name: "${escapeYamlDoubleQuoted(name)}"`,
        '    type: streamable_http',
        `    uri: "${escapeYamlDoubleQuoted(url)}"`,
        '    enabled: true',
      ].join('\n');
    default:
      throw new TypeError(`Unsupported remoteConfigKind: ${client.remoteConfigKind}`);
  }
}

function renderStdioConfig(client, { slug, name, pkg }) {
  if (!pkg) return null;
  switch (client.remoteConfigKind) {
    case 'mcpServers':
    case 'windsurfServerUrl':
      return JSON.stringify({ mcpServers: { [slug]: { command: 'npx', args: ['-y', pkg] } } }, null, 2);
    case 'zedContextServers':
      return JSON.stringify({ context_servers: { [slug]: { command: 'npx', args: ['-y', pkg] } } }, null, 2);
    case 'opencodeMcp':
      return JSON.stringify({ mcp: { [slug]: { type: 'local', command: ['npx', '-y', pkg], environment: {} } } }, null, 2);
    case 'vscodeServers':
      return JSON.stringify({ servers: { [slug]: { type: 'stdio', command: 'npx', args: ['-y', pkg] } } }, null, 2);
    case 'tomlMcpServers':
      return `[mcp_servers.${slug}]\ncommand = "npx"\nargs = ["-y", "${escapeTomlString(pkg)}"]`;
    case 'gooseYaml':
      return [
        'extensions:',
        `  ${slug}:`,
        `    name: "${escapeYamlDoubleQuoted(name)}"`,
        '    type: stdio',
        '    cmd: npx',
        '    args:',
        '      - "-y"',
        `      - "${escapeYamlDoubleQuoted(pkg)}"`,
        '    enabled: true',
      ].join('\n');
    default:
      return null;
  }
}

export function renderClientRecipe(clientOrId, appConfig) {
  const client = typeof clientOrId === 'string' ? getClient(clientOrId) : clientOrId;
  if (!client || !isPlainObject(client)) {
    throw new TypeError(`Unknown AI client: ${String(clientOrId)}`);
  }
  validateClientEntry(client);
  if (!isPlainObject(appConfig)) {
    throw new TypeError('appConfig must be an object');
  }
  const slug = String(appConfig.slug || '').trim().toLowerCase();
  if (!SLUG_RE.test(slug)) {
    throw new TypeError(`Invalid appConfig.slug: ${appConfig.slug}`);
  }
  if (typeof appConfig.name !== 'string') {
    throw new TypeError('appConfig.name must be a non-empty string');
  }
  const name = appConfig.name.trim();
  if (!name || hasControlOrLoneSurrogate(name)) {
    throw new TypeError('appConfig.name must be a non-empty string without control characters or unpaired surrogates');
  }
  const url = String(appConfig.mcpUrl || '').trim();
  if (!isSafeHttpsUrl(url)) {
    throw new TypeError(`appConfig.mcpUrl must be a valid non-PRC https:// URL without spaces, quotes, or credentials: ${appConfig.mcpUrl}`);
  }
  let pkg = null;
  if (appConfig.stdioPackage !== undefined && appConfig.stdioPackage !== null && appConfig.stdioPackage !== '') {
    const cleanPkg = String(appConfig.stdioPackage).trim();
    if (!PACKAGE_RE.test(cleanPkg) || cleanPkg.includes('..')) {
      throw new TypeError(`Invalid appConfig.stdioPackage: ${cleanPkg}`);
    }
    pkg = cleanPkg;
  }

  const vars = {
    slug,
    name,
    url,
    pkg: pkg || '',
    encodedUrl: encodeURIComponent(url),
    encodedName: encodeURIComponent(name),
  };

  const supportsStdio = client.transports.includes('stdio');

  return {
    id: client.id,
    name: client.name,
    configPath: client.configPath,
    configFormat: client.configFormat,
    docUrl: client.docUrl,
    checkedAt: client.checkedAt,
    deeplink: fillTemplate(client.deeplinkTemplate, vars),
    remoteCli: fillTemplate(client.remoteCliTemplate, vars),
    stdioCli: supportsStdio && pkg ? fillTemplate(client.stdioCliTemplate, vars) : null,
    remoteConfig: renderRemoteConfig(client, { slug, name, url }),
    stdioConfig: supportsStdio ? renderStdioConfig(client, { slug, name, pkg }) : null,
    steps: client.stepsTemplate.map((step) => fillTemplate(step, vars)),
  };
}

export function validateRegistry(registry = registryData) {
  if (!isPlainObject(registry)) {
    throw new TypeError('Registry must be an object');
  }
  if (typeof registry.schemaVersion !== 'string' || !registry.schemaVersion.trim()) {
    throw new TypeError('Registry missing schemaVersion');
  }
  if (!DATE_RE.test(String(registry.checkedAt || ''))) {
    throw new TypeError('Registry checkedAt must use YYYY-MM-DD');
  }
  if (!Array.isArray(registry.clients) || registry.clients.length === 0) {
    throw new TypeError('Registry clients must be a non-empty array');
  }
  const ids = new Set();
  const aliases = new Set();

  for (const client of registry.clients) {
    validateClientEntry(client);
    if (ids.has(client.id) || aliases.has(client.id)) {
      throw new TypeError(`Duplicate client id or alias collision: ${client.id}`);
    }
    ids.add(client.id);
    aliases.add(client.id);
    for (const alias of client.aliases) {
      if (ids.has(alias) || aliases.has(alias)) {
        throw new TypeError(`Duplicate alias in registry: ${alias}`);
      }
      aliases.add(alias);
    }
  }
  return { count: registry.clients.length, checkedAt: registry.checkedAt };
}
