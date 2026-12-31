-- #3011: a release waiting for its audio check goes public only once every
-- track's fingerprint has been checked against the catalog, not merely stored.
ALTER TABLE "AudioFingerprint" ADD COLUMN "matchCheckedAt" TIMESTAMP(3);
