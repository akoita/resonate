"use client";

import Link from "next/link";
import { forgetRememberedAccount, rememberedAccount, type RememberedAccount } from "../../lib/rememberedAccount";
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { useAuth, type EmailSignInResult } from "./AuthProvider";
import { EMAIL_CODE_LENGTH, type EmailCodeChallenge } from "../../lib/hostedWallet";
import styles from "./InviteSignupDialog.module.css";

type Props = {
  open: boolean;
  /** An invitation code already known for this tab (from an invitation link). */
  initialInviteCode?: string;
  /** Which button opened the window; only the wording of the passkey choice differs. */
  intent?: SignInIntent;
  /** The person chose a passkey instead. The window closes first. */
  onPasskey?: (intent: SignInIntent, options?: { another?: boolean }) => void;
  /** The person has no invitation code and wants the waiting list. The window closes first. */
  onWaitlist?: () => void;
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
export default function EmailSignInDialog({ open, initialInviteCode = "", intent = "sign-in", onPasskey, onWaitlist, onClose }: Props) {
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
  // Read when the window opens: the hint can change between two openings.
  const [remembered, setRemembered] = useState<RememberedAccount | null>(null);
  useEffect(() => {
    if (open) setRemembered(rememberedAccount());
  }, [open]);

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

  const continueRemembered = () => {
    if (!remembered) return;
    if (remembered.kind === "passkey") {
      close();
      onPasskey?.("sign-in");
      return;
    }
    const address = remembered.email;
    setEmail(address);
    void run(async () => {
      setChallenge(await emailSendCode(address));
      setCode("");
      setStep("code");
    });
  };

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
        <h2 id={`${ids}-title`} className={styles.title}>{intent === "create" ? "Create your account" : "Sign in to Resonate"}</h2>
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
        intent={intent}
        onPasskey={onPasskey ? () => { close(); onPasskey(intent, { another: remembered?.kind === "passkey" }); } : undefined}
        remembered={remembered}
        onContinue={continueRemembered}
        onForget={() => { forgetRememberedAccount(); setRemembered(null); }}
        onWaitlist={onWaitlist ? () => { close(); onWaitlist(); } : undefined}
      />
    </dialog>
  );
}

export type EmailSignInStep = "email" | "code" | "invite";
export type SignInIntent = "sign-in" | "create";

/**
 * What the dialog does with the outcome of a sign-in attempt: close, or stay
 * with a message, moving to the invitation step when a new account needs a code.
 */
export function afterEmailSignIn(result: EmailSignInResult, step: EmailSignInStep):
  | { close: true }
  | { close: false; step: EmailSignInStep; problem: string } {
  if (result.ok) return { close: true };
  const needsInvite = Boolean(result.errorCode?.startsWith("invite_"));
  // Arriving at the invitation step, the step's own text already says a code
  // is needed; the same sentence in red right under it read as a failure.
  const arriving = needsInvite && step !== "invite" && result.errorCode === "invite_required";
  return { close: false, step: needsInvite ? "invite" : step, problem: arriving ? "" : result.message };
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
  intent?: SignInIntent;
  /** Absent hides the passkey choice. */
  onPasskey?: () => void;
  /** The account this browser signed in to last, offered first on sign-in. */
  remembered?: RememberedAccount | null;
  /** Continue with the remembered account. */
  onContinue?: () => void;
  /** Stop offering the remembered account on this browser. */
  onForget?: () => void;
  /** Absent hides the way to the waiting list. */
  onWaitlist?: () => void;
};

/** The three steps, without state: email address, code, invitation code. */
export function EmailSignInView({
  ids, step, email, code, inviteCode, sentTo, busy, problem, resent, fieldRef,
  onEmail, onCode, onInviteCode, onSendCode, onResend, onStartOver, onCheckCode, onFinish,
  intent = "sign-in", onPasskey, onWaitlist, remembered, onContinue, onForget,
}: EmailSignInViewProps) {
  const offered = intent === "sign-in" && remembered && onContinue ? remembered : null;
  return (
    <>
  {step === "email" ? (
    <>
      {offered ? (
        <>
          <p className={styles.lead}>Last time on this browser:</p>
          <button type="button" className={styles.button} onClick={onContinue} disabled={busy}>
            {offered.kind === "passkey" ? "Continue with your passkey" : `Continue as ${offered.label}`}
          </button>
          <p className={styles.rememberedHint}>
            {offered.kind === "passkey"
              ? `Account ${offered.label}. Your device asks for its passkey.`
              : "We email a new code to that address."}
            {onForget ? (
              <>
                {" "}
                <button type="button" className="wallet-error-action" onClick={onForget} disabled={busy}>
                  Forget this account on this browser
                </button>
              </>
            ) : null}
          </p>
          <hr className={styles.divider} />
          <h3 className={styles.subtitle}>Use another account</h3>
        </>
      ) : null}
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
          We use this address for required notices about your account, never marketing. You can change or
          remove it in Settings.
        </p>
      </form>
      {intent === "create" && onWaitlist ? (
        <p className={styles.lead}>
          New accounts need an invitation code during the preview. No code yet?{" "}
          <button type="button" className="wallet-error-action" onClick={onWaitlist} disabled={busy}>
            Join the waiting list
          </button>
        </p>
      ) : null}
      {onPasskey ? (
        <>
          <hr className={styles.divider} />
          <h3 className={styles.subtitle}>
            {intent === "create" ? "Prefer a passkey?" : offered?.kind === "passkey" ? "A different passkey?" : "Have a passkey?"}
          </h3>
          <p className={styles.lead}>
            {intent === "create"
              ? "Use your face, fingerprint or device PIN instead of email. The passkey is saved on this device."
              : "Your device will show the passkeys saved for Resonate. Pick the one for your account."}
          </p>
          <button type="button" className={styles.secondary} onClick={onPasskey} disabled={busy}>
            {intent === "create"
              ? "Create an account with a passkey"
              : offered?.kind === "passkey" ? "Sign in with another passkey" : "Sign in with a passkey"}
          </button>
          {intent === "sign-in" ? (
            <details className={styles.lost}>
              <summary>Lost your passkey or device?</summary>
              <p>
                Added email sign-in to your account? Use your email address above. Otherwise, passkeys
                usually sync through your phone&rsquo;s or browser&rsquo;s password manager: try a device
                signed in to it. A passkey that is gone everywhere cannot be replaced yet.{" "}
                <Link href="/help/sign-in-and-lost-device#lost-device">What to do</Link>
              </p>
            </details>
          ) : null}
        </>
      ) : null}
    </>
  ) : null}

  {step === "code" ? (
    <>
      <p className={styles.lead}>
        Enter the code we sent to <strong>{sentTo}</strong>. It can take a minute; check your spam folder too.
      </p>
      <p className={styles.hint}>
        The email comes from our sign-in provider: look for a sender named &quot;Notifications&quot; and a
        subject that starts with the code.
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
      {intent === "sign-in" ? (
        <>
          <p className={styles.lead}>
            Your email is confirmed, but no Resonate account signs in with this address yet.
          </p>
          {onPasskey ? (
            <p className={styles.lead}>
              Created your account with a passkey?{" "}
              <button type="button" className="wallet-error-action" onClick={onPasskey} disabled={busy}>
                Sign in with your passkey
              </button>
            </p>
          ) : null}
          <p className={styles.lead}>
            New here? Resonate is open by invitation during the preview: enter your invitation code to create an account.
          </p>
        </>
      ) : (
        <p className={styles.lead}>
          Your email is confirmed. Resonate is open by invitation during the preview, so a new account needs an invitation code.
        </p>
      )}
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
      {onWaitlist ? (
        <p className={styles.lead}>
          No invitation yet?{" "}
          <button type="button" className="wallet-error-action" onClick={onWaitlist} disabled={busy}>
            Join the waiting list
          </button>
        </p>
      ) : null}
    </>
  ) : null}

  <p id={`${ids}-status`} className={`${styles.message} ${problem ? styles.problem : styles.ok}`} role="status">
    {problem ?? (resent ? "We sent a new code." : "")}
  </p>
    </>
  );
}
