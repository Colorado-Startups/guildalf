import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { generateAppYml, parseBlueprintYaml, validateBlueprint } from './generate-app-yml.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const blueprintPath = resolve(__dirname, '../blueprints/communitas.yaml');
const rawBlueprint = readFileSync(blueprintPath, 'utf8');

test('parses blueprints/communitas.yaml with all 6 tiers and 6 Colorado regions', () => {
  const blueprint = parseBlueprintYaml(rawBlueprint);
  assert.equal(validateBlueprint(blueprint), true);

  assert.equal(blueprint.project.discourse_fork, false);
  assert.equal(blueprint.tiers.privacy.expose_financial_figures, false);

  const tierCodes = blueprint.tiers.levels.map((level) => `${level.code}:${level.name}`);
  assert.deepEqual(tierCodes, [
    'L0:Trailhead',
    'L1:Basecamp',
    'L2:Timberline',
    'L3:Ridgeline',
    'L4:Summit',
    'L5:14er',
  ]);

  const regionIds = blueprint.regions.map((region) => region.id);
  assert.deepEqual(regionIds, [
    'aero-plateau',
    'fusion-canyon',
    'genome-basin',
    'photon-mountain',
    'space-peak',
    'therma-mesa',
  ]);
});

test('verifies 30-day Sparks Karma weights and anti-gaming caps', () => {
  const blueprint = parseBlueprintYaml(rawBlueprint);
  assert.equal(blueprint.karma.currency_name, 'Sparks');
  assert.equal(blueprint.karma.reset_window_days, 30);
  assert.deepEqual(blueprint.karma.weights, {
    accepted_solution: 15,
    peer_kudos: 10,
    region_event: 20,
    merged_oss_pr: 25,
    welcome_newcomer: 5,
  });
  assert.equal(blueprint.karma.anti_gaming.peer_kudos_daily_cap, 3);
  assert.equal(blueprint.karma.anti_gaming.peer_kudos_pair_weekly_cap, 1);
  assert.equal(blueprint.karma.anti_gaming.welcome_newcomer_diminishing_after, 5);
  assert.equal(blueprint.karma.anti_gaming.self_award_blocked, true);
});

test('generates upstream discourse_docker app.yml with R2 auto, Valkey, pgvector, MCP, and plugin hook', () => {
  const blueprint = parseBlueprintYaml(rawBlueprint);
  const appYml = generateAppYml(blueprint, { hostname: 'forum.coloradostartups.org' });

  assert.match(appYml, /templates\/postgres\.template\.yml/);
  assert.match(appYml, /templates\/valkey\.template\.yml/);
  assert.match(appYml, /templates\/cloudflare\.template\.yml/);
  assert.match(appYml, /DISCOURSE_HOSTNAME: "forum\.coloradostartups\.org"/);
  assert.match(appYml, /DISCOURSE_USE_S3: true/);
  assert.match(appYml, /DISCOURSE_S3_REGION: auto/);
  assert.match(appYml, /DISCOURSE_PGVECTOR_ENABLED: true/);
  assert.match(appYml, /DISCOURSE_ENABLE_MCP: true/);
  assert.match(appYml, /CREATE EXTENSION IF NOT EXISTS vector;/);
  assert.match(appYml, /Colorado-Startups\/communitas\.git/);
  assert.match(appYml, /discourse-communitas/);
  assert.match(appYml, /\$\{R2_ACCESS_KEY_ID\}/);
  assert.match(appYml, /\$\{R2_SECRET_ACCESS_KEY\}/);
  assert.doesNotMatch(appYml, /sk-live|ghp_|AIza/);
});

test('rejects invalid blueprint settings such as core fork or exposed financials', () => {
  const blueprint = parseBlueprintYaml(rawBlueprint);
  const broken = structuredClone(blueprint);
  broken.project.discourse_fork = true;
  broken.tiers.privacy.expose_financial_figures = true;
  broken.cloudflare.r2.region = 'us-east-1';

  assert.throws(
    () => generateAppYml(broken),
    /discourse_fork must be false.*expose_financial_figures must be false.*region must be "auto"/s
  );
});
