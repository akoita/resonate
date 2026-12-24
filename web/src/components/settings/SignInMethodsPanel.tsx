"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { emailSignInEnabled, signedInWithEmail } from "../../lib/hostedKernelAccount";
import { rememberedAccount } from "../../lib/rememberedAccount";
import AddEmailSignIn from "./AddEmailSignIn";
import AddPasskeySignIn from "./AddPasskeySignIn";
import ManageEmailSignIn from "./ManageEmailSignIn";
import { getSignInMethods, type SignInMethodsState } from "../../lib/api";
import { Button } from "../ui/Button";
import { activeLocale } from "../../i18n/format";

type Props = {
  token: string | null | undefined;
  /** Opens Settings → Email notices. */
  onOpenEmail: () => void;
};

export type SignInMethodsLoad =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; methods: SignInMethodsState };

export type SignInMethodsViewProps = {
  load: SignInMethodsLoad;
  onRetry: () => void;
  onOpenEmail: () => void;
  /** The "Add email sign-in" block, where this account can add one. */
  addEmail?: ReactNode;
  /**
   * Set when this session was opened with an emailed code. `label` is the
   * masked address this browser remembers, when it has one.
   */
  emailAccount?: { label: string | null; google?: boolean };
  /** The "Add a passkey" block (or its removal), for an account that signs in with email. */
  addPasskey?: ReactNode;
  /** Replace or remove the email sign-in of a passkey account, offered in a passkey session. */
  manageEmail?: ReactNode;
};

export function formatSignInDate(iso: string, withTime = false): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(activeLocale(), withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" });
}

/** Settings → Sign-in methods (#2877): what this account signs in with today. */
export function SignInMethodsView({
  load,
  onRetry,
  onOpenEmail,
  addEmail,
  emailAccount,
  addPasskey,
  manageEmail,
}: SignInMethodsViewProps) {
  const t = useTranslations("SignInMethods");
  const tCommon = useTranslations("Common");
  if (load.status === "loading") {
    return (
      <div className="usage-empty" role="status">
        {t("loading")}
      </div>
    );
  }

  if (load.status === "error") {
    return (
      <div className="usage-error" role="alert">
        <p>{t("loadFailed")}</p>
        <Button variant="ghost" onClick={onRetry}>
          {tCommon("tryAgain")}
        </Button>
      </div>
    );
  }

  const { passkeys } = load.methods;
  const emails = load.methods.emails ?? [];

  // An account created with an emailed code: the code is its main way in. It
  // may have added a passkey as a second one, and may be open with either.
  const addedPasskeys = load.methods.addedPasskeys ?? [];
  if (passkeys.length === 0 && (emailAccount || addedPasskeys.length > 0)) {
    const hasPasskey = addedPasskeys.length > 0;
    const google = Boolean(emailAccount?.google);
    return (
      <div className="email-notices" data-state={hasPasskey ? "email-passkey" : "email"}>
        <ul className="sign-in-methods__list">
          <li className="email-notices__address">
            <span className="email-notices__address-text">{google ? t("google") : t("emailCode")}</span>
            <span className="email-notices__hint">
              {google
                ? t("googleAccount")
                : emailAccount?.label ? t("sentTo", { label: emailAccount.label }) : t("sentToSignup")}
            </span>
          </li>
          {addedPasskeys.map((passkey) => {
            const added = formatSignInDate(passkey.addedAt);
            return (
              <li key={passkey.id} className="email-notices__address">
                <span className="email-notices__address-text">{t("passkeyName")}</span>
                <span className="email-notices__hint">{added ? t("added", { added }) : null}</span>
              </li>
            );
          })}
        </ul>
        {hasPasskey ? (
          <p className="email-notices__note">
            {google
              ? t("two.google")
              : t("two.email")}
          </p>
        ) : (
          <p className="email-notices__note">
            {google
              ? t("one.google")
              : t("one.email")}
          </p>
        )}
        <p className="email-notices__warning">
          {google
            ? hasPasskey
              ? t("protect.google")
              : t("protect.googleOnly")
            : hasPasskey
              ? t("protect.email")
              : t("protect.emailOnly")}
        </p>
        {addPasskey}
        {hasPasskey && !emailAccount ? (
          <p className="email-notices__hint">{t("removeFirst")}</p>
        ) : null}
        <p className="email-notices__hint">
          {google
            ? t("noticesGoogle")
            : t("noticesEmail")}
        </p>
        <div className="email-notices__actions">
          <Button variant="ghost" onClick={onOpenEmail}>
            {t("manageNotices")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="email-notices" data-state={passkeys.length > 0 ? "passkey" : "none"}>
      {passkeys.length > 0 ? (
        <ul className="sign-in-methods__list">
          {passkeys.map((passkey, index) => {
            const added = formatSignInDate(passkey.addedAt);
            const lastUsed = formatSignInDate(passkey.lastUsedAt, true);
            return (
              <li key={passkey.id} className="email-notices__address">
                <span className="email-notices__address-text">
                  {passkeys.length > 1 ? t("passkeyNumber", { index: index + 1 }) : t("passkeyName")}
                </span>
                <span className="email-notices__hint">
                  {[added ? t("added", { added }) : null, lastUsed ? t("lastSignIn", { lastUsed }) : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            );
          })}
          {emails.map((entry) => {
            const added = formatSignInDate(entry.addedAt);
            return (
              <li key={entry.id} className="email-notices__address">
                <span className="email-notices__address-text">{t("emailCode")}</span>
                <span className="email-notices__hint">{added ? t("addedEmail", { added }) : null}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="email-notices__note" role="status">
          {t("noPasskey")}
        </p>
      )}
      {passkeys.length === 0 ? null : emails.length > 0 ? (
        <p className="email-notices__note">
          {t("two.passkey")}
        </p>
      ) : (
        <p className="email-notices__warning">
          {t("one.passkey")}
        </p>
      )}
      {emails.length === 0 ? addEmail : null}
      {emails.length > 0 ? manageEmail : null}
      {emails.length > 0 && !manageEmail && emailAccount ? (
        <p className="email-notices__hint">{t("emailNeedsPasskey")}</p>
      ) : null}
      {emails.length === 0 ? (
        <p className="email-notices__hint">{t("noticesNotSignIn")}</p>
      ) : null}
      <div className="email-notices__actions">
        <Button variant="ghost" onClick={onOpenEmail}>
          {t("manageNotices")}
        </Button>
      </div>
    </div>
  );
}

const subscribeNothing = () => () => {};

export default function SignInMethodsPanel({ token, onOpenEmail }: Props) {
  const [load, setLoad] = useState<SignInMethodsLoad>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // Set after the old email was removed to replace it: the add form opens at once.
  const [replacingEmail, setReplacingEmail] = useState(false);
  const emailEnabled = useSyncExternalStore(subscribeNothing, () => emailSignInEnabled(), () => false);
  // Read as a string so the snapshot is stable between renders.
  const emailSession = useSyncExternalStore(
    subscribeNothing,
    () => {
      if (!signedInWithEmail()) return "";
      const last = rememberedAccount();
      if (last?.kind === "google") return "google:";
      return last?.kind === "email" ? `email:${last.label}` : "email:";
    },
    () => "",
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getSignInMethods(token)
      .then((methods) => {
        if (!cancelled) setLoad({ status: "ready", methods });
      })
      .catch(() => {
        if (!cancelled) setLoad({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [token, attempt]);

  const retry = () => {
    setLoad({ status: "loading" });
    setAttempt((n) => n + 1);
  };

  const canAddEmail =
    emailEnabled && Boolean(token) && load.status === "ready" && load.methods.passkeys.length > 0;

  // Replacing or removing the email is approved by the passkey, so it is
  // offered only in a session opened with the passkey.
  const canManageEmail =
    Boolean(token) && !emailSession && load.status === "ready" && load.methods.passkeys.length > 0;

  // Adding or removing a passkey is approved by the email key, so it is
  // offered only in a session opened with the emailed code.
  const canManagePasskey =
    emailEnabled && Boolean(token) && Boolean(emailSession) && load.status === "ready" && load.methods.passkeys.length === 0;

  return (
    <SignInMethodsView
      load={load}
      onRetry={retry}
      onOpenEmail={onOpenEmail}
      emailAccount={
        emailSession === "google:"
          ? { label: null, google: true }
          : emailSession ? { label: emailSession.slice("email:".length) || null } : undefined
      }
      addPasskey={
        canManagePasskey && token && load.status === "ready" ? (
          <AddPasskeySignIn
            token={token}
            hasPasskey={(load.methods.addedPasskeys ?? []).length > 0}
            onChanged={() => setAttempt((n) => n + 1)}
          />
        ) : undefined
      }
      addEmail={
        canAddEmail && token ? (
          <AddEmailSignIn
            token={token}
            replacing={replacingEmail}
            onAdded={() => {
              setReplacingEmail(false);
              setAttempt((n) => n + 1);
            }}
          />
        ) : undefined
      }
      manageEmail={
        canManageEmail && token ? (
          <ManageEmailSignIn
            token={token}
            canReplace={emailEnabled}
            onChanged={(replace) => {
              setReplacingEmail(replace);
              setAttempt((n) => n + 1);
            }}
          />
        ) : undefined
      }
    />
  );
}
