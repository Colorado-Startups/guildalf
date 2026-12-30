-- Forward migration replacing L0-L5 display abbreviations with Level 0-Level 5 labels.
-- Preserves internal slugs (l0-trailhead..l5-14er) and tier_code CHECK values ('L0'..'L5').

UPDATE halls
SET title = CASE slug
  WHEN 'l0-trailhead' THEN 'Level 0 Trailhead ($0 to $10K)'
  WHEN 'l1-foothills' THEN 'Level 1 Foothills ($10K to $200K)'
  WHEN 'l2-basecamp' THEN 'Level 2 Basecamp ($200K to $1M)'
  WHEN 'l3-timberline' THEN 'Level 3 Timberline ($1M to $10M)'
  WHEN 'l4-alpine' THEN 'Level 4 Alpine ($10M to $100M)'
  WHEN 'l5-14er' THEN 'Level 5 14er ($100M+ / Exit)'
  ELSE title
END
WHERE slug IN ('l0-trailhead', 'l1-foothills', 'l2-basecamp', 'l3-timberline', 'l4-alpine', 'l5-14er');

UPDATE topics
SET body = REPLACE(body, 'L0 Trailhead to L5 14er', 'Level 0 Trailhead to Level 5 14er')
WHERE id = 1 AND author_handle = 'guildalf-steward' AND body LIKE '%L0 Trailhead to L5 14er%';

UPDATE topics
SET title = REPLACE(title, 'L0 Trailhead kickoff:', 'Level 0 Trailhead kickoff:')
WHERE id = 2 AND author_handle = 'guildalf-steward' AND title LIKE 'L0 Trailhead kickoff:%';
