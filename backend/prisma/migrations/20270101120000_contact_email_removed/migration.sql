-- Remembers that a person removed their notice address, so the next email
-- sign-in does not add it back.
ALTER TABLE "User" ADD COLUMN "contactEmailRemovedAt" TIMESTAMP(3);
