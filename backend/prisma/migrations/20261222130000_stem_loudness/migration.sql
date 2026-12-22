-- #3033, #3035: how loud each stem is over time, measured once from its audio.
CREATE TABLE "StemLoudness" (
    "stemId" TEXT NOT NULL,
    "hz" INTEGER NOT NULL,
    "curve" BYTEA,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StemLoudness_pkey" PRIMARY KEY ("stemId")
);
ALTER TABLE "StemLoudness" ADD CONSTRAINT "StemLoudness_stemId_fkey" FOREIGN KEY ("stemId") REFERENCES "Stem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
