"use client";

import { useTranslations } from "next-intl";

type Props = {
    name: string;
    isLive: boolean;
    /** The Stop is on its way (#2752): the button waits instead of stopping twice. */
    stopping?: boolean;
    /** Ends the live session. Starting is the prompt's button only (#2237). */
    onStop: () => void;
};

/**
 * The DJ's name and live state, plus Stop only while a session is live. It has
 * no start control: "Start session" lives in the prompt, where what the
 * listener typed or picked travels with it.
 */
export default function AgentCommandBar({ name, isLive, stopping = false, onStop }: Props) {
    const t = useTranslations("Dj");
    return (
        <div className="aid-command" data-testid="agent-command-bar">
            <div className="aid-orb">
                <span className="aid-orb-badge">{name.slice(0, 2).toUpperCase()}</span>
            </div>
            <div className="aid-command-info">
                <span className="aid-command-name">{name}</span>
                <span className={`aid-command-status ${isLive ? "active" : ""}`}>
                    {isLive ? "●" : "○"} {t(isLive ? "bar.live" : "bar.off")}
                </span>
            </div>
            {isLive ? (
                <div className="aid-command-actions">
                    <button
                        type="button"
                        className="aid-toggle-btn stop"
                        onClick={onStop}
                        disabled={stopping}
                        aria-busy={stopping || undefined}
                    >
                        {t(stopping ? "bar.stopping" : "bar.stop")}
                    </button>
                </div>
            ) : null}
        </div>
    );
}
