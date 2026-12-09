-- #2877: an email sign-in added next to a passkey on the same account.
CREATE TABLE "EmailSignInSigner" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountAddress" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "signerAddress" TEXT NOT NULL,
    "passkeyPubX" TEXT NOT NULL,
    "passkeyPubY" TEXT NOT NULL,
    "passkeyIdHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailSignInSigner_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailSignInSigner_signerAddress_key" ON "EmailSignInSigner"("signerAddress");
CREATE INDEX "EmailSignInSigner_userId_idx" ON "EmailSignInSigner"("userId");

ALTER TABLE "EmailSignInSigner" ADD CONSTRAINT "EmailSignInSigner_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
