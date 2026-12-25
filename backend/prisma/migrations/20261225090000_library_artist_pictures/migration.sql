-- #3081: a picture a listener chose for an artist of their own music.
-- CreateTable
CREATE TABLE "LibraryArtistPicture" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "imageUri" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LibraryArtistPicture_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LibraryArtistPicture_userId_nameKey_key" ON "LibraryArtistPicture"("userId", "nameKey");

-- AddForeignKey
ALTER TABLE "LibraryArtistPicture" ADD CONSTRAINT "LibraryArtistPicture_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
