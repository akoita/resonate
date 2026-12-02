-- #2807 Assistant sign-in (ADR-TE-9).

-- CreateTable
CREATE TABLE "AssistantOAuthRecord" (
    "kind" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "accountId" TEXT,
    "grantId" TEXT,
    "userCode" TEXT,
    "uid" TEXT,
    "expiresAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantOAuthRecord_pkey" PRIMARY KEY ("kind","id")
);

-- CreateTable
CREATE TABLE "AssistantConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "redirectHost" TEXT,
    "grantId" TEXT NOT NULL,
    "scopes" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "AssistantConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssistantAuditEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "clientId" TEXT NOT NULL,
    "connectionId" TEXT,
    "action" TEXT NOT NULL,
    "scopes" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssistantOAuthRecord_accountId_idx" ON "AssistantOAuthRecord"("accountId");

-- CreateIndex
CREATE INDEX "AssistantOAuthRecord_grantId_idx" ON "AssistantOAuthRecord"("grantId");

-- CreateIndex
CREATE INDEX "AssistantOAuthRecord_uid_idx" ON "AssistantOAuthRecord"("uid");

-- CreateIndex
CREATE INDEX "AssistantOAuthRecord_expiresAt_idx" ON "AssistantOAuthRecord"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AssistantConnection_grantId_key" ON "AssistantConnection"("grantId");

-- CreateIndex
CREATE INDEX "AssistantConnection_userId_revokedAt_idx" ON "AssistantConnection"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "AssistantConnection_clientId_idx" ON "AssistantConnection"("clientId");

-- CreateIndex
CREATE INDEX "AssistantAuditEvent_userId_createdAt_idx" ON "AssistantAuditEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantAuditEvent_clientId_createdAt_idx" ON "AssistantAuditEvent"("clientId", "createdAt");

-- AddForeignKey
ALTER TABLE "AssistantConnection" ADD CONSTRAINT "AssistantConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistantAuditEvent" ADD CONSTRAINT "AssistantAuditEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
