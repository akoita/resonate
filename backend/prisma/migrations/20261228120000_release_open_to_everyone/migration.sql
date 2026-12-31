-- #3163: an operator can open one release of a restricted artist to everyone.
ALTER TABLE "Release" ADD COLUMN "openToEveryone" BOOLEAN NOT NULL DEFAULT false;
