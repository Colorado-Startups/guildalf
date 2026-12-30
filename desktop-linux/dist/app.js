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
  buildGuildConfigZip,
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

export function formatLevelLabel(code        )         {
  return code.replace(/^L([0-5])$/i, 'Level $1');
}

export function formatRankBanner(xp        , totalXp        , code        , name        )         {
  return `${formatLevelLabel(code)} ${name} (${xp} / ${totalXp} XP)`;
}

export function formatInvokeError(err         )         {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const rec = err                           ;
    const kind = typeof rec.kind === 'string' ? rec.kind.trim() : '';
    const detail = typeof rec.detail === 'string' ? rec.detail.trim() : '';
    if (detail) return kind ? `${kind}: ${detail}` : detail;
    if (kind === 'denied') return 'Cloudflare sign-in was cancelled on the consent screen';
    if (kind === 'timed-out') return 'Cloudflare sign-in timed out';
    if (kind === 'cancelled') return 'Cloudflare sign-in cancelled';
    if (kind) return kind;
    if (typeof rec.message === 'string' && rec.message.trim()) return rec.message.trim();
    if (typeof rec.error === 'string' && rec.error.trim()) return rec.error.trim();
    try {
      return JSON.stringify(err);
    } catch {
      return 'Unexpected error';
    }
  }
  return String(err);
}

export function resolveQ3CompletionInputs(raw   
                              
                       
                    
                      
                  
                    
 )   
                              
                       
                     
                 
                    
                   
                    
  {
  const accountId = raw.cloudflareAccountId.trim();
  if (!/^[0-9a-f]{32}$/i.test(accountId)) {
    throw new Error('Enter a valid 32-hex Cloudflare Account ID before completing Quest 3.');
  }
  const d1DatabaseId = raw.d1DatabaseId.trim();
  if (!d1DatabaseId) {
    throw new Error('Deploy your Worker or enter your real Cloudflare D1 database UUID before completing Quest 3.');
  }
  const workerUrlRaw = raw.workerUrl.trim().replace(/\/+$/, '');
  let parsed     ;
  try {
    parsed = new URL(workerUrlRaw);
  } catch {
    throw new Error('Deploy your Worker or enter a valid https:// Worker URL before completing Quest 3.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('Worker URL must be a valid credential-free https:// URL.');
  }
  const scriptName = (raw.scriptName ?? '').trim().toLowerCase() || 'my-guild';
  const d1Name = (raw.d1Name ?? '').trim().toLowerCase() || 'guildalf-db';
  const r2Bucket = raw.r2Bucket?.trim() || undefined;
  return {
    cloudflareAccountId: accountId,
    d1DatabaseId,
    scriptName,
    d1Name,
    r2Bucket,
    hostname: parsed.hostname,
    workerUrl: workerUrlRaw,
  };
}

export function shouldHydrateMcpFromKeyring(options   
                       
                        
                        
                         
 )          {
  if (!options.hydrateUrls || options.mcpUrlEdited) {
    return false;
  }
  const current = options.currentMcpUrl.trim();
  const hydrated = options.hydratedMcpUrl.trim();
  return current === hydrated && hydrated === DEFAULT_MCP_URL;
}

export function resolveHydratedMcpUrl(state            , keyringWorkerUrl                )         {
  const q5Url = typeof state.completed.Q5?.summary?.mcpUrl === 'string' ? state.completed.Q5.summary.mcpUrl.trim() : '';
  if (q5Url && isValidMcpEndpoint(q5Url)) {
    return q5Url;
  }
  if (state.deployedMcpUrl && isValidMcpEndpoint(state.deployedMcpUrl)) {
    return state.deployedMcpUrl;
  }

  const q1Url = typeof state.completed.Q1?.summary?.mcpUrl === 'string' ? state.completed.Q1.summary.mcpUrl.trim() : '';
  const q1Mode = typeof state.completed.Q1?.summary?.mcpMode === 'string' ? state.completed.Q1.summary.mcpMode : '';
  const q1IsCustomLiveHost =
    Boolean(q1Url) && q1Url !== DEFAULT_MCP_URL && q1Url.startsWith('https://') && q1Mode !== 'local_preview';

  const q3WorkerUrl =
    typeof state.completed.Q3?.summary?.workerUrl === 'string' ? state.completed.Q3.summary.workerUrl.trim() : '';
  const liveWorker = q3WorkerUrl || (keyringWorkerUrl ?? '').trim();
  if (!q1IsCustomLiveHost && liveWorker.startsWith('https://')) {
    return `${liveWorker.replace(/\/+$/, '')}/mcp`;
  }

  if (q1Url && isValidMcpEndpoint(q1Url)) {
    return q1Url;
  }
  return DEFAULT_MCP_URL;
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
  let mcpUrlEdited = false;
  let workerUrlEdited = false;
  let repoUrlEdited = false;
  let hydratedMcpUrl = DEFAULT_MCP_URL;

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

  const updateBundlePreview = () => {
    const mcpUrl = inputVal('mcpUrlInput') || DEFAULT_MCP_URL;
    const scriptName = inputVal('scriptNameInput') || 'my-guild';
    const d1Name = inputVal('d1NameInput') || 'guildalf-db';
    const forumMode = inputVal('forumModeSelect') || 'cloudflare';
    byId('bundlePreviewOut').textContent =
      `MCP ZIP target: ${mcpUrl} | Config export: worker=${scriptName}, d1=${d1Name}, forum=${forumMode}`;
  };

  const hydrateFromState = () => {
    setInputVal('communityName', state.communityName);

    const q1 = state.completed.Q1?.summary;
    if (q1) {
      if (typeof q1.mcpMode === 'string') setInputVal('mcpModeSelect', q1.mcpMode);
      if (Array.isArray(q1.configuredClients)) {
        const chosen = new Set(q1.configuredClients.filter((c)              => typeof c === 'string'));
        for (const cb of document.querySelectorAll                  ('input[name="surface"]')) {
          cb.checked = chosen.has(cb.value);
        }
      }
    }

    const q2 = state.completed.Q2?.summary;
    if (q2) {
      if (typeof q2.githubOrg === 'string' && q2.githubOrg !== 'personal') setInputVal('ghOrgName', q2.githubOrg);
      if (typeof q2.repoName === 'string' && q2.repoName.trim()) setInputVal('ghRepoName', q2.repoName);
    }

    const q3 = state.completed.Q3?.summary;
    if (q3) {
      if (typeof q3.cloudflareAccountId === 'string') setInputVal('cfAccountIdInput', q3.cloudflareAccountId);
      if (typeof q3.d1DatabaseId === 'string') setInputVal('d1IdInput', q3.d1DatabaseId);
      if (typeof q3.scriptName === 'string' && q3.scriptName.trim()) setInputVal('scriptNameInput', q3.scriptName);
      if (typeof q3.d1Name === 'string' && q3.d1Name.trim()) setInputVal('d1NameInput', q3.d1Name);
      if (typeof q3.r2Bucket === 'string') setInputVal('r2BucketInput', q3.r2Bucket);
      if (typeof q3.workerUrl === 'string' && q3.workerUrl.trim()) setInputVal('workerUrlOut', q3.workerUrl);
    }

    const q4 = state.completed.Q4?.summary;
    if (q4) {
      if (typeof q4.karmaWindowDays === 'number') setInputVal('karmaWindowInput', String(q4.karmaWindowDays));
      if (typeof q4.peerKudosDailyCap === 'number') setInputVal('kudosCapInput', String(q4.peerKudosDailyCap));
      if (typeof q4.forumMode === 'string') setInputVal('forumModeSelect', q4.forumMode);
    }

    const q5 = state.completed.Q5?.summary;
    if (q5) {
      if (Array.isArray(q5.enabledAdventures)) {
        const chosen = new Set(q5.enabledAdventures.filter((a)              => typeof a === 'string'));
        for (const cb of document.querySelectorAll                  ('input[name="adventure"]')) {
          cb.checked = chosen.has(cb.value);
        }
      }
    }

    const resolvedMcp = resolveHydratedMcpUrl(state);
    hydratedMcpUrl = resolvedMcp;
    setInputVal('mcpUrlInput', resolvedMcp);
    if (resolvedMcp.startsWith('https://') && inputVal('mcpModeSelect') === 'local_preview' && (state.deployedMcpUrl || q3?.workerUrl)) {
      setInputVal('mcpModeSelect', 'remote_https');
    }
    updateBundlePreview();
  };
  hydrateFromState();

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

  const refreshKeyringIndicators = async (hydrateUrls = false) => {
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
      if (hydrateUrls) {
        const workerUrl = await tauri.invoke               ('secret_get', { name: 'cf-worker-url' });
        if (workerUrl) {
          if (!workerUrlEdited && !inputVal('workerUrlOut')) {
            setInputVal('workerUrlOut', workerUrl);
          }
          if (
            shouldHydrateMcpFromKeyring({
              hydrateUrls,
              mcpUrlEdited,
              currentMcpUrl: inputVal('mcpUrlInput'),
              hydratedMcpUrl,
            })
          ) {
            const nextMcpUrl = resolveHydratedMcpUrl(state, workerUrl);
            hydratedMcpUrl = nextMcpUrl;
            setInputVal('mcpUrlInput', nextMcpUrl);
            updateBundlePreview();
          }
        }
        const repoUrl = await tauri.invoke               ('secret_get', { name: 'gh-repo-url' });
        if (repoUrl && !repoUrlEdited && !inputVal('repoUrlOut')) {
          setInputVal('repoUrlOut', repoUrl);
        }
      }
      for (const secretName of WRITE_ONLY_SECRETS) {
        const present = await tauri.invoke         ('secret_has', { name: secretName });
        byId(`status-${secretName}`).textContent = present ? 'Saved in OS Keyring (write-only)' : 'Not set';
      }
    } catch (err) {
      setStatus(`Keyring status check failed: ${formatInvokeError(err)}`);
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
    await refreshKeyringIndicators(false);
    setStatus(`Saved ${name} inside Linux OS Keyring (write-only; never echoed back over IPC).`);
  };

  const deleteKeyringSecret = async (name                                     ) => {
    const tauri = getTauri();
    if (!tauri) return;
    await tauri.invoke('secret_delete', { name });
    await refreshKeyringIndicators(false);
    setStatus(`Removed ${name} from OS Keyring.`);
  };

  const exportZipBytes = async (filename        , zipBytes            , label        ) => {
    const tauri = getTauri();
    if (tauri) {
      const savedPath = await tauri.invoke        ('save_download', {
        name: filename,
        bytes: Array.from(zipBytes),
      });
      setStatus(`Saved ${label} (${zipBytes.length} bytes) to ${savedPath}`);
      return;
    }

    const blobCopy = new Uint8Array(zipBytes.length);
    blobCopy.set(zipBytes);
    const blob = new Blob([blobCopy.buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setStatus(`Exported ${label} (${zipBytes.length} bytes) via browser download.`);
  };

  const exportMcpBundle = async () => {
    const communityName = inputVal('communityName') || state.communityName || 'My Guild';
    const mcpUrl = inputVal('mcpUrlInput');
    if (!mcpUrl) {
      throw new Error('Enter an MCP endpoint URL before exporting.');
    }
    const forumMode = (inputVal('forumModeSelect') || 'cloudflare')             ;
    const repoUrl = inputVal('repoUrlOut') || undefined;
    validateMcpUrl(mcpUrl);
    const zipBytes = buildMcpBundleZip({ communityName, mcpUrl, forumMode, repoUrl });
    await exportZipBytes('Guildalf-MCP.zip', zipBytes, '13-surface MCP ZIP');
  };

  const exportGuildConfigs = async () => {
    const communityName = inputVal('communityName') || state.communityName || 'My Guild';
    const scriptName = inputVal('scriptNameInput') || inputVal('ghRepoName') || 'my-guild';
    const d1Name = inputVal('d1NameInput') || 'guildalf-db';
    const workersUrl = inputVal('workerUrlOut');
    const d1DatabaseId = inputVal('d1IdInput');
    const r2Bucket = inputVal('r2BucketInput') || undefined;
    const forumMode = (inputVal('forumModeSelect') || 'cloudflare')             ;
    const zipBytes = buildGuildConfigZip({
      scriptName,
      d1Name,
      communityName,
      workersUrl,
      d1DatabaseId,
      r2Bucket,
      forumMode,
    });
    await exportZipBytes('Guildalf-Config.zip', zipBytes, 'wrangler.jsonc + guild.config.yaml ZIP');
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
      mcpUrlEdited = true;
      setInputVal('mcpUrlInput', 'http://127.0.0.1:8787/mcp');
      updateBundlePreview();
    } else if (mode === 'remote_https' && inputVal('mcpUrlInput').startsWith('http://127.0.0.1')) {
      mcpUrlEdited = true;
      setInputVal('mcpUrlInput', inputVal('workerUrlOut') ? `${inputVal('workerUrlOut')}/mcp` : DEFAULT_MCP_URL);
      updateBundlePreview();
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
      setStatus(formatInvokeError(err));
    }
  });

  byId('exportZipQ1Btn').addEventListener('click', () => void exportMcpBundle().catch((err) => setStatus(formatInvokeError(err))));
  byId('exportZipQ5Btn').addEventListener('click', () => void exportMcpBundle().catch((err) => setStatus(formatInvokeError(err))));
  byId('exportGuildConfigBtn').addEventListener('click', () => void exportGuildConfigs().catch((err) => setStatus(formatInvokeError(err))));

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
      setStatus(formatInvokeError(err));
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
      setStatus(formatInvokeError(err));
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
      const workersUrl = inputVal('workerUrlOut');
      if (!workersUrl.startsWith('https://')) {
        setStatus('Enter your https:// Cloudflare Worker URL (or deploy in Quest 3 first, then export updated configs) before seeding GitHub.');
        return;
      }
      const repoName = inputVal('ghRepoName');
      if (!repoName) {
        setStatus('Enter a repository name before seeding GitHub.');
        return;
      }
      const repoUrl = await tauri.invoke        ('gh_create_and_seed_repo', {
        repoName,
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
      setStatus(formatInvokeError(err));
    }
  });

  byId('completeQ2Btn').addEventListener('click', () => {
    try {
      const repoName = inputVal('ghRepoName');
      if (!repoName) {
        throw new Error('Enter a repository name before completing Quest 2.');
      }
      state = completeQuest(state, 'Q2', {
        githubOrg: inputVal('ghOrgName') || 'personal',
        repoName,
        branch: 'main',
      });
      persistState(state);
      renderProgress();
      setStatus('Quest 2 complete (+150 XP). GitHub Guild Vault configured.');
    } catch (err) {
      setStatus(formatInvokeError(err));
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
      setStatus(formatInvokeError(err));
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
      select.replaceChildren();
      for (const acct of accounts) {
        const opt = document.createElement('option');
        opt.value = acct.id;
        opt.textContent = `${acct.name} (${acct.id})`;
        select.append(opt);
      }
      if (accounts[0]) setInputVal('cfAccountIdInput', accounts[0].id);
      setStatus(`Loaded ${accounts.length} Cloudflare account(s).`);
    } catch (err) {
      setStatus(formatInvokeError(err));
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
      const deployedMcpUrl = `${res.workerUrl.replace(/\/+$/, '')}/mcp`;
      hydratedMcpUrl = deployedMcpUrl;
      setInputVal('mcpModeSelect', 'remote_https');
      setInputVal('mcpUrlInput', deployedMcpUrl);
      state = { ...state, deployedMcpUrl };
      if (state.completed.Q1 && state.completed.Q2) {
        const q3Inputs = resolveQ3CompletionInputs({
          cloudflareAccountId: accountId,
          d1DatabaseId: res.d1DatabaseId,
          scriptName,
          d1Name,
          workerUrl: res.workerUrl,
          r2Bucket: res.r2Bucket ?? undefined,
        });
        state = completeQuest(state, 'Q3', q3Inputs);
      }
      persistState(state);
      renderProgress();
      updateBundlePreview();
      setStatus(`Deployed ${res.workerUrl} (D1 ${res.d1DatabaseId}, synced ${res.secretsSynced.length} secrets).`);
    } catch (err) {
      setStatus(formatInvokeError(err));
    }
  });

  byId('completeQ3Btn').addEventListener('click', () => {
    try {
      const q3Inputs = resolveQ3CompletionInputs({
        cloudflareAccountId: inputVal('cfAccountIdInput'),
        d1DatabaseId: inputVal('d1IdInput'),
        scriptName: inputVal('scriptNameInput'),
        d1Name: inputVal('d1NameInput'),
        workerUrl: inputVal('workerUrlOut'),
        r2Bucket: inputVal('r2BucketInput') || undefined,
      });
      const deployedMcpUrl = `${q3Inputs.workerUrl}/mcp`;
      const q1Url = typeof state.completed.Q1?.summary?.mcpUrl === 'string' ? state.completed.Q1.summary.mcpUrl.trim() : '';
      const q1Mode = typeof state.completed.Q1?.summary?.mcpMode === 'string' ? state.completed.Q1.summary.mcpMode : '';
      const q1IsCustomLiveHost =
        Boolean(q1Url) && q1Url !== DEFAULT_MCP_URL && q1Url.startsWith('https://') && q1Mode !== 'local_preview';
      const nextState = q1IsCustomLiveHost ? state : { ...state, deployedMcpUrl };
      state = completeQuest(nextState, 'Q3', q3Inputs);
      if (!q1IsCustomLiveHost) {
        hydratedMcpUrl = deployedMcpUrl;
        setInputVal('mcpModeSelect', 'remote_https');
        setInputVal('mcpUrlInput', deployedMcpUrl);
      }
      persistState(state);
      renderProgress();
      updateBundlePreview();
      setStatus(`Quest 3 complete (+200 XP). Edge Worker ${q3Inputs.workerUrl} recorded.`);
    } catch (err) {
      setStatus(formatInvokeError(err));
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
      setStatus(`Quest 4 complete (+150 XP). Level 0 to Level 5 tiers, 8 trophies, and ${forumMode} forum mode active.`);
    } catch (err) {
      setStatus(formatInvokeError(err));
    }
  });

  byId('completeQ5Btn').addEventListener('click', () => {
    try {
      const adventures = selectedAdventures();
      const mcpUrl = inputVal('mcpUrlInput');
      if (!mcpUrl) {
        throw new Error('Enter your canonical /mcp URL before completing Quest 5.');
      }
      state = completeQuest(state, 'Q5', { enabledAdventures: adventures, mcpUrl });
      persistState(state);
      renderProgress();
      setStatus(`Quest 5 complete (+150 XP). Rank ${formatLevelLabel(summarizeProgress(state).rank.code)} (${summarizeProgress(state).rank.name}) unlocked!`);
    } catch (err) {
      setStatus(formatInvokeError(err));
    }
  });

  byId('mcpUrlInput').addEventListener('input', () => {
    mcpUrlEdited = true;
    updateBundlePreview();
  });
  byId('mcpUrlInput').addEventListener('change', () => {
    mcpUrlEdited = true;
    updateBundlePreview();
  });
  byId('workerUrlOut').addEventListener('input', () => {
    workerUrlEdited = true;
  });
  byId('repoUrlOut').addEventListener('input', () => {
    repoUrlEdited = true;
  });

  for (const fieldId of ['scriptNameInput', 'd1NameInput', 'forumModeSelect']) {
    byId(fieldId).addEventListener('change', updateBundlePreview);
  }

  byId('resetProgressBtn').addEventListener('click', () => {
    state = resetQuest(state, 'Q1');
    persistState(state);
    renderProgress();
    updateBundlePreview();
    setStatus('Quest progress reset to 0 XP (Level 0 Trailhead).');
  });

  renderProgress();
  void refreshKeyringIndicators(true);
  setStatus(lastLogMessage);
}

if (typeof document !== 'undefined') {
  globalThis.addEventListener('DOMContentLoaded', initApp);
}
