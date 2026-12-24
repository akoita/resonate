-- #3081: an operator can stop one listener from adding more of their own music online.
ALTER TABLE "User" ADD COLUMN "personalUploadsBlockedAt" TIMESTAMP(3);
