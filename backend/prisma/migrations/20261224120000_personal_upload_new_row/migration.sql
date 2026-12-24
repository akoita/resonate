-- #3081: an unfinished upload takes back the library row that was made for it.
ALTER TABLE "PersonalUpload" ADD COLUMN "newTrack" BOOLEAN NOT NULL DEFAULT false;
