"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { useAuth, type EmailSignInResult } from "./AuthProvider";
import { EMAIL_CODE_LENGTH, type EmailCodeChallenge } from "../../lib/hostedWallet";
import styles from "./InviteSignupDialog.module.css";

type Props = {
  open: boolean;
  /** An invitation code already known for this tab (from an invitation link). */
  initialInviteCode?: string;
  onClose: () => void;
};

const GENERIC_PROBLEM = "Something went wrong. Please try again.";

function problemText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : GENERIC_PROBLEM;
}

/**
 * Sign in, or create an account, with a code sent by email (#2876). One form
 * serves both: the server knows whether the address already has an account.
 * A new account during the invitation-only preview is asked for its code as a
 * last step, without a second email. A native modal `<dialog>`, like the
 * invitation dialog whose styles it shares.
 */
export default function EmailSignInDialog({ open, initialInviteCode = "", onClose }: Props) {
  const { emailSendCode, emailVerify, emailFinish } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ids = useId();
  const [step, setStep] = useState<EmailSignInStep>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [challenge, setChallenge] = useState<EmailCodeChallenge | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const stepFieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Each step replaces the field that had focus: move focus to the new one.
  useEffect(() => {
    if (open) stepFieldRef.current?.focus();
  }, [open, step]);

  const reset = () => {
    setStep("email");
    setCode("");
    setChallenge(null);
    setProblem(null);
    setResent(false);
    setBusy(false);
  };

  const close = () => {
    reset();
    onClose();
  };

  const settle = (result: EmailSignInResult) => {
    const next = afterEmailSignIn(result, step);
    if (next.close) {
      close();
      return;
    }
    setStep(next.step);
    setProblem(next.problem);
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    setResent(false);
    try {
      await work();
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  };

  const sendCode = (event?: FormEvent) => {
    event?.preventDefault();
    return run(async () => {
      setChallenge(await emailSendCode(email));
      setCode("");
      setStep("code");
    });
  };

  const resendCode = () =>
    run(async () => {
      setChallenge(await emailSendCode(email));
      setCode("");
      setResent(true);
    });

  const checkCode = (event: FormEvent) => {
    event.preventDefault();
    if (!challenge) return;
    const invite = (inviteCode || initialInviteCode).trim();
    void run(async () => settle(await emailVerify(challenge, code, invite || undefined)));
  };

  const finishWithInvite = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => settle(await emailFinish(inviteCode.trim())));
  };

  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={`${ids}-title`} onClose={close}>
      <div className={styles.header}>
        <h2 id={`${ids}-title`} className={styles.title}>Continue with email</h2>
        <button type="button" className={styles.close} onClick={close} aria-label="Close">×</button>
      </div>

      <EmailSignInView
        ids={ids}
        step={step}
        email={email}
        code={code}
        inviteCode={inviteCode}
        sentTo={challenge?.email ?? ""}
        busy={busy}
        problem={problem}
        resent={resent}
        fieldRef={stepFieldRef}
        onEmail={setEmail}
        onCode={setCode}
        onInviteCode={setInviteCode}
        onSendCode={sendCode}
        onResend={() => void resendCode()}
        onStartOver={reset}
        onCheckCode={checkCode}
        onFinish={finishWithInvite}
      />
    </dialog>
  );
}

export type EmailSignInStep = "email" | "code" | "invite";

/**
 * What the dialog does with the outcome of a sign-in attempt: close, or stay
 * with a message, moving to the invitation step when a new account needs a code.
 */
export function afterEmailSignIn(result: EmailSignInResult, step: EmailSignInStep):
  | { close: true }
  | { close: false; step: EmailSignInStep; problem: string } {
  if (result.ok) return { close: true };
  return { close: false, step: result.errorCode?.startsWith("invite_") ? "invite" : step, problem: result.message };
}

export type EmailSignInViewProps = {
  ids: string;
  step: EmailSignInStep;
  email: string;
  code: string;
  inviteCode: string;
  sentTo: string;
  busy: boolean;
  problem: string | null;
  resent: boolean;
  fieldRef?: RefObject<HTMLInputElement | null>;
  onEmail: (value: string) => void;
  onCode: (value: string) => void;
  onInviteCode: (value: string) => void;
  onSendCode: (event: FormEvent) => void;
  onResend: () => void;
  onStartOver: () => void;
  onCheckCode: (event: FormEvent) => void;
  onFinish: (event: FormEvent) => void;
};

/** The three steps, without state: email address, code, invitation code. */
export function EmailSignInView({
  ids, step, email, code, inviteCode, sentTo, busy, problem, resent, fieldRef,
  onEmail, onCode, onInviteCode, onSendCode, onResend, onStartOver, onCheckCode, onFinish,
}: EmailSignInViewProps) {
  return (
    <>
  {step === "email" ? (
    <>
      <p className={styles.lead}>
        We&rsquo;ll email you a {EMAIL_CODE_LENGTH}-digit code. No password. The same address always opens the same account.
      </p>
      <form className={styles.form} onSubmit={onSendCode}>
        <label className={styles.label} htmlFor={`${ids}-email`}>Email address</label>
        <div className={styles.row}>
          <input
            ref={fieldRef}
            id={`${ids}-email`}
            className={styles.input}
            type="email"
            value={email}
            onChange={(event) => onEmail(event.target.value)}
            autoComplete="email"
            maxLength={254}
            required
            aria-describedby={`${ids}-status`}
          />
          <button type="submit" className={styles.button} disabled={busy || !email.trim()}>
            {busy ? "Sending…" : "Send code"}
          </button>
        </div>
        <p className={`wallet-legal-links ${styles.legal}`}>
          By creating an account, you agree to the <Link href="/terms">Terms</Link> and acknowledge
          the <Link href="/privacy">Privacy Policy</Link> and <Link href="/refunds">Refund Policy</Link>.
        </p>
      </form>
    </>
  ) : null}

  {step === "code" ? (
    <>
      <p className={styles.lead}>
        Enter the code we sent to <strong>{sentTo}</strong>. It can take a minute; check your spam folder too.
      </p>
      <form className={styles.form} onSubmit={onCheckCode}>
        <label className={styles.label} htmlFor={`${ids}-code`}>{EMAIL_CODE_LENGTH}-digit code</label>
        <div className={styles.row}>
          <input
            ref={fieldRef}
            id={`${ids}-code`}
            className={styles.input}
            value={code}
            onChange={(event) => onCode(event.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 \-]*"
            maxLength={EMAIL_CODE_LENGTH + 2}
            spellCheck={false}
            required
            aria-describedby={`${ids}-status`}
          />
          <button type="submit" className={styles.button} disabled={busy || !code.trim()}>
            {busy ? "Checking…" : "Continue"}
          </button>
        </div>
        <div className={styles.row}>
          <button type="button" className={styles.secondary} onClick={onResend} disabled={busy}>
            Send a new code
          </button>
          <button type="button" className={styles.secondary} onClick={onStartOver} disabled={busy}>
            Use another address
          </button>
        </div>
      </form>
    </>
  ) : null}

  {step === "invite" ? (
    <>
      <p className={styles.lead}>
        Your email is confirmed. Resonate is open by invitation during the preview, so a new account needs an invitation code.
      </p>
      <form className={styles.form} onSubmit={onFinish}>
        <label className={styles.label} htmlFor={`${ids}-invite`}>Invitation code</label>
        <div className={styles.row}>
          <input
            ref={fieldRef}
            id={`${ids}-invite`}
            className={styles.input}
            value={inviteCode}
            onChange={(event) => onInviteCode(event.target.value)}
            placeholder="XXXX-XXXX-XXXX"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={64}
            required
            aria-describedby={`${ids}-status`}
          />
          <button type="submit" className={styles.button} disabled={busy || !inviteCode.trim()}>
            {busy ? "Creating…" : "Create account"}
          </button>
        </div>
      </form>
    </>
  ) : null}

  <p id={`${ids}-status`} className={`${styles.message} ${problem ? styles.problem : styles.ok}`} role="status">
    {problem ?? (resent ? "We sent a new code." : "")}
  </p>
    </>
  );
}
