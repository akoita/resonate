-- One World ID nullifier verifies one wallet.
ALTER TABLE "CuratorReputation" ADD COLUMN "humanVerificationNullifier" TEXT;

CREATE UNIQUE INDEX "CuratorReputation_humanVerificationNullifier_key" ON "CuratorReputation"("humanVerificationNullifier");
