-- Decision 152 (2026-12-28): FK-safe migration to the 7 USGS-verified Colorado region names and slugs.
-- Avoids UPDATE halls SET slug = ... because topics.hall_slug references halls(slug) without ON UPDATE CASCADE.

INSERT OR IGNORE INTO halls (slug, title, category, tier_code, region_id, summary, sort_order)
VALUES
  (
    'fluxon-ridge',
    'Fluxon Ridge',
    'region',
    NULL,
    'fluxon-ridge',
    'Colorado Springs and Fountain aerospace, defense, and orbital systems builders.',
    21
  ),
  (
    'plasma-prairie',
    'Plasma Prairie',
    'region',
    NULL,
    'plasma-prairie',
    'Fort Collins, Loveland, Windsor, and Greeley clean-energy, hardware, and deep-tech builders.',
    22
  ),
  (
    'neuron-basin',
    'Neuron Basin',
    'region',
    NULL,
    'neuron-basin',
    'Aurora, Glendale, and Cherry Hills Village biotech, health, and life sciences founders.',
    23
  ),
  (
    'graviton-upland',
    'Graviton Upland',
    'region',
    NULL,
    'graviton-upland',
    'Centennial, Lone Tree, and Greenwood Village aviation and autonomous systems hub.',
    24
  ),
  (
    'therma-mesa',
    'Therma Mesa',
    'region',
    NULL,
    'therma-mesa',
    'Durango, Bayfield, and Ignacio geothermal, rural tech, and Southwest Colorado builders.',
    25
  ),
  (
    'zeolite-plateau',
    'Zeolite Plateau',
    'region',
    NULL,
    'zeolite-plateau',
    'Grand Junction, Fruita, and Palisade Western Slope founders and builders.',
    26
  );

UPDATE topics
SET hall_slug = CASE hall_slug
  WHEN 'space-peak' THEN 'fluxon-ridge'
  WHEN 'fusion-canyon' THEN 'plasma-prairie'
  WHEN 'genome-basin' THEN 'neuron-basin'
  WHEN 'aero-plateau' THEN 'graviton-upland'
  WHEN 'therma-caldera' THEN 'therma-mesa'
  WHEN 'helios-mesa' THEN 'zeolite-plateau'
  ELSE hall_slug
END
WHERE hall_slug IN ('space-peak', 'fusion-canyon', 'genome-basin', 'aero-plateau', 'therma-caldera', 'helios-mesa');

UPDATE members
SET home_region = CASE home_region
  WHEN 'space-peak' THEN 'fluxon-ridge'
  WHEN 'fusion-canyon' THEN 'plasma-prairie'
  WHEN 'genome-basin' THEN 'neuron-basin'
  WHEN 'aero-plateau' THEN 'graviton-upland'
  WHEN 'therma-caldera' THEN 'therma-mesa'
  WHEN 'helios-mesa' THEN 'zeolite-plateau'
  ELSE home_region
END
WHERE home_region IN ('space-peak', 'fusion-canyon', 'genome-basin', 'aero-plateau', 'therma-caldera', 'helios-mesa');

UPDATE spark_events
SET region_id = CASE region_id
  WHEN 'space-peak' THEN 'fluxon-ridge'
  WHEN 'fusion-canyon' THEN 'plasma-prairie'
  WHEN 'genome-basin' THEN 'neuron-basin'
  WHEN 'aero-plateau' THEN 'graviton-upland'
  WHEN 'therma-caldera' THEN 'therma-mesa'
  WHEN 'helios-mesa' THEN 'zeolite-plateau'
  ELSE region_id
END
WHERE region_id IN ('space-peak', 'fusion-canyon', 'genome-basin', 'aero-plateau', 'therma-caldera', 'helios-mesa');

UPDATE OR IGNORE spark_events
SET source_ref = CASE
  WHEN source_ref LIKE 'space-peak:%' THEN 'fluxon-ridge:' || SUBSTR(source_ref, 12)
  WHEN source_ref LIKE 'fusion-canyon:%' THEN 'plasma-prairie:' || SUBSTR(source_ref, 15)
  WHEN source_ref LIKE 'genome-basin:%' THEN 'neuron-basin:' || SUBSTR(source_ref, 14)
  WHEN source_ref LIKE 'aero-plateau:%' THEN 'graviton-upland:' || SUBSTR(source_ref, 14)
  WHEN source_ref LIKE 'therma-caldera:%' THEN 'therma-mesa:' || SUBSTR(source_ref, 16)
  WHEN source_ref LIKE 'helios-mesa:%' THEN 'zeolite-plateau:' || SUBSTR(source_ref, 13)
  ELSE source_ref
END
WHERE event_type = 'region_event'
  AND (
    source_ref LIKE 'space-peak:%'
    OR source_ref LIKE 'fusion-canyon:%'
    OR source_ref LIKE 'genome-basin:%'
    OR source_ref LIKE 'aero-plateau:%'
    OR source_ref LIKE 'therma-caldera:%'
    OR source_ref LIKE 'helios-mesa:%'
  );

UPDATE adventures
SET hall_slug = CASE hall_slug
  WHEN 'space-peak' THEN 'fluxon-ridge'
  WHEN 'fusion-canyon' THEN 'plasma-prairie'
  WHEN 'genome-basin' THEN 'neuron-basin'
  WHEN 'aero-plateau' THEN 'graviton-upland'
  WHEN 'therma-caldera' THEN 'therma-mesa'
  WHEN 'helios-mesa' THEN 'zeolite-plateau'
  ELSE hall_slug
END
WHERE hall_slug IN ('space-peak', 'fusion-canyon', 'genome-basin', 'aero-plateau', 'therma-caldera', 'helios-mesa');

DELETE FROM halls
WHERE slug IN ('space-peak', 'fusion-canyon', 'genome-basin', 'aero-plateau', 'therma-caldera', 'helios-mesa');

UPDATE topics
SET body = REPLACE(body, 'six regional hubs', 'seven regional hubs')
WHERE id = 1 AND author_handle = 'guildalf-steward';

UPDATE adventures
SET summary = REPLACE(summary, 'all six regions', 'all seven regions')
WHERE slug = 'monthly-summit-raid';
