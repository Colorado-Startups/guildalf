# frozen_string_literal: true
# SPDX-License-Identifier: GPL-2.0-or-later

require "time"

module Communitas
  class KarmaEngine
    TIERS = {
      "L0" => { code: "L0", name: "Trailhead", group: "communitas_l0_trailhead" },
      "L1" => { code: "L1", name: "Basecamp", group: "communitas_l1_basecamp" },
      "L2" => { code: "L2", name: "Timberline", group: "communitas_l2_timberline" },
      "L3" => { code: "L3", name: "Ridgeline", group: "communitas_l3_ridgeline" },
      "L4" => { code: "L4", name: "Summit", group: "communitas_l4_summit" },
      "L5" => { code: "L5", name: "14er", group: "communitas_l5_14er" }
    }.freeze

    TRACKS = %w[exploring revenue_led capital_led].freeze

    REGIONS = %w[
      aero-plateau
      fusion-canyon
      genome-basin
      photon-mountain
      space-peak
      therma-mesa
    ].freeze

    WEIGHTS = {
      "accepted_solution" => 15,
      "peer_kudos" => 10,
      "region_event" => 20,
      "merged_oss_pr" => 25,
      "welcome_newcomer" => 5
    }.freeze

    DEFAULT_DAILY_KUDOS_CAP = 3
    DEFAULT_PAIR_WEEKLY_KUDOS_CAP = 1
    DEFAULT_WELCOME_DIMINISHING_AFTER = 5
    DEFAULT_WELCOME_DIMINISHED_POINTS = 2
    DEFAULT_WELCOME_DAILY_CAP = 10

    def self.valid_tier?(tier_code)
      TIERS.key?(tier_code.to_s)
    end

    def self.valid_track?(track)
      TRACKS.include?(track.to_s)
    end

    def self.valid_region?(region_id)
      REGIONS.include?(region_id.to_s)
    end

    # Strictly strips private dollar figures and returns only public tier metadata.
    def self.public_profile(tier_code:, track:, region_id:, sparks_30d: 0)
      tier = TIERS.fetch(tier_code.to_s, TIERS["L0"])
      safe_track = valid_track?(track) ? track.to_s : "exploring"
      safe_region = valid_region?(region_id) ? region_id.to_s : "photon-mountain"

      {
        tier_code: tier[:code],
        tier_name: tier[:name],
        group: tier[:group],
        track: safe_track,
        region_id: safe_region,
        sparks_30d: [sparks_30d.to_i, 0].max
      }
    end

    def self.public_profile_for_user(user)
      return public_profile(tier_code: "L0", track: "exploring", region_id: "photon-mountain", sparks_30d: 0) if user.nil?

      fields = user.custom_fields || {}
      sparks = rolling_sparks_for_user(user)
      public_profile(
        tier_code: fields["communitas_tier"] || "L0",
        track: fields["communitas_track"] || "exploring",
        region_id: fields["communitas_region"] || "photon-mountain",
        sparks_30d: sparks
      )
    end

    def self.rolling_sparks_for_user(user)
      return 0 unless defined?(::DiscourseGamification::GamificationScore)

      window_days = defined?(::SiteSetting) ? ::SiteSetting.communitas_karma_window_days.to_i : 30
      cutoff = Date.today - window_days
      ::DiscourseGamification::GamificationScore
        .where(user_id: user.id)
        .where("date >= ?", cutoff)
        .sum(:score)
        .to_i
    rescue StandardError
      0
    end

    # Ensures a Discourse user belongs to exactly one L0-L5 tier group.
    def self.sync_level_group!(user:, tier_code:)
      raise ArgumentError, "Unknown tier code: #{tier_code}" unless valid_tier?(tier_code)

      target_group_name = TIERS[tier_code][:group]
      all_group_names = TIERS.values.map { |entry| entry[:group] }

      if defined?(::Group)
        all_group_names.each do |group_name|
          group = ::Group.find_by(name: group_name)
          next unless group

          if group_name == target_group_name
            group.add(user) unless group.users.exists?(id: user.id)
          elsif group.users.exists?(id: user.id)
            group.remove(user)
          end
        end
      end

      target_group_name
    end

    # Evaluates anti-gaming caps before bridging into Discourse Gamification score_events.
    def self.evaluate_award(
      event_type:,
      giver_id:,
      receiver_id:,
      recent_events: [],
      now: Time.now.utc,
      daily_kudos_cap: DEFAULT_DAILY_KUDOS_CAP,
      pair_weekly_kudos_cap: DEFAULT_PAIR_WEEKLY_KUDOS_CAP,
      welcome_diminishing_after: DEFAULT_WELCOME_DIMINISHING_AFTER
    )
      type = event_type.to_s
      base_points = WEIGHTS[type]
      return { allowed: false, points: 0, reason: "unknown_event_type" } if base_points.nil?

      if !giver_id.nil? && giver_id.to_s == receiver_id.to_s
        return { allowed: false, points: 0, reason: "self_award_blocked" }
      end

      day_cutoff = now - (24 * 60 * 60)
      week_cutoff = now - (7 * 24 * 60 * 60)

      if type == "peer_kudos"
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
        return { allowed: false, points: 0, reason: "pair_weekly_kudos_cap_reached" } if weekly_pair >= pair_weekly_kudos_cap
      end

      if type == "welcome_newcomer"
        daily_welcomes = recent_events.count do |ev|
          ev[:event_type].to_s == "welcome_newcomer" &&
            ev[:receiver_id].to_s == receiver_id.to_s &&
            ev[:occurred_at] >= day_cutoff
        end
        return { allowed: false, points: 0, reason: "daily_welcome_cap_reached" } if daily_welcomes >= DEFAULT_WELCOME_DAILY_CAP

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
        description: "communitas:#{event_type}:#{description}"
      }
    end
  end
end
