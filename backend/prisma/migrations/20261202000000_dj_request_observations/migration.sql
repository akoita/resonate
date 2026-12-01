-- #2797: fixed-vocabulary DJ requests, aggregated for artists behind a k floor.
CREATE TABLE "DjRequestObservation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceKey" CHAR(64) NOT NULL,
    "comboKey" VARCHAR(160) NOT NULL,
    "genreFamily" VARCHAR(32),
    "mood" VARCHAR(32),
    "energy" VARCHAR(8),
    "tempoBand" VARCHAR(8),
    "vocals" BOOLEAN NOT NULL DEFAULT false,
    "nothingFits" BOOLEAN NOT NULL DEFAULT false,
    "consentDecidedAt" TIMESTAMP(3) NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DjRequestObservation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DjRequestObservation_userId_sourceKey_comboKey_key" ON "DjRequestObservation"("userId", "sourceKey", "comboKey");
CREATE INDEX "DjRequestObservation_observedAt_idx" ON "DjRequestObservation"("observedAt");
CREATE INDEX "DjRequestObservation_expiresAt_idx" ON "DjRequestObservation"("expiresAt");

ALTER TABLE "DjRequestObservation" ADD CONSTRAINT "DjRequestObservation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
