"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { SonicRadarSessionLine } from "../../lib/sonicRadarSummary";

/** A run that failed (#2749): calm, with a retry; what already plays keeps playing. */
export function AgentRunFailedNotice({
    stillPlaying,
    retrying,
    onRetry,
}: {
    /** The live set belongs to this session, so queued tracks keep playing. */
    stillPlaying: boolean;
    retrying: boolean;
    onRetry: () => void;
}) {
    const t = useTranslations("Dj");
    return (
        <p className="aid-run-notice" role="status" data-testid="agent-run-failed">
            <span>{t("side.runFailed", { playing: stillPlaying ? "yes" : "no" })}</span>
            <button type="button" className="aid-run-notice-retry" disabled={retrying} onClick={onRetry}>
                {t("side.tryAgain")}
            </button>
        </p>
    );
}

/** The session's Sonic Radar line (#2313): only this session's tracks; nothing when empty. */
export function AgentSessionRadarLine({ line }: { line: SonicRadarSessionLine }) {
    const t = useTranslations("Dj");
    if (line.kind === "none") return null;
    const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;
    return (
        <div className="aid-discovery-banner">
            {line.kind === "session" ? (
                <>
                    <span>
                        {t.rich("side.radarSession", {
                            saved: line.saved,
                            replayed: line.replayed,
                            both: line.saved > 0 && line.replayed > 0 ? "yes" : "no",
                            strong,
                        })}
                    </span>
                    <Link href="/sonic-radar" className="aid-ghost-btn">{t("side.radarOpen")}</Link>
                </>
            ) : (
                <>
                    <span>{t.rich("side.radarPending", { count: line.count, strong })}</span>
                    <Link href="/sonic-radar" className="aid-ghost-btn">{t("side.radarReview", { count: line.count })}</Link>
                </>
            )}
        </div>
    );
}
