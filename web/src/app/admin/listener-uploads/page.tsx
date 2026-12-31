"use client";

import { useCallback, useEffect, useState } from "react";
import AuthGate from "../../../components/auth/AuthGate";
import { useAuth } from "../../../components/auth/AuthProvider";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { AdminStepUpCancelledError, withAdminStepUp } from "../../../lib/adminStepUp";
import {
  getAdminPersonalUploadsAPI,
  removePersonalUploadsOfAPI,
  setPersonalUploadsBlockedAPI,
} from "../../../lib/api";
import { formatRoom } from "../../../lib/listenerUploadsAdmin";
import type { AdminPersonalUploadListener, AdminPersonalUploadReport } from "../../../shared/api/types";
import styles from "../invitations/invitations.module.css";
import "../../../styles/own-music.css";

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function nameOf(listener: AdminPersonalUploadListener): string {
  return listener.displayName ?? listener.email ?? "Account";
}

function shortId(id: string): string {
  return id.length > 16 ? `${id.slice(0, 10)}…${id.slice(-4)}` : id;
}

type Pending = { kind: "block" | "remove"; listener: AdminPersonalUploadListener };

/**
 * #3081: the room listeners' own music takes, and who uses it. Shows amounts
 * only: titles, covers and the music itself stay with the listener. Admins
 * only; the server enforces it and records each view and action.
 */
function ListenerUploads() {
  const { token, role, signMessage } = useAuth();
  const allowed = role === "admin";
  const [report, setReport] = useState<AdminPersonalUploadReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);

  const refresh = useCallback(async () => {
    if (token) setReport(await getAdminPersonalUploadsAPI(token));
  }, [token]);

  useEffect(() => {
    if (!token || !allowed) return;
    refresh().catch((caught: unknown) => setError(messageOf(caught)));
  }, [token, allowed, refresh]);

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const done = await work();
      await refresh();
      setNotice(done);
    } catch (caught) {
      setNotice(null);
      setError(caught instanceof AdminStepUpCancelledError ? `Nothing changed. ${caught.message}` : messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const unblock = (listener: AdminPersonalUploadListener) => {
    if (!token) return;
    void run(async () => {
      await setPersonalUploadsBlockedAPI(token, listener.userId, false);
      return `${nameOf(listener)} can add music again.`;
    });
  };

  const confirm = async () => {
    const action = pending;
    setPending(null);
    if (!token || !action) return;
    const { kind, listener } = action;
    await run(async () => {
      if (kind === "block") {
        await setPersonalUploadsBlockedAPI(token, listener.userId, true);
        return `${nameOf(listener)} can no longer add music. What they already added still plays.`;
      }
      const { removed } = await withAdminStepUp(
        { token, signMessage, onPrompt: () => setNotice("Confirm it is you: your passkey will ask you to confirm this change.") },
        (proof) => removePersonalUploadsOfAPI(token, listener.userId, proof),
      );
      return `${removed} ${removed === 1 ? "copy was" : "copies were"} taken offline for ${nameOf(listener)}.`;
    });
  };

  if (!allowed) {
    return <p className={styles.note}>This page is for admins.</p>;
  }

  return (
    // One column that may shrink, so the wide table scrolls inside its card on a phone.
    <div className={styles.page} style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
      <header>
        <h1 className={styles.title}>Listeners&apos; own music</h1>
        <p className={styles.note}>
          Music that listeners added for themselves. It is private: this page shows how much room each account uses,
          never titles or the music itself.
        </p>
      </header>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {notice ? <p className={styles.note} role="status">{notice}</p> : null}

      {report ? (
        <>
          <section className={styles.card} aria-labelledby="uploads-room">
            <h2 id="uploads-room" className={styles.heading}>Room</h2>
            {report.enabled ? null : <p className={styles.note}>Adding music is turned off on this deployment.</p>}
            <p>
              <label htmlFor="uploads-room-used">
                {formatRoom(report.usedSeconds)} of {formatRoom(report.totalSeconds)} used by {report.listenerCount}{" "}
                {report.listenerCount === 1 ? "listener" : "listeners"}
              </label>
              <br />
              <progress id="uploads-room-used" className="own-music-progress" max={Math.max(report.totalSeconds, 1)} value={Math.min(report.usedSeconds, report.totalSeconds)} />
            </p>
            <p className={styles.note}>
              Each listener can keep {formatRoom(report.perListenerSeconds)}. Files: {report.files.ready} ready,{" "}
              {report.files.sending} being sent, {report.files.preparing} being prepared, {report.files.failed} refused,{" "}
              {report.files.waitingDeletion} waiting to be deleted.
            </p>
          </section>

          <section className={styles.card} aria-labelledby="uploads-listeners">
            <h2 id="uploads-listeners" className={styles.heading}>Listeners</h2>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr><th>Account</th><th>Room used</th><th>Files</th><th>Last added</th><th>State</th><th /></tr>
                </thead>
                <tbody>
                  {report.listeners.length === 0 ? (
                    <tr><td colSpan={6}>No listener has added music yet.</td></tr>
                  ) : null}
                  {report.listeners.map((listener) => (
                    <tr key={listener.userId}>
                      <td>
                        {nameOf(listener)}
                        <br />
                        <code title={listener.userId}>{shortId(listener.userId)}</code>
                      </td>
                      <td>{formatRoom(listener.usedSeconds)}</td>
                      <td>{listener.files}</td>
                      <td>{listener.lastAddedAt ? new Date(listener.lastAddedAt).toLocaleDateString() : "—"}</td>
                      <td>{listener.blockedAt ? `Blocked since ${new Date(listener.blockedAt).toLocaleDateString()}` : "Can add music"}</td>
                      <td className={styles.actions}>
                        {listener.blockedAt ? (
                          <button type="button" disabled={busy} onClick={() => unblock(listener)}>Unblock</button>
                        ) : (
                          <button type="button" disabled={busy} onClick={() => setPending({ kind: "block", listener })}>Block</button>
                        )}
                        {listener.files > 0 ? (
                          <button type="button" disabled={busy} onClick={() => setPending({ kind: "remove", listener })}>
                            Take offline
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : error ? null : (
        <p className={styles.note} role="status">Loading…</p>
      )}

      <ConfirmDialog
        isOpen={pending !== null}
        title={pending?.kind === "remove" ? "Take this listener's music offline?" : "Block this listener from adding music?"}
        message={
          pending?.kind === "remove"
            ? `${pending.listener.files} ${pending.listener.files === 1 ? "copy" : "copies"} kept online for ${nameOf(pending.listener)} will be deleted. This cannot be undone. Files on their own devices are not touched.`
            : `${pending ? nameOf(pending.listener) : "This account"} will not be able to add more of their own music. What they already added still plays.`
        }
        confirmLabel={pending?.kind === "remove" ? "Take offline" : "Block"}
        variant={pending?.kind === "remove" ? "danger" : "warning"}
        onConfirm={confirm}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}

export default function AdminListenerUploadsPage() {
  return (
    <AuthGate title="Sign in with an admin account to see listeners' own music.">
      <ListenerUploads />
    </AuthGate>
  );
}
