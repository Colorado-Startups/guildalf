// SPDX-License-Identifier: GPL-2.0-or-later
// Communitas Character HUD Glimmer initializer (no core Discourse fork)

import Component from "@glimmer/component";
import { tracked } from "@glimmer/tracking";
import { on } from "@ember/modifier";
import { action } from "@ember/object";
import { service } from "@ember/service";
import { apiInitializer } from "discourse/lib/api";

const HUD_STORAGE_KEY = "communitas_hud_hidden";

const REGION_LABELS = {
  "aero-plateau": "Aero Plateau",
  "fusion-canyon": "Fusion Canyon",
  "genome-basin": "Genome Basin",
  "photon-mountain": "Photon Mountain",
  "space-peak": "Space Peak",
  "therma-mesa": "Therma Mesa",
};

const TRACK_LABELS = {
  revenue_led: "Revenue-Led",
  capital_led: "Capital-Led",
  exploring: "Exploring",
};

function readHiddenPreference() {
  try {
    return window.localStorage.getItem(HUD_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function writeHiddenPreference(hidden) {
  try {
    window.localStorage.setItem(HUD_STORAGE_KEY, hidden ? "true" : "false");
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

class CommunitasHud extends Component {
  @service currentUser;

  @tracked isHidden = readHiddenPreference();

  get profile() {
    const raw = this.currentUser?.communitas || {};
    return {
      tierCode: raw.tier_code || "L0",
      tierName: raw.tier_name || "Trailhead",
      track: raw.track || "exploring",
      sparks30d: Number.isFinite(raw.sparks_30d) ? raw.sparks_30d : 0,
      regionId: raw.region_id || "photon-mountain",
    };
  }

  get trackLabel() {
    return TRACK_LABELS[this.profile.track] || "Exploring";
  }

  get trackCrestClass() {
    if (this.profile.track === "revenue_led") {
      return "communitas-hud__crest--revenue";
    }
    if (this.profile.track === "capital_led") {
      return "communitas-hud__crest--capital";
    }
    return "";
  }

  get regionLabel() {
    return REGION_LABELS[this.profile.regionId] || "Colorado";
  }

  get regionGamesUrl() {
    return settings.communitas_region_games_url || "/c/region-games";
  }

  get showTrackCrest() {
    return settings.communitas_show_track_crest !== false;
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
        <div class="communitas-hud-restore wrap">
          <button
            type="button"
            class="communitas-hud__toggle"
            {{on "click" this.showHud}}
          >
            Show Communitas HUD
          </button>
        </div>
      {{else}}
        <aside
          class="communitas-hud wrap"
          aria-label="Communitas member status"
        >
          <div class="communitas-hud__stats">
            <span class="communitas-hud__pill communitas-hud__tier">
              {{this.profile.tierCode}} {{this.profile.tierName}}
            </span>

            {{#if this.showTrackCrest}}
              <span
                class="communitas-hud__pill {{this.trackCrestClass}}"
                title="Founder track crest (private metrics stay hidden)"
              >
                {{this.trackLabel}}
              </span>
            {{/if}}

            <span
              class="communitas-hud__pill communitas-hud__sparks"
              title="30-day resetting Sparks Karma"
            >
              {{this.profile.sparks30d}} Sparks (30d)
            </span>

            <span class="communitas-hud__pill">
              Region: {{this.regionLabel}}
            </span>
          </div>

          <div class="communitas-hud__actions">
            <a
              class="communitas-hud__games-link"
              href={{this.regionGamesUrl}}
            >
              Region Games
            </a>
            <button
              type="button"
              class="communitas-hud__toggle"
              aria-label="Hide Communitas HUD"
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
  if (settings.communitas_hud_default_visible === false && !readHiddenPreference()) {
    writeHiddenPreference(true);
  }
  api.renderInOutlet("above-main-container", CommunitasHud);
});
