-- Assistant-started plays held out of payouts until checked (#2812).
-- CreateTable
CREATE TABLE "AssistantPlayCheck" (
    "commandId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "trackCount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedAt" TIMESTAMP(3),

    CONSTRAINT "AssistantPlayCheck_pkey" PRIMARY KEY ("commandId")
);

-- CreateIndex
CREATE INDEX "AssistantPlayCheck_userId_createdAt_idx" ON "AssistantPlayCheck"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantPlayCheck_status_createdAt_idx" ON "AssistantPlayCheck"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "AssistantPlayCheck" ADD CONSTRAINT "AssistantPlayCheck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
