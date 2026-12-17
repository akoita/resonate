-- #3012: server-side play records for artist reporting.
CREATE TABLE "PlayRecord" (
    "id" UUID NOT NULL,
    "token" VARCHAR(64) NOT NULL,
    "listenerUserId" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "releaseId" TEXT NOT NULL,
    "artistId" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "requiredSeconds" INTEGER NOT NULL,
    "counted" BOOLEAN NOT NULL DEFAULT false,
    "notCountedReason" VARCHAR(32),
    "initiator" VARCHAR(32),
    "playbackCommandId" VARCHAR(128),

    CONSTRAINT "PlayRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlayRecord_token_key" ON "PlayRecord"("token");
CREATE INDEX "PlayRecord_listenerUserId_trackId_finishedAt_idx" ON "PlayRecord"("listenerUserId", "trackId", "finishedAt");
CREATE INDEX "PlayRecord_artistId_counted_finishedAt_idx" ON "PlayRecord"("artistId", "counted", "finishedAt");
CREATE INDEX "PlayRecord_trackId_counted_finishedAt_idx" ON "PlayRecord"("trackId", "counted", "finishedAt");

ALTER TABLE "PlayRecord" ADD CONSTRAINT "PlayRecord_listenerUserId_fkey" FOREIGN KEY ("listenerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
