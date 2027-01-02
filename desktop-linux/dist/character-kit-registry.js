// GENERATED FROM @colorado-startups/character-kit/registry -- DO NOT EDIT BY HAND
const __aac = (() => {
// SPDX-License-Identifier: Apache-2.0
// Pure portable ESM interface over registry/ai-clients.json and registry/oauth-providers.json.
// Zero node:* imports: safe for Node >=24, Cloudflare Workers (workerd), and WebKit/browsers.

const aiClientsData = {
  "schemaVersion": "1.3.0",
  "checkedAt": "2026-12-31",
  "featured": {
    "open": [
      "hermes",
      "openclaw",
      "opencode",
      "openhands",
      "anythingllm",
      "goose",
      "zed"
    ],
    "closed": [
      "devin",
      "openai",
      "gemini",
      "claude",
      "m365-copilot",
      "grok",
      "codex"
    ]
  },
  "clients": [
    {
      "id": "hermes",
      "aliases": ["hermes-agent", "hermes-desktop", "hermes-cli"],
      "name": "Hermes",
      "configPath": "~/.hermes/config.yaml",
      "configPaths": {
        "darwin": "~/.hermes/config.yaml",
        "linux": "~/.hermes/config.yaml",
        "win32": "%USERPROFILE%\\.hermes\\config.yaml"
      },
      "configFormat": "yaml",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-team",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": true,
      "featuredGroup": "open",
      "featuredRank": 1,
      "licenseNote": "MIT (Nous Research)",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://hermes-agent.org/docs",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": "hermes mcp add {slug} --url {url} --auth oauth",
      "stdioCliTemplate": "hermes mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "hermesYaml",
      "stepsTemplate": [
        "Run hermes mcp add or edit ~/.hermes/config.yaml under mcp_servers.",
        "Complete OAuth sign-in when Hermes opens your browser.",
        "Approve write actions in the {name} app window when prompted."
      ]
    },
    {
      "id": "goose",
      "aliases": ["goose-desktop", "goose-cli"],
      "name": "Goose",
      "configPath": "~/.config/goose/config.yaml",
      "configPaths": {
        "darwin": "~/.config/goose/config.yaml",
        "linux": "$XDG_CONFIG_HOME/goose/config.yaml",
        "win32": "%APPDATA%\\Block\\goose\\config\\config.yaml"
      },
      "configFormat": "yaml",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-team",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": true,
      "recommended": true,
      "featuredGroup": "open",
      "featuredRank": 6,
      "licenseNote": "Apache-2.0 (Block / AAIF)",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://goose-docs.ai",
      "checkedAt": "2026-12-26",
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
      "id": "openclaw",
      "aliases": ["openclaw-desktop", "openclaw-cli"],
      "name": "OpenClaw",
      "configPath": "~/.openclaw/openclaw.json",
      "configPaths": {
        "darwin": "~/.openclaw/openclaw.json",
        "linux": "~/.openclaw/openclaw.json",
        "win32": "%USERPROFILE%\\.openclaw\\openclaw.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-team",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": true,
      "featuredGroup": "open",
      "featuredRank": 2,
      "licenseNote": "MIT",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://openclaw.ai/docs/mcp",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": "openclaw mcp add {slug} --url {url} --transport streamable-http",
      "stdioCliTemplate": "openclaw mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "openclawMcp",
      "stepsTemplate": [
        "Run openclaw mcp add or edit mcp.servers.{slug} in ~/.openclaw/openclaw.json.",
        "Keep transport set to streamable-http and auth set to oauth.",
        "Run openclaw mcp login {slug} and approve write actions in the {name} app window."
      ]
    },
    {
      "id": "openhands",
      "aliases": ["agent-canvas", "openhands-desktop", "openhands-cli"],
      "name": "OpenHands",
      "configPath": "~/.openhands/mcp.json",
      "configPaths": {
        "darwin": "~/.openhands/mcp.json",
        "linux": "~/.openhands/mcp.json",
        "win32": "%USERPROFILE%\\.openhands\\mcp.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-team",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": true,
      "featuredGroup": "open",
      "featuredRank": 4,
      "licenseNote": "MIT (All Hands AI core)",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.openhands.dev",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": "openhands mcp add {slug} --transport http {url}",
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Run openhands mcp add or edit ~/.openhands/mcp.json (or open Customize > MCP Servers in OpenHands Agent Canvas).",
        "Select Streamable HTTP and paste your {name} MCP URL.",
        "Test connection and approve sign-in in the {name} app window."
      ]
    },
    {
      "id": "opencode",
      "aliases": ["opencode-desktop", "opencode-cli"],
      "name": "OpenCode",
      "configPath": "~/.config/opencode/opencode.json",
      "configPaths": {
        "darwin": "~/.config/opencode/opencode.json",
        "linux": "$XDG_CONFIG_HOME/opencode/opencode.json",
        "win32": "%USERPROFILE%\\.config\\opencode\\opencode.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-team",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": true,
      "featuredGroup": "open",
      "featuredRank": 3,
      "licenseNote": "MIT",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://opencode.ai/docs/mcp-servers",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": "opencode mcp add --global --url {url} {slug}",
      "stdioCliTemplate": "opencode mcp add --global {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "opencodeMcp",
      "stepsTemplate": [
        "Run opencode mcp add or edit mcp.{slug} in ~/.config/opencode/opencode.json.",
        "Keep type remote for OAuth connections.",
        "Approve OAuth sign-in in the {name} app window."
      ]
    },
    {
      "id": "mistral-vibe",
      "aliases": ["vibe", "mistral", "vibe-desktop", "vibe-cli", "vibe-acp"],
      "name": "Mistral Vibe",
      "configPath": "~/.vibe/config.toml",
      "configPaths": {
        "darwin": "~/.vibe/config.toml",
        "linux": "~/.vibe/config.toml",
        "win32": "%USERPROFILE%\\.vibe\\config.toml"
      },
      "configFormat": "toml",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-team",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": true,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": "Apache-2.0 (Mistral AI)",
      "authModes": ["pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.mistral.ai/vibe/code/cli/mcp-servers",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "vibeTomlArray",
      "stepsTemplate": [
        "Open ~/.vibe/config.toml and append a [[mcp_servers]] table entry (replacing any empty mcp_servers = [] line).",
        "Set name = \"{slug}\", transport = \"streamable-http\", and url to your {name} MCP URL.",
        "Validate the TOML file and verify the connection in Mistral Vibe Desktop, CLI, or vibe-acp."
      ]
    },
    {
      "id": "kilo",
      "aliases": ["kilo-code", "kilocode", "kilo-desktop", "kilo-cli"],
      "name": "Kilo Code",
      "configPath": "~/.config/kilo/kilo.jsonc",
      "configPaths": {
        "darwin": "~/.config/kilo/kilo.jsonc",
        "linux": "$XDG_CONFIG_HOME/kilo/kilo.jsonc",
        "win32": "%USERPROFILE%\\.config\\kilo\\kilo.jsonc"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-team",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": true,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": "Apache-2.0 (Kilo / Anaconda)",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://kilo.ai/docs/automate/mcp/using-in-kilo-code",
      "checkedAt": "2026-12-30",
      "remoteCliTemplate": "kilo mcp add {slug} --url {url}",
      "stdioCliTemplate": "kilo mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "opencodeMcp",
      "stepsTemplate": [
        "Run kilo mcp add or edit mcp.{slug} in ~/.config/kilo/kilo.jsonc.",
        "Keep type remote with your {name} MCP URL.",
        "Approve sign-in in the {name} app window when prompted."
      ]
    },
    {
      "id": "cline",
      "aliases": ["cline-desktop", "cline-cli"],
      "name": "Cline",
      "configPath": "~/.cline/data/settings/cline_mcp_settings.json",
      "configPaths": {
        "darwin": "~/.cline/data/settings/cline_mcp_settings.json",
        "linux": "~/.cline/data/settings/cline_mcp_settings.json",
        "win32": "%USERPROFILE%\\.cline\\data\\settings\\cline_mcp_settings.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-team",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": true,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": "Apache-2.0 (Cline)",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.cline.bot/mcp/configuring-mcp-servers",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": "cline mcp add --transport http {slug} {url}",
      "stdioCliTemplate": "cline mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "clineStreamableHttp",
      "stepsTemplate": [
        "Run cline mcp add or edit mcpServers.{slug} in ~/.cline/data/settings/cline_mcp_settings.json.",
        "Verify the {name} MCP URL uses Streamable HTTP transport.",
        "Approve sign-in in the {name} app window when Cline connects."
      ]
    },
    {
      "id": "jan",
      "aliases": ["jan-desktop", "jan-cli"],
      "name": "Jan",
      "configPath": "~/jan/settings/mcp_config.json",
      "configPaths": {
        "darwin": "~/Library/Application Support/Jan/data/mcp_config.json",
        "linux": "$XDG_DATA_HOME/Jan/data/mcp_config.json",
        "win32": "%APPDATA%\\Jan\\data\\mcp_config.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-local",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": true,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": "Apache-2.0 (Menlo Research)",
      "authModes": ["pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://jan.ai/docs",
      "checkedAt": "2026-12-30",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServersHttp",
      "stepsTemplate": [
        "Open Settings > MCP Servers in Jan Desktop.",
        "Add {slug} with your {name} MCP URL for offline-first local models.",
        "Approve sign-in in the {name} app window when connected."
      ]
    },
    {
      "id": "zed",
      "aliases": [],
      "name": "Zed",
      "configPath": "~/.config/zed/settings.json",
      "configPaths": {
        "darwin": "~/.config/zed/settings.json",
        "linux": "$XDG_CONFIG_HOME/zed/settings.json",
        "win32": "%APPDATA%\\Zed\\settings.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "ide",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": true,
      "featuredGroup": "open",
      "featuredRank": 7,
      "licenseNote": "GPL-3.0 / Apache-2.0 (Zed)",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": "github",
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://zed.dev/docs/ai/mcp",
      "checkedAt": "2026-12-26",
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
      "id": "anythingllm",
      "aliases": ["anythingllm-desktop"],
      "name": "AnythingLLM",
      "configPath": "~/.config/anythingllm-desktop/storage/plugins/anythingllm_mcp_servers.json",
      "configPaths": {
        "darwin": "~/Library/Application Support/anythingllm-desktop/storage/plugins/anythingllm_mcp_servers.json",
        "linux": "$XDG_CONFIG_HOME/anythingllm-desktop/storage/plugins/anythingllm_mcp_servers.json",
        "win32": "%APPDATA%\\anythingllm-desktop\\storage\\plugins\\anythingllm_mcp_servers.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-local",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": true,
      "featuredGroup": "open",
      "featuredRank": 5,
      "licenseNote": "MIT (Mintplex Labs)",
      "authModes": ["pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.anythingllm.com/mcp-compatibility/overview",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "anythingllmMcp",
      "stepsTemplate": [
        "Open Agent Skills > MCP Servers in AnythingLLM Desktop.",
        "Add mcpServers.{slug} with type set to streamable and your {name} /mcp URL.",
        "Approve sign-in in the {name} app window when connected."
      ]
    },
    {
      "id": "ollama",
      "aliases": ["ollmcp", "mcphost"],
      "name": "Ollama",
      "configPath": "~/.ollama/mcp_config.json",
      "configPaths": {
        "darwin": "~/.ollama/mcp_config.json",
        "linux": "~/.ollama/mcp_config.json",
        "win32": "%USERPROFILE%\\.ollama\\mcp_config.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-local",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": true,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": "MIT (local model engine; pair with ollmcp or any MCP host)",
      "authModes": ["pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://ollama.com",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": "ollmcp mcp add --transport http {slug} {url}",
      "stdioCliTemplate": "ollmcp mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Run Ollama local models on localhost:11434 and pair via OpenCode, Goose, LM Studio, or ollmcp.",
        "Use your {name} MCP URL or stdio package command in the paired MCP host.",
        "Approve sign-in in the {name} app window when connected."
      ]
    },
    {
      "id": "lmstudio",
      "aliases": [],
      "name": "LM Studio",
      "configPath": "~/.lmstudio/mcp.json",
      "configPaths": {
        "darwin": "~/.lmstudio/mcp.json",
        "linux": "~/.lmstudio/mcp.json",
        "win32": "%USERPROFILE%\\.lmstudio\\mcp.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "ide",
      "oss": false,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://lmstudio.ai/docs/app/plugins/mcp",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Open ~/.lmstudio/mcp.json for native Streamable HTTP.",
        "Paste mcpServers.{slug} with your {name} URL or stdio command.",
        "Approve sign-in via built-in OAuth loopback in LM Studio when your local host connects."
      ]
    },
    {
      "id": "open-webui",
      "aliases": ["openwebui"],
      "name": "Open WebUI",
      "configPath": "Admin Settings > Integrations > Connectors",
      "configPaths": null,
      "configFormat": "portal",
      "transports": ["streamable-http"],
      "storeSafe": true,
      "tier": "oss-local",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": "Open WebUI License",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.openwebui.com/features/tools/mcp/",
      "checkedAt": "2026-12-31",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Open Admin Settings > Integrations > Connectors in Open WebUI.",
        "Click Add Connection, choose MCP (Streamable HTTP), and paste your {name} MCP URL.",
        "Select OAuth 2.1 or paste a pairing token, then enable the tool in chat."
      ]
    },
    {
      "id": "continue",
      "aliases": ["continuedev"],
      "name": "Continue",
      "configPath": "~/.continue/config.yaml",
      "configPaths": null,
      "configFormat": "portal",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-team",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": "Apache-2.0",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.continue.dev/customize/deep-dives/mcp",
      "checkedAt": "2026-12-31",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "continueYaml",
      "stepsTemplate": [
        "Open ~/.continue/config.yaml in Continue.",
        "Add {slug} under mcpServers with type streamable-http and your {name} MCP URL.",
        "Complete OAuth 2.1 sign-in or provide a pairing token when prompted."
      ]
    },
    {
      "id": "paperclip",
      "aliases": ["paperclipai"],
      "name": "Paperclip",
      "configPath": "Paperclip MCP Settings",
      "configPaths": null,
      "configFormat": "portal",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-team",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": "MIT",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.paperclip.ing",
      "checkedAt": "2026-12-31",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Open MCP Settings in Paperclip.",
        "Add {slug} with your {name} Streamable HTTP MCP URL.",
        "Complete OAuth 2.1 sign-in or configure a pairing token."
      ]
    },
    {
      "id": "librechat",
      "aliases": ["libre-chat"],
      "name": "LibreChat",
      "configPath": "librechat.yaml",
      "configPaths": null,
      "configFormat": "portal",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "oss-team",
      "oss": true,
      "localOpenWeight": true,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": "MIT",
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://www.librechat.ai/docs/configuration/librechat_yaml/object_structure/mcp_servers",
      "checkedAt": "2026-12-31",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServersHttp",
      "stepsTemplate": [
        "Open librechat.yaml on your LibreChat host.",
        "Add {slug} under mcpServers with type http (Streamable HTTP) and your {name} MCP URL.",
        "Restart LibreChat and enable the tool in chat."
      ]
    },
    {
      "id": "boodlebox",
      "aliases": [],
      "name": "BoodleBox",
      "configPath": "Banks > Connectors",
      "configPaths": null,
      "configFormat": "portal",
      "transports": ["streamable-http"],
      "storeSafe": true,
      "tier": "everyday",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://help.boodlebox.ai/article/connect-mcp-server",
      "checkedAt": "2026-12-29",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Open Banks > Connectors in BoodleBox (requires Boodle Power).",
        "Click Add connection, name it {name}, and paste your {name} MCP URL.",
        "Select the required authentication option and click Add connection."
      ]
    },
    {
      "id": "claude",
      "aliases": ["claude-desktop", "claude-code", "cowork"],
      "name": "Claude",
      "configPath": "claude_desktop_config.json",
      "configPaths": {
        "darwin": "~/Library/Application Support/Claude/claude_desktop_config.json",
        "linux": "$XDG_CONFIG_HOME/Claude/claude_desktop_config.json",
        "win32": "%APPDATA%\\Claude\\claude_desktop_config.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "everyday",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": true,
      "recommended": false,
      "featuredGroup": "closed",
      "featuredRank": 4,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": "claude",
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://support.claude.com",
      "checkedAt": "2026-12-26",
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
      "id": "gemini",
      "aliases": ["gemini-desktop", "gemini-cli"],
      "name": "Gemini",
      "configPath": "~/.gemini/settings.json",
      "configPaths": {
        "darwin": "~/.gemini/settings.json",
        "linux": "~/.gemini/settings.json",
        "win32": "%USERPROFILE%\\.gemini\\settings.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "everyday",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": "closed",
      "featuredRank": 3,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": "google",
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://geminicli.com/docs/tools/mcp-server/",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": "gemini mcp add -t http {slug} {url}",
      "stdioCliTemplate": "gemini mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "geminiHttpUrl",
      "stepsTemplate": [
        "Run gemini mcp add or edit mcpServers.{slug} in ~/.gemini/settings.json.",
        "Add your {name} MCP URL as a custom connector in Gemini Desktop or Workspace Enterprise.",
        "Approve sign-in in the {name} app window when connected."
      ]
    },
    {
      "id": "antigravity",
      "aliases": ["windsurf", "agy", "antigravity-cli"],
      "name": "Antigravity",
      "configPath": "~/.gemini/antigravity/mcp_config.json",
      "configPaths": {
        "darwin": "~/.gemini/antigravity/mcp_config.json",
        "linux": "~/.gemini/antigravity/mcp_config.json",
        "win32": "%USERPROFILE%\\.gemini\\antigravity\\mcp_config.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "everyday",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": true,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": "google",
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://antigravity.google/docs",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": "agy mcp add --type http {slug} {url}",
      "stdioCliTemplate": "agy mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "windsurfServerUrl",
      "stepsTemplate": [
        "Run agy mcp add or open ~/.gemini/antigravity/mcp_config.json.",
        "Paste mcpServers.{slug} with serverUrl set to your {name} MCP URL.",
        "Approve sign-in in the {name} app window when connected."
      ]
    },
    {
      "id": "openai",
      "aliases": ["chatgpt", "chatgpt-desktop"],
      "name": "ChatGPT",
      "configPath": "~/.codex/config.toml",
      "configPaths": {
        "darwin": "~/.codex/config.toml",
        "linux": "~/.codex/config.toml",
        "win32": "%USERPROFILE%\\.codex\\config.toml"
      },
      "configFormat": "toml",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "everyday",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": "closed",
      "featuredRank": 2,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": "chatgpt",
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://platform.openai.com/docs/mcp",
      "checkedAt": "2026-12-27",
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
      "aliases": ["cursor", "cursor-ide", "grok-build", "grok-desktop", "grok-cli"],
      "name": "Grok Build",
      "configPath": "~/.grok/config.toml",
      "configPaths": {
        "darwin": "~/.grok/config.toml",
        "linux": "~/.grok/config.toml",
        "win32": "%USERPROFILE%\\.grok\\config.toml"
      },
      "configFormat": "toml",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "everyday",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": "closed",
      "featuredRank": 6,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": "x",
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.x.ai",
      "checkedAt": "2026-12-26",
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
      "id": "devin",
      "aliases": ["devin-desktop", "devin-cli"],
      "name": "Devin",
      "configPath": "~/.config/devin/mcp_config.json",
      "configPaths": {
        "darwin": "~/.config/devin/mcp_config.json",
        "linux": "$XDG_CONFIG_HOME/devin/mcp_config.json",
        "win32": "%USERPROFILE%\\.config\\devin\\mcp_config.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "ide",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": "closed",
      "featuredRank": 1,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.devin.ai",
      "checkedAt": "2026-12-26",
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
      "id": "github-copilot",
      "aliases": ["vscode", "copilot-vscode", "copilot-cli", "github-copilot-desktop"],
      "name": "GitHub Copilot",
      "configPath": ".vscode/mcp.json",
      "configPaths": {
        "darwin": ".vscode/mcp.json",
        "linux": ".vscode/mcp.json",
        "win32": ".vscode\\mcp.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "ide",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": "github",
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": "copilot mcp add --transport http {slug} {url}",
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
      "id": "m365-copilot",
      "aliases": ["copilot", "microsoft-copilot", "wiqd"],
      "name": "Microsoft Copilot",
      "configPath": "Teams Developer Portal",
      "configPaths": null,
      "configFormat": "portal",
      "transports": ["streamable-http"],
      "storeSafe": true,
      "tier": "everyday",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": "closed",
      "featuredRank": 5,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": "microsoft",
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://learn.microsoft.com/microsoft-365-copilot/extensibility/",
      "checkedAt": "2026-12-26",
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
      "id": "kiro",
      "aliases": ["kiro-ide", "kiro-cli"],
      "name": "Kiro",
      "configPath": "~/.kiro/settings/mcp.json",
      "configPaths": {
        "darwin": "~/.kiro/settings/mcp.json",
        "linux": "~/.kiro/settings/mcp.json",
        "win32": "%USERPROFILE%\\.kiro\\settings\\mcp.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "ide",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://kiro.dev/docs/mcp/configuration/",
      "checkedAt": "2026-12-26",
      "remoteCliTemplate": "kiro-cli mcp add --name {slug} --url {url}",
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Run kiro-cli mcp add or edit mcpServers.{slug} in ~/.kiro/settings/mcp.json.",
        "Verify the {name} MCP URL uses Streamable HTTP transport.",
        "Approve sign-in in the {name} app window when Kiro connects."
      ]
    },
    {
      "id": "codex",
      "aliases": ["codex-desktop", "codex-cli"],
      "name": "Codex",
      "configPath": "~/.codex/config.toml",
      "configPaths": {
        "darwin": "~/.codex/config.toml",
        "linux": "~/.codex/config.toml",
        "win32": "%USERPROFILE%\\.codex\\config.toml"
      },
      "configFormat": "toml",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "ide",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": "closed",
      "featuredRank": 7,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": "chatgpt",
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://developers.openai.com/codex/mcp/",
      "checkedAt": "2026-12-31",
      "remoteCliTemplate": "codex mcp add {slug} --url {url}",
      "stdioCliTemplate": "codex mcp add {slug} -- npx -y {pkg}",
      "deeplinkTemplate": null,
      "remoteConfigKind": "tomlMcpServers",
      "stepsTemplate": [
        "Run codex mcp add or edit ~/.codex/config.toml under [mcp_servers.{slug}].",
        "Point url to your {name} /mcp address.",
        "Approve OAuth sign-in in the {name} app window."
      ]
    },
    {
      "id": "grok-chat",
      "aliases": ["grok-web"],
      "name": "Grok",
      "configPath": "grok.com/connectors",
      "configPaths": null,
      "configFormat": "portal",
      "transports": ["streamable-http"],
      "storeSafe": true,
      "tier": "everyday",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": "x",
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.x.ai",
      "checkedAt": "2026-12-31",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Open grok.com/connectors in Grok.",
        "Choose Add custom remote MCP connector and paste your {name} MCP URL.",
        "Complete OAuth 2.1 sign-in and enable the connector in chat."
      ]
    },
    {
      "id": "perplexity",
      "aliases": ["perplexity-ai", "comet"],
      "name": "Perplexity",
      "configPath": "Plugins > Add custom > Add MCP connector",
      "configPaths": null,
      "configFormat": "portal",
      "transports": ["streamable-http"],
      "storeSafe": true,
      "tier": "everyday",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.perplexity.ai",
      "checkedAt": "2026-12-31",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Open Plugins > Add custom > Add MCP connector > Remote in Perplexity.",
        "Paste your {name} Streamable HTTP MCP URL.",
        "Complete OAuth 2.1 sign-in and toggle the connector On."
      ]
    },
    {
      "id": "jetbrains-ai",
      "aliases": ["jetbrains", "junie", "intellij", "pycharm"],
      "name": "JetBrains AI",
      "configPath": "Settings > Tools > AI Assistant > MCP",
      "configPaths": null,
      "configFormat": "portal",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "ide",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://www.jetbrains.com/help/ai-assistant/mcp.html",
      "checkedAt": "2026-12-31",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Open Settings > Tools > AI Assistant > Model Context Protocol (MCP).",
        "Choose Add HTTP server and enter your {name} MCP URL.",
        "Complete OAuth 2.1 sign-in when JetBrains connects."
      ]
    },
    {
      "id": "raycast",
      "aliases": ["raycast-ai"],
      "name": "Raycast",
      "configPath": "Manage MCP Servers (mcp-config.json)",
      "configPaths": null,
      "configFormat": "portal",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "everyday",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://manual.raycast.com/ai/model-context-protocol",
      "checkedAt": "2026-12-31",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Run Manage MCP Servers in Raycast (or open mcp-config.json).",
        "Add {slug} with your {name} Streamable HTTP MCP URL.",
        "Complete OAuth 2.1 sign-in when Raycast connects."
      ]
    },
    {
      "id": "warp",
      "aliases": ["warp-terminal"],
      "name": "Warp",
      "configPath": "~/.warp/.mcp.json",
      "configPaths": {
        "darwin": "~/.warp/.mcp.json",
        "linux": "~/.warp/.mcp.json",
        "win32": "%USERPROFILE%\\.warp\\.mcp.json"
      },
      "configFormat": "json",
      "transports": ["streamable-http", "stdio"],
      "storeSafe": true,
      "tier": "ide",
      "oss": false,
      "localOpenWeight": false,
      "mcpApps": false,
      "recommended": false,
      "featuredGroup": null,
      "featuredRank": null,
      "licenseNote": null,
      "authModes": ["oauth21_dcr", "pairing_code"],
      "recommendedOAuthProvider": null,
      "fallbackOAuthProviders": ["github", "huggingface", "google"],
      "defaultScopes": ["mcp:read", "mcp:tools"],
      "docUrl": "https://docs.warp.dev/agents/capabilities/mcp/",
      "checkedAt": "2026-12-31",
      "remoteCliTemplate": null,
      "stdioCliTemplate": null,
      "deeplinkTemplate": null,
      "remoteConfigKind": "mcpServers",
      "stepsTemplate": [
        "Open Settings > Agents > MCP servers in Warp or edit ~/.warp/.mcp.json.",
        "Add mcpServers.{slug} with your {name} Streamable HTTP MCP URL.",
        "Approve OAuth 2.1 sign-in when Warp connects."
      ]
    }
  ]
};
const oauthProvidersData = {
  "schemaVersion": "1.0.0",
  "checkedAt": "2026-12-29",
  "providers": [
    {
      "id": "huggingface",
      "label": "Hugging Face",
      "tier": "featured",
      "shortNote": "Open models, datasets & Spaces",
      "authorizeUrl": "https://huggingface.co/oauth/authorize",
      "tokenUrl": "https://huggingface.co/oauth/token",
      "userinfoUrl": "https://huggingface.co/oauth/userinfo",
      "jwksUrl": "https://huggingface.co/oauth/jwks",
      "issuer": "https://huggingface.co",
      "scope": "openid profile email",
      "pkce": true,
      "responseMode": null,
      "clientAuth": "client_secret_basic",
      "oidc": true,
      "docUrl": "https://huggingface.co/docs/hub/oauth",
      "checkedAt": "2026-12-29"
    },
    {
      "id": "apple",
      "label": "Apple",
      "tier": "featured",
      "shortNote": "Sign in with Apple",
      "authorizeUrl": "https://appleid.apple.com/auth/authorize",
      "tokenUrl": "https://appleid.apple.com/auth/token",
      "userinfoUrl": null,
      "jwksUrl": "https://appleid.apple.com/auth/keys",
      "issuer": "https://appleid.apple.com",
      "scope": "name email",
      "pkce": true,
      "responseMode": "form_post",
      "clientAuth": "apple_client_secret_jwt",
      "oidc": true,
      "docUrl": "https://developer.apple.com/documentation/sign_in_with_apple",
      "checkedAt": "2026-12-25"
    },
    {
      "id": "github",
      "label": "GitHub",
      "tier": "featured",
      "shortNote": "Code, open source & Zed",
      "authorizeUrl": "https://github.com/login/oauth/authorize",
      "tokenUrl": "https://github.com/login/oauth/access_token",
      "userinfoUrl": "https://api.github.com/user",
      "jwksUrl": null,
      "issuer": null,
      "scope": "read:user user:email",
      "pkce": true,
      "responseMode": null,
      "clientAuth": "client_secret_post",
      "oidc": false,
      "docUrl": "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps",
      "checkedAt": "2026-12-25"
    },
    {
      "id": "claude",
      "label": "Claude",
      "tier": "ai-app",
      "shortNote": "Sign in with Claude (OIDC)",
      "authorizeUrl": "https://auth.claude.com/oauth/authorize",
      "tokenUrl": "https://auth.claude.com/v1/oauth/token",
      "userinfoUrl": "https://auth.claude.com/v1/oauth/userinfo",
      "jwksUrl": "https://identity.anthropic.com/users/jwks.json",
      "issuer": "https://identity.anthropic.com/users",
      "scope": "openid profile email",
      "pkce": true,
      "responseMode": null,
      "clientAuth": "client_secret_post",
      "oidc": true,
      "docUrl": "https://support.claude.com",
      "checkedAt": "2026-12-25"
    },
    {
      "id": "chatgpt",
      "label": "ChatGPT",
      "tier": "ai-app",
      "shortNote": "Sign in with ChatGPT (OIDC)",
      "authorizeUrl": "https://auth.openai.com/api/accounts/authorize",
      "tokenUrl": "https://auth.openai.com/api/accounts/oauth/token",
      "userinfoUrl": null,
      "jwksUrl": "https://auth.openai.com/.well-known/jwks.json",
      "issuer": "https://auth.openai.com",
      "scope": "openid profile email",
      "pkce": true,
      "responseMode": null,
      "clientAuth": "client_secret_post",
      "oidc": true,
      "docUrl": "https://platform.openai.com/docs",
      "checkedAt": "2026-12-25"
    },
    {
      "id": "google",
      "label": "Google",
      "tier": "ai-app",
      "shortNote": "Antigravity & Gemini",
      "authorizeUrl": "https://accounts.google.com/o/oauth2/v2/auth",
      "tokenUrl": "https://oauth2.googleapis.com/token",
      "userinfoUrl": "https://openidconnect.googleapis.com/v1/userinfo",
      "jwksUrl": "https://www.googleapis.com/oauth2/v3/certs",
      "issuer": "https://accounts.google.com",
      "scope": "openid profile email",
      "pkce": true,
      "responseMode": null,
      "clientAuth": "client_secret_post",
      "oidc": true,
      "docUrl": "https://developers.google.com/identity/openid-connect/openid-connect",
      "checkedAt": "2026-12-29"
    },
    {
      "id": "microsoft",
      "label": "Microsoft",
      "tier": "ai-app",
      "shortNote": "Copilot & Entra / Outlook",
      "authorizeUrl": "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
      "tokenUrl": "https://login.microsoftonline.com/common/oauth2/v2.0/token",
      "userinfoUrl": "https://graph.microsoft.com/v1.0/me",
      "jwksUrl": "https://login.microsoftonline.com/common/discovery/v2.0/keys",
      "issuer": null,
      "scope": "openid profile email User.Read",
      "pkce": true,
      "responseMode": null,
      "clientAuth": "client_secret_post",
      "oidc": true,
      "docUrl": "https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc",
      "checkedAt": "2026-12-29"
    },
    {
      "id": "x",
      "label": "X",
      "tier": "ai-app",
      "shortNote": "Grok Build / X OAuth 2.0",
      "authorizeUrl": "https://x.com/i/oauth2/authorize",
      "tokenUrl": "https://api.x.com/2/oauth2/token",
      "userinfoUrl": "https://api.x.com/2/users/me",
      "jwksUrl": null,
      "issuer": null,
      "scope": "users.read tweet.read",
      "pkce": true,
      "responseMode": null,
      "clientAuth": "client_secret_basic",
      "oidc": false,
      "docUrl": "https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code",
      "checkedAt": "2026-12-25"
    },
    {
      "id": "civitai",
      "label": "CivitAI",
      "tier": "community",
      "shortNote": "Open image & LoRA models",
      "authorizeUrl": "https://auth.civitai.com/api/auth/oauth/authorize",
      "tokenUrl": "https://auth.civitai.com/api/auth/oauth/token",
      "userinfoUrl": "https://auth.civitai.com/api/auth/oauth/userinfo",
      "jwksUrl": null,
      "issuer": null,
      "scope": "UserRead",
      "pkce": true,
      "responseMode": null,
      "clientAuth": "client_secret_post",
      "oidc": false,
      "docUrl": "https://developer.civitai.com/site/oauth/",
      "checkedAt": "2026-12-29"
    },
    {
      "id": "discord",
      "label": "Discord",
      "tier": "community",
      "shortNote": "AI builder servers",
      "authorizeUrl": "https://discord.com/oauth2/authorize",
      "tokenUrl": "https://discord.com/api/oauth2/token",
      "userinfoUrl": "https://discord.com/api/users/@me",
      "jwksUrl": null,
      "issuer": null,
      "scope": "identify email",
      "pkce": true,
      "responseMode": null,
      "clientAuth": "client_secret_post",
      "oidc": false,
      "docUrl": "https://discord.com/developers/docs/topics/oauth2",
      "checkedAt": "2026-12-25"
    },
    {
      "id": "gitlab",
      "label": "GitLab",
      "tier": "community",
      "shortNote": "Open-source repositories",
      "authorizeUrl": "https://gitlab.com/oauth/authorize",
      "tokenUrl": "https://gitlab.com/oauth/token",
      "userinfoUrl": "https://gitlab.com/oauth/userinfo",
      "jwksUrl": "https://gitlab.com/oauth/discovery/keys",
      "issuer": "https://gitlab.com",
      "scope": "openid profile email",
      "pkce": true,
      "responseMode": null,
      "clientAuth": "client_secret_post",
      "oidc": true,
      "docUrl": "https://docs.gitlab.com/integration/oauth_provider/",
      "checkedAt": "2026-12-29"
    },
    {
      "id": "kaggle",
      "label": "Kaggle",
      "tier": "community",
      "shortNote": "Competitions & datasets",
      "authorizeUrl": "https://www.kaggle.com/api/v1/oauth2/authorize",
      "tokenUrl": "https://www.kaggle.com/api/v1/oauth2/token",
      "userinfoUrl": null,
      "jwksUrl": null,
      "issuer": null,
      "scope": "datasets.get:*",
      "pkce": true,
      "responseMode": null,
      "clientAuth": "pkce_public_or_basic",
      "oidc": false,
      "docUrl": "https://www.kaggle.com/docs/api",
      "checkedAt": "2026-12-25"
    },
    {
      "id": "linkedin",
      "label": "LinkedIn",
      "tier": "community",
      "shortNote": "Founder & builder profile",
      "authorizeUrl": "https://www.linkedin.com/oauth/v2/authorization",
      "tokenUrl": "https://www.linkedin.com/oauth/v2/accessToken",
      "userinfoUrl": "https://api.linkedin.com/v2/userinfo",
      "jwksUrl": "https://www.linkedin.com/oauth/openid/jwks",
      "issuer": "https://www.linkedin.com/oauth",
      "scope": "openid profile email",
      "pkce": false,
      "responseMode": null,
      "clientAuth": "client_secret_post",
      "oidc": true,
      "docUrl": "https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2",
      "checkedAt": "2026-12-29"
    },
    {
      "id": "slack",
      "label": "Slack",
      "tier": "community",
      "shortNote": "Workspace OpenID Connect",
      "authorizeUrl": "https://slack.com/openid/connect/authorize",
      "tokenUrl": "https://slack.com/api/openid.connect.token",
      "userinfoUrl": "https://slack.com/api/openid.connect.userInfo",
      "jwksUrl": "https://slack.com/openid/connect/keys",
      "issuer": "https://slack.com",
      "scope": "openid profile email",
      "pkce": false,
      "responseMode": null,
      "clientAuth": "client_secret_post",
      "oidc": true,
      "docUrl": "https://api.slack.com/authentication/sign-in-with-slack",
      "checkedAt": "2026-12-29"
    },
    {
      "id": "orcid",
      "label": "ORCID",
      "tier": "community",
      "shortNote": "AI & academic research ID",
      "authorizeUrl": "https://orcid.org/oauth/authorize",
      "tokenUrl": "https://orcid.org/oauth/token",
      "userinfoUrl": "https://orcid.org/oauth/userinfo",
      "jwksUrl": "https://orcid.org/oauth/jwks",
      "issuer": "https://orcid.org",
      "scope": "openid",
      "pkce": false,
      "responseMode": null,
      "clientAuth": "client_secret_post",
      "oidc": true,
      "docUrl": "https://info.orcid.org/documentation/api-tutorials/",
      "checkedAt": "2026-12-29"
    }
  ]
};

function cloneJsonValue(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneJsonValue(item));
  }
  const copy = {};
  for (const key of Object.keys(value)) {
    Object.defineProperty(copy, key, {
      value: cloneJsonValue(value[key]),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return copy;
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item);
    }
    return Object.freeze(value);
  }
  for (const key of Object.keys(value)) {
    deepFreeze(value[key]);
  }
  return Object.freeze(value);
}

const FROZEN_AI_CLIENTS_DATA = deepFreeze(cloneJsonValue(aiClientsData));
const FROZEN_OAUTH_PROVIDERS_DATA = deepFreeze(cloneJsonValue(oauthProvidersData));

const REGISTRY_VERSION = FROZEN_AI_CLIENTS_DATA.schemaVersion;
const CHECKED_AT = FROZEN_AI_CLIENTS_DATA.checkedAt;
const AI_CLIENTS = FROZEN_AI_CLIENTS_DATA.clients;
const AI_CLIENT_IDS = Object.freeze(AI_CLIENTS.map((client) => client.id));

const OAUTH_PROVIDERS_VERSION = FROZEN_OAUTH_PROVIDERS_DATA.schemaVersion;
const OAUTH_PROVIDERS_CHECKED_AT = FROZEN_OAUTH_PROVIDERS_DATA.checkedAt;
const OAUTH_PROVIDERS = FROZEN_OAUTH_PROVIDERS_DATA.providers;
const OAUTH_PROVIDER_IDS = Object.freeze(OAUTH_PROVIDERS.map((provider) => provider.id));

const CLIENT_TIERS = Object.freeze(['oss-team', 'oss-local', 'everyday', 'ide']);
const FEATURED_GROUPS = Object.freeze(['open', 'closed']);
const CONFIG_PLATFORMS = Object.freeze(['darwin', 'linux', 'win32']);
const AI_CLIENT_AUTH_MODES = Object.freeze(['oauth21_dcr', 'pairing_code']);
const DEFAULT_AI_CONNECTOR_SCOPES = Object.freeze(['mcp:read', 'mcp:tools']);
const OAUTH_PROVIDER_TIERS = Object.freeze(['featured', 'ai-app', 'community']);

const PRC_EXCLUDED_TOKEN_LIST = [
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
];

const PRC_EXCLUDED_TOKEN_SET = new Set(PRC_EXCLUDED_TOKEN_LIST);

function createReadonlySet(values) {
  const set = new Set(values);
  const blockMutation = () => {
    throw new TypeError('Cannot mutate readonly PRC_EXCLUDED_TOKENS set');
  };
  Object.defineProperties(set, {
    add: { value: blockMutation, enumerable: false, writable: false, configurable: false },
    delete: { value: blockMutation, enumerable: false, writable: false, configurable: false },
    clear: { value: blockMutation, enumerable: false, writable: false, configurable: false },
  });
  return Object.freeze(set);
}

const PRC_EXCLUDED_TOKENS = createReadonlySet(PRC_EXCLUDED_TOKEN_LIST);

const PRC_BLOCKED_DOMAINS = Object.freeze([
  'deepseek.com',
  'moonshot.ai',
  'moonshot.cn',
  'zhipuai.cn',
  'zhipuai.com',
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
  'bcebos.com',
  'tencent.com',
  'qcloud.com',
  'huaweicloud.com',
  'sensetime.com',
  'lingyiwanwu.com',
  'gitee.com',
]);

const VALID_CONFIG_FORMATS = new Set(['json', 'toml', 'yaml', 'portal']);
const VALID_CONFIG_PLATFORMS = new Set(CONFIG_PLATFORMS);
const ALLOWED_POSIX_PATH_VARS = new Set(['XDG_CONFIG_HOME', 'XDG_DATA_HOME']);
const ALLOWED_WIN32_PATH_VARS = new Set(['APPDATA', 'LOCALAPPDATA', 'USERPROFILE']);
const POSIX_VAR_PREFIX_RE = /^\$([A-Z0-9_]+)\//;
const WIN32_VAR_PREFIX_RE = /^%([A-Z0-9_]+)%\\/;
const WIN32_DRIVE_PREFIX_RE = /^[A-Za-z]:/;
const VALID_TRANSPORTS = new Set(['streamable-http', 'stdio']);
const VALID_TIERS = new Set(CLIENT_TIERS);
const VALID_FEATURED_GROUPS = new Set(FEATURED_GROUPS);
const VALID_AUTH_MODES = new Set(AI_CLIENT_AUTH_MODES);
const VALID_OAUTH_TIERS = new Set(OAUTH_PROVIDER_TIERS);
const VALID_OAUTH_CLIENT_AUTH = new Set([
  'client_secret_post',
  'client_secret_basic',
  'apple_client_secret_jwt',
  'pkce_public_or_basic',
]);
const VALID_RESPONSE_MODES = new Set(['form_post']);
const VALID_REMOTE_KINDS = new Set([
  'mcpServers',
  'mcpServersHttp',
  'geminiHttpUrl',
  'clineStreamableHttp',
  'anythingllmMcp',
  'openclawMcp',
  'zedContextServers',
  'opencodeMcp',
  'gooseYaml',
  'hermesYaml',
  'continueYaml',
  'tomlMcpServers',
  'vibeTomlArray',
  'vscodeServers',
  'windsurfServerUrl',
]);
const ALLOWED_DEEPLINK_VARS = new Set(['slug', 'encodedUrl', 'encodedName']);
const ALLOWED_DEEPLINK_SCHEMES = new Set(['goose', 'https']);
const FORBIDDEN_URL_SCHEMES = new Set(['javascript', 'data', 'vbscript', 'file', 'blob', 'about', 'http']);
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PACKAGE_RE = /^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SCHEME_RE = /^([a-z][a-z0-9+.-]{1,31}):\/\//;
const PLACEHOLDER_RE = /\{([a-zA-Z0-9_]+)\}/g;
const UNSAFE_CLI_CHARS = new Set(['`', '$', '\\', ';', '|', '&', '<', '>', '(', ')', '{', '}', '!', '*', '?', '"', "'", '\r', '\n', '\t', ' ']);
const UNSAFE_URI_CHARS = new Set(['`', '$', '\\', ';', '|', '<', '>', '{', '}', '"', "'", ' ']);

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
    label.split('-').some((part) => PRC_EXCLUDED_TOKEN_SET.has(part))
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

function isAllowedAiClient(nameOrId) {
  if (typeof nameOrId !== 'string') return false;
  const raw = nameOrId.trim();
  if (!raw || hasControlOrLoneSurrogate(raw)) return false;
  const words = tokenizeWords(raw);
  if (words.length === 0) return false;
  if (words.some((w) => PRC_EXCLUDED_TOKEN_SET.has(w))) return false;
  const lower = raw.toLowerCase();
  const tokens = lower.split(/[\s/?#:@&()[\],;'"<>=\\]+/);
  return !tokens.some((token) => token && isBlockedPrcHost(token));
}

function buildClientLookup(clients) {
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

function buildOAuthLookup(providers) {
  const byId = new Map();
  for (const provider of providers) {
    byId.set(provider.id, provider);
  }
  return byId;
}

const DEFAULT_CLIENT_LOOKUP = buildClientLookup(AI_CLIENTS);
const DEFAULT_OAUTH_LOOKUP = buildOAuthLookup(OAUTH_PROVIDERS);

const FEATURED_OPEN_CLIENT_IDS = Object.freeze([
  ...(Array.isArray(FROZEN_AI_CLIENTS_DATA.featured?.open) ? FROZEN_AI_CLIENTS_DATA.featured.open : []),
]);
const FEATURED_CLOSED_CLIENT_IDS = Object.freeze([
  ...(Array.isArray(FROZEN_AI_CLIENTS_DATA.featured?.closed) ? FROZEN_AI_CLIENTS_DATA.featured.closed : []),
]);
const FEATURED_CLIENT_IDS = Object.freeze([
  ...FEATURED_OPEN_CLIENT_IDS,
  ...FEATURED_CLOSED_CLIENT_IDS,
]);
const FEATURED_OPEN_CLIENTS = Object.freeze(
  FEATURED_OPEN_CLIENT_IDS.map((id) => DEFAULT_CLIENT_LOOKUP.byId.get(id)).filter(Boolean),
);
const FEATURED_CLOSED_CLIENTS = Object.freeze(
  FEATURED_CLOSED_CLIENT_IDS.map((id) => DEFAULT_CLIENT_LOOKUP.byId.get(id)).filter(Boolean),
);

function resolveClientId(idOrAlias) {
  const clean = String(idOrAlias || '').trim().toLowerCase();
  if (!clean) return null;
  return DEFAULT_CLIENT_LOOKUP.aliasToId.get(clean) || null;
}

function getClient(idOrAlias) {
  const canonical = resolveClientId(idOrAlias);
  return canonical ? (DEFAULT_CLIENT_LOOKUP.byId.get(canonical) || null) : null;
}

function isOAuthProviderId(id) {
  if (typeof id !== 'string') return false;
  return DEFAULT_OAUTH_LOOKUP.has(id.trim().toLowerCase());
}

function getOAuthProvider(id) {
  if (typeof id !== 'string') return null;
  const clean = id.trim().toLowerCase();
  if (!clean || hasControlOrLoneSurrogate(clean)) return null;
  return DEFAULT_OAUTH_LOOKUP.get(clean) || null;
}

function filterClientsForApp(ids) {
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
  if (FORBIDDEN_URL_SCHEMES.has(scheme) || !ALLOWED_DEEPLINK_SCHEMES.has(scheme)) {
    throw new TypeError(`${label} uses disallowed scheme: ${scheme}`);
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

function isValidDateString(value) {
  return typeof value === 'string' && DATE_RE.test(value);
}

function validateOAuthProviderEntry(provider) {
  if (!isPlainObject(provider) || typeof provider.id !== 'string' || !SLUG_RE.test(provider.id)) {
    throw new TypeError(`Invalid OAuth provider id: ${provider?.id}`);
  }
  if (typeof provider.label !== 'string' || !provider.label.trim() || hasControlOrLoneSurrogate(provider.label)) {
    throw new TypeError(`OAuth provider ${provider.id} label must be a non-empty string`);
  }
  if (!VALID_OAUTH_TIERS.has(provider.tier)) {
    throw new TypeError(`OAuth provider ${provider.id} has invalid tier: ${provider.tier}`);
  }
  if (typeof provider.shortNote !== 'string' || !provider.shortNote.trim() || hasControlOrLoneSurrogate(provider.shortNote)) {
    throw new TypeError(`OAuth provider ${provider.id} shortNote must be a non-empty string`);
  }
  if (!isSafeHttpsUrl(provider.authorizeUrl, { allowQueryChars: true })) {
    throw new TypeError(`OAuth provider ${provider.id} authorizeUrl must be a safe https:// URL`);
  }
  if (!isSafeHttpsUrl(provider.tokenUrl, { allowQueryChars: true })) {
    throw new TypeError(`OAuth provider ${provider.id} tokenUrl must be a safe https:// URL`);
  }
  for (const optionalUrlField of ['userinfoUrl', 'jwksUrl', 'issuer']) {
    const val = provider[optionalUrlField];
    if (val !== null && val !== undefined && !isSafeHttpsUrl(val, { allowQueryChars: true })) {
      throw new TypeError(`OAuth provider ${provider.id} ${optionalUrlField} must be null or a safe https:// URL`);
    }
  }
  if (!isSafeHttpsUrl(provider.docUrl, { allowQueryChars: true })) {
    throw new TypeError(`OAuth provider ${provider.id} docUrl must be a safe https:// URL`);
  }
  if (typeof provider.scope !== 'string' || !provider.scope.trim() || hasControlOrLoneSurrogate(provider.scope)) {
    throw new TypeError(`OAuth provider ${provider.id} scope must be a non-empty string`);
  }
  if (typeof provider.pkce !== 'boolean') {
    throw new TypeError(`OAuth provider ${provider.id} pkce must be boolean`);
  }
  if (typeof provider.oidc !== 'boolean') {
    throw new TypeError(`OAuth provider ${provider.id} oidc must be boolean`);
  }
  if (provider.responseMode !== null && !VALID_RESPONSE_MODES.has(provider.responseMode)) {
    throw new TypeError(`OAuth provider ${provider.id} has invalid responseMode: ${provider.responseMode}`);
  }
  if (!VALID_OAUTH_CLIENT_AUTH.has(provider.clientAuth)) {
    throw new TypeError(`OAuth provider ${provider.id} has invalid clientAuth: ${provider.clientAuth}`);
  }
  if (!isValidDateString(provider.checkedAt)) {
    throw new TypeError(`OAuth provider ${provider.id} checkedAt must use YYYY-MM-DD`);
  }
  if (!isAllowedAiClient(provider.id) || !isAllowedAiClient(provider.label)) {
    throw new TypeError(`OAuth provider violates PRC guardrail: ${provider.id}`);
  }
}

function validateOAuthProvidersRegistry(registry = FROZEN_OAUTH_PROVIDERS_DATA) {
  if (!isPlainObject(registry)) {
    throw new TypeError('OAuth providers registry must be an object');
  }
  if (typeof registry.schemaVersion !== 'string' || !registry.schemaVersion.trim()) {
    throw new TypeError('OAuth providers registry missing schemaVersion');
  }
  if (!isValidDateString(registry.checkedAt)) {
    throw new TypeError('OAuth providers registry checkedAt must use YYYY-MM-DD');
  }
  if (!Array.isArray(registry.providers) || registry.providers.length === 0) {
    throw new TypeError('OAuth providers registry providers must be a non-empty array');
  }
  const ids = new Set();
  for (const provider of registry.providers) {
    validateOAuthProviderEntry(provider);
    if (ids.has(provider.id)) {
      throw new TypeError(`Duplicate OAuth provider id: ${provider.id}`);
    }
    ids.add(provider.id);
  }
  return { count: registry.providers.length, checkedAt: registry.checkedAt, ids };
}

function groupOAuthProvidersByTier(providers = OAUTH_PROVIDERS) {
  if (!Array.isArray(providers)) {
    throw new TypeError('groupOAuthProvidersByTier requires an array of providers');
  }
  const groups = {
    featured: [],
    'ai-app': [],
    community: [],
  };
  for (const provider of providers) {
    if (!VALID_OAUTH_TIERS.has(provider?.tier)) {
      throw new TypeError(`Invalid OAuth provider tier: ${provider?.tier}`);
    }
    groups[provider.tier].push(provider);
  }
  return groups;
}

function validateConfigPathTemplate(template, platform, clientId) {
  if (template === null) return;
  if (typeof template !== 'string' || !template.trim() || template !== template.trim() || hasControlOrLoneSurrogate(template)) {
    throw new TypeError(`Client ${clientId} configPaths.${platform} must be null or a non-empty trimmed string without control characters`);
  }
  if (platform === 'darwin' || platform === 'linux') {
    if (template.includes('\\') || template.startsWith('/') || template.includes('%')) {
      throw new TypeError(`Client ${clientId} configPaths.${platform} must use portable relative, ~/, or XDG POSIX syntax`);
    }
    let remainder = template;
    if (template.startsWith('$')) {
      const match = POSIX_VAR_PREFIX_RE.exec(template);
      if (!match || !ALLOWED_POSIX_PATH_VARS.has(match[1])) {
        throw new TypeError(`Client ${clientId} configPaths.${platform} uses disallowed env placeholder: ${template}`);
      }
      remainder = template.slice(match[0].length);
      if (remainder.includes('$')) {
        throw new TypeError(`Client ${clientId} configPaths.${platform} contains extra "$" placeholder syntax`);
      }
    } else if (template.includes('$')) {
      throw new TypeError(`Client ${clientId} configPaths.${platform} contains disallowed "$" placeholder syntax`);
    } else if (template.startsWith('~')) {
      if (!template.startsWith('~/')) {
        throw new TypeError(`Client ${clientId} configPaths.${platform} must use "~/" prefix`);
      }
      remainder = template.slice(2);
    }
    const segments = remainder.split('/');
    if (segments.length === 0 || segments.some((seg) => !seg || seg === '.' || seg === '..')) {
      throw new TypeError(`Client ${clientId} configPaths.${platform} contains invalid or traversal path segment: ${template}`);
    }
    return;
  }

  if (template.includes('/') || template.startsWith('\\') || WIN32_DRIVE_PREFIX_RE.test(template) || template.includes('$')) {
    throw new TypeError(`Client ${clientId} configPaths.win32 must use portable relative, ~\\, or %VAR%\\ Windows syntax`);
  }
  let remainder = template;
  if (template.startsWith('%')) {
    const match = WIN32_VAR_PREFIX_RE.exec(template);
    if (!match || !ALLOWED_WIN32_PATH_VARS.has(match[1])) {
      throw new TypeError(`Client ${clientId} configPaths.win32 uses disallowed env placeholder: ${template}`);
    }
    remainder = template.slice(match[0].length);
    if (remainder.includes('%')) {
      throw new TypeError(`Client ${clientId} configPaths.win32 contains extra "%" placeholder syntax`);
    }
  } else if (template.includes('%')) {
    throw new TypeError(`Client ${clientId} configPaths.win32 contains disallowed "%" placeholder syntax`);
  } else if (template.startsWith('~')) {
    if (!template.startsWith('~\\')) {
      throw new TypeError(`Client ${clientId} configPaths.win32 must use "~\\" prefix`);
    }
    remainder = template.slice(2);
  }
  const segments = remainder.split('\\');
  if (segments.length === 0 || segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    throw new TypeError(`Client ${clientId} configPaths.win32 contains invalid or traversal path segment: ${template}`);
  }
}

function validateConfigPaths(configPaths, configFormat, clientId) {
  if (configPaths === undefined || configPaths === null) return;
  if (configFormat === 'portal') {
    throw new TypeError(`Portal client ${clientId} must not define configPaths`);
  }
  if (!isPlainObject(configPaths)) {
    throw new TypeError(`Client ${clientId} configPaths must be null or an object with darwin, linux, and win32 keys`);
  }
  for (const key of Object.keys(configPaths)) {
    if (!VALID_CONFIG_PLATFORMS.has(key)) {
      throw new TypeError(`Client ${clientId} configPaths contains unsupported platform key: ${key}`);
    }
  }
  let nonNullCount = 0;
  for (const platform of CONFIG_PLATFORMS) {
    if (!Object.hasOwn(configPaths, platform)) {
      throw new TypeError(`Client ${clientId} configPaths missing required platform key: ${platform}`);
    }
    const template = configPaths[platform];
    validateConfigPathTemplate(template, platform, clientId);
    if (template !== null) {
      nonNullCount += 1;
    }
  }
  if (nonNullCount === 0) {
    throw new TypeError(`Client ${clientId} configPaths must specify at least one non-null platform template`);
  }
}

function validateClientEntry(client, knownOAuthIds = DEFAULT_OAUTH_LOOKUP) {
  if (!isPlainObject(client) || typeof client.id !== 'string' || !SLUG_RE.test(client.id)) {
    throw new TypeError(`Invalid client id: ${client?.id}`);
  }
  if (typeof client.name !== 'string' || !client.name.trim() || hasControlOrLoneSurrogate(client.name)) {
    throw new TypeError(`Client ${client.id} name must be a non-empty string without control characters`);
  }
  if (!isAllowedAiClient(client.id) || !isAllowedAiClient(client.name)) {
    throw new TypeError(`Client violates PRC guardrail: ${client.id}`);
  }
  if (!isValidDateString(client.checkedAt)) {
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
  validateConfigPaths(client.configPaths, client.configFormat, client.id);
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
  if (client.tier !== undefined && !VALID_TIERS.has(client.tier)) {
    throw new TypeError(`Client ${client.id} has invalid tier: ${client.tier}`);
  }
  for (const flag of ['oss', 'localOpenWeight', 'mcpApps', 'recommended']) {
    if (client[flag] !== undefined && typeof client[flag] !== 'boolean') {
      throw new TypeError(`Client ${client.id} ${flag} must be boolean when provided`);
    }
  }
  const hasFeaturedGroup = client.featuredGroup !== undefined && client.featuredGroup !== null;
  const hasFeaturedRank = client.featuredRank !== undefined && client.featuredRank !== null;
  if (hasFeaturedGroup !== hasFeaturedRank) {
    throw new TypeError(`Client ${client.id} must set both featuredGroup and featuredRank or neither`);
  }
  if (hasFeaturedGroup) {
    if (!VALID_FEATURED_GROUPS.has(client.featuredGroup)) {
      throw new TypeError(`Client ${client.id} has invalid featuredGroup: ${client.featuredGroup}`);
    }
    if (!Number.isInteger(client.featuredRank) || client.featuredRank < 1) {
      throw new TypeError(`Client ${client.id} featuredRank must be a positive integer`);
    }
    if (client.featuredGroup === 'open' && (client.oss !== true || client.localOpenWeight !== true)) {
      throw new TypeError(`Client ${client.id} featuredGroup "open" requires oss: true and localOpenWeight: true`);
    }
    if (client.featuredGroup === 'closed' && (client.oss !== false || client.localOpenWeight !== false)) {
      throw new TypeError(`Client ${client.id} featuredGroup "closed" requires oss: false and localOpenWeight: false`);
    }
  }
  if (client.licenseNote !== undefined) {
    assertSafeNullableText(client.licenseNote, `Client ${client.id} licenseNote`);
  }
  if (!Array.isArray(client.authModes) || client.authModes.length === 0 || !client.authModes.every((m) => VALID_AUTH_MODES.has(m))) {
    throw new TypeError(`Client ${client.id} has invalid authModes`);
  }
  if (client.recommendedOAuthProvider !== null && !knownOAuthIds.has(client.recommendedOAuthProvider)) {
    throw new TypeError(`Client ${client.id} references unknown recommendedOAuthProvider: ${client.recommendedOAuthProvider}`);
  }
  if (!Array.isArray(client.fallbackOAuthProviders) || client.fallbackOAuthProviders.length === 0) {
    throw new TypeError(`Client ${client.id} fallbackOAuthProviders must be a non-empty array`);
  }
  for (const providerId of client.fallbackOAuthProviders) {
    if (typeof providerId !== 'string' || !knownOAuthIds.has(providerId)) {
      throw new TypeError(`Client ${client.id} references unknown fallbackOAuthProvider: ${providerId}`);
    }
  }
  if (!Array.isArray(client.defaultScopes) || client.defaultScopes.length === 0) {
    throw new TypeError(`Client ${client.id} defaultScopes must be a non-empty array`);
  }
  for (const scope of client.defaultScopes) {
    if (typeof scope !== 'string' || !scope.trim() || hasControlOrLoneSurrogate(scope)) {
      throw new TypeError(`Client ${client.id} has invalid scope: ${scope}`);
    }
  }
}

function renderRemoteConfig(client, { slug, name, url }) {
  switch (client.remoteConfigKind) {
    case 'mcpServers':
      return JSON.stringify({ mcpServers: { [slug]: { url } } }, null, 2);
    case 'mcpServersHttp':
      return JSON.stringify({ mcpServers: { [slug]: { type: 'http', url } } }, null, 2);
    case 'geminiHttpUrl':
      return JSON.stringify({ mcpServers: { [slug]: { httpUrl: url } } }, null, 2);
    case 'clineStreamableHttp':
      return JSON.stringify({ mcpServers: { [slug]: { type: 'streamableHttp', url } } }, null, 2);
    case 'anythingllmMcp':
      return JSON.stringify({ mcpServers: { [slug]: { type: 'streamable', url } } }, null, 2);
    case 'openclawMcp':
      return JSON.stringify(
        { mcp: { servers: { [slug]: { url, transport: 'streamable-http', auth: 'oauth' } } } },
        null,
        2,
      );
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
    case 'vibeTomlArray':
      return `[[mcp_servers]]\nname = "${escapeTomlString(slug)}"\ntransport = "streamable-http"\nurl = "${escapeTomlString(url)}"`;
    case 'gooseYaml':
      return [
        'extensions:',
        `  ${slug}:`,
        `    name: "${escapeYamlDoubleQuoted(name)}"`,
        '    type: streamable_http',
        `    uri: "${escapeYamlDoubleQuoted(url)}"`,
        '    enabled: true',
      ].join('\n');
    case 'hermesYaml':
      return [
        'mcp_servers:',
        `  ${slug}:`,
        `    url: "${escapeYamlDoubleQuoted(url)}"`,
        '    auth: oauth',
      ].join('\n');
    case 'continueYaml':
      return [
        'mcpServers:',
        `  - name: "${escapeYamlDoubleQuoted(slug)}"`,
        '    type: streamable-http',
        `    url: "${escapeYamlDoubleQuoted(url)}"`,
      ].join('\n');
    default:
      throw new TypeError(`Unsupported remoteConfigKind: ${client.remoteConfigKind}`);
  }
}

function renderStdioConfig(client, { slug, name, pkg }) {
  if (!pkg) return null;
  switch (client.remoteConfigKind) {
    case 'mcpServers':
    case 'mcpServersHttp':
    case 'geminiHttpUrl':
    case 'clineStreamableHttp':
    case 'anythingllmMcp':
    case 'windsurfServerUrl':
      return JSON.stringify({ mcpServers: { [slug]: { command: 'npx', args: ['-y', pkg] } } }, null, 2);
    case 'openclawMcp':
      return JSON.stringify({ mcp: { servers: { [slug]: { command: 'npx', args: ['-y', pkg] } } } }, null, 2);
    case 'zedContextServers':
      return JSON.stringify({ context_servers: { [slug]: { command: 'npx', args: ['-y', pkg] } } }, null, 2);
    case 'opencodeMcp':
      return JSON.stringify({ mcp: { [slug]: { type: 'local', command: ['npx', '-y', pkg], environment: {} } } }, null, 2);
    case 'vscodeServers':
      return JSON.stringify({ servers: { [slug]: { type: 'stdio', command: 'npx', args: ['-y', pkg] } } }, null, 2);
    case 'tomlMcpServers':
      return `[mcp_servers.${slug}]\ncommand = "npx"\nargs = ["-y", "${escapeTomlString(pkg)}"]`;
    case 'vibeTomlArray':
      return `[[mcp_servers]]\nname = "${escapeTomlString(slug)}"\ntransport = "stdio"\ncommand = "npx"\nargs = ["-y", "${escapeTomlString(pkg)}"]`;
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
    case 'hermesYaml':
      return [
        'mcp_servers:',
        `  ${slug}:`,
        '    command: npx',
        '    args:',
        '      - "-y"',
        `      - "${escapeYamlDoubleQuoted(pkg)}"`,
      ].join('\n');
    case 'continueYaml':
      return [
        'mcpServers:',
        `  - name: "${escapeYamlDoubleQuoted(slug)}"`,
        '    command: npx',
        '    args:',
        '      - "-y"',
        `      - "${escapeYamlDoubleQuoted(pkg)}"`,
      ].join('\n');
    default:
      return null;
  }
}

function renderClientRecipe(clientOrId, appConfig) {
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

  const rawAlias = typeof clientOrId === 'string' ? clientOrId.trim().toLowerCase() : '';
  const remoteClient = rawAlias === 'claude-code'
    ? { ...client, remoteConfigKind: 'mcpServersHttp' }
    : client;

  return {
    id: client.id,
    name: client.name,
    configPath: client.configPath,
    configPaths: client.configPaths ? { ...client.configPaths } : null,
    configFormat: client.configFormat,
    docUrl: client.docUrl,
    checkedAt: client.checkedAt,
    tier: client.tier ?? 'everyday',
    oss: Boolean(client.oss),
    localOpenWeight: Boolean(client.localOpenWeight),
    mcpApps: Boolean(client.mcpApps),
    recommended: Boolean(client.recommended),
    featuredGroup: client.featuredGroup ?? null,
    featuredRank: client.featuredRank ?? null,
    licenseNote: client.licenseNote ?? null,
    authModes: [...client.authModes],
    recommendedOAuthProvider: client.recommendedOAuthProvider ?? null,
    fallbackOAuthProviders: [...client.fallbackOAuthProviders],
    defaultScopes: [...client.defaultScopes],
    deeplink: fillTemplate(client.deeplinkTemplate, vars),
    remoteCli: fillTemplate(client.remoteCliTemplate, vars),
    stdioCli: supportsStdio && pkg ? fillTemplate(client.stdioCliTemplate, vars) : null,
    remoteConfig: renderRemoteConfig(remoteClient, { slug, name, url }),
    stdioConfig: supportsStdio ? renderStdioConfig(client, { slug, name, pkg }) : null,
    steps: client.stepsTemplate.map((step) => fillTemplate(step, vars)),
  };
}

function groupClientsByTier(clients = AI_CLIENTS) {
  if (!Array.isArray(clients)) {
    throw new TypeError('groupClientsByTier requires an array of clients');
  }
  const groups = {
    'oss-team': [],
    'oss-local': [],
    everyday: [],
    ide: [],
  };
  for (const client of clients) {
    const tier = VALID_TIERS.has(client?.tier) ? client.tier : 'everyday';
    groups[tier].push(client);
  }
  return groups;
}

function getFeaturedClients(clients = AI_CLIENTS) {
  if (!Array.isArray(clients)) {
    throw new TypeError('getFeaturedClients requires an array of clients');
  }
  const sortByRank = (a, b) => (a.featuredRank ?? Number.MAX_SAFE_INTEGER) - (b.featuredRank ?? Number.MAX_SAFE_INTEGER);
  const open = clients.filter((client) => client?.featuredGroup === 'open').sort(sortByRank);
  const closed = clients.filter((client) => client?.featuredGroup === 'closed').sort(sortByRank);
  return { open, closed };
}

function validateRegistry(registry = FROZEN_AI_CLIENTS_DATA, oauthRegistry = FROZEN_OAUTH_PROVIDERS_DATA) {
  if (!isPlainObject(registry)) {
    throw new TypeError('Registry must be an object');
  }
  if (typeof registry.schemaVersion !== 'string' || !registry.schemaVersion.trim()) {
    throw new TypeError('Registry missing schemaVersion');
  }
  if (!isValidDateString(registry.checkedAt)) {
    throw new TypeError('Registry checkedAt must use YYYY-MM-DD');
  }
  if (!Array.isArray(registry.clients) || registry.clients.length === 0) {
    throw new TypeError('Registry clients must be a non-empty array');
  }
  const oauthSummary = validateOAuthProvidersRegistry(oauthRegistry);
  const ids = new Set();
  const aliases = new Set();
  const byId = new Map();
  const featuredRanks = {
    open: new Set(),
    closed: new Set(),
  };

  for (const client of registry.clients) {
    validateClientEntry(client, oauthSummary.ids);
    if (ids.has(client.id) || aliases.has(client.id)) {
      throw new TypeError(`Duplicate client id or alias collision: ${client.id}`);
    }
    ids.add(client.id);
    aliases.add(client.id);
    byId.set(client.id, client);
    if (client.featuredGroup) {
      const rankSet = featuredRanks[client.featuredGroup];
      if (rankSet.has(client.featuredRank)) {
        throw new TypeError(`Duplicate featuredRank ${client.featuredRank} in group "${client.featuredGroup}"`);
      }
      rankSet.add(client.featuredRank);
    }
    for (const alias of client.aliases) {
      if (ids.has(alias) || aliases.has(alias)) {
        throw new TypeError(`Duplicate alias in registry: ${alias}`);
      }
      aliases.add(alias);
    }
  }

  let featuredOpenCount = featuredRanks.open.size;
  let featuredClosedCount = featuredRanks.closed.size;

  if (registry.featured !== undefined) {
    if (!isPlainObject(registry.featured)) {
      throw new TypeError('Registry featured must be an object with open and closed arrays');
    }
    const seenFeatured = new Set();
    for (const group of FEATURED_GROUPS) {
      const list = registry.featured[group];
      if (!Array.isArray(list) || list.length === 0) {
        throw new TypeError(`Registry featured.${group} must be a non-empty array`);
      }
      for (let i = 0; i < list.length; i += 1) {
        const featuredId = list[i];
        if (typeof featuredId !== 'string' || !byId.has(featuredId)) {
          throw new TypeError(`Registry featured.${group}[${i}] references unknown client id: ${featuredId}`);
        }
        if (seenFeatured.has(featuredId)) {
          throw new TypeError(`Duplicate featured client id: ${featuredId}`);
        }
        seenFeatured.add(featuredId);
        const client = byId.get(featuredId);
        if (client.featuredGroup !== group || client.featuredRank !== i + 1) {
          throw new TypeError(
            `Featured mismatch for "${featuredId}": expected (${group}, ${i + 1}), got (${client.featuredGroup}, ${client.featuredRank})`,
          );
        }
      }
      if (featuredRanks[group].size !== list.length) {
        throw new TypeError(`Registry featured.${group} count (${list.length}) does not match client metadata (${featuredRanks[group].size})`);
      }
    }
    featuredOpenCount = registry.featured.open.length;
    featuredClosedCount = registry.featured.closed.length;
  }

  return {
    count: registry.clients.length,
    oauthProviderCount: oauthSummary.count,
    featuredOpenCount,
    featuredClosedCount,
    checkedAt: registry.checkedAt,
  };
}

return { REGISTRY_VERSION, CHECKED_AT, AI_CLIENTS, AI_CLIENT_IDS, OAUTH_PROVIDERS_VERSION, OAUTH_PROVIDERS_CHECKED_AT, OAUTH_PROVIDERS, OAUTH_PROVIDER_IDS, CLIENT_TIERS, FEATURED_GROUPS, CONFIG_PLATFORMS, AI_CLIENT_AUTH_MODES, DEFAULT_AI_CONNECTOR_SCOPES, OAUTH_PROVIDER_TIERS, PRC_EXCLUDED_TOKENS, PRC_BLOCKED_DOMAINS, isBlockedPrcHost, isAllowedAiClient, FEATURED_OPEN_CLIENT_IDS, FEATURED_CLOSED_CLIENT_IDS, FEATURED_CLIENT_IDS, FEATURED_OPEN_CLIENTS, FEATURED_CLOSED_CLIENTS, resolveClientId, getClient, isOAuthProviderId, getOAuthProvider, filterClientsForApp, validateOAuthProvidersRegistry, groupOAuthProvidersByTier, renderClientRecipe, groupClientsByTier, getFeaturedClients, validateRegistry };
})();
export const { REGISTRY_VERSION, CHECKED_AT, AI_CLIENTS, AI_CLIENT_IDS, OAUTH_PROVIDERS_VERSION, OAUTH_PROVIDERS_CHECKED_AT, OAUTH_PROVIDERS, OAUTH_PROVIDER_IDS, CLIENT_TIERS, FEATURED_GROUPS, CONFIG_PLATFORMS, AI_CLIENT_AUTH_MODES, DEFAULT_AI_CONNECTOR_SCOPES, OAUTH_PROVIDER_TIERS, PRC_EXCLUDED_TOKENS, PRC_BLOCKED_DOMAINS, isBlockedPrcHost, isAllowedAiClient, FEATURED_OPEN_CLIENT_IDS, FEATURED_CLOSED_CLIENT_IDS, FEATURED_CLIENT_IDS, FEATURED_OPEN_CLIENTS, FEATURED_CLOSED_CLIENTS, resolveClientId, getClient, isOAuthProviderId, getOAuthProvider, filterClientsForApp, validateOAuthProvidersRegistry, groupOAuthProvidersByTier, renderClientRecipe, groupClientsByTier, getFeaturedClients, validateRegistry } = __aac;
// SPDX-License-Identifier: Apache-2.0
// Pure portable ESM facade re-exporting @colorado-startups/ai-application-connectors/registry
// alongside Hero Agent registry/oss-stack.json (Cloudflare Workers, webviews, and Node >=24).


const ossStackData = {
  "schemaVersion": "1.0.0",
  "checkedAt": "2026-12-16",
  "defaultModelIds": [
    "blender-3d",
    "blender-mcp",
    "blender-rigify",
    "gltf-transform",
    "meshoptimizer",
    "ktx2-basis",
    "comfyui-flux2-klein-4b",
    "material-maker",
    "comfyui-mochi-1",
    "threejs-webgl",
    "pixijs-2d",
    "godot-mcp",
    "kokoro-webaudio"
  ],
  "domains": [
    {
      "id": "game-design",
      "name": "Game Design & Physics",
      "description": "Open-source game engines, MCP authoring bridges, and rigid-body physics.",
      "tools": [
        {
          "id": "godot-mcp",
          "name": "Godot MCP",
          "domain": "game-design",
          "license": "MIT",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://docs.godotengine.org",
          "checkedAt": "2026-12-16",
          "summary": "Godot Engine with MCP scene authoring bridge for 2D and 3D games."
        },
        {
          "id": "bevy",
          "name": "Bevy Engine",
          "domain": "game-design",
          "license": "MIT OR Apache-2.0",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://bevyengine.org/learn/",
          "checkedAt": "2026-12-16",
          "summary": "Data-driven Rust ECS game engine with native and WebGPU rendering."
        },
        {
          "id": "rapier-physics",
          "name": "Rapier Physics",
          "domain": "game-design",
          "license": "Apache-2.0",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://rapier.rs/docs/",
          "checkedAt": "2026-12-16",
          "summary": "Deterministic 2D and 3D physics engine for Rust and WebAssembly."
        }
      ]
    },
    {
      "id": "character-3d",
      "name": "3D Character & Geometry",
      "description": "Open-source 3D modeling, generative mesh synthesis, and glTF optimization.",
      "tools": [
        {
          "id": "blender-3d",
          "name": "Blender 3D",
          "domain": "character-3d",
          "license": "GPL-3.0-or-later",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://docs.blender.org",
          "checkedAt": "2026-12-16",
          "summary": "Headless and GUI 3D character sculpting, modeling, and glTF export."
        },
        {
          "id": "blender-mcp",
          "name": "Blender MCP (mcp-for-blender)",
          "domain": "character-3d",
          "license": "GPL-3.0-or-later",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://github.com/ahujasid/blender-mcp",
          "checkedAt": "2026-12-16",
          "summary": "Model Context Protocol bridge for headless and live Blender 3D scene authoring."
        },
        {
          "id": "shap-e-mit",
          "name": "Shap-E",
          "domain": "character-3d",
          "license": "MIT",
          "costUsd": 0,
          "commercialUse": true,
          "deprecated": true,
          "docUrl": "https://github.com/openai/shap-e",
          "checkedAt": "2026-12-16",
          "summary": "MIT-licensed implicit neural 3D asset generator retained for backwards compatibility."
        },
        {
          "id": "gltf-transform",
          "name": "glTF Transform",
          "domain": "character-3d",
          "license": "MIT",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://gltf-transform.dev",
          "checkedAt": "2026-12-16",
          "summary": "CLI and SDK for glTF 2.0 inspection, pruning, quantization, and packing."
        },
        {
          "id": "meshoptimizer",
          "name": "meshoptimizer",
          "domain": "character-3d",
          "license": "MIT",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://meshoptimizer.org",
          "checkedAt": "2026-12-16",
          "summary": "Vertex cache, overdraw, and meshlet compression for fast GPU uploads."
        },
        {
          "id": "ktx2-basis",
          "name": "Basis Universal KTX2",
          "domain": "character-3d",
          "license": "Apache-2.0",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://github.com/BinomialLLC/basis_universal",
          "checkedAt": "2026-12-16",
          "summary": "GPU-compressed KTX2 supercompressed texture transcoder and encoder."
        }
      ]
    },
    {
      "id": "rigging-animation",
      "name": "Rigging & Animation",
      "description": "Open-source skeletal rigging, IK/FK controls, and keyframe export.",
      "tools": [
        {
          "id": "blender-rigify",
          "name": "Blender Rigify",
          "domain": "rigging-animation",
          "license": "GPL-3.0-or-later",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://docs.blender.org/manual/en/latest/addons/rigging/rigify/index.html",
          "checkedAt": "2026-12-16",
          "summary": "Built-in Blender humanoid, quadruped, and facial armature generator."
        }
      ]
    },
    {
      "id": "images-pbr",
      "name": "Images & PBR Materials",
      "description": "Permissive image generation and procedural PBR texture authoring.",
      "tools": [
        {
          "id": "comfyui-flux2-klein-4b",
          "name": "ComfyUI FLUX.2 [klein] 4B",
          "domain": "images-pbr",
          "license": "Apache-2.0",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://huggingface.co/black-forest-labs/FLUX.2-klein-4B",
          "checkedAt": "2026-12-16",
          "summary": "Apache-2.0 compact FLUX.2 [klein] 4B image generation pipeline running inside ComfyUI."
        },
        {
          "id": "comfyui-flux-schnell",
          "name": "ComfyUI FLUX.1 [schnell]",
          "domain": "images-pbr",
          "license": "Apache-2.0",
          "costUsd": 0,
          "commercialUse": true,
          "deprecated": true,
          "docUrl": "https://docs.comfy.org",
          "checkedAt": "2026-12-16",
          "summary": "Apache-2.0 FLUX.1 [schnell] pipeline retained for backwards compatibility."
        },
        {
          "id": "material-maker",
          "name": "Material Maker",
          "domain": "images-pbr",
          "license": "MIT",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://www.materialmaker.org",
          "checkedAt": "2026-12-16",
          "summary": "Procedural node-based PBR albedo, normal, roughness, and metallic baker."
        }
      ]
    },
    {
      "id": "videos-cutscenes",
      "name": "Videos & Cutscenes",
      "description": "Permissive video synthesis and hardware-accelerated transcoding.",
      "tools": [
        {
          "id": "comfyui-mochi-1",
          "name": "ComfyUI Mochi 1",
          "domain": "videos-cutscenes",
          "license": "Apache-2.0",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://github.com/genmoai/mochi",
          "checkedAt": "2026-12-16",
          "summary": "Apache-2.0 open video generation workflow orchestrated via ComfyUI."
        },
        {
          "id": "ffmpeg-webcodecs",
          "name": "FFmpeg & WebCodecs",
          "domain": "videos-cutscenes",
          "license": "LGPL-2.1-or-later",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://ffmpeg.org/documentation.html",
          "checkedAt": "2026-12-16",
          "summary": "Cross-platform cutscene encoding, muxing, and browser WebCodecs playback."
        }
      ]
    },
    {
      "id": "web-3d-interactivity",
      "name": "Web 3D & Interactivity",
      "description": "Browser WebGL and WebGPU 3D engines for interactive character scenes.",
      "tools": [
        {
          "id": "threejs-webgl",
          "name": "Three.js",
          "domain": "web-3d-interactivity",
          "license": "MIT",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://threejs.org/docs/",
          "checkedAt": "2026-12-16",
          "summary": "Lightweight MIT WebGL and WebGPU 3D scene graph and glTF renderer."
        },
        {
          "id": "babylonjs-webgpu",
          "name": "Babylon.js",
          "domain": "web-3d-interactivity",
          "license": "Apache-2.0",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://doc.babylonjs.com",
          "checkedAt": "2026-12-16",
          "summary": "Apache-2.0 WebGPU and WebGL2 real-time engine with PBR and physics."
        },
        {
          "id": "playcanvas-engine",
          "name": "PlayCanvas Engine",
          "domain": "web-3d-interactivity",
          "license": "MIT",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://developer.playcanvas.com",
          "checkedAt": "2026-12-16",
          "summary": "MIT WebGL2 and WebGPU runtime with glTF animation and spatial audio."
        }
      ]
    },
    {
      "id": "vector-2d-ui",
      "name": "Vector, 2D & UI Motion",
      "description": "GPU-accelerated 2D sprites, vector graphics, and interactive state machines.",
      "tools": [
        {
          "id": "pixijs-2d",
          "name": "PixiJS",
          "domain": "vector-2d-ui",
          "license": "MIT",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://pixijs.com/guides",
          "checkedAt": "2026-12-16",
          "summary": "MIT 2D WebGL and WebGPU renderer for sprites, HUDs, and particles."
        },
        {
          "id": "rive-oss-runtime",
          "name": "Rive Open-Source Runtime",
          "domain": "vector-2d-ui",
          "license": "MIT",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://rive.app/docs/runtimes/getting-started",
          "checkedAt": "2026-12-16",
          "summary": "MIT-licensed player runtimes for interactive vector state machines."
        },
        {
          "id": "thorvg-lottie",
          "name": "ThorVG Lottie",
          "domain": "vector-2d-ui",
          "license": "MIT",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://www.thorvg.org",
          "checkedAt": "2026-12-16",
          "summary": "MIT vector graphics and Lottie animation engine in C++ and Wasm."
        }
      ]
    },
    {
      "id": "audio-voice-sfx",
      "name": "Audio, Voice & SFX",
      "description": "Permissive speech synthesis and browser Web Audio SFX pipelines.",
      "tools": [
        {
          "id": "kokoro-webaudio",
          "name": "Kokoro WebAudio",
          "domain": "audio-voice-sfx",
          "license": "Apache-2.0",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://github.com/hexgrad/kokoro",
          "checkedAt": "2026-12-16",
          "summary": "Apache-2.0 compact neural TTS paired with Web Audio spatial mixing."
        },
        {
          "id": "chatterbox-tts",
          "name": "Chatterbox TTS",
          "domain": "audio-voice-sfx",
          "license": "MIT",
          "costUsd": 0,
          "commercialUse": true,
          "docUrl": "https://github.com/resemble-ai/chatterbox",
          "checkedAt": "2026-12-16",
          "summary": "MIT expressive neural voice synthesis model with emotion control."
        }
      ]
    }
  ],
  "communityCappedOptional": [
    {
      "id": "ltx-video",
      "name": "LTX-Video",
      "domain": "videos-cutscenes",
      "license": "LTX-Video Community License",
      "revenueCapUsd": 10000000,
      "revenueCapLabel": "<$10M",
      "costUsd": 0,
      "commercialUse": true,
      "enabledByDefault": false,
      "docUrl": "https://github.com/Lightricks/LTX-Video",
      "checkedAt": "2026-12-16",
      "summary": "Optional video model under <$10M annual revenue cap; disabled by default."
    },
    {
      "id": "ltx-2",
      "name": "LTX-2",
      "domain": "videos-cutscenes",
      "license": "LTX-2 Community License",
      "revenueCapUsd": 10000000,
      "revenueCapLabel": "<$10M",
      "costUsd": 0,
      "commercialUse": true,
      "enabledByDefault": false,
      "deprecated": true,
      "docUrl": "https://github.com/Lightricks/LTX-2",
      "checkedAt": "2026-12-16",
      "summary": "Optional audio-video model under <$10M annual revenue cap; disabled by default and superseded by LTX-2.5."
    },
    {
      "id": "ltx-2.5",
      "name": "LTX-2.5",
      "domain": "videos-cutscenes",
      "license": "LTX-2.x Community License",
      "revenueCapUsd": 10000000,
      "revenueCapLabel": "<$10M",
      "costUsd": 0,
      "commercialUse": true,
      "enabledByDefault": false,
      "docUrl": "https://huggingface.co/Lightricks/LTX-2.5",
      "checkedAt": "2026-12-16",
      "summary": "Optional audio-video model under <$10M annual revenue cap; disabled by default."
    },
    {
      "id": "fish-audio-drama-3",
      "name": "Fish Audio Drama 3",
      "domain": "audio-voice-sfx",
      "license": "Fish Audio Community License v1.0",
      "revenueCapUsd": 500000,
      "revenueCapLabel": "<$500K",
      "costUsd": 0,
      "commercialUse": true,
      "enabledByDefault": false,
      "docUrl": "https://huggingface.co/fishaudio/drama-3",
      "checkedAt": "2026-12-16",
      "summary": "Optional expressive voice dialogue model under <$500K annual revenue cap; disabled by default."
    },
    {
      "id": "stable-audio-open",
      "name": "Stable Audio Open",
      "domain": "audio-voice-sfx",
      "license": "Stability AI Community License",
      "revenueCapUsd": 1000000,
      "revenueCapLabel": "<$1M",
      "costUsd": 0,
      "commercialUse": true,
      "enabledByDefault": false,
      "docUrl": "https://huggingface.co/stabilityai/stable-audio-open-1.0",
      "checkedAt": "2026-12-16",
      "summary": "Optional stereo SFX and music model under <$1M annual revenue cap; disabled by default."
    }
  ],
  "optionalPaidAdapters": {
    "meshy3d": {
      "id": "meshy3d",
      "name": "Meshy 3D",
      "domain": "character-3d",
      "enabledByDefault": false,
      "ossDefaultIds": ["blender-3d", "blender-mcp", "gltf-transform"],
      "docUrl": "https://docs.meshy.ai",
      "checkedAt": "2026-12-16",
      "summary": "Optional paid 3D adapter; disabled by default in favor of $0 OSS Blender 3D, Blender MCP, and glTF Transform."
    },
    "riveEditor": {
      "id": "riveEditor",
      "name": "Rive Editor",
      "domain": "vector-2d-ui",
      "enabledByDefault": false,
      "ossDefaultIds": ["rive-oss-runtime", "pixijs-2d", "thorvg-lottie"],
      "docUrl": "https://rive.app/docs",
      "checkedAt": "2026-12-16",
      "summary": "Optional paid Rive Editor adapter; disabled by default in favor of $0 MIT Rive OSS Runtime, PixiJS, and ThorVG."
    },
    "elevenLabs": {
      "id": "elevenLabs",
      "name": "ElevenLabs",
      "domain": "audio-voice-sfx",
      "enabledByDefault": false,
      "ossDefaultIds": ["kokoro-webaudio", "chatterbox-tts"],
      "docUrl": "https://elevenlabs.io/docs",
      "checkedAt": "2026-12-16",
      "summary": "Optional paid voice adapter; disabled by default in favor of $0 OSS Kokoro WebAudio and Chatterbox TTS."
    },
    "suno": {
      "id": "suno",
      "name": "Suno",
      "domain": "audio-voice-sfx",
      "enabledByDefault": false,
      "ossDefaultIds": ["kokoro-webaudio"],
      "docUrl": "https://suno.com",
      "checkedAt": "2026-12-16",
      "summary": "Optional paid music adapter; disabled by default, falling back to $0 Web Audio SFX and voice synthesis via Kokoro WebAudio (no OSS music generator in default catalog)."
    },
    "briaFibo2": {
      "id": "briaFibo2",
      "name": "Bria Fibo 2.0",
      "domain": "images-pbr",
      "enabledByDefault": false,
      "ossDefaultIds": ["comfyui-flux2-klein-4b", "material-maker"],
      "revenueCapUsd": 2000000,
      "freeCallsPerMonth": 2000,
      "cardRequired": true,
      "overageUsdPerCall": 0.04,
      "fineTuningIncluded": false,
      "attributionRequired": true,
      "docUrl": "https://platform.bria.ai/licensing/pricing?model=fibo-2",
      "checkedAt": "2026-12-16",
      "summary": "Optional paid image adapter (2,000 free calls/month with card, $0.04/call overage, <$2M cap, attribution required); disabled by default in favor of $0 OSS FLUX.2 [klein] 4B and Material Maker."
    }
  },
  "excludedModelTokens": [
    "trellis",
    "unirig",
    "omnigen2",
    "hunyuan3d",
    "hunyuan",
    "triposf",
    "triposr",
    "tripo3d",
    "kling",
    "hailuo",
    "vidu",
    "wan2",
    "wan",
    "cogvideo",
    "seedance",
    "cosyvoice",
    "step-audio",
    "deepseek",
    "qwen",
    "kimi",
    "moonshot",
    "zhipu",
    "zhipuai",
    "bigmodel",
    "glm",
    "minimax",
    "minimaxi",
    "ernie",
    "doubao",
    "trae",
    "baidu",
    "alibaba",
    "aliyun",
    "alibabacloud",
    "aliyuncs",
    "tencent",
    "bytedance",
    "volces",
    "baichuan",
    "sensetime",
    "lingyiwanwu",
    "flux-1-dev",
    "flux-dev",
    "piper1-gpl",
    "ming-image",
    "inclusionai",
    "baai"
  ]
};



const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const OSS_TOOL_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UNSAFE_CLI_CHARS = new Set(['`', '$', '\\', ';', '|', '&', '<', '>', '(', ')', '{', '}', '!', '*', '?', '"', "'", '\r', '\n', '\t', ' ']);
const UNSAFE_URI_CHARS = new Set(['`', '$', '\\', ';', '|', '<', '>', '{', '}', '"', "'", ' ']);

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

function hasUnsafeCliOrControlChars(text) {
  if (hasControlOrLoneSurrogate(text)) return true;
  for (let i = 0; i < text.length; i += 1) {
    if (UNSAFE_CLI_CHARS.has(text[i])) {
      return true;
    }
  }
  return false;
}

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

function cloneJsonValue(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneJsonValue(item));
  }
  const copy = {};
  for (const key of Object.keys(value)) {
    Object.defineProperty(copy, key, {
      value: cloneJsonValue(value[key]),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return copy;
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item);
    }
    return Object.freeze(value);
  }
  for (const key of Object.keys(value)) {
    deepFreeze(value[key]);
  }
  return Object.freeze(value);
}

export const OSS_CREATIVE_STACK = deepFreeze(cloneJsonValue(ossStackData));
export const OSS_STACK_DOMAINS = OSS_CREATIVE_STACK.domains;
export const DEFAULT_OSS_MODEL_IDS = OSS_CREATIVE_STACK.defaultModelIds;
export const OPTIONAL_PAID_ADAPTERS = OSS_CREATIVE_STACK.optionalPaidAdapters;
export const EXCLUDED_OSS_MODEL_TOKENS = OSS_CREATIVE_STACK.excludedModelTokens;

const EMPTY_OSS_TOOLS = Object.freeze([]);
const REQUIRED_PAID_ADAPTER_IDS = Object.freeze(['meshy3d', 'riveEditor', 'elevenLabs', 'suno', 'briaFibo2']);

function buildOssStackIndex(stack) {
  const domainById = new Map();
  const domainToolById = new Map();
  const allToolById = new Map();

  for (const domain of stack.domains) {
    domainById.set(domain.id, domain);
    for (const tool of domain.tools) {
      domainToolById.set(tool.id, tool);
      allToolById.set(tool.id, tool);
    }
  }
  for (const optionalTool of stack.communityCappedOptional) {
    allToolById.set(optionalTool.id, optionalTool);
  }
  return { domainById, domainToolById, allToolById };
}

const OSS_STACK_INDEX = buildOssStackIndex(OSS_CREATIVE_STACK);

function hasExcludedOssModelToken(rawId, excludedTokens = EXCLUDED_OSS_MODEL_TOKENS) {
  if (!isAllowedAiClient(rawId)) {
    return true;
  }
  const segments = rawId
    .trim()
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (segments.length === 0) {
    return true;
  }
  const normalized = segments.join('-');
  for (const rawToken of excludedTokens) {
    const token = String(rawToken).trim().toLowerCase();
    if (!token) continue;
    if (segments.includes(token)) {
      return true;
    }
    if ((token.includes('-') || token.length >= 4) && normalized.includes(token)) {
      return true;
    }
  }
  return false;
}

export function getOssTool(id) {
  if (typeof id !== 'string') return null;
  const clean = id.trim().toLowerCase();
  if (!clean || hasControlOrLoneSurrogate(clean)) return null;
  return OSS_STACK_INDEX.allToolById.get(clean) || null;
}

export function listOssToolsByDomain(domainId) {
  if (typeof domainId !== 'string') return EMPTY_OSS_TOOLS;
  const clean = domainId.trim().toLowerCase();
  if (!clean || hasControlOrLoneSurrogate(clean)) return EMPTY_OSS_TOOLS;
  const domain = OSS_STACK_INDEX.domainById.get(clean);
  return domain ? domain.tools : EMPTY_OSS_TOOLS;
}

export function validateOssModelList(ids, options = {}) {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new TypeError('validateOssModelList requires a non-empty array of OSS model IDs');
  }
  const allowCommunityCapped = options?.allowCommunityCapped !== false;
  const seen = new Set();
  const out = [];

  for (const rawId of ids) {
    if (typeof rawId !== 'string') {
      throw new TypeError('OSS model ID must be a non-empty string');
    }
    const trimmed = rawId.trim();
    if (!trimmed || hasControlOrLoneSurrogate(rawId)) {
      throw new TypeError('OSS model ID must be a non-empty string without control characters or lone surrogates');
    }
    if (hasExcludedOssModelToken(trimmed)) {
      throw new TypeError(`Excluded PRC or non-commercial model ID: ${trimmed}`);
    }
    const tool = getOssTool(trimmed);
    if (!tool) {
      throw new TypeError(`Unknown OSS creative stack tool ID: ${trimmed}`);
    }
    if (!allowCommunityCapped && tool.revenueCapLabel) {
      throw new TypeError(`Community-capped model requires explicit opt-in: ${tool.id}`);
    }
    if (!seen.has(tool.id)) {
      seen.add(tool.id);
      out.push(tool);
    }
  }
  return out;
}

function assertCleanText(value, label) {
  if (typeof value !== 'string' || !value.trim() || hasControlOrLoneSurrogate(value)) {
    throw new TypeError(`${label} must be a non-empty string without control characters or lone surrogates`);
  }
}

function assertIsoDate(value, label) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw new TypeError(`${label} must be a string using YYYY-MM-DD`);
  }
}

export function validateOssStackRegistry(stack = OSS_CREATIVE_STACK) {
  if (!isPlainObject(stack)) {
    throw new TypeError('OSS stack registry must be an object');
  }
  assertCleanText(stack.schemaVersion, 'OSS stack schemaVersion');
  assertIsoDate(stack.checkedAt, 'OSS stack checkedAt');
  if (!Array.isArray(stack.excludedModelTokens) || stack.excludedModelTokens.length === 0) {
    throw new TypeError('OSS stack excludedModelTokens must be a non-empty array');
  }
  for (const token of stack.excludedModelTokens) {
    assertCleanText(token, 'OSS stack excludedModelTokens entry');
  }
  if (!Array.isArray(stack.domains) || stack.domains.length === 0) {
    throw new TypeError('OSS stack domains must be a non-empty array');
  }

  const domainIds = new Set();
  const toolIds = new Set();
  const allIds = new Set();
  let toolCount = 0;

  for (const domain of stack.domains) {
    if (!isPlainObject(domain) || typeof domain.id !== 'string' || !SLUG_RE.test(domain.id)) {
      throw new TypeError(`Invalid OSS domain id: ${domain?.id}`);
    }
    if (domainIds.has(domain.id)) {
      throw new TypeError(`Duplicate OSS domain id: ${domain.id}`);
    }
    domainIds.add(domain.id);
    assertCleanText(domain.name, `OSS domain ${domain.id} name`);
    assertCleanText(domain.description, `OSS domain ${domain.id} description`);
    if (!Array.isArray(domain.tools) || domain.tools.length === 0) {
      throw new TypeError(`OSS domain ${domain.id} tools must be a non-empty array`);
    }
    for (const tool of domain.tools) {
      if (!isPlainObject(tool) || typeof tool.id !== 'string' || !OSS_TOOL_ID_RE.test(tool.id) || tool.id.includes('..')) {
        throw new TypeError(`Invalid OSS tool id in ${domain.id}: ${tool?.id}`);
      }
      if (tool.deprecated !== undefined && typeof tool.deprecated !== 'boolean') {
        throw new TypeError(`OSS tool ${tool.id} deprecated must be boolean when provided`);
      }
      if (allIds.has(tool.id)) {
        throw new TypeError(`Duplicate OSS tool id: ${tool.id}`);
      }
      if (tool.domain !== domain.id) {
        throw new TypeError(`OSS tool ${tool.id} domain mismatch: ${tool.domain}`);
      }
      assertCleanText(tool.name, `OSS tool ${tool.id} name`);
      assertCleanText(tool.license, `OSS tool ${tool.id} license`);
      assertCleanText(tool.summary, `OSS tool ${tool.id} summary`);
      if (tool.costUsd !== 0 || tool.commercialUse !== true) {
        throw new TypeError(`OSS tool ${tool.id} must have costUsd 0 and commercialUse true`);
      }
      assertIsoDate(tool.checkedAt, `OSS tool ${tool.id} checkedAt`);
      if (!isSafeHttpsUrl(tool.docUrl, { allowQueryChars: true })) {
        throw new TypeError(`OSS tool ${tool.id} docUrl must be a safe non-PRC https:// URL`);
      }
      if (hasExcludedOssModelToken(tool.id, stack.excludedModelTokens) || hasExcludedOssModelToken(tool.name, stack.excludedModelTokens)) {
        throw new TypeError(`OSS tool ${tool.id} violates PRC or excluded-token guardrail`);
      }
      toolIds.add(tool.id);
      allIds.add(tool.id);
      toolCount += 1;
    }
  }

  if (!Array.isArray(stack.defaultModelIds) || stack.defaultModelIds.length === 0) {
    throw new TypeError('OSS stack defaultModelIds must be a non-empty array');
  }
  const seenDefaults = new Set();
  for (const id of stack.defaultModelIds) {
    if (typeof id !== 'string' || !toolIds.has(id) || seenDefaults.has(id)) {
      throw new TypeError(`Invalid or duplicate defaultModelIds entry: ${id}`);
    }
    seenDefaults.add(id);
  }

  if (!Array.isArray(stack.communityCappedOptional)) {
    throw new TypeError('OSS stack communityCappedOptional must be an array');
  }
  for (const entry of stack.communityCappedOptional) {
    if (!isPlainObject(entry) || typeof entry.id !== 'string' || !OSS_TOOL_ID_RE.test(entry.id) || entry.id.includes('..')) {
      throw new TypeError(`Invalid communityCappedOptional id: ${entry?.id}`);
    }
    if (entry.deprecated !== undefined && typeof entry.deprecated !== 'boolean') {
      throw new TypeError(`Community-capped ${entry.id} deprecated must be boolean when provided`);
    }
    if (allIds.has(entry.id)) {
      throw new TypeError(`Duplicate communityCappedOptional id: ${entry.id}`);
    }
    if (!domainIds.has(entry.domain)) {
      throw new TypeError(`Unknown domain for communityCappedOptional ${entry.id}: ${entry.domain}`);
    }
    assertCleanText(entry.name, `Community-capped ${entry.id} name`);
    assertCleanText(entry.license, `Community-capped ${entry.id} license`);
    assertCleanText(entry.revenueCapLabel, `Community-capped ${entry.id} revenueCapLabel`);
    assertCleanText(entry.summary, `Community-capped ${entry.id} summary`);
    if (typeof entry.revenueCapUsd !== 'number' || !Number.isFinite(entry.revenueCapUsd) || entry.revenueCapUsd <= 0) {
      throw new TypeError(`Community-capped ${entry.id} revenueCapUsd must be a positive finite number`);
    }
    if (entry.enabledByDefault !== false || entry.costUsd !== 0 || entry.commercialUse !== true) {
      throw new TypeError(`Community-capped ${entry.id} must have enabledByDefault: false, costUsd: 0, and commercialUse: true`);
    }
    assertIsoDate(entry.checkedAt, `Community-capped ${entry.id} checkedAt`);
    if (!isSafeHttpsUrl(entry.docUrl, { allowQueryChars: true })) {
      throw new TypeError(`Community-capped ${entry.id} docUrl must be a safe non-PRC https:// URL`);
    }
    if (hasExcludedOssModelToken(entry.id, stack.excludedModelTokens) || hasExcludedOssModelToken(entry.name, stack.excludedModelTokens)) {
      throw new TypeError(`Community-capped ${entry.id} violates PRC or excluded-token guardrail`);
    }
    allIds.add(entry.id);
  }

  if (!isPlainObject(stack.optionalPaidAdapters)) {
    throw new TypeError('OSS stack optionalPaidAdapters must be an object');
  }
  for (const requiredId of REQUIRED_PAID_ADAPTER_IDS) {
    if (!Object.hasOwn(stack.optionalPaidAdapters, requiredId)) {
      throw new TypeError(`OSS stack optionalPaidAdapters missing required adapter: ${requiredId}`);
    }
  }
  const adapterKeys = Object.keys(stack.optionalPaidAdapters);
  for (const key of adapterKeys) {
    const adapter = stack.optionalPaidAdapters[key];
    if (!isPlainObject(adapter) || adapter.id !== key || adapter.enabledByDefault !== false) {
      throw new TypeError(`Optional paid adapter ${key} must be enabledByDefault: false with matching id`);
    }
    if (!domainIds.has(adapter.domain)) {
      throw new TypeError(`Optional paid adapter ${key} references unknown domain: ${adapter.domain}`);
    }
    assertCleanText(adapter.name, `Optional paid adapter ${key} name`);
    assertCleanText(adapter.summary, `Optional paid adapter ${key} summary`);
    assertIsoDate(adapter.checkedAt, `Optional paid adapter ${key} checkedAt`);
    if (!isSafeHttpsUrl(adapter.docUrl, { allowQueryChars: true })) {
      throw new TypeError(`Optional paid adapter ${key} docUrl must be a safe non-PRC https:// URL`);
    }
    if (!Array.isArray(adapter.ossDefaultIds) || adapter.ossDefaultIds.length === 0) {
      throw new TypeError(`Optional paid adapter ${key} ossDefaultIds must be a non-empty array`);
    }
    for (const ossId of adapter.ossDefaultIds) {
      if (typeof ossId !== 'string' || !toolIds.has(ossId)) {
        throw new TypeError(`Optional paid adapter ${key} references unknown OSS default ID: ${ossId}`);
      }
    }
    if (adapter.revenueCapUsd !== undefined && (typeof adapter.revenueCapUsd !== 'number' || !Number.isFinite(adapter.revenueCapUsd) || adapter.revenueCapUsd <= 0)) {
      throw new TypeError(`Optional paid adapter ${key} revenueCapUsd must be a positive finite number`);
    }
    if (adapter.freeCallsPerMonth !== undefined && (typeof adapter.freeCallsPerMonth !== 'number' || !Number.isFinite(adapter.freeCallsPerMonth) || adapter.freeCallsPerMonth < 0)) {
      throw new TypeError(`Optional paid adapter ${key} freeCallsPerMonth must be a non-negative finite number`);
    }
    if (adapter.overageUsdPerCall !== undefined && (typeof adapter.overageUsdPerCall !== 'number' || !Number.isFinite(adapter.overageUsdPerCall) || adapter.overageUsdPerCall < 0)) {
      throw new TypeError(`Optional paid adapter ${key} overageUsdPerCall must be a non-negative finite number`);
    }
    for (const boolField of ['cardRequired', 'fineTuningIncluded', 'attributionRequired']) {
      if (adapter[boolField] !== undefined && typeof adapter[boolField] !== 'boolean') {
        throw new TypeError(`Optional paid adapter ${key} ${boolField} must be a boolean`);
      }
    }
    if (key === 'briaFibo2') {
      if (
        typeof adapter.revenueCapUsd !== 'number'
        || typeof adapter.freeCallsPerMonth !== 'number'
        || typeof adapter.overageUsdPerCall !== 'number'
        || typeof adapter.cardRequired !== 'boolean'
        || typeof adapter.fineTuningIncluded !== 'boolean'
        || typeof adapter.attributionRequired !== 'boolean'
      ) {
        throw new TypeError('Optional paid adapter briaFibo2 must specify pricing and licensing metadata');
      }
    }
  }

  return {
    domainCount: stack.domains.length,
    toolCount,
    communityCappedCount: stack.communityCappedOptional.length,
    paidAdapterCount: adapterKeys.length,
    checkedAt: stack.checkedAt,
  };
}
