-- Decision 140 (2026-12-19): rename therma-mesa -> therma-caldera and add helios-mesa.
UPDATE halls
SET slug = 'therma-caldera',
    title = 'Therma Caldera',
    region_id = 'therma-caldera',
    summary = 'Durango, Bayfield, and Ignacio geothermal, rural tech, and Southwest Colorado builders.'
WHERE slug = 'therma-mesa';

INSERT OR IGNORE INTO halls (slug, title, category, tier_code, region_id, summary, sort_order)
VALUES (
  'helios-mesa',
  'Helios Mesa',
  'region',
  NULL,
  'helios-mesa',
  'Grand Junction, Fruita, and Palisade Western Slope founders and builders.',
  26
);
