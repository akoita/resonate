-- #3144: who may claim a free moment. Existing moments stay open to everyone.
ALTER TABLE "PunchlineMoment" ADD COLUMN "claimRule" VARCHAR(32) NOT NULL DEFAULT 'open';
