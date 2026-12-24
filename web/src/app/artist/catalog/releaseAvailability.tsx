"use client";

import { useTranslations } from "next-intl";
import { ApiRequestError, restoreRelease, withdrawRelease, type Release } from "../../../lib/api";
import type { Translator } from "../../../i18n/translator";
import { useKnownText } from "../../../i18n/CatalogProvider";
import { activeLocale } from "../../../i18n/format";

/**
 * #1793 — an artist taking a release out of streaming, and putting it back.
 *
 * The copy here is the feature. An artist deciding whether to withdraw needs
 * to know three things without having to ask support: new listeners stop being
 * able to stream it, people who already bought it keep it, and the decision is
 * reversible. So the confirmation says all three, plainly, and the restore
 * action says nothing alarming at all — putting music back is not a
 * destructive act and must not be dressed up as one.
 *
 * The handlers are built by a factory rather than written inline in the page
 * so the order of events can be asserted without a browser: asking to withdraw
 * only opens the dialog, and dismissing it must leave the catalog untouched.
 */

type ToastFn = (toast: {
  type: "success" | "error" | "info" | "warning";
  title: string;
  message: string;
}) => void;

export const WITHDRAW_CONFIRM_CONFIRM_LABEL = "withdraw.confirm" as const;
export const WITHDRAW_CONFIRM_CANCEL_LABEL = "withdraw.cancel" as const;

export function withdrawConfirmTitle(release: Pick<Release, "title">, t: Translator<"ArtistCatalog">) {
  return t("withdraw.title", { title: release.title });
}

export function withdrawConfirmMessage(release: Pick<Release, "title">, t: Translator<"ArtistCatalog">) {
  return [
    t("withdraw.p1", { title: release.title }),
    t("withdraw.p2"),
    t("withdraw.p3"),
    t("withdraw.p4"),
  ].join("\n\n");
}

/** Is this release currently out of streaming? */
export function isWithdrawnRelease(release: Pick<Release, "status">) {
  return (release.status ?? "").toLowerCase() === "withdrawn";
}

/**
 * #2601: a published remix the platform took out of streaming because of its
 * original. Not the owner's doing, so the copy says what happened to the
 * original and what comes next, and offers no restore.
 */
const SOURCE_HOLD_COPY: Record<string, { cause: string; outlook: string }> = {
  source_consent_revoked: {
    cause: "The original artist switched off remixing.",
    outlook: "It comes back by itself if they switch it on again.",
  },
  source_withdrawn: {
    cause: "The original release was withdrawn from streaming.",
    outlook: "It comes back by itself if the release is restored.",
  },
  source_under_review: {
    cause: "The original track is under review.",
    outlook: "It comes back by itself if the review clears the track.",
  },
  source_removed: {
    cause: "The original track was taken down.",
    outlook: "It can't be restored.",
  },
};

/** The hold's plain-language cause and outlook, or null when there is no hold. */
export function sourceHoldCopy(release: Pick<Release, "status" | "sourceHoldReason">) {
  if (!isWithdrawnRelease(release) || !release.sourceHoldReason) return null;
  return SOURCE_HOLD_COPY[release.sourceHoldReason] ?? SOURCE_HOLD_COPY.source_withdrawn;
}

/** A fixed, timezone-stable date for the catalogue row. */
export function formatWithdrawalDate(value?: string | null) {
  if (!value) return null;
  const time = Date.parse(value);
  if (Number.isNaN(time)) return null;
  return new Intl.DateTimeFormat(activeLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(time));
}

/** The server's own words when a restore is refused because of the original. */
function sourceHoldRefusalMessage(error: unknown, t: Translator<"ArtistCatalog">): string | null {
  if (!(error instanceof ApiRequestError) || error.status !== 409) return null;
  const details = error.details as { code?: unknown; message?: unknown } | undefined;
  if (details?.code !== "release_source_hold") return null;
  return typeof details.message === "string" && details.message.trim()
    ? details.message
    : t("withdraw.sourceHold");
}

export type ReleaseAvailabilityHandlers = {
  /** Opens the confirmation. Deliberately does not call the server. */
  requestWithdraw: (release: Release) => void;
  cancelWithdraw: () => void;
  /**
   * Resolves `false` instead of throwing when the request failed. The caller
   * needs that answer: the shared confirm dialog stays open and disabled until
   * it hears the attempt is over, so a failure that is swallowed here would
   * trap the artist in a modal they cannot close.
   */
  confirmWithdraw: (release: Release, reason?: string) => Promise<boolean>;
  restore: (release: Release) => Promise<boolean>;
};

export function createReleaseAvailabilityHandlers(deps: {
  token: string | null | undefined;
  addToast: ToastFn;
  /** Apply the server's new view of the release to the catalogue list. */
  onUpdated: (release: Release) => void;
  setPending: (release: Release | null) => void;
  setBusyReleaseId: (releaseId: string | null) => void;
}, t: Translator<"ArtistCatalog">): ReleaseAvailabilityHandlers {
  const { token, addToast, onUpdated, setPending, setBusyReleaseId } = deps;

  function requireToken() {
    if (token) return true;
    addToast({
      type: "info",
      title: t("withdraw.signInFirst"),
      message: t("withdraw.signInBody"),
    });
    return false;
  }

  return {
    requestWithdraw(release) {
      setPending(release);
    },

    cancelWithdraw() {
      setPending(null);
    },

    async confirmWithdraw(release, reason) {
      if (!requireToken()) return false;
      setBusyReleaseId(release.id);
      try {
        // The route answers with the release's new availability state, not a
        // whole release, so fold it onto the row the catalogue already has.
        const state = await withdrawRelease(token as string, release.id, reason);
        onUpdated({
          ...release,
          status: state?.status ?? "withdrawn",
          withdrawnAt: state?.withdrawnAt ?? new Date().toISOString(),
          withdrawalReason: state?.withdrawalReason ?? reason?.trim() ?? null,
        });
        setPending(null);
        addToast({
          type: "success",
          title: t("withdraw.done"),
          message: t("withdraw.doneBody", { title: release.title }),
        });
        return true;
      } catch {
        // Nothing changed, and that is the useful thing to say. The artist did
        // nothing wrong here.
        addToast({
          type: "error",
          title: t("withdraw.failed"),
          message: t("withdraw.nothingChanged"),
        });
        return false;
      } finally {
        setBusyReleaseId(null);
      }
    },

    async restore(release) {
      if (!requireToken()) return false;
      setBusyReleaseId(release.id);
      try {
        const state = await restoreRelease(token as string, release.id);
        onUpdated({
          ...release,
          status: state?.status ?? "published",
          withdrawnAt: state?.withdrawnAt ?? null,
          withdrawalReason: state?.withdrawalReason ?? null,
          sourceHoldReason: null,
        });
        addToast({
          type: "success",
          title: t("withdraw.restored"),
          message: t("withdraw.restoredBody", { title: release.title }),
        });
        return true;
      } catch (error) {
        // The server refuses while the original still blocks the remix (#2601)
        // and says why in plain words; show that instead of a generic failure.
        const refusal = sourceHoldRefusalMessage(error, t);
        if (refusal) {
          addToast({ type: "info", title: t("withdraw.cannotRestoreYet"), message: refusal });
          return false;
        }
        addToast({
          type: "error",
          title: t("withdraw.restoreFailed"),
          message: t("withdraw.nothingChanged"),
        });
        return false;
      } finally {
        setBusyReleaseId(null);
      }
    },
  };
}

/**
 * The mark a withdrawn release carries in the catalogue: the state, when it
 * happened, and the artist's own note if they left one.
 */
export function ReleaseWithdrawnMarker({ release }: { release: Release }) {
  const say = useKnownText();
  const t = useTranslations("ArtistCatalog");
  if (!isWithdrawnRelease(release)) return null;
  const withdrawnOn = formatWithdrawalDate(release.withdrawnAt);
  const note = release.withdrawalReason?.trim();
  const hold = sourceHoldCopy(release);

  if (hold) {
    return (
      <div className="release-withdrawn-marker" style={{ display: "grid", gap: "2px" }}>
        <span
          className="status-capsule-badge inactive"
          style={{ fontSize: "10px", padding: "2px 8px", justifySelf: "start" }}
        >
          {t("withdraw.onHold")}
        </span>
        <span style={{ fontSize: "11px", opacity: 0.6 }}>
          {withdrawnOn ? `${t("withdraw.hiddenSince", { withdrawnOn })} ` : ""}
          {say(hold.cause)} {say(hold.outlook)}
        </span>
        <span style={{ fontSize: "11px", opacity: 0.6 }}>{t("withdraw.buyersKeep")}</span>
      </div>
    );
  }

  return (
    <div className="release-withdrawn-marker" style={{ display: "grid", gap: "2px" }}>
      <span
        className="status-capsule-badge inactive"
        style={{ fontSize: "10px", padding: "2px 8px", justifySelf: "start" }}
      >
        {t("withdraw.withdrawn")}
      </span>
      <span style={{ fontSize: "11px", opacity: 0.6 }}>
        {withdrawnOn ? t("withdraw.notStreamingSince", { withdrawnOn }) : t("withdraw.notStreaming")}
      </span>
      {note ? (
        <span style={{ fontSize: "11px", opacity: 0.6 }}>{t("withdraw.yourNote", { note })}</span>
      ) : null}
    </div>
  );
}

/**
 * The control itself. Withdraw asks first (the page opens the shared confirm
 * dialog); restore is one plain action with no warning attached to it.
 */
export function ReleaseAvailabilityActions({
  release,
  busy,
  onWithdraw,
  onRestore,
}: {
  release: Release;
  busy: boolean;
  onWithdraw: (release: Release) => void;
  onRestore: (release: Release) => void;
}) {
  const t = useTranslations("ArtistCatalog");
  const withdrawn = isWithdrawnRelease(release);
  // A source hold is not the owner's to lift (#2601): the marker explains it.
  if (sourceHoldCopy(release)) return null;
  const label = withdrawn
    ? busy
      ? t("withdraw.restoring")
      : t("withdraw.restore")
    : busy
      ? t("withdraw.withdrawing")
      : t("withdraw.confirm");

  return (
    <button
      type="button"
      className="wallet-connect-btn"
      disabled={busy}
      aria-busy={busy || undefined}
      onClick={() => (withdrawn ? onRestore(release) : onWithdraw(release))}
      style={{
        padding: "6px 14px",
        fontSize: "12px",
        background: "rgba(255, 255, 255, 0.03)",
        border: "1px solid rgba(255, 255, 255, 0.10)",
        color: "var(--r-on-surface)",
        opacity: busy ? 0.6 : 1,
        cursor: busy ? "not-allowed" : "pointer",
      }}
    >
      {label}
    </button>
  );
}
