# frozen_string_literal: true
# SPDX-License-Identifier: GPL-2.0-or-later

require "digest"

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

      render json: {
        username: user.username,
        guildalf: Guildalf::KarmaEngine.public_profile_for_user(user)
      }
    end

    # Updates member tier, track, region, opt-out preference, and server-only private_metric_usd.
    def update_self
      region_id = params.fetch(:region_id, current_user.custom_fields["guildalf_region"] || "photon-mountain").to_s
      unless Guildalf::KarmaEngine.valid_region?(region_id)
        return render json: { error: "invalid_region" }, status: :unprocessable_entity
      end

      tier_code, track, private_metric_usd = resolve_tier_update_params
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
        current_user.custom_fields["guildalf_sparks_opt_out"] = ActiveModel::Type::Boolean.new.cast(params[:sparks_opt_out])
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
      receiver_opted_out = ActiveModel::Type::Boolean.new.cast(receiver.custom_fields["guildalf_sparks_opt_out"])

      evaluation = Guildalf::KarmaEngine.evaluate_award(
        event_type: event_type,
        giver_id: giver&.id,
        receiver_id: receiver.id,
        recent_events: [],
        receiver_opted_out: receiver_opted_out,
        daily_kudos_cap: SiteSetting.guildalf_peer_kudos_daily_cap,
        pair_weekly_kudos_cap: SiteSetting.guildalf_peer_kudos_pair_weekly_cap,
        welcome_diminishing_after: SiteSetting.guildalf_welcome_diminishing_after,
        welcome_daily_cap: SiteSetting.guildalf_welcome_daily_cap
      )

      unless evaluation[:allowed]
        return render json: { status: "rejected", reason: evaluation[:reason] }, status: :unprocessable_entity
      end

      payload = Guildalf::KarmaEngine.build_gamification_payload(
        user_id: receiver.id,
        event_type: event_type,
        points: evaluation[:points],
        description: description
      )

      if defined?(::DiscourseGamification::GamificationScoreEvent)
        ::DiscourseGamification::GamificationScoreEvent.create!(
          user_id: payload[:user_id],
          date: Date.parse(payload[:date]),
          points: payload[:points],
          description: payload[:description]
        )
      end

      render json: { status: "awarded", score_event: payload }, status: :created
    end

    private

    def resolve_tier_update_params
      has_financials =
        params.key?(:annual_revenue_usd) ||
        params.key?(:total_capital_usd) ||
        params.key?(:private_metric_usd)

      if has_financials
        rev = params.fetch(:annual_revenue_usd, 0).to_f
        cap = params.fetch(:total_capital_usd, 0).to_f
        explicit_metric = params[:private_metric_usd]&.to_f
        metric = [rev, cap, explicit_metric || 0.0].max.round

        if params.key?(:annual_revenue_usd) || params.key?(:total_capital_usd)
          computed = Guildalf::KarmaEngine.compute_progression_tier(
            annual_revenue_usd: rev,
            total_capital_usd: cap
          )
          return [computed[:tier][:code], computed[:track], metric]
        end

        computed = Guildalf::KarmaEngine.compute_progression_tier(
          annual_revenue_usd: metric,
          total_capital_usd: 0
        )
        track = params.fetch(:track, computed[:track]).to_s
        return [computed[:tier][:code], track, metric]
      end

      tier_code = params.require(:tier_code).to_s.upcase
      track = params.fetch(:track, "exploring").to_s
      [tier_code, track, nil]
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
