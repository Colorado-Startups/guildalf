# frozen_string_literal: true
# SPDX-License-Identifier: GPL-2.0-or-later

require "date"
require "time"

module Guildalf
  class KarmaEngine
    # Synced 1-for-1 with blueprints/presets/colorado.yaml and worker/src/domain.ts CANONICAL_TIERS.
    TIERS = {
      "L0" => {
        code: "L0",
        name: "Trailhead",
        band_label: "$0 to $10K",
        min_usd: 0,
        hall_slug: "l0-trailhead",
        group: "guildalf_l0_trailhead",
        tracks: %w[exploring revenue_led capital_led]
      },
      "L1" => {
        code: "L1",
        name: "Foothills",
        band_label: "$10K to $200K",
        min_usd: 10_000,
        hall_slug: "l1-foothills",
        group: "guildalf_l1_foothills",
        tracks: %w[revenue_led capital_led]
      },
      "L2" => {
        code: "L2",
        name: "Basecamp",
        band_label: "$200K to $1M",
        min_usd: 200_000,
        hall_slug: "l2-basecamp",
        group: "guildalf_l2_basecamp",
        tracks: %w[revenue_led capital_led]
      },
      "L3" => {
        code: "L3",
        name: "Timberline",
        band_label: "$1M to $10M",
        min_usd: 1_000_000,
        hall_slug: "l3-timberline",
        group: "guildalf_l3_timberline",
        tracks: %w[revenue_led capital_led]
      },
      "L4" => {
        code: "L4",
        name: "Alpine",
        band_label: "$10M to $100M",
        min_usd: 10_000_000,
        hall_slug: "l4-alpine",
        group: "guildalf_l4_alpine",
        tracks: %w[revenue_led capital_led]
      },
      "L5" => {
        code: "L5",
        name: "14er",
        band_label: "$100M+ / Exit",
        min_usd: 100_000_000,
        hall_slug: "l5-14er",
        group: "guildalf_l5_14er",
        tracks: %w[revenue_led capital_led]
      }
    }.freeze

    TRACKS = %w[exploring revenue_led capital_led].freeze

    REGIONS = %w[
      photon-mountain
      fluxon-ridge
      plasma-prairie
      neuron-basin
      graviton-upland
      therma-mesa
      zeolite-plateau
    ].freeze

    LEGACY_REGION_ALIASES = {
      "space-peak" => "fluxon-ridge",
      "fusion-canyon" => "plasma-prairie",
      "genome-basin" => "neuron-basin",
      "aero-plateau" => "graviton-upland",
      "therma-caldera" => "therma-mesa",
      "helios-mesa" => "zeolite-plateau"
    }.freeze

    def self.normalize_region(region_id)
      key = region_id.to_s
      LEGACY_REGION_ALIASES.fetch(key, key)
    end

    WEIGHTS = {
      "accepted_solution" => 15,
      "peer_kudos" => 10,
      "region_event" => 20,
      "merged_oss_pr" => 25,
      "welcome_newcomer" => 5
    }.freeze

    PRIVATE_METRIC_KEYS = %w[
      private_metric_usd
      guildalf_private_metric_usd
      annual_revenue_usd
      total_capital_usd
      private_metrics
    ].freeze

    DEFAULT_KARMA_WINDOW_DAYS = 30
    DEFAULT_DAILY_KUDOS_CAP = 3
    DEFAULT_PAIR_WEEKLY_KUDOS_CAP = 1
    DEFAULT_WELCOME_DIMINISHING_AFTER = 5
    DEFAULT_WELCOME_DIMINISHED_POINTS = 2
    DEFAULT_WELCOME_DAILY_CAP = 10

    def self.valid_tier?(tier_code)
      TIERS.key?(tier_code.to_s.upcase)
    end

    def self.valid_track?(track)
      TRACKS.include?(track.to_s)
    end

    def self.valid_region?(region_id)
      REGIONS.include?(region_id.to_s)
    end

    def self.parse_finite_non_negative_float(raw_value)
      num =
        if raw_value.is_a?(Numeric)
          raw_value.to_f
        else
          Float(raw_value.to_s.strip, exception: false)
        end
      return nil if num.nil? || !num.finite? || num.negative?

      num
    end

    # Computes canonical progression tier from max(annual_revenue_usd, total_capital_usd).
    def self.compute_progression_tier(annual_revenue_usd:, total_capital_usd:)
      raw_rev = annual_revenue_usd.to_f
      raw_cap = total_capital_usd.to_f
      raise ArgumentError, "Financial metrics must be finite numbers" unless raw_rev.finite? && raw_cap.finite?

      rev = [raw_rev, 0.0].max
      cap = [raw_cap, 0.0].max
      metric = [rev, cap].max

      chosen = TIERS["L0"]
      TIERS.each_value do |tier|
        chosen = tier if metric >= tier[:min_usd]
      end

      track =
        if metric <= 0
          "exploring"
        elsif rev >= cap
          "revenue_led"
        else
          "capital_led"
        end

      { tier: chosen, track: track }
    end

    # Redacts private_metric_usd and all raw dollar keys from any response hash.
    def self.redact_private_fields(record)
      return {} unless record.is_a?(Hash)

      record.each_with_object({}) do |(key, value), clean|
        next if PRIVATE_METRIC_KEYS.include?(key.to_s)

        clean[key] = value.is_a?(Hash) ? redact_private_fields(value) : value
      end
    end

    # Strictly strips private_metric_usd and returns only public tier metadata.
    def self.public_profile(tier_code:, track:, region_id:, sparks_30d: 0, sparks_opt_out: false)
      normalized_code = tier_code.to_s.upcase
      tier = TIERS.fetch(normalized_code, TIERS["L0"])
      safe_track = valid_track?(track) ? track.to_s : "exploring"
      normalized_region = normalize_region(region_id)
      safe_region = valid_region?(normalized_region) ? normalized_region : "photon-mountain"
      opted_out = ActiveModel::Type::Boolean.new.cast(sparks_opt_out) if defined?(::ActiveModel::Type::Boolean)
      opted_out = [true, "true", "1", 1, "t"].include?(sparks_opt_out) if opted_out.nil?
      safe_sparks = opted_out ? 0 : [sparks_30d.to_i, 0].max

      redact_private_fields(
        tier_code: tier[:code],
        tier_name: tier[:name],
        hall_slug: tier[:hall_slug],
        group: tier[:group],
        track: safe_track,
        region_id: safe_region,
        sparks_30d: safe_sparks,
        sparks_opt_out: opted_out
      )
    end

    def self.public_profile_for_user(user)
      if user.nil?
        return public_profile(
          tier_code: "L0",
          track: "exploring",
          region_id: "photon-mountain",
          sparks_30d: 0,
          sparks_opt_out: false
        )
      end

      fields = user.custom_fields || {}
      opt_out = [true, "true", "1", 1, "t"].include?(fields["guildalf_sparks_opt_out"])
      sparks = opt_out ? 0 : rolling_sparks_for_user(user)

      public_profile(
        tier_code: fields["guildalf_tier"] || "L0",
        track: fields["guildalf_track"] || "exploring",
        region_id: fields["guildalf_region"] || "photon-mountain",
        sparks_30d: sparks,
        sparks_opt_out: opt_out
      )
    end

    def self.rolling_sparks_for_user(user)
      return 0 unless defined?(::DiscourseGamification::GamificationScoreEvent)

      window_days =
        if defined?(::SiteSetting)
          [::SiteSetting.guildalf_karma_window_days.to_i, 7].max
        else
          DEFAULT_KARMA_WINDOW_DAYS
        end
      cutoff = Date.today - window_days
      ::DiscourseGamification::GamificationScoreEvent
        .where(user_id: user.id)
        .where("date >= ?", cutoff)
        .where("description LIKE ?", "guildalf:%")
        .sum(:points)
        .to_i
    rescue StandardError
      0
    end

    # Ensures a Discourse user belongs to strictly one L0-L5 tier group.
    def self.sync_level_group!(user:, tier_code:)
      normalized_code = tier_code.to_s.upcase
      raise ArgumentError, "Unknown tier code: #{tier_code}" unless valid_tier?(normalized_code)

      return nil unless defined?(::Group)

      target_group_name = TIERS[normalized_code][:group]
      target_group = ::Group.find_by(name: target_group_name)
      return nil if target_group.nil?

      all_group_names = TIERS.values.map { |entry| entry[:group] }
      all_group_names.each do |group_name|
        next if group_name == target_group_name

        group = ::Group.find_by(name: group_name)
        group.remove(user) if group && group.users.exists?(id: user.id)
      end

      target_group.add(user) unless target_group.users.exists?(id: user.id)
      target_group_name
    end

    # Evaluates anti-gaming caps before bridging into Discourse Gamification score_events.
    def self.evaluate_award(
      event_type:,
      giver_id:,
      receiver_id:,
      recent_events: [],
      receiver_opted_out: false,
      now: Time.now.utc,
      daily_kudos_cap: DEFAULT_DAILY_KUDOS_CAP,
      pair_weekly_kudos_cap: DEFAULT_PAIR_WEEKLY_KUDOS_CAP,
      welcome_diminishing_after: DEFAULT_WELCOME_DIMINISHING_AFTER,
      welcome_daily_cap: DEFAULT_WELCOME_DAILY_CAP
    )
      type = event_type.to_s
      base_points = WEIGHTS[type]
      return { allowed: false, points: 0, reason: "unknown_event_type" } if base_points.nil?

      if receiver_id.nil? || receiver_id.to_s.strip.empty?
        return { allowed: false, points: 0, reason: "missing_receiver" }
      end

      if receiver_opted_out
        return { allowed: false, points: 0, reason: "receiver_opted_out" }
      end

      if !giver_id.nil? && giver_id.to_s == receiver_id.to_s
        return { allowed: false, points: 0, reason: "self_award_blocked" }
      end

      day_cutoff = now - (24 * 60 * 60)
      week_cutoff = now - (7 * 24 * 60 * 60)

      if type == "peer_kudos"
        if giver_id.nil? || giver_id.to_s.strip.empty?
          return { allowed: false, points: 0, reason: "missing_giver" }
        end

        daily_given = recent_events.count do |ev|
          ev[:event_type].to_s == "peer_kudos" &&
            ev[:giver_id].to_s == giver_id.to_s &&
            ev[:occurred_at] >= day_cutoff
        end
        return { allowed: false, points: 0, reason: "daily_kudos_cap_reached" } if daily_given >= daily_kudos_cap

        weekly_pair = recent_events.count do |ev|
          ev[:event_type].to_s == "peer_kudos" &&
            ev[:giver_id].to_s == giver_id.to_s &&
            ev[:receiver_id].to_s == receiver_id.to_s &&
            ev[:occurred_at] >= week_cutoff
        end
        if weekly_pair >= pair_weekly_kudos_cap
          return { allowed: false, points: 0, reason: "pair_weekly_kudos_cap_reached" }
        end
      end

      if type == "welcome_newcomer"
        daily_welcomes = recent_events.count do |ev|
          ev[:event_type].to_s == "welcome_newcomer" &&
            ev[:receiver_id].to_s == receiver_id.to_s &&
            ev[:occurred_at] >= day_cutoff
        end
        return { allowed: false, points: 0, reason: "daily_welcome_cap_reached" } if daily_welcomes >= welcome_daily_cap

        points = daily_welcomes >= welcome_diminishing_after ? DEFAULT_WELCOME_DIMINISHED_POINTS : base_points
        return { allowed: true, points: points, reason: "accepted" }
      end

      { allowed: true, points: base_points, reason: "accepted" }
    end

    def self.build_gamification_payload(user_id:, event_type:, points:, description:, date: Date.today)
      {
        user_id: user_id.to_i,
        date: date.to_s,
        points: points.to_i,
        description: "guildalf:#{event_type}:#{description}"
      }
    end
  end
end
