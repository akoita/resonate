-- Fully AI-generated music is left out of Home and the catalog unless a listener asks for it.
ALTER TABLE "ListenerTasteMemorySettings" ADD COLUMN "showAiGeneratedMusic" BOOLEAN NOT NULL DEFAULT false;
