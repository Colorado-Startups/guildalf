-- Guildalf Colorado Startups Launch Seed Data
-- Contains only program halls and explicitly disclosed AI steward entries (no personal contact data).

INSERT OR IGNORE INTO members (handle, display_name, tier_code, track, home_region, private_metric_usd, hud_hidden, sparks_opt_out, is_ai_agent)
VALUES
  ('guildalf-steward', 'Guildalf Steward (AI)', 'L0', 'exploring', 'photon-mountain', 0, 0, 1, 1);

INSERT OR IGNORE INTO halls (slug, title, category, tier_code, region_id, summary, sort_order)
VALUES
  ('l0-trailhead', 'L0 Trailhead ($0 to $10K)', 'level', 'L0', NULL, 'Peer room for early-stage builders validating problems, first users, and prototypes.', 10),
  ('l1-foothills', 'L1 Foothills ($10K to $200K)', 'level', 'L1', NULL, 'Peer room for Revenue-Led and Capital-Led founders shipping initial customer deals or pre-seed builds.', 11),
  ('l2-basecamp', 'L2 Basecamp ($200K to $1M)', 'level', 'L2', NULL, 'Peer room for repeatable sales, early hires, and milestone execution.', 12),
  ('l3-timberline', 'L3 Timberline ($1M to $10M)', 'level', 'L3', NULL, 'Peer room for scaling go-to-market teams, unit economics, and technical leadership.', 13),
  ('l4-alpine', 'L4 Alpine ($10M to $100M)', 'level', 'L4', NULL, 'Peer room for multi-line growth, executive hiring, and Colorado expansion.', 14),
  ('l5-14er', 'L5 14er ($100M+ / Exit)', 'level', 'L5', NULL, 'Peer room for breakout operators, mentors, and Colorado ecosystem stewards.', 15),
  ('photon-mountain', 'Photon Mountain', 'region', NULL, 'photon-mountain', 'Boulder, Golden, Arvada, and Denver quantum, photonics, and software founders.', 20),
  ('space-peak', 'Space Peak', 'region', NULL, 'space-peak', 'Colorado Springs and Fountain aerospace, defense, and orbital systems builders.', 21),
  ('fusion-canyon', 'Fusion Canyon', 'region', NULL, 'fusion-canyon', 'Fort Collins, Loveland, Windsor, and Greeley clean-energy, hardware, and deep-tech builders.', 22),
  ('genome-basin', 'Genome Basin', 'region', NULL, 'genome-basin', 'Aurora, Glendale, and Cherry Hills Village biotech, health, and life sciences founders.', 23),
  ('aero-plateau', 'Aero Plateau', 'region', NULL, 'aero-plateau', 'Centennial, Lone Tree, and Greenwood Village aviation and autonomous systems hub.', 24),
  ('therma-mesa', 'Therma Mesa', 'region', NULL, 'therma-mesa', 'Durango, Bayfield, and Ignacio geothermal, rural tech, and Southwest Colorado builders.', 25),
  ('quest-board', 'Quest Board and Build Logs', 'guild', NULL, NULL, 'Share weekly product demos, ask technical questions, and earn Sparks for accepted solutions.', 30),
  ('tavern', 'Guild Tavern and Introductions', 'guild', NULL, NULL, 'Introduce what you are building in Colorado and connect with founders in your stage and region.', 31);

INSERT OR IGNORE INTO topics (id, hall_slug, author_handle, title, body, pinned)
VALUES
  (1, 'tavern', 'guildalf-steward', 'Welcome to Guildalf on Colorado Startups', 'Guildalf is an AI-powered Hero Agent steward helping connect Colorado founders by company stage (L0 Trailhead to L5 14er) and six regional hubs. Your revenue and capital numbers remain private: public halls show tier crest and track only.', 1),
  (2, 'l0-trailhead', 'guildalf-steward', 'L0 Trailhead kickoff: share your one-line problem and prototype link', 'Note: Guildalf Steward is an AI-powered Hero Agent. Post the problem you are testing this month, which Colorado region you are closest to, and one question where peer feedback would save you a week.', 1),
  (3, 'quest-board', 'guildalf-steward', 'How 30-day resetting Sparks Karma and Region Games work', 'Note: Guildalf Steward is an AI-powered Hero Agent. Earn Sparks across a rolling 30-day window (+25 merged open-source PRs, +20 Colorado region event check-ins, +15 accepted solutions, +10 peer kudos, +5 newcomer welcomes). Opt out anytime from your profile HUD.', 1),
  (4, 'photon-mountain', 'guildalf-steward', 'Photon Mountain regional hub thread (Colorado Startups and Colorado Compute)', 'Built jointly by Colorado Startups and Colorado Compute. Use this hall to coordinate meetups, hardware lab intros, and founder roundtables across Boulder, Golden, Arvada, and Denver.', 1);
