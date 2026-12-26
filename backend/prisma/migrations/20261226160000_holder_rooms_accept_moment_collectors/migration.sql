-- #3131: a collected Drops moment opens the artist's holder room.
-- New and re-enabled rooms get the clause from artistHolderPolicy(); this adds
-- it to the holder rooms that already exist. Data only, no schema change.
UPDATE "CommunityRoom"
SET "accessPolicyJson" = jsonb_set(
  "accessPolicyJson"::jsonb,
  '{policies}',
  ("accessPolicyJson"::jsonb -> 'policies')
    || jsonb_build_array(
      jsonb_build_object('type', 'moment', 'artistId', "ownerId", 'requirement', 'any')
    )
)
WHERE "roomType" = 'artist_holder'
  AND "ownerType" = 'artist'
  AND "accessPolicyJson" IS NOT NULL
  AND "accessPolicyJson"::jsonb ->> 'type' = 'any_of'
  AND jsonb_typeof("accessPolicyJson"::jsonb -> 'policies') = 'array'
  AND NOT ("accessPolicyJson"::jsonb -> 'policies' @> '[{"type": "moment"}]'::jsonb);
