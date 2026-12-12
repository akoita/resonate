-- #2877: a passkey added to an account whose main key is an email sign-in.
CREATE TABLE "PasskeySignInSigner" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountAddress" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "publicKeyHash" TEXT NOT NULL,
    "pubX" TEXT NOT NULL,
    "pubY" TEXT NOT NULL,
    "idHash" TEXT NOT NULL,
    "ownerAddress" TEXT NOT NULL,
    "validatorAddress" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasskeySignInSigner_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PasskeySignInSigner_publicKeyHash_key" ON "PasskeySignInSigner"("publicKeyHash");
CREATE INDEX "PasskeySignInSigner_userId_idx" ON "PasskeySignInSigner"("userId");

ALTER TABLE "PasskeySignInSigner" ADD CONSTRAINT "PasskeySignInSigner_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
