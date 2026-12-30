// SPDX-License-Identifier: Apache-2.0
// Standalone browser enhancement bundle served from GET /app.js under strict CSP (script-src 'self').
// Uses strict DOM element builders and textContent only (zero innerHTML, zero eval, zero inline handlers).

import { getClient, renderClientRecipe } from '@colorado-startups/character-kit/registry';
import { ALLOWED_AI_CLIENTS } from './domain.ts';

const MCP_URL_PLACEHOLDER = 'https://mcp-url-placeholder.invalid/mcp';

function resolveKitClientForGuildalfId(clientId: string) {
  if (clientId === 'copilot_cli') {
    return getClient('github-copilot');
  }
  const dashed = clientId.replaceAll('_', '-');
  const compact = clientId.replaceAll('_', '');
  const firstPart = clientId.split('_')[0];
  return getClient(clientId) || getClient(dashed) || getClient(compact) || getClient(firstPart);
}

const MCP_SNIPPET_TEMPLATES: Record<string, string> = Object.fromEntries(
  ALLOWED_AI_CLIENTS.map((clientId) => {
    const kitClient = resolveKitClientForGuildalfId(clientId);
    const snippet = kitClient
      ? renderClientRecipe(kitClient, {
          slug: 'guildalf',
          name: 'Guildalf',
          mcpUrl: MCP_URL_PLACEHOLDER,
        }).remoteConfig
      : JSON.stringify({ mcpServers: { guildalf: { url: MCP_URL_PLACEHOLDER } } }, null, 2);
    return [clientId, snippet];
  })
);

export const APP_JS = `'use strict';
(function () {
  function formatLevelLabel(code) {
    return String(code || '').replace(/^L([0-5])$/i, 'Level $1');
  }

  function readMeta(name) {
    var el = document.querySelector('meta[name="' + name + '"]');
    return el ? (el.getAttribute('content') || '') : '';
  }

  function readCsrfToken() {
    var metaToken = readMeta('guildalf-csrf');
    if (metaToken) return metaToken;
    var match = document.cookie.match(/(?:^|;\\s*)guildalf_csrf=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : 'same-origin';
  }

  function isSignedIn() {
    return readMeta('guildalf-auth') === 'signed-in';
  }

  function formatTrackLabel(track) {
    if (track === 'capital_led') return 'Capital-Led';
    if (track === 'revenue_led') return 'Revenue-Led';
    return 'Exploring';
  }

  function formatRegionLabel(regionId) {
    var names = {
      'photon-mountain': 'Photon Mountain',
      'fluxon-ridge': 'Fluxon Ridge',
      'plasma-prairie': 'Plasma Prairie',
      'neuron-basin': 'Neuron Basin',
      'graviton-upland': 'Graviton Upland',
      'therma-mesa': 'Therma Mesa',
      'zeolite-plateau': 'Zeolite Plateau'
    };
    return names[regionId] || regionId;
  }

  function setStatus(el, text, isError) {
    if (!el) return;
    el.textContent = text || '';
    el.classList.remove('form-status--error', 'form-status--ok');
    if (text) {
      el.classList.add(isError ? 'form-status--error' : 'form-status--ok');
    }
  }

  function clearEl(el) {
    if (!el) return;
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function makeEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function formatApiError(data, status) {
    var code = data && typeof data.error === 'string' ? data.error : '';
    var map = {
      unauthorized: 'Please sign in first to perform this action.',
      csrf_origin_mismatch: 'Same-origin verification failed. Reload and try again.',
      self_award_blocked: 'You cannot send peer kudos or welcomes to yourself.',
      daily_giver_cap_reached: 'Daily peer kudos cap reached (max 3 per day).',
      weekly_pair_cap_reached: 'You already sent peer kudos to this builder within the last 7 days.',
      already_welcomed_member: 'You have already welcomed this builder.',
      daily_welcome_cap_reached: 'Daily newcomer welcome cap reached (max 10 per day).',
      adventure_contribution_cap_reached: 'Personal contribution cap reached for this adventure.',
      adventure_already_completed: 'You already completed this onboarding quest.',
      adventure_not_active: 'This adventure is no longer active.',
      topic_already_accepted: 'This thread already has an accepted solution.',
      forbidden_accept_reply: 'Only the thread author or steward can accept a solution.',
      self_accept_blocked: 'You cannot accept your own reply as the solution.',
      receiver_opted_out: 'This member opted out of public Sparks awards.',
      demo_mode_disabled: 'Demo sign-in is disabled in this environment.'
    };
    if (code && map[code]) return map[code];
    if (code) return 'Request failed: ' + code.replace(/_/g, ' ');
    return 'Request failed (HTTP ' + status + ').';
  }

  async function apiRequest(path, method, payload) {
    var target = new URL(path, window.location.origin);
    if (target.origin !== window.location.origin) {
      throw new Error('Cross-origin requests are blocked.');
    }
    var headers = {
      accept: 'application/json',
      'x-guildalf-csrf': readCsrfToken()
    };
    var init = {
      method: method || 'GET',
      credentials: 'same-origin',
      headers: headers
    };
    if (payload !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(payload);
    }
    var res = await fetch(target.pathname + target.search, init);
    var data = null;
    try {
      data = await res.json();
    } catch (_err) {
      data = null;
    }
    if (!res.ok) {
      throw new Error(formatApiError(data, res.status));
    }
    return data;
  }

  function bindAuthActions() {
    document.querySelectorAll('form[data-js-action="demo-login"]').forEach(function (form) {
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var btn = form.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        try {
          await apiRequest('/auth/demo', 'POST', {});
          window.location.reload();
        } catch (err) {
          if (btn) btn.disabled = false;
          setStatus(document.getElementById('hud-status'), err.message, true);
        }
      });
    });

    document.querySelectorAll('form[data-js-action="logout"]').forEach(function (form) {
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var btn = form.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        try {
          await apiRequest('/auth/logout', 'POST', {});
          window.location.reload();
        } catch (err) {
          if (btn) btn.disabled = false;
          setStatus(document.getElementById('hud-status'), err.message, true);
        }
      });
    });

    document.querySelectorAll('[data-js-action="toggle-hud"]').forEach(function (btn) {
      btn.addEventListener('click', async function (e) {
        var nextHidden = btn.getAttribute('data-hud-next') === 'off';
        if (!isSignedIn()) {
          var guestUrl = new URL(window.location.href);
          guestUrl.searchParams.set('hud', nextHidden ? 'off' : 'on');
          var guestHref = guestUrl.pathname + guestUrl.search;
          btn.setAttribute('href', guestHref);
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          window.location.assign(guestHref);
          return;
        }
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        btn.setAttribute('aria-busy', 'true');
        try {
          await apiRequest('/api/me', 'POST', { hud_hidden: nextHidden });
          var url = new URL(window.location.href);
          url.searchParams.delete('hud');
          window.location.assign(url.pathname + url.search);
        } catch (err) {
          btn.removeAttribute('aria-busy');
          setStatus(document.getElementById('hud-status'), err.message, true);
        }
      });
    });
  }

  function bindHallTabs() {
    var nav = document.querySelector('[data-js-hall-tabs]');
    var grid = document.getElementById('halls-grid');
    if (!nav || !grid) return;

    nav.addEventListener('click', function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var link = e.target.closest('a[data-hall-tab]');
      if (!link) return;
      e.preventDefault();
      var selected = link.getAttribute('data-hall-tab') || 'all';
      nav.querySelectorAll('a[data-hall-tab]').forEach(function (tab) {
        tab.setAttribute('aria-current', tab.getAttribute('data-hall-tab') === selected ? 'true' : 'false');
      });
      grid.querySelectorAll('[data-hall-category]').forEach(function (card) {
        var cat = card.getAttribute('data-hall-category');
        var visible = selected === 'all' || cat === selected;
        card.hidden = !visible;
      });
      var url = new URL(window.location.href);
      url.searchParams.set('tab', selected);
      window.history.replaceState(null, '', url.pathname + url.search);
    });
  }

  function buildTopicCard(topic) {
    var article = makeEl('article', 'card');
    var meta = makeEl('div', 'card__meta');
    if (topic.pinned) {
      meta.appendChild(makeEl('span', 'pill pill--light', 'Pinned'));
    }
    if (topic.authorIsAiAgent) {
      meta.appendChild(makeEl('span', 'pill pill--ai', 'Hero Agent (AI) Disclosure'));
    }
    meta.appendChild(makeEl('span', '', topic.authorDisplayName || topic.authorHandle));
    meta.appendChild(makeEl('span', '', String(topic.replyCount || 0) + ' replies'));
    article.appendChild(meta);

    var h3 = makeEl('h3', '');
    var link = makeEl('a', '', topic.title);
    link.setAttribute('href', '/topics/' + encodeURIComponent(String(topic.id)));
    h3.appendChild(link);
    article.appendChild(h3);

    var bodyText = String(topic.body || '');
    var preview = bodyText.length > 240 ? bodyText.slice(0, 240) + '...' : bodyText;
    article.appendChild(makeEl('p', '', preview));
    return article;
  }

  function bindTopicComposer() {
    var form = document.querySelector('form[data-js-form="create-topic"]');
    if (!form) return;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var statusEl = form.querySelector('.form-status');
      var btn = form.querySelector('button[type="submit"]');
      var hallSlug = form.getAttribute('data-hall-slug') || '';
      var hallSelect = form.querySelector('select[name="hall_slug"]');
      if (hallSelect && hallSelect.value) hallSlug = hallSelect.value;
      var titleInput = form.querySelector('input[name="title"]');
      var bodyInput = form.querySelector('textarea[name="body"]');
      var title = titleInput ? titleInput.value.trim() : '';
      var body = bodyInput ? bodyInput.value.trim() : '';

      if (!title || !body) {
        setStatus(statusEl, 'Please enter both a title and thread details.', true);
        return;
      }

      if (btn) btn.disabled = true;
      setStatus(statusEl, 'Publishing thread...', false);
      try {
        var data = await apiRequest('/api/topics', 'POST', {
          hall_slug: hallSlug,
          title: title,
          body: body
        });
        var grid = document.getElementById('hall-topics-grid');
        var emptyCallout = document.getElementById('hall-empty-callout');
        if (emptyCallout) emptyCallout.remove();
        if (!grid) {
          var main = document.querySelector('main');
          grid = makeEl('div', 'grid');
          grid.id = 'hall-topics-grid';
          if (main) main.appendChild(grid);
        }
        if (grid && data && data.topic) {
          grid.insertBefore(buildTopicCard(data.topic), grid.firstChild);
        }
        var heading = document.getElementById('hall-threads-heading');
        if (heading && grid) {
          heading.textContent = 'Threads (' + grid.querySelectorAll('article.card').length + ')';
        }
        if (titleInput) titleInput.value = '';
        if (bodyInput) bodyInput.value = '';
        setStatus(statusEl, 'Thread published.', false);
      } catch (err) {
        setStatus(statusEl, err.message, true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  function buildReplyCard(reply, topicMeta) {
    var article = makeEl('article', 'card card--reply');
    article.setAttribute('data-reply-id', String(reply.id));

    var meta = makeEl('div', 'card__meta');
    if (reply.isAccepted) {
      meta.appendChild(makeEl('span', 'pill pill--gold', 'Accepted Solution (+15 Sparks)'));
    }
    if (reply.authorIsAiAgent) {
      meta.appendChild(makeEl('span', 'pill pill--ai', 'Hero Agent (AI) Disclosure'));
    }
    meta.appendChild(makeEl('strong', '', reply.authorDisplayName || reply.authorHandle));
    meta.appendChild(makeEl('span', '', reply.createdAt || 'just now'));
    article.appendChild(meta);

    article.appendChild(makeEl('p', 'reply-body', reply.body));

    var viewerHandle = readMeta('guildalf-handle');
    if (viewerHandle && reply.authorHandle && reply.authorHandle !== viewerHandle) {
      var actions = makeEl('div', 'card__actions');
      var kudosBtn = makeEl('button', 'btn btn--secondary btn--sm', 'Send Peer Kudos (+10 Sparks)');
      kudosBtn.type = 'button';
      kudosBtn.setAttribute('data-js-kudos', 'true');
      kudosBtn.setAttribute('data-receiver-handle', reply.authorHandle);
      kudosBtn.setAttribute('data-topic-id', String(topicMeta.topicId));
      actions.appendChild(kudosBtn);

      if (
        !topicMeta.hasAccepted &&
        (viewerHandle === topicMeta.topicAuthor || viewerHandle === 'guildalf-steward') &&
        reply.authorHandle !== topicMeta.topicAuthor
      ) {
        var acceptBtn = makeEl('button', 'btn btn--sm', 'Accept Solution (+15 Sparks)');
        acceptBtn.type = 'button';
        acceptBtn.setAttribute('data-js-accept-reply', String(reply.id));
        actions.appendChild(acceptBtn);
      }

      article.appendChild(actions);
      var rowStatus = makeEl('p', 'form-status');
      rowStatus.setAttribute('role', 'status');
      rowStatus.setAttribute('aria-live', 'polite');
      article.appendChild(rowStatus);
    }

    return article;
  }

  function bindTopicDetailActions() {
    var replyForm = document.querySelector('form[data-js-form="create-reply"]');
    if (replyForm) {
      replyForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        var statusEl = replyForm.querySelector('.form-status');
        var btn = replyForm.querySelector('button[type="submit"]');
        var topicId = Number.parseInt(replyForm.getAttribute('data-topic-id') || '0', 10);
        var topicAuthor = replyForm.getAttribute('data-topic-author') || '';
        var hasAccepted = replyForm.getAttribute('data-has-accepted') === 'true';
        var bodyInput = replyForm.querySelector('textarea[name="body"]');
        var body = bodyInput ? bodyInput.value.trim() : '';

        if (!body) {
          setStatus(statusEl, 'Please write a reply before posting.', true);
          return;
        }

        if (btn) btn.disabled = true;
        setStatus(statusEl, 'Posting reply...', false);
        try {
          var data = await apiRequest('/api/topics/' + topicId + '/replies', 'POST', { body: body });
          var list = document.getElementById('topic-replies-list');
          var emptyNote = document.getElementById('replies-empty-note');
          if (emptyNote) emptyNote.remove();
          if (list && data && data.reply) {
            list.appendChild(buildReplyCard(data.reply, {
              topicId: topicId,
              topicAuthor: topicAuthor,
              hasAccepted: hasAccepted
            }));
            var heading = document.getElementById('replies-count-heading');
            if (heading) {
              heading.textContent = 'Replies (' + list.querySelectorAll('article.card').length + ')';
            }
          }
          if (bodyInput) bodyInput.value = '';
          setStatus(statusEl, 'Reply posted.', false);
        } catch (err) {
          setStatus(statusEl, err.message, true);
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    }

    document.addEventListener('click', async function (e) {
      var acceptBtn = e.target.closest('button[data-js-accept-reply]');
      if (acceptBtn) {
        var replyId = acceptBtn.getAttribute('data-js-accept-reply');
        var card = acceptBtn.closest('article.card');
        var statusEl = card ? card.querySelector('.form-status') : null;
        acceptBtn.disabled = true;
        try {
          var res = await apiRequest('/api/replies/' + encodeURIComponent(replyId) + '/accept', 'POST', {});
          var meta = card ? card.querySelector('.card__meta') : null;
          if (meta) {
            var label = 'Accepted Solution (+15 Sparks)';
            if (res && res.mentor_boost && res.mentor_boost.applied) {
              label = 'Accepted Solution (+' + res.mentor_boost.total_points + ' Sparks, 1.5x Mentor Boost)';
            }
            meta.insertBefore(makeEl('span', 'pill pill--gold', label), meta.firstChild);
          }
          document.querySelectorAll('button[data-js-accept-reply]').forEach(function (b) {
            b.remove();
          });
          setStatus(statusEl, 'Solution accepted.', false);
        } catch (err) {
          acceptBtn.disabled = false;
          setStatus(statusEl, err.message, true);
        }
        return;
      }

      var kudosBtn = e.target.closest('button[data-js-kudos]');
      if (kudosBtn) {
        var receiver = kudosBtn.getAttribute('data-receiver-handle') || '';
        var topicIdRaw = kudosBtn.getAttribute('data-topic-id');
        var kudosCard = kudosBtn.closest('article.card, section.hero');
        var kudosStatus = kudosCard ? kudosCard.querySelector('.form-status') : null;
        kudosBtn.disabled = true;
        var payload = { receiver_handle: receiver };
        if (topicIdRaw && /^\\d+$/.test(topicIdRaw)) {
          payload.topic_id = Number.parseInt(topicIdRaw, 10);
        }
        try {
          var kudosRes = await apiRequest('/api/kudos', 'POST', payload);
          kudosBtn.textContent = 'Kudos Sent (+' + (kudosRes.points || 10) + ' Sparks)';
          setStatus(kudosStatus, 'Peer Kudos delivered to ' + receiver + '.', false);
        } catch (err) {
          kudosBtn.disabled = false;
          setStatus(kudosStatus, err.message, true);
        }
        return;
      }

      var welcomeBtn = e.target.closest('button[data-js-welcome]');
      if (welcomeBtn) {
        var newcomer = welcomeBtn.getAttribute('data-js-welcome') || '';
        var welcomeCard = welcomeBtn.closest('article.card, section.hero');
        var welcomeStatus = welcomeCard ? welcomeCard.querySelector('.form-status') : null;
        welcomeBtn.disabled = true;
        try {
          var wRes = await apiRequest('/api/welcome', 'POST', { newcomer_handle: newcomer });
          welcomeBtn.textContent = 'Welcomed (+' + (wRes.points || 5) + ' Sparks)';
          setStatus(welcomeStatus, 'Welcome Spark recorded for ' + newcomer + '.', false);
        } catch (err) {
          welcomeBtn.disabled = false;
          setStatus(welcomeStatus, err.message, true);
        }
        return;
      }

      var flagToggle = e.target.closest('button[data-js-flag-toggle]');
      if (flagToggle) {
        var targetId = flagToggle.getAttribute('data-js-flag-toggle');
        var flagForm = document.getElementById(targetId);
        if (flagForm) {
          flagForm.hidden = !flagForm.hidden;
        }
      }
    });

    document.querySelectorAll('form[data-js-form="flag-content"]').forEach(function (form) {
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var statusEl = form.querySelector('.form-status');
        var btn = form.querySelector('button[type="submit"]');
        var targetType = form.getAttribute('data-target-type') || 'topic';
        var targetId = Number.parseInt(form.getAttribute('data-target-id') || '0', 10);
        var reasonInput = form.querySelector('input[name="reason"]');
        var reason = reasonInput ? reasonInput.value.trim() : '';
        if (!reason) {
          setStatus(statusEl, 'Please enter a brief moderation reason.', true);
          return;
        }
        if (btn) btn.disabled = true;
        try {
          await apiRequest('/api/flags', 'POST', {
            target_type: targetType,
            target_id: targetId,
            reason: reason
          });
          if (reasonInput) reasonInput.value = '';
          setStatus(statusEl, 'Report submitted for steward review.', false);
        } catch (err) {
          setStatus(statusEl, err.message, true);
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    });
  }

  function renderLeaderboardRows(tbody, members) {
    clearEl(tbody);
    if (!members || members.length === 0) {
      var emptyTr = makeEl('tr', '');
      var emptyTd = makeEl('td', '', 'No opted-in member scores recorded for this segment and window yet.');
      emptyTd.setAttribute('colspan', '9');
      emptyTr.appendChild(emptyTd);
      tbody.appendChild(emptyTr);
      return;
    }

    members.forEach(function (m, idx) {
      var tr = makeEl('tr', '');
      tr.appendChild(makeEl('td', '', '#' + String(idx + 1)));

      var nameTd = makeEl('td', '');
      nameTd.appendChild(document.createTextNode(String(m.displayName || m.handle)));
      if (m.isAiAgent) {
        nameTd.appendChild(document.createTextNode(' '));
        nameTd.appendChild(makeEl('span', 'pill pill--ai', 'Hero Agent (AI)'));
      }
      tr.appendChild(nameTd);

      tr.appendChild(makeEl('td', '', formatLevelLabel(m.tierCode) + ' ' + String(m.tierName)));
      tr.appendChild(makeEl('td', '', formatTrackLabel(m.track)));
      tr.appendChild(makeEl('td', '', String(m.homeRegion)));

      var windowVal = m.windowSparks !== undefined ? m.windowSparks : m.sparks30d;
      var segmentVal = m.segmentSparks !== undefined ? m.segmentSparks : windowVal;
      var segTd = makeEl('td', '');
      segTd.appendChild(makeEl('strong', '', String(segmentVal)));
      tr.appendChild(segTd);

      tr.appendChild(makeEl('td', '', String(windowVal || 0)));
      tr.appendChild(makeEl('td', '', String(m.sparks90d || 0)));
      tr.appendChild(makeEl('td', '', String(m.renown || 0)));
      tbody.appendChild(tr);
    });
  }

  function bindLeaderboard() {
    var root = document.querySelector('[data-js-leaderboard]');
    if (!root) return;
    var tbody = document.getElementById('leaderboard-tbody');
    var statusEl = document.getElementById('leaderboard-status');
    var activeSegment = root.getAttribute('data-active-segment') || 'overall';
    var activeWindow = Number.parseInt(root.getAttribute('data-active-window') || '30', 10) || 30;

    async function refreshLeaderboard(seg, win) {
      setStatus(statusEl, 'Loading standings...', false);
      try {
        var data = await apiRequest(
          '/api/leaderboard?segment=' + encodeURIComponent(seg) + '&window=' + encodeURIComponent(String(win)) + '&limit=50',
          'GET'
        );
        activeSegment = data.segment || seg;
        activeWindow = data.window_days || win;
        root.setAttribute('data-active-segment', activeSegment);
        root.setAttribute('data-active-window', String(activeWindow));

        root.querySelectorAll('a[data-lb-segment]').forEach(function (a) {
          a.setAttribute('aria-current', a.getAttribute('data-lb-segment') === activeSegment ? 'true' : 'false');
        });
        root.querySelectorAll('a[data-lb-window]').forEach(function (a) {
          a.setAttribute('aria-current', Number(a.getAttribute('data-lb-window')) === activeWindow ? 'true' : 'false');
        });

        var segHead = document.getElementById('lb-segment-col');
        if (segHead) {
          segHead.textContent =
            activeSegment === 'mentors'
              ? 'Mentor Sparks (' + String(activeWindow) + 'd)'
              : activeSegment === 'builders'
                ? 'PR Sparks (' + String(activeWindow) + 'd)'
                : 'Rank Sparks (' + String(activeWindow) + 'd)';
        }
        var windowHead = document.getElementById('lb-window-col');
        if (windowHead) windowHead.textContent = 'All ' + String(activeWindow) + 'd';

        if (tbody) renderLeaderboardRows(tbody, data.members || []);
        var url = new URL(window.location.href);
        url.searchParams.set('segment', activeSegment);
        url.searchParams.set('window', String(activeWindow));
        window.history.replaceState(null, '', url.pathname + url.search);
        setStatus(statusEl, '', false);
      } catch (err) {
        setStatus(statusEl, err.message, true);
      }
    }

    root.addEventListener('click', function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var segLink = e.target.closest('a[data-lb-segment]');
      if (segLink) {
        e.preventDefault();
        refreshLeaderboard(segLink.getAttribute('data-lb-segment') || 'overall', activeWindow);
        return;
      }
      var winLink = e.target.closest('a[data-lb-window]');
      if (winLink) {
        e.preventDefault();
        refreshLeaderboard(activeSegment, Number(winLink.getAttribute('data-lb-window') || '30'));
      }
    });
  }

  function applyTrophyUpdate(data) {
    if (!data) return;
    var renownEl = document.getElementById('trophy-renown-kpi');
    var earnedEl = document.getElementById('trophy-earned-kpi');
    var streakEl = document.getElementById('trophy-streak-kpi');
    var shieldEl = document.getElementById('trophy-shield-kpi');
    var hudRenown = document.getElementById('hud-renown');
    var hudStreak = document.getElementById('hud-streak');
    var hudShield = document.getElementById('hud-shield');

    var renown = data.total_renown !== undefined ? data.total_renown : 0;
    if (renownEl) renownEl.textContent = String(renown);
    if (hudRenown) hudRenown.textContent = 'Renown: ' + String(renown);

    if (Array.isArray(data.earned_badges) && earnedEl) {
      earnedEl.textContent = String(data.earned_badges.length) + ' / 8';
    }

    var streakObj = data.streak || data;
    if (streakObj && streakObj.current_streak !== undefined) {
      if (streakEl) streakEl.textContent = String(streakObj.current_streak) + 'w';
      if (hudStreak) hudStreak.textContent = 'Streak: ' + String(streakObj.current_streak) + 'w';
    }
    if (streakObj && streakObj.grace_shield_available !== undefined) {
      var shieldText = streakObj.grace_shield_available ? 'Ready' : 'Used (30d cooldown)';
      if (shieldEl) shieldEl.textContent = shieldText;
      if (hudShield) {
        hudShield.textContent = streakObj.grace_shield_available ? 'Grace Shield: Ready' : 'Grace Shield: Used';
      }
    }

    var unlockedList = Array.isArray(data.earned_badges)
      ? data.earned_badges
      : (Array.isArray(data.newly_unlocked) ? data.newly_unlocked : []);
    unlockedList.forEach(function (b) {
      var cards = document.querySelectorAll('[data-trophy-slug]');
      var card = null;
      cards.forEach(function (c) {
        if (c.getAttribute('data-trophy-slug') === b.slug) card = c;
      });
      if (!card) return;
      card.classList.add('trophy--earned');
      var badgePill = card.querySelector('[data-trophy-state]');
      if (badgePill) {
        badgePill.className = 'pill pill--gold';
        badgePill.textContent = 'Earned';
      }
    });
  }

  function bindTrophyActions() {
    var statusEl = document.getElementById('trophy-action-status');
    var checkinBtn = document.querySelector('button[data-js-action="streak-checkin"]');
    if (checkinBtn) {
      checkinBtn.addEventListener('click', async function () {
        checkinBtn.disabled = true;
        setStatus(statusEl, 'Recording weekly streak check-in...', false);
        try {
          var data = await apiRequest('/api/streak/checkin', 'POST', {});
          applyTrophyUpdate(data);
          var msg = 'Checked in for ' + String(data.iso_week || 'this week') + '. Current streak: ' + String(data.current_streak || 0) + 'w.';
          if (data.shield_applied) msg += ' Grace Shield bridged your prior week gap.';
          if (Array.isArray(data.newly_unlocked) && data.newly_unlocked.length > 0) {
            msg += ' Unlocked: ' + data.newly_unlocked.map(function (b) { return b.name; }).join(', ') + '.';
          }
          setStatus(statusEl, msg, false);
        } catch (err) {
          setStatus(statusEl, err.message, true);
        } finally {
          checkinBtn.disabled = false;
        }
      });
    }

    var evalBtn = document.querySelector('button[data-js-action="evaluate-trophies"]');
    if (evalBtn) {
      evalBtn.addEventListener('click', async function () {
        evalBtn.disabled = true;
        setStatus(statusEl, 'Evaluating trophy progress...', false);
        try {
          var data = await apiRequest('/api/trophies/evaluate', 'POST', {});
          applyTrophyUpdate(data);
          var msg = 'Trophy shelf synced. Total Renown: ' + String(data.total_renown || 0) + '.';
          if (Array.isArray(data.newly_unlocked) && data.newly_unlocked.length > 0) {
            msg += ' Newly unlocked: ' + data.newly_unlocked.map(function (b) { return b.name; }).join(', ') + '!';
          }
          setStatus(statusEl, msg, false);
        } catch (err) {
          setStatus(statusEl, err.message, true);
        } finally {
          evalBtn.disabled = false;
        }
      });
    }
  }

  function bindAdventures() {
    document.querySelectorAll('form[data-js-form="contribute-adventure"]').forEach(function (form) {
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var slug = form.getAttribute('data-adventure-slug') || '';
        var card = form.closest('article.card');
        var statusEl = form.querySelector('.form-status');
        var btn = form.querySelector('button[type="submit"]');
        var noteInput = form.querySelector('input[name="note"]');
        var note = noteInput ? noteInput.value.trim() : '';

        if (btn) btn.disabled = true;
        setStatus(statusEl, 'Recording contribution...', false);
        try {
          var payload = { delta: 1 };
          if (note) payload.note = note;
          var res = await apiRequest('/api/adventures/' + encodeURIComponent(slug) + '/contribute', 'POST', payload);
          if (card && res && res.adventure) {
            var adv = res.adventure;
            var bar = card.querySelector('progress.progress-bar');
            if (bar) {
              bar.max = adv.targetValue;
              bar.value = adv.currentValue;
            }
            var pctLabel = card.querySelector('[data-adv-progress-label]');
            if (pctLabel) {
              pctLabel.textContent = String(adv.currentValue) + ' / ' + String(adv.targetValue) + ' (' + String(adv.progressPct) + '%)';
            }
            var statusPill = card.querySelector('[data-adv-status]');
            if (statusPill) {
              statusPill.textContent = adv.status;
              if (adv.status === 'completed') {
                statusPill.className = 'pill pill--gold';
              }
            }
          }
          if (noteInput) noteInput.value = '';
          var msg = 'Contribution recorded.';
          if (res.completed_now) {
            msg = 'Completed! Earned +' + String(res.award ? res.award.points : 0) + ' Sparks.';
          }
          if (Array.isArray(res.unlocked_badges) && res.unlocked_badges.length > 0) {
            msg += ' Unlocked: ' + res.unlocked_badges.map(function (b) { return b.name; }).join(', ') + '.';
          }
          setStatus(statusEl, msg, false);
        } catch (err) {
          setStatus(statusEl, err.message, true);
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    });
  }

  function renderSearchResults(container, data) {
    clearEl(container);
    var results = data && Array.isArray(data.results) ? data.results : [];
    if (results.length === 0) {
      var empty = makeEl('div', 'callout');
      empty.appendChild(makeEl('p', '', data && data.query ? 'No matching threads found for "' + data.query + '".' : 'Enter keywords above to search Guildalf threads via FTS5.'));
      container.appendChild(empty);
      return;
    }

    var grid = makeEl('div', 'grid');
    results.forEach(function (item) {
      var card = makeEl('article', 'card');
      var meta = makeEl('div', 'card__meta');
      meta.appendChild(makeEl('span', 'pill pill--light', item.hallTitle || item.hallSlug));
      if (item.authorIsAiAgent) {
        meta.appendChild(makeEl('span', 'pill pill--ai', 'Hero Agent (AI) Disclosure'));
      }
      meta.appendChild(makeEl('span', '', 'by ' + String(item.authorDisplayName || item.authorHandle)));
      card.appendChild(meta);

      var h3 = makeEl('h3', '');
      var a = makeEl('a', '', item.title);
      a.setAttribute('href', '/topics/' + encodeURIComponent(String(item.id)));
      h3.appendChild(a);
      card.appendChild(h3);

      var snippet = String(item.body || '');
      card.appendChild(makeEl('p', '', snippet.length > 180 ? snippet.slice(0, 180) + '...' : snippet));
      grid.appendChild(card);
    });
    container.appendChild(grid);
  }

  function bindSearch() {
    var form = document.querySelector('form[data-js-form="search"]');
    var input = document.getElementById('search-input');
    var list = document.getElementById('search-results-list');
    var heading = document.getElementById('search-results-heading');
    if (!form || !input || !list) return;

    var timer = null;
    async function runSearch(query) {
      var trimmed = query.trim();
      var url = new URL(window.location.href);
      if (trimmed) {
        url.searchParams.set('q', trimmed);
      } else {
        url.searchParams.delete('q');
      }
      window.history.replaceState(null, '', url.pathname + url.search);

      if (!trimmed) {
        if (heading) heading.textContent = 'Search Results';
        renderSearchResults(list, { query: '', results: [] });
        return;
      }

      try {
        var data = await apiRequest('/api/search?q=' + encodeURIComponent(trimmed) + '&limit=20', 'GET');
        if (heading) {
          heading.textContent = 'Search Results (' + String((data.results || []).length) + ')';
        }
        renderSearchResults(list, data);
      } catch (err) {
        clearEl(list);
        list.appendChild(makeEl('p', 'form-status form-status--error', err.message));
      }
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (timer) window.clearTimeout(timer);
      runSearch(input.value);
    });

    input.addEventListener('input', function () {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        runSearch(input.value);
      }, 220);
    });
  }

  function bindProfileForm() {
    var form = document.querySelector('form[data-js-form="update-profile"]');
    if (!form) return;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var statusEl = form.querySelector('.form-status');
      var btn = form.querySelector('button[type="submit"]');
      var payload = {};

      var nameEl = form.querySelector('input[name="display_name"]');
      if (nameEl && nameEl.value.trim()) payload.display_name = nameEl.value.trim();

      var regionEl = form.querySelector('select[name="home_region"]');
      if (regionEl && regionEl.value) payload.home_region = regionEl.value;

      var revEl = form.querySelector('input[name="annual_revenue_usd"]');
      var capEl = form.querySelector('input[name="total_capital_usd"]');
      var hasRev = Boolean(revEl && revEl.value.trim() !== '');
      var hasCap = Boolean(capEl && capEl.value.trim() !== '');
      if (hasRev !== hasCap) {
        setStatus(
          statusEl,
          'To recalibrate your Level 0 to Level 5 stage, enter both revenue and capital (enter 0 if none), or leave both blank.',
          true
        );
        return;
      }
      if (hasRev && hasCap) {
        var revNum = Number(revEl.value);
        var capNum = Number(capEl.value);
        if (!Number.isFinite(revNum) || revNum < 0) {
          setStatus(statusEl, 'Annual revenue must be a non-negative number.', true);
          return;
        }
        if (!Number.isFinite(capNum) || capNum < 0) {
          setStatus(statusEl, 'Total capital must be a non-negative number.', true);
          return;
        }
        payload.annual_revenue_usd = revNum;
        payload.total_capital_usd = capNum;
      }

      var hudEl = form.querySelector('input[name="hud_hidden"]');
      if (hudEl) payload.hud_hidden = Boolean(hudEl.checked);

      var optOutEl = form.querySelector('input[name="sparks_opt_out"]');
      if (optOutEl) payload.sparks_opt_out = Boolean(optOutEl.checked);

      if (btn) btn.disabled = true;
      setStatus(statusEl, 'Saving profile...', false);
      try {
        var res = await apiRequest('/api/me', 'POST', payload);
        if (res && res.member) {
          var m = res.member;
          var hudTier = document.getElementById('hud-tier');
          var hudTrack = document.getElementById('hud-track');
          var hudRegion = document.getElementById('hud-region');
          if (hudTier) hudTier.textContent = formatLevelLabel(m.tierCode) + ' ' + m.tierName;
          if (hudTrack) hudTrack.textContent = formatTrackLabel(m.track) + ' Track';
          if (hudRegion) hudRegion.textContent = 'Region: ' + formatRegionLabel(m.homeRegion);
          setStatus(
            statusEl,
            'Saved as ' + formatLevelLabel(m.tierCode) + ' ' + m.tierName + ' (' + formatTrackLabel(m.track) + '). Dollar metrics stay private.',
            false
          );
        }
      } catch (err) {
        setStatus(statusEl, err.message, true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  var MCP_URL_PLACEHOLDER = ${JSON.stringify(MCP_URL_PLACEHOLDER)};
  var MCP_SNIPPET_TEMPLATES = ${JSON.stringify(MCP_SNIPPET_TEMPLATES)};

  function buildMcpSnippet(clientId, mcpUrl) {
    var tpl = MCP_SNIPPET_TEMPLATES[clientId] || MCP_SNIPPET_TEMPLATES[${JSON.stringify(ALLOWED_AI_CLIENTS[0])}] || '';
    return tpl.split(MCP_URL_PLACEHOLDER).join(mcpUrl);
  }

  function bindMcpHelper() {
    var helper = document.querySelector('[data-js-mcp-helper]');
    if (!helper) return;
    var mcpUrl = helper.getAttribute('data-mcp-url') || (window.location.origin + '/mcp');
    var snippetEl = document.getElementById('mcp-config-snippet');
    var copyBtn = document.querySelector('button[data-js-action="copy-mcp-config"]');
    var copyStatus = document.getElementById('mcp-copy-status');
    var probeBtn = document.querySelector('button[data-js-action="probe-mcp"]');
    var probeOut = document.getElementById('mcp-probe-output');

    helper.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-js-mcp-client]');
      if (!btn) return;
      var clientId = btn.getAttribute('data-js-mcp-client') || ${JSON.stringify(ALLOWED_AI_CLIENTS[0])};
      helper.querySelectorAll('button[data-js-mcp-client]').forEach(function (b) {
        b.setAttribute('aria-current', b === btn ? 'true' : 'false');
      });
      if (snippetEl) {
        snippetEl.textContent = buildMcpSnippet(clientId, mcpUrl);
      }
      setStatus(copyStatus, '', false);
    });

    if (copyBtn && snippetEl) {
      copyBtn.addEventListener('click', async function () {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(snippetEl.textContent || '');
            setStatus(copyStatus, 'Config copied to clipboard.', false);
          } else {
            setStatus(copyStatus, 'Copy the snippet above manually.', false);
          }
        } catch (_err) {
          setStatus(copyStatus, 'Clipboard unavailable; select and copy the snippet.', true);
        }
      });
    }

    if (probeBtn && probeOut) {
      probeBtn.addEventListener('click', async function () {
        probeBtn.disabled = true;
        probeOut.textContent = 'Querying POST /mcp (tools/list)...';
        try {
          var data = await apiRequest('/mcp', 'POST', {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/list'
          });
          probeOut.textContent = JSON.stringify(data, null, 2);
        } catch (err) {
          probeOut.textContent = 'Probe error: ' + err.message;
        } finally {
          probeBtn.disabled = false;
        }
      });
    }
  }

  function b64urlToBuf(input) {
    var pad = input.replace(/-/g, '+').replace(/_/g, '/');
    while (pad.length % 4) pad += '=';
    var bin = window.atob(pad);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }

  function bufToB64url(buf) {
    var bytes = new Uint8Array(buf);
    var bin = '';
    for (var i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]);
    return window.btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
  }

  function getSafeNextPath() {
    var params = new URLSearchParams(window.location.search);
    var next = params.get('next');
    if (!next || next.charAt(0) !== '/' || next.indexOf('//') === 0 || next.indexOf('\\\\') !== -1 || /[\\u0000-\\u001f\\u007f]/.test(next)) {
      return '/';
    }
    try {
      var parsed = new URL(next, window.location.origin);
      if (parsed.origin !== window.location.origin) return '/';
      return parsed.pathname + parsed.search + parsed.hash;
    } catch (_err) {
      return '/';
    }
  }

  function bindPqAuthAndBridge() {
    var nextPath = getSafeNextPath();
    var loginForm = document.querySelector('form[data-js-form="pq-login"]');
    if (loginForm) {
      loginForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        var statusEl = loginForm.querySelector('.form-status');
        var emailEl = loginForm.querySelector('input[name="email"]');
        var passEl = loginForm.querySelector('input[name="password"]');
        var email = emailEl ? emailEl.value.trim() : '';
        var password = passEl ? passEl.value : '';
        setStatus(statusEl, 'Submitting sign-in request...', false);
        try {
          var body = password ? { email: email, password: password } : { email: email };
          await apiRequest('/api/auth/login', 'POST', body);
          if (password) {
            setStatus(statusEl, 'Signed in. Redirecting...', false);
            window.location.href = nextPath;
          } else {
            setStatus(statusEl, 'If that email has an account, a sign-in link has been sent.', false);
          }
        } catch (err) {
          setStatus(statusEl, err.message, true);
        }
      });
    }

    var joinForm = document.querySelector('form[data-js-form="pq-join"]');
    if (joinForm) {
      joinForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        var statusEl = joinForm.querySelector('.form-status');
        var emailEl = joinForm.querySelector('input[name="email"]');
        var nameEl = joinForm.querySelector('input[name="display_name"]');
        var passEl = joinForm.querySelector('input[name="password"]');
        var payload = {
          email: emailEl ? emailEl.value.trim() : '',
          display_name: nameEl ? nameEl.value.trim() : ''
        };
        if (passEl && passEl.value) payload.password = passEl.value;
        setStatus(statusEl, 'Creating standalone Guild account...', false);
        try {
          await apiRequest('/api/auth/join', 'POST', payload);
          setStatus(statusEl, 'Check your email to verify your new standalone Guild account.', false);
        } catch (err) {
          setStatus(statusEl, err.message, true);
        }
      });
    }

    var pkLoginBtn = document.querySelector('button[data-js-action="pq-passkey-login"]');
    if (pkLoginBtn) {
      pkLoginBtn.addEventListener('click', async function () {
        var statusEl = document.getElementById('pq-passkey-status');
        if (!window.PublicKeyCredential || !navigator.credentials) {
          setStatus(statusEl, 'Passkeys are not supported in this browser.', true);
          return;
        }
        setStatus(statusEl, 'Requesting passkey challenge...', false);
        try {
          var opts = await apiRequest('/api/auth/passkey/authenticate/options', 'POST', {});
          var reqOpts = opts.options || opts;
          var authChallenge = String(reqOpts.challenge || '');
          reqOpts.challenge = b64urlToBuf(authChallenge);
          if (Array.isArray(reqOpts.allowCredentials)) {
            reqOpts.allowCredentials = reqOpts.allowCredentials.map(function (c) {
              return { type: c.type, id: b64urlToBuf(c.id), transports: c.transports };
            });
          }
          var cred = await navigator.credentials.get({ publicKey: reqOpts });
          if (!cred) {
            setStatus(statusEl, 'Passkey sign-in cancelled.', true);
            return;
          }
          var assertion = {
            id: cred.id,
            rawId: bufToB64url(cred.rawId),
            type: cred.type,
            response: {
              authenticatorData: bufToB64url(cred.response.authenticatorData),
              clientDataJSON: bufToB64url(cred.response.clientDataJSON),
              signature: bufToB64url(cred.response.signature),
              userHandle: cred.response.userHandle ? bufToB64url(cred.response.userHandle) : null
            }
          };
          await apiRequest('/api/auth/passkey/authenticate/verify', 'POST', { challenge: authChallenge, response: assertion });
          setStatus(statusEl, 'Passkey verified. Redirecting...', false);
          window.location.href = nextPath;
        } catch (err) {
          setStatus(statusEl, err.message, true);
        }
      });
    }

    var pkRegBtn = document.querySelector('button[data-js-action="pq-passkey-register"]');
    if (pkRegBtn) {
      pkRegBtn.addEventListener('click', async function () {
        var statusEl = document.getElementById('sec-passkey-status');
        if (!window.PublicKeyCredential || !navigator.credentials) {
          setStatus(statusEl, 'Passkeys are not supported in this browser.', true);
          return;
        }
        setStatus(statusEl, 'Starting passkey registration...', false);
        try {
          var opts = await apiRequest('/api/auth/passkey/register/options', 'POST', {});
          var createOpts = opts.options || opts;
          var regChallenge = String(createOpts.challenge || '');
          createOpts.challenge = b64urlToBuf(regChallenge);
          if (createOpts.user && createOpts.user.id) {
            createOpts.user.id = b64urlToBuf(createOpts.user.id);
          }
          if (Array.isArray(createOpts.excludeCredentials)) {
            createOpts.excludeCredentials = createOpts.excludeCredentials.map(function (c) {
              return { type: c.type, id: b64urlToBuf(c.id), transports: c.transports };
            });
          }
          var cred = await navigator.credentials.create({ publicKey: createOpts });
          if (!cred) {
            setStatus(statusEl, 'Passkey registration cancelled.', true);
            return;
          }
          var attestation = {
            id: cred.id,
            rawId: bufToB64url(cred.rawId),
            type: cred.type,
            response: {
              attestationObject: bufToB64url(cred.response.attestationObject),
              clientDataJSON: bufToB64url(cred.response.clientDataJSON),
              transports: cred.response.getTransports ? cred.response.getTransports() : []
            }
          };
          await apiRequest('/api/auth/passkey/register/verify', 'POST', { challenge: regChallenge, response: attestation });
          setStatus(statusEl, 'Passkey registered for this Guild host.', false);
        } catch (err) {
          setStatus(statusEl, err.message, true);
        }
      });
    }

    var pkListBtn = document.querySelector('button[data-js-action="pq-passkey-list"]');
    if (pkListBtn) {
      pkListBtn.addEventListener('click', async function () {
        var statusEl = document.getElementById('sec-passkey-status');
        try {
          var data = await apiRequest('/api/auth/passkey/list', 'GET');
          var count = data && Array.isArray(data.passkeys) ? data.passkeys.length : 0;
          setStatus(statusEl, 'Registered passkeys: ' + count + '.', false);
        } catch (err) {
          setStatus(statusEl, err.message, true);
        }
      });
    }

    var tokenPanel = document.getElementById('pq-token-panel');
    if (tokenPanel && (window.location.hash || window.location.search)) {
      var hashStr = window.location.hash && window.location.hash.length > 1 ? window.location.hash.slice(1) : '';
      var hashParams = new URLSearchParams(hashStr);
      var queryParams = new URLSearchParams(window.location.search);
      var linkToken = hashParams.get('token') || queryParams.get('token');
      var linkPurpose = hashParams.get('purpose') || queryParams.get('purpose') || 'verify_email';
      if (linkToken) {
        tokenPanel.hidden = false;
        var tokenStatus = document.getElementById('pq-token-status');
        var resetForm = document.getElementById('pq-reset-form');
        if (window.history && window.history.replaceState) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
        if (linkPurpose === 'password_reset' && resetForm) {
          resetForm.hidden = false;
          setStatus(tokenStatus, 'Enter a new password to complete your reset.', false);
          resetForm.addEventListener('submit', async function (e) {
            e.preventDefault();
            var pwEl = resetForm.querySelector('input[name="new_password"]');
            var newPassword = pwEl ? pwEl.value : '';
            setStatus(tokenStatus, 'Updating password...', false);
            try {
              await apiRequest('/api/auth/reset', 'POST', { token: linkToken, password: newPassword });
              resetForm.hidden = true;
              setStatus(tokenStatus, 'Password updated. You can now sign in with your new password.', false);
            } catch (err) {
              setStatus(tokenStatus, err.message, true);
            }
          });
        } else {
          setStatus(tokenStatus, 'Verifying your email link...', false);
          apiRequest('/api/auth/verify', 'POST', { token: linkToken, purpose: linkPurpose === 'magic_login' ? 'magic_login' : 'verify_email' })
            .then(function () {
              setStatus(tokenStatus, 'Email verified and signed in. Redirecting...', false);
              window.location.href = nextPath;
            })
            .catch(function (err) {
              setStatus(tokenStatus, err.message, true);
            });
        }
      }
    }

    var totpBtn = document.querySelector('button[data-js-action="pq-totp-enroll"]');
    if (totpBtn) {
      totpBtn.addEventListener('click', async function () {
        var statusEl = document.getElementById('sec-totp-status');
        var detailsEl = document.getElementById('sec-totp-details');
        var secretEl = document.getElementById('sec-totp-secret');
        var uriEl = document.getElementById('sec-totp-uri');
        try {
          var data = await apiRequest('/api/auth/totp/enroll', 'POST', {});
          if (secretEl) secretEl.textContent = data && data.secret ? String(data.secret) : '';
          if (uriEl) uriEl.textContent = data && data.otpauth_uri ? String(data.otpauth_uri) : '';
          if (detailsEl) detailsEl.hidden = false;
          setStatus(statusEl, 'Add the secret to your authenticator app, then confirm a 6-digit code.', false);
        } catch (err) {
          setStatus(statusEl, err.message, true);
        }
      });
    }

    var totpConfirmForm = document.querySelector('form[data-js-form="pq-totp-confirm"]');
    if (totpConfirmForm) {
      totpConfirmForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        var statusEl = document.getElementById('sec-totp-status');
        var codeEl = totpConfirmForm.querySelector('input[name="code"]');
        var recoveryEl = document.getElementById('sec-totp-recovery');
        var code = codeEl ? codeEl.value.trim() : '';
        try {
          var data = await apiRequest('/api/auth/totp/confirm', 'POST', { code: code });
          if (recoveryEl && data && Array.isArray(data.recovery_codes)) {
            clearEl(recoveryEl);
            recoveryEl.appendChild(makeEl('p', 'card__meta', 'Save these single-use recovery codes now:'));
            var pre = makeEl('pre', 'code-block', data.recovery_codes.join('\\n'));
            recoveryEl.appendChild(pre);
            recoveryEl.hidden = false;
          }
          setStatus(statusEl, 'TOTP MFA confirmed and recovery codes generated.', false);
        } catch (err) {
          setStatus(statusEl, err.message, true);
        }
      });
    }

    var bridgeBtn = document.querySelector('button[data-js-action="bridge-badges-sync"]');
    if (bridgeBtn) {
      bridgeBtn.addEventListener('click', async function () {
        var statusEl = document.getElementById('sec-bridge-status');
        bridgeBtn.disabled = true;
        setStatus(statusEl, 'Syncing PII-free tier crest and badges...', false);
        try {
          var res = await apiRequest('/api/bridge/badges/sync', 'POST', {});
          setStatus(statusEl, 'Bridge sync status: ' + (res && res.status ? res.status : 'ok') + '.', false);
        } catch (err) {
          setStatus(statusEl, err.message, true);
        } finally {
          bridgeBtn.disabled = false;
        }
      });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindAuthActions();
    bindHallTabs();
    bindTopicComposer();
    bindTopicDetailActions();
    bindLeaderboard();
    bindTrophyActions();
    bindAdventures();
    bindSearch();
    bindProfileForm();
    bindMcpHelper();
    bindPqAuthAndBridge();
  });
})();
`;
