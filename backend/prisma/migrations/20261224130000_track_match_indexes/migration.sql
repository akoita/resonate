-- #3081: find the catalog tracks that match a listener's own songs, by title or
-- recording code. Hash indexes, because neither value has a length limit.
CREATE INDEX "Track_title_lower_idx" ON "Track" USING hash (lower("title"));
CREATE INDEX "Track_isrc_normalized_idx" ON "Track"
  USING hash (upper(regexp_replace("isrc", '[^A-Za-z0-9]', '', 'g')))
  WHERE "isrc" IS NOT NULL;
