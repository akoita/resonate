-- #3009: declaration that everyone who owns the song agrees to reuse licences.
ALTER TABLE "TrackComposition" ADD COLUMN "reuseAuthorized" BOOLEAN NOT NULL DEFAULT false;
