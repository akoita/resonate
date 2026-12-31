/**
 * One email, one account (#2881) for accounts opened through the sign-in
 * provider (#2876): an email code and a Google account are separate ways in
 * at the provider, so the same address can reach two different signers. Before
 * a NEW account is created, the browser may hand over the same provider proof
 * it later uses to save the notice address; if the provider says the address
 * is already confirmed on another account, the new account is refused and the
 * person is pointed to the way in they already have.
 *
 * Best effort by design: no proof, no provider setup, or a provider that does
 * not answer leaves sign-up as it was. It prevents an honest duplicate, not a
 * determined one, which another address would get around anyway.
 */
import { prisma } from "../../db/prisma";
import { normalizeAddress } from "../email/contact_email.service";
import {
  emailOfSignIn,
  signInEmailProofConfig,
  type SignInEmailProof,
  type SignInEmailProofConfig,
} from "../email/sign_in_email_proof";

export type EmailHolderLookup = (normalizedAddress: string) => Promise<boolean>;

const confirmedElsewhere: EmailHolderLookup = async (normalizedAddress) =>
  Boolean(
    await prisma.contactEmail.findFirst({
      where: { addressNormalized: normalizedAddress, status: "confirmed" },
      select: { id: true },
    }),
  );

export async function signInEmailHasAccount(
  proof: SignInEmailProof | undefined,
  deps: {
    config?: SignInEmailProofConfig;
    emailOf?: typeof emailOfSignIn;
    holder?: EmailHolderLookup;
  } = {},
): Promise<boolean> {
  if (!proof) return false;
  const config = deps.config === undefined ? signInEmailProofConfig() : deps.config;
  if (!config) return false;
  const outcome = await (deps.emailOf ?? emailOfSignIn)(config, proof);
  if (!outcome.ok) return false;
  return (deps.holder ?? confirmedElsewhere)(normalizeAddress(outcome.email));
}
