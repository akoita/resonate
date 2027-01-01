"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Address, PublicClient } from "viem";
import { addPasskeySignInMethod, checkPasskeySignInMethod, removePasskeySignInMethod } from "../../lib/api";
import { emailSignerInstallData, installedEmailSigner } from "../../lib/addEmailSignIn";
import {
  ADDED_PASSKEY_VALIDATOR,
  MAIN_KEY_VALIDATOR,
  addPasskeyProblem,
  addedPasskeyProofMessage,
  buildPasskeyKernelAccount,
  addedPasskeyRecord,
  addedPasskeyValidator,
  installedPasskey,
  waitForPasskey,
} from "../../lib/addedPasskey";
import { passkeyRemoveData } from "../../lib/validatorRemoval";
import { sponsorsFee } from "../../lib/feeSponsorship";
import { getPasskeyRpId, getPasskeyServerUrl } from "../../lib/passkeyConfig";
import { newPasskeyName } from "../../lib/passkeyDevice";
import { sendContractTransaction } from "../../hooks/useContracts";
import { useAuth } from "../auth/AuthProvider";
import { useWalletClient } from "../../hooks/useWalletClient";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";

/** Changing how you sign in is one of the actions Resonate pays the network fee for. */
const SIGN_IN_FEE = { sponsoredAction: "sign_in_method" } as const;

export type AddPasskeyStep = "idle" | "working" | "done" | "removing" | "removed";

export type AddPasskeySignInViewProps = {
  /** Whether the account already has an added passkey. */
  hasPasskey: boolean;
  step: AddPasskeyStep;
  problem: string | null;
  onAdd: () => void;
  onRemove: () => void;
};

/** Settings → Sign-in methods → Add a passkey, for an account that signs in with email (#2877). */
export function AddPasskeySignInView({ hasPasskey, step, problem, onAdd, onRemove }: AddPasskeySignInViewProps) {
  const t = useTranslations("SignInMethods");
  const busy = step === "working" || step === "removing";
  return (
    <div className="email-notices__add" data-step={step}>
      {!hasPasskey && step !== "done" ? (
        <>
          <p className="email-notices__hint">
            {t("passkey.lead")}
          </p>
          <div className="email-notices__actions">
            <Button onClick={onAdd} disabled={busy}>{step === "working" ? t("passkey.adding") : t("passkey.add")}</Button>
          </div>
        </>
      ) : null}

      {step === "working" ? (
        <p className="email-notices__note" role="status">
          {t("passkey.save")}
        </p>
      ) : null}

      {step === "done" ? (
        <p className="email-notices__note" role="status">
          {t("passkey.done")}
        </p>
      ) : null}

      {hasPasskey && step !== "removed" ? (
        <div className="email-notices__actions">
          <Button variant="ghost" onClick={onRemove} disabled={busy}>
            {step === "removing" ? t("passkey.removing") : t("passkey.remove")}
          </Button>
        </div>
      ) : null}

      {step === "removing" ? (
        <p className="email-notices__note" role="status">
          {t("passkey.removeWait")}
        </p>
      ) : null}

      {step === "removed" ? (
        <p className="email-notices__note" role="status">
          {t("passkey.removed")}
        </p>
      ) : null}

      {problem ? <p className="email-notices__warning" role="alert">{problem}</p> : null}
    </div>
  );
}

type Props = {
  token: string;
  hasPasskey: boolean;
  /** Called once a passkey is recorded or forgotten, so the list can reload. */
  onChanged: () => void;
};

export default function AddPasskeySignIn({ token, hasPasskey, onChanged }: Props) {
  const t = useTranslations("SignInMethods");
  const { address, kernelAccount } = useAuth();
  const { publicClient, chainId, projectId } = useWalletClient();
  const [step, setStep] = useState<AddPasskeyStep>("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  // A passkey the chain shows on the account although the list does not: an
  // earlier try that stopped half way. It can still be removed.
  const [unlisted, setUnlisted] = useState(false);

  const run = async (during: AddPasskeyStep, after: AddPasskeyStep, work: (client: PublicClient, account: Address) => Promise<void>) => {
    if (!address || !publicClient) return;
    setStep(during);
    setProblem(null);
    try {
      await work(publicClient as PublicClient, address as Address);
      setStep(after);
      onChanged();
    } catch (error) {
      setProblem(addPasskeyProblem(error));
      setStep("idle");
    }
  };

  const add = () =>
    run("working", "done", async (client, account) => {
      // Every refusal that can be known now comes before the device saves a
      // passkey, so it leaves no unused passkey behind. Where Resonate pays
      // this fee the balance is not asked for; if sponsoring is then not given
      // to an account with no fee money, the install fails like any other
      // failed send and the person is told to try again.
      await checkPasskeySignInMethod(token);
      if (!sponsorsFee(chainId, "sign_in_method") && (await client.getBalance({ address: account })) === BigInt(0)) {
        throw Object.assign(new Error("no_funds"), { code: "no_funds" });
      }

      if (await installedPasskey(client, ADDED_PASSKEY_VALIDATOR, account)) {
        setUnlisted(true);
        throw new Error(t("passkey.already"));
      }

      const { toWebAuthnKey, WebAuthnMode } = await import("@zerodev/passkey-validator");
      const webAuthnKey = await toWebAuthnKey({
        passkeyName: newPasskeyName(),
        passkeyServerUrl: getPasskeyServerUrl(projectId),
        mode: WebAuthnMode.Register,
        rpID: getPasskeyRpId(),
      });
      const validator = await addedPasskeyValidator(client, chainId, webAuthnKey);
      if (validator.address.toLowerCase() !== ADDED_PASSKEY_VALIDATOR.toLowerCase()) {
        throw new Error(t("passkey.prepareFailed"));
      }

      // Signed by the email key this session holds: no passkey prompt.
      const data = await emailSignerInstallData(validator, account);
      await sendContractTransaction(client, chainId, account, data, BigInt(0), account, kernelAccount ?? undefined, SIGN_IN_FEE);
      const installed = await waitForPasskey(client, validator.address, account, { pubX: webAuthnKey.pubX, pubY: webAuthnKey.pubY });
      if (!installed) throw Object.assign(new Error("not_installed"), { code: "not_installed" });

      // The new passkey confirms once, through the account: the server records
      // it only when the person adding it holds it, and this shows it works.
      const owner = await installedEmailSigner(client, MAIN_KEY_VALIDATOR, account);
      if (!owner) throw Object.assign(new Error("passkey_account"), { code: "passkey_account" });
      const withPasskey = await buildPasskeyKernelAccount(client, chainId, webAuthnKey, { accountAddress: account, ownerAddress: owner });
      const issuedAt = new Date().toISOString();
      let signature: string;
      try {
        signature = await withPasskey.signMessage({ message: addedPasskeyProofMessage(account, issuedAt) });
      } catch {
        setUnlisted(true);
        throw Object.assign(new Error("passkey_not_proven"), { code: "passkey_not_proven" });
      }
      try {
        await addPasskeySignInMethod(token, { ...addedPasskeyRecord(webAuthnKey), issuedAt, signature });
      } catch (error) {
        setUnlisted(true);
        throw error;
      }
    });

  const remove = () => {
    setConfirming(false);
    void run("removing", "removed", async (client, account) => {
      if (await installedPasskey(client, ADDED_PASSKEY_VALIDATOR, account)) {
        await sendContractTransaction(client, chainId, account, passkeyRemoveData(), BigInt(0), account, kernelAccount ?? undefined, SIGN_IN_FEE);
        const gone = await waitForPasskey(client, ADDED_PASSKEY_VALIDATOR, account, null);
        if (!gone) throw Object.assign(new Error("still_installed"), { code: "still_installed" });
      }
      await removePasskeySignInMethod(token);
      setUnlisted(false);
    });
  };

  return (
    <>
      <AddPasskeySignInView
        hasPasskey={hasPasskey || unlisted}
        step={step}
        problem={problem}
        onAdd={() => void add()}
        onRemove={() => setConfirming(true)}
      />
      <ConfirmDialog
        isOpen={confirming}
        title={t("passkey.removeTitle")}
        message={t("passkey.removeBody")}
        confirmLabel={t("passkey.remove")}
        variant="warning"
        onConfirm={remove}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
