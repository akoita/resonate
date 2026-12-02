-- Per-assistant taste summary sharing (#2810).
-- AlterTable
ALTER TABLE "AssistantConnection" ADD COLUMN     "tasteLastReadAt" TIMESTAMP(3),
ADD COLUMN     "tasteSharing" BOOLEAN NOT NULL DEFAULT true;
