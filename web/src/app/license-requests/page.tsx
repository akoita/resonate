"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import AuthGate from "../../components/auth/AuthGate";
import { useAuth } from "../../components/auth/AuthProvider";
import {
  LICENSE_REQUEST_REPLY_MAX,
  answerLicenseRequest,
  listIncomingLicenseRequests,
  listSentLicenseRequests,
  type IncomingLicenseUseRequest,
  type LicenseUseRequest,
} from "../../lib/api";
import { licenseRequestKindKey, licenseRequestStatusKey } from "../../lib/licenseRequests";
import { formatDate } from "../../i18n/format";

/**
 * "Ask the artist" requests (#3133): uses with no fixed price (business use
 * of a song, releasing a remix outside Resonate). An artist reads who is
 * asking and answers once; the person who asked sees the answer. Nothing is
 * bought or granted here.
 */

type LoadState =
  | { status: "loading" }
  | { status: "ready"; incoming: IncomingLicenseUseRequest[]; sent: LicenseUseRequest[] }
  | { status: "error" };

function RequestFacts({ item }: { item: LicenseUseRequest }) {
  const t = useTranslations("LicenseRequests");
  return (
    <dl className="mt-3 grid gap-2 text-sm">
      <div>
        <dt className="text-xs text-zinc-400">{t("page.project")}</dt>
        <dd className="whitespace-pre-wrap text-zinc-200">{item.project}</dd>
      </div>
      {item.media && (
        <div>
          <dt className="text-xs text-zinc-400">{t("page.media")}</dt>
          <dd className="text-zinc-200">{item.media}</dd>
        </div>
      )}
    </dl>
  );
}

function CardHead({ item, who }: { item: LicenseUseRequest; who: string }) {
  const t = useTranslations("LicenseRequests");
  const locale = useLocale();
  const day = formatDate(item.createdAt, { day: "numeric", month: "short", year: "numeric" }, locale);
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-zinc-100">
          {item.track.releaseId ? (
            <Link href={`/release/${item.track.releaseId}`} className="hover:underline">{item.track.title}</Link>
          ) : (
            item.track.title
          )}
        </h3>
        <span className="text-xs text-zinc-400">{t(licenseRequestStatusKey(item.status))}</span>
      </div>
      <p className="mt-1 text-sm text-zinc-400">
        {t(licenseRequestKindKey(item.kind))} · {who} · {day}
      </p>
    </>
  );
}

function IncomingCard({
  token,
  item,
  onAnswered,
}: {
  token: string;
  item: IncomingLicenseUseRequest;
  onAnswered: (next: IncomingLicenseUseRequest) => void;
}) {
  const t = useTranslations("LicenseRequests");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<"open" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const answer = async (choice: "open" | "decline") => {
    setBusy(choice);
    setError(null);
    try {
      onAnswered(await answerLicenseRequest(token, item.id, choice, reply));
    } catch {
      setError(t("page.answerFailed"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="rounded-lg border border-zinc-800 bg-zinc-900 p-5">
      <CardHead item={item} who={t("page.from", { name: item.requesterName })} />
      <RequestFacts item={item} />
      {item.contact && (
        <p className="mt-2 text-sm text-zinc-300">
          <span className="text-xs text-zinc-400">{t("page.contact")}</span>{" "}
          {item.contact}
        </p>
      )}
      {item.status !== "pending" && item.reply && (
        <p className="mt-2 text-sm text-zinc-400">
          {t("page.yourReply")}{" "}<q>{item.reply}</q>
        </p>
      )}
      {item.status === "pending" && (
        <div className="mt-4">
          <label className="block text-xs text-zinc-400" htmlFor={`license-reply-${item.id}`}>
            {t("page.reply")}
          </label>
          <textarea
            id={`license-reply-${item.id}`}
            className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-950 p-2 text-sm text-zinc-100"
            rows={3}
            maxLength={LICENSE_REQUEST_REPLY_MAX}
            value={reply}
            onChange={(event) => setReply(event.target.value)}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="ui-btn ui-btn-primary" disabled={busy !== null} onClick={() => void answer("open")}>
              {busy === "open" ? t("page.saving") : t("page.open")}
            </button>
            <button type="button" className="ui-btn ui-btn-ghost" disabled={busy !== null} onClick={() => void answer("decline")}>
              {busy === "decline" ? t("page.saving") : t("page.decline")}
            </button>
          </div>
          <p className="mt-2 text-xs text-zinc-500">{t("page.answerExplain")}</p>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>
      )}
    </li>
  );
}

function SentCard({ item }: { item: LicenseUseRequest }) {
  const t = useTranslations("LicenseRequests");
  return (
    <li className="rounded-lg border border-zinc-800 bg-zinc-900 p-5">
      <CardHead item={item} who={t("page.to", { name: item.artist.displayName })} />
      <RequestFacts item={item} />
      {item.status === "pending" && <p className="mt-2 text-sm text-zinc-400">{t("page.waitingOnArtist")}</p>}
      {item.status === "open" && <p className="mt-2 text-sm text-zinc-300">{t("page.openExplain")}</p>}
      {item.status !== "pending" && item.reply && (
        <p className="mt-2 text-sm text-zinc-300">
          {t("page.artistReply")}{" "}<q>{item.reply}</q>
        </p>
      )}
    </li>
  );
}

export default function LicenseRequestsPage() {
  const t = useTranslations("LicenseRequests");
  const { token } = useAuth();
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    Promise.all([listIncomingLicenseRequests(token), listSentLicenseRequests(token)])
      .then(([incoming, sent]) => {
        if (!cancelled) setState({ status: "ready", incoming, sent });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const replace = (next: IncomingLicenseUseRequest) =>
    setState((current) =>
      current.status === "ready"
        ? { ...current, incoming: current.incoming.map((item) => (item.id === next.id ? next : item)) }
        : current,
    );

  const heading = "mt-8 text-sm font-semibold uppercase tracking-wide text-zinc-400";

  return (
    <AuthGate title={t("page.signIn")}>
      <div className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="text-2xl font-semibold text-zinc-100">{t("page.title")}</h1>
        <p className="mt-2 text-sm text-zinc-400">{t("page.lead")}</p>

        {state.status === "loading" && <p className="mt-6 text-sm text-zinc-400" role="status">{t("page.loading")}</p>}
        {state.status === "error" && (
          <p role="alert" className="mt-6 text-sm text-red-300">{t("page.loadFailed")}</p>
        )}

        {state.status === "ready" && token && (
          <>
            <h2 className={heading}>{t("page.received")}</h2>
            {state.incoming.length === 0 ? (
              <p className="mt-2 text-sm text-zinc-500">{t("page.noneReceived")}</p>
            ) : (
              <ul className="mt-3 flex list-none flex-col gap-4 p-0">
                {state.incoming.map((item) => (
                  <IncomingCard key={item.id} token={token} item={item} onAnswered={replace} />
                ))}
              </ul>
            )}

            <h2 className={heading}>{t("page.sent")}</h2>
            {state.sent.length === 0 ? (
              <p className="mt-2 text-sm text-zinc-500">{t("page.noneSent")}</p>
            ) : (
              <ul className="mt-3 flex list-none flex-col gap-4 p-0">
                {state.sent.map((item) => (
                  <SentCard key={item.id} item={item} />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </AuthGate>
  );
}
