// SPDX-License-Identifier: Apache-2.0
// Guildalf Desktop: 5-Quest 800 XP setup state machine (browser + Node safe).

import { AI_CLIENTS, isAllowedAiClient } from '@colorado-startups/character-kit/registry';

export type QuestId = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5';
export type McpMode = 'local_preview' | 'remote_https';
export type ForumMode = 'cloudflare' | 'hybrid_discourse';
export type RankCode = 'L0' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
export type RankName = 'Trailhead' | 'Foothills' | 'Basecamp' | 'Timberline' | 'Alpine' | '14er';

const EXCLUDED_KIT_CLIENTS = new Set(['ollama', 'cursor', 'windsurf']);

function toSurfaceIds(client: (typeof AI_CLIENTS)[number]): string[] {
  if (client.configFormat === 'toml' && client.aliases.length === 1) {
    return [client.aliases[0]];
  }
  if (client.remoteConfigKind === 'vscodeServers') {
    return ['copilot'];
  }
  if (client.id === 'lmstudio') {
    return [client.id, ...client.aliases];
  }
  return [client.id];
}

const derivedKitSurfaces = AI_CLIENTS.filter(
  (client) => isAllowedAiClient(client.id) && !EXCLUDED_KIT_CLIENTS.has(client.id)
);
const leadSurface = derivedKitSurfaces.find(
  (client) => client.configFormat === 'toml' && client.aliases.length === 2
);
const orderedKitSurfaces = leadSurface
  ? [leadSurface, ...derivedKitSurfaces.filter((client) => client !== leadSurface)]
  : derivedKitSurfaces;

export const ALLOWED_SURFACES: readonly string[] = Object.freeze([
  ...orderedKitSurfaces.flatMap(toSurfaceIds),
  'mcp-registry',
]);

export type SurfaceId = (typeof ALLOWED_SURFACES)[number];

export const ALLOWED_MCP_MODES = ['local_preview', 'remote_https'] as const;
export const ALLOWED_FORUM_MODES = ['cloudflare', 'hybrid_discourse'] as const;
export const ALLOWED_ADVENTURES = [
  'first-ascent',
  'summit-raids',
  'weekly-bounties',
  'region-cup',
  'demo-rally',
  'mentor-boost',
  'discourse-bridge',
] as const;

export type AdventureId = (typeof ALLOWED_ADVENTURES)[number];

export interface QuestDefinition {
  readonly id: QuestId;
  readonly title: string;
  readonly xp: number;
  readonly targetMinutes: number;
  readonly prerequisite: QuestId | null;
}

export const QUESTS: readonly QuestDefinition[] = [
  { id: 'Q1', title: 'Awaken Your AI Companion First', xp: 150, targetMinutes: 1, prerequisite: null },
  { id: 'Q2', title: 'Claim Your GitHub Guild Vault', xp: 150, targetMinutes: 2, prerequisite: 'Q1' },
  { id: 'Q3', title: 'Light Your Cloudflare Edge & D1', xp: 200, targetMinutes: 3, prerequisite: 'Q2' },
  { id: 'Q4', title: 'Forge Levels, Karma, Trophies & Forum Mode', xp: 150, targetMinutes: 2, prerequisite: 'Q3' },
  { id: 'Q5', title: 'Choose Your Guild Adventures', xp: 150, targetMinutes: 1, prerequisite: 'Q4' },
];

export const TOTAL_XP = QUESTS.reduce((sum, q) => sum + q.xp, 0);
export const STATE_SCHEMA_VERSION = '0.3.0';

const RANK_THRESHOLDS: readonly { readonly minXp: number; readonly code: RankCode; readonly name: RankName }[] = [
  { minXp: 800, code: 'L5', name: '14er' },
  { minXp: 650, code: 'L4', name: 'Alpine' },
  { minXp: 500, code: 'L3', name: 'Timberline' },
  { minXp: 300, code: 'L2', name: 'Basecamp' },
  { minXp: 150, code: 'L1', name: 'Foothills' },
  { minXp: 0, code: 'L0', name: 'Trailhead' },
];

const SENSITIVE_KEY_RE =
  /token|secret|password|(?:^|[_-])keys?(?:$|[_-])|(?:api|access|private|signing|session)keys?|auth|cookie|credential/i;
const CAMEL_KEY_RE = /[a-z]Keys?(?:$|[A-Z0-9_-])/;

const SAFE_SUMMARY_FIELDS: Readonly<Record<QuestId, readonly string[]>> = {
  Q1: ['mcpMode', 'mcpUrl', 'configuredClients'],
  Q2: ['githubOrg', 'repoName', 'branch'],
  Q3: ['cloudflareAccountId', 'd1DatabaseId', 'scriptName', 'd1Name', 'r2Bucket', 'hostname', 'workerUrl'],
  Q4: ['tiersCount', 'karmaWindowDays', 'peerKudosDailyCap', 'privateDollarsHidden', 'forumMode', 'trophiesEnabled'],
  Q5: ['enabledAdventures', 'mcpUrl'],
};

export interface CompletedQuestEntry {
  completedAt: string;
  xpEarned: number;
  summary: Record<string, unknown>;
}

export interface QuestState {
  version: string;
  communityName: string;
  createdAt: string;
  updatedAt: string;
  deployedMcpUrl?: string;
  completed: Partial<Record<QuestId, CompletedQuestEntry>>;
}

export interface RankInfo {
  code: RankCode;
  name: RankName;
}

export interface ProgressSummary {
  schemaVersion: string;
  communityName: string;
  earnedXp: number;
  totalXp: number;
  percentComplete: number;
  completedCount: number;
  totalQuests: number;
  completedQuests: QuestId[];
  nextQuest: { id: QuestId; title: string; xp: number } | null;
  rank: RankInfo;
  finished: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch {
    return false;
  }
}

export function isValidMcpEndpoint(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const u = new URL(value);
    const isLocal = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
    const protoOk = u.protocol === 'https:' || (isLocal && u.protocol === 'http:');
    return protoOk && !u.username && !u.password && !u.search && !u.hash && u.pathname.endsWith('/mcp');
  } catch {
    return false;
  }
}

export function stripSensitiveKeys<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveKeys(item)) as unknown as T;
  }
  if (isPlainRecord(value)) {
    const cleaned: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(key) || CAMEL_KEY_RE.test(key)) continue;
      cleaned[key] = stripSensitiveKeys(entry);
    }
    return cleaned as T;
  }
  return value;
}

export function getQuestDefinition(questId: string): QuestDefinition {
  const found = QUESTS.find((q) => q.id === questId);
  if (!found) throw new Error(`Unknown quest id: ${questId}`);
  return found;
}

export function rankForXp(xp: number): RankInfo {
  for (const tier of RANK_THRESHOLDS) {
    if (xp >= tier.minXp) return { code: tier.code, name: tier.name };
  }
  return { code: 'L0', name: 'Trailhead' };
}

export function createQuestState(communityName = 'My Guild', now: string = new Date().toISOString()): QuestState {
  if (!isNonEmptyString(communityName)) {
    throw new Error('communityName must be a non-empty string');
  }
  return {
    version: STATE_SCHEMA_VERSION,
    communityName: communityName.trim(),
    createdAt: now,
    updatedAt: now,
    completed: {},
  };
}

export function validateQuestInputs(questId: string, inputs: unknown): inputs is Record<string, unknown> {
  const def = getQuestDefinition(questId);
  if (!isPlainRecord(inputs)) throw new Error(`Inputs for ${def.id} must be a JSON object`);

  const errors: string[] = [];
  if (def.id === 'Q1') {
    if (typeof inputs.mcpMode !== 'string' || !(ALLOWED_MCP_MODES as readonly string[]).includes(inputs.mcpMode)) {
      errors.push('mcpMode must be "local_preview" or "remote_https"');
    }
    if (inputs.mcpMode === 'remote_https' && !isHttpsUrl(inputs.mcpUrl)) {
      errors.push('mcpUrl must be a valid https URL ending in /mcp');
    } else if (inputs.mcpUrl !== undefined && !isValidMcpEndpoint(inputs.mcpUrl)) {
      errors.push('mcpUrl must end in /mcp using https:// (or http://127.0.0.1 for local preview)');
    }
    if (!Array.isArray(inputs.configuredClients) || inputs.configuredClients.length === 0) {
      errors.push('configuredClients must include at least one allowed AI surface');
    } else {
      for (const client of inputs.configuredClients) {
        if (typeof client !== 'string' || !(ALLOWED_SURFACES as readonly string[]).includes(client)) {
          errors.push(`Unknown AI surface "${String(client)}"`);
        }
      }
    }
  } else if (def.id === 'Q2') {
    if (!isNonEmptyString(inputs.repoName)) errors.push('repoName is required');
    if (!isNonEmptyString(inputs.branch)) errors.push('branch is required');
  } else if (def.id === 'Q3') {
    if (!isNonEmptyString(inputs.cloudflareAccountId)) errors.push('cloudflareAccountId is required');
    if (!isNonEmptyString(inputs.d1DatabaseId)) errors.push('d1DatabaseId is required');
    if (inputs.scriptName !== undefined && !isNonEmptyString(inputs.scriptName)) {
      errors.push('scriptName must be non-empty when provided');
    }
    if (inputs.d1Name !== undefined && !isNonEmptyString(inputs.d1Name)) {
      errors.push('d1Name must be non-empty when provided');
    }
    if (!isNonEmptyString(inputs.hostname)) errors.push('hostname is required');
    if (!isHttpsUrl(inputs.workerUrl)) errors.push('workerUrl must be a valid https URL');
    if (inputs.r2Bucket !== undefined && !isNonEmptyString(inputs.r2Bucket)) {
      errors.push('r2Bucket must be non-empty when provided');
    }
  } else if (def.id === 'Q4') {
    if (inputs.tiersCount !== 6) errors.push('tiersCount must be 6 (L0 through L5)');
    if (
      typeof inputs.karmaWindowDays !== 'number' ||
      !Number.isInteger(inputs.karmaWindowDays) ||
      inputs.karmaWindowDays < 7 ||
      inputs.karmaWindowDays > 365
    ) {
      errors.push('karmaWindowDays must be an integer between 7 and 365');
    }
    if (
      typeof inputs.peerKudosDailyCap !== 'number' ||
      !Number.isInteger(inputs.peerKudosDailyCap) ||
      inputs.peerKudosDailyCap < 1 ||
      inputs.peerKudosDailyCap > 10
    ) {
      errors.push('peerKudosDailyCap must be an integer between 1 and 10');
    }
    if (inputs.privateDollarsHidden !== true) {
      errors.push('privateDollarsHidden must stay true to protect private founder financials');
    }
    if (typeof inputs.forumMode !== 'string' || !(ALLOWED_FORUM_MODES as readonly string[]).includes(inputs.forumMode)) {
      errors.push('forumMode must be "cloudflare" or "hybrid_discourse"');
    }
    if (inputs.trophiesEnabled !== true) errors.push('trophiesEnabled must be true');
  } else if (def.id === 'Q5') {
    if (!Array.isArray(inputs.enabledAdventures) || inputs.enabledAdventures.length === 0) {
      errors.push('enabledAdventures must include at least one adventure');
    } else {
      for (const adv of inputs.enabledAdventures) {
        if (typeof adv !== 'string' || !(ALLOWED_ADVENTURES as readonly string[]).includes(adv)) {
          errors.push(`Unknown adventure "${String(adv)}"`);
        }
      }
    }
    if (!isValidMcpEndpoint(inputs.mcpUrl)) {
      errors.push('mcpUrl must be a valid endpoint ending in /mcp');
    }
  }

  if (errors.length > 0) throw new Error(`Validation failed for ${def.id}: ${errors.join('; ')}`);
  return true;
}

export function sanitizeQuestSummary(questId: string, inputs: unknown): Record<string, unknown> {
  const def = getQuestDefinition(questId);
  if (!isPlainRecord(inputs)) throw new Error(`Inputs for ${def.id} must be a JSON object`);
  const scrubbed = stripSensitiveKeys(inputs);
  const allowed = SAFE_SUMMARY_FIELDS[def.id] ?? [];
  const summary: Record<string, unknown> = {};
  for (const field of allowed) {
    if (!Object.hasOwn(scrubbed, field)) continue;
    const val = scrubbed[field];
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      summary[field] = val;
    } else if (Array.isArray(val)) {
      summary[field] = [...new Set(val.filter((item): item is string => typeof item === 'string'))];
    }
  }
  return summary;
}

export function normalizeQuestState(state: unknown): QuestState {
  if (!isPlainRecord(state)) throw new Error('Quest state must be a JSON object');
  const rawCompleted = isPlainRecord(state.completed) ? state.completed : {};
  const validCompleted: Partial<Record<QuestId, CompletedQuestEntry>> = {};
  for (const quest of QUESTS) {
    const entry = rawCompleted[quest.id];
    if (!isPlainRecord(entry)) break;
    try {
      validateQuestInputs(quest.id, entry.summary);
      validCompleted[quest.id] = entry as unknown as CompletedQuestEntry;
    } catch {
      break;
    }
  }
  const communityName = isNonEmptyString(state.communityName) ? state.communityName.trim() : 'My Guild';
  const now = new Date().toISOString();
  const deployedMcpUrl = isValidMcpEndpoint(state.deployedMcpUrl) ? state.deployedMcpUrl : undefined;
  return {
    version: STATE_SCHEMA_VERSION,
    communityName,
    createdAt: isNonEmptyString(state.createdAt) ? state.createdAt : now,
    updatedAt: isNonEmptyString(state.updatedAt) ? state.updatedAt : now,
    ...(deployedMcpUrl ? { deployedMcpUrl } : {}),
    completed: validCompleted,
  };
}

export function completeQuest(
  state: unknown,
  questId: string,
  inputs: unknown,
  now: string = new Date().toISOString()
): QuestState {
  const normalized = normalizeQuestState(state);
  const quest = getQuestDefinition(questId);
  if (quest.prerequisite && !normalized.completed[quest.prerequisite]) {
    throw new Error(`Cannot complete ${quest.id} before prerequisite ${quest.prerequisite}`);
  }
  validateQuestInputs(quest.id, inputs);
  const sanitized = sanitizeQuestSummary(quest.id, inputs);
  validateQuestInputs(quest.id, sanitized);
  return {
    ...normalized,
    version: STATE_SCHEMA_VERSION,
    updatedAt: now,
    completed: {
      ...normalized.completed,
      [quest.id]: {
        completedAt: now,
        xpEarned: quest.xp,
        summary: sanitized,
      },
    },
  };
}

export function resetQuest(state: unknown, questId: string, now: string = new Date().toISOString()): QuestState {
  const normalized = normalizeQuestState(state);
  const startIndex = QUESTS.findIndex((q) => q.id === questId);
  if (startIndex < 0) throw new Error(`Unknown quest id: ${questId}`);
  const nextCompleted: Partial<Record<QuestId, CompletedQuestEntry>> = { ...normalized.completed };
  for (let i = startIndex; i < QUESTS.length; i++) {
    delete nextCompleted[QUESTS[i].id];
  }
  const keepDeployedMcpUrl = startIndex > 2 ? normalized.deployedMcpUrl : undefined;
  return {
    ...normalized,
    version: STATE_SCHEMA_VERSION,
    updatedAt: now,
    ...(keepDeployedMcpUrl ? { deployedMcpUrl: keepDeployedMcpUrl } : { deployedMcpUrl: undefined }),
    completed: nextCompleted,
  };
}

export function summarizeProgress(state: unknown): ProgressSummary {
  const normalized = normalizeQuestState(state);
  const completedIds = QUESTS.filter((q) => Boolean(normalized.completed[q.id])).map((q) => q.id);
  const earnedXp = QUESTS.reduce((sum, q) => sum + (normalized.completed[q.id] ? q.xp : 0), 0);
  const nextQuest = QUESTS.find((q) => !normalized.completed[q.id]) ?? null;
  return {
    schemaVersion: STATE_SCHEMA_VERSION,
    communityName: normalized.communityName,
    earnedXp,
    totalXp: TOTAL_XP,
    percentComplete: Math.round((earnedXp / TOTAL_XP) * 100),
    completedCount: completedIds.length,
    totalQuests: QUESTS.length,
    completedQuests: completedIds,
    nextQuest: nextQuest ? { id: nextQuest.id, title: nextQuest.title, xp: nextQuest.xp } : null,
    rank: rankForXp(earnedXp),
    finished: completedIds.length === QUESTS.length,
  };
}
