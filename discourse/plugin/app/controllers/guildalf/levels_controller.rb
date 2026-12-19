# frozen_string_literal: true
# SPDX-License-Identifier: GPL-2.0-or-later

require "digest"
require "time"

module Guildalf
  class LevelsController < ::ApplicationController
    requires_plugin Guildalf::PLUGIN_NAME

    skip_before_action :check_xhr, only: [:score_event]
    skip_before_action :verify_authenticity_token, only: [:score_event]
    before_action :ensure_logged_in, only: [:update_self]

    # Public tier-only JSON: never exposes private_metric_usd or raw dollar figures.
    def show
      user = User.find_by_username(params[:username].to_s)
      raise Discourse::NotFound if user.nil?
      guardian.ensure_can_see_profile!(user)

      render json: {
        username: user.username,
        guildalf: Guildalf::KarmaEngine.public_profile_for_user(user)
      }
    end

    # Updates member tier, track, region, opt-out preference, and server-only private_metric_usd.
    def update_self
      region_id = Guildalf::KarmaEngine.normalize_region(params.fetch(:region_id, current_user.custom_fields["guildalf_region"] || "photon-mountain"))
      unless Guildalf::KarmaEngine.valid_region?(region_id)
        return render json: { error: "invalid_region" }, status: :unprocessable_entity
      end

      tier_code, track, private_metric_usd, metric_error = resolve_tier_update_params
      if metric_error
        return render json: { error: metric_error }, status: :unprocessable_entity
      end
      unless Guildalf::KarmaEngine.valid_tier?(tier_code)
        return render json: { error: "invalid_tier_code" }, status: :unprocessable_entity
      end
      unless Guildalf::KarmaEngine.valid_track?(track)
        return render json: { error: "invalid_track" }, status: :unprocessable_entity
      end

      current_user.custom_fields["guildalf_tier"] = tier_code
      current_user.custom_fields["guildalf_track"] = track
      current_user.custom_fields["guildalf_region"] = region_id

      unless private_metric_usd.nil?
        # Stored strictly in a server-only custom field and never returned by public endpoints.
        current_user.custom_fields["guildalf_private_metric_usd"] = private_metric_usd
      end

      if params.key?(:sparks_opt_out)
        current_user.custom_fields["guildalf_sparks_opt_out"] = boolean_cast(params[:sparks_opt_out])
      end

      current_user.save_custom_fields(true)
      synced_group = Guildalf::KarmaEngine.sync_level_group!(user: current_user, tier_code: tier_code)

      render json: {
        username: current_user.username,
        synced_group: synced_group,
        guildalf: Guildalf::KarmaEngine.public_profile_for_user(current_user)
      }
    end

    # Bridges verified Worker/plugin Karma awards into Discourse Gamification score_events.
    def score_event
      unless valid_shared_secret?
        return render json: { error: "unauthorized" }, status: :unauthorized
      end

      receiver = User.find_by_username(params.require(:username).to_s)
      return render json: { error: "user_not_found" }, status: :not_found if receiver.nil?

      giver = params[:giver_username].present? ? User.find_by_username(params[:giver_username].to_s) : nil
      event_type = params.require(:event_type).to_s
      description = params.fetch(:description, event_type).to_s
      receiver_opted_out = boolean_cast(receiver.custom_fields["guildalf_sparks_opt_out"])
      lock_key = "guildalf:score_event:#{giver&.id || receiver.id}"

      outcome = with_score_event_lock(lock_key) do
        with_db_transaction do
          now = Time.now.utc
          recent_events = load_recent_events_for_award(
            event_type: event_type,
            giver_id: giver&.id,
            receiver_id: receiver.id,
            now: now
          )

          evaluation = Guildalf::KarmaEngine.evaluate_award(
            event_type: event_type,
            giver_id: giver&.id,
            receiver_id: receiver.id,
            recent_events: recent_events,
            receiver_opted_out: receiver_opted_out,
            now: now,
            daily_kudos_cap: SiteSetting.guildalf_peer_kudos_daily_cap,
            pair_weekly_kudos_cap: SiteSetting.guildalf_peer_kudos_pair_weekly_cap,
            welcome_diminishing_after: SiteSetting.guildalf_welcome_diminishing_after,
            welcome_daily_cap: SiteSetting.guildalf_welcome_daily_cap
          )

          unless evaluation[:allowed]
            next { ok: false, reason: evaluation[:reason] }
          end

          payload = Guildalf::KarmaEngine.build_gamification_payload(
            user_id: receiver.id,
            event_type: event_type,
            points: evaluation[:points],
            description: description,
            date: now.to_date
          )

          if defined?(::DiscourseGamification::GamificationScoreEvent)
            ::DiscourseGamification::GamificationScoreEvent.create!(
              user_id: payload[:user_id],
              date: Date.parse(payload[:date]),
              points: payload[:points],
              description: payload[:description]
            )
          end

          if event_type == "peer_kudos" && giver
            record_peer_kudos_event!(giver_id: giver.id, receiver_id: receiver.id, now: now)
          end

          { ok: true, payload: payload }
        end
      end

      unless outcome[:ok]
        return render json: { status: "rejected", reason: outcome[:reason] }, status: :unprocessable_entity
      end

      render json: { status: "awarded", score_event: outcome[:payload] }, status: :created
    end

    private

    def with_score_event_lock(lock_key, &block)
      if defined?(::DistributedMutex)
        ::DistributedMutex.synchronize(lock_key, &block)
      else
        yield
      end
    end

    def with_db_transaction(&block)
      if defined?(::ActiveRecord::Base)
        ::ActiveRecord::Base.transaction(&block)
      else
        yield
      end
    end

    def boolean_cast(value)
      if defined?(::ActiveModel::Type::Boolean)
        ::ActiveModel::Type::Boolean.new.cast(value)
      else
        [true, "true", "1", 1, "t"].include?(value)
      end
    end

    def resolve_tier_update_params
      has_financials =
        params.key?(:annual_revenue_usd) ||
        params.key?(:total_capital_usd) ||
        params.key?(:private_metric_usd)

      if has_financials
        rev =
          if params.key?(:annual_revenue_usd)
            Guildalf::KarmaEngine.parse_finite_non_negative_float(params[:annual_revenue_usd])
          else
            0.0
          end
        cap =
          if params.key?(:total_capital_usd)
            Guildalf::KarmaEngine.parse_finite_non_negative_float(params[:total_capital_usd])
          else
            0.0
          end
        explicit_metric =
          if params.key?(:private_metric_usd) && !params[:private_metric_usd].nil?
            Guildalf::KarmaEngine.parse_finite_non_negative_float(params[:private_metric_usd])
          else
            0.0
          end

        if rev.nil? || cap.nil? || explicit_metric.nil?
          return [nil, nil, nil, "invalid_private_metric"]
        end

        max_metric = [rev, cap, explicit_metric].max
        return [nil, nil, nil, "invalid_private_metric"] unless max_metric.finite?

        metric = max_metric.round

        if params.key?(:annual_revenue_usd) || params.key?(:total_capital_usd)
          computed = Guildalf::KarmaEngine.compute_progression_tier(
            annual_revenue_usd: rev,
            total_capital_usd: cap
          )
          return [computed[:tier][:code], computed[:track], metric, nil]
        end

        computed = Guildalf::KarmaEngine.compute_progression_tier(
          annual_revenue_usd: metric,
          total_capital_usd: 0
        )
        track = params.fetch(:track, computed[:track]).to_s
        return [computed[:tier][:code], track, metric, nil]
      end

      tier_code = params.require(:tier_code).to_s.upcase
      track = params.fetch(:track, "exploring").to_s
      [tier_code, track, nil, nil]
    end

    def load_recent_events_for_award(event_type:, giver_id:, receiver_id:, now:)
      case event_type.to_s
      when "welcome_newcomer"
        load_today_welcome_events(receiver_id: receiver_id, now: now)
      when "peer_kudos"
        load_peer_kudos_events(giver_id: giver_id, now: now)
      else
        []
      end
    end

    def load_today_welcome_events(receiver_id:, now:)
      return [] unless defined?(::DiscourseGamification::GamificationScoreEvent)

      ::DiscourseGamification::GamificationScoreEvent
        .where(user_id: receiver_id, date: now.to_date)
        .where("description LIKE ?", "guildalf:welcome_newcomer:%")
        .map do |row|
          ts = row.respond_to?(:created_at) && row.created_at ? row.created_at.utc : now
          {
            event_type: "welcome_newcomer",
            receiver_id: row.user_id,
            occurred_at: ts
          }
        end
    end

    def peer_kudos_store_key(giver_id)
      "peer_kudos_ledger:#{giver_id}"
    end

    def load_peer_kudos_events(giver_id:, now:)
      return [] if giver_id.nil? || !defined?(::PluginStore)

      raw = ::PluginStore.get(Guildalf::PLUGIN_NAME, peer_kudos_store_key(giver_id))
      entries = raw.is_a?(Array) ? raw : []
      week_cutoff = now - (7 * 24 * 60 * 60)

      entries.filter_map do |entry|
        next unless entry.is_a?(Hash)

        ts = Time.iso8601(entry["occurred_at"].to_s).utc
        next if ts < week_cutoff

        {
          event_type: "peer_kudos",
          giver_id: giver_id,
          receiver_id: entry["receiver_id"],
          occurred_at: ts
        }
      rescue ArgumentError
        nil
      end
    end

    def record_peer_kudos_event!(giver_id:, receiver_id:, now:)
      return if giver_id.nil? || !defined?(::PluginStore)

      week_cutoff = now - (7 * 24 * 60 * 60)
      key = peer_kudos_store_key(giver_id)
      raw = ::PluginStore.get(Guildalf::PLUGIN_NAME, key)
      entries = raw.is_a?(Array) ? raw : []

      pruned = entries.select do |entry|
        next false unless entry.is_a?(Hash)

        ts = Time.iso8601(entry["occurred_at"].to_s).utc
        ts >= week_cutoff
      rescue ArgumentError
        false
      end

      pruned << {
        "receiver_id" => receiver_id,
        "occurred_at" => now.iso8601
      }
      ::PluginStore.set(Guildalf::PLUGIN_NAME, key, pruned)
    end

    def valid_shared_secret?
      expected = SiteSetting.guildalf_webhook_shared_secret.to_s
      provided = request.headers["X-Guildalf-Bridge-Secret"].to_s
      return false if expected.empty? || provided.empty?

      ActiveSupport::SecurityUtils.secure_compare(
        Digest::SHA256.hexdigest(provided),
        Digest::SHA256.hexdigest(expected)
      )
    end
  end
end
