"use client";

import Link from "next/link";
import { skipPasskeyHintOnce } from "../../lib/passkeyDevice";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "./AuthProvider";
import { useTranslations } from "next-intl";
import InviteSignupDialog from "./InviteSignupDialog";
import EmailSignInDialog, { type SignInIntent } from "./EmailSignInDialog";
import { OPEN_CREATE_ACCOUNT_EVENT, OPEN_SIGN_IN_EVENT, emailSignInEnabled, googleSignInEnabled } from "../../lib/hostedKernelAccount";
import { getRegistrationStatus } from "../../lib/api";
import { readRememberedInvite, rememberInviteFromUrl, signupStartsWithDialog } from "../../lib/invitationCopy";
import SignedInChip from "./SignedInChip";
import { useKnownText } from "../../i18n/CatalogProvider";

function sessionStorageOrNull(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

const subscribe = () => () => { };

export default function ConnectButton() {
  const t = useTranslations("Auth");
  const say = useKnownText();
  const { status, sessionChecked, address, login, loginWithPasskey, signup, emailFinish, disconnect, error, errorCode } = useAuth();
  const hasMounted = useSyncExternalStore(subscribe, () => true, () => false);
  // #2662: invitation-only sign-up. The dialog opens from Create account when the
  // server is in invitation mode, from an `?invite=` link, or after a sign-in
  // that needed a code.
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  // Whether a code typed in the invitation dialog creates a passkey account.
  // Only Create account where email sign-in is off does; every
  // other way into that dialog (waiting list, "enter an invitation code")
  // belongs to the email-first path where it is on.
  const [inviteMakesPasskey, setInviteMakesPasskey] = useState(false);
  // #2876: email sign-in, shown only where the deployment or this browser turned it on.
  const [emailOpen, setEmailOpen] = useState(false);
  const [signInIntent, setSignInIntent] = useState<SignInIntent>("sign-in");
  const emailEnabled = useSyncExternalStore(subscribe, () => emailSignInEnabled(), () => false);
  const googleEnabled = useSyncExternalStore(subscribe, () => googleSignInEnabled(), () => false);

  useEffect(() => {
    if (!sessionChecked || status === "authenticated") return;
    const fromUrl = rememberInviteFromUrl(window.location.search, sessionStorageOrNull());
    if (fromUrl) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setInviteCode(fromUrl);
      // #2876: an invitation link opens the email-first window where it is on.
      if (emailEnabled) {
        setSignInIntent("create");
        setEmailOpen(true);
      } else {
        setInviteMakesPasskey(true);
        setInviteOpen(true);
      }
    }
  }, [sessionChecked, status, emailEnabled]);

  // #2663 follow-up: on phones the three-line legal note made the signed-out top
  // bar 150px tall. When sign-up goes through the invitation dialog, the dialog
  // carries the same note next to the button that creates the account, so the
  // bar can drop it on small screens. The email sign-in window carries it too.
  const [registrationMode, setRegistrationMode] = useState<string | null>(null);
  useEffect(() => {
    if (!sessionChecked || status === "authenticated") return;
    let cancelled = false;
    getRegistrationStatus()
      .then((registration) => { if (!cancelled) setRegistrationMode(registration.mode); })
      .catch(() => { /* keep the note in the bar */ });
    return () => { cancelled = true; };
  }, [sessionChecked, status]);

  const openInvite = (makesPasskey: boolean) => {
    setInviteMakesPasskey(makesPasskey);
    setInviteOpen(true);
  };

  const startSignup = async () => {
    let mode: string | null = null;
    try {
      mode = (await getRegistrationStatus()).mode;
    } catch {
      // Unknown mode: handled below.
    }
    if (signupStartsWithDialog(mode ?? registrationMode)) {
      setInviteCode(readRememberedInvite(sessionStorageOrNull()));
      openInvite(true);
      return;
    }
    await signup();
  };

  // #2876: anything that asks for a sign-in in a browser with no remembered
  // passkey opens the sign-in window instead of the device's passkey list.
  useEffect(() => {
    if (!emailEnabled) return;
    const open = () => {
      setSignInIntent("sign-in");
      setEmailOpen(true);
    };
    window.addEventListener(OPEN_SIGN_IN_EVENT, open);
    return () => window.removeEventListener(OPEN_SIGN_IN_EVENT, open);
  }, [emailEnabled]);

  const startCreate = () => {
    if (!emailEnabled) return void startSignup();
    setSignInIntent("create");
    setEmailOpen(true);
  };

  // Create account buttons elsewhere in the page do what the one here does.
  const startCreateRef = useRef(startCreate);
  useEffect(() => { startCreateRef.current = startCreate; });
  useEffect(() => {
    const create = () => startCreateRef.current();
    window.addEventListener(OPEN_CREATE_ACCOUNT_EVENT, create);
    return () => window.removeEventListener(OPEN_CREATE_ACCOUNT_EVENT, create);
  }, []);

  // The window offers a passkey only to sign in: where email sign-in is on,
  // every new account starts with an email address.
  const usePasskey = (options?: { another?: boolean }) => {
    // "Another passkey": show the device's whole list, not the remembered one.
    if (options?.another) skipPasskeyHintOnce();
    void loginWithPasskey();
  };

  const createWithCode = async (code: string) => {
    setInviteOpen(false);
    if (!emailEnabled || inviteMakesPasskey) {
      void signup(code);
      return;
    }
    // #2876: the person came through email. Finish the account their email
    // already proved; if that proof is gone, the window asks for the email
    // again and keeps the code.
    const result = await emailFinish(code);
    if (result.ok) return;
    setInviteCode(code);
    setSignInIntent("create");
    setEmailOpen(true);
  };

  if (hasMounted && status === "authenticated" && address) {
    return <SignedInChip onSignOut={disconnect} />;
  }

  // Until the stored session has been read (server render, and the first
  // client render before hydration effects run) nobody knows whether this
  // visitor is signed in. The sign-in block is twice the height of the signed-in
  // chip, so showing it to a returning listener made the top bar shrink, and
  // the whole page jump up 57px and be drawn again, as soon as the session
  // restored. The root layout's inline script marks <html data-session="stored">
  // before first paint when a session is stored; CSS (wallet-connect.css) then shows
  // this empty chip-sized frame in place of the sign-in block. A signed-out
  // visitor has no mark and sees the sign-in block from the first paint.
  const sessionPending = !hasMounted || !sessionChecked;

  return (
    <>
      {sessionPending ? (
        <div className="wallet-connected wallet-connected--pending" aria-hidden="true">
          <div className="wallet-connected-info">
            <span className="wallet-avatar" />
            <span className="wallet-address">
              <span className="wallet-address-text">{t("accountFallbackName")}</span>
            </span>
          </div>
          <button type="button" className="wallet-disconnect" tabIndex={-1}>
            <svg width="16" height="16" viewBox="0 0 24 24" />
          </button>
        </div>
      ) : null}
    <div className="wallet-connect" data-session-pending={sessionPending ? "" : undefined}>
      <div className="wallet-connect-actions">
        <button
          className="wallet-connect-btn login"
          onClick={login}
          disabled={status === "loading"}
        >
          <span className="wallet-connect-btn-content">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
              <polyline points="10 17 15 12 10 7" />
              <line x1="15" y1="12" x2="3" y2="12" />
            </svg>
            {status === "loading" ? "..." : t("signIn")}
          </span>
        </button>

        <button
          className="wallet-connect-btn signup"
          onClick={startCreate}
          disabled={status === "loading"}
        >
          <span className="wallet-connect-btn-content">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="8.5" cy="7" r="4" />
              <line x1="20" y1="8" x2="20" y2="14" />
              <line x1="23" y1="11" x2="17" y2="11" />
            </svg>
            {status === "loading" ? "..." : t("createAccount")}
          </span>
        </button>
      </div>

      <p className={`wallet-legal-links${registrationMode === "invite" || emailEnabled ? " wallet-legal-links--in-dialog" : ""}`}>
        {t.rich("legal", {
          terms: (chunks) => <Link href="/terms">{chunks}</Link>,
          privacy: (chunks) => <Link href="/privacy">{chunks}</Link>,
          refunds: (chunks) => <Link href="/refunds">{chunks}</Link>,
        })}
      </p>

      {status === "error" && error ? (
        <div className="wallet-error">
          {say(error)}
          {errorCode?.startsWith("invite_") ? (
            <>
              {" "}
              <button type="button" className="wallet-error-action" onClick={() => openInvite(!emailEnabled)}>
                {t("enterInviteCode")}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
    {emailEnabled ? (
      <EmailSignInDialog
        open={emailOpen}
        initialInviteCode={inviteCode || readRememberedInvite(sessionStorageOrNull())}
        intent={signInIntent}
        google={googleEnabled}
        onPasskey={usePasskey}
        onWaitlist={registrationMode === "invite" ? () => openInvite(false) : undefined}
        onIntent={setSignInIntent}
        onClose={() => setEmailOpen(false)}
      />
    ) : null}
    <InviteSignupDialog
      open={inviteOpen}
      initialCode={inviteCode}
      onClose={() => setInviteOpen(false)}
      onCreateAccount={createWithCode}
    />
    </>
  );
}
