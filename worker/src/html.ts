// SPDX-License-Identifier: Apache-2.0
// Zero-JS progressive SSR HTML views in Brand Navy (#001970) light-only theme with zero em/en dashes.

import {
  ALLOWED_AI_CLIENTS,
  ANTI_GAMING,
  CANONICAL_TIERS,
  CO_BRAND_LINE,
  KARMA_WEIGHTS,
  REGION_SPECS,
  type PublicMemberProfile,
  getTierByCode,
} from './domain.ts';
import type { CommunityOverviewStats, HallSummary, ReplySummary, TopicSummary } from './db.ts';

function esc(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const CSS = `
:root {
  --navy: #001970;
  --cobalt: #005de0;
  --red: #c3002f;
  --gold: #c49a14;
  --bg: #f8faff;
  --surface: #ffffff;
  --surface-alt: #eef3fc;
  --border: #ccd7ee;
  --ink: #0f1c42;
  --muted: #465475;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: var(--bg);
  color: var(--ink);
  line-height: 1.5;
}
a { color: var(--cobalt); text-decoration: none; }
a:hover, a:focus-visible { text-decoration: underline; }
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
.pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 0.82rem;
  background: rgba(255,255,255,0.14);
  color: #ffffff;
}
.pill--gold { background: var(--gold); color: #161820; }
.pill--ai { background: var(--surface-alt); color: var(--navy); border: 1px solid var(--border); }
.pill--light { background: var(--surface-alt); color: var(--navy); border: 1px solid var(--border); }
.hud a { color: #dbeafe; font-weight: 600; }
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
.brand { font-size: 1.15rem; font-weight: 800; color: var(--navy); }
.brand span { color: var(--cobalt); }
.nav__links { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; }
.nav__links a { color: var(--ink); font-weight: 600; padding: 6px 10px; border-radius: 8px; }
.nav__links a[aria-current="page"] { background: var(--surface-alt); color: var(--navy); }
main { padding: 28px 0 48px; }
.hero {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 24px;
  margin-bottom: 24px;
}
.hero h1 { margin: 0 0 8px; color: var(--navy); font-size: clamp(1.5rem, 3vw, 2.1rem); }
.hero p { margin: 0; color: var(--muted); max-width: 68ch; }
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
.tabs { display: flex; flex-wrap: wrap; gap: 8px; margin: 20px 0 16px; }
.tab {
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--navy);
  font-weight: 600;
  font-size: 0.9rem;
}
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
  gap: 8px;
}
.card h2, .card h3 { margin: 0; color: var(--navy); font-size: 1.05rem; }
.card p { margin: 0; color: var(--muted); font-size: 0.92rem; }
.card__meta { font-size: 0.82rem; color: var(--muted); display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.section-head { margin: 28px 0 12px; color: var(--navy); font-size: 1.25rem; }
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
.btn {
  display: inline-block;
  padding: 9px 14px;
  border-radius: 8px;
  background: var(--navy);
  color: #ffffff;
  font-weight: 600;
  font-size: 0.9rem;
  border: 0;
  cursor: pointer;
}
.btn:hover { background: var(--cobalt); text-decoration: none; }
footer {
  border-top: 1px solid var(--border);
  padding: 20px 0 32px;
  color: var(--muted);
  font-size: 0.88rem;
}
`;

function renderLayout(options: {
  title: string;
  activeNav: 'home' | 'tiers' | 'leaderboard';
  pathWithQuery: string;
  previewTier?: string;
  previewTrack?: string;
  hudHidden?: boolean;
  mainSiteUrl: string;
  body: string;
}): string {
  const tier = getTierByCode(options.previewTier);
  const trackLabel =
    options.previewTrack === 'capital_led'
      ? 'Capital-Led'
      : options.previewTrack === 'revenue_led'
        ? 'Revenue-Led'
        : 'Exploring';

  const baseCleanPath = options.pathWithQuery.split('?')[0] || '/';
  const hudToggleHref = options.hudHidden ? `${baseCleanPath}` : `${baseCleanPath}?hud=off`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(options.title)} | Guildalf on Colorado Startups</title>
  <style>${CSS}</style>
</head>
<body>
  ${
    options.hudHidden
      ? `<div class="hud"><div class="wrap hud__inner"><span>Character HUD hidden.</span><a href="${esc(hudToggleHref)}">Show Character HUD</a></div></div>`
      : `<aside class="hud" aria-label="Founder Character HUD">
    <div class="wrap hud__inner">
      <div class="hud__badges">
        <span class="pill pill--gold">${esc(tier.code)} ${esc(tier.name)}</span>
        <span class="pill">${esc(trackLabel)} Track</span>
        <span class="pill">30d Sparks: 0</span>
        <span class="pill">Region: Photon Mountain</span>
      </div>
      <div class="hud__badges">
        <a href="${esc(options.mainSiteUrl)}/#regions">Region Games (#1 to #6)</a>
        <a href="/tiers">Change Level</a>
        <a href="${esc(hudToggleHref)}">Hide HUD</a>
      </div>
    </div>
  </aside>`
  }
  <header class="nav">
    <div class="wrap nav__inner">
      <a class="brand" href="/">Guildalf <span>Colorado Startups</span></a>
      <nav class="nav__links" aria-label="Community navigation">
        <a href="/" ${options.activeNav === 'home' ? 'aria-current="page"' : ''}>Guild Halls</a>
        <a href="/tiers" ${options.activeNav === 'tiers' ? 'aria-current="page"' : ''}>Levels (L0-L5)</a>
        <a href="/leaderboard" ${options.activeNav === 'leaderboard' ? 'aria-current="page"' : ''}>Sparks Leaderboard</a>
        <a href="/mcp">MCP (/mcp)</a>
        <a href="${esc(options.mainSiteUrl)}/">Colorado Startups</a>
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
  hudHidden: boolean;
  mainSiteUrl: string;
  stats: CommunityOverviewStats;
  halls: readonly HallSummary[];
  topics: readonly TopicSummary[];
}): string {
  const activeTab = ['all', 'level', 'region', 'guild'].includes(input.tab) ? input.tab : 'all';
  const filteredHalls =
    activeTab === 'all' ? input.halls : input.halls.filter((h) => h.category === activeTab);

  const hallCards = filteredHalls
    .map((h) => {
      const badge =
        h.category === 'level'
          ? `Stage Room: ${h.tierCode || 'Stage'}`
          : h.category === 'region'
            ? 'Regional Hub'
            : 'Guild Hall';
      const coBrand = h.category === 'region' ? `<p><strong>${esc(CO_BRAND_LINE)}</strong></p>` : '';
      return `<article class="card">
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
        ${t.authorIsAiAgent ? '<span class="pill pill--ai">AI Agent Disclosure</span>' : ''}
        <span>by ${esc(t.authorDisplayName)}</span>
      </div>
      <h3><a href="/topics/${t.id}">${esc(t.title)}</a></h3>
      <p>${esc(t.body.slice(0, 170))}${t.body.length > 170 ? '...' : ''}</p>
    </article>`
    )
    .join('');

  const body = `
    <section class="hero">
      <h1>Colorado Startups Guild Hall</h1>
      <p>Connect with founders at your exact stage (L0 Trailhead to L5 14er) and across six Colorado regions. Financial dollar metrics stay private; only stage crests and opt-in 30-day Sparks appear publicly.</p>
      <div class="kpis">
        <div class="kpi"><strong>${input.stats.hallsCount}</strong><span>Active Halls</span></div>
        <div class="kpi"><strong>${input.stats.topicsCount}</strong><span>Published Threads</span></div>
        <div class="kpi"><strong>${input.stats.sparks30dTotal}</strong><span>30-Day Sparks</span></div>
        <div class="kpi"><strong>${input.stats.activeRegionsCount}</strong><span>Colorado Regions</span></div>
      </div>
    </section>

    <div class="tabs" role="navigation" aria-label="Filter halls">
      <a class="tab" href="/?tab=all" aria-current="${activeTab === 'all'}">All Halls (${input.halls.length})</a>
      <a class="tab" href="/?tab=level" aria-current="${activeTab === 'level'}">L0-L5 Level Rooms</a>
      <a class="tab" href="/?tab=region" aria-current="${activeTab === 'region'}">6 Colorado Regions</a>
      <a class="tab" href="/?tab=guild" aria-current="${activeTab === 'guild'}">Tavern and Quest Board</a>
    </div>

    <div class="grid">${hallCards}</div>

    <h2 class="section-head">Recent Threads</h2>
    <div class="grid">${topicRows}</div>

    <section class="callout">
      <h2 style="margin-top:0;color:var(--navy)">Connect Your AI Desktop App via MCP</h2>
      <p>Guildalf exposes a read-only Streamable HTTP MCP endpoint at <code>/mcp</code> for approved clients (${esc(ALLOWED_AI_CLIENTS.join(', '))}). Join the founder cohort on <a href="${esc(input.mainSiteUrl)}/founders/#waitlist">coloradostartups.org/founders</a>.</p>
    </section>
  `;

  return renderLayout({
    title: 'Guild Halls',
    activeNav: 'home',
    pathWithQuery: '/',
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    body,
  });
}

export function renderHallPage(input: {
  hall: HallSummary;
  topics: readonly TopicSummary[];
  hudHidden: boolean;
  mainSiteUrl: string;
}): string {
  const topicsHtml =
    input.topics.length === 0
      ? `<div class="callout"><p>No threads posted in <strong>${esc(input.hall.title)}</strong> yet. <a href="${esc(input.mainSiteUrl)}/founders/#waitlist">Join the founders waitlist</a> to kick off this peer room.</p></div>`
      : `<div class="grid">${input.topics
          .map(
            (t) => `<article class="card">
          <div class="card__meta">
            ${t.pinned ? '<span class="pill pill--light">Pinned</span>' : ''}
            ${t.authorIsAiAgent ? '<span class="pill pill--ai">AI Agent Disclosure</span>' : ''}
            <span>${esc(t.authorDisplayName)}</span>
            <span>${t.replyCount} replies</span>
          </div>
          <h3><a href="/topics/${t.id}">${esc(t.title)}</a></h3>
          <p>${esc(t.body)}</p>
        </article>`
          )
          .join('')}</div>`;

  const body = `
    <section class="hero">
      <p><a href="/">Back to all Guild Halls</a></p>
      <h1>${esc(input.hall.title)}</h1>
      <p>${esc(input.hall.summary)}</p>
      ${input.hall.category === 'region' ? `<p style="margin-top:10px;color:var(--navy);font-weight:700">${esc(CO_BRAND_LINE)}</p>` : ''}
    </section>
    ${topicsHtml}
  `;

  return renderLayout({
    title: input.hall.title,
    activeNav: 'home',
    pathWithQuery: `/halls/${input.hall.slug}`,
    previewTier: input.hall.tierCode || 'L0',
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    body,
  });
}

export function renderTopicPage(input: {
  topic: TopicSummary;
  replies: readonly ReplySummary[];
  hudHidden: boolean;
  mainSiteUrl: string;
}): string {
  const repliesHtml =
    input.replies.length === 0
      ? '<p>No replies yet. Solutions marked accepted earn +15 Sparks Karma.</p>'
      : input.replies
          .map(
            (r) => `<article class="card" style="margin-bottom:12px">
          <div class="card__meta">
            ${r.isAccepted ? '<span class="pill pill--gold">Accepted Solution (+15 Sparks)</span>' : ''}
            ${r.authorIsAiAgent ? '<span class="pill pill--ai">AI Agent Disclosure</span>' : ''}
            <strong>${esc(r.authorDisplayName)}</strong>
            <span>${esc(r.createdAt)}</span>
          </div>
          <p>${esc(r.body)}</p>
        </article>`
          )
          .join('');

  const body = `
    <section class="hero">
      <p><a href="/halls/${esc(input.topic.hallSlug)}">Back to ${esc(input.topic.hallTitle)}</a></p>
      <div class="card__meta" style="margin:8px 0">
        ${input.topic.authorIsAiAgent ? '<span class="pill pill--ai">Author is an AI agent</span>' : ''}
        <span>Posted by ${esc(input.topic.authorDisplayName)}</span>
      </div>
      <h1>${esc(input.topic.title)}</h1>
      <p style="margin-top:12px;color:var(--ink)">${esc(input.topic.body)}</p>
    </section>
    <h2 class="section-head">Replies (${input.replies.length})</h2>
    ${repliesHtml}
  `;

  return renderLayout({
    title: input.topic.title,
    activeNav: 'home',
    pathWithQuery: `/topics/${input.topic.id}`,
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    body,
  });
}

export function renderTiersPage(input: {
  selectedTier: string;
  selectedTrack: string;
  hudHidden: boolean;
  mainSiteUrl: string;
}): string {
  const tier = getTierByCode(input.selectedTier);
  const track =
    input.selectedTrack === 'capital_led'
      ? 'capital_led'
      : input.selectedTrack === 'revenue_led'
        ? 'revenue_led'
        : 'exploring';

  const rows = CANONICAL_TIERS.map(
    (t) => `<tr>
      <td><strong>${esc(t.code)}</strong></td>
      <td>${esc(t.name)}</td>
      <td>${esc(t.bandLabel)}</td>
      <td>Revenue-Led or Capital-Led crest</td>
      <td><a href="/halls/${esc(t.hallSlug)}">${esc(t.hallSlug)}</a></td>
      <td><a class="tab" aria-current="${t.code === tier.code}" href="/tiers?level=${esc(t.code)}&track=${esc(track)}">Preview ${esc(t.code)}</a></td>
    </tr>`
  ).join('');

  const body = `
    <section class="hero">
      <h1>Founder Progression Ladder (L0 Trailhead to L5 14er)</h1>
      <p>Founders advance on <code>max(Annual Customer Revenue, Total Capital Raised)</code>. Private revenue and funding numbers are never exposed publicly.</p>
      <div class="tabs" style="margin-bottom:0">
        <a class="tab" href="/tiers?level=${esc(tier.code)}&track=revenue_led" aria-current="${track === 'revenue_led'}">Revenue-Led Track</a>
        <a class="tab" href="/tiers?level=${esc(tier.code)}&track=capital_led" aria-current="${track === 'capital_led'}">Capital-Led Track</a>
        <a class="tab" href="/tiers?level=${esc(tier.code)}&track=exploring" aria-current="${track === 'exploring'}">Exploring Track</a>
      </div>
      <p style="margin-top:14px">
        <a class="btn" href="${esc(input.mainSiteUrl)}/founders/?level=${esc(tier.code)}&track=${esc(track)}#waitlist">Join Waitlist as ${esc(tier.code)} ${esc(tier.name)}</a>
      </p>
    </section>

    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Code</th><th>Tier Name</th><th>Milestone Band</th><th>Public Display</th><th>Peer Hall</th><th>HUD Preview</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;

  return renderLayout({
    title: 'Levels L0-L5',
    activeNav: 'tiers',
    pathWithQuery: '/tiers',
    previewTier: tier.code,
    previewTrack: track,
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    body,
  });
}

export function renderLeaderboardPage(input: {
  members: readonly PublicMemberProfile[];
  hudHidden: boolean;
  mainSiteUrl: string;
}): string {
  const leaderboardBody =
    input.members.length === 0
      ? `<div class="callout"><p>No opted-in founder scores recorded yet. Complete Quest Board answers, Colorado region events, or merged PRs to earn your first 30-day Sparks.</p></div>`
      : `<div class="table-wrap"><table>
          <thead><tr><th>Rank</th><th>Member</th><th>Tier</th><th>Track</th><th>Region</th><th>30d Sparks</th><th>90d Sparks</th></tr></thead>
          <tbody>${input.members
            .map(
              (m, idx) => `<tr>
              <td>#${idx + 1}</td>
              <td>${esc(m.displayName)}</td>
              <td>${esc(m.tierCode)} ${esc(m.tierName)}</td>
              <td>${esc(m.track)}</td>
              <td>${esc(m.homeRegion)}</td>
              <td><strong>${m.sparks30d}</strong></td>
              <td>${m.sparks90d}</td>
            </tr>`
            )
            .join('')}</tbody>
        </table></div>`;

  const body = `
    <section class="hero">
      <h1>Sparks Karma Leaderboard</h1>
      <p>Sparks reward helping fellow builders across rolling 30-day and quarterly windows so newcomers can climb alongside veterans. Opt out anytime from your profile HUD.</p>
    </section>

    ${leaderboardBody}

    <h2 class="section-head">How Sparks Are Earned and Protected</h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Contribution</th><th>Sparks</th><th>Anti-Gaming Guard</th></tr></thead>
        <tbody>
          <tr><td>Merged Open-Source PR</td><td>+${KARMA_WEIGHTS.merged_oss_pr}</td><td>HMAC-SHA256 verified GitHub webhook</td></tr>
          <tr><td>Colorado Region Event Check-In</td><td>+${KARMA_WEIGHTS.region_event}</td><td>HMAC-SHA256 verified Luma or Events webhook</td></tr>
          <tr><td>Accepted Solution</td><td>+${KARMA_WEIGHTS.accepted_solution}</td><td>One award per solved topic</td></tr>
          <tr><td>Peer Kudos</td><td>+${KARMA_WEIGHTS.peer_kudos}</td><td>Max ${ANTI_GAMING.peerKudosDailyCap}/day, ${ANTI_GAMING.peerKudosPairWeeklyCap}/week per pair, self-award blocked</td></tr>
          <tr><td>Welcome Newcomer</td><td>+${KARMA_WEIGHTS.welcome_newcomer}</td><td>Diminishes to +${ANTI_GAMING.welcomeNewcomerDiminishingWeight} after ${ANTI_GAMING.welcomeNewcomerDiminishingAfter}/day, max ${ANTI_GAMING.welcomeNewcomerDailyCap}/day</td></tr>
        </tbody>
      </table>
    </div>
  `;

  return renderLayout({
    title: 'Sparks Leaderboard',
    activeNav: 'leaderboard',
    pathWithQuery: '/leaderboard',
    hudHidden: input.hudHidden,
    mainSiteUrl: input.mainSiteUrl,
    body,
  });
}
