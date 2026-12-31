"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { LocalAccount } from "viem";
import {
  EMAIL_CODE_LENGTH,
  HostedWalletError,
  openGoogleWindow,
  sendEmailCode,
  signInWithGoogle,
  type EmailCodeChallenge,
  verifyEmailCode,
} from "../../lib/hostedWallet";
import { rememberedAccount } from "../../lib/rememberedAccount";
import { OtherAccountError } from "../../lib/signedInAccount";
import styles from "./InviteSignupDialog.module.css";

type Props = {
  /** The person proved their email or Google account. Rejects when it opens another account. */
  onProved: (signer: LocalAccount) => Promise<void>;
  onClose: () => void;
};

/**
 * Asks someone who is signed in with email or Google to prove it again, over
 * the page they are on. The wallet provider's session is much shorter than
 * Resonate's, and an action that needs the account must not cost them the form
 * they filled in. Shown only while it is needed, so it opens as it mounts.
 */
export default function ConfirmAccountDialog({ onProved, onClose }: Props) {
  const t = useTranslations("ConfirmAccount");
  const ids = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const googleAbort = useRef<AbortController | null>(null);
  const [remembered] = useState(() => rememberedAccount());
  const byGoogle = remembered?.kind === "google";
  const [email, setEmail] = useState(remembered?.kind === "email" ? remembered.email : "");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<EmailCodeChallenge | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => googleAbort.current?.abort();
  }, []);

  useEffect(() => {
    fieldRef.current?.focus();
  }, [challenge]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      if (error instanceof HostedWalletError) {
        setProblem(error.message);
      } else {
        // The code is spent by now: start from the address.
        setChallenge(null);
        setCode("");
        setProblem(t(error instanceof OtherAccountError ? "otherAccount" : "failed"));
      }
    } finally {
      setBusy(false);
    }
  };

  const send = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      setChallenge(await sendEmailCode(email));
      setCode("");
    });
  };

  const check = (event: FormEvent) => {
    event.preventDefault();
    if (!challenge) return;
    void run(async () => {
      await onProved(await verifyEmailCode(challenge, code));
    });
  };

  // The Google window must open during the click itself, before any wait.
  const google = () => {
    const popup = openGoogleWindow();
    const abort = new AbortController();
    googleAbort.current = abort;
    void run(async () => {
      const signer = await signInWithGoogle(popup, { signal: abort.signal });
      if (!abort.signal.aborted) await onProved(signer);
    });
  };

  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={`${ids}-title`} onClose={onClose}>
      <div className={styles.header}>
        <h2 id={`${ids}-title`} className={styles.title}>{t("title")}</h2>
        <button type="button" className={styles.close} onClick={onClose} aria-label={t("close")}>×</button>
      </div>
      {byGoogle ? (
        <>
          <p className={styles.lead}>{t("leadGoogle")}</p>
          <button type="button" className={styles.button} onClick={google} disabled={busy}>
            {t(busy ? "checking" : "google")}
          </button>
        </>
      ) : challenge ? (
        <form className={styles.form} onSubmit={check}>
          <p className={styles.lead}>{t("sent", { email: challenge.email })}</p>
          <label className={styles.label} htmlFor={`${ids}-code`}>{t("code", { count: EMAIL_CODE_LENGTH })}</label>
          <div className={styles.row}>
            <input
              ref={fieldRef}
              id={`${ids}-code`}
              className={styles.input}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={EMAIL_CODE_LENGTH + 2}
              required
              aria-describedby={`${ids}-status`}
            />
            <button type="submit" className={styles.button} disabled={busy || !code.trim()}>
              {t(busy ? "checking" : "confirm")}
            </button>
          </div>
          <div className={styles.row}>
            <button type="button" className={styles.secondary} onClick={() => setChallenge(null)} disabled={busy}>
              {t("again")}
            </button>
          </div>
        </form>
      ) : (
        <form className={styles.form} onSubmit={send}>
          <p className={styles.lead}>{t("lead")}</p>
          <label className={styles.label} htmlFor={`${ids}-email`}>{t("email")}</label>
          <div className={styles.row}>
            <input
              ref={fieldRef}
              id={`${ids}-email`}
              className={styles.input}
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
              aria-describedby={`${ids}-status`}
            />
            <button type="submit" className={styles.button} disabled={busy || !email.trim()}>
              {t(busy ? "sending" : "send")}
            </button>
          </div>
        </form>
      )}
      <p id={`${ids}-status`} className={`${styles.message} ${styles.problem}`} role="status">{problem ?? ""}</p>
    </dialog>
  );
}
