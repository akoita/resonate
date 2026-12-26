"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import styles from "../auth/InviteSignupDialog.module.css";
import {
  LICENSE_REQUEST_CONTACT_MAX,
  LICENSE_REQUEST_MEDIA_MAX,
  LICENSE_REQUEST_NAME_MAX,
  LICENSE_REQUEST_PROJECT_MAX,
  createLicenseRequest,
  licenseRequestErrorCode,
  type LicenseRequestKind,
} from "../../lib/api";
import { licenseRequestErrorKey } from "../../lib/licenseRequests";

/**
 * "Ask the artist" (#3133): a use with no fixed price (business use of a
 * song, releasing a remix outside Resonate) is a message to the artist. The
 * form says who is asking, what the project is and where it will be shown.
 * Sending it buys nothing and grants nothing.
 */
export function LicenseRequestDialog({
  open,
  onClose,
  trackId,
  trackTitle,
  kind,
}: {
  open: boolean;
  onClose: () => void;
  trackId: string;
  trackTitle?: string | null;
  kind: LicenseRequestKind;
}) {
  const t = useTranslations("LicenseRequests");
  const { token, status, connectPrivy } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ids = useId();
  const [name, setName] = useState("");
  const [project, setProject] = useState("");
  const [media, setMedia] = useState("");
  const [contact, setContact] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // A native modal focuses its first control (the close button): start on
      // the first field or the main action instead.
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const close = () => {
    setError(null);
    setSent(false);
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || sending) return;
    setSending(true);
    setError(null);
    try {
      await createLicenseRequest(token, { trackId, kind, requesterName: name, project, media, contact });
      setSent(true);
      setProject("");
      setMedia("");
    } catch (err) {
      setError(t(licenseRequestErrorKey(licenseRequestErrorCode(err))));
    } finally {
      setSending(false);
    }
  };

  if (!open) return null;

  const signedIn = status === "authenticated" && Boolean(token);
  const title = kind === "release_outside" ? t("dialog.titleRelease") : t("dialog.titleBusiness");

  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={`${ids}-title`} onClose={close}>
      <div className={styles.header}>
        <h2 id={`${ids}-title`} className={styles.title}>{title}</h2>
        <button type="button" className={styles.close} onClick={close} aria-label={t("dialog.close")}>×</button>
      </div>
      {sent ? (
        <>
          <p className={`${styles.lead} ${styles.ok}`} role="status">{t("dialog.sent")}</p>
          <div className={styles.row}>
            <Link href="/license-requests" className={styles.button} onClick={close}>{t("dialog.seeRequests")}</Link>
            <button type="button" className={styles.secondary} onClick={close}>{t("dialog.done")}</button>
          </div>
        </>
      ) : !signedIn ? (
        <>
          <p className={styles.lead}>{t("dialog.signIn")}</p>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.button}
              data-autofocus
              onClick={() => {
                close();
                void connectPrivy();
              }}
            >
              {t("dialog.signInAction")}
            </button>
            <button type="button" className={styles.secondary} onClick={close}>{t("dialog.cancel")}</button>
          </div>
        </>
      ) : (
        <>
          <p className={styles.lead}>
            {trackTitle
              ? t(kind === "release_outside" ? "dialog.leadReleaseNamed" : "dialog.leadBusinessNamed", { title: trackTitle })
              : t(kind === "release_outside" ? "dialog.leadRelease" : "dialog.leadBusiness")}
          </p>
          <form className={styles.form} onSubmit={submit}>
            <label className={styles.label} htmlFor={`${ids}-name`}>{t("dialog.name")}</label>
            <input
              id={`${ids}-name`}
              className={styles.input}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={LICENSE_REQUEST_NAME_MAX}
              autoComplete="organization"
              required
              data-autofocus
            />
            <label className={styles.label} htmlFor={`${ids}-project`}>{t("dialog.project")}</label>
            <textarea
              id={`${ids}-project`}
              className={styles.input}
              rows={4}
              value={project}
              onChange={(event) => setProject(event.target.value)}
              maxLength={LICENSE_REQUEST_PROJECT_MAX}
              required
              aria-describedby={`${ids}-project-hint`}
            />
            <p id={`${ids}-project-hint`} className={styles.message}>
              {t(kind === "release_outside" ? "dialog.projectHintRelease" : "dialog.projectHintBusiness")}
            </p>
            <label className={styles.label} htmlFor={`${ids}-media`}>{t("dialog.media")}</label>
            <input
              id={`${ids}-media`}
              className={styles.input}
              value={media}
              onChange={(event) => setMedia(event.target.value)}
              maxLength={LICENSE_REQUEST_MEDIA_MAX}
            />
            <label className={styles.label} htmlFor={`${ids}-contact`}>{t("dialog.contact")}</label>
            <input
              id={`${ids}-contact`}
              className={styles.input}
              value={contact}
              onChange={(event) => setContact(event.target.value)}
              maxLength={LICENSE_REQUEST_CONTACT_MAX}
              autoComplete="email"
              aria-describedby={`${ids}-contact-hint`}
            />
            <p id={`${ids}-contact-hint`} className={styles.message}>{t("dialog.contactHint")}</p>
            <p className={`${styles.message} ${styles.problem}`} role="alert">{error ?? ""}</p>
            <p className={styles.message}>{t("dialog.nothingSold")}</p>
            <div className={styles.row}>
              <button type="submit" className={styles.button} disabled={sending || !name.trim() || !project.trim()}>
                {sending ? t("dialog.sending") : t("dialog.send")}
              </button>
              <button type="button" className={styles.secondary} onClick={close} disabled={sending}>
                {t("dialog.cancel")}
              </button>
            </div>
          </form>
        </>
      )}
    </dialog>
  );
}
