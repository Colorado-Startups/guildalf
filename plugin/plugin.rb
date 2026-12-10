# frozen_string_literal: true

# name: discourse-communitas
# about: Gamified L0-L5 founder tiers, private-dollar protection, and 30-day resetting Sparks Karma bridge for Discourse
# version: 0.1.0
# authors: Colorado Startups
# url: https://github.com/Colorado-Startups/communitas
# license: GPL-2.0

enabled_site_setting :communitas_enabled

after_initialize do
  module ::Communitas
    PLUGIN_NAME = "discourse-communitas"

    class Engine < ::Rails::Engine
      engine_name PLUGIN_NAME
      isolate_namespace Communitas
    end
  end

  require_relative "lib/communitas/karma_engine"
  require_relative "app/controllers/communitas/levels_controller"

  register_user_custom_field_type("communitas_tier", :string)
  register_user_custom_field_type("communitas_track", :string)
  register_user_custom_field_type("communitas_region", :string)
  # Server-only private metrics field: never allowlist in public user custom fields.
  register_user_custom_field_type("communitas_private_metrics_json", :string)

  Communitas::Engine.routes.draw do
    get "/levels/:username" => "levels#show"
    put "/levels/self" => "levels#update_self"
    post "/score-event" => "levels#score_event"
  end

  Discourse::Application.routes.append do
    mount ::Communitas::Engine, at: "/communitas"
  end

  add_to_serializer(:current_user, :communitas) do
    Communitas::KarmaEngine.public_profile_for_user(object)
  end

  add_to_serializer(:user_card, :communitas) do
    Communitas::KarmaEngine.public_profile_for_user(object)
  end
end
