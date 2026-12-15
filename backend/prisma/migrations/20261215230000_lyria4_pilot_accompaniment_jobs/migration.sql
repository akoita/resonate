-- #2979: quoted asynchronous accompaniment job for the private Lyria 4 trial.
CREATE TABLE "LyriaPilotAccompanimentJob" (
    "id" TEXT NOT NULL,
    "remixProjectId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "sourceTrackId" TEXT NOT NULL,
    "sourceVersion" VARCHAR(128) NOT NULL,
    "inputHash" VARCHAR(64) NOT NULL,
    "startBar" INTEGER NOT NULL,
    "bars" INTEGER NOT NULL,
    "startSeconds" DOUBLE PRECISION NOT NULL,
    "durationSeconds" DOUBLE PRECISION NOT NULL,
    "accompanimentRole" VARCHAR(64) NOT NULL,
    "promptHash" VARCHAR(64) NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "operation" VARCHAR(64) NOT NULL,
    "transportMode" VARCHAR(16) NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "quoteId" VARCHAR(128) NOT NULL,
    "quotedCostCents" INTEGER NOT NULL,
    "quoteApprovedAt" TIMESTAMP(3) NOT NULL,
    "policyVersion" VARCHAR(64) NOT NULL,
    "grantId" TEXT NOT NULL,
    "policySnapshot" JSONB NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'queued',
    "providerRequestId" VARCHAR(128),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "creditStatus" VARCHAR(16) NOT NULL DEFAULT 'none',
    "creditDebitedCents" INTEGER NOT NULL DEFAULT 0,
    "creditRefundedCents" INTEGER NOT NULL DEFAULT 0,
    "outputUri" TEXT,
    "outputMimeType" VARCHAR(64),
    "outputBytes" INTEGER,
    "outputSha256" VARCHAR(64),
    "outputDurationSeconds" DOUBLE PRECISION,
    "outputIsolationStatus" VARCHAR(32),
    "quarantineUri" TEXT,
    "quarantineReason" VARCHAR(128),
    "lineageEvidence" JSONB,
    "markingEvidence" JSONB,
    "failureCode" VARCHAR(64),
    "failureMessage" VARCHAR(256),
    "cancelledAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "reconciledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LyriaPilotAccompanimentJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LyriaPilotAccompanimentJob_idempotencyKey_key"
    ON "LyriaPilotAccompanimentJob"("idempotencyKey");
CREATE UNIQUE INDEX "LyriaPilotAccompanimentJob_quoteId_key"
    ON "LyriaPilotAccompanimentJob"("quoteId");
CREATE INDEX "LyriaPilotAccompanimentJob_remixProjectId_createdAt_idx"
    ON "LyriaPilotAccompanimentJob"("remixProjectId", "createdAt");
CREATE INDEX "LyriaPilotAccompanimentJob_ownerUserId_status_idx"
    ON "LyriaPilotAccompanimentJob"("ownerUserId", "status");
CREATE INDEX "LyriaPilotAccompanimentJob_sourceTrackId_sourceVersion_idx"
    ON "LyriaPilotAccompanimentJob"("sourceTrackId", "sourceVersion");

ALTER TABLE "LyriaPilotAccompanimentJob"
    ADD CONSTRAINT "LyriaPilotAccompanimentJob_remixProjectId_fkey"
    FOREIGN KEY ("remixProjectId") REFERENCES "RemixProject"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LyriaPilotAccompanimentJob"
    ADD CONSTRAINT "LyriaPilotAccompanimentJob_ownerUserId_fkey"
    FOREIGN KEY ("ownerUserId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LyriaPilotAccompanimentJob"
    ADD CONSTRAINT "LyriaPilotAccompanimentJob_sourceTrackId_fkey"
    FOREIGN KEY ("sourceTrackId") REFERENCES "Track"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
