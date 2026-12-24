"use client";

import { useState } from "react";
import type { Address, PublicClient } from "viem";
import { removeEmailSignInMethod } from "../../lib/api";
import { addEmailProblem, emailSignerRemoveData, installedEmailSigner, waitForEmailSigner } from "../../lib/addEmailSignIn";
import { MAIN_KEY_VALIDATOR } from "../../lib/addedPasskey";
import { sendContractTransaction } from "../../hooks/useContracts";
import { useAuth } from "../auth/AuthProvider";
import { useZeroDev } from "../auth/ZeroDevProviderClient";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";

export type ManageEmailStep = "idle" | "removing" | "removed";
export type ManageEmailIntent = "replace" | "remove";

export type ManageEmailSignInViewProps = {
  step: ManageEmailStep;
  intent: ManageEmailIntent | null;
  problem: string | null;
  /** Whether a new email can be added right after (email sign-in is on). */
  canReplace: boolean;
  onReplace: () => void;
  onRemove: () => void;
};

/**
 * Settings → Sign-in methods → replace or remove the email sign-in of a
 * passkey account (#2877). The passkey approves the removal.
 */
export function ManageEmailSignInView({ step, intent, problem, canReplace, onReplace, onRemove }: ManageEmailSignInViewProps) {
  const busy = step === "removing";
  return (
    <div className="email-notices__add" data-step={step}>
      {step !== "removed" ? (
        <div className="email-notices__actions">
          {canReplace ? (
            <Button variant="ghost" onClick={onReplace} disabled={busy}>
              {busy && intent === "replace" ? "Removing the old email…" : "Use another email"}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onRemove} disabled={busy}>
            {busy && intent === "remove" ? "Removing…" : "Remove email sign-in"}
          </Button>
        </div>
      ) : null}

      {busy ? (
        <p className="email-notices__note" role="status">
          Approve with your passkey when your device asks. Removing the email from your account then
          takes up to a minute; keep this page open.
        </p>
      ) : null}

      {step === "removed" ? (
        <p className="email-notices__note" role="status">
          The email code no longer opens this account. Your passkey is now the only way in.
        </p>
      ) : null}

      {problem ? <p className="email-notices__warning" role="alert">{problem}</p> : null}
    </div>
  );
}

type Props = {
  token: string;
  canReplace: boolean;
  /** Called once the email is forgotten; `replace` when the person wants to add another one now. */
  onChanged: (replace: boolean) => void;
};

export default function ManageEmailSignIn({ token, canReplace, onChanged }: Props) {
  const { address, kernelAccount } = useAuth();
  const { publicClient, chainId } = useZeroDev();
  const [step, setStep] = useState<ManageEmailStep>("idle");
  const [intent, setIntent] = useState<ManageEmailIntent | null>(null);
  const [confirming, setConfirming] = useState<ManageEmailIntent | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const remove = async (chosen: ManageEmailIntent) => {
    setConfirming(null);
    if (!address || !publicClient) return;
    const client = publicClient as PublicClient;
    const account = address as Address;
    setIntent(chosen);
    setStep("removing");
    setProblem(null);
    try {
      if (await installedEmailSigner(client, MAIN_KEY_VALIDATOR, account)) {
        await sendContractTransaction(client, chainId, account, emailSignerRemoveData(), BigInt(0), account, kernelAccount ?? undefined);
        const gone = await waitForEmailSigner(client, MAIN_KEY_VALIDATOR, account, null);
        if (!gone) throw Object.assign(new Error("still_installed"), { code: "still_installed" });
      }
      await removeEmailSignInMethod(token);
      setStep("removed");
      onChanged(chosen === "replace");
    } catch (error) {
      setProblem(addEmailProblem(error));
      setStep("idle");
    }
  };

  return (
    <>
      <ManageEmailSignInView
        step={step}
        intent={intent}
        problem={problem}
        canReplace={canReplace}
        onReplace={() => setConfirming("replace")}
        onRemove={() => setConfirming("remove")}
      />
      <ConfirmDialog
        isOpen={confirming !== null}
        title={confirming === "replace" ? "Use another email?" : "Remove email sign-in?"}
        message={
          confirming === "replace"
            ? "Your passkey first removes the current email, which stops opening this account. You then enter the new address and approve it with your passkey. Until you finish, your passkey is the only way in."
            : "The email code will stop opening this account, and your passkey becomes the only way in. If you lose it, the account cannot be recovered. This is one transaction on your account."
        }
        confirmLabel={confirming === "replace" ? "Remove the current email" : "Remove email sign-in"}
        variant="warning"
        onConfirm={() => {
          if (confirming) void remove(confirming);
        }}
        onCancel={() => setConfirming(null)}
      />
    </>
  );
}
