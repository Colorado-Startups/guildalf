-- Forward migration updating regional hall summaries to match canonical Website/data/regions/*.yaml cities.
UPDATE halls
SET summary = 'Fort Collins, Loveland, Windsor, and Greeley clean-energy, hardware, and deep-tech builders.'
WHERE slug = 'fusion-canyon';

UPDATE halls
SET summary = 'Centennial, Lone Tree, and Greenwood Village aviation and autonomous systems hub.'
WHERE slug = 'aero-plateau';

UPDATE halls
SET summary = 'Durango, Bayfield, and Ignacio geothermal, rural tech, and Southwest Colorado builders.'
WHERE slug = 'therma-mesa';
