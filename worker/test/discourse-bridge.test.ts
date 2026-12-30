// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildDiscourseMcpConfig,
  buildDiscourseMcpProfileTemplate,
  buildDiscourseWebhookConfig,
  extractBlueprintRegions,
  generateAppYml,
  parseBlueprintYaml,
  parseCliArgs,
  resolvePresetPath,
  validateBlueprint,
} from '../../discourse/generate-app-yml.ts';
import type { D1DatabaseLike, D1PreparedLike } from '../src/db.ts';
import {
  DISCOURSE_BRIDGE_VERSION,
  extractDiscourseRegionId,
  handleDiscourseWebhook,
  mapBadgeToKarmaEventType,
  parseDiscourseEventName,
  parseDiscourseWebhookPayload,
  resolveDiscourseSignature,
  type DiscourseBridgeEnv,
} from '../src/discourse-bridge.ts';
import { ANTI_GAMING, CANONICAL_REGIONS, CANONICAL_TIERS, KARMA_WEIGHTS, signHmacSha256Hex } from '../src/domain.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');

const BRIDGE_TEST_ENV: DiscourseBridgeEnv = {
  COMMUNITY_NAME: 'Colorado Startups',
  SITE_URL: 'https://community.coloradostartups.org',
  MAIN_SITE_URL: 'https://coloradostartups.org',
  DISCOURSE_WEBHOOK_SECRET: 'test-discourse-webhook-secret',
};

function createTestD1Env(): { sqlite: DatabaseSync; env: DiscourseBridgeEnv & { DB: D1DatabaseLike } } {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0001_init.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0002_seed_colorado.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0003_trophies_adventures.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0004_update_region_summaries.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0005_therma_caldera_helios_mesa.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0006_hero_agent_disclosure.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0007_decision_152_regions.sql'), 'utf8'));
  sqlite.exec(readFileSync(resolve(REPO_ROOT, 'worker/migrations/0008_level_labels.sql'), 'utf8'));

  const db: D1DatabaseLike = {
    prepare(query: string): D1PreparedLike {
      let params: SQLInputValue[] = [];
      const stmt: D1PreparedLike = {
        bind(...values: unknown[]) {
          params = values as SQLInputValue[];
          return stmt;
        },
        async all<T = Record<string, unknown>>() {
          return { results: sqlite.prepare(query).all(...params) as T[] };
        },
        async first<T = Record<string, unknown>>() {
          return (sqlite.prepare(query).get(...params) as T | undefined) ?? null;
        },
        async run() {
          const info = sqlite.prepare(query).run(...params);
          return { success: true, meta: { changes: Number(info.changes || 0) } };
        },
      };
      return stmt;
    },
  };

  return { sqlite, env: { ...BRIDGE_TEST_ENV, DB: db } };
}

async function signedDiscourseRequest(
  eventName: string,
  payload: unknown,
  options: {
    secret?: string;
    signatureOverride?: string | null;
    eventId?: string;
    method?: string;
  } = {}
): Promise<Request> {
  const rawBody = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const sig =
    options.signatureOverride !== undefined
      ? options.signatureOverride
      : await signHmacSha256Hex(options.secret ?? BRIDGE_TEST_ENV.DISCOURSE_WEBHOOK_SECRET!, rawBody);

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-discourse-event': eventName,
  };
  if (sig !== null) {
    headers['x-discourse-event-signature'] = sig;
  }
  if (options.eventId) {
    headers['x-discourse-event-id'] = options.eventId;
  }

  return new Request('https://community.coloradostartups.org/webhooks/discourse', {
    method: options.method ?? 'POST',
    headers,
    body: options.method === 'GET' ? undefined : rawBody,
  });
}

test('LICENSES/GPL-2.0.txt contains complete unmodified canonical GPL-2.0 text and LICENSE-SCOPE isolates boundaries', () => {
  const gplText = readFileSync(resolve(REPO_ROOT, 'LICENSES/GPL-2.0.txt'), 'utf8');
  const lines = gplText.trim().split('\n');
  assert.ok(gplText.length >= 17_000, `Expected full GPL-2.0 text (>=17KB), got ${gplText.length} chars`);
  assert.ok(lines.length >= 300, `Expected full GPL-2.0 text (>=300 lines), got ${lines.length} lines`);
  assert.match(gplText, /GNU GENERAL PUBLIC LICENSE\s+Version 2, June 1991/);
  assert.match(gplText, /1\. You may copy and distribute verbatim copies/);
  assert.match(gplText, /12\. IN NO EVENT UNLESS REQUIRED BY APPLICABLE LAW/);
  assert.match(gplText, /END OF TERMS AND CONDITIONS/);
  assert.match(gplText, /How to Apply These Terms to Your New Programs/);
  assert.ok(!gplText.includes('Summary of key GPL-2.0 terms'), 'Must be canonical GPL-2.0 text, not a summary');

  const scopeDoc = readFileSync(resolve(REPO_ROOT, 'discourse/LICENSE-SCOPE.md'), 'utf8');
  assert.match(scopeDoc, /`discourse\/plugin\/`\s*\|\s*`GPL-2\.0-or-later`/);
  assert.match(scopeDoc, /`discourse\/theme-component\/`\s*\|\s*`GPL-2\.0-or-later`/);
  assert.match(scopeDoc, /`discourse\/generate-app-yml\.ts`\s*\|\s*`Apache-2\.0`/);
  assert.match(scopeDoc, /`worker\/src\/discourse-bridge\.ts`\s*\|\s*`Apache-2\.0`/);
});

test('discourse/generate-app-yml.ts generates reproducible app.yml for both Colorado preset and generic blueprint', () => {
  const coloradoBlueprint = parseBlueprintYaml(
    readFileSync(resolve(REPO_ROOT, 'blueprints/presets/colorado.yaml'), 'utf8')
  );
  const genericBlueprint = parseBlueprintYaml(
    readFileSync(resolve(REPO_ROOT, 'blueprints/guildalf.yaml'), 'utf8')
  );

  assert.equal(validateBlueprint(coloradoBlueprint), true);
  assert.equal(validateBlueprint(genericBlueprint), true);
  assert.equal(extractBlueprintRegions(coloradoBlueprint).length, 7);
  assert.equal(extractBlueprintRegions(genericBlueprint).length, 6);

  const firstRun = generateAppYml(coloradoBlueprint, { hostname: 'forum.coloradostartups.org' });
  const secondRun = generateAppYml(coloradoBlueprint, { hostname: 'forum.coloradostartups.org' });
  assert.equal(firstRun, secondRun, 'Generated app.yml must be byte-for-byte reproducible');

  assert.match(firstRun, /templates\/postgres\.template\.yml/);
  assert.match(firstRun, /templates\/redis\.template\.yml/);
  assert.match(firstRun, /templates\/cloudflare\.template\.yml/);
  assert.match(firstRun, /DISCOURSE_HOSTNAME: "forum\.coloradostartups\.org"/);
  assert.match(firstRun, /DISCOURSE_FORCE_HTTPS: true/);
  assert.match(firstRun, /DISCOURSE_USE_S3: true/);
  assert.match(firstRun, /DISCOURSE_S3_REGION: auto/);
  assert.match(firstRun, /DISCOURSE_PGVECTOR_ENABLED: true/);
  assert.match(firstRun, /DISCOURSE_CACHE_ENGINE: valkey/);
  assert.match(firstRun, /DISCOURSE_ENABLE_MCP: true/);
  assert.match(firstRun, /DISCOURSE_ENABLE_GAMIFICATION: true/);
  assert.match(firstRun, /DISCOURSE_SOLVED_ENABLED: true/);
  assert.match(firstRun, /CREATE EXTENSION IF NOT EXISTS vector;/);
  assert.match(firstRun, /@discourse\/mcp@latest/);
  assert.match(firstRun, /auth_pairs/);
  assert.match(firstRun, /GUILDALF_WEBHOOK_URL: "https:\/\/community\.coloradostartups\.org\/webhooks\/discourse"/);
  assert.match(firstRun, /GUILDALF_WEBHOOK_SECRET: "\$\{DISCOURSE_WEBHOOK_SECRET\}"/);
  assert.match(firstRun, /GUILDALF_WEBHOOK_EVENTS: "topic_solved,user_badge_granted,post_created"/);
  assert.match(firstRun, /GUILDALF_EXPOSE_FINANCIAL_FIGURES: false/);
  assert.match(firstRun, /test -d discourse-solved \|\| git clone --depth 1/);
  assert.match(firstRun, /test -d guildalf-src \|\| git clone --depth 1 'https:\/\/github\.com\/Colorado-Startups\/guildalf\.git' guildalf-src/);
  assert.match(firstRun, /discourse\/plugin \$home\/plugins\/discourse-guildalf/);
  const leakPattern = new RegExp(
    '\\$' + '9' + '9\\b|guildalf' + '-pro|communitas',
    'i'
  );
  assert.doesNotMatch(firstRun, leakPattern);

  const letsencryptYml = generateAppYml(genericBlueprint, {
    hostname: 'forum.guild.example.org',
    tlsMode: 'letsencrypt',
  });
  assert.match(letsencryptYml, /templates\/web\.ssl\.template\.yml/);
  assert.match(letsencryptYml, /templates\/web\.letsencrypt\.ssl\.template\.yml/);
  assert.match(letsencryptYml, /"443:443"/);

  const mcpConfig = buildDiscourseMcpConfig({ hostname: 'forum.coloradostartups.org' });
  assert.equal(mcpConfig.mcpServers.discourse.command, 'npx');
  assert.deepEqual(mcpConfig.mcpServers.discourse.args, [
    '-y',
    '@discourse/mcp@latest',
    '--site',
    'https://forum.coloradostartups.org',
    '--read-only',
  ]);
  assert.equal(mcpConfig.mcpServers.discourse.env.DISCOURSE_API_KEY, '${DISCOURSE_MCP_API_KEY}');

  const mcpConfigWithProfile = buildDiscourseMcpConfig({
    hostname: 'forum.coloradostartups.org',
    profilePath: '~/.config/discourse-mcp.json',
  });
  assert.deepEqual(mcpConfigWithProfile.mcpServers.discourse.args, [
    '-y',
    '@discourse/mcp@latest',
    '--site',
    'https://forum.coloradostartups.org',
    '--profile',
    '~/.config/discourse-mcp.json',
    '--read-only',
  ]);
  const mcpProfile = buildDiscourseMcpProfileTemplate({ hostname: 'forum.coloradostartups.org' });
  assert.deepEqual(mcpProfile, {
    auth_pairs: [
      {
        site: 'https://forum.coloradostartups.org',
        api_key: '${DISCOURSE_MCP_API_KEY}',
        api_username: '${DISCOURSE_MCP_API_USERNAME}',
      },
    ],
  });

  // Literal ~ in HTTPS repository URL paths and quoted ": " scalars in YAML block lists succeed cleanly.
  const tildeBlueprint = structuredClone(genericBlueprint);
  tildeBlueprint.project = {
    ...tildeBlueprint.project,
    plugin_repo: 'https://git.example.org/~team/guildalf.git',
  };
  const tildeYml = generateAppYml(tildeBlueprint, { hostname: 'forum.guild.example.org' });
  assert.match(tildeYml, /'https:\/\/git\.example\.org\/~team\/guildalf\.git'/);

  const quotedListYaml = readFileSync(resolve(REPO_ROOT, 'blueprints/guildalf.yaml'), 'utf8').replace(
    'locations: [Your City]',
    'locations:\n        - "Denver: Downtown"'
  );
  const parsedQuoted = parseBlueprintYaml(quotedListYaml);
  assert.equal(validateBlueprint(parsedQuoted), true);
  assert.deepEqual(extractBlueprintRegions(parsedQuoted)[5].locations, ['Denver: Downtown']);

  const webhookConfig = buildDiscourseWebhookConfig(coloradoBlueprint);
  assert.equal(webhookConfig.payloadUrl, 'https://community.coloradostartups.org/webhooks/discourse');
  assert.deepEqual(webhookConfig.events, ['topic_solved', 'user_badge_granted', 'post_created']);
});

test('discourse/generate-app-yml.ts rejects Discourse core fork, SSRF/PRC hosts, shell injection, empty overrides, and preset traversal', () => {
  const blueprint = parseBlueprintYaml(
    readFileSync(resolve(REPO_ROOT, 'blueprints/presets/colorado.yaml'), 'utf8')
  );
  const broken = structuredClone(blueprint);
  broken.project = { ...broken.project, discourse_fork: true };
  broken.tiers = {
    ...broken.tiers,
    privacy: { ...broken.tiers?.privacy, expose_financial_figures: true },
  };
  broken.cloudflare = {
    ...broken.cloudflare,
    r2: { region: 'us-east-1' },
  };

  assert.throws(
    () => generateAppYml(broken),
    /discourse_fork must be false.*expose_financial_figures must be false.*region must be "auto"/s
  );

  // Empty / whitespace-only overrides must throw rather than silently falling back.
  for (const badHost of ['', '   ', 'forum.example.cn', 'api.deepseek.com', 'localhost', '127.0.0.1', '10.0.0.1', '172.16.0.5', '192.168.1.1', '169.254.169.254', '::1', 'fc00::1', 'fe80::1', 'forum.org;rm -rf /']) {
    assert.throws(
      () => generateAppYml(blueprint, { hostname: badHost }),
      `Expected hostname "${badHost}" to be rejected`
    );
    assert.throws(
      () => buildDiscourseMcpConfig({ hostname: badHost }),
      `Expected MCP hostname "${badHost}" to be rejected`
    );
  }

  for (const badUrl of [
    '',
    '   ',
    'https://',
    'http://guild.example.org',
    'https://user:pass@guild.example.org',
    'https://guild.example.cn',
    'https://127.0.0.1/hook',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/hook',
    'https://guild.example.org;id',
  ]) {
    assert.throws(
      () => generateAppYml(blueprint, { workerSiteUrl: badUrl }),
      `Expected workerSiteUrl "${badUrl}" to be rejected`
    );
    assert.throws(
      () => buildDiscourseWebhookConfig(blueprint, { workerSiteUrl: badUrl }),
      `Expected webhook workerSiteUrl "${badUrl}" to be rejected`
    );
  }

  assert.throws(() => buildDiscourseMcpConfig({ hostname: 'http://forum.example.org' }));
  assert.throws(() => buildDiscourseMcpConfig({ hostname: 'https://' }));
  assert.throws(() => buildDiscourseMcpConfig({ hostname: 'https://user:pass@forum.example.org' }));

  // Reject unsafe R2, email, env identifier, integer bound, and git clone URL configs.
  const badR2 = structuredClone(blueprint);
  badR2.cloudflare = {
    ...badR2.cloudflare,
    r2: {
      region: 'auto',
      endpoint: 'https://169.254.169.254',
      cdn_url: '  ',
      access_key_id_env: 'bad-env-name',
    },
  };
  assert.throws(() => generateAppYml(badR2));

  const badEmail = structuredClone(blueprint);
  badEmail.cloudflare = {
    ...badEmail.cloudflare,
    email_routing: {
      smtp_host: 'localhost',
      smtp_port: 70000,
      inbound_domain: '   ',
      smtp_user_env: 'not valid',
    },
  };
  assert.throws(() => generateAppYml(badEmail));

  const badRepo = structuredClone(blueprint);
  badRepo.project = {
    ...badRepo.project,
    plugin_repo: "https://github.com/Colorado-Startups/guildalf.git'; touch /tmp/pwned #",
  };
  assert.throws(() => generateAppYml(badRepo));

  const badWindow = structuredClone(blueprint);
  badWindow.karma = { ...badWindow.karma, reset_window_days: 0 };
  assert.throws(() => generateAppYml(badWindow));

  // Reject --preset path traversal while accepting valid preset names.
  assert.throws(() => resolvePresetPath('../../etc/passwd'), /Invalid preset name/);
  assert.throws(() => resolvePresetPath('foo/bar'), /Invalid preset name/);
  assert.throws(() => parseCliArgs(['--preset', '../secrets']), /Invalid preset name/);
  assert.match(resolvePresetPath('colorado'), /blueprints\/presets\/colorado\.yaml$/);
});

test('discourse/plugin/ Ruby tier names, min_usd thresholds, regions, and Karma weights match CANONICAL_TIERS 1-for-1', () => {
  const karmaEngineRb = readFileSync(
    resolve(REPO_ROOT, 'discourse/plugin/lib/guildalf/karma_engine.rb'),
    'utf8'
  );
  const pluginRb = readFileSync(resolve(REPO_ROOT, 'discourse/plugin/plugin.rb'), 'utf8');
  const controllerRb = readFileSync(
    resolve(REPO_ROOT, 'discourse/plugin/app/controllers/guildalf/levels_controller.rb'),
    'utf8'
  );
  const coloradoBlueprint = parseBlueprintYaml(
    readFileSync(resolve(REPO_ROOT, 'blueprints/presets/colorado.yaml'), 'utf8')
  );

  const tiersMatch = karmaEngineRb.match(/TIERS = \{([\s\S]*?)\n\s*\}\.freeze/);
  assert.ok(tiersMatch, 'Could not find TIERS constant in karma_engine.rb');

  const tierEntryRegex = /"(L[0-5])"\s*=>\s*\{([\s\S]*?)\}/g;
  const rubyTiers: Array<{
    code: string;
    name: string;
    bandLabel: string;
    minUsd: number;
    hallSlug: string;
  }> = [];

  for (const match of tiersMatch[1].matchAll(tierEntryRegex)) {
    const body = match[2];
    const code = body.match(/code:\s*"([^"]+)"/)?.[1];
    const name = body.match(/name:\s*"([^"]+)"/)?.[1];
    const bandLabel = body.match(/band_label:\s*"([^"]+)"/)?.[1];
    const minUsdRaw = body.match(/min_usd:\s*([0-9_]+)/)?.[1];
    const hallSlug = body.match(/hall_slug:\s*"([^"]+)"/)?.[1];
    assert.ok(code && name && bandLabel && minUsdRaw !== undefined && hallSlug, `Incomplete tier entry for ${match[1]}`);
    rubyTiers.push({
      code,
      name,
      bandLabel,
      minUsd: Number.parseInt(minUsdRaw.replaceAll('_', ''), 10),
      hallSlug,
    });
  }

  assert.equal(rubyTiers.length, CANONICAL_TIERS.length);
  for (let i = 0; i < CANONICAL_TIERS.length; i++) {
    const canonical = CANONICAL_TIERS[i];
    const ruby = rubyTiers[i];
    const yamlTier = coloradoBlueprint.tiers?.levels?.[i];
    assert.equal(ruby.code, canonical.code);
    assert.equal(ruby.name, canonical.name);
    assert.equal(ruby.bandLabel, canonical.bandLabel);
    assert.equal(ruby.minUsd, canonical.minUsd);
    assert.equal(ruby.hallSlug, canonical.hallSlug);
    assert.equal(yamlTier?.code, canonical.code);
    assert.equal(yamlTier?.name, canonical.name);
    assert.equal(yamlTier?.min_usd, canonical.minUsd);
  }

  // Verify historical 7c69aa1 drift (L1=Basecamp / L3=Ridgeline / L4=Summit) is completely eliminated.
  assert.equal(rubyTiers[1].name, 'Foothills');
  assert.equal(rubyTiers[3].name, 'Timberline');
  assert.equal(rubyTiers[4].name, 'Alpine');
  assert.doesNotMatch(karmaEngineRb, /\bRidgeline\b|\bSummit\b|communitas/i);

  const regionsBlock = karmaEngineRb.match(/REGIONS = %w\[([\s\S]*?)\]\.freeze/)?.[1] || '';
  const rubyRegions = regionsBlock.trim().split(/\s+/);
  assert.deepEqual(rubyRegions, CANONICAL_REGIONS);

  for (const [eventType, weight] of Object.entries(KARMA_WEIGHTS)) {
    const weightRegex = new RegExp(`"${eventType}"\\s*=>\\s*${weight}\\b`);
    assert.match(karmaEngineRb, weightRegex, `Missing or mismatched Ruby weight for ${eventType}`);
  }
  assert.match(karmaEngineRb, new RegExp(`DEFAULT_KARMA_WINDOW_DAYS = 30\\b`));
  assert.match(karmaEngineRb, new RegExp(`DEFAULT_DAILY_KUDOS_CAP = ${ANTI_GAMING.peerKudosDailyCap}\\b`));
  assert.match(karmaEngineRb, new RegExp(`DEFAULT_PAIR_WEEKLY_KUDOS_CAP = ${ANTI_GAMING.peerKudosPairWeeklyCap}\\b`));
  assert.match(karmaEngineRb, new RegExp(`DEFAULT_WELCOME_DIMINISHING_AFTER = ${ANTI_GAMING.welcomeNewcomerDiminishingAfter}\\b`));
  assert.match(karmaEngineRb, new RegExp(`DEFAULT_WELCOME_DIMINISHED_POINTS = ${ANTI_GAMING.welcomeNewcomerDiminishingWeight}\\b`));
  assert.match(karmaEngineRb, new RegExp(`DEFAULT_WELCOME_DAILY_CAP = ${ANTI_GAMING.welcomeNewcomerDailyCap}\\b`));

  // Verify private_metric_usd redaction, log parameter filtering, guardian profile checks, locks, and HUD defaults.
  assert.match(pluginRb, /guildalf_private_metric_usd/);
  assert.match(pluginRb, /filter_parameters \|=/);
  assert.match(karmaEngineRb, /redact_private_fields/);
  assert.match(karmaEngineRb, /GamificationScoreEvent/);
  assert.match(karmaEngineRb, /missing_giver/);
  assert.match(controllerRb, /ensure_can_see_profile!/);
  assert.match(controllerRb, /DistributedMutex\.synchronize/);
  assert.match(controllerRb, /ActiveRecord::Base\.transaction/);
  assert.match(controllerRb, /private_metric_usd/);
  assert.match(controllerRb, /PluginStore/);
  assert.match(controllerRb, /GamificationScoreEvent/);
  assert.match(controllerRb, /invalid_private_metric/);

  const themeAbout = JSON.parse(
    readFileSync(resolve(REPO_ROOT, 'discourse/theme-component/about.json'), 'utf8')
  ) as { component: boolean; license_url: string; name: string };
  assert.equal(themeAbout.component, true);
  assert.match(themeAbout.license_url, /LICENSES\/GPL-2\.0\.txt$/);

  const hudScss = readFileSync(resolve(REPO_ROOT, 'discourse/theme-component/common/common.scss'), 'utf8');
  const hudGjs = readFileSync(
    resolve(REPO_ROOT, 'discourse/theme-component/javascripts/discourse/api-initializers/guildalf-hud.gjs'),
    'utf8'
  );
  assert.match(hudScss, /#001970/i);
  assert.match(hudGjs, /@glimmer\/component/);
  assert.match(hudGjs, /currentUser\?\.guildalf/);
  assert.match(hudGjs, /sanitizeRegionGamesUrl/);
  assert.match(hudGjs, /DEFAULT_REGION_GAMES_URL = "\/c\/region-games"/);
  assert.match(hudGjs, /readRawHiddenPreference\(\) === null/);
  assert.match(hudGjs, /hideHud/);
  assert.match(hudGjs, /showHud/);
});

test('worker/src/discourse-bridge.ts exports version and pure parser helpers', () => {
  assert.equal(DISCOURSE_BRIDGE_VERSION, '0.2.0');
  assert.equal(resolveDiscourseSignature('sha256=' + 'A'.repeat(64)), 'sha256=' + 'a'.repeat(64));
  assert.equal(resolveDiscourseSignature('md5=1234'), null);

  assert.equal(
    parseDiscourseEventName(new Headers({ 'x-discourse-event': 'topic_solved' })),
    'topic_solved'
  );
  assert.equal(
    parseDiscourseEventName(new Headers({ 'x-discourse-event-type': 'solved' })),
    'topic_solved'
  );

  assert.equal(
    extractDiscourseRegionId({ topic: { category_slug: 'plasma-prairie' } }),
    'plasma-prairie'
  );
  assert.equal(
    extractDiscourseRegionId({ post: { tags: ['guildalf', 'fluxon-ridge'] } }),
    'fluxon-ridge'
  );
  assert.equal(
    extractDiscourseRegionId({ topic: { category_slug: 'fusion-canyon' } }),
    'plasma-prairie'
  );
  assert.equal(
    extractDiscourseRegionId({ post: { tags: ['guildalf', 'space-peak'] } }),
    'fluxon-ridge'
  );
  assert.equal(mapBadgeToKarmaEventType('helios-mesa'), 'region_event');
  assert.equal(mapBadgeToKarmaEventType('therma-caldera'), 'region_event');

  const nameOnlyBadge = parseDiscourseWebhookPayload({
    eventName: 'user_badge_granted',
    payload: {
      user_badge: {
        id: 88,
        badge: { name: 'Helios Mesa' },
        user: { username: 'west-founder' },
      },
    },
  });
  assert.equal(nameOnlyBadge.ok, true);
  if (nameOnlyBadge.ok && nameOnlyBadge.action === 'award') {
    assert.equal(nameOnlyBadge.event.eventType, 'region_event');
    assert.equal(nameOnlyBadge.event.regionId, 'zeolite-plateau');
  }

  const standaloneBadgeSlug = parseDiscourseWebhookPayload({
    eventName: 'user_badge_granted',
    payload: {
      id: 89,
      badge_slug: 'space-peak',
      username: 'cos-founder',
    },
  });
  assert.equal(standaloneBadgeSlug.ok, true);
  if (standaloneBadgeSlug.ok && standaloneBadgeSlug.action === 'award') {
    assert.equal(standaloneBadgeSlug.event.eventType, 'region_event');
    assert.equal(standaloneBadgeSlug.event.regionId, 'fluxon-ridge');
  }

  assert.equal(mapBadgeToKarmaEventType('Great Answer'), 'accepted_solution');
  assert.equal(mapBadgeToKarmaEventType('Newcomer Welcome'), 'welcome_newcomer');
  assert.equal(mapBadgeToKarmaEventType('Peer Kudos'), 'peer_kudos');
  assert.equal(mapBadgeToKarmaEventType('photon-mountain'), 'region_event');
  assert.equal(mapBadgeToKarmaEventType('Read Guidelines'), null);

  const parsedWelcome = parseDiscourseWebhookPayload({
    eventName: 'post_created',
    payload: {
      post: {
        id: 501,
        post_number: 2,
        category_slug: 'tavern',
        username: 'welcomer-co',
        topic_author_username: 'new-founder',
      },
    },
    priorWelcomesToday: 5,
  });
  assert.equal(parsedWelcome.ok, true);
  if (parsedWelcome.ok && parsedWelcome.action === 'award') {
    assert.equal(parsedWelcome.event.eventType, 'welcome_newcomer');
    assert.equal(parsedWelcome.event.points, 2);
    assert.equal(parsedWelcome.event.sourceRef, 'discourse:post_created:501');
  } else {
    assert.fail('Expected parsedWelcome to award +2 points');
  }

  const parsedKudos = parseDiscourseWebhookPayload({
    eventName: 'user_badge_granted',
    payload: {
      user_badge: {
        id: 601,
        badge: { slug: 'peer-kudos', name: 'Peer Kudos' },
        user: { username: 'receiver-co' },
        granted_by: { username: 'giver-co' },
      },
    },
  });
  assert.equal(parsedKudos.ok, true);
  if (parsedKudos.ok && parsedKudos.action === 'award') {
    assert.equal(parsedKudos.event.eventType, 'peer_kudos');
    assert.equal(parsedKudos.event.giverHandle, 'giver-co');
    assert.equal(parsedKudos.event.handle, 'receiver-co');
  } else {
    assert.fail('Expected parsedKudos to preserve giverHandle');
  }
});

test('handleDiscourseWebhook returns 503 when DISCOURSE_WEBHOOK_SECRET is missing or whitespace-only', async () => {
  const payload = { topic: { id: 10 }, post: { username: 'solver-co' } };

  const missingSecretRes = await handleDiscourseWebhook(
    await signedDiscourseRequest('topic_solved', payload, { signatureOverride: 'sha256=' + '0'.repeat(64) }),
    { ...BRIDGE_TEST_ENV, DISCOURSE_WEBHOOK_SECRET: undefined }
  );
  assert.equal(missingSecretRes.status, 503);
  assert.equal(((await missingSecretRes.json()) as { error: string }).error, 'webhook_secret_not_configured');

  const whitespaceSecretRes = await handleDiscourseWebhook(
    await signedDiscourseRequest('topic_solved', payload, { signatureOverride: null }),
    { ...BRIDGE_TEST_ENV, DISCOURSE_WEBHOOK_SECRET: '   \t\n  ' }
  );
  assert.equal(whitespaceSecretRes.status, 503);
  assert.equal(((await whitespaceSecretRes.json()) as { error: string }).error, 'webhook_secret_not_configured');
});

test('handleDiscourseWebhook verifies HMAC-SHA256, awards Sparks, enforces D1 deduplication and atomic welcome/kudos caps', async () => {
  const { sqlite, env } = createTestD1Env();
  try {
    // 1. Rejects non-POST and invalid/missing HMAC signatures.
    const getRes = await handleDiscourseWebhook(
      await signedDiscourseRequest('topic_solved', {}, { method: 'GET' }),
      env
    );
    assert.equal(getRes.status, 405);

    const missingSigRes = await handleDiscourseWebhook(
      await signedDiscourseRequest('topic_solved', { topic: { id: 10 }, post: { username: 'a' } }, { signatureOverride: null }),
      env
    );
    assert.equal(missingSigRes.status, 401);

    const badSigRes = await handleDiscourseWebhook(
      await signedDiscourseRequest(
        'topic_solved',
        { topic: { id: 10 }, post: { username: 'a' } },
        { signatureOverride: 'sha256=' + '0'.repeat(64) }
      ),
      env
    );
    assert.equal(badSigRes.status, 401);

    // 2. topic_solved awards +15 accepted_solution, blocks case-insensitive self-award, and deduplicates.
    const selfSolvedMixedCase = await handleDiscourseWebhook(
      await signedDiscourseRequest('topic_solved', {
        topic: { id: 41, author_username: 'Asker-CO' },
        post: { id: 900, username: 'asker-co' },
      }),
      env
    );
    assert.equal(selfSolvedMixedCase.status, 202);
    const selfSolvedBody = (await selfSolvedMixedCase.json()) as { ok: boolean; skipped: boolean; reason: string };
    assert.equal(selfSolvedBody.ok, true);
    assert.equal(selfSolvedBody.skipped, true);
    assert.equal(selfSolvedBody.reason, 'self_award_blocked');

    const solvedPayload = {
      topic: { id: 42, category_slug: 'photon-mountain', author_username: 'asker-co' },
      post: { id: 901, username: 'solver-co' },
    };
    const solvedFirst = await handleDiscourseWebhook(
      await signedDiscourseRequest('topic_solved', solvedPayload),
      env
    );
    assert.equal(solvedFirst.status, 200);
    const solvedBody = (await solvedFirst.json()) as {
      status: string;
      event_type: string;
      points: number;
      source_ref: string;
      region_id: string;
      storage: string;
    };
    assert.equal(solvedBody.status, 'awarded');
    assert.equal(solvedBody.event_type, 'accepted_solution');
    assert.equal(solvedBody.points, 15);
    assert.equal(solvedBody.source_ref, 'discourse:topic_solved:42');
    assert.equal(solvedBody.region_id, 'photon-mountain');
    assert.equal(solvedBody.storage, 'd1');

    const solvedReplay = await handleDiscourseWebhook(
      await signedDiscourseRequest('topic_solved', solvedPayload),
      env
    );
    assert.equal(solvedReplay.status, 200);
    const solvedReplayBody = (await solvedReplay.json()) as { status: string; points: number };
    assert.equal(solvedReplayBody.status, 'duplicate');
    assert.equal(solvedReplayBody.points, 0);

    // 3. post_created awards +5 for first 5 welcomes/day, +2 on 6th..10th, and enforces atomic 10/day cap.
    for (let i = 1; i <= 10; i++) {
      const welcomeRes = await handleDiscourseWebhook(
        await signedDiscourseRequest('post_created', {
          post: {
            id: 1000 + i,
            post_number: 2,
            category_slug: 'tavern',
            username: 'greeter-co',
            topic_author_username: `newcomer-${i}`,
          },
        }),
        env
      );
      assert.equal(welcomeRes.status, 200);
      const welcomeBody = (await welcomeRes.json()) as {
        status: string;
        points: number;
        source_ref: string;
      };
      assert.equal(welcomeBody.status, 'awarded');
      assert.equal(welcomeBody.points, i <= 5 ? 5 : 2);
      assert.equal(welcomeBody.source_ref, `discourse:post_created:${1000 + i}`);
    }

    const eleventhWelcome = await handleDiscourseWebhook(
      await signedDiscourseRequest('post_created', {
        post: {
          id: 1011,
          post_number: 2,
          category_slug: 'tavern',
          username: 'greeter-co',
          topic_author_username: 'newcomer-11',
        },
      }),
      env
    );
    assert.equal(eleventhWelcome.status, 202);
    const eleventhBody = (await eleventhWelcome.json()) as { ok: boolean; skipped: boolean; reason: string };
    assert.equal(eleventhBody.ok, true);
    assert.equal(eleventhBody.skipped, true);
    assert.equal(eleventhBody.reason, 'daily_welcome_cap_reached');

    // Replaying welcome #1 even after reaching daily cap still returns duplicate (0 points).
    const welcomeReplay = await handleDiscourseWebhook(
      await signedDiscourseRequest('post_created', {
        post: {
          id: 1001,
          post_number: 2,
          category_slug: 'tavern',
          username: 'greeter-co',
          topic_author_username: 'newcomer-1',
        },
      }),
      env
    );
    const welcomeReplayBody = (await welcomeReplay.json()) as { status: string; points: number };
    assert.equal(welcomeReplayBody.status, 'duplicate');
    assert.equal(welcomeReplayBody.points, 0);

    // Concurrent welcome burst for a fresh welcomer never exceeds 10 awards/day.
    const burstWelcomes = await Promise.all(
      Array.from({ length: 12 }, (_, idx) =>
        signedDiscourseRequest('post_created', {
          post: {
            id: 3000 + idx,
            post_number: 2,
            category_slug: 'tavern',
            username: 'burst-greeter',
            topic_author_username: `burst-newcomer-${idx}`,
          },
        }).then((req) => handleDiscourseWebhook(req, env))
      )
    );
    const burstStatuses = burstWelcomes.map((r) => r.status);
    assert.equal(burstStatuses.filter((s) => s === 200).length, 10);
    assert.equal(burstStatuses.filter((s) => s === 202).length, 2);

    // Case-insensitive self-welcome is blocked cleanly.
    const selfWelcome = await handleDiscourseWebhook(
      await signedDiscourseRequest('post_created', {
        post: {
          id: 1099,
          post_number: 2,
          category_slug: 'tavern',
          username: 'Solo-Founder',
          topic_author_username: 'solo-founder',
        },
      }),
      env
    );
    assert.equal(selfWelcome.status, 202);
    assert.equal(((await selfWelcome.json()) as { reason: string }).reason, 'self_award_blocked');

    // Non-welcome post is skipped cleanly with 202.
    const regularPost = await handleDiscourseWebhook(
      await signedDiscourseRequest('post_created', {
        post: { id: 2001, post_number: 2, category_slug: 'l2-basecamp', username: 'greeter-co' },
      }),
      env
    );
    assert.equal(regularPost.status, 202);
    assert.equal(((await regularPost.json()) as { reason: string }).reason, 'not_a_welcome_post');

    // Invalid JSON and oversized payloads are rejected after signature/bounds checks.
    const badJsonRes = await handleDiscourseWebhook(
      await signedDiscourseRequest('topic_solved', '{not-json'),
      env
    );
    assert.equal(badJsonRes.status, 400);

    const oversizedBody = 'x'.repeat(257 * 1024);
    const oversizedRes = await handleDiscourseWebhook(
      await signedDiscourseRequest('topic_solved', oversizedBody),
      env
    );
    assert.equal(oversizedRes.status, 413);

    // 4. user_badge_granted maps guildalf-eligible badges, enforces atomic peer_kudos caps, and rejects unattributed kudos.
    const anonymousKudos = await handleDiscourseWebhook(
      await signedDiscourseRequest('user_badge_granted', {
        user_badge: {
          id: 76,
          badge: { slug: 'peer-kudos', name: 'Peer Kudos' },
          user: { username: 'helper-co' },
        },
      }),
      env
    );
    assert.equal(anonymousKudos.status, 202);
    assert.equal(((await anonymousKudos.json()) as { reason: string }).reason, 'missing_giver_handle');

    const selfKudosMixedCase = await handleDiscourseWebhook(
      await signedDiscourseRequest('user_badge_granted', {
        user_badge: {
          id: 760,
          badge: { slug: 'peer-kudos', name: 'Peer Kudos' },
          user: { username: 'Helper-Co' },
          granted_by: { username: 'helper-co' },
        },
      }),
      env
    );
    assert.equal(selfKudosMixedCase.status, 202);
    assert.equal(((await selfKudosMixedCase.json()) as { reason: string }).reason, 'self_award_blocked');

    const badgePayload = {
      user_badge: {
        id: 77,
        badge: { slug: 'peer-kudos', name: 'Peer Kudos' },
        user: { username: 'helper-co' },
        granted_by: { username: 'solver-co' },
      },
      region_id: 'fluxon-ridge',
    };
    const badgeRes = await handleDiscourseWebhook(
      await signedDiscourseRequest('user_badge_granted', badgePayload),
      env
    );
    assert.equal(badgeRes.status, 200);
    const badgeBody = (await badgeRes.json()) as {
      status: string;
      event_type: string;
      points: number;
      source_ref: string;
      region_id: string;
    };
    assert.equal(badgeBody.status, 'awarded');
    assert.equal(badgeBody.event_type, 'peer_kudos');
    assert.equal(badgeBody.points, 10);
    assert.equal(badgeBody.source_ref, 'discourse:user_badge_granted:77');
    assert.equal(badgeBody.region_id, 'fluxon-ridge');

    // Replay of the exact same kudos badge returns duplicate (0 points), not a cap error.
    const badgeReplay = await handleDiscourseWebhook(
      await signedDiscourseRequest('user_badge_granted', badgePayload),
      env
    );
    assert.equal(badgeReplay.status, 200);
    assert.equal(((await badgeReplay.json()) as { status: string }).status, 'duplicate');

    // Same pair within 7 days (new badge id) hits weekly_pair_cap_reached (1/week/pair).
    const pairCapRes = await handleDiscourseWebhook(
      await signedDiscourseRequest('user_badge_granted', {
        user_badge: {
          id: 770,
          badge: { slug: 'peer-kudos', name: 'Peer Kudos' },
          user: { username: 'helper-co' },
          granted_by: { username: 'Solver-CO' },
        },
      }),
      env
    );
    assert.equal(pairCapRes.status, 202);
    const pairCapBody = (await pairCapRes.json()) as { ok: boolean; skipped: boolean; reason: string };
    assert.equal(pairCapBody.ok, true);
    assert.equal(pairCapBody.skipped, true);
    assert.equal(pairCapBody.reason, 'weekly_pair_cap_reached');

    // Concurrent peer_kudos burst from a fresh giver to 5 receivers awards at most 3/day.
    const kudosBurst = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        signedDiscourseRequest('user_badge_granted', {
          user_badge: {
            id: 4000 + idx,
            badge: { slug: 'peer-kudos', name: 'Peer Kudos' },
            user: { username: `kudos-rx-${idx}` },
            granted_by: { username: 'kudos-burst-giver' },
          },
        }).then((req) => handleDiscourseWebhook(req, env))
      )
    );
    assert.equal(kudosBurst.filter((r) => r.status === 200).length, 3);
    const skippedKudosBodies = await Promise.all(
      kudosBurst.filter((r) => r.status === 202).map((r) => r.json() as Promise<{ reason: string }>)
    );
    assert.equal(skippedKudosBodies.length, 2);
    for (const skipped of skippedKudosBodies) {
      assert.equal(skipped.reason, 'daily_giver_cap_reached');
    }

    const unmappedBadge = await handleDiscourseWebhook(
      await signedDiscourseRequest('user_badge_granted', {
        user_badge: {
          id: 78,
          badge: { slug: 'autobiographer', name: 'Autobiographer' },
          user: { username: 'helper-co' },
        },
      }),
      env
    );
    assert.equal(unmappedBadge.status, 202);
    assert.equal(((await unmappedBadge.json()) as { reason: string }).reason, 'unmapped_badge');

    // 5. Opted-out member receives status: opted_out and 0 points.
    sqlite
      .prepare(
        `INSERT INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, sparks_opt_out, is_ai_agent)
         VALUES ('quiet-founder', 'Quiet Founder', 'L1', 'revenue_led', 'photon-mountain', 99000, 1, 0)`
      )
      .run();

    const optedOutRes = await handleDiscourseWebhook(
      await signedDiscourseRequest('topic_solved', {
        topic: { id: 88 },
        post: { username: 'quiet-founder' },
      }),
      env
    );
    assert.equal(optedOutRes.status, 200);
    const optedOutBody = (await optedOutRes.json()) as { status: string; points: number };
    assert.equal(optedOutBody.status, 'opted_out');
    assert.equal(optedOutBody.points, 0);
  } finally {
    sqlite.close();
  }
});
