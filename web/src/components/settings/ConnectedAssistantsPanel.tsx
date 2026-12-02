"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  API_BASE,
  disconnectAssistant,
  getAssistantTastePreview,
  listConnectedAssistants,
  setAssistantTasteSharing,
  type AssistantTasteSummary,
  type ConnectedAssistant,
} from "../../lib/api";
import { lastUsedLabel } from "../assistants/assistantConsent";
import { assistantApps } from "../../lib/assistantConnect";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";

/** The address an assistant connects to: this server's MCP endpoint. */
export function assistantServerAddress(apiBase: string = API_BASE) {
  return `${apiBase.replace(/\/+$/, "")}/mcp`;
}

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
  const [preview, setPreview] = useState<AssistantTasteSummary | "loading" | "failed" | null>(null);
  const [savingTaste, setSavingTaste] = useState<string | null>(null);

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

  const loadPreview = async () => {
    if (!token || (preview && preview !== "failed")) return;
    setPreview("loading");
    try {
      setPreview(await getAssistantTastePreview(token));
    } catch {
      setPreview("failed");
    }
  };

  const toggleTaste = async (connection: ConnectedAssistant, enabled: boolean) => {
    if (!token) return;
    setSavingTaste(connection.id);
    try {
      await setAssistantTasteSharing(token, connection.id, enabled);
      setConnections((current) =>
        current?.map((item) =>
          item.id === connection.id && item.taste ? { ...item, taste: { ...item.taste, sharing: enabled } } : item,
        ) ?? current,
      );
    } catch {
      addToast({ type: "error", title: "Could not change taste sharing", message: "Please try again." });
    } finally {
      setSavingTaste(null);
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
            or playing on a Resonate app you have open. None of them can buy anything, pay or move money.{" "}
            <Link href="/agent-rules">Rules our agents follow</Link>
          </p>
        </div>
      </div>

      {available ? <ConnectAddress addToast={addToast} /> : null}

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
              {connection.taste ? (
                <div className="connected-assistant__taste">
                  <label className="taste-memory-toggle">
                    <input
                      type="checkbox"
                      checked={connection.taste.sharing}
                      disabled={savingTaste === connection.id}
                      onChange={(event) => toggleTaste(connection, event.target.checked)}
                    />
                    <span>
                      <strong>Share my taste summary</strong>
                      <small>{tasteSharingLabel(connection.taste)}</small>
                    </span>
                  </label>
                  <details
                    className="connected-assistant__preview"
                    onToggle={(event) => {
                      if ((event.currentTarget as HTMLDetailsElement).open) void loadPreview();
                    }}
                  >
                    <summary>Preview what it sees</summary>
                    <TastePreview preview={preview} />
                  </details>
                </div>
              ) : null}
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

/** The line under "Share my taste summary". */
export function tasteSharingLabel(taste: { sharing: boolean; lastReadAt: string | null }): string {
  if (!taste.sharing) return "Off · this assistant stays connected but cannot read your taste";
  return taste.lastReadAt ? `On · Last read ${new Date(taste.lastReadAt).toLocaleString()}` : "On · Not read yet";
}

/** The summary exactly as an assistant receives it, in plain words and fields. */
export function TastePreview({ preview }: { preview: AssistantTasteSummary | "loading" | "failed" | null }) {
  if (preview === null || preview === "loading") return <p className="settings-copy">Loading…</p>;
  if (preview === "failed") return <p className="settings-copy">The preview could not be loaded right now.</p>;
  return (
    <div className="connected-assistant__preview-body" data-testid="assistant-taste-preview">
      <p>{preview.summary}</p>
      <dl>
        <dt>Genres</dt>
        <dd>{preview.genres.length ? preview.genres.join(", ") : "None yet"}</dd>
        <dt>Moods</dt>
        <dd>{preview.moods.length ? preview.moods.join(", ") : "None yet"}</dd>
        <dt>Energy</dt>
        <dd>{preview.energy ?? "Not known yet"}</dd>
        <dt>New discoveries this week</dt>
        <dd>{preview.recentDiscoveries}</dd>
      </dl>
      <p className="settings-copy">Never shared: what you played and when, tracks, playlists, notes you wrote, or anyone else.</p>
    </div>
  );
}

/** The address to paste into an assistant, with steps for each main app. */
function ConnectAddress({ addToast }: { addToast: ToastFn }) {
  const address = assistantServerAddress();
  const apps = assistantApps(address);
  const [appId, setAppId] = useState(apps[0].id);
  const app = apps.find((candidate) => candidate.id === appId) ?? apps[0];
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      addToast({ type: "success", title: "Copied", message: `Paste it into ${app.name}.` });
    } catch {
      addToast({ type: "error", title: "Could not copy", message: "Select the text and copy it yourself." });
    }
  };
  return (
    <div className="connect-assistant" data-testid="assistant-server-address">
      <span className="settings-kicker">Connect an assistant</span>
      <p className="settings-copy">
        Pick your app for the exact steps. Each one signs you in to Resonate and asks you to Allow; nobody pastes a
        password or key. <Link href="/help/connected-assistants#connect">Full guide</Link>
      </p>
      <div className="connect-assistant__apps" role="group" aria-label="Assistant app">
        {apps.map((candidate) => (
          <button
            key={candidate.id}
            type="button"
            className="connect-assistant__app"
            aria-pressed={candidate.id === app.id}
            onClick={() => setAppId(candidate.id)}
          >
            {candidate.name}
          </button>
        ))}
      </div>
      <ol className="connect-assistant__steps">
        {app.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {app.open ? (
        <a className="connect-assistant__open" href={app.open.href}>
          {app.open.label}
        </a>
      ) : null}
      {app.copy ? (
        <div className="connect-assistant__row">
          <code className="connect-assistant__address" aria-label={app.copy.label}>
            {app.copy.value}
          </code>
          <Button variant="ghost" onClick={() => copy(app.copy!.value)}>
            Copy
          </Button>
        </div>
      ) : null}
    </div>
  );
}
