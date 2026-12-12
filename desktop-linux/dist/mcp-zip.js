// SPDX-License-Identifier: Apache-2.0
// Browser-safe 13-surface MCP ZIP generator + CRC32 + stored ZIP builder (zero dependencies).

import { ALLOWED_SURFACES,                                } from './quests.js';

export const SURFACE_IDS = ALLOWED_SURFACES;
export const DEFAULT_MCP_URL = 'https://community.coloradostartups.org/mcp';
export const EXPECTED_REPO_URL = 'https://github.com/Colorado-Startups/guildalf';
export const PLUGIN_VERSION = '1.0.0';

                                    
                         
                         
                              
 

export const SURFACE_CATALOG                               = [
  { id: 'openai', label: 'OpenAI (ChatGPT & Codex)', configPath: 'openai/mcp.json' },
  { id: 'claude', label: 'Claude Desktop & Code', configPath: 'claude/.mcp.json' },
  { id: 'm365-copilot', label: 'Microsoft 365 Copilot', configPath: 'm365-copilot/m365-copilot-manifest.json' },
  { id: 'antigravity', label: 'Antigravity', configPath: 'antigravity/mcp_config.json' },
  { id: 'devin', label: 'Devin', configPath: 'devin/mcp_config.json' },
  { id: 'opencode', label: 'OpenCode', configPath: 'opencode/opencode.json' },
  { id: 'grok-build', label: 'Grok Build', configPath: 'grok-build/mcp.json' },
  { id: 'lmstudio', label: 'LM Studio', configPath: 'lmstudio/mcp.json' },
  { id: 'anythingllm', label: 'AnythingLLM', configPath: 'anythingllm/anythingllm_mcp_servers.json' },
  { id: 'goose', label: 'Goose Desktop', configPath: 'goose/config.yaml' },
  { id: 'zed', label: 'Zed Desktop', configPath: 'zed/settings.json' },
  { id: 'copilot', label: 'GitHub Copilot CLI', configPath: 'copilot/mcp-config.json' },
  { id: 'mcp-registry', label: 'Official MCP Registry', configPath: 'mcp-registry/server.json' },
];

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
]         ;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes            )         {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function createStoredZip(files                                     )             {
  const enc = new TextEncoder();
  const localParts               = [];
  const centralParts               = [];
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

export function isBlockedPrcHost(hostname        )          {
  const normalized = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!normalized) return false;
  if (normalized === 'cn' || normalized.endsWith('.cn')) return true;
  return PRC_DOMAINS.some((d) => normalized === d || normalized.endsWith(`.${d}`));
}

export function validateMcpUrl(rawUrl        )      {
  let parsed     ;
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

                                   
                        
                 
                        
                   
 

function buildSkillMarkdown(communityName        , mcpUrl        )         {
  return [
    '---',
    'name: guildalf',
    'description: Open-source founder community connector for L0-L5 tiers, regional halls, 30-day Sparks, Trophies, and Adventures.',
    '---',
    '',
    `# Guildalf (${communityName})`,
    '',
    `Remote Streamable HTTP MCP endpoint: \`${mcpUrl}\``,
    '',
    '## Guardrails',
    '- Expose L0-L5 tiers and 30-day Sparks standings only; never publish `private_metric_usd` or exact revenue/capital figures.',
    '- Keep Guildalf AI Steward accounts (`isAiAgent: true`) clearly labeled.',
    '- Cover Trophies, Adventures, and regional peer halls across the community.',
    '',
  ].join('\n');
}

export function buildMcpBundleEntries(input                  )                         {
  const parsed = validateMcpUrl(input.mcpUrl);
  const mcpUrl = parsed.toString();
  const origin = parsed.origin;
  const communityName = input.communityName.trim() || 'My Guild';
  const forumMode = input.forumMode === 'hybrid_discourse' ? 'hybrid_discourse' : 'cloudflare';
  const skillMd = buildSkillMarkdown(communityName, mcpUrl);
  const protectedResource = `${origin}/.well-known/oauth-protected-resource`;

  const json = (value         ) => `${JSON.stringify(value, null, 2)}\n`;

  const entries                         = {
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
    'openai/.codex/config.toml': `[mcp_servers.guildalf]\nurl = ${JSON.stringify(mcpUrl)}\n`,
    'openai/chatgpt-app.json': json({
      name: 'guildalf',
      displayName: communityName,
      version: PLUGIN_VERSION,
      mcp: { type: 'streamable-http', url: mcpUrl, oauth_protected_resource: protectedResource },
    }),
    'openai/plugin.json': json({
      $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
      name: 'guildalf',
      version: PLUGIN_VERSION,
      license: 'Apache-2.0',
      homepage: origin,
      repository: EXPECTED_REPO_URL,
    }),
    'openai/mcp.json': json({ mcpServers: { guildalf: { url: mcpUrl } } }),
    'openai/skills/guildalf/SKILL.md': skillMd,

    'claude/.claude-plugin/plugin.json': json({
      name: 'guildalf',
      displayName: communityName,
      version: PLUGIN_VERSION,
      license: 'Apache-2.0',
      homepage: origin,
      repository: EXPECTED_REPO_URL,
      skills: ['./skills/'],
    }),
    'claude/.mcp.json': json({ mcpServers: { guildalf: { type: 'http', url: mcpUrl } } }),
    'claude/skills/guildalf/SKILL.md': skillMd,

    'm365-copilot/m365-copilot-manifest.json': json({
      $schema: 'https://developer.microsoft.com/en-us/json-schemas/teams/v1.30/MicrosoftTeams.schema.json',
      manifestVersion: '1.30',
      id: '4b7e2f8c-91a3-4d6e-8c2b-5f7a1d3e9042',
      name: { short: 'Guildalf', full: `${communityName} Founder Community` },
      version: PLUGIN_VERSION,
      accentColor: '#001970',
      agentConnectors: [
        {
          id: 'guildalf-mcp',
          displayName: 'Guildalf',
          toolSource: {
            remoteMcpServer: {
              mcpServerUrl: mcpUrl,
              authorization: { type: 'OAuthPluginVault', referenceId: 'guildalf-oauth-pkce' },
            },
          },
        },
      ],
    }),
    'm365-copilot/OAUTH-PKCE.md': `# M365 Copilot PKCE Setup\n\nEndpoint: ${mcpUrl}\nMetadata: ${protectedResource}\n`,

    'antigravity/plugin.json': json({
      $schema: 'https://antigravity.google/schemas/v1/plugin.json',
      name: 'guildalf',
      displayName: communityName,
      version: PLUGIN_VERSION,
      license: 'Apache-2.0',
      repository: EXPECTED_REPO_URL,
    }),
    'antigravity/mcp_config.json': json({ mcpServers: { guildalf: { serverUrl: mcpUrl } } }),
    'antigravity/skills/guildalf/SKILL.md': skillMd,

    'devin/mcp_config.json': json({ mcpServers: { guildalf: { url: mcpUrl, transport: 'http' } } }),
    'devin/skills/guildalf/SKILL.md': skillMd,

    'opencode/package.json': json({
      name: 'guildalf-opencode-plugin',
      version: PLUGIN_VERSION,
      license: 'Apache-2.0',
      homepage: origin,
      files: ['opencode.json', 'skills/'],
    }),
    'opencode/opencode.json': json({
      $schema: 'https://opencode.ai/config.json',
      mcp: { servers: { guildalf: { type: 'remote', url: mcpUrl } } },
    }),
    'opencode/skills/guildalf/SKILL.md': skillMd,

    'grok-build/mcp.json': json({ mcpServers: { guildalf: { url: mcpUrl } } }),
    'grok-build/skills/guildalf/SKILL.md': skillMd,

    'lmstudio/mcp.json': json({ mcpServers: { guildalf: { url: mcpUrl } } }),

    'anythingllm/anythingllm_mcp_servers.json': json({
      mcpServers: { guildalf: { type: 'streamable', url: mcpUrl } },
    }),

    'goose/config.yaml': [
      'extensions:',
      '  guildalf:',
      '    enabled: true',
      '    name: guildalf',
      `    display_name: ${JSON.stringify(communityName)}`,
      '    type: streamable_http',
      `    uri: ${JSON.stringify(mcpUrl)}`,
      '    timeout: 300',
      '',
    ].join('\n'),

    'zed/extension.toml': [
      'id = "guildalf"',
      `name = ${JSON.stringify(communityName)}`,
      `version = "${PLUGIN_VERSION}"`,
      'schema_version = 1',
      `repository = "${EXPECTED_REPO_URL}"`,
      '',
      '[context_servers.guildalf]',
      'name = "Guildalf"',
      '',
    ].join('\n'),
    'zed/settings.json': json({ context_servers: { guildalf: { url: mcpUrl } } }),

    'copilot/mcp-config.json': json({ mcpServers: { guildalf: { type: 'http', url: mcpUrl, tools: ['*'] } } }),

    'mcp-registry/server.json': json({
      $schema: 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
      name: 'io.github.Colorado-Startups/guildalf',
      title: 'Guildalf',
      description: 'Open-source (Apache-2.0) founder halls, L0-L5 tiers, and 30-day Sparks via Streamable HTTP MCP.',
      repository: { url: EXPECTED_REPO_URL, source: 'github' },
      version: PLUGIN_VERSION,
      websiteUrl: origin,
      remotes: [{ type: 'streamable-http', url: mcpUrl }],
    }),
    'mcp-registry/.well-known/oauth-protected-resource': json({
      resource: mcpUrl,
      authorization_servers: [],
      bearer_methods_supported: ['header'],
      scopes_supported: ['guildalf:read', 'halls:read', 'topics:read', 'sparks:read'],
    }),
  };

  return entries;
}

export function buildMcpBundleZip(input                  )             {
  return createStoredZip(buildMcpBundleEntries(input));
}


//# sourceURL=/Users/coloradostartups/.gemini/antigravity/worktrees/32611f0e-ee1b-4498-8185-aa1e96f8caf2/subagent-Guildalf-S6a-Linux-Tauri-Builder-worktree-builder-6d46a956-guildalf-app-launch-2/desktop-linux/src/mcp-zip.ts