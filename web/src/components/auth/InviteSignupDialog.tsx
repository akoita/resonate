"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { checkInvitationCode, joinWaitlist, type InvitationCheck, type InvitationRole } from "../../lib/api";
import { describeInvitationCheck, looksLikeSignInCode, NOT_AN_INVITATION_CODE } from "../../lib/invitationCopy";
import styles from "./InviteSignupDialog.module.css";
import { useKnownText } from "../../i18n/CatalogProvider";

type Props = {
  open: boolean;
  initialCode?: string;
  /** Shown above the form, e.g. why the dialog opened after a refused sign-in. */
  notice?: string;
  onClose: () => void;
  /** Start the passkey sign-up with a code the server accepted. */
  onCreateAccount: (code: string) => void;
};

/**
 * Sign-up during an invitation-only preview (#2662): check a code, create the
 * account with it, or join the waiting list. A native modal `<dialog>`: the
 * browser handles focus, Escape and the inert page.
 */
export default function InviteSignupDialog({ open, initialCode = "", notice, onClose, onCreateAccount }: Props) {
  const t = useTranslations("InviteSignup");
  const tErrors = useTranslations("Errors");
  const tEmailSignIn = useTranslations("EmailSignIn");
  const tSignupEmail = useTranslations("SignupEmail");
  const tAuth = useTranslations("Auth");
  const say = useKnownText();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ids = useId();
  const [code, setCode] = useState(initialCode);
  const [check, setCheck] = useState<InvitationCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [kind, setKind] = useState<InvitationRole>("listener");
  const [consent, setConsent] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState<{ email: string; emailSent: boolean } | null>(null);
  const joinedRef = useRef<HTMLDivElement>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // The dialog stays mounted between openings. Each opening starts fresh, so
  // an earlier "You're on the waiting list" does not outlive the entry (an
  // operator may have removed it) and the form is there to join again.
  useEffect(() => {
    if (!open) return;
    setJoined(null);
    setJoinError(null);
    setCheck(null);
    setCodeError(null);
  }, [open]);

  useEffect(() => {
    if (open && initialCode) setCode(initialCode);
  }, [open, initialCode]);

  const submitCode = async (event: FormEvent) => {
    event.preventDefault();
    if (check?.status === "valid") {
      onCreateAccount(code.trim());
      return;
    }
    if (looksLikeSignInCode(code)) {
      setCheck(null);
      setCodeError(NOT_AN_INVITATION_CODE);
      return;
    }
    setChecking(true);
    setCodeError(null);
    try {
      setCheck(await checkInvitationCode(code.trim()));
    } catch (error) {
      setCheck(null);
      setCodeError(error instanceof Error ? error.message : t("codeCheckFailed"));
    } finally {
      setChecking(false);
    }
  };

  const submitWaitlist = async (event: FormEvent) => {
    event.preventDefault();
    setJoining(true);
    setJoinError(null);
    try {
      const result = await joinWaitlist({ email: email.trim(), kind, consent });
      setJoined({ email: email.trim(), emailSent: result?.confirmationEmail === true });
    } catch (error) {
      setJoinError(error instanceof Error ? error.message : tErrors("generic"));
    } finally {
      setJoining(false);
    }
  };

  // The form, and the button that had focus, are replaced by the
  // confirmation: move focus there so it is seen and announced.
  useEffect(() => {
    if (joined) joinedRef.current?.focus();
  }, [joined]);

  const valid = check?.status === "valid";

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={`${ids}-title`}
      onClose={onClose}
    >
      <div className={styles.header}>
        <h2 id={`${ids}-title`} className={styles.title}>{tEmailSignIn("createTitle")}</h2>
        <button type="button" className={styles.close} onClick={onClose} aria-label={tSignupEmail("close")}>×</button>
      </div>
      <p className={styles.lead}>
        {notice ?? t("lead")}
      </p>

      <form className={styles.form} onSubmit={submitCode}>
        <label className={styles.label} htmlFor={`${ids}-code`}>{tEmailSignIn("inviteLabel")}</label>
        <div className={styles.row}>
          <input
            id={`${ids}-code`}
            className={styles.input}
            value={code}
            onChange={(event) => { setCode(event.target.value); setCheck(null); }}
            placeholder="XXXX-XXXX-XXXX"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={64}
            required
            aria-describedby={`${ids}-code-status`}
          />
          <button type="submit" className={styles.button} disabled={checking || !code.trim()}>
            {valid ? tAuth("createAccount") : checking ? tEmailSignIn("checking") : t("checkCode")}
          </button>
        </div>
        <p id={`${ids}-code-status`} className={`${styles.message} ${valid ? styles.ok : styles.problem}`} role="status">
          {say(check ? describeInvitationCheck(check) : codeError ?? "")}
        </p>
        <p className={`wallet-legal-links ${styles.legal}`}>
          {t.rich("legal", { link: (chunks) => <Link href="/terms">{chunks}</Link>, link2: (chunks) => <Link href="/privacy">{chunks}</Link>, link3: (chunks) => <Link href="/refunds">{chunks}</Link> })}
        </p>
      </form>

      <hr className={styles.divider} />

      <h3 className={styles.subtitle}>{tEmailSignIn("noInviteYet")}</h3>
      {joined ? (
        <div ref={joinedRef} className={styles.joined} role="status" tabIndex={-1}>
          <p className={styles.joinedTitle}>
            <span aria-hidden="true" className={styles.joinedIcon}>✓</span>{" "}{t("onList")}
          </p>
          <p className={styles.joinedText}>
            {joined.emailSent
              ? <>{t.rich("sentConfirmation", { email: joined.email, strong: (chunks) => <strong>{chunks}</strong> })}{" "}</>
              : <>{t.rich("saved", { email: joined.email, strong: (chunks) => <strong>{chunks}</strong> })}{" "}</>}
            {t("willWrite")}
          </p>
          {joined.emailSent ? (
            <p className={styles.joinedHint}>{t("noEmailYet")}</p>
          ) : null}
          <button type="button" className={styles.linkButton} onClick={() => setJoined(null)}>
            {tEmailSignIn("useAnotherAddress")}
          </button>
        </div>
      ) : (
        <form className={styles.form} onSubmit={submitWaitlist}>
          <label className={styles.label} htmlFor={`${ids}-email`}>{tEmailSignIn("emailLabel")}</label>
          <input
            id={`${ids}-email`}
            className={styles.input}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            maxLength={254}
            required
          />
          <fieldset className={styles.choices}>
            <legend>{t("joiningAs")}</legend>
            <label><input type="radio" name={`${ids}-kind`} checked={kind === "listener"} onChange={() => setKind("listener")} />{" "}{t("listener")}</label>
            <label><input type="radio" name={`${ids}-kind`} checked={kind === "artist"} onChange={() => setKind("artist")} />{" "}{t("artist")}</label>
          </fieldset>
          <label className={styles.consent}>
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} required />
            <span>{t("consent")}</span>
          </label>
          <button type="submit" className={styles.secondary} disabled={joining || !consent || !email.trim()}>
            {joining ? t("joining") : tEmailSignIn("joinWaitlist")}
          </button>
          {joinError ? <p className={`${styles.message} ${styles.problem}`} role="alert">{say(joinError)}</p> : null}
        </form>
      )}
    </dialog>
  );
}
