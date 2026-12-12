// SPDX-License-Identifier: Apache-2.0
// Wax Seal approval window script: verifies SHA-256 digest of plain-text deploy payload before unlocking Approve.

                                   
                  
                        
 

                                     
              
                  
                         
                         
                  
 

                         
                                                                                   
 

export async function sha256Hex(text        )                  {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyApprovalEnvelope(envelope         )                              {
  if (!envelope || typeof envelope !== 'object') {
    return { ok: false, payload: '', expectedSha256: '', computedSha256: '', reason: 'Missing approval envelope' };
  }
  const raw = envelope                             ;
  const payload = typeof raw.payload === 'string' ? raw.payload : '';
  const expectedSha256 = typeof raw.digest_sha256 === 'string' ? raw.digest_sha256.trim().toLowerCase() : '';
  if (!payload || !/^[0-9a-f]{64}$/.test(expectedSha256)) {
    return {
      ok: false,
      payload,
      expectedSha256,
      computedSha256: '',
      reason: 'Malformed approval envelope or SHA-256 digest',
    };
  }
  const computedSha256 = await sha256Hex(payload);
  if (computedSha256 !== expectedSha256) {
    return {
      ok: false,
      payload,
      expectedSha256,
      computedSha256,
      reason: 'Wax Seal SHA-256 digest mismatch; deployment halted.',
    };
  }
  return { ok: true, payload, expectedSha256, computedSha256 };
}

export async function initApproveWindow()                {
  const tauri = (globalThis                                                       ).__TAURI__?.core;
  const payloadOut = document.getElementById('payloadOut');
  const digestOut = document.getElementById('digestOut');
  const statusOut = document.getElementById('sealStatus');
  const approveBtn = document.getElementById('approveBtn')                            ;
  const cancelBtn = document.getElementById('cancelBtn')                            ;

  if (!payloadOut || !digestOut || !statusOut || !approveBtn || !cancelBtn) return;

  let verifiedDigest                = null;
  approveBtn.disabled = true;

  cancelBtn.addEventListener('click', () => {
    if (tauri) {
      void tauri.invoke('approve_answer', { approved: false, digestSha256: null });
    }
  });

  approveBtn.addEventListener('click', () => {
    if (tauri && verifiedDigest) {
      approveBtn.disabled = true;
      void tauri.invoke('approve_answer', { approved: true, digestSha256: verifiedDigest });
    }
  });

  if (!tauri) {
    statusOut.textContent = 'Tauri runtime unavailable in browser preview.';
    return;
  }

  try {
    const envelope = await tauri.invoke                  ('approve_ready');
    const check = await verifyApprovalEnvelope(envelope);
    payloadOut.textContent = check.payload || '(empty payload)';
    digestOut.textContent = check.computedSha256 || check.expectedSha256 || '(invalid)';
    if (!check.ok) {
      statusOut.textContent = check.reason ?? 'Digest verification failed.';
      return;
    }
    verifiedDigest = check.computedSha256;
    statusOut.textContent = 'SHA-256 digest verified locally. Ready for Wax Seal approval.';
    approveBtn.disabled = false;
  } catch (err) {
    statusOut.textContent = err instanceof Error ? err.message : String(err);
  }
}

if (typeof document !== 'undefined') {
  globalThis.addEventListener('DOMContentLoaded', () => {
    void initApproveWindow();
  });
}


//# sourceURL=/Users/coloradostartups/.gemini/antigravity/worktrees/32611f0e-ee1b-4498-8185-aa1e96f8caf2/subagent-Guildalf-S6a-Linux-Tauri-Builder-worktree-builder-6d46a956-guildalf-app-launch-2/desktop-linux/src/approve.ts