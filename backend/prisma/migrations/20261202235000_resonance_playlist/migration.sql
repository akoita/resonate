-- Resonance year playlists: made by Resonate from a listener's year in review.
ALTER TABLE "Playlist" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'user';
ALTER TABLE "Playlist" ADD COLUMN "recapYear" INTEGER;

-- One Resonance playlist per listener and year (NULLs, the listener's own playlists, never collide).
CREATE UNIQUE INDEX "Playlist_userId_recapYear_key" ON "Playlist"("userId", "recapYear");
