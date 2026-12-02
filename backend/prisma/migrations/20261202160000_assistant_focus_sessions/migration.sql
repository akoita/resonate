-- #2824: focus sessions started from an assistant.
CREATE TABLE "AssistantFocusSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" VARCHAR(200) NOT NULL,
    "commandId" TEXT,
    "trackIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "minutes" INTEGER NOT NULL,
    "energy" VARCHAR(8),
    "vocals" BOOLEAN NOT NULL DEFAULT true,
    "status" VARCHAR(16) NOT NULL DEFAULT 'active',
    "endReason" VARCHAR(32),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "AssistantFocusSession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssistantFocusSession_userId_status_idx" ON "AssistantFocusSession"("userId", "status");

ALTER TABLE "AssistantFocusSession" ADD CONSTRAINT "AssistantFocusSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Refused assistant calls (no sign-in, or a scope the listener did not allow).
ALTER TABLE "AssistantToolCallCount" ADD COLUMN "refused" INTEGER NOT NULL DEFAULT 0;
