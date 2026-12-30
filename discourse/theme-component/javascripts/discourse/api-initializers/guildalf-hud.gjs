// SPDX-License-Identifier: GPL-2.0-or-later
// Guildalf Character HUD Glimmer initializer (zero Discourse core fork)

import Component from "@glimmer/component";
import { tracked } from "@glimmer/tracking";
import { on } from "@ember/modifier";
import { action } from "@ember/object";
import { service } from "@ember/service";
import { apiInitializer } from "discourse/lib/api";

const HUD_STORAGE_KEY = "guildalf_hud_hidden";
const DEFAULT_REGION_GAMES_URL = "/c/region-games";

const REGION_LABELS = {
  "photon-mountain": "Photon Mountain",
  "fluxon-ridge": "Fluxon Ridge",
  "plasma-prairie": "Plasma Prairie",
  "neuron-basin": "Neuron Basin",
  "graviton-upland": "Graviton Upland",
  "therma-mesa": "Therma Mesa",
  "zeolite-plateau": "Zeolite Plateau",
};

const TRACK_LABELS = {
  revenue_led: "Revenue-Led",
  capital_led: "Capital-Led",
  exploring: "Exploring",
};

function sanitizeRegionGamesUrl(rawUrl) {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) {
    return DEFAULT_REGION_GAMES_URL;
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    // Fall back to safe relative halls route on invalid URLs.
  }
  return DEFAULT_REGION_GAMES_URL;
}

function readRawHiddenPreference() {
  try {
    return window.localStorage.getItem(HUD_STORAGE_KEY);
  } catch {
    return null;
  }
}

function readHiddenPreference() {
  return readRawHiddenPreference() === "true";
}

function writeHiddenPreference(hidden) {
  try {
    window.localStorage.setItem(HUD_STORAGE_KEY, hidden ? "true" : "false");
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

class GuildalfHud extends Component {
  @service currentUser;

  @tracked isHidden = readHiddenPreference();

  get profile() {
    const raw = this.currentUser?.guildalf || {};
    return {
      tierCode: raw.tier_code || "L0",
      tierName: raw.tier_name || "Trailhead",
      track: raw.track || "exploring",
      sparks30d: Number.isFinite(raw.sparks_30d) ? raw.sparks_30d : 0,
      sparksOptOut: Boolean(raw.sparks_opt_out),
      regionId: raw.region_id || "photon-mountain",
    };
  }

  get tierLabel() {
    return String(this.profile.tierCode).replace(/^L([0-5])$/i, "Level $1");
  }

  get trackLabel() {
    return TRACK_LABELS[this.profile.track] || "Exploring";
  }

  get trackCrestClass() {
    if (this.profile.track === "revenue_led") {
      return "guildalf-hud__crest--revenue";
    }
    if (this.profile.track === "capital_led") {
      return "guildalf-hud__crest--capital";
    }
    return "";
  }

  get regionLabel() {
    return REGION_LABELS[this.profile.regionId] || "Colorado";
  }

  get regionGamesUrl() {
    return sanitizeRegionGamesUrl(settings.guildalf_region_games_url);
  }

  get showTrackCrest() {
    return settings.guildalf_show_track_crest !== false;
  }

  @action
  hideHud() {
    this.isHidden = true;
    writeHiddenPreference(true);
  }

  @action
  showHud() {
    this.isHidden = false;
    writeHiddenPreference(false);
  }

  <template>
    {{#if this.currentUser}}
      {{#if this.isHidden}}
        <div class="guildalf-hud-restore wrap">
          <button
            type="button"
            class="guildalf-hud__toggle"
            aria-expanded="false"
            {{on "click" this.showHud}}
          >
            Show Guildalf HUD
          </button>
        </div>
      {{else}}
        <aside
          class="guildalf-hud wrap"
          aria-label="Guildalf member status"
        >
          <div class="guildalf-hud__stats">
            <span class="guildalf-hud__pill guildalf-hud__tier">
              {{this.tierLabel}} {{this.profile.tierName}}
            </span>

            {{#if this.showTrackCrest}}
              <span
                class="guildalf-hud__pill {{this.trackCrestClass}}"
                title="Founder track crest (private_metric_usd stays private)"
              >
                {{this.trackLabel}}
              </span>
            {{/if}}

            <span
              class="guildalf-hud__pill guildalf-hud__sparks"
              title="30-day resetting Sparks Karma"
            >
              {{#if this.profile.sparksOptOut}}
                Sparks Opted Out
              {{else}}
                {{this.profile.sparks30d}} Sparks (30d)
              {{/if}}
            </span>

            <span class="guildalf-hud__pill">
              Region: {{this.regionLabel}}
            </span>
          </div>

          <div class="guildalf-hud__actions">
            <a
              class="guildalf-hud__games-link"
              href={{this.regionGamesUrl}}
            >
              Region Games
            </a>
            <button
              type="button"
              class="guildalf-hud__toggle"
              aria-label="Hide Guildalf HUD"
              aria-expanded="true"
              {{on "click" this.hideHud}}
            >
              Hide HUD
            </button>
          </div>
        </aside>
      {{/if}}
    {{/if}}
  </template>
}

export default apiInitializer("1.14.0", (api) => {
  if (settings.guildalf_hud_default_visible === false && readRawHiddenPreference() === null) {
    writeHiddenPreference(true);
  }
  api.renderInOutlet("above-main-container", GuildalfHud);
});
