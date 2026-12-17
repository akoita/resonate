"use client";

import Link from "next/link";
import { forgetRememberedAccount, rememberedAccount, type RememberedAccount } from "../../lib/rememberedAccount";
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { useAuth, type EmailSignInResult } from "./AuthProvider";
import { EMAIL_CODE_LENGTH, openGoogleWindow, type EmailCodeChallenge } from "../../lib/hostedWallet";
import styles from "./InviteSignupDialog.module.css";

type Props = {
  open: boolean;
  /** An invitation code already known for this tab (from an invitation link). */
  initialInviteCode?: string;
  /** Which button opened the window; only the wording of the passkey choice differs. */
  intent?: SignInIntent;
  /** Offer "Continue with Google" (#2876). */
  google?: boolean;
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
export default function EmailSignInDialog({ open, initialInviteCode = "", intent = "sign-in", google = false, onPasskey, onWaitlist, onClose }: Props) {
  const { emailSendCode, emailVerify, emailFinish, googleSignIn } = useAuth();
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
  // Which proof the invitation step follows: the wording differs.
  const [via, setVia] = useState<SignInVia>("email");
  const googleAbort = useRef<AbortController | null>(null);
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
    googleAbort.current?.abort();
    googleAbort.current = null;
    setStep("email");
    setVia("email");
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

  // The Google window must open during the click itself, before any wait.
  const continueWithGoogle = () => {
    const popup = openGoogleWindow();
    const abort = new AbortController();
    googleAbort.current = abort;
    setVia("google");
    setStep("google");
    const invite = (inviteCode || initialInviteCode).trim();
    void run(async () => {
      try {
        const result = await googleSignIn(popup, { inviteCode: invite || undefined, signal: abort.signal });
        if (abort.signal.aborted) return;
        const next = afterEmailSignIn(result, "google");
        if (next.close) {
          close();
          return;
        }
        // A refusal other than the invitation goes back to the first step.
        setStep(next.step === "invite" ? "invite" : "email");
        setProblem(next.problem);
      } catch (error) {
        if (abort.signal.aborted) return;
        setStep("email");
        throw error;
      } finally {
        if (googleAbort.current === abort) googleAbort.current = null;
      }
    });
  };

  // The attempt's own `run` ends once the abort is seen and turns the buttons back on.
  const cancelGoogle = () => {
    googleAbort.current?.abort();
    googleAbort.current = null;
    setStep("email");
  };

  const continueRemembered = () => {
    if (!remembered) return;
    if (remembered.kind === "google") {
      continueWithGoogle();
      return;
    }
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
        via={via}
        onGoogle={google ? continueWithGoogle : undefined}
        onCancelGoogle={cancelGoogle}
        onPasskey={onPasskey ? () => { close(); onPasskey(intent, { another: remembered?.kind === "passkey" }); } : undefined}
        remembered={remembered}
        onContinue={continueRemembered}
        onForget={() => { forgetRememberedAccount(); setRemembered(null); }}
        onWaitlist={onWaitlist ? () => { close(); onWaitlist(); } : undefined}
      />
    </dialog>
  );
}

export type EmailSignInStep = "email" | "code" | "google" | "invite";
export type SignInVia = "email" | "google";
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
  /** Whether the person proved an email code or a Google account. */
  via?: SignInVia;
  /** Absent hides "Continue with Google". */
  onGoogle?: () => void;
  /** Stop waiting for the Google window. */
  onCancelGoogle?: () => void;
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
  intent = "sign-in", via = "email", onGoogle, onCancelGoogle, onPasskey, onWaitlist, remembered, onContinue, onForget,
}: EmailSignInViewProps) {
  // A remembered Google account is offered only where Google is on.
  const offered = intent === "sign-in" && remembered && onContinue && (remembered.kind !== "google" || onGoogle) ? remembered : null;
  const proof = via === "google" ? "Your Google account is confirmed" : "Your email is confirmed";
  return (
    <>
  {step === "email" ? (
    <>
      {offered ? (
        <>
          <p className={styles.lead}>Last time on this browser:</p>
          <button type="button" className={styles.button} onClick={onContinue} disabled={busy}>
            {offered.kind === "passkey"
              ? "Continue with your passkey"
              : offered.kind === "google" ? "Continue with Google" : `Continue as ${offered.label}`}
          </button>
          <p className={styles.rememberedHint}>
            {offered.kind === "passkey"
              ? `Account ${offered.label}. Your device asks for its passkey.`
              : offered.kind === "google"
                ? "A Google window opens to confirm it's you."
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
      {onGoogle ? (
        <>
          <button type="button" className={styles.google} onClick={onGoogle} disabled={busy}>
            <GoogleMark />
            Continue with Google
          </button>
          <p className={styles.orLine}><span>or use your email</span></p>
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

  {step === "google" ? (
    <>
      <p className={styles.lead}>
        Finish signing in in the Google window. If you don&rsquo;t see it, it may be behind this one.
      </p>
      <p className={styles.hint}>
        We get your name and email address from Google, never your password.
      </p>
      <div className={styles.row}>
        <button type="button" className={styles.secondary} onClick={onCancelGoogle}>
          Cancel
        </button>
      </div>
    </>
  ) : null}

  {step === "invite" ? (
    <>
      {intent === "sign-in" ? (
        <>
          <p className={styles.lead}>
            {via === "google"
              ? "Your Google account is confirmed, but no Resonate account signs in with it yet."
              : "Your email is confirmed, but no Resonate account signs in with this address yet."}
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
          {proof}. Resonate is open by invitation during the preview, so a new account needs an invitation code.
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

/** Google's "G", in its own colours, as its sign-in branding asks. */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
