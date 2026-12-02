-- #2836: restricted catalog visibility. Every existing artist stays public;
-- an operator restricts an artist from the admin page.
ALTER TABLE "Artist" ADD COLUMN "catalogVisibility" VARCHAR(16) NOT NULL DEFAULT 'public';

CREATE TABLE "CatalogAccess" (
    "userId" TEXT NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "requestedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "decidedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogAccess_pkey" PRIMARY KEY ("userId")
);

CREATE INDEX "CatalogAccess_status_requestedAt_idx" ON "CatalogAccess"("status", "requestedAt");

ALTER TABLE "CatalogAccess" ADD CONSTRAINT "CatalogAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
