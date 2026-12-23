-- Home's "Jump back in" shows the same opened pages on every device of an account.
CREATE TABLE "ListenerRecentPages" (
    "userId" TEXT NOT NULL,
    "pages" JSONB NOT NULL DEFAULT '[]',
    "clearedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ListenerRecentPages_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "ListenerRecentPages" ADD CONSTRAINT "ListenerRecentPages_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
