"use client";

import { useState } from "react";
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
  passkeyRemoveData,
  waitForPasskey,
} from "../../lib/addedPasskey";
import { isPaymasterEnabled } from "../../lib/bundlerConfig";
import { getPasskeyRpId, getPasskeyServerUrl } from "../../lib/passkeyConfig";
import { newPasskeyName } from "../../lib/passkeyDevice";
import { sendContractTransaction } from "../../hooks/useContracts";
import { useAuth } from "../auth/AuthProvider";
import { useZeroDev } from "../auth/ZeroDevProviderClient";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";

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
  const busy = step === "working" || step === "removing";
  return (
    <div className="email-notices__add" data-step={step}>
      {!hasPasskey && step !== "done" ? (
        <>
          <p className="email-notices__hint">
            Add a passkey as a second way in. It signs you in with your fingerprint, face or device
            PIN, without waiting for a code, and still opens this account if you lose access to your
            mailbox.
          </p>
          <div className="email-notices__actions">
            <Button onClick={onAdd} disabled={busy}>{step === "working" ? "Adding…" : "Add a passkey"}</Button>
          </div>
        </>
      ) : null}

      {step === "working" ? (
        <p className="email-notices__note" role="status">
          Save the passkey when your device asks. Adding it to your account then takes up to a
          minute, and your device asks for the passkey once more to confirm it works. Keep this
          page open.
        </p>
      ) : null}

      {step === "done" ? (
        <p className="email-notices__note" role="status">
          Done. Your passkey now signs in to this account too: choose Sign in, then Sign in with a
          passkey.
        </p>
      ) : null}

      {hasPasskey && step !== "removed" ? (
        <div className="email-notices__actions">
          <Button variant="ghost" onClick={onRemove} disabled={busy}>
            {step === "removing" ? "Removing…" : "Remove the passkey"}
          </Button>
        </div>
      ) : null}

      {step === "removing" ? (
        <p className="email-notices__note" role="status">
          Removing the passkey from your account takes up to a minute; keep this page open.
        </p>
      ) : null}

      {step === "removed" ? (
        <p className="email-notices__note" role="status">
          The passkey no longer opens this account. You can delete it from your device&apos;s
          password manager.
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
  const { address, kernelAccount } = useAuth();
  const { publicClient, chainId, projectId } = useZeroDev();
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
      // Every refusal comes before the device saves a passkey, so a refusal
      // never leaves an unused passkey behind.
      await checkPasskeySignInMethod(token);
      if (!isPaymasterEnabled(chainId) && (await client.getBalance({ address: account })) === BigInt(0)) {
        throw Object.assign(new Error("no_funds"), { code: "no_funds" });
      }

      if (await installedPasskey(client, ADDED_PASSKEY_VALIDATOR, account)) {
        setUnlisted(true);
        throw new Error("This account already has a passkey from an earlier try. Remove it, then add a new one.");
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
        throw new Error("The passkey could not be prepared for this account.");
      }

      // Signed by the email key this session holds: no passkey prompt.
      const data = await emailSignerInstallData(validator, account);
      await sendContractTransaction(client, chainId, account, data, BigInt(0), account, kernelAccount ?? undefined);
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
        await sendContractTransaction(client, chainId, account, passkeyRemoveData(), BigInt(0), account, kernelAccount ?? undefined);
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
        title="Remove the passkey?"
        message="The passkey will stop opening this account, and the emailed code becomes your only way in again. This is one transaction on your account."
        confirmLabel="Remove the passkey"
        variant="warning"
        onConfirm={remove}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
