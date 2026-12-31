"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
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
import type { Translator } from "../../i18n/translator";
import { useKnownText } from "../../i18n/CatalogProvider";
import { activeLocale } from "../../i18n/format";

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
  const say = useKnownText();
  const t = useTranslations("ConnectedAssistants");
  const tCommon = useTranslations("Common");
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
        title: t("disconnected.title"),
        message: t("disconnected.message", { clientName: pending.clientName }),
      });
      setPending(null);
      await load();
    } catch {
      addToast({ type: "error", title: t("disconnectFailed"), message: tCommon("pleaseTryAgain") });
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
      addToast({ type: "error", title: t("sharingFailed"), message: tCommon("pleaseTryAgain") });
    } finally {
      setSavingTaste(null);
    }
  };

  return (
    <div className="settings-section" data-testid="connected-assistants">
      <div className="settings-section-header">
        <div>
          <span className="settings-kicker">{t("kicker")}</span>
          <h2 className="settings-section-title">{t("title")}</h2>
          <p className="settings-copy">
            {t.rich("lead", { link: (chunks) => <Link href="/agent-rules">{chunks}</Link> })}
          </p>
        </div>
      </div>

      {available ? <ConnectAddress addToast={addToast} /> : null}

      {failed ? <p className="settings-copy">{t("loadFailed")}</p> : null}
      {!failed && connections === null ? <p className="settings-copy">{tCommon("loading")}</p> : null}
      {!failed && connections && connections.length === 0 ? (
        <p className="settings-copy">
          {available
            ? t("none")
            : t("unavailable")}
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
                    {t("meta", { isRedirectHost: (connection.redirectHost) ? "yes" : "no", redirectHost: connection.redirectHost ?? "", localeDateString: new Date(connection.connectedAt).toLocaleDateString(activeLocale()), lastUsedLabel: say(lastUsedLabel(connection.lastUsedAt)) })}
                  </span>
                </div>
                <Button variant="ghost" onClick={() => setPending(connection)}>
                  {t("disconnect")}
                </Button>
              </div>
              <ul className="connected-assistant__scopes" aria-label={t("mayDo", { clientName: connection.clientName })}>
                {connection.scopes.map((scope) => (
                  <li key={scope.scope}>{say(scope.label)}</li>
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
                      <strong>{t("shareTaste")}</strong>
                      <small>{tasteSharingLabel(connection.taste, t)}</small>
                    </span>
                  </label>
                  <details
                    className="connected-assistant__preview"
                    onToggle={(event) => {
                      if ((event.currentTarget as HTMLDetailsElement).open) void loadPreview();
                    }}
                  >
                    <summary>{t("preview")}</summary>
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
        title={t("confirmTitle")}
        message={
          pending
            ? t("confirmBody", { clientName: pending.clientName })
            : ""
        }
        confirmLabel={t("disconnect")}
        variant="danger"
        onConfirm={disconnect}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}

/** The line under "Share my taste summary". */
export function tasteSharingLabel(taste: { sharing: boolean; lastReadAt: string | null }, t: Translator<"ConnectedAssistants">): string {
  if (!taste.sharing) return t("taste.off");
  return taste.lastReadAt ? t("taste.read", { value: new Date(taste.lastReadAt).toLocaleString(activeLocale()) }) : t("taste.unread");
}

/** The summary exactly as an assistant receives it, in plain words and fields. */
export function TastePreview({ preview }: { preview: AssistantTasteSummary | "loading" | "failed" | null }) {
  const tCommon = useTranslations("Common");
  const t = useTranslations("ConnectedAssistants");
  if (preview === null || preview === "loading") return <p className="settings-copy">{tCommon("loading")}</p>;
  if (preview === "failed") return <p className="settings-copy">{t("previewFailed")}</p>;
  return (
    <div className="connected-assistant__preview-body" data-testid="assistant-taste-preview">
      <p>{preview.summary}</p>
      <dl>
        <dt>{t("genres")}</dt>
        <dd>{preview.genres.length ? preview.genres.join(", ") : t("noneYet")}</dd>
        <dt>{t("moods")}</dt>
        <dd>{preview.moods.length ? preview.moods.join(", ") : t("noneYet")}</dd>
        <dt>{t("energy")}</dt>
        <dd>{preview.energy ?? t("unknownYet")}</dd>
        <dt>{t("discoveries")}</dt>
        <dd>{preview.recentDiscoveries}</dd>
      </dl>
      <p className="settings-copy">{t("neverShared")}</p>
    </div>
  );
}

/** The address to paste into an assistant, with steps for each main app. */
function ConnectAddress({ addToast }: { addToast: ToastFn }) {
  const t = useTranslations("ConnectedAssistants");
  const address = assistantServerAddress();
  const apps = assistantApps(address);
  const [appId, setAppId] = useState(apps[0].id);
  const app = apps.find((candidate) => candidate.id === appId) ?? apps[0];
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      addToast({ type: "success", title: t("copied.title"), message: t("copied.message", { name: app.name }) });
    } catch {
      addToast({ type: "error", title: t("copyFailed.title"), message: t("copyFailed.message") });
    }
  };
  return (
    <div className="connect-assistant" data-testid="assistant-server-address">
      <span className="settings-kicker">{t("connect")}</span>
      <p className="settings-copy">
        {t.rich("connectLead", { link: (chunks) => <Link href="/help/connected-assistants#connect">{chunks}</Link> })}
      </p>
      <div className="connect-assistant__apps" role="group" aria-label={t("app")}>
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
            {t("copy")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
