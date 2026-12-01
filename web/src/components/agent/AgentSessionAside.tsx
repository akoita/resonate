import Link from "next/link";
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
    return (
        <p className="aid-run-notice" role="status" data-testid="agent-run-failed">
            <span>
                {stillPlaying
                    ? "Your DJ couldn't choose more tracks just now. What's queued keeps playing."
                    : "Your DJ couldn't choose tracks just now."}
            </span>
            <button type="button" className="aid-run-notice-retry" disabled={retrying} onClick={onRetry}>
                Try again
            </button>
        </p>
    );
}

/** The session's Sonic Radar line (#2313): only this session's tracks; nothing when empty. */
export function AgentSessionRadarLine({ line }: { line: SonicRadarSessionLine }) {
    if (line.kind === "none") return null;
    return (
        <div className="aid-discovery-banner">
            {line.kind === "session" ? (
                <>
                    <span>
                        From this session:{" "}
                        {line.saved > 0 && <><strong>{line.saved}</strong> saved</>}
                        {line.saved > 0 && line.replayed > 0 && ", "}
                        {line.replayed > 0 && <><strong>{line.replayed}</strong> replayed</>}
                    </span>
                    <Link href="/sonic-radar" className="aid-ghost-btn">Sonic Radar →</Link>
                </>
            ) : (
                <>
                    <span>
                        <strong>{line.count}</strong> {line.count === 1 ? "track" : "tracks"} you played through this
                        week {line.count === 1 ? "is" : "are"} one save away from your Sonic Radar
                    </span>
                    <Link href="/sonic-radar" className="aid-ghost-btn">Review them →</Link>
                </>
            )}
        </div>
    );
}
