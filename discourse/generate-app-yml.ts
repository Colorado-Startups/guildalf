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

export interface DiscourseMcpProfileTemplate {
  auth_pairs: Array<{
    site: string;
    api_key: string;
    api_username: string;
  }>;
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
] as const;

const PRC_HOST_EXACT_PATTERN = new RegExp(
  `(?:^|\\.)(?:cn|${PRC_DOMAINS.map((d) => d.replaceAll('.', '\\.')).join('|')})$`,
  'i'
);

const ENV_IDENTIFIER_PATTERN = /^[A-Z_][A-Z0-9_]*$/;
const PURE_PLACEHOLDER_PATTERN = /^\$\{[A-Z_][A-Z0-9_]*\}$/;
const TOKEN_PLACEHOLDER_GLOBAL = /\$\{[A-Z_][A-Z0-9_]*\}/g;
const PRESET_NAME_PATTERN = /^[a-z0-9-]+$/i;
const CONTROL_WHITESPACE_SHELL_PATTERN = /[\u0000-\u001F\u007F\s'"`;|&><()\\]/;

function isBlockedPrcHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!normalized) return false;
  return PRC_HOST_EXACT_PATTERN.test(normalized);
}

function isPrivateIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isBlockedIpAddress(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    return isPrivateIpv4Octets(
      Number.parseInt(ipv4Match[1], 10),
      Number.parseInt(ipv4Match[2], 10),
      Number.parseInt(ipv4Match[3], 10),
      Number.parseInt(ipv4Match[4], 10)
    );
  }

  if (host.includes(':')) {
    if (
      host === '::' ||
      host === '::1' ||
      host === '0:0:0:0:0:0:0:0' ||
      host === '0:0:0:0:0:0:0:1'
    ) {
      return true;
    }
    const mappedIpv4Match = host.match(/^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (mappedIpv4Match) {
      return isPrivateIpv4Octets(
        Number.parseInt(mappedIpv4Match[1], 10),
        Number.parseInt(mappedIpv4Match[2], 10),
        Number.parseInt(mappedIpv4Match[3], 10),
        Number.parseInt(mappedIpv4Match[4], 10)
      );
    }
    const mappedHexMatch = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHexMatch) {
      const hi = Number.parseInt(mappedHexMatch[1], 16);
      const lo = Number.parseInt(mappedHexMatch[2], 16);
      return isPrivateIpv4Octets((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
    }
    if (/^f[cd][0-9a-f]{2}(?::|$)/.test(host)) return true;
    if (/^fe[89ab][0-9a-f](?::|$)/.test(host)) return true;
  }

  return false;
}

function isBlockedSsrfHost(rawHost: string): boolean {
  const normalized = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!normalized) return true;
  if (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.includes('%')
  ) {
    return true;
  }
  if (isBlockedIpAddress(normalized)) {
    return true;
  }
  try {
    const parsed = new URL(`https://${rawHost.includes(':') && !rawHost.startsWith('[') ? `[${normalized}]` : normalized}`);
    const parsedHost = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (isBlockedIpAddress(parsedHost) || isBlockedPrcHost(parsedHost)) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

function assertNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value.trim();
}

function assertNoUnsafeDollarOutsidePlaceholders(value: string, label: string, allowPlaceholders: boolean): string {
  if (!allowPlaceholders) {
    if (value.includes('$') || value.includes('{') || value.includes('}')) {
      throw new Error(`${label} must not contain shell expansion or placeholder characters`);
    }
    return value;
  }
  const stripped = value.replace(TOKEN_PLACEHOLDER_GLOBAL, 'envplaceholder');
  if (stripped.includes('$') || stripped.includes('{') || stripped.includes('}')) {
    throw new Error(`${label} contains invalid placeholder syntax (expected \${ENV_VAR})`);
  }
  return stripped;
}

function validateEnvIdentifier(value: unknown, label: string): string {
  const trimmed = assertNonEmptyString(value, label);
  if (!ENV_IDENTIFIER_PATTERN.test(trimmed)) {
    throw new Error(`${label} must match /^[A-Z_][A-Z0-9_]*$/`);
  }
  return trimmed;
}

function validateIntegerBound(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function validateHostnameValue(
  raw: unknown,
  label: string,
  options: { allowPlaceholder: boolean }
): string {
  const trimmed = assertNonEmptyString(raw, label);
  if (CONTROL_WHITESPACE_SHELL_PATTERN.test(trimmed)) {
    throw new Error(`${label} contains unsafe whitespace, quote, or shell characters`);
  }
  if (options.allowPlaceholder && PURE_PLACEHOLDER_PATTERN.test(trimmed)) {
    return trimmed;
  }
  const substituted = assertNoUnsafeDollarOutsidePlaceholders(trimmed, label, options.allowPlaceholder);
  if (
    substituted.includes('/') ||
    substituted.includes('@') ||
    substituted.includes('?') ||
    substituted.includes('#')
  ) {
    throw new Error(`${label} must be a hostname without scheme, path, or credentials`);
  }
  let parsed: URL;
  try {
    parsed = new URL(`https://${substituted}`);
  } catch {
    throw new Error(`${label} is not a valid hostname: ${trimmed}`);
  }
  if (!parsed.hostname || parsed.port || parsed.username || parsed.password || parsed.pathname !== '/') {
    throw new Error(`${label} must be a bare hostname without port or path`);
  }
  if (isBlockedPrcHost(parsed.hostname)) {
    throw new Error(`${label} uses a blocked PRC-hosted domain: ${parsed.hostname}`);
  }
  if (isBlockedSsrfHost(parsed.hostname)) {
    throw new Error(`${label} uses a blocked loopback, link-local, or private host: ${parsed.hostname}`);
  }
  return trimmed;
}

function validateHttpsUrlValue(
  raw: unknown,
  label: string,
  options: { allowPlaceholder?: boolean; allowTemplatePlaceholders?: boolean; strictShellSafe?: boolean } = {}
): string {
  const trimmed = assertNonEmptyString(raw, label);
  if (CONTROL_WHITESPACE_SHELL_PATTERN.test(trimmed)) {
    throw new Error(`${label} contains unsafe whitespace, quote, or shell characters`);
  }
  if (options.allowPlaceholder && PURE_PLACEHOLDER_PATTERN.test(trimmed)) {
    return trimmed;
  }
  const allowPlaceholders = Boolean(options.allowPlaceholder || options.allowTemplatePlaceholders);
  const substituted = assertNoUnsafeDollarOutsidePlaceholders(trimmed, label, allowPlaceholders);

  if (options.strictShellSafe && /[*?[\]!{}]/.test(trimmed)) {
    throw new Error(`${label} contains shell glob or expansion metacharacters`);
  }
  if (!substituted.toLowerCase().startsWith('https://') || substituted.toLowerCase() === 'https://') {
    throw new Error(`${label} must be a non-empty https:// URL`);
  }

  let parsed: URL;
  try {
    parsed = new URL(substituted);
  } catch {
    throw new Error(`${label} is not a valid https:// URL`);
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname) {
    throw new Error(`${label} must use https:// with a valid host`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label} must not embed URL credentials`);
  }
  if (isBlockedPrcHost(parsed.hostname)) {
    throw new Error(`${label} uses a blocked PRC-hosted domain: ${parsed.hostname}`);
  }
  if (isBlockedSsrfHost(parsed.hostname)) {
    throw new Error(`${label} uses a blocked loopback, link-local, or private host: ${parsed.hostname}`);
  }
  return trimmed.replace(/\/+$/, '');
}

function validateDeveloperEmailsValue(raw: unknown, label: string): string {
  const trimmed = assertNonEmptyString(raw, label);
  if (PURE_PLACEHOLDER_PATTERN.test(trimmed)) {
    return trimmed;
  }
  if (/[\u0000-\u001F\u007F'"`;|&><()\\$]/.test(trimmed)) {
    throw new Error(`${label} contains unsafe characters`);
  }
  const emails = trimmed.split(',').map((item) => item.trim());
  for (const email of emails) {
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) {
      throw new Error(`${label} contains invalid email address: ${email}`);
    }
    const domain = email.split('@')[1] || '';
    if (isBlockedPrcHost(domain) || isBlockedSsrfHost(domain)) {
      throw new Error(`${label} email domain is blocked: ${domain}`);
    }
  }
  return emails.join(',');
}

function validateBucketValue(raw: unknown, label: string): string {
  const trimmed = assertNonEmptyString(raw, label);
  if (CONTROL_WHITESPACE_SHELL_PATTERN.test(trimmed)) {
    throw new Error(`${label} contains unsafe characters`);
  }
  if (PURE_PLACEHOLDER_PATTERN.test(trimmed)) {
    return trimmed;
  }
  assertNoUnsafeDollarOutsidePlaceholders(trimmed, label, false);
  if (!/^[a-z0-9][a-z0-9._-]{1,62}$/i.test(trimmed)) {
    throw new Error(`${label} must be a valid bucket name`);
  }
  return trimmed;
}

function shellSingleQuote(value: string): string {
  if (/[\u0000-\u001F\u007F]/.test(value)) {
    throw new Error('Shell argument contains control characters');
  }
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/** Resolves a preset name cleanly without path traversal. */
export function resolvePresetPath(presetName: string, baseDir?: string): string {
  const trimmed = assertNonEmptyString(presetName, '--preset');
  if (!PRESET_NAME_PATTERN.test(trimmed)) {
    throw new Error(`Invalid preset name "${presetName}": must match /^[a-z0-9-]+$/i`);
  }
  const here = baseDir ?? dirname(fileURLToPath(import.meta.url));
  return resolve(here, `../blueprints/presets/${trimmed}.yaml`);
}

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

function trySplitKeyValue(text: string): [string, string] | null {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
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
    else if (ch === ':' && !inSingle && !inDouble && (i === text.length - 1 || /\s/.test(text[i + 1]))) {
      return [text.slice(0, i).trim(), text.slice(i + 1).trim()];
    }
  }
  return null;
}

function splitKeyValue(text: string): [string, string] {
  const parsed = trySplitKeyValue(text);
  if (!parsed) {
    throw new Error(`Invalid YAML mapping line: ${text}`);
  }
  return parsed;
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
      const mappingEntry = trySplitKeyValue(rest);
      if (mappingEntry) {
        const [k, v] = mappingEntry;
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

/** Validates required privacy, tier, region, Karma, network, and infrastructure invariants. */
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
    errors.push('tiers.levels must define exactly 6 tiers (Level 0 through Level 5)');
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
  if (blueprint.cloudflare?.r2?.region !== undefined && blueprint.cloudflare.r2.region !== 'auto') {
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

  const optionalChecks: Array<() => void> = [
    () => {
      if (blueprint.project?.site_url !== undefined) {
        validateHttpsUrlValue(blueprint.project.site_url, 'project.site_url');
      }
    },
    () => {
      if (blueprint.discourse?.hostname !== undefined) {
        validateHostnameValue(blueprint.discourse.hostname, 'discourse.hostname', { allowPlaceholder: true });
      }
    },
    () => {
      if (blueprint.cloudflare?.tunnel?.hostname !== undefined) {
        validateHostnameValue(blueprint.cloudflare.tunnel.hostname, 'cloudflare.tunnel.hostname', {
          allowPlaceholder: true,
        });
      }
    },
    () => {
      const r2 = blueprint.cloudflare?.r2;
      if (r2?.endpoint !== undefined) {
        validateHttpsUrlValue(r2.endpoint, 'cloudflare.r2.endpoint', { allowTemplatePlaceholders: true });
      }
      if (r2?.cdn_url !== undefined) {
        validateHttpsUrlValue(r2.cdn_url, 'cloudflare.r2.cdn_url', {
          allowPlaceholder: true,
          allowTemplatePlaceholders: true,
        });
      }
      if (r2?.bucket !== undefined) {
        validateBucketValue(r2.bucket, 'cloudflare.r2.bucket');
      }
      if (r2?.access_key_id_env !== undefined) {
        validateEnvIdentifier(r2.access_key_id_env, 'cloudflare.r2.access_key_id_env');
      }
      if (r2?.secret_access_key_env !== undefined) {
        validateEnvIdentifier(r2.secret_access_key_env, 'cloudflare.r2.secret_access_key_env');
      }
    },
    () => {
      const email = blueprint.cloudflare?.email_routing;
      if (email?.smtp_host !== undefined) {
        validateHostnameValue(email.smtp_host, 'cloudflare.email_routing.smtp_host', { allowPlaceholder: true });
      }
      if (email?.inbound_domain !== undefined) {
        validateHostnameValue(email.inbound_domain, 'cloudflare.email_routing.inbound_domain', {
          allowPlaceholder: true,
        });
      }
      if (email?.smtp_port !== undefined) {
        validateIntegerBound(email.smtp_port, 'cloudflare.email_routing.smtp_port', 1, 65535);
      }
      if (email?.smtp_user_env !== undefined) {
        validateEnvIdentifier(email.smtp_user_env, 'cloudflare.email_routing.smtp_user_env');
      }
      if (email?.smtp_pass_env !== undefined) {
        validateEnvIdentifier(email.smtp_pass_env, 'cloudflare.email_routing.smtp_pass_env');
      }
    },
    () => {
      for (const [repoKey, repoVal] of [
        ['project.plugin_repo', blueprint.project?.plugin_repo],
        ['project.solved_repo', blueprint.project?.solved_repo],
        ['project.gamification_repo', blueprint.project?.gamification_repo],
        ['project.ai_repo', blueprint.project?.ai_repo],
      ] as const) {
        if (repoVal !== undefined) {
          validateHttpsUrlValue(repoVal, repoKey, { strictShellSafe: true });
        }
      }
    },
    () => {
      if (blueprint.karma?.reset_window_days !== undefined) {
        validateIntegerBound(blueprint.karma.reset_window_days, 'karma.reset_window_days', 1, 365);
      }
      const ag = blueprint.karma?.anti_gaming;
      if (ag?.peer_kudos_daily_cap !== undefined) {
        validateIntegerBound(ag.peer_kudos_daily_cap, 'karma.anti_gaming.peer_kudos_daily_cap', 1, 100);
      }
      if (ag?.peer_kudos_pair_weekly_cap !== undefined) {
        validateIntegerBound(
          ag.peer_kudos_pair_weekly_cap,
          'karma.anti_gaming.peer_kudos_pair_weekly_cap',
          1,
          100
        );
      }
      if (ag?.welcome_newcomer_diminishing_after !== undefined) {
        validateIntegerBound(
          ag.welcome_newcomer_diminishing_after,
          'karma.anti_gaming.welcome_newcomer_diminishing_after',
          1,
          100
        );
      }
    },
  ];

  for (const runCheck of optionalChecks) {
    try {
      runCheck();
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid Guildalf blueprint:\n- ${errors.join('\n- ')}`);
  }
  return true;
}

function quoteYamlString(value: string): string {
  return JSON.stringify(value);
}

function resolveHostname(blueprint: GuildalfBlueprint, options: GenerateAppYmlOptions): string {
  if (options.hostname !== undefined && options.hostname !== null) {
    return validateHostnameValue(options.hostname, 'options.hostname', { allowPlaceholder: true });
  }
  if (blueprint.discourse?.hostname !== undefined) {
    return validateHostnameValue(blueprint.discourse.hostname, 'discourse.hostname', { allowPlaceholder: true });
  }
  if (blueprint.cloudflare?.tunnel?.hostname !== undefined) {
    return validateHostnameValue(blueprint.cloudflare.tunnel.hostname, 'cloudflare.tunnel.hostname', {
      allowPlaceholder: true,
    });
  }
  return '${GUILDALF_DISCOURSE_HOSTNAME}';
}

function resolveWorkerSiteUrl(blueprint: GuildalfBlueprint, options: GenerateAppYmlOptions): string {
  if (options.workerSiteUrl !== undefined && options.workerSiteUrl !== null) {
    return validateHttpsUrlValue(options.workerSiteUrl, 'options.workerSiteUrl');
  }
  if (blueprint.project?.site_url !== undefined) {
    return validateHttpsUrlValue(blueprint.project.site_url, 'project.site_url');
  }
  return 'https://guild.example.org';
}

function resolveMcpSiteUrl(hostname?: string | null): string {
  if (hostname === undefined || hostname === null) {
    return 'https://forum.example.org';
  }
  const trimmed = assertNonEmptyString(hostname, 'options.hostname');
  if (trimmed.toLowerCase().startsWith('http://')) {
    throw new Error('options.hostname must use https:// (http:// is disallowed)');
  }
  if (trimmed.toLowerCase().startsWith('https://')) {
    return validateHttpsUrlValue(trimmed, 'options.hostname', { allowTemplatePlaceholders: true });
  }
  const host = validateHostnameValue(trimmed, 'options.hostname', { allowPlaceholder: true });
  return `https://${host}`;
}

/** Builds a @discourse/mcp auth_pairs profile template with placeholder env tokens only. */
export function buildDiscourseMcpProfileTemplate(options: {
  hostname?: string | null;
} = {}): DiscourseMcpProfileTemplate {
  const site = resolveMcpSiteUrl(options.hostname);
  return {
    auth_pairs: [
      {
        site,
        api_key: '${DISCOURSE_MCP_API_KEY}',
        api_username: '${DISCOURSE_MCP_API_USERNAME}',
      },
    ],
  };
}

/** Builds the official @discourse/mcp client connector JSON for HTTPS Discourse instances. */
export function buildDiscourseMcpConfig(options: {
  hostname?: string | null;
  profilePath?: string | null;
  readOnly?: boolean;
} = {}): DiscourseMcpConnectorConfig {
  const siteUrl = resolveMcpSiteUrl(options.hostname);
  const args = ['-y', '@discourse/mcp@latest', '--site', siteUrl];
  if (options.profilePath !== undefined && options.profilePath !== null) {
    const profilePath = assertNonEmptyString(options.profilePath, 'options.profilePath');
    if (CONTROL_WHITESPACE_SHELL_PATTERN.test(profilePath) || profilePath.includes('$')) {
      throw new Error('options.profilePath contains unsafe characters');
    }
    args.push('--profile', profilePath);
  }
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
  const workerSiteUrl = resolveWorkerSiteUrl(blueprint, options);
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
  const developerEmails =
    options.developerEmails !== undefined && options.developerEmails !== null
      ? validateDeveloperEmailsValue(options.developerEmails, 'options.developerEmails')
      : '${DISCOURSE_DEVELOPER_EMAILS}';
  const workerSiteUrl = resolveWorkerSiteUrl(blueprint, options);
  const tlsMode = options.tlsMode || blueprint.discourse?.tls_mode || 'cloudflare_tunnel';
  const exposePorts = Boolean(options.exposePorts ?? blueprint.infrastructure?.expose_ports ?? false);

  const r2 = blueprint.cloudflare?.r2 || {};
  const email = blueprint.cloudflare?.email_routing || {};
  const webhookConfig = buildDiscourseWebhookConfig(blueprint, options);
  const mcpConfig = buildDiscourseMcpConfig({ hostname });

  const smtpHost =
    email.smtp_host !== undefined
      ? validateHostnameValue(email.smtp_host, 'cloudflare.email_routing.smtp_host', { allowPlaceholder: true })
      : '${SMTP_RELAY_HOST}';
  const smtpPort =
    email.smtp_port !== undefined
      ? validateIntegerBound(email.smtp_port, 'cloudflare.email_routing.smtp_port', 1, 65535)
      : 587;
  const smtpUserEnv =
    email.smtp_user_env !== undefined
      ? validateEnvIdentifier(email.smtp_user_env, 'cloudflare.email_routing.smtp_user_env')
      : 'SMTP_RELAY_USER';
  const smtpPassEnv =
    email.smtp_pass_env !== undefined
      ? validateEnvIdentifier(email.smtp_pass_env, 'cloudflare.email_routing.smtp_pass_env')
      : 'SMTP_RELAY_PASS';
  const inboundDomain =
    email.inbound_domain !== undefined
      ? validateHostnameValue(email.inbound_domain, 'cloudflare.email_routing.inbound_domain', {
          allowPlaceholder: true,
        })
      : '${EMAIL_INBOUND_DOMAIN}';

  const r2Region = r2.region ?? 'auto';
  const r2Endpoint =
    r2.endpoint !== undefined
      ? validateHttpsUrlValue(r2.endpoint, 'cloudflare.r2.endpoint', { allowTemplatePlaceholders: true })
      : 'https://${CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com';
  const r2Bucket =
    r2.bucket !== undefined
      ? validateBucketValue(r2.bucket, 'cloudflare.r2.bucket')
      : '${R2_BUCKET_NAME}';
  const r2CdnUrl =
    r2.cdn_url !== undefined
      ? validateHttpsUrlValue(r2.cdn_url, 'cloudflare.r2.cdn_url', {
          allowPlaceholder: true,
          allowTemplatePlaceholders: true,
        })
      : '${R2_PUBLIC_CDN_URL}';
  const r2AccessKeyEnv =
    r2.access_key_id_env !== undefined
      ? validateEnvIdentifier(r2.access_key_id_env, 'cloudflare.r2.access_key_id_env')
      : 'R2_ACCESS_KEY_ID';
  const r2SecretKeyEnv =
    r2.secret_access_key_env !== undefined
      ? validateEnvIdentifier(r2.secret_access_key_env, 'cloudflare.r2.secret_access_key_env')
      : 'R2_SECRET_ACCESS_KEY';

  const pluginRepo = validateHttpsUrlValue(
    blueprint.project?.plugin_repo ?? 'https://github.com/Colorado-Startups/guildalf.git',
    'project.plugin_repo',
    { strictShellSafe: true }
  );
  const solvedRepo = validateHttpsUrlValue(
    blueprint.project?.solved_repo ?? 'https://github.com/discourse/discourse-solved.git',
    'project.solved_repo',
    { strictShellSafe: true }
  );
  const gamificationRepo = validateHttpsUrlValue(
    blueprint.project?.gamification_repo ?? 'https://github.com/discourse/discourse-gamification.git',
    'project.gamification_repo',
    { strictShellSafe: true }
  );
  const aiRepo = validateHttpsUrlValue(
    blueprint.project?.ai_repo ?? 'https://github.com/discourse/discourse-ai.git',
    'project.ai_repo',
    { strictShellSafe: true }
  );

  const aiModels = Array.isArray(blueprint.cloudflare?.ai_models)
    ? blueprint.cloudflare.ai_models.join(',')
    : 'workers_ai_qwen3,workers_ai_llama_guard_3,workers_ai_glm_4_7_flash';

  const karmaWindowDays =
    blueprint.karma?.reset_window_days !== undefined
      ? validateIntegerBound(blueprint.karma.reset_window_days, 'karma.reset_window_days', 1, 365)
      : 30;
  const peerKudosDailyCap =
    blueprint.karma?.anti_gaming?.peer_kudos_daily_cap !== undefined
      ? validateIntegerBound(
          blueprint.karma.anti_gaming.peer_kudos_daily_cap,
          'karma.anti_gaming.peer_kudos_daily_cap',
          1,
          100
        )
      : 3;
  const peerKudosPairWeeklyCap =
    blueprint.karma?.anti_gaming?.peer_kudos_pair_weekly_cap !== undefined
      ? validateIntegerBound(
          blueprint.karma.anti_gaming.peer_kudos_pair_weekly_cap,
          'karma.anti_gaming.peer_kudos_pair_weekly_cap',
          1,
          100
        )
      : 1;
  const welcomeDiminishingAfter =
    blueprint.karma?.anti_gaming?.welcome_newcomer_diminishing_after !== undefined
      ? validateIntegerBound(
          blueprint.karma.anti_gaming.welcome_newcomer_diminishing_after,
          'karma.anti_gaming.welcome_newcomer_diminishing_after',
          1,
          100
        )
      : 5;

  const templates: string[] = [
    '  - "templates/postgres.template.yml"',
    '  # Stock discourse_docker ships redis.template.yml (Valkey-compatible via DISCOURSE_REDIS_* and DISCOURSE_CACHE_ENGINE).',
    '  - "templates/redis.template.yml"',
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
    `  DISCOURSE_SMTP_ADDRESS: ${quoteYamlString(smtpHost)}`,
    `  DISCOURSE_SMTP_PORT: ${smtpPort}`,
    `  DISCOURSE_SMTP_USER_NAME: "\${${smtpUserEnv}}"`,
    `  DISCOURSE_SMTP_PASSWORD: "\${${smtpPassEnv}}"`,
    `  DISCOURSE_NOTIFICATION_EMAIL: ${quoteYamlString(`noreply@${inboundDomain}`)}`,
    '',
    '  # Cloudflare R2 object storage (S3 compatible, region: auto)',
    '  DISCOURSE_USE_S3: true',
    `  DISCOURSE_S3_REGION: ${r2Region}`,
    `  DISCOURSE_S3_ENDPOINT: ${quoteYamlString(r2Endpoint)}`,
    `  DISCOURSE_S3_BUCKET: ${quoteYamlString(r2Bucket)}`,
    `  DISCOURSE_S3_CDN_URL: ${quoteYamlString(r2CdnUrl)}`,
    `  DISCOURSE_S3_ACCESS_KEY_ID: "\${${r2AccessKeyEnv}}"`,
    `  DISCOURSE_S3_SECRET_ACCESS_KEY: "\${${r2SecretKeyEnv}}"`,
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
    '  # Official @discourse/mcp connector reference (pass --profile ~/.config/discourse-mcp.json with auth_pairs for authenticated reads):',
    ...JSON.stringify(mcpConfig, null, 2)
      .split('\n')
      .map((line) => `  # ${line}`),
    '  # Sample @discourse/mcp profile template (auth_pairs):',
    ...JSON.stringify(buildDiscourseMcpProfileTemplate({ hostname }), null, 2)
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
    `          - test -d discourse-solved || git clone --depth 1 ${shellSingleQuote(solvedRepo)}`,
    `          - test -d discourse-gamification || git clone --depth 1 ${shellSingleQuote(gamificationRepo)}`,
    `          - test -d discourse-ai || git clone --depth 1 ${shellSingleQuote(aiRepo)}`,
    `          - test -d guildalf-src || git clone --depth 1 ${shellSingleQuote(pluginRepo)} guildalf-src && ln -sfn $home/plugins/guildalf-src/discourse/plugin $home/plugins/discourse-guildalf`,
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

export function parseCliArgs(argv: string[]): CliArgs {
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
    if (flag === '--blueprint') {
      args.blueprint = resolve(assertNonEmptyString(argv[++i], '--blueprint'));
    } else if (flag === '--preset') {
      args.blueprint = resolvePresetPath(argv[++i] ?? '', __dirname);
    } else if (flag === '--output') {
      args.output = resolve(assertNonEmptyString(argv[++i], '--output'));
    } else if (flag === '--mcp-config') {
      args.mcpConfigOutput = resolve(assertNonEmptyString(argv[++i], '--mcp-config'));
    } else if (flag === '--hostname') {
      args.hostname = assertNonEmptyString(argv[++i], '--hostname');
    } else if (flag === '--worker-url') {
      args.workerSiteUrl = assertNonEmptyString(argv[++i], '--worker-url');
    } else if (flag === '--tls-mode') {
      const mode = assertNonEmptyString(argv[++i], '--tls-mode');
      if (mode !== 'cloudflare_tunnel' && mode !== 'letsencrypt') {
        throw new Error(`Unsupported --tls-mode: ${mode}`);
      }
      args.tlsMode = mode;
    } else if (flag === '--help' || flag === '-h') {
      args.help = true;
    } else if (flag.startsWith('-')) {
      throw new Error(`Unknown CLI flag: ${flag}`);
    }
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
      buildDiscourseMcpConfig({ hostname: resolveHostname(blueprint, { hostname: args.hostname }) }),
      null,
      2
    );
    mkdirSync(dirname(args.mcpConfigOutput), { recursive: true });
    writeFileSync(args.mcpConfigOutput, `${mcpJson}\n`, 'utf8');
    process.stdout.write(`Wrote ${args.mcpConfigOutput}\n`);
  }
}
