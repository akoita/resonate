-- #3170: a spent refresh token remembers the one that replaced it.
ALTER TABLE "AssistantOAuthRecord" ADD COLUMN "successorId" TEXT;
