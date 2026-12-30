-- #3180: a listener's own file replaced by the artist's release, and matching by sound.

CREATE TABLE "LibraryCatalogLink" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "libraryTrackId" TEXT NOT NULL,
    "catalogTrackId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "addedLibraryRow" BOOLEAN NOT NULL DEFAULT false,
    "declinedTrackIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LibraryCatalogLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LibraryCatalogLink_libraryTrackId_key" ON "LibraryCatalogLink"("libraryTrackId");
CREATE INDEX "LibraryCatalogLink_userId_status_idx" ON "LibraryCatalogLink"("userId", "status");
CREATE INDEX "LibraryCatalogLink_catalogTrackId_idx" ON "LibraryCatalogLink"("catalogTrackId");

ALTER TABLE "LibraryCatalogLink" ADD CONSTRAINT "LibraryCatalogLink_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LibraryCatalogLink" ADD CONSTRAINT "LibraryCatalogLink_libraryTrackId_fkey"
    FOREIGN KEY ("libraryTrackId") REFERENCES "LibraryTrack"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PersonalUpload"
    ADD COLUMN "fingerprint" TEXT,
    ADD COLUMN "fingerprintedAt" TIMESTAMP(3),
    ADD COLUMN "soundMatchTrackId" TEXT,
    ADD COLUMN "soundCheckedTo" TIMESTAMP(3),
    ADD COLUMN "soundCheckedAt" TIMESTAMP(3);
