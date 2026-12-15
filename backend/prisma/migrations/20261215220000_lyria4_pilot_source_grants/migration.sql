-- #2978: version-specific, provider- and operation-scoped grant restricting the
-- private Lyria 4 trial to approved internal instrumental fixtures.
CREATE TABLE "LyriaPilotSourceGrant" (
    "id" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "sourceVersion" VARCHAR(128) NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "operation" VARCHAR(64) NOT NULL,
    "internalFixture" BOOLEAN NOT NULL DEFAULT false,
    "containsThirdParty" BOOLEAN NOT NULL DEFAULT true,
    "containsVocals" BOOLEAN NOT NULL DEFAULT true,
    "containsSpeech" BOOLEAN NOT NULL DEFAULT true,
    "grantedByUserId" TEXT NOT NULL,
    "authorizedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "policyVersion" VARCHAR(64) NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "revocationReason" VARCHAR(256),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LyriaPilotSourceGrant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LyriaPilotSourceGrant_trackId_sourceVersion_provider_operation_key"
    ON "LyriaPilotSourceGrant"("trackId", "sourceVersion", "provider", "operation");
CREATE INDEX "LyriaPilotSourceGrant_trackId_revokedAt_idx"
    ON "LyriaPilotSourceGrant"("trackId", "revokedAt");
CREATE INDEX "LyriaPilotSourceGrant_provider_operation_idx"
    ON "LyriaPilotSourceGrant"("provider", "operation");

ALTER TABLE "LyriaPilotSourceGrant"
    ADD CONSTRAINT "LyriaPilotSourceGrant_trackId_fkey"
    FOREIGN KEY ("trackId") REFERENCES "Track"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
