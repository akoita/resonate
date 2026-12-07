"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { emailSignInEnabled } from "../../lib/hostedKernelAccount";
import AddEmailSignIn from "./AddEmailSignIn";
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
};

export function formatSignInDate(iso: string, withTime = false): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" });
}

/** Settings → Sign-in methods (#2877): what this account signs in with today. */
export function SignInMethodsView({ load, onRetry, onOpenEmail, addEmail }: SignInMethodsViewProps) {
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
      {emails.length > 0 ? (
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
      <p className="email-notices__hint">Your email address for notices is not a way to sign in.</p>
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
  const emailEnabled = useSyncExternalStore(subscribeNothing, () => emailSignInEnabled(), () => false);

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

  return (
    <SignInMethodsView
      load={load}
      onRetry={retry}
      onOpenEmail={onOpenEmail}
      addEmail={canAddEmail && token ? <AddEmailSignIn token={token} onAdded={() => setAttempt((n) => n + 1)} /> : undefined}
    />
  );
}
