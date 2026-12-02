"use client";

import { useCallback, useEffect, useState } from "react";
import { disconnectAssistant, listConnectedAssistants, type ConnectedAssistant } from "../../lib/api";
import { lastUsedLabel } from "../assistants/assistantConsent";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";

type ToastFn = (toast: { type: "success" | "error" | "info" | "warning"; title: string; message: string }) => void;

type Props = {
  token: string | null | undefined;
  addToast: ToastFn;
};

/**
 * Settings → Connected assistants (#2807, ADR-TE-9): every outside assistant
 * the listener allowed, what it may do and when it was last used. Disconnect
 * ends its access at once.
 */
export default function ConnectedAssistantsPanel({ token, addToast }: Props) {
  const [connections, setConnections] = useState<ConnectedAssistant[] | null>(null);
  const [available, setAvailable] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<ConnectedAssistant | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const result = await listConnectedAssistants(token);
      setConnections(result.connections);
      setAvailable(result.available);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    listConnectedAssistants(token)
      .then((result) => {
        if (cancelled) return;
        setConnections(result.connections);
        setAvailable(result.available);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const disconnect = async () => {
    if (!token || !pending) return;
    try {
      await disconnectAssistant(token, pending.id);
      addToast({
        type: "success",
        title: "Assistant disconnected",
        message: `${pending.clientName} can no longer use Resonate for you.`,
      });
      setPending(null);
      await load();
    } catch {
      addToast({ type: "error", title: "Could not disconnect", message: "Please try again." });
    }
  };

  return (
    <div className="settings-section" data-testid="connected-assistants">
      <div className="settings-section-header">
        <div>
          <span className="settings-kicker">Outside assistants</span>
          <h2 className="settings-section-title">Connected assistants</h2>
          <p className="settings-copy">
            Assistants you allowed to use Resonate for you, such as searching the catalog, editing your library
            or playing on a Resonate app you have open. None of them can buy anything, pay or move money.
          </p>
        </div>
      </div>

      {failed ? <p className="settings-copy">Your connected assistants could not be loaded right now.</p> : null}
      {!failed && connections === null ? <p className="settings-copy">Loading…</p> : null}
      {!failed && connections && connections.length === 0 ? (
        <p className="settings-copy">
          {available
            ? "No assistant is connected. When an assistant asks to connect, Resonate shows you what it wants to do first."
            : "Connecting assistants is not available on this server yet."}
        </p>
      ) : null}

      {connections && connections.length > 0 ? (
        <ul className="connected-assistants">
          {connections.map((connection) => (
            <li key={connection.id} className="connected-assistant">
              <div className="connected-assistant__head">
                <div>
                  <strong>{connection.clientName}</strong>
                  <span>
                    {connection.redirectHost ? `${connection.redirectHost} · ` : ""}
                    Connected {new Date(connection.connectedAt).toLocaleDateString()} · {lastUsedLabel(connection.lastUsedAt)}
                  </span>
                </div>
                <Button variant="ghost" onClick={() => setPending(connection)}>
                  Disconnect
                </Button>
              </div>
              <ul className="connected-assistant__scopes" aria-label={`What ${connection.clientName} may do`}>
                {connection.scopes.map((scope) => (
                  <li key={scope.scope}>{scope.label}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : null}

      <ConfirmDialog
        isOpen={pending !== null}
        title="Disconnect this assistant?"
        message={
          pending
            ? `${pending.clientName} will stop working with your Resonate account right away. You can connect it again later.`
            : ""
        }
        confirmLabel="Disconnect"
        variant="danger"
        onConfirm={disconnect}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
