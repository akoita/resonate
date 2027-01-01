"use client";

import { useId, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { useKnownText } from "../../i18n/CatalogProvider";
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
import { useWalletClient } from "../../hooks/useWalletClient";
import { Button } from "../ui/Button";

/** Changing how you sign in is one of the actions Resonate pays the network fee for. */
const SIGN_IN_FEE = { sponsoredAction: "sign_in_method" } as const;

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
  const t = useTranslations("SignInMethods");
  const say = useKnownText();
  const tCommon = useTranslations("Common");
  const { ids, step, email, code, sentTo, busy, problem } = props;
  return (
    <div className="email-notices__add" data-step={step}>
      {step === "idle" ? (
        <>
          <p className="email-notices__hint">
            {t("email.lead")}
          </p>
          <div className="email-notices__actions">
            <Button onClick={props.onStart}>{t("email.add")}</Button>
          </div>
        </>
      ) : null}

      {step === "email" ? (
        <form className="email-notices__form" onSubmit={props.onSendCode}>
          <label className="email-notices__label" htmlFor={`${ids}-email`}>{t("email.address")}</label>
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
            <Button type="submit" disabled={busy || !email.trim()}>{busy ? t("email.sending") : t("email.send")}</Button>
            <Button variant="ghost" onClick={props.onCancel} disabled={busy}>{tCommon("cancel")}</Button>
          </div>
        </form>
      ) : null}

      {step === "code" ? (
        <form className="email-notices__form" onSubmit={props.onCheckCode}>
          <p className="email-notices__hint">
            {t.rich("email.enterCode", { sentTo, strong: (chunks) => <strong>{chunks}</strong> })}
          </p>
          <label className="email-notices__label" htmlFor={`${ids}-code`}>{t("email.codeLabel", { EMAIL_CODE_LENGTH })}</label>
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
              {busy ? t("email.checking") : t("email.continue")}
            </Button>
            <Button variant="ghost" onClick={props.onCancel} disabled={busy}>{tCommon("cancel")}</Button>
          </div>
        </form>
      ) : null}

      {step === "approving" ? (
        <p className="email-notices__note" role="status">
          {t("email.approve")}
        </p>
      ) : null}

      {step === "done" ? (
        <p className="email-notices__note" role="status">
          {t.rich("email.done", { sentTo, strong: (chunks) => <strong>{chunks}</strong> })}
        </p>
      ) : null}

      {problem ? <p className="email-notices__warning" role="alert">{say(problem)}</p> : null}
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
  const { publicClient, chainId } = useWalletClient();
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
            await sendContractTransaction(client, chainId, account, emailSignerRemoveData(validator.address), BigInt(0), account, kernelAccount ?? undefined, SIGN_IN_FEE);
            const gone = await waitForEmailSigner(client, validator.address, account, null);
            if (!gone) throw Object.assign(new Error("still_installed"), { code: "still_installed" });
          }
          if (current?.toLowerCase() !== signer.address.toLowerCase()) {
            const data = await emailSignerInstallData(validator, account);
            await sendContractTransaction(client, chainId, account, data, BigInt(0), account, kernelAccount ?? undefined, SIGN_IN_FEE);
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
