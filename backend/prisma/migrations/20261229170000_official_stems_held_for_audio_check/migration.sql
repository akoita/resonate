-- An artist's own part sent with a song that still waits for its audio check:
-- stored, never offered, and put on the release once the check has passed.
ALTER TABLE "Stem" ADD COLUMN "heldForAudioCheckAt" TIMESTAMP(3);
