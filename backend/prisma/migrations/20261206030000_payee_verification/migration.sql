-- #2895 payee verification: provider-run identity and tax check before earning.
-- Only the provider account id, status and country are kept here.
CREATE TABLE "PayeeVerification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" VARCHAR(32) NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "country" CHAR(2) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayeeVerification_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PayeeVerification_userId_key" ON "PayeeVerification"("userId");
CREATE UNIQUE INDEX "PayeeVerification_providerAccountId_key" ON "PayeeVerification"("providerAccountId");
CREATE INDEX "PayeeVerification_status_idx" ON "PayeeVerification"("status");

ALTER TABLE "PayeeVerification" ADD CONSTRAINT "PayeeVerification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
