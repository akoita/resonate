-- #3133 (ADR-LD-12 §5): business use is a request to the artist, not a sale.

-- A request for a use that has no fixed price: business use of a song, or
-- releasing a remix of it outside Resonate. No payment, no licence.
CREATE TABLE "LicenseUseRequest" (
    "id" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "artistId" TEXT NOT NULL,
    "requesterUserId" TEXT NOT NULL,
    "kind" VARCHAR(24) NOT NULL,
    "requesterName" VARCHAR(120) NOT NULL,
    "project" VARCHAR(1000) NOT NULL,
    "media" VARCHAR(300),
    "contact" VARCHAR(200),
    "status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "reply" VARCHAR(1000),
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LicenseUseRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LicenseUseRequest_artistId_status_createdAt_idx" ON "LicenseUseRequest"("artistId", "status", "createdAt");

CREATE INDEX "LicenseUseRequest_requesterUserId_createdAt_idx" ON "LicenseUseRequest"("requesterUserId", "createdAt");

CREATE INDEX "LicenseUseRequest_trackId_idx" ON "LicenseUseRequest"("trackId");

ALTER TABLE "LicenseUseRequest" ADD CONSTRAINT "LicenseUseRequest_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LicenseUseRequest" ADD CONSTRAINT "LicenseUseRequest_artistId_fkey" FOREIGN KEY ("artistId") REFERENCES "Artist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LicenseUseRequest" ADD CONSTRAINT "LicenseUseRequest_requesterUserId_fkey" FOREIGN KEY ("requesterUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The Commercial tier is no longer offered. A listing made under it before
-- this change stops being shown or quoted: it is stored as refused, like a
-- listing Resonate never offered. The on-chain listing is untouched, and a
-- Commercial licence already bought stays valid.
UPDATE "StemListing"
SET "status" = 'refused', "cancelledAt" = CURRENT_TIMESTAMP
WHERE "licenseType" = 'commercial' AND "status" = 'active';
