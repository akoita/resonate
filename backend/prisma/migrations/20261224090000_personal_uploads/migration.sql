-- #3081: a listener's private online copy of their own music file.
-- CreateTable
CREATE TABLE "PersonalUpload" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "libraryTrackId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'uploading',
    "failureCode" TEXT,
    "sizeBytes" INTEGER NOT NULL,
    "durationSeconds" DOUBLE PRECISION NOT NULL,
    "partCount" INTEGER NOT NULL,
    "partUris" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "fileUri" TEXT,
    "fileBytes" INTEGER,
    "artworkUri" TEXT,
    "discardedUris" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rightsConfirmedAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "readyAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonalUpload_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PersonalUpload_libraryTrackId_key" ON "PersonalUpload"("libraryTrackId");

-- CreateIndex
CREATE INDEX "PersonalUpload_userId_idx" ON "PersonalUpload"("userId");

-- CreateIndex
CREATE INDEX "PersonalUpload_status_updatedAt_idx" ON "PersonalUpload"("status", "updatedAt");

-- AddForeignKey
ALTER TABLE "PersonalUpload" ADD CONSTRAINT "PersonalUpload_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalUpload" ADD CONSTRAINT "PersonalUpload_libraryTrackId_fkey" FOREIGN KEY ("libraryTrackId") REFERENCES "LibraryTrack"("id") ON DELETE SET NULL ON UPDATE CASCADE;

