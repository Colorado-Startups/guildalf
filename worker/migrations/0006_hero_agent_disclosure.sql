-- Forward migration adopting Hero Agent terminology (Brand Decision 147, brand@v5.10.0) on seeded Guildalf Steward topics.
UPDATE topics
SET body = REPLACE(body, 'an AI agent', 'an AI-powered Hero Agent')
WHERE id IN (1, 2, 3) AND author_handle = 'guildalf-steward';
