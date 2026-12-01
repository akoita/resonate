-- #2794: a short note per track in the artist's own words.
CREATE TABLE "TrackArtistNote" (
    "trackId" TEXT NOT NULL,
    "text" VARCHAR(280) NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "assisted" BOOLEAN NOT NULL DEFAULT false,
    "status" VARCHAR(16) NOT NULL DEFAULT 'active',
    "removedAt" TIMESTAMP(3),
    "removedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrackArtistNote_pkey" PRIMARY KEY ("trackId")
);

CREATE INDEX "TrackArtistNote_status_idx" ON "TrackArtistNote"("status");

ALTER TABLE "TrackArtistNote" ADD CONSTRAINT "TrackArtistNote_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;
