// SPDX-License-Identifier: Apache-2.0
// Progressive SSR HTML views in Brand Navy (#001970) light-only theme with strict CSP, sequential headings, and zero dashes.

import {
  ALLOWED_AI_CLIENTS,
  ANTI_GAMING,
  CANONICAL_TIERS,
  CO_BRAND_LINE,
  KARMA_WEIGHTS,
  REGION_SPECS,
  type FounderTrack,
  type PublicMemberProfile,
  formatLevelLabel,
  formatTrackLabel,
  getTierByCode,
  normalizeTrackParam,
  toWaitlistTrackParam,
} from './domain.ts';
import type {
  AuthenticatedMember,
  CommunityOverviewStats,
  HallSummary,
  ReplySummary,
  TopicSearchMatch,
  TopicSummary,
} from './db.ts';
import type {
  AdventureSummary,
  EarnedBadgeRecord,
  SegmentedLeaderboardEntry,
  StreakSummary,
  TrophySpec,
} from './gamification.ts';
import { MCP_TOOLS } from './mcp.ts';

export interface ViewerContext {
  member: AuthenticatedMember | null;
  totalRenown: number;
  currentStreak: number;
  graceShieldAvailable: boolean;
  githubOAuthConfigured: boolean;
  demoModeEnabled: boolean;
  siteUrl: string;
  communityName: string;
  pqAuthEnabled?: boolean;
  webseidonSsoEnabled?: boolean;
  webseidonIssuer?: string | null;
  totpConfigured?: boolean;
  passwordAuthEnabled?: boolean;
  emailDeliveryEnabled?: boolean;
  badgeBridgeConfigured?: boolean;
  pqTlsStatus?: string | null;
}

export function esc(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getRegionLabel(regionId: string): string {
  const found = REGION_SPECS.find((r) => r.id === regionId);
  return found ? found.name : regionId;
}

export const APP_CSS = `
:root {
  --navy: #001970;
  --cobalt: #005de0;
  --red: #9b0024;
  --gold: #c49a14;
  --green: #14532d;
  --green-bg: #ecfdf5;
  --red-bg: #fff1f2;
  --bg: #f8faff;
  --surface: #ffffff;
  --surface-alt: #eef3fc;
  --border: #ccd7ee;
  --ink: #0f1c42;
  --muted: #465475;
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: var(--bg);
  color: var(--ink);
  line-height: 1.5;
}
a { color: var(--cobalt); text-decoration: underline; text-underline-offset: 2px; }
a:hover, a:focus-visible { color: var(--navy); }
a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible {
  outline: 3px solid var(--cobalt);
  outline-offset: 2px;
}
.wrap { max-width: 1120px; margin: 0 auto; padding: 0 20px; }
.hud {
  background: var(--navy);
  color: #ffffff;
  font-size: 0.9rem;
  border-bottom: 3px solid var(--gold);
}
.hud__inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  padding: 10px 0;
}
.hud__badges { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.hud a { color: #dbeafe; font-weight: 600; text-decoration: underline; }
.hud a.hud__cta {
  display: inline-block;
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--gold);
  color: #161820;
  font-weight: 700;
  text-decoration: none;
}
.hud a.hud__cta:hover { background: #dfb52b; color: #161820; }
.hud__form { display: inline-flex; margin: 0; }
.hud__btn {
  padding: 5px 12px;
  border-radius: 999px;
  border: 0;
  background: #ffffff;
  color: var(--navy);
  font-weight: 700;
  font-size: 0.82rem;
  cursor: pointer;
}
.hud__btn:hover { background: #dbeafe; }
.pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 0.82rem;
  background: rgba(255,255,255,0.16);
  color: #ffffff;
}
.pill--gold { background: var(--gold); color: #161820; }
.pill--ai { background: var(--surface-alt); color: var(--navy); border: 1px solid var(--border); }
.pill--light { background: var(--surface-alt); color: var(--navy); border: 1px solid var(--border); }
.pill--ok { background: var(--green-bg); color: var(--green); border: 1px solid #86efac; }
.nav {
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}
.nav__inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 0;
}
.brand {
  font-size: 1.15rem;
  font-weight: 800;
  color: var(--navy);
  text-decoration: none;
}
.brand span { color: var(--cobalt); }
.nav__links { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
.nav__links a {
  color: var(--ink);
  font-weight: 600;
  padding: 6px 10px;
  border-radius: 8px;
  text-decoration: none;
}
.nav__links a:hover { background: var(--surface-alt); color: var(--navy); }
.nav__links a[aria-current="page"] { background: var(--navy); color: #ffffff; }
main { padding: 28px 0 48px; }
.hero {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 24px;
  margin-bottom: 24px;
}
.hero__layout {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
}
.hero__copy { flex: 1 1 320px; }
.hero__keeper {
  width: 96px;
  height: 96px;
  border-radius: 14px;
  border: 2px solid var(--border);
  object-fit: cover;
  flex-shrink: 0;
  background: var(--surface-alt);
}
.hero h1 { margin: 0 0 8px; color: var(--navy); font-size: clamp(1.5rem, 3vw, 2.1rem); }
.hero p { margin: 0; color: var(--muted); max-width: 68ch; }
.hero__meta-row { margin: 8px 0; }
.hero__body { margin-top: 12px; color: var(--ink); }
.hero__cobrand { margin-top: 10px; color: var(--navy); font-weight: 700; }
.kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px;
  margin: 20px 0 0;
}
.kpi {
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
}
.kpi strong { display: block; font-size: 1.5rem; color: var(--navy); }
.kpi span { font-size: 0.85rem; color: var(--muted); font-weight: 600; }
.tabs { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0; }
.tabs--tight { margin-bottom: 0; }
.tab {
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--navy);
  font-weight: 600;
  font-size: 0.9rem;
  text-decoration: none;
  cursor: pointer;
}
.tab:hover { background: var(--surface-alt); }
.tab[aria-current="true"] { background: var(--navy); color: #ffffff; border-color: var(--navy); }
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 14px;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.card--composer { margin-bottom: 20px; }
.card--reply { margin-bottom: 12px; }
.card h2, .card h3 { margin: 0; color: var(--navy); font-size: 1.08rem; }
.card p { margin: 0; color: var(--muted); font-size: 0.94rem; }
.card p.reply-body { color: var(--ink); }
.card__meta { font-size: 0.84rem; color: var(--muted); display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.card__actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 4px; }
.section-head { margin: 28px 0 12px; color: var(--navy); font-size: 1.25rem; }
.section-head--flush { margin-top: 0; color: var(--navy); }
.table-wrap { overflow-x: auto; background: var(--surface); border: 1px solid var(--border); border-radius: 14px; }
table { width: 100%; border-collapse: collapse; min-width: 520px; }
th, td { text-align: left; padding: 12px 14px; border-bottom: 1px solid var(--border); font-size: 0.92rem; }
th { background: var(--surface-alt); color: var(--navy); font-weight: 700; }
tr:last-child td { border-bottom: 0; }
.callout {
  background: var(--surface);
  border: 1px solid var(--border);
  border-left: 5px solid var(--cobalt);
  border-radius: 12px;
  padding: 16px 18px;
  margin-top: 24px;
}
.callout h2 { margin-top: 0; color: var(--navy); font-size: 1.15rem; }
.btn {
  display: inline-block;
  padding: 9px 14px;
  border-radius: 8px;
  background: var(--navy);
  color: #ffffff;
  font-weight: 600;
  font-size: 0.9rem;
  border: 1px solid var(--navy);
  text-decoration: none;
  cursor: pointer;
}
.btn:hover { background: var(--cobalt); border-color: var(--cobalt); color: #ffffff; }
.btn:disabled { opacity: 0.6; cursor: not-allowed; }
.btn--secondary { background: var(--surface-alt); color: var(--navy); border-color: var(--border); }
.btn--secondary:hover { background: #dce6fa; color: var(--navy); border-color: var(--navy); }
.btn--sm { padding: 6px 10px; font-size: 0.84rem; }
.btn-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 14px; }
.field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 10px; }
.field label { font-weight: 700; font-size: 0.88rem; color: var(--navy); }
.field input[type="text"],
.field input[type="search"],
.field input[type="number"],
.field select,
.field textarea {
  width: 100%;
  padding: 9px 11px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
}
.inline-form { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; margin-top: 8px; }
.inline-form .field { flex: 1 1 220px; margin-bottom: 0; }
.check-row { display: flex; flex-wrap: wrap; gap: 16px; margin: 10px 0; }
.check-row label { display: inline-flex; align-items: center; gap: 7px; font-weight: 600; font-size: 0.9rem; color: var(--ink); }
.form-status { margin: 6px 0 0; font-size: 0.88rem; font-weight: 600; min-height: 1.2em; color: var(--muted); }
.form-status--ok { color: var(--green); }
.form-status--error { color: var(--red); }
.trophy-card { border-width: 1px; }
.trophy--earned { border-color: var(--gold); background: linear-gradient(180deg, #fffdf4 0%, #ffffff 45%); }
.trophy__head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.trophy__icon { color: var(--navy); flex-shrink: 0; }
.progress-wrap { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
progress.progress-bar {
  width: 100%;
  height: 12px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface-alt);
  accent-color: var(--cobalt);
  overflow: hidden;
}
progress.progress-bar::-webkit-progress-bar { background: var(--surface-alt); border-radius: 999px; }
progress.progress-bar::-webkit-progress-value { background: var(--cobalt); border-radius: 999px; }
progress.progress-bar::-moz-progress-bar { background: var(--cobalt); border-radius: 999px; }
pre.code-block {
  margin: 0;
  padding: 14px;
  border-radius: 10px;
  background: var(--ink);
  color: #f8faff;
  overflow-x: auto;
  font-size: 0.86rem;
  line-height: 1.45;
}
footer {
  border-top: 1px solid var(--border);
  padding: 20px 0 32px;
  color: var(--muted);
  font-size: 0.88rem;
}
`;

function renderAuthControl(viewer: ViewerContext): string {
  if (viewer.member) {
    return `<span class="pill">@${esc(viewer.member.handle)}</span>
      <a href="/security">Security</a>
      <form class="hud__form" method="post" action="/auth/logout" data-js-action="logout">
        <button type="submit" class="hud__btn">Sign out</button>
      </form>`;
  }
  if (viewer.githubOAuthConfigured) {
    return `<a class="hud__cta" href="/auth/github">Sign in with GitHub</a>
      <a href="/login">PQ Sign In</a>`;
  }
  if (viewer.demoModeEnabled) {
    return `<form class="hud__form" method="post" action="/auth/demo" data-js-action="demo-login">
      <button type="submit" class="hud__btn">Demo Sign-In</button>
    </form>
    <a href="/login">PQ Sign In</a>`;
  }
  return `<span class="pill">Read-Only Preview</span>
    <a href="/login">PQ Sign In</a>`;
}

function renderSignedOutCta(viewer: ViewerContext, actionLabel: string): string {
  if (viewer.githubOAuthConfigured) {
    return `<div class="callout"><p><a class="btn" href="/auth/github">Sign in with GitHub</a> to ${esc(actionLabel)}.</p></div>`;
  }
  if (viewer.demoModeEnabled) {
    return `<div class="callout">
      <form method="post" action="/auth/demo" data-js-action="demo-login" class="inline-form">
        <button type="submit" class="btn">Demo Sign-In</button>
        <span>Sign in with the demo founder profile to ${esc(actionLabel)}.</span>
      </form>
    </div>`;
  }
  return `<div class="callout"><p>Sign in with GitHub to ${esc(actionLabel)}. (GitHub OAuth is not configured on this preview deployment.)</p></div>`;
}

function defaultViewer(mainSiteUrl: string): ViewerContext {
  return {
    member: null,
    totalRenown: 0,
    currentStreak: 0,
    graceShieldAvailable: true,
    githubOAuthConfigured: false,
    demoModeEnabled: false,
    siteUrl: mainSiteUrl,
    communityName: 'Colorado Startups',
  };
}

function buildHudToggleHref(pathWithQuery: string, hudHidden: boolean): string {
  const url = new URL(pathWithQuery || '/', 'https://guildalf.local');
  url.searchParams.set('hud', hudHidden ? 'on' : 'off');
  return `${url.pathname}${url.search}`;
}

function renderLayout(options: {
  title: string;
  description: string;
  activeNav: 'home' | 'tiers' | 'leaderboard' | 'trophies' | 'quests' | 'search' | 'mcp';
  pathWithQuery: string;
  previewTier?: string;
  previewTrack?: string;
  overrideHudPreview?: boolean;
  hudHidden?: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
  body: string;
}): string {
  const viewer = options.viewer ?? defaultViewer(options.mainSiteUrl);
  const member = viewer.member;
  const tier =
    options.overrideHudPreview && options.previewTier
      ? getTierByCode(options.previewTier)
      : member
        ? getTierByCode(member.tierCode)
        : getTierByCode(options.previewTier);
  const trackLabel =
    options.overrideHudPreview && options.previewTrack
      ? formatTrackLabel(options.previewTrack)
      : formatTrackLabel(member ? member.track : options.previewTrack);
  const regionName = getRegionLabel(member ? member.homeRegion : 'photon-mountain');
  const sparks30d = member ? member.sparks30d : 0;

  const hudToggleHref = buildHudToggleHref(options.pathWithQuery, Boolean(options.hudHidden));
  const authState = member ? 'signed-in' : 'guest';
  const shieldLabel = viewer.graceShieldAvailable ? 'Grace Shield: Ready' : 'Grace Shield: Used';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="description" content="${esc(options.description)}" />
  <meta name="guildalf-auth" content="${authState}" />
  <meta name="guildalf-handle" content="${member ? esc(member.handle) : ''}" />
  <meta name="guildalf-csrf" content="same-origin" />
  <title>${esc(options.title)} | Guildalf on ${esc(viewer.communityName)}</title>
  <link rel="icon" href="/favicon.ico" sizes="32x32" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="/styles.css" />
  <script src="/app.js" defer></script>
</head>
<body>
  ${
    options.hudHidden
      ? `<aside class="hud" aria-label="Founder Character HUD">
    <div class="wrap hud__inner">
      <div class="hud__badges">
        <span>Character HUD hidden.</span>
        <a href="${esc(hudToggleHref)}" data-js-action="toggle-hud" data-hud-next="on">Show Character HUD</a>
      </div>
      <div class="hud__badges">${renderAuthControl(viewer)}</div>
    </div>
  </aside>`
      : `<aside class="hud" aria-label="Founder Character HUD">
    <div class="wrap hud__inner">
      <div class="hud__badges">
        <span class="pill pill--gold" id="hud-tier">${esc(tier.label)} ${esc(tier.name)}</span>
        <span class="pill" id="hud-track">${esc(trackLabel)} Track</span>
        <span class="pill">30d Sparks: ${sparks30d}</span>
        <span class="pill" id="hud-renown">Renown: ${viewer.totalRenown}</span>
        <span class="pill" id="hud-streak">Streak: ${viewer.currentStreak}w</span>
        <span class="pill" id="hud-shield">${esc(shieldLabel)}</span>
        <span class="pill" id="hud-region">Region: ${esc(regionName)}</span>
        ${member?.isAiAgent ? '<span class="pill pill--ai">Hero Agent (AI) Disclosure</span>' : ''}
      </div>
      <div class="hud__badges">
        <a href="/tiers">Change Level</a>
        <a href="${esc(hudToggleHref)}" data-js-action="toggle-hud" data-hud-next="off">Hide HUD</a>
        ${renderAuthControl(viewer)}
      </div>
    </div>
    <div class="wrap"><p id="hud-status" class="form-status" role="status" aria-live="polite"></p></div>
  </aside>`
  }
  <header class="nav">
    <div class="wrap nav__inner">
      <a class="brand" href="/">Guildalf <span>${esc(viewer.communityName)}</span></a>
      <nav class="nav__links" aria-label="Community navigation">
        <a href="/" ${options.activeNav === 'home' ? 'aria-current="page"' : ''}>Guild Halls</a>
        <a href="/tiers" ${options.activeNav === 'tiers' ? 'aria-current="page"' : ''}>Levels 0 to 5</a>
        <a href="/leaderboard" ${options.activeNav === 'leaderboard' ? 'aria-current="page"' : ''}>Leaderboard</a>
        <a href="/trophies" ${options.activeNav === 'trophies' ? 'aria-current="page"' : ''}>Trophies</a>
        <a href="/quests" ${options.activeNav === 'quests' ? 'aria-current="page"' : ''}>Quests</a>
        <a href="/search" ${options.activeNav === 'search' ? 'aria-current="page"' : ''}>Search</a>
        <a href="/mcp" ${options.activeNav === 'mcp' ? 'aria-current="page"' : ''}>MCP (/mcp)</a>
        <a href="${esc(options.mainSiteUrl)}/">${esc(viewer.communityName)}</a>
      </nav>
    </div>
  </header>
  <main class="wrap">
    ${options.body}
  </main>
  <footer class="wrap">
    <p>
      Guildalf runs 100% on GitHub + Cloudflare Workers + D1 + R2 + Remote MCP.
      Source: <a href="https://github.com/Colorado-Startups/guildalf">Colorado-Startups/guildalf</a> (Apache-2.0) |
      <a href="${esc(options.mainSiteUrl)}/founders/#waitlist">Join Founders Waitlist</a>
    </p>
  </footer>
</body>
</html>`;
}

export function renderHomePage(input: {
  tab: string;
  referralTier?: string;
  referralTrack?: FounderTrack;
  hudHidden: boolean;
  mainSiteUrl: string;
  stats: CommunityOverviewStats;
  halls: readonly HallSummary[];
  topics: readonly TopicSummary[];
  viewer?: ViewerContext;
  pathWithQuery?: string;
}): string {
  const activeTab = ['all', 'level', 'region', 'guild'].includes(input.tab) ? input.tab : 'all';
  const refTier = input.referralTier ? getTierByCode(input.referralTier) : null;
  const refTrack = refTier ? normalizeTrackParam(input.referralTrack, 'revenue_led') : undefined;
  const referralBanner =
    refTier && refTrack
      ? `<section class="callout" data-referral-handoff="true" aria-label="Selected stage referral">
      <p><strong>Selected stage preview:</strong> ${esc(refTier.label)} ${esc(refTier.name)} (${esc(formatTrackLabel(refTrack))} Track). Dollar figures stay private.</p>
      <div class="btn-row">
        <a class="btn" href="/halls/${esc(refTier.hallSlug)}">Visit ${esc(refTier.label)} Hall</a>
        <a class="tab" href="/tiers?level=${esc(refTier.code)}&track=${esc(refTrack)}">Compare Tiers</a>
        <a class="tab" href="${esc(input.mainSiteUrl)}/founders/?level=${esc(refTier.code)}&track=${esc(toWaitlistTrackParam(refTrack))}#waitlist">Apply on Waitlist</a>
      </div>
    </section>`
      : '';

  const hallCards = input.halls
    .map((h) => {
      const badge =
        h.category === 'level'
          ? `Stage Room: ${h.tierCode ? formatLevelLabel(h.tierCode) : 'Stage'}`
          : h.category === 'region'
            ? 'Regional Hub'
            : 'Guild Hall';
      const coBrand = h.category === 'region' ? `<p><strong>${esc(CO_BRAND_LINE)}</strong></p>` : '';
      const hiddenAttr = activeTab !== 'all' && h.category !== activeTab ? ' hidden' : '';
      return `<article class="card" data-hall-category="${esc(h.category)}"${hiddenAttr}>
        <div class="card__meta"><span class="pill pill--light">${esc(badge)}</span><span>${h.topicCount} topic(s)</span></div>
        <h3><a href="/halls/${esc(h.slug)}">${esc(h.title)}</a></h3>
        <p>${esc(h.summary)}</p>
        ${coBrand}
      </article>`;
    })
    .join('');

  const topicRows = input.topics
    .map(
      (t) => `<article class="card">
      <div class="card__meta">
        <span class="pill pill--light">${esc(t.hallTitle)}</span>
        ${t.authorIsAiAgent ? '<span class="pill pill--ai">Hero Agent (AI) Disclosure</span>' : ''}
        <span>by ${esc(t.authorDisplayName)}</span>
      </div>
      <h3><a href="/topics/${t.id}">${esc(t.title)}</a></h3>
      <p>${esc(t.body.slice(0, 170))}${t.body.length > 170 ? '...' : ''}</p>
    </article>`
    )
    .join('');

  const body = `
    <section class="hero">
      <div class="hero__layout">
        <img class="hero__keeper" src="/assets/keeper.png" alt="Communitas Keeper" width="96" height="96" decoding="async" />
        <div class="hero__copy">
          <h1>Colorado Startups Guild Hall</h1>
          <p>Connect with founders at your exact stage (Level 0 Trailhead to Level 5 14er) and across seven Colorado regions. Financial dollar metrics stay private; only stage crests and opt-in 30-day Sparks appear publicly.</p>
        </div>
      </div>
      <div class="kpis">
        <div class="kpi"><strong>${input.stats.hallsCount}</strong><span>Active Halls</span></div>
        <div class="kpi"><strong>${input.stats.topicsCount}</strong><span>Published Threads</span></div>
        <div class="kpi"><strong>${input.stats.sparks30dTotal}</strong><span>30-Day Sparks</span></div>
        <div class="kpi"><strong>${input.stats.activeRegionsCount}</strong><span>Colorado Regions</span></div>
      </div>
      <form class="inline-form" method="get" action="/search">
        <div class="field">
          <label for="home-search">Quick Search (FTS5)</label>
          <input id="home-search" name="q" type="search" placeholder="Search threads by topic, keyword, or hall..." />
        </div>
        <button type="submit" class="btn">Search Threads</button>
      </form>
    </section>

    ${referralBanner}

    <h2 class="section-head">Guild Halls</h2>
    <div class="tabs" role="navigation" aria-label="Filter halls" data-js-hall-tabs="true">
      <a class="tab" href="/?tab=all" data-hall-tab="all" aria-current="${activeTab === 'all'}">All Halls (${input.halls.length})</a>
      <a class="tab" href="/?tab=level" data-hall-tab="level" aria-current="${activeTab === 'level'}">Level 0 to Level 5 Rooms</a>
      <a class="tab" href="/?tab=region" data-hall-tab="region" aria-current="${activeTab === 'region'}">7 Colorado Regions</a>
      <a class="tab" href="/?tab=guild" data-hall-tab="guild" aria-current="${activeTab === 'guild'}">Tavern and Quest Board</a>
    </div>

    <div id="halls-grid" class="grid">${hallCards}</div>

    <h2 class="section-head">Recent Threads</h2>
    <div class="grid">${topicRows}</div>

    <section class="callout">
      <h2>Connect Your AI Desktop App via MCP</h2>
      <p>Guildalf exposes a read-only Streamable HTTP MCP endpoint at <a href="/mcp"><code>/mcp</code></a> for approved clients (${esc(ALLOWED_AI_CLIENTS.join(', '))}). Join the founder cohort on <a href="${esc(input.mainSiteUrl)}/founders/#waitlist">coloradostartups.org/founders</a>.</p>
    </section>
  `;

  return renderLayout({
    title: 'Guild Halls',
    description:
      'Join Colorado founders across Level 0 to Level 5 stages and seven Colorado regions with private financial metrics, 30-day Sparks Karma, and Streamable HTTP MCP.',
    activeNav: 'home',
    pathWithQuery: input.pathWithQuery || (activeTab === 'all' ? '/' : `/?tab=${encodeURIComponent(activeTab)}`),
    previewTier: refTier?.code,
    previewTrack: refTrack,
    overrideHudPreview: Boolean(refTier),
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer: input.viewer,
    body,
  });
}

export function renderHallsIndexPage(input: {
  halls: readonly HallSummary[];
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
}): string {
  const groups: Array<{ category: HallSummary['category']; heading: string }> = [
    { category: 'level', heading: 'Level 0 to Level 5 Stage Rooms' },
    { category: 'region', heading: '7 Colorado Regional Hubs' },
    { category: 'guild', heading: 'Tavern and Quest Board' },
  ];

  const sections = groups
    .map((group) => {
      const items = input.halls.filter((h) => h.category === group.category);
      const cards = items
        .map(
          (h) => `<article class="card">
          <div class="card__meta"><span class="pill pill--light">${esc(h.tierCode ? formatLevelLabel(h.tierCode) : h.category)}</span><span>${h.topicCount} topic(s)</span></div>
          <h3><a href="/halls/${esc(h.slug)}">${esc(h.title)}</a></h3>
          <p>${esc(h.summary)}</p>
        </article>`
        )
        .join('');
      return `<h2 class="section-head">${esc(group.heading)}</h2><div class="grid">${cards}</div>`;
    })
    .join('');

  const body = `
    <section class="hero">
      <h1>All Guild Halls</h1>
      <p>Browse founder peer rooms by stage (Level 0 Trailhead to Level 5 14er), seven Colorado regional hubs, and open quest channels.</p>
    </section>
    ${sections}
  `;

  return renderLayout({
    title: 'All Guild Halls',
    description: 'Browse all Guildalf Level 0 to Level 5 stage rooms, seven Colorado regional hubs, Tavern, and Quest Board.',
    activeNav: 'home',
    pathWithQuery: '/halls',
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer: input.viewer,
    body,
  });
}

export function renderHallPage(input: {
  hall: HallSummary;
  topics: readonly TopicSummary[];
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
}): string {
  const viewer = input.viewer ?? defaultViewer(input.mainSiteUrl);
  const composerHtml = viewer.member
    ? `<section class="card card--composer">
        <h2>Start a Thread in ${esc(input.hall.title)}</h2>
        <form method="post" action="/halls/${esc(input.hall.slug)}/topics" data-js-form="create-topic" data-hall-slug="${esc(input.hall.slug)}">
          <div class="field">
            <label for="topic-title">Thread Title</label>
            <input id="topic-title" name="title" type="text" maxlength="200" required placeholder="Share a crisp problem, demo, or question..." />
          </div>
          <div class="field">
            <label for="topic-body">Details</label>
            <textarea id="topic-body" name="body" rows="4" maxlength="20000" required placeholder="Add context, links, or what feedback helps most."></textarea>
          </div>
          <button type="submit" class="btn">Publish Thread</button>
          <p class="form-status" role="status" aria-live="polite"></p>
        </form>
      </section>`
    : renderSignedOutCta(viewer, `start a thread in ${input.hall.title}`);

  const topicsHtml =
    input.topics.length === 0
      ? `<div id="hall-empty-callout" class="callout"><p>No threads posted in <strong>${esc(input.hall.title)}</strong> yet. <a href="${esc(input.mainSiteUrl)}/founders/#waitlist">Join the founders waitlist</a> to kick off this peer room.</p></div>`
      : `<div id="hall-topics-grid" class="grid">${input.topics
          .map(
            (t) => `<article class="card">
          <div class="card__meta">
            ${t.pinned ? '<span class="pill pill--light">Pinned</span>' : ''}
            ${t.authorIsAiAgent ? '<span class="pill pill--ai">Hero Agent (AI) Disclosure</span>' : ''}
            <span>${esc(t.authorDisplayName)}</span>
            <span>${t.replyCount} replies</span>
          </div>
          <h3><a href="/topics/${t.id}">${esc(t.title)}</a></h3>
          <p>${esc(t.body.slice(0, 240))}${t.body.length > 240 ? '...' : ''}</p>
        </article>`
          )
          .join('')}</div>`;

  const body = `
    <section class="hero">
      <p><a href="/">Back to all Guild Halls</a></p>
      <h1>${esc(input.hall.title)}</h1>
      <p>${esc(input.hall.summary)}</p>
      ${input.hall.category === 'region' ? `<p class="hero__cobrand">${esc(CO_BRAND_LINE)}</p>` : ''}
    </section>
    ${composerHtml}
    <h2 id="hall-threads-heading" class="section-head">Threads (${input.topics.length})</h2>
    ${topicsHtml}
  `;

  return renderLayout({
    title: input.hall.title,
    description: `${input.hall.summary.slice(0, 150)}`,
    activeNav: 'home',
    pathWithQuery: `/halls/${input.hall.slug}`,
    previewTier: input.hall.tierCode || 'L0',
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer,
    body,
  });
}

export function renderTopicPage(input: {
  topic: TopicSummary;
  replies: readonly ReplySummary[];
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
}): string {
  const viewer = input.viewer ?? defaultViewer(input.mainSiteUrl);
  const viewerHandle = viewer.member?.handle ?? '';
  const hasAccepted = input.replies.some((r) => r.isAccepted);

  const topicActionsHtml = viewer.member
    ? `<div class="card__actions">
        ${
          viewerHandle !== input.topic.authorHandle
            ? `<button type="button" class="btn btn--secondary btn--sm" data-js-kudos="true" data-receiver-handle="${esc(input.topic.authorHandle)}" data-topic-id="${input.topic.id}">Send Peer Kudos (+10 Sparks)</button>`
            : ''
        }
        ${
          viewerHandle !== input.topic.authorHandle && !input.topic.authorIsAiAgent
            ? `<button type="button" class="btn btn--secondary btn--sm" data-js-welcome="${esc(input.topic.authorHandle)}">Welcome Newcomer (+5 Sparks)</button>`
            : ''
        }
        <button type="button" class="btn btn--secondary btn--sm" data-js-flag-toggle="flag-topic-form">Report Thread</button>
      </div>
      <form id="flag-topic-form" class="inline-form" data-js-form="flag-content" data-target-type="topic" data-target-id="${input.topic.id}" hidden>
        <div class="field">
          <label for="flag-topic-reason">Moderation reason</label>
          <input id="flag-topic-reason" name="reason" type="text" maxlength="500" required placeholder="Describe why a steward should review this thread..." />
        </div>
        <button type="submit" class="btn btn--sm">Submit Report</button>
        <p class="form-status" role="status" aria-live="polite"></p>
      </form>
      <p class="form-status" role="status" aria-live="polite"></p>`
    : '';

  const repliesHtml =
    input.replies.length === 0
      ? '<p id="replies-empty-note">No replies yet. Solutions marked accepted earn +15 Sparks Karma.</p><div id="topic-replies-list"></div>'
      : `<div id="topic-replies-list">${input.replies
          .map((r) => {
            const canAccept =
              Boolean(viewerHandle) &&
              !hasAccepted &&
              (viewerHandle === input.topic.authorHandle || viewerHandle === 'guildalf-steward') &&
              r.authorHandle !== viewerHandle &&
              r.authorHandle !== input.topic.authorHandle;
            const replyActions = viewer.member
              ? `<div class="card__actions">
                  ${
                    r.authorHandle !== viewerHandle
                      ? `<button type="button" class="btn btn--secondary btn--sm" data-js-kudos="true" data-receiver-handle="${esc(r.authorHandle)}" data-topic-id="${input.topic.id}">Send Peer Kudos (+10 Sparks)</button>`
                      : ''
                  }
                  ${
                    canAccept
                      ? `<button type="button" class="btn btn--sm" data-js-accept-reply="${r.id}">Accept Solution (+15 Sparks)</button>`
                      : ''
                  }
                  <button type="button" class="btn btn--secondary btn--sm" data-js-flag-toggle="flag-reply-${r.id}">Report</button>
                </div>
                <form id="flag-reply-${r.id}" class="inline-form" data-js-form="flag-content" data-target-type="reply" data-target-id="${r.id}" hidden>
                  <div class="field">
                    <label for="flag-reply-reason-${r.id}">Moderation reason</label>
                    <input id="flag-reply-reason-${r.id}" name="reason" type="text" maxlength="500" required placeholder="Describe why a steward should review this reply..." />
                  </div>
                  <button type="submit" class="btn btn--sm">Submit Report</button>
                  <p class="form-status" role="status" aria-live="polite"></p>
                </form>
                <p class="form-status" role="status" aria-live="polite"></p>`
              : '';
            return `<article class="card card--reply" data-reply-id="${r.id}">
              <div class="card__meta">
                ${r.isAccepted ? '<span class="pill pill--gold">Accepted Solution (+15 Sparks)</span>' : ''}
                ${r.authorIsAiAgent ? '<span class="pill pill--ai">Hero Agent (AI) Disclosure</span>' : ''}
                <strong>${esc(r.authorDisplayName)}</strong>
                <span>${esc(r.createdAt)}</span>
              </div>
              <p class="reply-body">${esc(r.body)}</p>
              ${replyActions}
            </article>`;
          })
          .join('')}</div>`;

  const replyComposerHtml = viewer.member
    ? `<section class="card card--composer">
        <h2>Post a Reply</h2>
        <form data-js-form="create-reply" data-topic-id="${input.topic.id}" data-topic-author="${esc(input.topic.authorHandle)}" data-has-accepted="${hasAccepted}">
          <div class="field">
            <label for="reply-body">Your Reply</label>
            <textarea id="reply-body" name="body" rows="4" maxlength="20000" required placeholder="Share a constructive solution or follow-up question..."></textarea>
          </div>
          <button type="submit" class="btn">Post Reply</button>
          <p class="form-status" role="status" aria-live="polite"></p>
        </form>
      </section>`
    : renderSignedOutCta(viewer, 'post a reply or award Peer Kudos');

  const body = `
    <section class="hero">
      <p><a href="/halls/${esc(input.topic.hallSlug)}">Back to ${esc(input.topic.hallTitle)}</a></p>
      <div class="card__meta hero__meta-row">
        ${input.topic.authorIsAiAgent ? '<span class="pill pill--ai">Author is an AI-powered Hero Agent</span>' : ''}
        <span>Posted by ${esc(input.topic.authorDisplayName)}</span>
      </div>
      <h1>${esc(input.topic.title)}</h1>
      <p class="hero__body">${esc(input.topic.body)}</p>
      ${topicActionsHtml}
    </section>
    <h2 id="replies-count-heading" class="section-head">Replies (${input.replies.length})</h2>
    ${repliesHtml}
    ${replyComposerHtml}
  `;

  return renderLayout({
    title: input.topic.title,
    description: `${input.topic.title} in ${input.topic.hallTitle}. Discuss with Colorado founders on Guildalf.`.slice(0, 155),
    activeNav: 'home',
    pathWithQuery: `/topics/${input.topic.id}`,
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer,
    body,
  });
}

export function renderTiersPage(input: {
  selectedTier: string;
  selectedTrack: string;
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
  pathWithQuery?: string;
}): string {
  const viewer = input.viewer ?? defaultViewer(input.mainSiteUrl);
  const tier = getTierByCode(input.selectedTier);
  const track = normalizeTrackParam(input.selectedTrack, 'exploring');

  const rows = CANONICAL_TIERS.map(
    (t) => `<tr>
      <td><strong>${esc(t.label)}</strong></td>
      <td>${esc(t.name)}</td>
      <td>${esc(t.bandLabel)}</td>
      <td>Revenue-Led or Capital-Led crest</td>
      <td><a href="/halls/${esc(t.hallSlug)}">${esc(t.hallSlug)}</a></td>
      <td><a class="tab" aria-current="${t.code === tier.code}" href="/tiers?level=${esc(t.code)}&track=${esc(track)}">Preview ${esc(t.label)}</a></td>
    </tr>`
  ).join('');

  const regionOptions = REGION_SPECS.map(
    (r) =>
      `<option value="${esc(r.id)}" ${viewer.member?.homeRegion === r.id ? 'selected' : ''}>${esc(r.name)} (${esc(r.cities.join(', '))})</option>`
  ).join('');

  const profileCard = viewer.member
    ? `<section id="profile" class="card">
        <h2>Your Guild Profile and Private Stage Calibration</h2>
        <p>Private revenue and funding metrics compute your Level 0 to Level 5 crest on the server and remain strictly excluded from all public views, APIs, and MCP responses. To recalibrate your stage, enter both revenue and capital (enter 0 if none), or leave both blank to update only name, region, or toggles.</p>
        <form method="post" action="/tiers/profile" data-js-form="update-profile">
          <div class="field">
            <label for="profile-display-name">Public Display Name</label>
            <input id="profile-display-name" name="display_name" type="text" maxlength="80" value="${esc(viewer.member.displayName)}" required />
          </div>
          <div class="field">
            <label for="profile-region">Home Colorado Region</label>
            <select id="profile-region" name="home_region">${regionOptions}</select>
          </div>
          <div class="inline-form">
            <div class="field">
              <label for="profile-revenue">Annual Customer Revenue (USD, private server-only)</label>
              <input id="profile-revenue" name="annual_revenue_usd" type="number" min="0" step="any" placeholder="Optional private figure" />
            </div>
            <div class="field">
              <label for="profile-capital">Total Capital Raised (USD, private server-only)</label>
              <input id="profile-capital" name="total_capital_usd" type="number" min="0" step="any" placeholder="Optional private figure" />
            </div>
          </div>
          <div class="check-row">
            <label><input type="checkbox" name="hud_hidden" ${viewer.member.hudHidden ? 'checked' : ''} /> Hide Character HUD</label>
            <label><input type="checkbox" name="sparks_opt_out" ${viewer.member.sparksOptOut ? 'checked' : ''} /> Opt out of public Sparks Karma leaderboards</label>
          </div>
          <button type="submit" class="btn">Save Profile and Stage</button>
          <p class="form-status" role="status" aria-live="polite"></p>
        </form>
      </section>`
    : renderSignedOutCta(viewer, 'calibrate your private Level 0 to Level 5 stage and region profile');

  const body = `
    <section class="hero">
      <h1>Founder Progression Ladder (Level 0 Trailhead to Level 5 14er)</h1>
      <p>Founders advance on <code>max(Annual Customer Revenue, Total Capital Raised)</code>. Private revenue and funding numbers stay strictly server-only and are never exposed publicly.</p>
      <div class="tabs tabs--tight" role="navigation" aria-label="Preview track">
        <a class="tab" href="/tiers?level=${esc(tier.code)}&track=revenue_led" aria-current="${track === 'revenue_led'}">Revenue-Led Track</a>
        <a class="tab" href="/tiers?level=${esc(tier.code)}&track=capital_led" aria-current="${track === 'capital_led'}">Capital-Led Track</a>
        <a class="tab" href="/tiers?level=${esc(tier.code)}&track=exploring" aria-current="${track === 'exploring'}">Exploring Track</a>
      </div>
      <div class="btn-row">
        <a class="btn" href="${esc(input.mainSiteUrl)}/founders/?level=${esc(tier.code)}&track=${esc(toWaitlistTrackParam(track))}#waitlist">Join Waitlist as ${esc(tier.label)} ${esc(tier.name)}</a>
      </div>
    </section>

    <h2 class="section-head">Canonical Stage Bands (Level 0 to Level 5)</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Level</th><th>Tier Name</th><th>Milestone Band</th><th>Public Display</th><th>Peer Hall</th><th>HUD Preview</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>

    <h2 class="section-head">Profile and Privacy Controls</h2>
    ${profileCard}
  `;

  return renderLayout({
    title: 'Level 0 to Level 5',
    description:
      'Explore Decision 131 Level 0 Trailhead through Level 5 14er founder progression tiers, dual tracks, and private dollar guarantees.',
    activeNav: 'tiers',
    pathWithQuery: input.pathWithQuery || `/tiers?level=${encodeURIComponent(tier.code)}&track=${encodeURIComponent(track)}`,
    previewTier: tier.code,
    previewTrack: track,
    overrideHudPreview: true,
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer,
    body,
  });
}

export function renderLeaderboardPage(input: {
  members: readonly (PublicMemberProfile | SegmentedLeaderboardEntry)[];
  segment?: string;
  windowDays?: number;
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
  pathWithQuery?: string;
}): string {
  const segment = input.segment || 'overall';
  const windowDays = input.windowDays || 30;
  const rankScoreHeader =
    segment === 'mentors'
      ? `Mentor Sparks (${windowDays}d)`
      : segment === 'builders'
        ? `PR Sparks (${windowDays}d)`
        : `Rank Sparks (${windowDays}d)`;

  const segmentTabs: Array<{ id: string; label: string }> = [
    { id: 'overall', label: 'Overall' },
    { id: 'newcomers', label: 'Newcomers (Level 0 to Level 1)' },
    { id: 'mentors', label: 'Mentors (1.5x Stage-Down)' },
    { id: 'builders', label: 'OSS Builders' },
    ...REGION_SPECS.map((r) => ({ id: `region:${r.id}`, label: r.name })),
  ];

  const tabsHtml = segmentTabs
    .map(
      (s) =>
        `<a class="tab" href="/leaderboard?segment=${encodeURIComponent(s.id)}&window=${windowDays}" data-lb-segment="${esc(s.id)}" aria-current="${segment === s.id}">${esc(s.label)}</a>`
    )
    .join('');

  const windowHtml = [30, 90]
    .map(
      (w) =>
        `<a class="tab" href="/leaderboard?segment=${encodeURIComponent(segment)}&window=${w}" data-lb-window="${w}" aria-current="${windowDays === w}">${w}-Day Window</a>`
    )
    .join('');

  const rowsHtml =
    input.members.length === 0
      ? `<tr><td colspan="9">No opted-in founder scores recorded for this segment and window yet. Complete Quest Board answers, regional events, or merged PRs to earn Sparks.</td></tr>`
      : input.members
          .map((m, idx) => {
            const renown = 'renown' in m ? m.renown : 0;
            const winSparks = 'windowSparks' in m ? m.windowSparks : m.sparks30d;
            const segSparks = 'segmentSparks' in m ? m.segmentSparks : winSparks;
            return `<tr>
              <td>#${idx + 1}</td>
              <td>${esc(m.displayName)}${m.isAiAgent ? ' <span class="pill pill--ai">Hero Agent (AI)</span>' : ''}</td>
              <td>${esc(formatLevelLabel(m.tierCode))} ${esc(m.tierName)}</td>
              <td>${esc(formatTrackLabel(m.track))}</td>
              <td>${esc(m.homeRegion)}</td>
              <td><strong>${segSparks}</strong></td>
              <td>${winSparks}</td>
              <td>${m.sparks90d}</td>
              <td>${renown}</td>
            </tr>`;
          })
          .join('');

  const body = `
    <section class="hero">
      <h1>Sparks Karma Leaderboard</h1>
      <p>Sparks reward helping fellow builders across rolling 30-day and quarterly windows so newcomers can climb alongside veterans. Stage-Down Mentors (Level 3 to Level 5 helping Level 0 to Level 2) earn 1.5x accepted-solution Sparks. Opt out anytime from your profile HUD.</p>
    </section>

    <div data-js-leaderboard="true" data-active-segment="${esc(segment)}" data-active-window="${windowDays}">
      <h2 class="section-head">Standings by Segment and Window</h2>
      <div class="tabs" role="navigation" aria-label="Leaderboard segments">${tabsHtml}</div>
      <div class="tabs" role="navigation" aria-label="Leaderboard window">${windowHtml}</div>
      <p id="leaderboard-status" class="form-status" role="status" aria-live="polite"></p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Member</th>
              <th>Tier</th>
              <th>Track</th>
              <th>Region</th>
              <th id="lb-segment-col">${esc(rankScoreHeader)}</th>
              <th id="lb-window-col">All ${windowDays}d</th>
              <th>90d Sparks</th>
              <th>Renown</th>
            </tr>
          </thead>
          <tbody id="leaderboard-tbody">${rowsHtml}</tbody>
        </table>
      </div>
    </div>

    <h2 class="section-head">How Sparks Are Earned and Protected</h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Contribution</th><th>Sparks</th><th>Anti-Gaming Guard</th></tr></thead>
        <tbody>
          <tr><td>Merged Open-Source PR</td><td>+${KARMA_WEIGHTS.merged_oss_pr}</td><td>HMAC-SHA256 verified GitHub webhook</td></tr>
          <tr><td>Colorado Region Event Check-In</td><td>+${KARMA_WEIGHTS.region_event}</td><td>HMAC-SHA256 verified Luma or Events webhook</td></tr>
          <tr><td>Accepted Solution (1.5x Stage-Down Mentor Boost)</td><td>+${KARMA_WEIGHTS.accepted_solution} (+8 bonus)</td><td>One award per solved topic; Level 3 to Level 5 assisting Level 0 to Level 2 earns 23 Sparks</td></tr>
          <tr><td>Peer Kudos</td><td>+${KARMA_WEIGHTS.peer_kudos}</td><td>Max ${ANTI_GAMING.peerKudosDailyCap}/day, ${ANTI_GAMING.peerKudosPairWeeklyCap}/week per pair, self-award blocked</td></tr>
          <tr><td>Welcome Newcomer</td><td>+${KARMA_WEIGHTS.welcome_newcomer}</td><td>Diminishes to +${ANTI_GAMING.welcomeNewcomerDiminishingWeight} after ${ANTI_GAMING.welcomeNewcomerDiminishingAfter}/day, max ${ANTI_GAMING.welcomeNewcomerDailyCap}/day</td></tr>
        </tbody>
      </table>
    </div>
  `;

  return renderLayout({
    title: 'Sparks Leaderboard',
    description:
      'View segmented 30-day and 90-day Sparks Karma standings across newcomers, mentors, OSS builders, and seven Colorado regions.',
    activeNav: 'leaderboard',
    pathWithQuery: input.pathWithQuery || `/leaderboard?segment=${encodeURIComponent(segment)}&window=${windowDays}`,
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer: input.viewer,
    body,
  });
}

function renderTrophyIcon(icon: string): string {
  const pathByIcon: Record<string, string> = {
    compass: '<circle cx="12" cy="12" r="9"/><polygon points="15,9 13.5,13.5 9,15 10.5,10.5"/>',
    spark: '<path d="M12 2L14.5 9.5L22 12L14.5 14.5L12 22L9.5 14.5L2 12L9.5 9.5Z"/>',
    hammer: '<path d="M14 4L20 10L17 13L11 7Z"/><path d="M12 8L4 16L6 18L14 10"/>',
    beacon: '<circle cx="12" cy="7" r="3"/><path d="M6 21L10 11H14L18 21Z"/>',
    mountain: '<path d="M3 20L10 7L14 14L17 10L21 20Z"/>',
    flame: '<path d="M12 3C15 7 18 10 18 14A6 6 0 1 1 6 14C6 11 8 8 10 6C10 9 12 10 12 3Z"/>',
    bridge: '<path d="M3 16H21"/><path d="M5 16V10M19 16V10M5 12C9 8 15 8 19 12"/>',
    keystone: '<polygon points="6,4 18,4 16,20 8,20"/>',
  };
  const inner = pathByIcon[icon] || pathByIcon.spark;
  return `<svg class="trophy__icon" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

export function renderTrophiesPage(input: {
  catalog: readonly TrophySpec[];
  earnedBadges: readonly EarnedBadgeRecord[];
  totalRenown: number;
  streak: StreakSummary | null;
  targetHandle: string | null;
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
  pathWithQuery?: string;
}): string {
  const viewer = input.viewer ?? defaultViewer(input.mainSiteUrl);
  const earnedMap = new Map(input.earnedBadges.map((b) => [b.slug, b]));
  const currentStreak = input.streak?.currentStreak ?? 0;
  const longestStreak = input.streak?.longestStreak ?? 0;
  const shieldReady = input.streak ? input.streak.graceShieldAvailable : true;

  const actionsHtml = viewer.member
    ? `<div class="btn-row">
        <button type="button" class="btn" data-js-action="streak-checkin">Weekly Streak Check-In</button>
        <button type="button" class="btn btn--secondary" data-js-action="evaluate-trophies">Evaluate Trophies</button>
      </div>
      <p id="trophy-action-status" class="form-status" role="status" aria-live="polite"></p>`
    : renderSignedOutCta(viewer, 'check in your weekly streak and unlock trophies');

  const cards = input.catalog
    .map((t) => {
      const earned = earnedMap.get(t.slug);
      return `<article class="card trophy-card ${earned ? 'trophy--earned' : ''}" data-trophy-slug="${esc(t.slug)}">
        <div class="trophy__head">
          ${renderTrophyIcon(t.icon)}
          <span class="pill ${earned ? 'pill--gold' : 'pill--light'}" data-trophy-state="true">${earned ? 'Earned' : 'Locked'}</span>
        </div>
        <h3>${esc(t.name)}</h3>
        <div class="card__meta">
          <span class="pill pill--light">${esc(t.category)}</span>
          <span>+${t.renownValue} Renown</span>
          ${earned ? `<span>Unlocked ${esc(earned.earnedAt.slice(0, 10))}</span>` : ''}
        </div>
        <p>${esc(t.description)}</p>
        <p><strong>Unlock:</strong> ${esc(t.criteria)}</p>
      </article>`;
    })
    .join('');

  const body = `
    <section class="hero">
      <h1>Trophy Shelf, Renown, and Streak Forger</h1>
      <p>Permanent Renown honors lasting founder contributions across 8 canonical trophies. Streak Forger bridges at most one missed week per 30-day rolling window with your automatic Grace Shield.</p>
      <div class="kpis">
        <div class="kpi"><strong id="trophy-renown-kpi">${input.totalRenown}</strong><span>Total Renown</span></div>
        <div class="kpi"><strong id="trophy-earned-kpi">${input.earnedBadges.length} / ${input.catalog.length}</strong><span>Trophies Earned</span></div>
        <div class="kpi"><strong id="trophy-streak-kpi">${currentStreak}w</strong><span>Current Streak (Best ${longestStreak}w)</span></div>
        <div class="kpi"><strong id="trophy-shield-kpi">${shieldReady ? 'Ready' : 'Used (30d cooldown)'}</strong><span>Grace Shield</span></div>
      </div>
    </section>

    <h2 class="section-head">${input.targetHandle ? `Member Status (@${esc(input.targetHandle)})` : 'Streak Forger and Trophy Evaluation'}</h2>
    ${actionsHtml}

    <h2 class="section-head">Canonical Trophy Catalog (${input.catalog.length} Badges)</h2>
    <div class="grid">${cards}</div>
  `;

  return renderLayout({
    title: 'Trophies and Streak Forger',
    description:
      'Inspect the 8 canonical Guildalf trophies, permanent Renown scores, and weekly Streak Forger Grace Shield status.',
    activeNav: 'trophies',
    pathWithQuery: input.pathWithQuery || '/trophies',
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer,
    body,
  });
}

export function renderQuestsPage(input: {
  adventures: readonly AdventureSummary[];
  openQuests: readonly TopicSummary[];
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
}): string {
  const viewer = input.viewer ?? defaultViewer(input.mainSiteUrl);

  const adventureCards = input.adventures
    .map((adv) => {
      const formHtml =
        viewer.member && adv.status === 'active'
          ? `<form class="inline-form" data-js-form="contribute-adventure" data-adventure-slug="${esc(adv.slug)}">
              <div class="field">
                <label for="adv-note-${esc(adv.slug)}">Progress note (optional)</label>
                <input id="adv-note-${esc(adv.slug)}" name="note" type="text" maxlength="500" placeholder="PR, demo link, or milestone note" />
              </div>
              <button type="submit" class="btn btn--sm">Contribute (+1)</button>
              <p class="form-status" role="status" aria-live="polite"></p>
            </form>`
          : !viewer.member
            ? '<p class="card__meta">Sign in to contribute progress.</p>'
            : '';

      return `<article class="card">
        <div class="card__meta">
          <span class="pill pill--light">${esc(adv.kind)}</span>
          <span class="pill ${adv.status === 'completed' ? 'pill--gold' : 'pill--ok'}" data-adv-status="true">${esc(adv.status)}</span>
          <span>+${adv.bountySparks} Sparks reward</span>
        </div>
        <h3>${esc(adv.title)}</h3>
        <p>${esc(adv.summary)}</p>
        ${adv.hallSlug ? `<p class="card__meta">Hall: <a href="/halls/${esc(adv.hallSlug)}">${esc(adv.hallSlug)}</a></p>` : ''}
        <div class="progress-wrap">
          <div class="card__meta"><span data-adv-progress-label="true">${adv.currentValue} / ${adv.targetValue} (${adv.progressPct}%)</span></div>
          <progress class="progress-bar" value="${adv.currentValue}" max="${adv.targetValue}" aria-label="${esc(adv.title)} progress"></progress>
        </div>
        ${formHtml}
      </article>`;
    })
    .join('');

  const openQuestCards =
    input.openQuests.length === 0
      ? '<div class="callout"><p>No unclaimed Quest Board threads open right now. <a href="/halls/quest-board">Open the Quest Board hall</a> to post a technical question or demo build.</p></div>'
      : `<div class="grid">${input.openQuests
          .map(
            (q) => `<article class="card">
            <div class="card__meta">
              <span class="pill pill--light">Open Bounty</span>
              <span>by ${esc(q.authorDisplayName)}</span>
              <span>${q.replyCount} replies</span>
            </div>
            <h3><a href="/topics/${q.id}">${esc(q.title)}</a></h3>
            <p>${esc(q.body.slice(0, 160))}${q.body.length > 160 ? '...' : ''}</p>
          </article>`
          )
          .join('')}</div>`;

  const body = `
    <section class="hero">
      <h1>Guild Quests, Raids, and Bounty Board</h1>
      <p>Coordinate across First Ascent onboarding, the Monthly Summit Raid, Weekly Bounty Board answers, and the Colorado Demo Rally to earn Sparks and unlock trophies.</p>
    </section>

    <h2 class="section-head">Active Adventures and Progress</h2>
    <div class="grid">${adventureCards}</div>

    <h2 class="section-head">Open Quest Board Threads (${input.openQuests.length})</h2>
    ${openQuestCards}
  `;

  return renderLayout({
    title: 'Quests and Raids',
    description:
      'Track Guildalf First Ascent onboarding, Monthly Summit Raid, Weekly Bounty Board, and Colorado Demo Rally progress.',
    activeNav: 'quests',
    pathWithQuery: '/quests',
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer,
    body,
  });
}

export function renderSearchPage(input: {
  query: string;
  results: readonly TopicSearchMatch[];
  engine: 'fts5' | 'memory_like';
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
  pathWithQuery?: string;
}): string {
  const resultContent =
    input.results.length === 0
      ? `<div class="callout"><p>${
          input.query
            ? `No matching threads found for "${esc(input.query)}".`
            : 'Enter keywords above to search Guildalf threads with SQLite FTS5.'
        }</p></div>`
      : `<div class="grid">${input.results
          .map(
            (r) => `<article class="card">
            <div class="card__meta">
              <span class="pill pill--light">${esc(r.hallTitle)}</span>
              ${r.authorIsAiAgent ? '<span class="pill pill--ai">Hero Agent (AI) Disclosure</span>' : ''}
              <span>by ${esc(r.authorDisplayName)}</span>
            </div>
            <h3><a href="/topics/${r.id}">${esc(r.title)}</a></h3>
            <p>${esc(r.body.slice(0, 180))}${r.body.length > 180 ? '...' : ''}</p>
          </article>`
          )
          .join('')}</div>`;

  const body = `
    <section class="hero">
      <h1>Search Guild Threads</h1>
      <p>Search across stage halls, Colorado regional hubs, and Quest Board discussions powered by D1 FTS5 full-text indexing (${esc(input.engine)}).</p>
      <form class="inline-form" method="get" action="/search" data-js-form="search">
        <div class="field">
          <label for="search-input">Search topics and halls</label>
          <input id="search-input" name="q" type="search" value="${esc(input.query)}" placeholder="Search Photon Mountain, funding, hardware..." autocomplete="off" />
        </div>
        <button type="submit" class="btn">Search</button>
      </form>
    </section>

    <h2 id="search-results-heading" class="section-head">${
      input.query ? `Search Results (${input.results.length})` : 'Search Results'
    }</h2>
    <div id="search-results-list">${resultContent}</div>
  `;

  return renderLayout({
    title: 'Search Guild Threads',
    description: 'Search Colorado Startups Guildalf discussions across stage halls and regional hubs with FTS5 full-text indexing.',
    activeNav: 'search',
    pathWithQuery: input.pathWithQuery || (input.query ? `/search?q=${encodeURIComponent(input.query)}` : '/search'),
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer: input.viewer,
    body,
  });
}

export function renderMcpPage(input: {
  siteUrl: string;
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
  pathWithQuery?: string;
}): string {
  const mcpUrl = `${input.siteUrl.replace(/\/+$/, '')}/mcp`;
  const clientButtons = ALLOWED_AI_CLIENTS.map(
    (client, idx) =>
      `<button type="button" class="tab" data-js-mcp-client="${esc(client)}" aria-current="${idx === 0}">${esc(client)}</button>`
  ).join('');

  const defaultSnippet = `[mcp_servers.guildalf]\nurl = "${mcpUrl}"\n\n# ChatGPT / Codex CLI (.codex/config.toml)`;

  const toolCards = MCP_TOOLS.map(
    (t) => `<article class="card">
      <div class="card__meta">
        <span class="pill pill--ok">readOnlyHint: true</span>
        <span class="pill pill--light">destructiveHint: false</span>
      </div>
      <h3><code>${esc(t.name)}</code></h3>
      <p>${esc(t.description)}</p>
    </article>`
  ).join('');

  const body = `
    <section class="hero">
      <h1>Connect Your AI Desktop App via MCP</h1>
      <p>Guildalf exposes a read-only Streamable HTTP MCP endpoint at <code>${esc(mcpUrl)}</code> across 13 approved AI clients. Financial metrics stay private across every tool call.</p>
      <div class="btn-row">
        <a class="btn" href="/mcp?format=json">View Discovery JSON (/mcp?format=json)</a>
      </div>
    </section>

    <h2 class="section-head">Supported AI Clients (${ALLOWED_AI_CLIENTS.length} Surfaces)</h2>
    <div class="card" data-js-mcp-helper="true" data-mcp-url="${esc(mcpUrl)}">
      <div class="tabs tabs--tight" role="group" aria-label="Select AI client">${clientButtons}</div>
      <pre id="mcp-config-snippet" class="code-block">${esc(defaultSnippet)}</pre>
      <div class="btn-row">
        <button type="button" class="btn btn--sm" data-js-action="copy-mcp-config">Copy Config</button>
        <p id="mcp-copy-status" class="form-status" role="status" aria-live="polite"></p>
      </div>
    </div>

    <h2 class="section-head">Read-Only MCP Tools (${MCP_TOOLS.length})</h2>
    <div class="grid">${toolCards}</div>

    <h2 class="section-head">Live Endpoint Probe</h2>
    <div class="card">
      <p>Run a live read-only JSON-RPC <code>tools/list</code> call against <code>/mcp</code> from your browser.</p>
      <div class="btn-row">
        <button type="button" class="btn btn--sm" data-js-action="probe-mcp">Test POST /mcp (tools/list)</button>
      </div>
      <pre id="mcp-probe-output" class="code-block">Click "Test POST /mcp (tools/list)" to inspect the live response.</pre>
    </div>
  `;

  return renderLayout({
    title: 'MCP Setup Helper',
    description:
      'Connect ChatGPT Codex, Claude, Antigravity, Devin, OpenCode, and 8 more AI apps to Guildalf via Streamable HTTP MCP.',
    activeNav: 'mcp',
    pathWithQuery: input.pathWithQuery || '/mcp',
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer: input.viewer,
    body,
  });
}

export function renderLoginPage(input: {
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
  pathWithQuery?: string;
}): string {
  const viewer = input.viewer ?? defaultViewer(input.mainSiteUrl);
  const tlsLabel = viewer.pqTlsStatus || 'observe';
  const ssoSection = viewer.webseidonSsoEnabled
    ? `<article class="card">
        <div class="card__meta">
          <span class="pill pill--ok">Optional Federation</span>
          <span class="pill pill--light">ML-DSA-65</span>
        </div>
        <h3>Webseidon PQ Single Sign-On</h3>
        <p>Exchange a verified assertion from <code>${esc(viewer.webseidonIssuer || 'host site')}</code> for a host-only Guildalf session cookie. Guildalf never shares session cookies with the host site.</p>
        <p class="card__meta">Endpoint: <code>POST /auth/webseidon/sso</code></p>
      </article>`
    : `<article class="card">
        <div class="card__meta"><span class="pill pill--light">Standalone Mode</span></div>
        <h3>No Host Website Required</h3>
        <p>This Guild runs standalone with its own isolated D1 auth tables and host-only session cookies.</p>
      </article>`;

  const altButtons = [
    viewer.githubOAuthConfigured ? '<a class="btn" href="/auth/github">Sign in with GitHub</a>' : '',
    viewer.demoModeEnabled
      ? '<form method="post" action="/auth/demo" data-js-action="demo-login"><button type="submit" class="btn btn--secondary">Demo Sign-In</button></form>'
      : '',
  ]
    .filter(Boolean)
    .join('');

  const body = `
    <section class="hero">
      <div class="hero__meta-row">
        <span class="pill pill--light">Post-Quantum Encrypted Logins</span>
        <span class="pill pill--ok">Edge TLS: ${esc(tlsLabel)}</span>
      </div>
      <h1>Sign in to ${esc(viewer.communityName)}</h1>
      <p>Guildalf uses host-only cookies, WebAuthn Level 3 Passkeys (ML-DSA-65 with EdDSA/ES256 fallback), ML-KEM-768 encrypted TOTP MFA, and isolated D1 credentials.</p>
      ${altButtons ? `<div class="btn-row">${altButtons}</div>` : ''}
    </section>

    <section id="pq-token-panel" class="callout" hidden>
      <h2>Complete Email Link Verification</h2>
      <p id="pq-token-status" class="form-status" role="status" aria-live="polite"></p>
      <form id="pq-reset-form" data-js-form="pq-reset-confirm" hidden>
        <div class="field">
          <label for="pq-reset-password">New Password (min 10 chars)</label>
          <input id="pq-reset-password" name="new_password" type="password" autocomplete="new-password" minlength="10" required />
        </div>
        <button type="submit" class="btn">Update Password</button>
      </form>
    </section>

    <h2 class="section-head">Passkey and Email Sign-In</h2>
    <div class="grid">
      <article class="card">
        <div class="card__meta"><span class="pill pill--ok">WebAuthn L3</span></div>
        <h3>Sign in with a Passkey</h3>
        <p>Use Touch ID, Face ID, Windows Hello, or a hardware security key scoped strictly to this Guild host.</p>
        <div class="btn-row">
          <button type="button" class="btn" data-js-action="pq-passkey-login">Sign in with Passkey</button>
        </div>
        <p id="pq-passkey-status" class="form-status" role="status" aria-live="polite"></p>
      </article>

      <article class="card">
        <div class="card__meta"><span class="pill pill--light">Email + Password</span></div>
        <h3>Sign in with Email</h3>
        <form data-js-form="pq-login" method="post" action="/api/auth/login">
          <div class="field">
            <label for="pq-login-email">Email</label>
            <input id="pq-login-email" name="email" type="email" autocomplete="email" required />
          </div>
          <div class="field">
            <label for="pq-login-password">Password (optional for magic link)</label>
            <input id="pq-login-password" name="password" type="password" autocomplete="current-password" />
          </div>
          <button type="submit" class="btn">Continue</button>
          <p class="form-status" role="status" aria-live="polite"></p>
        </form>
      </article>

      <article class="card">
        <div class="card__meta"><span class="pill pill--light">New Member</span></div>
        <h3>Create Standalone Guild Account</h3>
        ${viewer.emailDeliveryEnabled === false ? '<p class="card__meta">Outbound verification email is not configured on this deployment (set <code>RESEND_API_KEY</code> to send inbox links).</p>' : ''}
        <form data-js-form="pq-join" method="post" action="/api/auth/join">
          <div class="field">
            <label for="pq-join-email">Email</label>
            <input id="pq-join-email" name="email" type="email" autocomplete="email" required />
          </div>
          <div class="field">
            <label for="pq-join-name">Public Display Name</label>
            <input id="pq-join-name" name="display_name" type="text" maxlength="80" placeholder="Trailhead Builder" />
          </div>
          <div class="field">
            <label for="pq-join-password">Password (optional, min 10 chars)</label>
            <input id="pq-join-password" name="password" type="password" autocomplete="new-password" minlength="10" />
          </div>
          <button type="submit" class="btn btn--secondary">Create Account</button>
          <p class="form-status" role="status" aria-live="polite"></p>
        </form>
      </article>

      ${ssoSection}
    </div>

    <h2 class="section-head">Strict Privacy and Isolation</h2>
    <div class="callout">
      <p>Your email stays strictly inside the isolated auth tables and never appears in public Guild profiles, leaderboards, or MCP tools. Revenue and capital figures never leave server-only storage.</p>
      <p><a href="/.well-known/jwks.json">Inspect public ML-DSA-65 JWKS</a> | <a href="/security">Open Security Settings</a></p>
    </div>
  `;

  return renderLayout({
    title: 'PQ Sign In',
    description:
      'Sign in to Guildalf with WebAuthn Level 3 Passkeys, ML-KEM-768 TOTP MFA, email magic links, GitHub OAuth, or optional Webseidon PQ SSO.',
    activeNav: 'home',
    pathWithQuery: input.pathWithQuery || '/login',
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer,
    body,
  });
}

export function renderSecurityPage(input: {
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
  pathWithQuery?: string;
}): string {
  const viewer = input.viewer ?? defaultViewer(input.mainSiteUrl);
  const totpNote = viewer.totpConfigured
    ? 'ML-KEM-768 envelope encryption is active for TOTP secrets.'
    : 'Configure PQ_KEM_PRIVATE_SEED_V1 on this Worker to enable encrypted TOTP enrollment.';
  const bridgeNote = viewer.badgeBridgeConfigured
    ? 'Outbound signed webhook delivery is configured for PII-free tier crests and badge slugs.'
    : 'No outbound webhook URL is configured; sync runs locally in standalone mode.';

  const signedInNotice = viewer.member
    ? `<p class="card__meta">Signed in as <strong>@${esc(viewer.member.handle)}</strong> (${esc(getTierByCode(viewer.member.tierCode).label)} ${esc(getTierByCode(viewer.member.tierCode).name)}, ${esc(formatTrackLabel(viewer.member.track))} Track).</p>`
    : `<div class="callout"><p><a class="btn" href="/login">Sign in on /login</a> to manage passkeys, TOTP MFA, AI-app connectors, and badge bridge sync.</p></div>`;

  const body = `
    <section class="hero">
      <div class="hero__meta-row">
        <span class="pill pill--light">Host-Only Cookies</span>
        <span class="pill pill--ok">Edge TLS: ${esc(viewer.pqTlsStatus || 'observe')}</span>
      </div>
      <h1>Account Security and Badge Bridge</h1>
      <p>Manage WebAuthn Level 3 Passkeys, ML-KEM-768 encrypted TOTP MFA, OAuth 2.1 AI-app connectors, and the signed one-way Quest Badge Bridge.</p>
      ${signedInNotice}
    </section>

    <h2 class="section-head">Post-Quantum Factors</h2>
    <div class="grid">
      <article class="card">
        <div class="card__meta"><span class="pill pill--ok">WebAuthn L3</span></div>
        <h3>Passkeys</h3>
        <p>Passkeys advertise COSE -49 (ML-DSA-65), -48 (ML-DSA-44), and -50 (ML-DSA-87) with EdDSA and ES256 fallback, locked to this exact Guild hostname.</p>
        <div class="btn-row">
          <button type="button" class="btn btn--sm" data-js-action="pq-passkey-register">Register Passkey</button>
          <button type="button" class="btn btn--secondary btn--sm" data-js-action="pq-passkey-list">Refresh List</button>
        </div>
        <p id="sec-passkey-status" class="form-status" role="status" aria-live="polite"></p>
      </article>

      <article class="card">
        <div class="card__meta"><span class="pill pill--light">ML-KEM-768</span></div>
        <h3>Encrypted TOTP MFA</h3>
        <p>${esc(totpNote)}</p>
        <div class="btn-row">
          <button type="button" class="btn btn--sm" data-js-action="pq-totp-enroll"${viewer.totpConfigured ? '' : ' disabled'}>Enroll TOTP</button>
        </div>
        <div id="sec-totp-details" hidden>
          <p class="card__meta">Secret: <code id="sec-totp-secret"></code></p>
          <p class="card__meta">URI: <code id="sec-totp-uri"></code></p>
          <form data-js-form="pq-totp-confirm">
            <div class="field">
              <label for="sec-totp-code">6-digit authenticator code</label>
              <input id="sec-totp-code" name="code" type="text" inputmode="numeric" maxlength="8" required />
            </div>
            <button type="submit" class="btn btn--sm">Confirm TOTP</button>
          </form>
          <div id="sec-totp-recovery" hidden></div>
        </div>
        <p id="sec-totp-status" class="form-status" role="status" aria-live="polite"></p>
      </article>

      <article class="card">
        <div class="card__meta"><span class="pill pill--light">OAuth 2.1 PKCE</span></div>
        <h3>AI-App Connectors</h3>
        <p>Link supported AI desktop and CLI apps via OAuth 2.1 PKCE/DCR or one-time pairing codes without sharing your password.</p>
        <div class="btn-row">
          <a class="btn btn--secondary btn--sm" href="/mcp">Open MCP Setup</a>
          <a class="btn btn--secondary btn--sm" href="/.well-known/oauth-authorization-server">OAuth Metadata</a>
        </div>
      </article>

      <article class="card">
        <div class="card__meta"><span class="pill pill--ok">PII-Free Bridge</span></div>
        <h3>Quest and Tier Badge Bridge</h3>
        <p>${esc(bridgeNote)}</p>
        <p class="card__meta">Payload includes tier label, track, renown, and badge slugs only. Zero emails and zero dollar figures.</p>
        <div class="btn-row">
          <button type="button" class="btn btn--sm" data-js-action="bridge-badges-sync">Sync Quest and Tier Badges</button>
        </div>
        <p id="sec-bridge-status" class="form-status" role="status" aria-live="polite"></p>
      </article>
    </div>

    <h2 class="section-head">Public Verification Endpoints</h2>
    <div class="callout">
      <p><a href="/.well-known/jwks.json"><code>/.well-known/jwks.json</code></a> | <a href="/api/auth/status"><code>/api/auth/status</code></a> | <a href="/.well-known/oauth-protected-resource"><code>/.well-known/oauth-protected-resource</code></a></p>
    </div>
  `;

  return renderLayout({
    title: 'Security and Badge Bridge',
    description:
      'Manage Guildalf post-quantum passkeys, ML-KEM-768 TOTP MFA, OAuth 2.1 AI-app connectors, and the signed PII-free Quest Badge Bridge.',
    activeNav: 'home',
    pathWithQuery: input.pathWithQuery || '/security',
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer,
    body,
  });
}

export function renderNotFoundPage(input: {
  heading: string;
  message: string;
  hudHidden: boolean;
  mainSiteUrl: string;
  viewer?: ViewerContext;
}): string {
  const body = `
    <section class="hero">
      <h1>${esc(input.heading)}</h1>
      <p>${esc(input.message)}</p>
      <div class="btn-row">
        <a class="btn" href="/">Back to Guildalf Halls</a>
      </div>
    </section>
  `;
  return renderLayout({
    title: input.heading,
    description: 'The requested Guildalf hall or discussion thread could not be found.',
    activeNav: 'home',
    pathWithQuery: '/',
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    viewer: input.viewer,
    body,
  });
}
