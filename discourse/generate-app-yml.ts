#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Strict TypeScript Node 24 generator: reads a Guildalf blueprint YAML and emits a
// reproducible upstream discourse_docker app.yml plus @discourse/mcp and webhook config.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type YamlScalar = string | number | boolean | null;
export type YamlValue = YamlScalar | YamlValue[] | { [key: string]: YamlValue };

export interface BlueprintTierLevel {
  code: string;
  name: string;
  band_label?: string;
  min_usd?: number;
  hall_slug?: string;
  tracks?: string[];
}

export interface BlueprintRegionItem {
  id: string;
  name: string;
  cities?: string[];
  locations?: string[];
}

export interface GuildalfBlueprint {
  project?: {
    name?: string;
    version?: string;
    preset?: string;
    community_name?: string;
    site_url?: string;
    main_site_url?: string;
    discourse_fork?: boolean;
    plugin_repo?: string;
    solved_repo?: string;
    gamification_repo?: string;
    ai_repo?: string;
  };
  tiers?: {
    privacy?: {
      expose_financial_figures?: boolean;
      private_field_name?: string;
      public_fields?: string[];
    };
    tracks?: string[];
    levels?: BlueprintTierLevel[];
  };
  regions?:
    | BlueprintRegionItem[]
    | {
        co_brand_line?: string;
        list?: BlueprintRegionItem[];
      };
  karma?: {
    currency_name?: string;
    reset_window_days?: number;
    quarterly_window_days?: number;
    opt_out_supported?: boolean;
    weights?: Record<string, number>;
    anti_gaming?: {
      peer_kudos_daily_cap?: number;
      peer_kudos_pair_weekly_cap?: number;
      welcome_newcomer_diminishing_after?: number;
      welcome_newcomer_diminishing_weight?: number;
      welcome_newcomer_daily_cap?: number;
      self_award_blocked?: boolean;
    };
  };
  cloudflare?: {
    compute?: string;
    database?: string;
    media_storage?: string;
    email?: string;
    ai_models?: string[];
    mcp_endpoint?: string;
    tunnel?: {
      enabled?: boolean;
      hostname?: string;
    };
    r2?: {
      enabled?: boolean;
      region?: string;
      bucket?: string;
      endpoint?: string;
      cdn_url?: string;
      access_key_id_env?: string;
      secret_access_key_env?: string;
    };
    email_routing?: {
      enabled?: boolean;
      inbound_domain?: string;
      smtp_host?: string;
      smtp_port?: number;
      smtp_user_env?: string;
      smtp_pass_env?: string;
    };
  };
  infrastructure?: {
    cache_engine?: string;
    pgvector_enabled?: boolean;
    discourse_mcp_enabled?: boolean;
    discourse_gamification_enabled?: boolean;
    discourse_solved_enabled?: boolean;
    expose_ports?: boolean;
  };
  discourse?: {
    hostname?: string;
    tls_mode?: 'cloudflare_tunnel' | 'letsencrypt';
    webhook_events?: string[];
  };
  [key: string]: unknown;
}

export interface GenerateAppYmlOptions {
  hostname?: string | null;
  developerEmails?: string | null;
  workerSiteUrl?: string | null;
  tlsMode?: 'cloudflare_tunnel' | 'letsencrypt';
  exposePorts?: boolean;
}

export interface DiscourseMcpConnectorConfig {
  mcpServers: {
    discourse: {
      command: 'npx';
      args: string[];
      env: {
        DISCOURSE_API_KEY: string;
        DISCOURSE_API_USERNAME: string;
      };
    };
  };
}

export interface DiscourseWebhookConfig {
  payloadUrl: string;
  contentType: 'application/json';
  signatureHeader: 'X-Discourse-Event-Signature';
  signatureAlgorithm: 'sha256';
  secretEnv: 'DISCOURSE_WEBHOOK_SECRET';
  events: readonly ['topic_solved', 'user_badge_granted', 'post_created'];
  active: true;
}

export const DISCOURSE_WEBHOOK_EVENTS = [
  'topic_solved',
  'user_badge_granted',
  'post_created',
] as const;

const REQUIRED_KARMA_WEIGHTS = [
  'accepted_solution',
  'peer_kudos',
  'region_event',
  'merged_oss_pr',
  'welcome_newcomer',
] as const;

function stripComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inDouble && ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
}

function parseScalar(raw: string): YamlValue {
  const value = raw.trim();
  if (value === '') return '';
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null' || value === '~') return null;
  if (/^-?\d+$/.test(value)) return Number.parseInt(value, 10);
  if (/^-?\d+\.\d+$/.test(value)) return Number.parseFloat(value);
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return splitInlineItems(inner).map((item) => parseScalar(item));
  }
  return value;
}

function splitInlineItems(inner: string): string[] {
  const items: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    if (ch === ',' && !inSingle && !inDouble) {
      items.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() !== '') {
    items.push(current.trim());
  }
  return items;
}

function splitKeyValue(text: string): [string, string] {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === ':' && !inSingle && !inDouble && (i === text.length - 1 || /\s/.test(text[i + 1]))) {
      return [text.slice(0, i).trim(), text.slice(i + 1).trim()];
    }
  }
  throw new Error(`Invalid YAML mapping line: ${text}`);
}

/**
 * Deterministic YAML subset parser supporting nested maps, lists of objects,
 * inline arrays, quoted strings, booleans, and numbers.
 */
export function parseBlueprintYaml(yamlText: string): GuildalfBlueprint {
  const rawLines = yamlText.replaceAll('\r\n', '\n').split('\n');
  const tokens: Array<{ indent: number; text: string }> = [];
  for (const rawLine of rawLines) {
    const cleaned = stripComment(rawLine);
    if (!cleaned.trim()) continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    tokens.push({ indent, text: cleaned.trim() });
  }

  let index = 0;

  function parseBlock(minIndent: number): YamlValue {
    if (index >= tokens.length) return {};
    if (tokens[index].text.startsWith('- ')) {
      return parseList(tokens[index].indent);
    }
    return parseMap(minIndent);
  }

  function parseList(listIndent: number): YamlValue[] {
    const items: YamlValue[] = [];
    while (
      index < tokens.length &&
      tokens[index].indent === listIndent &&
      tokens[index].text.startsWith('- ')
    ) {
      const rest = tokens[index].text.slice(2).trim();
      index++;
      if (!rest) {
        items.push(parseBlock(listIndent + 2));
        continue;
      }
      if (rest.includes(': ') || rest.endsWith(':')) {
        const [k, v] = splitKeyValue(rest);
        const obj: Record<string, YamlValue> = {};
        if (v === '') {
          obj[k] = index < tokens.length ? parseBlock(tokens[index].indent) : {};
        } else {
          obj[k] = parseScalar(v);
        }
        while (index < tokens.length && tokens[index].indent > listIndent) {
          const itemIndent = tokens[index].indent;
          const [subKey, subVal] = splitKeyValue(tokens[index].text);
          index++;
          if (subVal === '') {
            obj[subKey] =
              index < tokens.length && tokens[index].indent > itemIndent
                ? parseBlock(tokens[index].indent)
                : {};
          } else {
            obj[subKey] = parseScalar(subVal);
          }
        }
        items.push(obj);
      } else {
        items.push(parseScalar(rest));
      }
    }
    return items;
  }

  function parseMap(mapIndent: number): Record<string, YamlValue> {
    const obj: Record<string, YamlValue> = {};
    while (index < tokens.length && tokens[index].indent >= mapIndent) {
      const token = tokens[index];
      if (token.indent > mapIndent) {
        throw new Error(`Unexpected indentation at: ${token.text}`);
      }
      if (token.text.startsWith('- ')) break;
      const [key, value] = splitKeyValue(token.text);
      index++;
      if (value === '') {
        if (index < tokens.length && tokens[index].indent > token.indent) {
          obj[key] = parseBlock(tokens[index].indent);
        } else {
          obj[key] = {};
        }
      } else {
        obj[key] = parseScalar(value);
      }
    }
    return obj;
  }

  return parseBlock(0) as GuildalfBlueprint;
}

/** Extracts the normalized region list from either legacy array or Guildalf `{ list }` maps. */
export function extractBlueprintRegions(blueprint: GuildalfBlueprint): BlueprintRegionItem[] {
  if (Array.isArray(blueprint.regions)) {
    return blueprint.regions;
  }
  if (blueprint.regions && Array.isArray(blueprint.regions.list)) {
    return blueprint.regions.list;
  }
  return [];
}

/** Validates required privacy, tier, region, Karma, and infrastructure invariants. */
export function validateBlueprint(blueprint: GuildalfBlueprint): true {
  const errors: string[] = [];
  if (!blueprint || typeof blueprint !== 'object') {
    throw new Error('Blueprint must be a YAML mapping object');
  }
  if (blueprint.project?.discourse_fork === true) {
    errors.push('project.discourse_fork must be false (Guildalf never forks Discourse core)');
  }
  const levels = blueprint.tiers?.levels;
  if (!Array.isArray(levels) || levels.length !== 6) {
    errors.push('tiers.levels must define exactly 6 tiers (L0 through L5)');
  }
  if (blueprint.tiers?.privacy?.expose_financial_figures !== false) {
    errors.push('tiers.privacy.expose_financial_figures must be false');
  }
  const regions = extractBlueprintRegions(blueprint);
  if (regions.length === 0) {
    errors.push('regions must define at least one squad or regional chapter');
  }
  const weights = blueprint.karma?.weights;
  for (const key of REQUIRED_KARMA_WEIGHTS) {
    if (typeof weights?.[key] !== 'number' || weights[key] <= 0) {
      errors.push(`karma.weights.${key} must be a positive number`);
    }
  }
  if (blueprint.cloudflare?.r2?.region && blueprint.cloudflare.r2.region !== 'auto') {
    errors.push('cloudflare.r2.region must be "auto" for Cloudflare R2 S3 compatibility');
  }
  if (blueprint.infrastructure?.cache_engine && blueprint.infrastructure.cache_engine !== 'valkey') {
    errors.push('infrastructure.cache_engine must be "valkey"');
  }
  if (
    blueprint.infrastructure?.pgvector_enabled !== undefined &&
    blueprint.infrastructure.pgvector_enabled !== true
  ) {
    errors.push('infrastructure.pgvector_enabled must be true');
  }
  if (
    blueprint.infrastructure?.discourse_mcp_enabled !== undefined &&
    blueprint.infrastructure.discourse_mcp_enabled !== true
  ) {
    errors.push('infrastructure.discourse_mcp_enabled must be true');
  }
  if (errors.length > 0) {
    throw new Error(`Invalid Guildalf blueprint:\n- ${errors.join('\n- ')}`);
  }
  return true;
}

function quoteYamlString(value: string): string {
  return JSON.stringify(value);
}

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

function resolveHostname(blueprint: GuildalfBlueprint, options: GenerateAppYmlOptions): string {
  if (options.hostname && options.hostname.trim()) {
    return options.hostname.trim();
  }
  if (blueprint.discourse?.hostname && blueprint.discourse.hostname.trim()) {
    return blueprint.discourse.hostname.trim();
  }
  if (blueprint.cloudflare?.tunnel?.hostname && blueprint.cloudflare.tunnel.hostname.trim()) {
    return blueprint.cloudflare.tunnel.hostname.trim();
  }
  return '${GUILDALF_DISCOURSE_HOSTNAME}';
}

/** Builds the official @discourse/mcp client connector JSON for HTTPS Discourse instances. */
export function buildDiscourseMcpConfig(options: {
  hostname?: string | null;
  readOnly?: boolean;
} = {}): DiscourseMcpConnectorConfig {
  const host = (options.hostname || 'forum.example.org').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const siteUrl = host.includes('${') ? `https://${host}` : `https://${host}`;
  const args = ['-y', '@discourse/mcp@latest', '--site', siteUrl];
  if (options.readOnly !== false) {
    args.push('--read-only');
  }
  return {
    mcpServers: {
      discourse: {
        command: 'npx',
        args,
        env: {
          DISCOURSE_API_KEY: '${DISCOURSE_MCP_API_KEY}',
          DISCOURSE_API_USERNAME: '${DISCOURSE_MCP_API_USERNAME}',
        },
      },
    },
  };
}

/** Builds the Discourse -> Guildalf Worker HTTP webhook specification. */
export function buildDiscourseWebhookConfig(
  blueprint: GuildalfBlueprint,
  options: GenerateAppYmlOptions = {}
): DiscourseWebhookConfig {
  const workerSiteUrl = normalizeBaseUrl(
    options.workerSiteUrl || blueprint.project?.site_url || 'https://guild.example.org'
  );
  return {
    payloadUrl: `${workerSiteUrl}/webhooks/discourse`,
    contentType: 'application/json',
    signatureHeader: 'X-Discourse-Event-Signature',
    signatureAlgorithm: 'sha256',
    secretEnv: 'DISCOURSE_WEBHOOK_SECRET',
    events: DISCOURSE_WEBHOOK_EVENTS,
    active: true,
  };
}

/** Emits a reproducible upstream discourse_docker app.yml with zero Discourse core fork. */
export function generateAppYml(
  blueprint: GuildalfBlueprint,
  options: GenerateAppYmlOptions = {}
): string {
  validateBlueprint(blueprint);

  const hostname = resolveHostname(blueprint, options);
  const developerEmails = options.developerEmails?.trim() || '${DISCOURSE_DEVELOPER_EMAILS}';
  const workerSiteUrl = normalizeBaseUrl(
    options.workerSiteUrl || blueprint.project?.site_url || 'https://guild.example.org'
  );
  const tlsMode = options.tlsMode || blueprint.discourse?.tls_mode || 'cloudflare_tunnel';
  const exposePorts = Boolean(options.exposePorts ?? blueprint.infrastructure?.expose_ports ?? false);

  const r2 = blueprint.cloudflare?.r2 || {};
  const email = blueprint.cloudflare?.email_routing || {};
  const webhookConfig = buildDiscourseWebhookConfig(blueprint, options);
  const mcpConfig = buildDiscourseMcpConfig({ hostname });

  const pluginRepo = blueprint.project?.plugin_repo || 'https://github.com/Colorado-Startups/guildalf.git';
  const solvedRepo = blueprint.project?.solved_repo || 'https://github.com/discourse/discourse-solved.git';
  const gamificationRepo =
    blueprint.project?.gamification_repo || 'https://github.com/discourse/discourse-gamification.git';
  const aiRepo = blueprint.project?.ai_repo || 'https://github.com/discourse/discourse-ai.git';

  const aiModels = Array.isArray(blueprint.cloudflare?.ai_models)
    ? blueprint.cloudflare.ai_models.join(',')
    : 'workers_ai_qwen3,workers_ai_llama_guard_3,workers_ai_glm_4_7_flash';

  const karmaWindowDays = blueprint.karma?.reset_window_days ?? 30;
  const peerKudosDailyCap = blueprint.karma?.anti_gaming?.peer_kudos_daily_cap ?? 3;
  const peerKudosPairWeeklyCap = blueprint.karma?.anti_gaming?.peer_kudos_pair_weekly_cap ?? 1;
  const welcomeDiminishingAfter = blueprint.karma?.anti_gaming?.welcome_newcomer_diminishing_after ?? 5;

  const templates: string[] = [
    '  - "templates/postgres.template.yml"',
    '  - "templates/valkey.template.yml"',
    '  - "templates/web.template.yml"',
    '  - "templates/web.ratelimited.template.yml"',
  ];

  if (tlsMode === 'letsencrypt') {
    templates.push('  - "templates/web.ssl.template.yml"');
    templates.push('  - "templates/web.letsencrypt.ssl.template.yml"');
  } else {
    templates.push('  - "templates/cloudflare.template.yml"');
  }

  const exposeLines =
    exposePorts || tlsMode === 'letsencrypt'
      ? ['  - "80:80"', '  - "443:443"']
      : ['  - "127.0.0.1:8080:80"'];

  const lines: string[] = [
    '# Generated by Colorado-Startups/guildalf discourse/generate-app-yml.ts (Apache-2.0)',
    '# Upstream discourse_docker configuration (zero Discourse core fork).',
    '# Inject secrets via environment variables or container secrets at deploy time.',
    '',
    'templates:',
    ...templates,
    '',
    '# Exposed ports stay loopback-only when routing HTTPS traffic through Cloudflare Tunnel.',
    'expose:',
    ...exposeLines,
    '',
    'params:',
    '  db_default_text_search_config: "pg_catalog.english"',
    '  db_shared_buffers: "256MB"',
    '',
    'env:',
    '  LC_ALL: en_US.UTF-8',
    '  LANG: en_US.UTF-8',
    '  LANGUAGE: en_US.UTF-8',
    `  DISCOURSE_HOSTNAME: ${quoteYamlString(hostname)}`,
    `  DISCOURSE_DEVELOPER_EMAILS: ${quoteYamlString(developerEmails)}`,
    '  DISCOURSE_FORCE_HTTPS: true',
    ...(tlsMode === 'letsencrypt'
      ? ['  LETSENCRYPT_ACCOUNT_EMAIL: "${LETSENCRYPT_ACCOUNT_EMAIL}"']
      : []),
    '',
    '  # Cloudflare Email Routing and outbound SMTP relay placeholders',
    `  DISCOURSE_SMTP_ADDRESS: ${quoteYamlString(email.smtp_host || '${SMTP_RELAY_HOST}')}`,
    `  DISCOURSE_SMTP_PORT: ${email.smtp_port ?? 587}`,
    `  DISCOURSE_SMTP_USER_NAME: "\${${email.smtp_user_env || 'SMTP_RELAY_USER'}}"`,
    `  DISCOURSE_SMTP_PASSWORD: "\${${email.smtp_pass_env || 'SMTP_RELAY_PASS'}}"`,
    `  DISCOURSE_NOTIFICATION_EMAIL: ${quoteYamlString(`noreply@${email.inbound_domain || '${EMAIL_INBOUND_DOMAIN}'}`)}`,
    '',
    '  # Cloudflare R2 object storage (S3 compatible, region: auto)',
    '  DISCOURSE_USE_S3: true',
    `  DISCOURSE_S3_REGION: ${r2.region || 'auto'}`,
    `  DISCOURSE_S3_ENDPOINT: ${quoteYamlString(r2.endpoint || 'https://${CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com')}`,
    `  DISCOURSE_S3_BUCKET: ${quoteYamlString(r2.bucket || '${R2_BUCKET_NAME}')}`,
    `  DISCOURSE_S3_CDN_URL: ${quoteYamlString(r2.cdn_url || '${R2_PUBLIC_CDN_URL}')}`,
    `  DISCOURSE_S3_ACCESS_KEY_ID: "\${${r2.access_key_id_env || 'R2_ACCESS_KEY_ID'}}"`,
    `  DISCOURSE_S3_SECRET_ACCESS_KEY: "\${${r2.secret_access_key_env || 'R2_SECRET_ACCESS_KEY'}}"`,
    '  DISCOURSE_S3_BACKUP_BUCKET: "${R2_BACKUP_BUCKET_NAME}"',
    '  DISCOURSE_BACKUP_LOCATION: s3',
    '',
    '  # PostgreSQL pgvector + Valkey + Official Discourse MCP + Solved + Gamification',
    '  DISCOURSE_PGVECTOR_ENABLED: true',
    '  DISCOURSE_CACHE_ENGINE: valkey',
    '  DISCOURSE_ENABLE_MCP: true',
    '  DISCOURSE_ENABLE_GAMIFICATION: true',
    '  DISCOURSE_SOLVED_ENABLED: true',
    '',
    '  # Guildalf Worker HTTP/HMAC Webhook Bridge (Apache-2.0 <-> GPL-2.0 process boundary)',
    `  GUILDALF_SITE_URL: ${quoteYamlString(workerSiteUrl)}`,
    `  GUILDALF_WEBHOOK_URL: ${quoteYamlString(webhookConfig.payloadUrl)}`,
    `  GUILDALF_WEBHOOK_SECRET: "\${${webhookConfig.secretEnv}}"`,
    `  GUILDALF_WEBHOOK_EVENTS: ${quoteYamlString(webhookConfig.events.join(','))}`,
    `  GUILDALF_WEBHOOK_SIGNATURE_HEADER: ${quoteYamlString(webhookConfig.signatureHeader)}`,
    `  GUILDALF_KARMA_WINDOW_DAYS: ${karmaWindowDays}`,
    `  GUILDALF_PEER_KUDOS_DAILY_CAP: ${peerKudosDailyCap}`,
    `  GUILDALF_PEER_KUDOS_PAIR_WEEKLY_CAP: ${peerKudosPairWeeklyCap}`,
    `  GUILDALF_WELCOME_DIMINISHING_AFTER: ${welcomeDiminishingAfter}`,
    '  GUILDALF_EXPOSE_FINANCIAL_FIGURES: false',
    `  GUILDALF_AI_MODELS: ${quoteYamlString(aiModels)}`,
    '',
    '  # Official @discourse/mcp connector reference (run via npx -y @discourse/mcp@latest):',
    ...JSON.stringify(mcpConfig, null, 2)
      .split('\n')
      .map((line) => `  # ${line}`),
    '',
    'volumes:',
    '  - volume:',
    '      host: /var/discourse/shared/standalone',
    '      guest: /shared',
    '  - volume:',
    '      host: /var/discourse/shared/standalone/log/var-log',
    '      guest: /var/log',
    '',
    'hooks:',
    '  after_postgres:',
    '    - exec:',
    '        cmd:',
    '          - su postgres -c "psql discourse -c \'CREATE EXTENSION IF NOT EXISTS vector;\'"',
    '  after_code:',
    '    - exec:',
    '        cd: $home/plugins',
    '        cmd:',
    `          - git clone --depth 1 ${solvedRepo}`,
    `          - git clone --depth 1 ${gamificationRepo}`,
    `          - git clone --depth 1 ${aiRepo}`,
    `          - git clone --depth 1 ${pluginRepo} guildalf-src && ln -sfn $home/plugins/guildalf-src/discourse/plugin $home/plugins/discourse-guildalf`,
    '',
  ];

  return lines.join('\n');
}

interface CliArgs {
  blueprint: string;
  output: string | null;
  mcpConfigOutput: string | null;
  hostname: string | null;
  workerSiteUrl: string | null;
  tlsMode: 'cloudflare_tunnel' | 'letsencrypt' | undefined;
  help: boolean;
}

function parseCliArgs(argv: string[]): CliArgs {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const args: CliArgs = {
    blueprint: resolve(__dirname, '../blueprints/guildalf.yaml'),
    output: null,
    mcpConfigOutput: null,
    hostname: null,
    workerSiteUrl: null,
    tlsMode: undefined,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--blueprint' && argv[i + 1]) args.blueprint = resolve(argv[++i]);
    else if (flag === '--preset' && argv[i + 1]) {
      args.blueprint = resolve(__dirname, `../blueprints/presets/${argv[++i]}.yaml`);
    } else if (flag === '--output' && argv[i + 1]) args.output = resolve(argv[++i]);
    else if (flag === '--mcp-config' && argv[i + 1]) args.mcpConfigOutput = resolve(argv[++i]);
    else if (flag === '--hostname' && argv[i + 1]) args.hostname = argv[++i];
    else if (flag === '--worker-url' && argv[i + 1]) args.workerSiteUrl = argv[++i];
    else if (flag === '--tls-mode' && argv[i + 1]) {
      const mode = argv[++i];
      if (mode !== 'cloudflare_tunnel' && mode !== 'letsencrypt') {
        throw new Error(`Unsupported --tls-mode: ${mode}`);
      }
      args.tlsMode = mode;
    } else if (flag === '--help' || flag === '-h') args.help = true;
  }
  return args;
}

const isMain = process.argv[1] ? resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;

if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(
      'Usage: node discourse/generate-app-yml.ts [--blueprint blueprints/guildalf.yaml | --preset colorado] [--hostname forum.example.org] [--worker-url https://guild.example.org] [--tls-mode cloudflare_tunnel|letsencrypt] [--output containers/app.yml] [--mcp-config discourse-mcp.json]\n'
    );
    process.exit(0);
  }
  const yamlText = readFileSync(args.blueprint, 'utf8');
  const blueprint = parseBlueprintYaml(yamlText);
  const generated = generateAppYml(blueprint, {
    hostname: args.hostname,
    workerSiteUrl: args.workerSiteUrl,
    tlsMode: args.tlsMode,
  });

  if (args.output) {
    mkdirSync(dirname(args.output), { recursive: true });
    writeFileSync(args.output, generated, 'utf8');
    process.stdout.write(`Wrote ${args.output}\n`);
  } else {
    process.stdout.write(generated);
  }

  if (args.mcpConfigOutput) {
    const mcpJson = JSON.stringify(
      buildDiscourseMcpConfig({ hostname: args.hostname || resolveHostname(blueprint, {}) }),
      null,
      2
    );
    mkdirSync(dirname(args.mcpConfigOutput), { recursive: true });
    writeFileSync(args.mcpConfigOutput, `${mcpJson}\n`, 'utf8');
    process.stdout.write(`Wrote ${args.mcpConfigOutput}\n`);
  }
}
