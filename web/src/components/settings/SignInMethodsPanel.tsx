"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { emailSignInEnabled, signedInWithEmail } from "../../lib/hostedKernelAccount";
import { rememberedAccount } from "../../lib/rememberedAccount";
import AddEmailSignIn from "./AddEmailSignIn";
import AddPasskeySignIn from "./AddPasskeySignIn";
import ManageEmailSignIn from "./ManageEmailSignIn";
import { getSignInMethods, type SignInMethodsState } from "../../lib/api";
import { Button } from "../ui/Button";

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
  return date.toLocaleString(undefined, withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" });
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
  if (load.status === "loading") {
    return (
      <div className="usage-empty" role="status">
        Loading your sign-in methods...
      </div>
    );
  }

  if (load.status === "error") {
    return (
      <div className="usage-error" role="alert">
        <p>We couldn&apos;t load your sign-in methods. Please try again.</p>
        <Button variant="ghost" onClick={onRetry}>
          Try again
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
            <span className="email-notices__address-text">{google ? "Google" : "Email code"}</span>
            <span className="email-notices__hint">
              {google
                ? "The Google account you signed up with"
                : emailAccount?.label ? `Sent to ${emailAccount.label}` : "Sent to the address you signed up with"}
            </span>
          </li>
          {addedPasskeys.map((passkey) => {
            const added = formatSignInDate(passkey.addedAt);
            return (
              <li key={passkey.id} className="email-notices__address">
                <span className="email-notices__address-text">Passkey</span>
                <span className="email-notices__hint">{added ? `Added ${added}` : null}</span>
              </li>
            );
          })}
        </ul>
        {hasPasskey ? (
          <p className="email-notices__note">
            {google
              ? "You have two ways in: your Google account, or your passkey. Either one can sign in and pay, so keep both safe. If you lose one, sign in with the other."
              : "You have two ways in: a 6-digit code we email you, or your passkey. Either one can sign in and pay, so keep both safe. If you lose one, sign in with the other."}
          </p>
        ) : (
          <p className="email-notices__note">
            {google
              ? "You sign in with your Google account. There is no password here and no passkey on this account. The same Google account always opens this account."
              : "You sign in with a 6-digit code we email you. There is no password and no passkey on this account. The same address always opens this account."}
          </p>
        )}
        <p className="email-notices__warning">
          {google
            ? hasPasskey
              ? "Whoever can sign in to that Google account can sign in here, so protect it with a strong password and two-step verification."
              : "Whoever can sign in to that Google account can sign in here, so protect it with a strong password and two-step verification. If you lose access to it, you lose the way into this account."
            : hasPasskey
              ? "Whoever can read that mailbox can sign in here, so protect it with a strong password and two-step verification."
              : "Whoever can read that mailbox can sign in here, so protect it with a strong password and two-step verification. If you lose access to the mailbox, you lose the way into this account."}
        </p>
        {addPasskey}
        {hasPasskey && !emailAccount ? (
          <p className="email-notices__hint">To remove the passkey, sign in with your email code first.</p>
        ) : null}
        <p className="email-notices__hint">
          {google
            ? "Changing your address for notices does not change the Google account you sign in with."
            : "The code always goes to the address you signed up with. Changing your address for notices does not change it."}
        </p>
        <div className="email-notices__actions">
          <Button variant="ghost" onClick={onOpenEmail}>
            Manage email notices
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
                  {passkeys.length > 1 ? `Passkey ${index + 1}` : "Passkey"}
                </span>
                <span className="email-notices__hint">
                  {[added ? `Added ${added}` : null, lastUsed ? `Last sign-in ${lastUsed}` : null]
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
                <span className="email-notices__address-text">Email code</span>
                <span className="email-notices__hint">{added ? `Added ${added}` : null}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="email-notices__note" role="status">
          No passkey is recorded for this account. It signs in with the wallet it was created with.
        </p>
      )}
      {passkeys.length === 0 ? null : emails.length > 0 ? (
        <p className="email-notices__note">
          You have two ways in. If you lose your passkey, choose Sign in, enter your email address
          and use the code we send. Either method can sign in and pay, so keep both safe.
        </p>
      ) : (
        <p className="email-notices__warning">
          Your passkey is the only way into this account. If you lose every device that holds it, the
          account and its wallet cannot be recovered. Keep it in a synced password manager (iCloud
          Keychain, Google Password Manager or similar) so it follows you to a new device.
        </p>
      )}
      {emails.length === 0 ? addEmail : null}
      {emails.length > 0 ? manageEmail : null}
      {emails.length > 0 && !manageEmail && emailAccount ? (
        <p className="email-notices__hint">To change or remove the email, sign in with your passkey first.</p>
      ) : null}
      {emails.length === 0 ? (
        <p className="email-notices__hint">Your email address for notices is not a way to sign in.</p>
      ) : null}
      <div className="email-notices__actions">
        <Button variant="ghost" onClick={onOpenEmail}>
          Manage email notices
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
