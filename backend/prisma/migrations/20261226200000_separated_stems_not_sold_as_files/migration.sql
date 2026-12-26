-- #3134 (ADR-LD-11 §2): a part separated from the mix by a model is not sold
-- as a file. The Personal tier of a separated stem was that paid download.
--
-- Active Personal listings of separated stems stop being shown or quoted:
-- they are stored as refused, like a listing Resonate never offered. The
-- on-chain listing is untouched, purchases already made stay valid, and the
-- Remix tier of the same stems stays on sale. A stem with no stored source
-- that is not a full-mix row counts as separated, as in the application.
--
-- A licence of a separated stem bought from now on carries no file: the part
-- is used in Remix Studio. Every purchase already recorded keeps its download
-- (the column defaults to true); the indexer writes false for new ones.
ALTER TABLE "StemPurchase" ADD COLUMN "deliversFile" BOOLEAN NOT NULL DEFAULT true;

UPDATE "StemListing" AS l
SET "status" = 'refused', "cancelledAt" = CURRENT_TIMESTAMP
FROM "Stem" AS s
WHERE l."stemId" = s."id"
  AND l."status" = 'active'
  AND l."licenseType" = 'personal'
  AND (
    s."source" = 'separated'
    OR (s."source" IS NULL AND lower(btrim(s."type")) NOT IN ('original', 'master'))
  );
