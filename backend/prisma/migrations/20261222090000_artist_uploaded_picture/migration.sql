-- #3031: an artist picture uploaded to Resonate. "imageUrl" then holds the
-- path that serves it; both columns are null when the picture is a web link.
ALTER TABLE "Artist" ADD COLUMN "imageStorageUri" TEXT;
ALTER TABLE "Artist" ADD COLUMN "imageMimeType" VARCHAR(32);
