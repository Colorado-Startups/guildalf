// SPDX-License-Identifier: Apache-2.0
// Guildalf Desktop (Free Linux Open-Source Tauri Shell) main UI controller.

import {
  ALLOWED_ADVENTURES,
  QUESTS,
  completeQuest,
  createQuestState,
  isValidMcpEndpoint,
  normalizeQuestState,
  resetQuest,
  summarizeProgress,
                   
                 
               
                  
                 
} from './quests.js';
import {
  DEFAULT_MCP_URL,
  SURFACE_CATALOG,
  buildMcpBundleZip,
  validateMcpUrl,
} from './mcp-zip.js';

                     
                                                                                   
 

                             
             
               
 

                              
                      
                    
                           
                     
                   
 

                       
                                           
                                          

                             
                    
                       
                          
                          
 

const STORAGE_KEY = 'guildalf.desktop.questState.v1';
const WRITE_ONLY_SECRETS = [
  'cf-api-token',
  'webhook-hmac-secret',
  'events-hmac-secret',
  'session-secret',
]         ;

export function buildDeploySummaryText(input   
                        
                     
                 
                        
                    
                       
 )         {
  const lines = [
    `Community: ${input.communityName.trim() || 'My Guild'}`,
    `Worker script: ${input.scriptName.trim()}`,
    `D1 target: ${input.d1DatabaseId?.trim() || input.d1Name.trim() || 'guildalf-db'}`,
    `Optional R2 bucket: ${input.r2Bucket?.trim() || 'none ($0 cardless Free Tier)'}`,
    `Forum mode: ${input.forumMode}`,
    'Preserves existing Worker secrets via keep_bindings: ["secret_text"].',
  ];
  return lines.join('\n');
}

export function formatRankBanner(xp        , totalXp        , code        , name        )         {
  return `${code} ${name} (${xp} / ${totalXp} XP)`;
}

function getTauri()                   {
  const w = globalThis                                                   ;
  return w.__TAURI__?.core ?? null;
}

function byId                       (id        )    {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing DOM element #${id}`);
  return el     ;
}

function inputVal(id        )         {
  return (byId                                      (id).value ?? '').trim();
}

function setInputVal(id        , value        )       {
  byId                                      (id).value = value;
}

function loadSavedState()             {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw) return normalizeQuestState(JSON.parse(raw));
  } catch {
    // Fall back to fresh state if stored JSON is malformed or unavailable.
  }
  return createQuestState('Colorado Founders');
}

function persistState(state            )       {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted preview contexts.
  }
}

export function initApp()       {
  let state = loadSavedState();
  let pendingDeviceCode = '';
  let pollTimer                = null;
  let lastLogMessage = 'Ready. Free Apache-2.0 Linux desktop bridge initialized.';

  const logOut = byId                ('activityLog');
  const setStatus = (msg        ) => {
    lastLogMessage = msg;
    logOut.textContent = msg;
  };

  setInputVal('communityName', state.communityName);

  const surfaceGrid = byId                ('surfaceGrid');
  for (const surface of SURFACE_CATALOG) {
    const label = document.createElement('label');
    label.className = 'check-pill';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.name = 'surface';
    cb.value = surface.id;
    cb.checked = true;
    const span = document.createElement('span');
    span.textContent = `${surface.label}`;
    label.append(cb, span);
    surfaceGrid.append(label);
  }

  const adventureGrid = byId                ('adventureGrid');
  for (const adventure of ALLOWED_ADVENTURES) {
    const label = document.createElement('label');
    label.className = 'check-pill';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.name = 'adventure';
    cb.value = adventure;
    cb.checked = adventure !== 'discourse-bridge';
    const span = document.createElement('span');
    span.textContent = adventure;
    label.append(cb, span);
    adventureGrid.append(label);
  }

  const selectedSurfaces = ()              => {
    const boxes = document.querySelectorAll                  ('input[name="surface"]:checked');
    return Array.from(boxes, (b) => b.value             );
  };

  const selectedAdventures = ()                => {
    const boxes = document.querySelectorAll                  ('input[name="adventure"]:checked');
    return Array.from(boxes, (b) => b.value               );
  };

  const renderProgress = () => {
    const progress = summarizeProgress(state);
    byId('xpBadge').textContent = formatRankBanner(
      progress.earnedXp,
      progress.totalXp,
      progress.rank.code,
      progress.rank.name
    );
    byId('progressPct').textContent = `${progress.percentComplete}% (${progress.completedCount}/${progress.totalQuests} Quests)`;
    const bar = byId                     ('xpBar');
    bar.max = progress.totalXp;
    bar.value = progress.earnedXp;

    for (const quest of QUESTS) {
      const card = document.querySelector             (`[data-quest="${quest.id}"]`);
      const badge = byId(`badge-${quest.id}`);
      const done = Boolean(state.completed[quest.id]);
      const unlocked = !quest.prerequisite || Boolean(state.completed[quest.prerequisite]);
      if (card) {
        card.classList.toggle('is-done', done);
        card.classList.toggle('is-locked', !done && !unlocked);
      }
      badge.textContent = done ? `Completed (+${quest.xp} XP)` : unlocked ? `Ready (+${quest.xp} XP)` : `Locked (${quest.prerequisite} first)`;
    }
  };

  const refreshKeyringIndicators = async () => {
    const tauri = getTauri();
    if (!tauri) {
      byId('runtimeChip').textContent = 'Browser Preview (No Tauri IPC)';
      for (const secretName of WRITE_ONLY_SECRETS) {
        byId(`status-${secretName}`).textContent = 'Tauri runtime required';
      }
      return;
    }

    byId('runtimeChip').textContent = 'Tauri 2 Linux Bridge Active';
    try {
      const workerUrl = await tauri.invoke               ('secret_get', { name: 'cf-worker-url' });
      if (workerUrl) {
        setInputVal('workerUrlOut', workerUrl);
        setInputVal('mcpUrlInput', `${workerUrl.replace(/\/+$/, '')}/mcp`);
      }
      const repoUrl = await tauri.invoke               ('secret_get', { name: 'gh-repo-url' });
      if (repoUrl) {
        setInputVal('repoUrlOut', repoUrl);
      }
      for (const secretName of WRITE_ONLY_SECRETS) {
        const present = await tauri.invoke         ('secret_has', { name: secretName });
        byId(`status-${secretName}`).textContent = present ? 'Saved in OS Keyring (write-only)' : 'Not set';
      }
    } catch (err) {
      setStatus(`Keyring status check failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const saveKeyringSecret = async (name                                     , fieldId        ) => {
    const tauri = getTauri();
    const val = inputVal(fieldId);
    if (!val) {
      setStatus(`Enter a value before saving ${name}.`);
      return;
    }
    if (!tauri) {
      setStatus(`Browser preview cannot access OS Keyring for ${name}.`);
      return;
    }
    await tauri.invoke('secret_set', { name, value: val });
    setInputVal(fieldId, '');
    await refreshKeyringIndicators();
    setStatus(`Saved ${name} inside Linux OS Keyring (write-only; never echoed back over IPC).`);
  };

  const deleteKeyringSecret = async (name                                     ) => {
    const tauri = getTauri();
    if (!tauri) return;
    await tauri.invoke('secret_delete', { name });
    await refreshKeyringIndicators();
    setStatus(`Removed ${name} from OS Keyring.`);
  };

  const exportMcpBundle = async () => {
    const communityName = inputVal('communityName') || state.communityName || 'My Guild';
    const mcpUrl = inputVal('mcpUrlInput') || DEFAULT_MCP_URL;
    const forumMode = (inputVal('forumModeSelect') || 'cloudflare')             ;
    const repoUrl = inputVal('repoUrlOut') || undefined;
    validateMcpUrl(mcpUrl);
    const zipBytes = buildMcpBundleZip({ communityName, mcpUrl, forumMode, repoUrl });

    const tauri = getTauri();
    if (tauri) {
      const savedPath = await tauri.invoke        ('save_download', {
        name: 'Guildalf-MCP.zip',
        bytes: Array.from(zipBytes),
      });
      setStatus(`Saved 13-surface MCP ZIP (${zipBytes.length} bytes) to ${savedPath}`);
      return;
    }

    const blobCopy = new Uint8Array(zipBytes.length);
    blobCopy.set(zipBytes);
    const blob = new Blob([blobCopy.buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Guildalf-MCP.zip';
    a.click();
    URL.revokeObjectURL(url);
    setStatus(`Exported 13-surface MCP ZIP (${zipBytes.length} bytes) via browser download.`);
  };

  byId('communityName').addEventListener('change', () => {
    const next = inputVal('communityName');
    if (next) {
      state = { ...state, communityName: next };
      persistState(state);
    }
  });

  byId('mcpModeSelect').addEventListener('change', () => {
    const mode = inputVal('mcpModeSelect')           ;
    if (mode === 'local_preview' && !inputVal('mcpUrlInput').startsWith('http://127.0.0.1')) {
      setInputVal('mcpUrlInput', 'http://127.0.0.1:8787/mcp');
    } else if (mode === 'remote_https' && inputVal('mcpUrlInput').startsWith('http://127.0.0.1')) {
      setInputVal('mcpUrlInput', inputVal('workerUrlOut') ? `${inputVal('workerUrlOut')}/mcp` : DEFAULT_MCP_URL);
    }
  });

  byId('completeQ1Btn').addEventListener('click', () => {
    try {
      const mcpMode = inputVal('mcpModeSelect')           ;
      const mcpUrl = inputVal('mcpUrlInput');
      const surfaces = selectedSurfaces();
      state = completeQuest(
        { ...state, communityName: inputVal('communityName') || state.communityName },
        'Q1',
        { mcpMode, mcpUrl, configuredClients: surfaces }
      );
      persistState(state);
      renderProgress();
      setStatus(`Quest 1 complete (+150 XP). ${surfaces.length} AI surfaces selected for ${mcpUrl}.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  });

  byId('exportZipQ1Btn').addEventListener('click', () => void exportMcpBundle().catch((err) => setStatus(String(err))));
  byId('exportZipQ5Btn').addEventListener('click', () => void exportMcpBundle().catch((err) => setStatus(String(err))));

  byId('copyMcpBtn').addEventListener('click', async () => {
    const mcpUrl = inputVal('mcpUrlInput') || DEFAULT_MCP_URL;
    if (!isValidMcpEndpoint(mcpUrl)) {
      setStatus('Enter a valid /mcp URL before copying.');
      return;
    }
    const tauri = getTauri();
    if (tauri) {
      await tauri.invoke('plugin:clipboard-manager|write_text', { text: mcpUrl });
    } else if (globalThis.navigator?.clipboard) {
      await globalThis.navigator.clipboard.writeText(mcpUrl);
    }
    setStatus(`Copied MCP endpoint ${mcpUrl} to clipboard.`);
  });

  byId('ghStartBtn').addEventListener('click', async () => {
    const tauri = getTauri();
    if (!tauri) {
      setStatus('Tauri runtime required for GitHub Device Flow.');
      return;
    }
    try {
      const res = await tauri.invoke                    ('gh_device_start');
      pendingDeviceCode = res.device_code;
      byId('ghDeviceCodeOut').textContent = `Code: ${res.user_code} (open ${res.verification_uri})`;
      await tauri.invoke('plugin:opener|open_url', { url: res.verification_uri });
      setStatus(`GitHub Device Flow started. Enter code ${res.user_code} in your browser, then click Poll GitHub Auth.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  });

  byId('ghPollBtn').addEventListener('click', async () => {
    const tauri = getTauri();
    if (!tauri || !pendingDeviceCode) {
      setStatus('Start GitHub Device Flow first.');
      return;
    }
    try {
      const res = await tauri.invoke                  ('gh_device_poll', { deviceCode: pendingDeviceCode });
      if (res.status === 'complete') {
        if (pollTimer !== null) {
          globalThis.clearTimeout(pollTimer);
          pollTimer = null;
        }
        byId('ghDeviceCodeOut').textContent = 'GitHub connected';
        setStatus('GitHub Device Flow connected cleanly.');
      } else {
        setStatus(`GitHub authorization pending. Wait ${res.interval}s and poll again.`);
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  });

  byId('ghDisconnectBtn').addEventListener('click', async () => {
    const tauri = getTauri();
    if (tauri) await tauri.invoke('gh_disconnect');
    pendingDeviceCode = '';
    byId('ghDeviceCodeOut').textContent = 'Disconnected';
    setStatus('Disconnected GitHub session.');
  });

  byId('ghSeedRepoBtn').addEventListener('click', async () => {
    const tauri = getTauri();
    if (!tauri) {
      setStatus('Tauri runtime required to create and seed GitHub repository.');
      return;
    }
    try {
      const workersUrl = inputVal('workerUrlOut') || 'https://guildalf.example.workers.dev';
      const repoUrl = await tauri.invoke        ('gh_create_and_seed_repo', {
        repoName: inputVal('ghRepoName') || 'my-guild',
        privateRepo: byId                  ('ghPrivateRepo').checked,
        githubOrg: inputVal('ghOrgName') || null,
        communityName: inputVal('communityName') || state.communityName,
        workersUrl,
        d1DatabaseId: inputVal('d1IdInput') || null,
        r2Bucket: inputVal('r2BucketInput') || null,
        forumMode: inputVal('forumModeSelect') || 'cloudflare',
      });
      setInputVal('repoUrlOut', repoUrl);
      setStatus(`Seeded GitHub Guild Vault at ${repoUrl}`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  });

  byId('completeQ2Btn').addEventListener('click', () => {
    try {
      state = completeQuest(state, 'Q2', {
        githubOrg: inputVal('ghOrgName') || 'personal',
        repoName: inputVal('ghRepoName') || 'my-guild',
        branch: 'main',
      });
      persistState(state);
      renderProgress();
      setStatus('Quest 2 complete (+150 XP). GitHub Guild Vault configured.');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  });

  byId('cfConnectBtn').addEventListener('click', async () => {
    const tauri = getTauri();
    if (!tauri) {
      setStatus('Tauri runtime required for Cloudflare PKCE loopback.');
      return;
    }
    try {
      await tauri.invoke         ('cf_connect');
      setStatus('Cloudflare PKCE OAuth connected.');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  });

  byId('cfDisconnectBtn').addEventListener('click', async () => {
    const tauri = getTauri();
    if (tauri) await tauri.invoke('cf_disconnect');
    setStatus('Cloudflare OAuth session cleared.');
  });

  byId('cfAccountsBtn').addEventListener('click', async () => {
    const tauri = getTauri();
    if (!tauri) {
      setStatus('Tauri runtime required to query Cloudflare accounts.');
      return;
    }
    try {
      const accounts = await tauri.invoke                     ('cf_accounts');
      const select = byId                   ('cfAccountSelect');
      select.innerHTML = '';
      for (const acct of accounts) {
        const opt = document.createElement('option');
        opt.value = acct.id;
        opt.textContent = `${acct.name} (${acct.id})`;
        select.append(opt);
      }
      if (accounts[0]) setInputVal('cfAccountIdInput', accounts[0].id);
      setStatus(`Loaded ${accounts.length} Cloudflare account(s).`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  });

  byId('cfAccountSelect').addEventListener('change', () => {
    const selected = inputVal('cfAccountSelect');
    if (selected) setInputVal('cfAccountIdInput', selected);
  });

  byId('saveCfTokenBtn').addEventListener('click', () => void saveKeyringSecret('cf-api-token', 'cfApiTokenInput'));
  byId('delCfTokenBtn').addEventListener('click', () => void deleteKeyringSecret('cf-api-token'));
  byId('saveWebhookSecretBtn').addEventListener('click', () => void saveKeyringSecret('webhook-hmac-secret', 'webhookSecretInput'));
  byId('saveEventsSecretBtn').addEventListener('click', () => void saveKeyringSecret('events-hmac-secret', 'eventsSecretInput'));
  byId('saveSessionSecretBtn').addEventListener('click', () => void saveKeyringSecret('session-secret', 'sessionSecretInput'));

  byId('cfDeployBtn').addEventListener('click', async () => {
    const tauri = getTauri();
    if (!tauri) {
      setStatus('Tauri runtime required to open Wax Seal approval and deploy to Cloudflare.');
      return;
    }
    try {
      const accountId = inputVal('cfAccountIdInput');
      const scriptName = inputVal('scriptNameInput') || 'my-guild';
      const d1Name = inputVal('d1NameInput') || 'guildalf-db';
      const d1DatabaseId = inputVal('d1IdInput') || null;
      const r2Bucket = inputVal('r2BucketInput') || null;
      const communityName = inputVal('communityName') || state.communityName;
      const forumMode = (inputVal('forumModeSelect') || 'cloudflare')             ;
      const summaryText = buildDeploySummaryText({
        communityName,
        scriptName,
        d1Name,
        d1DatabaseId: d1DatabaseId ?? undefined,
        r2Bucket: r2Bucket ?? undefined,
        forumMode,
      });

      const res = await tauri.invoke                   ('cf_deploy_guildalf', {
        req: {
          accountId,
          scriptName,
          d1Name,
          d1DatabaseId,
          r2Bucket,
          communityName,
          workerJs: null,
          summaryText,
          allowOverwrite: byId                  ('allowOverwriteInput').checked,
        },
      });
      setInputVal('workerUrlOut', res.workerUrl);
      setInputVal('d1IdInput', res.d1DatabaseId);
      setInputVal('mcpUrlInput', `${res.workerUrl.replace(/\/+$/, '')}/mcp`);
      setStatus(`Deployed ${res.workerUrl} (D1 ${res.d1DatabaseId}, synced ${res.secretsSynced.length} secrets).`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  });

  byId('completeQ3Btn').addEventListener('click', () => {
    try {
      const workerUrl = inputVal('workerUrlOut') || 'https://my-guild.workers.dev';
      const hostname = new URL(workerUrl).hostname;
      state = completeQuest(state, 'Q3', {
        cloudflareAccountId: inputVal('cfAccountIdInput') || '0123456789abcdef0123456789abcdef',
        d1DatabaseId: inputVal('d1IdInput') || 'd1-free-tier',
        r2Bucket: inputVal('r2BucketInput') || undefined,
        hostname,
        workerUrl,
      });
      persistState(state);
      renderProgress();
      setStatus(`Quest 3 complete (+200 XP). Edge Worker ${workerUrl} recorded.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  });

  byId('completeQ4Btn').addEventListener('click', () => {
    try {
      const karmaWindowDays = Number.parseInt(inputVal('karmaWindowInput') || '30', 10);
      const peerKudosDailyCap = Number.parseInt(inputVal('kudosCapInput') || '3', 10);
      const forumMode = (inputVal('forumModeSelect') || 'cloudflare')             ;
      state = completeQuest(state, 'Q4', {
        tiersCount: 6,
        karmaWindowDays,
        peerKudosDailyCap,
        privateDollarsHidden: true,
        forumMode,
        trophiesEnabled: true,
      });
      persistState(state);
      renderProgress();
      setStatus(`Quest 4 complete (+150 XP). L0-L5 tiers, 8 trophies, and ${forumMode} forum mode active.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  });

  byId('completeQ5Btn').addEventListener('click', () => {
    try {
      const adventures = selectedAdventures();
      const mcpUrl = inputVal('mcpUrlInput') || DEFAULT_MCP_URL;
      state = completeQuest(state, 'Q5', { enabledAdventures: adventures, mcpUrl });
      persistState(state);
      renderProgress();
      setStatus(`Quest 5 complete (+150 XP). Rank ${summarizeProgress(state).rank.code} (${summarizeProgress(state).rank.name}) unlocked!`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  });

  byId('resetProgressBtn').addEventListener('click', () => {
    state = resetQuest(state, 'Q1');
    persistState(state);
    renderProgress();
    setStatus('Quest progress reset to 0 XP (L0 Trailhead).');
  });

  renderProgress();
  void refreshKeyringIndicators();
  setStatus(lastLogMessage);
}

if (typeof document !== 'undefined') {
  globalThis.addEventListener('DOMContentLoaded', initApp);
}


//# sourceURL=/Users/coloradostartups/.gemini/antigravity/worktrees/32611f0e-ee1b-4498-8185-aa1e96f8caf2/subagent-Guildalf-S6a-Linux-Tauri-Builder-worktree-builder-6d46a956-guildalf-app-launch-2/desktop-linux/src/app.ts