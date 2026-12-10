#!/usr/bin/env node
// Apache-2.0
// Zero-dependency Node ESM generator: reads blueprints/communitas.yaml and emits
// a production-ready upstream discourse_docker app.yml with zero core fork.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function stripComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
}

function parseScalar(raw) {
  const value = raw.trim();
  if (value === '') return '';
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null') return null;
  if (/^-?\d+$/.test(value)) return Number.parseInt(value, 10);
  if (/^-?\d+\.\d+$/.test(value)) return Number.parseFloat(value);
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((item) => parseScalar(item));
  }
  return value;
}

function splitKeyValue(text) {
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
export function parseBlueprintYaml(yamlText) {
  const rawLines = yamlText.replaceAll('\r\n', '\n').split('\n');
  const tokens = [];
  for (const rawLine of rawLines) {
    const cleaned = stripComment(rawLine);
    if (!cleaned.trim()) continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    tokens.push({ indent, text: cleaned.trim() });
  }

  let index = 0;

  function parseBlock(minIndent) {
    if (index >= tokens.length) return {};
    if (tokens[index].text.startsWith('- ')) {
      return parseList(tokens[index].indent);
    }
    return parseMap(minIndent);
  }

  function parseList(listIndent) {
    const items = [];
    while (index < tokens.length && tokens[index].indent === listIndent && tokens[index].text.startsWith('- ')) {
      const rest = tokens[index].text.slice(2).trim();
      index++;
      if (!rest) {
        items.push(parseBlock(listIndent + 2));
        continue;
      }
      if (rest.includes(': ') || rest.endsWith(':')) {
        const [k, v] = splitKeyValue(rest);
        const obj = {};
        if (v === '') {
          obj[k] = parseBlock(listIndent + 2);
        } else {
          obj[k] = parseScalar(v);
        }
        while (index < tokens.length && tokens[index].indent > listIndent) {
          const itemIndent = tokens[index].indent;
          const [subKey, subVal] = splitKeyValue(tokens[index].text);
          index++;
          if (subVal === '') {
            obj[subKey] = parseBlock(itemIndent + 2);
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

  function parseMap(mapIndent) {
    const obj = {};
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

  return parseBlock(0);
}

export function validateBlueprint(blueprint) {
  const errors = [];
  if (!blueprint || typeof blueprint !== 'object') {
    throw new Error('Blueprint must be a YAML mapping object');
  }
  if (blueprint.project?.discourse_fork !== false) {
    errors.push('project.discourse_fork must be false (Communitas never forks Discourse core)');
  }
  const levels = blueprint.tiers?.levels;
  if (!Array.isArray(levels) || levels.length !== 6) {
    errors.push('tiers.levels must define exactly 6 tiers (L0 through L5)');
  }
  if (blueprint.tiers?.privacy?.expose_financial_figures !== false) {
    errors.push('tiers.privacy.expose_financial_figures must be false');
  }
  const regions = blueprint.regions;
  if (!Array.isArray(regions) || regions.length !== 6) {
    errors.push('regions must define all 6 Colorado regions');
  }
  const weights = blueprint.karma?.weights;
  for (const key of ['accepted_solution', 'peer_kudos', 'region_event', 'merged_oss_pr', 'welcome_newcomer']) {
    if (typeof weights?.[key] !== 'number' || weights[key] <= 0) {
      errors.push(`karma.weights.${key} must be a positive number`);
    }
  }
  if (blueprint.cloudflare?.r2?.region !== 'auto') {
    errors.push('cloudflare.r2.region must be "auto" for Cloudflare R2 S3 compatibility');
  }
  if (blueprint.infrastructure?.cache_engine !== 'valkey') {
    errors.push('infrastructure.cache_engine must be "valkey"');
  }
  if (blueprint.infrastructure?.pgvector_enabled !== true) {
    errors.push('infrastructure.pgvector_enabled must be true');
  }
  if (blueprint.infrastructure?.discourse_mcp_enabled !== true) {
    errors.push('infrastructure.discourse_mcp_enabled must be true');
  }
  if (errors.length > 0) {
    throw new Error(`Invalid Communitas blueprint:\n- ${errors.join('\n- ')}`);
  }
  return true;
}

function quoteYamlString(value) {
  return JSON.stringify(String(value));
}

export function generateAppYml(blueprint, options = {}) {
  validateBlueprint(blueprint);

  const hostname = options.hostname || blueprint.cloudflare.tunnel.hostname || '${COMMUNITAS_HOSTNAME}';
  const developerEmails = options.developerEmails || '${DISCOURSE_DEVELOPER_EMAILS}';
  const r2 = blueprint.cloudflare.r2;
  const email = blueprint.cloudflare.email_routing;
  const ai = blueprint.ai;
  const pluginRepo = blueprint.project.plugin_repo;
  const gamificationRepo = blueprint.project.gamification_repo;
  const aiRepo = blueprint.project.ai_repo;

  const lines = [
    '# Generated by Colorado-Startups/communitas scripts/generate-app-yml.mjs',
    '# Upstream discourse_docker configuration (zero Discourse core fork).',
    '# Inject secrets via environment variables or container secrets at deploy time.',
    '',
    'templates:',
    '  - "templates/postgres.template.yml"',
    '  - "templates/valkey.template.yml"',
    '  - "templates/web.template.yml"',
    '  - "templates/web.ratelimited.template.yml"',
    '  - "templates/cloudflare.template.yml"',
    '',
    '# Exposed ports stay disabled when routing traffic strictly through Cloudflare Tunnel.',
    'expose:',
    ...(blueprint.infrastructure.expose_ports ? ['  - "80:80"', '  - "443:443"'] : ['  - "127.0.0.1:8080:80"']),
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
    '',
    '  # Cloudflare Email Routing and outbound SMTP relay placeholders',
    `  DISCOURSE_SMTP_ADDRESS: ${quoteYamlString(email.smtp_host)}`,
    `  DISCOURSE_SMTP_PORT: ${email.smtp_port}`,
    `  DISCOURSE_SMTP_USER_NAME: "\${${email.smtp_user_env}}"`,
    `  DISCOURSE_SMTP_PASSWORD: "\${${email.smtp_pass_env}}"`,
    `  DISCOURSE_NOTIFICATION_EMAIL: ${quoteYamlString(`noreply@${email.inbound_domain}`)}`,
    '',
    '  # Cloudflare R2 object storage (S3 compatible, region: auto)',
    '  DISCOURSE_USE_S3: true',
    `  DISCOURSE_S3_REGION: ${r2.region}`,
    `  DISCOURSE_S3_ENDPOINT: ${quoteYamlString(r2.endpoint)}`,
    `  DISCOURSE_S3_BUCKET: ${quoteYamlString(r2.bucket)}`,
    `  DISCOURSE_S3_CDN_URL: ${quoteYamlString(r2.cdn_url)}`,
    `  DISCOURSE_S3_ACCESS_KEY_ID: "\${${r2.access_key_id_env}}"`,
    `  DISCOURSE_S3_SECRET_ACCESS_KEY: "\${${r2.secret_access_key_env}}"`,
    '  DISCOURSE_S3_BACKUP_BUCKET: "${R2_BACKUP_BUCKET_NAME}"',
    '  DISCOURSE_BACKUP_LOCATION: s3',
    '',
    '  # PostgreSQL pgvector + Valkey + Official Discourse MCP',
    '  DISCOURSE_PGVECTOR_ENABLED: true',
    '  DISCOURSE_CACHE_ENGINE: valkey',
    '  DISCOURSE_ENABLE_MCP: true',
    '  DISCOURSE_ENABLE_GAMIFICATION: true',
    '',
    '  # Open-weight AI model configuration (Workers AI + Ollama fallback)',
    `  COMMUNITAS_AI_EMBEDDINGS_MODEL: ${quoteYamlString(ai.embeddings_model)}`,
    `  COMMUNITAS_AI_MODERATION_MODEL: ${quoteYamlString(ai.moderation_model)}`,
    `  COMMUNITAS_AI_CHAT_MODEL: ${quoteYamlString(ai.chat_model)}`,
    `  COMMUNITAS_AI_FAST_MODEL: ${quoteYamlString(ai.fast_model)}`,
    `  COMMUNITAS_OLLAMA_BASE_URL: "\${${ai.ollama_base_url_env}}"`,
    `  COMMUNITAS_KARMA_WINDOW_DAYS: ${blueprint.karma.reset_window_days}`,
    `  COMMUNITAS_PEER_KUDOS_DAILY_CAP: ${blueprint.karma.anti_gaming.peer_kudos_daily_cap}`,
    `  COMMUNITAS_PEER_KUDOS_PAIR_WEEKLY_CAP: ${blueprint.karma.anti_gaming.peer_kudos_pair_weekly_cap}`,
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
    `          - git clone --depth 1 ${gamificationRepo}`,
    `          - git clone --depth 1 ${aiRepo}`,
    `          - git clone --depth 1 ${pluginRepo} communitas-src && ln -sfn $home/plugins/communitas-src/plugin $home/plugins/discourse-communitas`,
    '',
  ];

  return lines.join('\n');
}

function parseCliArgs(argv) {
  const args = {
    blueprint: resolve(dirname(fileURLToPath(import.meta.url)), '../blueprints/communitas.yaml'),
    output: null,
    hostname: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--blueprint' && argv[i + 1]) args.blueprint = resolve(argv[++i]);
    else if (flag === '--output' && argv[i + 1]) args.output = resolve(argv[++i]);
    else if (flag === '--hostname' && argv[i + 1]) args.hostname = argv[++i];
    else if (flag === '--help' || flag === '-h') args.help = true;
  }
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(
      'Usage: node scripts/generate-app-yml.mjs [--blueprint blueprints/communitas.yaml] [--hostname forum.example.org] [--output containers/app.yml]\n'
    );
    process.exit(0);
  }
  const yamlText = readFileSync(args.blueprint, 'utf8');
  const blueprint = parseBlueprintYaml(yamlText);
  const generated = generateAppYml(blueprint, { hostname: args.hostname });
  if (args.output) {
    mkdirSync(dirname(args.output), { recursive: true });
    writeFileSync(args.output, generated, 'utf8');
    process.stdout.write(`Wrote ${args.output}\n`);
  } else {
    process.stdout.write(generated);
  }
}
