-- #2881: a confirmed contact address belongs to one account.
-- Where the same address is confirmed on several accounts, the account that
-- confirmed it first keeps it; the address is removed from the others, who can
-- add another address in Settings.
DELETE FROM "ContactEmail" AS c
USING "ContactEmail" AS keep
WHERE c."status" = 'confirmed'
  AND keep."status" = 'confirmed'
  AND c."addressNormalized" = keep."addressNormalized"
  AND c."id" <> keep."id"
  AND (
    COALESCE(keep."confirmedAt", keep."createdAt") < COALESCE(c."confirmedAt", c."createdAt")
    OR (
      COALESCE(keep."confirmedAt", keep."createdAt") = COALESCE(c."confirmedAt", c."createdAt")
      AND keep."id" < c."id"
    )
  );

-- Pending addresses reserve nothing, so an address cannot be held by someone
-- who never proved they own it. Prisma cannot express a partial unique index,
-- so it lives here only.
CREATE UNIQUE INDEX "ContactEmail_confirmed_address_key"
  ON "ContactEmail" ("addressNormalized")
  WHERE "status" = 'confirmed';
