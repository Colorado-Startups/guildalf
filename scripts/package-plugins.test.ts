// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MCP_URL,
  EXPECTED_SERVER_NAME,
  EXPECTED_SERVER_SCHEMA,
  SURFACE_IDS,
  SURFACE_REQUIRED_FILES,
  buildOpenAiPluginBundle,
  isBlockedPrcHost,
  packagePlugins,
  runCheck,
  scanForbiddenContent,
  validateEmittedArtifacts,
  validateMcpUrl,
  validateServerManifest,
  validateSkillMarkdown,
} from './package-plugins.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'guildalf-s3-test-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('root server.json and skills/guildalf/SKILL.md pass canonical validation', () => {
  const serverRaw = readFileSync(join(REPO_ROOT, 'server.json'), 'utf8');
  const serverParsed = JSON.parse(serverRaw) as Record<string, unknown>;
  assert.deepEqual(validateServerManifest(serverParsed, serverRaw), []);
  assert.equal(serverParsed.$schema, EXPECTED_SERVER_SCHEMA);
  assert.equal(serverParsed.name, EXPECTED_SERVER_NAME);
  assert.ok(String(serverParsed.description).length <= 100);

  const skillText = readFileSync(join(REPO_ROOT, 'skills', 'guildalf', 'SKILL.md'), 'utf8');
  assert.deepEqual(validateSkillMarkdown(skillText), []);
});

test('server.json validator rejects oversized descriptions, wrong schema/name, and leaks', () => {
  const base = JSON.parse(readFileSync(join(REPO_ROOT, 'server.json'), 'utf8')) as Record<string, unknown>;

  const longDesc = { ...base, description: 'a'.repeat(101) };
  assert.ok(validateServerManifest(longDesc).some((e) => e.includes('length <= 100')));

  const badSchema = { ...base, $schema: 'https://example.org/other.json' };
  assert.ok(validateServerManifest(badSchema).some((e) => e.includes('$schema')));

  const badName = { ...base, name: 'wrong/name' };
  assert.ok(validateServerManifest(badName).some((e) => e.includes('name must equal')));

  const leakDesc = { ...base, description: `Pro tier ${'$' + '9' + '9'} connector` };
  assert.ok(validateServerManifest(leakDesc).some((e) => e.includes('pricing or pro-repo leak')));
});

test('packagePlugins emits valid bundles for all 13 AI surfaces with custom --mcp-url', () => {
  withTempDir((outDir) => {
    const customMcpUrl = 'https://guildalf-demo.coloradostartups.workers.dev/mcp';
    const result = packagePlugins({ outDir, mcpUrl: customMcpUrl, repoRoot: REPO_ROOT });

    assert.equal(result.surfaces.length, 34);
    assert.deepEqual(result.surfaces, SURFACE_IDS);
    assert.deepEqual(validateEmittedArtifacts(outDir, { repoRoot: REPO_ROOT, expectedMcpUrl: customMcpUrl }), []);
    const registryManifest = JSON.parse(readFileSync(join(outDir, 'mcp-registry/server.json'), 'utf8')) as {
      remotes: Array<{ type: string; url: string }>;
    };
    assert.equal(registryManifest.remotes[0].url, customMcpUrl);

    for (const surface of SURFACE_IDS) {
      for (const rel of SURFACE_REQUIRED_FILES[surface]) {
        assert.equal(existsSync(join(outDir, surface, rel)), true, `Missing ${surface}/${rel}`);
      }
    }

    // 1) OpenAI ChatGPT / Codex
    const codexToml = readFileSync(join(outDir, 'openai/.codex/config.toml'), 'utf8');
    assert.match(codexToml, /\[mcp_servers\.guildalf\]/);
    assert.ok(codexToml.includes(`url = "${customMcpUrl}"`));
    const chatgptApp = JSON.parse(readFileSync(join(outDir, 'openai/chatgpt-app.json'), 'utf8')) as {
      mcp: Record<string, unknown>;
    };
    assert.equal(chatgptApp.mcp.transport, 'streamable-http');
    assert.equal(chatgptApp.mcp.url, customMcpUrl);
    assert.equal(Object.hasOwn(chatgptApp.mcp, 'oauth_protected_resource'), false);
    const openaiPlugin = JSON.parse(readFileSync(join(outDir, 'openai/plugin.json'), 'utf8')) as {
      $schema: string;
      name: string;
      mcp?: unknown;
    };
    assert.equal(openaiPlugin.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
    assert.equal(openaiPlugin.name, 'guildalf');
    assert.equal(Object.hasOwn(openaiPlugin, 'mcp'), false);
    const openaiMcp = JSON.parse(readFileSync(join(outDir, 'openai/mcp.json'), 'utf8')) as {
      mcpServers: { guildalf: { url: string } };
    };
    assert.equal(openaiMcp.mcpServers.guildalf.url, customMcpUrl);

    // 2) Claude Desktop / Cowork
    const claudePlugin = JSON.parse(readFileSync(join(outDir, 'claude/.claude-plugin/plugin.json'), 'utf8')) as {
      name: string;
      license: string;
    };
    assert.equal(claudePlugin.name, 'guildalf');
    assert.equal(claudePlugin.license, 'Apache-2.0');
    const claudeMcp = JSON.parse(readFileSync(join(outDir, 'claude/.mcp.json'), 'utf8')) as {
      mcpServers: { guildalf: { type: string; url: string } };
    };
    assert.equal(claudeMcp.mcpServers.guildalf.type, 'http');
    assert.equal(claudeMcp.mcpServers.guildalf.url, customMcpUrl);

    // 3) Microsoft 365 Copilot
    const m365 = JSON.parse(readFileSync(join(outDir, 'm365-copilot/m365-copilot-manifest.json'), 'utf8')) as {
      id: string;
      accentColor: string;
      icons: { color: string; outline: string };
      agentConnectors: Array<{
        toolSource: { remoteMcpServer: { mcpServerUrl: string; authorization: { type: string } } };
      }>;
    };
    assert.match(m365.id, /^[0-9a-f-]{36}$/i);
    assert.equal(m365.accentColor, '#001970');
    assert.equal(existsSync(join(outDir, 'm365-copilot', m365.icons.color)), true);
    assert.equal(existsSync(join(outDir, 'm365-copilot', m365.icons.outline)), true);
    assert.equal(m365.agentConnectors[0].toolSource.remoteMcpServer.mcpServerUrl, customMcpUrl);
    assert.equal(m365.agentConnectors[0].toolSource.remoteMcpServer.authorization.type, 'OAuthPluginVault');
    const m365Notes = readFileSync(join(outDir, 'm365-copilot/OAUTH-PKCE.md'), 'utf8');
    assert.match(m365Notes, /PKCE/);

    // 4) Antigravity Desktop
    const agPlugin = JSON.parse(readFileSync(join(outDir, 'antigravity/plugin.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    assert.equal(agPlugin.name, 'guildalf');
    assert.equal(Object.hasOwn(agPlugin, 'category'), false);
    assert.equal(agPlugin.logo, 'assets/logo.svg');
    assert.equal(existsSync(join(outDir, 'antigravity/assets/logo.svg')), true);
    const agMcp = JSON.parse(readFileSync(join(outDir, 'antigravity/mcp_config.json'), 'utf8')) as {
      mcpServers: { guildalf: { serverUrl: string } };
    };
    assert.equal(agMcp.mcpServers.guildalf.serverUrl, customMcpUrl);
    const agRules = readFileSync(join(outDir, 'antigravity/rules/guildalf.md'), 'utf8');
    assert.match(agRules, /^---\r?\ntrigger:\s*always_on\r?\n---/);
    assert.ok(agRules.includes('~/.gemini/config/mcp_config.json'));
    assert.equal(existsSync(join(outDir, 'antigravity/rules/AGENTS.md')), false);

    // 5) Devin Desktop
    const devinMcp = JSON.parse(readFileSync(join(outDir, 'devin/mcp_config.json'), 'utf8')) as {
      mcpServers: { guildalf: { transport: string; url: string } };
    };
    assert.equal(devinMcp.mcpServers.guildalf.transport, 'http');
    assert.equal(devinMcp.mcpServers.guildalf.url, customMcpUrl);

    // 6) OpenCode Desktop
    const opencodePkg = JSON.parse(readFileSync(join(outDir, 'opencode/package.json'), 'utf8')) as { license: string };
    assert.equal(opencodePkg.license, 'Apache-2.0');
    const opencodeCfg = JSON.parse(readFileSync(join(outDir, 'opencode/opencode.json'), 'utf8')) as {
      mcp: { servers: { guildalf: { type: string; url: string } } };
    };
    assert.equal(opencodeCfg.mcp.servers.guildalf.type, 'remote');
    assert.equal(opencodeCfg.mcp.servers.guildalf.url, customMcpUrl);

    // 7) Grok Build
    const grokMcp = JSON.parse(readFileSync(join(outDir, 'grok-build/mcp.json'), 'utf8')) as {
      mcpServers: { guildalf: { url: string } };
    };
    assert.equal(grokMcp.mcpServers.guildalf.url, customMcpUrl);

    // 8) LM Studio
    const lmMcp = JSON.parse(readFileSync(join(outDir, 'lmstudio/mcp.json'), 'utf8')) as {
      mcpServers: { guildalf: { url: string } };
    };
    assert.equal(lmMcp.mcpServers.guildalf.url, customMcpUrl);

    // 9) AnythingLLM
    const anythingMcp = JSON.parse(readFileSync(join(outDir, 'anythingllm/mcp.json'), 'utf8')) as {
      mcpServers: { guildalf: { type: string; url: string } };
    };
    assert.equal(anythingMcp.mcpServers.guildalf.type, 'streamable');
    assert.equal(anythingMcp.mcpServers.guildalf.url, customMcpUrl);

    // 10) Goose Desktop
    const gooseYaml = readFileSync(join(outDir, 'goose/config.yaml'), 'utf8');
    assert.match(gooseYaml, /type:\s*streamable_http/);
    assert.ok(gooseYaml.includes(customMcpUrl));

    // Hermes Agent (mcp_servers YAML, not Goose extensions YAML)
    const hermesYaml = readFileSync(join(outDir, 'hermes/config.yaml'), 'utf8');
    assert.match(hermesYaml, /^mcp_servers:/m);
    assert.equal(hermesYaml.includes('extensions:'), false);
    assert.ok(hermesYaml.includes(`url: "${customMcpUrl}"`));
    assert.match(hermesYaml, /auth:\s*oauth/);

    // Kilo Code (kilo.jsonc with Kilo mcp.<slug> schema, not opencode.json)
    assert.equal(existsSync(join(outDir, 'kilo/kilo.jsonc')), true);
    assert.equal(existsSync(join(outDir, 'kilo/opencode.json')), false);
    const kiloCfg = JSON.parse(readFileSync(join(outDir, 'kilo/kilo.jsonc'), 'utf8')) as {
      mcp: { guildalf: { type: string; url: string }; servers?: unknown };
    };
    assert.equal(kiloCfg.mcp.guildalf.type, 'remote');
    assert.equal(kiloCfg.mcp.guildalf.url, customMcpUrl);
    assert.equal(Object.hasOwn(kiloCfg.mcp, 'servers'), false);

    // BoodleBox (SETUP.md portal guide, not Teams manifest)
    assert.equal(existsSync(join(outDir, 'boodlebox/SETUP.md')), true);
    assert.equal(existsSync(join(outDir, 'boodlebox/boodlebox-manifest.json')), false);
    assert.equal(existsSync(join(outDir, 'boodlebox/OAUTH-PKCE.md')), false);
    const boodleSetup = readFileSync(join(outDir, 'boodlebox/SETUP.md'), 'utf8');
    assert.ok(boodleSetup.includes('BoodleBox'));
    assert.ok(boodleSetup.includes('Banks > Connectors'));
    assert.ok(boodleSetup.includes(customMcpUrl));
    assert.equal(boodleSetup.includes('MicrosoftTeams.schema.json'), false);
    assert.equal(boodleSetup.includes('OAuthPluginVault'), false);

    // 11) Zed Desktop
    const zedToml = readFileSync(join(outDir, 'zed/extension.toml'), 'utf8');
    assert.match(zedToml, /\[context_servers\.guildalf\]/);
    const zedSettings = JSON.parse(readFileSync(join(outDir, 'zed/settings.json'), 'utf8')) as {
      context_servers: { guildalf: { url: string } };
    };
    assert.equal(zedSettings.context_servers.guildalf.url, customMcpUrl);

    // 12) GitHub / VS Code Copilot CLI
    const copilotCfg = JSON.parse(readFileSync(join(outDir, 'copilot/mcp-config.json'), 'utf8')) as {
      mcpServers: { guildalf: { type: string; url: string } };
    };
    assert.equal(copilotCfg.mcpServers.guildalf.type, 'http');
    assert.equal(copilotCfg.mcpServers.guildalf.url, customMcpUrl);

    // 13) Official MCP Registry & Enterprise
    const registryServer = JSON.parse(readFileSync(join(outDir, 'mcp-registry/server.json'), 'utf8'));
    assert.deepEqual(validateServerManifest(registryServer, undefined, customMcpUrl), []);
    const removedPrmFile = `mcp-registry/.well-known/${['oauth', 'protected', 'resource'].join('-')}`;
    assert.equal(existsSync(join(outDir, removedPrmFile)), false);
  });
});

test('packagePlugins supports loopback HTTP and HTTPS URLs with query strings across all 13 surfaces', () => {
  for (const testUrl of [
    'http://127.0.0.1:8787/mcp',
    'https://guild.example.org/mcp?tenant=demo',
    'https://guild.example.org/mcp?tenant=ACME\\sales',
  ]) {
    withTempDir((outDir) => {
      const result = packagePlugins({ outDir, mcpUrl: testUrl, repoRoot: REPO_ROOT });
      assert.equal(result.surfaces.length, 34);
      assert.deepEqual(validateEmittedArtifacts(outDir, { repoRoot: REPO_ROOT, expectedMcpUrl: testUrl }), []);

      const codexToml = readFileSync(join(outDir, 'openai/.codex/config.toml'), 'utf8');
      assert.ok(codexToml.includes(`url = ${JSON.stringify(testUrl)}`));
      const zedSettings = JSON.parse(readFileSync(join(outDir, 'zed/settings.json'), 'utf8')) as {
        context_servers: { guildalf: { url: string } };
      };
      assert.equal(zedSettings.context_servers.guildalf.url, testUrl);
      const lmMcp = JSON.parse(readFileSync(join(outDir, 'lmstudio/mcp.json'), 'utf8')) as {
        mcpServers: { guildalf: { url: string } };
      };
      assert.equal(lmMcp.mcpServers.guildalf.url, testUrl);
      const kiloCfg = JSON.parse(readFileSync(join(outDir, 'kilo/kilo.jsonc'), 'utf8')) as {
        mcp: { guildalf: { type: string; url: string } };
      };
      assert.equal(kiloCfg.mcp.guildalf.type, 'remote');
      assert.equal(kiloCfg.mcp.guildalf.url, testUrl);
      const hermesYaml = readFileSync(join(outDir, 'hermes/config.yaml'), 'utf8');
      assert.ok(hermesYaml.includes(`url: ${JSON.stringify(testUrl)}`));
    });
  }
});

test('PRC domain guardrail blocks .cn, apex, and subdomain PRC hosts everywhere', () => {
  for (const blockedHost of [
    'deepseek.com',
    'api.deepseek.com',
    'moonshot.ai',
    'moonshot.cn',
    'open.zhipuai.cn',
    '01.ai',
    'aliyun.com',
    'alibabacloud.com',
    'baidu.com',
    'gateway.example.cn',
  ]) {
    assert.equal(isBlockedPrcHost(blockedHost), true, `Expected PRC block for ${blockedHost}`);
    assert.throws(() => validateMcpUrl(`https://${blockedHost}/mcp`), /Blocked PRC-hosted domain/);
    assert.ok(
      scanForbiddenContent(`https://${blockedHost}/mcp`, 'test.json').some((e) =>
        e.includes('PRC-hosted domain')
      ),
      `Expected content scan to block URL for ${blockedHost}`
    );
    assert.ok(
      scanForbiddenContent(blockedHost, 'bare.txt').some((e) => e.includes('PRC-hosted domain')),
      `Expected content scan to block bare host ${blockedHost}`
    );
  }
  assert.ok(
    scanForbiddenContent('contact user@baidu.com for details', 'email.txt').some((e) =>
      e.includes('PRC-hosted domain')
    )
  );

  for (const allowedHost of [
    'guild.coloradostartups.org',
    'community.coloradostartups.org',
    'guildalf-demo.coloradostartups.workers.dev',
    'safe-host.example.org',
    'localhost',
  ]) {
    assert.equal(isBlockedPrcHost(allowedHost), false);
    assert.deepEqual(scanForbiddenContent(`https://${allowedHost}/mcp`, 'allowed.json'), []);
  }
  assert.equal(DEFAULT_MCP_URL, 'https://guild.coloradostartups.org/mcp');
  assert.doesNotThrow(() => validateMcpUrl('https://guild.coloradostartups.org/mcp'));
  assert.doesNotThrow(() => validateMcpUrl('https://community.coloradostartups.org/mcp'));
  assert.doesNotThrow(() => validateMcpUrl('https://safe-host.example.org/mcp'));
});

test('packager excludes discourse/ and repo AGENTS.md/CLAUDE.md and --check catches leaks', () => {
  withTempDir((sandbox) => {
    const fakeRepo = join(sandbox, 'repo');
    const outDir = join(sandbox, 'out');
    mkdirSync(join(fakeRepo, 'skills', 'guildalf'), { recursive: true });
    mkdirSync(join(fakeRepo, 'discourse', 'plugin'), { recursive: true });

    copyFileSync(join(REPO_ROOT, 'server.json'), join(fakeRepo, 'server.json'));
    copyFileSync(join(REPO_ROOT, 'skills', 'guildalf', 'SKILL.md'), join(fakeRepo, 'skills', 'guildalf', 'SKILL.md'));

    // Plant GPL-2.0 discourse/ and repo-only AGENTS.md / CLAUDE.md traps.
    writeFileSync(join(fakeRepo, 'discourse', 'plugin', 'plugin.rb'), '# GPL-2.0 Discourse plugin\n', 'utf8');
    writeFileSync(join(fakeRepo, 'AGENTS.md'), 'REPO_ONLY_AGENTS_SENTINEL\n', 'utf8');
    writeFileSync(join(fakeRepo, 'CLAUDE.md'), 'REPO_ONLY_CLAUDE_SENTINEL\n', 'utf8');

    const res = packagePlugins({ outDir, repoRoot: fakeRepo });
    assert.deepEqual(res.excludedSources, ['discourse', 'AGENTS.md', 'CLAUDE.md']);
    assert.deepEqual(validateEmittedArtifacts(outDir, { repoRoot: fakeRepo }), []);

    assert.equal(existsSync(join(outDir, 'discourse')), false);
    assert.equal(existsSync(join(outDir, 'AGENTS.md')), false);
    assert.equal(existsSync(join(outDir, 'CLAUDE.md')), false);
    const agRules = readFileSync(join(outDir, 'antigravity/rules/guildalf.md'), 'utf8');
    assert.equal(agRules.includes('REPO_ONLY_AGENTS_SENTINEL'), false);

    // Inject forbidden files/content and ensure validateEmittedArtifacts catches every category.
    const injectCases: Array<{ rel: string; body: string; expectSubstr: string }> = [
      { rel: 'discourse/plugin.rb', body: 'gpl', expectSubstr: 'discourse/' },
      { rel: 'claude/CLAUDE.md', body: 'leak', expectSubstr: 'CLAUDE.md' },
      { rel: 'openai/AGENTS.md', body: 'leak', expectSubstr: 'AGENTS.md' },
      { rel: 'antigravity/rules/AGENTS.md', body: 'leak', expectSubstr: 'AGENTS.md' },
      { rel: 'lmstudio/bad-prc-apex.txt', body: 'https://deepseek.com/mcp', expectSubstr: 'PRC-hosted domain' },
      { rel: 'lmstudio/bad-prc-sub.txt', body: 'https://api.deepseek.com/v1', expectSubstr: 'PRC-hosted domain' },
      { rel: 'lmstudio/bad-price.txt', body: `Plan ${'$' + '9' + '9'}/mo`, expectSubstr: 'pricing or pro-repo leak' },
      { rel: 'lmstudio/bad-pro.txt', body: `See ${'guildalf-' + 'pro'}`, expectSubstr: 'pricing or pro-repo leak' },
      { rel: 'lmstudio/bad-secret.txt', body: `token=${'ghp_' + 'a'.repeat(36)}`, expectSubstr: 'secret pattern' },
      { rel: 'lmstudio/bad-em.txt', body: 'A \u2014 B', expectSubstr: 'em dash' },
      { rel: 'lmstudio/bad-en.txt', body: 'A \u2013 B', expectSubstr: 'spaced en dash' },
      { rel: 'openai/corrupt.zip', body: 'not-a-zip-archive-at-all', expectSubstr: 'invalid PKZIP signature' },
    ];

    for (const item of injectCases) {
      const target = join(outDir, item.rel);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, item.body, 'utf8');
      const errs = validateEmittedArtifacts(outDir, { repoRoot: fakeRepo });
      assert.ok(
        errs.some((e) => e.includes(item.expectSubstr)),
        `Expected error mentioning "${item.expectSubstr}" for ${item.rel}; got: ${errs.join('; ')}`
      );
      rmSync(target, { force: true });
    }
  });
});

test('CLI --check and --out --mcp-url execute cleanly in Node 24', () => {
  const check = runCheck({ repoRoot: REPO_ROOT });
  assert.equal(check.ok, true, check.errors.join('\n'));

  const stdoutCheck = execFileSync(process.execPath, [join(REPO_ROOT, 'scripts/package-plugins.ts'), '--check'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  const parsedCheck = JSON.parse(stdoutCheck) as { status: string; surfaces: number };
  assert.equal(parsedCheck.status, 'ok');
  assert.equal(parsedCheck.surfaces, 34);

  withTempDir((cliOut) => {
    const stdoutEmit = execFileSync(
      process.execPath,
      [
        join(REPO_ROOT, 'scripts/package-plugins.ts'),
        '--out',
        cliOut,
        '--mcp-url',
        'https://guild.example.org/mcp',
      ],
      { cwd: REPO_ROOT, encoding: 'utf8' }
    );
    const parsedEmit = JSON.parse(stdoutEmit) as { status: string; surfaces: number; mcpUrl: string };
    assert.equal(parsedEmit.status, 'ok');
    assert.equal(parsedEmit.surfaces, 34);
    assert.equal(parsedEmit.mcpUrl, 'https://guild.example.org/mcp');
    assert.deepEqual(validateEmittedArtifacts(cliOut, { repoRoot: REPO_ROOT, expectedMcpUrl: 'https://guild.example.org/mcp' }), []);

    // Verify --check --out preserves pre-existing files in the supplied directory without deleting them.
    const markerPath = join(cliOut, 'openai/DEPLOY-NOTES.md');
    writeFileSync(markerPath, '# Deployment Notes\nKeep me intact during --check.\n', 'utf8');
    const stdoutCheckOut = execFileSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/package-plugins.ts'), '--check', '--out', cliOut, '--mcp-url', 'https://guild.example.org/mcp'],
      { cwd: REPO_ROOT, encoding: 'utf8' }
    );
    const parsedCheckOut = JSON.parse(stdoutCheckOut) as { status: string };
    assert.equal(parsedCheckOut.status, 'ok');
    assert.equal(existsSync(markerPath), true);
  });
});

test('buildOpenAiPluginBundle and CLI --openai-zip emit a valid OpenAI Agent Plugins ZIP', () => {
  const bundle = buildOpenAiPluginBundle({ repoRoot: REPO_ROOT });
  assert.deepEqual(bundle.entries, [
    'LICENSE',
    'assets/guildalf-icon.png',
    'mcp.json',
    'plugin.json',
    'skills/guildalf/SKILL.md',
  ]);
  assert.equal(bundle.zipBytes[0], 0x50);
  assert.equal(bundle.zipBytes[1], 0x4b);
  assert.equal(bundle.zipBytes[2], 0x03);
  assert.equal(bundle.zipBytes[3], 0x04);
  assert.deepEqual(scanForbiddenContent(JSON.stringify(bundle.pluginJson), 'openai.plugin'), []);
  assert.deepEqual(scanForbiddenContent(JSON.stringify(bundle.mcpJson), 'openai.mcp'), []);

  const mcpServers = (bundle.mcpJson as {
    mcpServers: {
      guildalf: {
        type: string;
        url: string;
        extensions: { 'com.openai': { auth: { type: string } } };
      };
    };
  }).mcpServers;
  assert.equal(mcpServers.guildalf.type, 'streamable-http');
  assert.equal(mcpServers.guildalf.url, 'https://guild.coloradostartups.org/mcp');
  assert.equal(mcpServers.guildalf.extensions['com.openai'].auth.type, 'none');

  const openaiExt = (bundle.pluginJson as {
    $schema: string;
    extensions: {
      'com.openai': {
        interface: { shortDescription: string; termsOfServiceURL: string; brandColor: string; composerIcon: string; logo: string };
        review: {
          test_cases: {
            positive: Array<{ tools_triggered: string }>;
            negative: Array<{ description: string; prompt: string }>;
          };
          commerce: boolean;
        };
      };
    };
  }).extensions['com.openai'];
  assert.equal((bundle.pluginJson as { $schema: string }).$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
  assert.ok(openaiExt.interface.shortDescription.length <= 30);
  assert.equal(openaiExt.interface.termsOfServiceURL, 'https://github.com/Colorado-Startups/guildalf/blob/main/LICENSE');
  assert.equal(openaiExt.interface.brandColor, '#001970');
  assert.equal(openaiExt.interface.composerIcon, './assets/guildalf-icon.png');
  assert.equal(openaiExt.interface.logo, './assets/guildalf-icon.png');
  assert.equal(openaiExt.review.commerce, false);
  assert.equal(openaiExt.review.test_cases.positive.length, 5);
  assert.equal(openaiExt.review.test_cases.negative.length, 3);

  const coveredTools = openaiExt.review.test_cases.positive.map((c) => c.tools_triggered).join(',');
  for (const toolName of [
    'list_halls',
    'list_topics',
    'get_founder_tiers',
    'get_sparks_leaderboard',
    'get_segmented_leaderboard',
    'list_trophies',
    'list_adventures',
  ]) {
    assert.ok(coveredTools.includes(toolName), `Expected positive review case for ${toolName}`);
  }

  withTempDir((zipOut) => {
    const stdoutZip = execFileSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/package-plugins.ts'), '--out', zipOut, '--openai-zip'],
      { cwd: REPO_ROOT, encoding: 'utf8' }
    );
    const parsed = JSON.parse(stdoutZip) as { status: string; openaiZipPath?: string; openaiZipBytes?: number };
    assert.equal(parsed.status, 'ok');
    assert.equal(parsed.openaiZipPath, join(zipOut, 'guildalf-openai-plugin.zip'));
    assert.ok((parsed.openaiZipBytes ?? 0) > 1000);
    assert.equal(existsSync(join(zipOut, 'guildalf-openai-plugin.zip')), true);
    assert.deepEqual(validateEmittedArtifacts(zipOut, { repoRoot: REPO_ROOT }), []);

    const zipList = execFileSync('unzip', ['-l', join(zipOut, 'guildalf-openai-plugin.zip')], {
      encoding: 'utf8',
    });
    for (const entry of bundle.entries) {
      assert.ok(zipList.includes(entry), `Expected ZIP entry ${entry} in unzip -l`);
    }
  });
});
