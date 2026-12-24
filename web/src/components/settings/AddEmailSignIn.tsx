"use client";

import { useId, useState, type FormEvent } from "react";
import type { Address, PublicClient } from "viem";
import { addEmailSignInMethod, checkEmailSignInMethod } from "../../lib/api";
import {
  addEmailProblem,
  emailSignerInstallData,
  emailSignerRemoveData,
  installedEmailSigner,
  passkeyRecordFields,
  waitForEmailSigner,
} from "../../lib/addEmailSignIn";
import { buildHostedKernelAccount, hostedSignerValidator } from "../../lib/hostedKernelAccount";
import {
  EMAIL_CODE_LENGTH,
  sendEmailCode,
  signOutHostedWallet,
  verifyEmailCode,
  type EmailCodeChallenge,
} from "../../lib/hostedWallet";
import { rememberedPasskeyKey } from "../../lib/passkeyDevice";
import { sendContractTransaction } from "../../hooks/useContracts";
import { useAuth } from "../auth/AuthProvider";
import { useZeroDev } from "../auth/ZeroDevProviderClient";
import { Button } from "../ui/Button";

export type AddEmailStep = "idle" | "email" | "code" | "approving" | "done";

export type AddEmailSignInViewProps = {
  ids: string;
  step: AddEmailStep;
  email: string;
  code: string;
  sentTo: string;
  busy: boolean;
  problem: string | null;
  onStart: () => void;
  onCancel: () => void;
  onEmail: (value: string) => void;
  onCode: (value: string) => void;
  onSendCode: (event: FormEvent) => void;
  onCheckCode: (event: FormEvent) => void;
};

/** Settings → Sign-in methods → Add email sign-in (#2877). */
export function AddEmailSignInView(props: AddEmailSignInViewProps) {
  const { ids, step, email, code, sentTo, busy, problem } = props;
  return (
    <div className="email-notices__add" data-step={step}>
      {step === "idle" ? (
        <>
          <p className="email-notices__hint">
            Add your email as a second way in. If you lose your passkey, a code sent to that address
            still opens this account.
          </p>
          <div className="email-notices__actions">
            <Button onClick={props.onStart}>Add email sign-in</Button>
          </div>
        </>
      ) : null}

      {step === "email" ? (
        <form className="email-notices__form" onSubmit={props.onSendCode}>
          <label className="email-notices__label" htmlFor={`${ids}-email`}>Email address</label>
          <input
            id={`${ids}-email`}
            className="ui-input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => props.onEmail(event.target.value)}
            required
          />
          <div className="email-notices__actions">
            <Button type="submit" disabled={busy || !email.trim()}>{busy ? "Sending…" : "Send code"}</Button>
            <Button variant="ghost" onClick={props.onCancel} disabled={busy}>Cancel</Button>
          </div>
        </form>
      ) : null}

      {step === "code" ? (
        <form className="email-notices__form" onSubmit={props.onCheckCode}>
          <p className="email-notices__hint">
            Enter the code we sent to <strong>{sentTo}</strong>. Your device will then ask for your
            passkey once, to approve the new sign-in method.
          </p>
          <label className="email-notices__label" htmlFor={`${ids}-code`}>{EMAIL_CODE_LENGTH}-digit code</label>
          <input
            id={`${ids}-code`}
            className="ui-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={EMAIL_CODE_LENGTH}
            value={code}
            onChange={(event) => props.onCode(event.target.value)}
            required
          />
          <div className="email-notices__actions">
            <Button type="submit" disabled={busy || code.trim().length !== EMAIL_CODE_LENGTH}>
              {busy ? "Checking…" : "Continue"}
            </Button>
            <Button variant="ghost" onClick={props.onCancel} disabled={busy}>Cancel</Button>
          </div>
        </form>
      ) : null}

      {step === "approving" ? (
        <p className="email-notices__note" role="status">
          Approve with your passkey when your device asks. Adding the email to your account then
          takes up to a minute; keep this page open.
        </p>
      ) : null}

      {step === "done" ? (
        <p className="email-notices__note" role="status">
          Done. <strong>{sentTo}</strong> now signs in to this account too: choose Sign in and enter
          that address to get a code.
        </p>
      ) : null}

      {problem ? <p className="email-notices__warning" role="alert">{problem}</p> : null}
    </div>
  );
}

type Props = {
  token: string;
  /** Called once the email is recorded, so the list can reload. */
  onAdded: () => void;
  /** Opens on the address form: the person just removed the old email to replace it. */
  replacing?: boolean;
};

export default function AddEmailSignIn({ token, onAdded, replacing = false }: Props) {
  const ids = useId();
  const { address, kernelAccount } = useAuth();
  const { publicClient, chainId } = useZeroDev();
  const [step, setStep] = useState<AddEmailStep>(replacing ? "email" : "idle");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<EmailCodeChallenge | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const run = async (work: () => Promise<void>, onFail?: () => void) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(addEmailProblem(error));
      onFail?.();
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    setStep("idle");
    setCode("");
    setChallenge(null);
    setProblem(null);
  };

  const sendCode = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      setChallenge(await sendEmailCode(email));
      setCode("");
      setStep("code");
    });
  };

  const checkCode = (event: FormEvent) => {
    event.preventDefault();
    if (!challenge || !address || !publicClient) return;
    const account = address as Address;
    const client = publicClient as PublicClient;
    void run(
      async () => {
        const passkey = rememberedPasskeyKey(account);
        if (!passkey) throw Object.assign(new Error("passkey_mismatch"), { code: "passkey_mismatch" });
        const signer = await verifyEmailCode(challenge, code);
        setStep("approving");
        try {
          const ownAccount = await buildHostedKernelAccount(client, chainId, signer);
          const record = {
            signerAddress: signer.address,
            ...passkeyRecordFields(passkey),
            ownAccountAddress: ownAccount.address,
          };
          // Refusals (one email, one account) come before the passkey approves anything.
          await checkEmailSignInMethod(token, record);
          const validator = await hostedSignerValidator(client, chainId, signer);
          const current = await installedEmailSigner(client, validator.address, account);
          if (current && current.toLowerCase() !== signer.address.toLowerCase()) {
            // An email the list does not show (this block appears only while
            // none is listed): an earlier try or a removal that stopped half
            // way. The passkey removes it first, so it cannot stay a hidden
            // way in.
            await sendContractTransaction(client, chainId, account, emailSignerRemoveData(validator.address), BigInt(0), account, kernelAccount ?? undefined);
            const gone = await waitForEmailSigner(client, validator.address, account, null);
            if (!gone) throw Object.assign(new Error("still_installed"), { code: "still_installed" });
          }
          if (current?.toLowerCase() !== signer.address.toLowerCase()) {
            const data = await emailSignerInstallData(validator, account);
            await sendContractTransaction(client, chainId, account, data, BigInt(0), account, kernelAccount ?? undefined);
            const installed = await waitForEmailSigner(client, validator.address, account, signer.address);
            if (!installed) throw Object.assign(new Error("not_installed"), { code: "not_installed" });
          }
          await addEmailSignInMethod(token, record);
        } finally {
          // The email session was only needed to learn the key; this browser stays on the passkey.
          await signOutHostedWallet().catch(() => {});
        }
        setStep("done");
        onAdded();
      },
      // The code is spent once checked: a retry starts from the address.
      () => setStep("email"),
    );
  };

  return (
    <AddEmailSignInView
      ids={ids}
      step={step}
      email={email}
      code={code}
      sentTo={challenge?.email ?? email}
      busy={busy}
      problem={problem}
      onStart={() => setStep("email")}
      onCancel={cancel}
      onEmail={setEmail}
      onCode={setCode}
      onSendCode={sendCode}
      onCheckCode={checkCode}
    />
  );
}
