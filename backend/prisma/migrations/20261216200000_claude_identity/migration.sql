-- #3004: a Claude account linked through "Continue with Claude".
CREATE TABLE "ClaudeIdentity" (
    "id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSignInAt" TIMESTAMP(3),

    CONSTRAINT "ClaudeIdentity_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClaudeIdentity_subject_key" ON "ClaudeIdentity"("subject");
CREATE UNIQUE INDEX "ClaudeIdentity_userId_key" ON "ClaudeIdentity"("userId");

ALTER TABLE "ClaudeIdentity" ADD CONSTRAINT "ClaudeIdentity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
