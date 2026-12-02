-- CreateTable
CREATE TABLE "ResonanceShare" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResonanceShare_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResonanceShare_token_key" ON "ResonanceShare"("token");

-- CreateIndex
CREATE UNIQUE INDEX "ResonanceShare_userId_year_key" ON "ResonanceShare"("userId", "year");

-- AddForeignKey
ALTER TABLE "ResonanceShare" ADD CONSTRAINT "ResonanceShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
