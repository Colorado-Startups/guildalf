# frozen_string_literal: true
# SPDX-License-Identifier: GPL-2.0-or-later

require "json"

module Communitas
  class LevelsController < ::ApplicationController
    requires_plugin Communitas::PLUGIN_NAME

    skip_before_action :check_xhr, only: [:score_event]
    skip_before_action :verify_authenticity_token, only: [:score_event]
    before_action :ensure_logged_in, only: [:update_self]

    # Public tier-only JSON: never exposes private revenue or capital numbers.
    def show
      user = User.find_by_username(params[:username].to_s)
      raise Discourse::NotFound if user.nil?

      render json: {
        username: user.username,
        communitas: Communitas::KarmaEngine.public_profile_for_user(user)
      }
    end

    # Updates member tier, track, region, and server-only private metrics.
    def update_self
      tier_code = params.require(:tier_code).to_s
      track = params.fetch(:track, "exploring").to_s
      region_id = params.fetch(:region_id, "photon-mountain").to_s

      unless Communitas::KarmaEngine.valid_tier?(tier_code)
        return render json: { error: "invalid_tier_code" }, status: :unprocessable_entity
      end
      unless Communitas::KarmaEngine.valid_track?(track)
        return render json: { error: "invalid_track" }, status: :unprocessable_entity
      end
      unless Communitas::KarmaEngine.valid_region?(region_id)
        return render json: { error: "invalid_region" }, status: :unprocessable_entity
      end

      current_user.custom_fields["communitas_tier"] = tier_code
      current_user.custom_fields["communitas_track"] = track
      current_user.custom_fields["communitas_region"] = region_id

      if params[:private_metrics].present?
        # Stored strictly in a server-only custom field and never returned by public endpoints.
        current_user.custom_fields["communitas_private_metrics_json"] = JSON.generate(params[:private_metrics].to_unsafe_h)
      end

      current_user.save_custom_fields(true)
      synced_group = Communitas::KarmaEngine.sync_level_group!(user: current_user, tier_code: tier_code)

      render json: {
        username: current_user.username,
        synced_group: synced_group,
        communitas: Communitas::KarmaEngine.public_profile_for_user(current_user)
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

      evaluation = Communitas::KarmaEngine.evaluate_award(
        event_type: event_type,
        giver_id: giver&.id,
        receiver_id: receiver.id,
        recent_events: [],
        daily_kudos_cap: SiteSetting.communitas_peer_kudos_daily_cap,
        pair_weekly_kudos_cap: SiteSetting.communitas_peer_kudos_pair_weekly_cap,
        welcome_diminishing_after: SiteSetting.communitas_welcome_diminishing_after
      )

      unless evaluation[:allowed]
        return render json: { status: "rejected", reason: evaluation[:reason] }, status: :unprocessable_entity
      end

      payload = Communitas::KarmaEngine.build_gamification_payload(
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

    def valid_shared_secret?
      expected = SiteSetting.communitas_webhook_shared_secret.to_s
      provided = request.headers["X-Communitas-Bridge-Secret"].to_s
      return false if expected.empty? || provided.empty?

      ActiveSupport::SecurityUtils.secure_compare(
        Digest::SHA256.hexdigest(provided),
        Digest::SHA256.hexdigest(expected)
      )
    end
  end
end
