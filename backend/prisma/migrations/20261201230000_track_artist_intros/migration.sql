-- #2795: a short spoken intro the artist recorded in their own voice.
CREATE TABLE "TrackArtistIntro" (
    "trackId" TEXT NOT NULL,
    "uri" TEXT NOT NULL,
    "storageProvider" VARCHAR(16) NOT NULL,
    "mimeType" VARCHAR(32) NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "ownVoiceAttestedAt" TIMESTAMP(3) NOT NULL,
    "ownVoiceAttestation" VARCHAR(32) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'active',
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrackArtistIntro_pkey" PRIMARY KEY ("trackId")
);

CREATE INDEX "TrackArtistIntro_status_idx" ON "TrackArtistIntro"("status");

ALTER TABLE "TrackArtistIntro" ADD CONSTRAINT "TrackArtistIntro_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;
