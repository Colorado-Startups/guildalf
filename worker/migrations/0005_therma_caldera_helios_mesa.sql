-- Decision 140 (2026-12-19): FK-safe rename therma-mesa -> therma-caldera and add helios-mesa.
-- Avoids UPDATE halls SET slug = ... because topics.hall_slug references halls(slug) without ON UPDATE CASCADE.
INSERT OR IGNORE INTO halls (slug, title, category, tier_code, region_id, summary, sort_order)
VALUES
  (
    'therma-caldera',
    'Therma Caldera',
    'region',
    NULL,
    'therma-caldera',
    'Durango, Bayfield, and Ignacio geothermal, rural tech, and Southwest Colorado builders.',
    25
  ),
  (
    'helios-mesa',
    'Helios Mesa',
    'region',
    NULL,
    'helios-mesa',
    'Grand Junction, Fruita, and Palisade Western Slope founders and builders.',
    26
  );

UPDATE topics SET hall_slug = 'therma-caldera' WHERE hall_slug = 'therma-mesa';
UPDATE members SET home_region = 'therma-caldera' WHERE home_region = 'therma-mesa';
UPDATE spark_events SET region_id = 'therma-caldera' WHERE region_id = 'therma-mesa';
UPDATE adventures SET hall_slug = 'therma-caldera' WHERE hall_slug = 'therma-mesa';

DELETE FROM halls WHERE slug = 'therma-mesa';
