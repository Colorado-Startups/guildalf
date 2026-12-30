# frozen_string_literal: true
# SPDX-License-Identifier: GPL-2.0-or-later

# name: discourse-guildalf
# about: Optional Level 0 to Level 5 founder tiers, private_metric_usd protection, and 30-day resetting Sparks Karma bridge for Discourse
# version: 0.2.0
# authors: Colorado Startups
# url: https://github.com/Colorado-Startups/guildalf
# license: GPL-2.0-or-later

enabled_site_setting :guildalf_enabled

after_initialize do
  module ::Guildalf
    PLUGIN_NAME = "discourse-guildalf"

    class Engine < ::Rails::Engine
      engine_name PLUGIN_NAME
      isolate_namespace Guildalf
    end
  end

  require_relative "lib/guildalf/karma_engine"
  require_relative "app/controllers/guildalf/levels_controller"

  register_user_custom_field_type("guildalf_tier", :string)
  register_user_custom_field_type("guildalf_track", :string)
  register_user_custom_field_type("guildalf_region", :string)
  register_user_custom_field_type("guildalf_sparks_opt_out", :boolean)
  # Server-only private metric field (private_metric_usd): never allowlist in public user custom fields.
  register_user_custom_field_type("guildalf_private_metric_usd", :integer)

  Rails.application.config.filter_parameters |= %i[
    annual_revenue_usd
    total_capital_usd
    private_metric_usd
    guildalf_private_metric_usd
  ]

  Guildalf::Engine.routes.draw do
    get "/levels/:username" => "levels#show"
    put "/levels/self" => "levels#update_self"
    post "/score-event" => "levels#score_event"
  end

  Discourse::Application.routes.append do
    mount ::Guildalf::Engine, at: "/guildalf"
  end

  add_to_serializer(:current_user, :guildalf) do
    Guildalf::KarmaEngine.public_profile_for_user(object)
  end

  add_to_serializer(:user_card, :guildalf) do
    Guildalf::KarmaEngine.public_profile_for_user(object)
  end
end
