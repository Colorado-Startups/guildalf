// SPDX-License-Identifier: Apache-2.0
// Core Guildalf domain model, Decision 131 tiers, privacy filters, Sparks Karma rules, and HMAC helpers.

import { AI_CLIENTS, isAllowedAiClient } from '@colorado-startups/character-kit/registry';

export type TierCode = 'L0' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
export type FounderTrack = 'exploring' | 'revenue_led' | 'capital_led';
export type KarmaEventType =
  | 'accepted_solution'
  | 'peer_kudos'
  | 'region_event'
  | 'merged_oss_pr'
  | 'welcome_newcomer';

export interface TierSpec {
  code: TierCode;
  label: string;
  name: string;
  bandLabel: string;
  minUsd: number;
  hallSlug: string;
  tracks: readonly FounderTrack[];
}

export interface RegionSpec {
  id: string;
  name: string;
  cities: readonly string[];
  summary: string;
}

export interface RawMemberRecord {
  id?: number;
  handle: string;
  display_name: string;
  tier_code: TierCode;
  track: FounderTrack;
  home_region: string;
  private_metric_usd?: number | null;
  hud_hidden?: number | boolean;
  sparks_opt_out?: number | boolean;
  is_ai_agent?: number | boolean;
  sparks_30d?: number;
  sparks_90d?: number;
}

export interface PublicMemberProfile {
  handle: string;
  displayName: string;
  tierCode: TierCode;
  tierName: string;
  track: FounderTrack;
  homeRegion: string;
  sparks30d: number;
  sparks90d: number;
  isAiAgent: boolean;
}

export const SERVICE_VERSION = '0.2.0';
export const DEFAULT_COMMUNITY_NAME = 'My Guild';
export const DEFAULT_SITE_URL = 'https://guild.example.org';

export const CANONICAL_TIERS: readonly TierSpec[] = [
  {
    code: 'L0',
    label: 'Level 0',
    name: 'Trailhead',
    bandLabel: '$0 to $10K',
    minUsd: 0,
    hallSlug: 'l0-trailhead',
    tracks: ['exploring', 'revenue_led', 'capital_led'],
  },
  {
    code: 'L1',
    label: 'Level 1',
    name: 'Foothills',
    bandLabel: '$10K to $200K',
    minUsd: 10_000,
    hallSlug: 'l1-foothills',
    tracks: ['revenue_led', 'capital_led'],
  },
  {
    code: 'L2',
    label: 'Level 2',
    name: 'Basecamp',
    bandLabel: '$200K to $1M',
    minUsd: 200_000,
    hallSlug: 'l2-basecamp',
    tracks: ['revenue_led', 'capital_led'],
  },
  {
    code: 'L3',
    label: 'Level 3',
    name: 'Timberline',
    bandLabel: '$1M to $10M',
    minUsd: 1_000_000,
    hallSlug: 'l3-timberline',
    tracks: ['revenue_led', 'capital_led'],
  },
  {
    code: 'L4',
    label: 'Level 4',
    name: 'Alpine',
    bandLabel: '$10M to $100M',
    minUsd: 10_000_000,
    hallSlug: 'l4-alpine',
    tracks: ['revenue_led', 'capital_led'],
  },
  {
    code: 'L5',
    label: 'Level 5',
    name: '14er',
    bandLabel: '$100M+ / Exit',
    minUsd: 100_000_000,
    hallSlug: 'l5-14er',
    tracks: ['revenue_led', 'capital_led'],
  },
] as const;

export const REGION_SPECS: readonly RegionSpec[] = [
  {
    id: 'photon-mountain',
    name: 'Photon Mountain',
    cities: ['Boulder', 'Golden', 'Arvada', 'Denver'],
    summary: 'Quantum, photonics, and software hubs across Boulder, Golden, Arvada, and Denver.',
  },
  {
    id: 'fluxon-ridge',
    name: 'Fluxon Ridge',
    cities: ['Colorado Springs', 'Fountain'],
    summary: 'Aerospace, defense, and orbital systems across Colorado Springs and Fountain.',
  },
  {
    id: 'plasma-prairie',
    name: 'Plasma Prairie',
    cities: ['Fort Collins', 'Loveland', 'Windsor', 'Greeley'],
    summary: 'Clean-energy, hardware, and deep-tech hubs across Northern Colorado.',
  },
  {
    id: 'neuron-basin',
    name: 'Neuron Basin',
    cities: ['Aurora', 'Glendale', 'Cherry Hills Village'],
    summary: 'Biotech, health, and life sciences corridors anchored in Aurora and Glendale.',
  },
  {
    id: 'graviton-upland',
    name: 'Graviton Upland',
    cities: ['Centennial', 'Lone Tree', 'Greenwood Village'],
    summary: 'Aviation, autonomous flight, and South Metro enterprise corridor.',
  },
  {
    id: 'therma-mesa',
    name: 'Therma Mesa',
    cities: ['Durango', 'Bayfield', 'Ignacio'],
    summary: 'Geothermal, clean tech, and Southwest Colorado founders.',
  },
  {
    id: 'zeolite-plateau',
    name: 'Zeolite Plateau',
    cities: ['Grand Junction', 'Fruita', 'Palisade'],
    summary: 'Grand Valley and Western Slope founders and builders.',
  },
] as const;

export const CANONICAL_REGIONS = REGION_SPECS.map((r) => r.id);

export const LEGACY_REGION_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  'space-peak': 'fluxon-ridge',
  'fusion-canyon': 'plasma-prairie',
  'genome-basin': 'neuron-basin',
  'aero-plateau': 'graviton-upland',
  'therma-caldera': 'therma-mesa',
  'helios-mesa': 'zeolite-plateau',
});

export function normalizeRegionId(regionId: string): string {
  const normalized = regionId.trim().toLowerCase();
  return Object.hasOwn(LEGACY_REGION_ALIASES, normalized)
    ? LEGACY_REGION_ALIASES[normalized]
    : normalized;
}

export const CO_BRAND_LINE = 'Built jointly by Colorado Startups and Colorado Compute.';

export const KARMA_WEIGHTS: Readonly<Record<KarmaEventType, number>> = {
  accepted_solution: 15,
  peer_kudos: 10,
  region_event: 20,
  merged_oss_pr: 25,
  welcome_newcomer: 5,
};

export const ANTI_GAMING = {
  peerKudosDailyCap: 3,
  peerKudosPairWeeklyCap: 1,
  welcomeNewcomerDiminishingAfter: 5,
  welcomeNewcomerDiminishingWeight: 2,
  welcomeNewcomerDailyCap: 10,
  adventureSharedMaxProgressPerMember: 5,
  selfAwardBlocked: true,
} as const;

// Verified non-PRC AI desktop and CLI MCP surfaces derived from @colorado-startups/character-kit/registry.
const EXCLUDED_KIT_CLIENTS = new Set(['ollama', 'cursor', 'windsurf']);

function toGuildalfClientSlugs(client: (typeof AI_CLIENTS)[number]): string[] {
  if (client.id === 'openai') {
    return ['chatgpt_codex'];
  }
  if (client.id === 'grok') {
    return ['grok_build'];
  }
  if (client.remoteConfigKind === 'vscodeServers') {
    return ['copilot_cli'];
  }
  if (client.id === 'lmstudio') {
    const primary = client.name.split(' / ')[0].toLowerCase().replace(' ', '_');
    return [primary, ...client.aliases];
  }
  return [client.id.replaceAll('-', '_')];
}

const derivedKitClients = AI_CLIENTS.filter(
  (client) => isAllowedAiClient(client.id) && !EXCLUDED_KIT_CLIENTS.has(client.id)
);
const leadKitClient = derivedKitClients.find((client) => client.id === 'openai');
const orderedKitClients = leadKitClient
  ? [leadKitClient, ...derivedKitClients.filter((client) => client !== leadKitClient)]
  : derivedKitClients;

export const ALLOWED_AI_CLIENTS: readonly string[] = Object.freeze([
  ...orderedKitClients.flatMap(toGuildalfClientSlugs),
  'enterprise_oauth',
]);

export const MAX_REQUEST_BODY_BYTES = 256 * 1024;

export async function readBoundedText(
  request: Request
): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const contentLength = request.headers.get('content-length');
  if (contentLength && Number.parseInt(contentLength, 10) > MAX_REQUEST_BODY_BYTES) {
    return { ok: false, status: 413, error: 'payload_too_large' };
  }
  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > MAX_REQUEST_BODY_BYTES) {
    return { ok: false, status: 413, error: 'payload_too_large' };
  }
  return { ok: true, text: new TextDecoder().decode(buffer) };
}

export function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
  return Math.min(Math.max(min, numeric), max);
}

export function formatTrackLabel(track: string | undefined): string {
  if (track === 'capital_led') return 'Capital-Led';
  if (track === 'revenue_led') return 'Revenue-Led';
  return 'Exploring';
}

export function formatLevelLabel(code: string | null | undefined): string {
  const raw = (code || 'L0').trim();
  const match = /^L([0-5])$/i.exec(raw);
  return match ? `Level ${match[1]}` : raw;
}

export function getTierByCode(code: string | undefined): TierSpec {
  const upper = (code || 'L0').toUpperCase();
  return CANONICAL_TIERS.find((t) => t.code === upper) || CANONICAL_TIERS[0];
}

export function parseReferralLevelParam(raw: string | null | undefined): TierSpec | null {
  const trimmed = (raw || '').trim();
  if (!/^L[0-5]$/i.test(trimmed)) return null;
  return getTierByCode(trimmed);
}

export function normalizeTrackParam(
  raw: string | null | undefined,
  fallback: FounderTrack = 'exploring'
): FounderTrack {
  const norm = (raw || '').trim().toLowerCase();
  if (norm === 'capital' || norm === 'capital_led' || norm === 'capital-led') return 'capital_led';
  if (norm === 'revenue' || norm === 'revenue_led' || norm === 'revenue-led') return 'revenue_led';
  if (norm === 'exploring') return 'exploring';
  return fallback;
}

export function toWaitlistTrackParam(track: FounderTrack): 'revenue' | 'capital' {
  return track === 'capital_led' ? 'capital' : 'revenue';
}

export function computeProgressionTier(
  annualRevenueUsd: number,
  totalCapitalUsd: number
): { tier: TierSpec; track: FounderTrack } {
  const rev = Math.max(0, Number.isFinite(annualRevenueUsd) ? annualRevenueUsd : 0);
  const cap = Math.max(0, Number.isFinite(totalCapitalUsd) ? totalCapitalUsd : 0);
  const metric = Math.max(rev, cap);

  let chosen = CANONICAL_TIERS[0];
  for (const tier of CANONICAL_TIERS) {
    if (metric >= tier.minUsd) {
      chosen = tier;
    }
  }

  let track: FounderTrack = 'exploring';
  if (metric > 0) {
    track = rev >= cap ? 'revenue_led' : 'capital_led';
  }
  return { tier: chosen, track };
}

export function toPublicMember(row: RawMemberRecord): PublicMemberProfile {
  const tier = getTierByCode(row.tier_code);
  return {
    handle: row.handle,
    displayName: row.display_name,
    tierCode: tier.code,
    tierName: tier.name,
    track: row.track,
    homeRegion: row.home_region,
    sparks30d: Number(row.sparks_30d || 0),
    sparks90d: Number(row.sparks_90d || 0),
    isAiAgent: Boolean(row.is_ai_agent),
  };
}

export function evaluatePeerKudosAward(input: {
  giverHandle: string;
  receiverHandle: string;
  giverCountToday: number;
  pairCountPast7Days: number;
  receiverOptedOut?: boolean;
}): { allowed: boolean; points: number; reason?: string } {
  if (!input.giverHandle || !input.receiverHandle) {
    return { allowed: false, points: 0, reason: 'missing_handle' };
  }
  if (input.giverHandle === input.receiverHandle) {
    return { allowed: false, points: 0, reason: 'self_award_blocked' };
  }
  if (input.receiverOptedOut) {
    return { allowed: false, points: 0, reason: 'receiver_opted_out' };
  }
  if (input.giverCountToday >= ANTI_GAMING.peerKudosDailyCap) {
    return { allowed: false, points: 0, reason: 'daily_giver_cap_reached' };
  }
  if (input.pairCountPast7Days >= ANTI_GAMING.peerKudosPairWeeklyCap) {
    return { allowed: false, points: 0, reason: 'weekly_pair_cap_reached' };
  }
  return { allowed: true, points: KARMA_WEIGHTS.peer_kudos };
}

export function scoreWelcomeNewcomer(priorWelcomesToday: number): number {
  const count = Math.max(0, Math.floor(priorWelcomesToday));
  if (count >= ANTI_GAMING.welcomeNewcomerDailyCap) {
    return 0;
  }
  if (count >= ANTI_GAMING.welcomeNewcomerDiminishingAfter) {
    return ANTI_GAMING.welcomeNewcomerDiminishingWeight;
  }
  return KARMA_WEIGHTS.welcome_newcomer;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const SHA256_HEX_SIGNATURE_RE = /^sha256=[0-9a-f]{64}$/;

/**
 * Computes an HMAC-SHA256 signature formatted as `sha256=<64-lowercase-hex>`.
 * Distinct from `@colorado-startups/character-kit` `signHmacSha256`, which returns base64url.
 */
export async function signHmacSha256Hex(secret: string, body: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  return `sha256=${bytesToHex(new Uint8Array(sig))}`;
}

export async function verifyHmacSha256Hex(
  secret: string | undefined,
  body: string,
  providedHeader: string | null
): Promise<boolean> {
  if (!secret || !providedHeader || !SHA256_HEX_SIGNATURE_RE.test(providedHeader)) return false;
  const expected = await signHmacSha256Hex(secret, body);
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(providedHeader)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  const a = new Uint8Array(providedHash);
  const b = new Uint8Array(expectedHash);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}
