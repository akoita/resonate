"use client";

import { useId, type CSSProperties, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { SESSION_REQUEST_MAX_TEXT_LENGTH } from "../../lib/agentSessionRequest";
import { SESSION_PRESETS, type SessionPreset } from "./sessionPresetData";

/** The moments offered first, by starter id. "discover" is a session with no filters that favors new artists. */
const MOMENTS = ["discover", "Focus", "Late Night", "Chill", "Hype", "Warm"] as const;
type Moment = (typeof MOMENTS)[number];

const MOMENT_KEYS = {
    discover: "discover",
    Focus: "focus",
    "Late Night": "lateNight",
    Chill: "chill",
    Hype: "energy",
    Warm: "warm",
} as const satisfies Record<Moment, string>;

const DISCOVER_GRADIENT = "linear-gradient(135deg, #7c5cff 0%, #db2777 100%)";

type DjFirstVisitProps = {
    /** What was tapped and is starting now; null while the choice is open. */
    starting: string | null;
    text: string;
    onTextChange: (value: string) => void;
    onDiscover: () => void;
    onSelectPreset: (preset: SessionPreset) => void;
    /** Start from the typed sentence. */
    onSubmit: () => void;
};

/**
 * The AI DJ before its first session (#3028): one tap on a moment, or one
 * sentence, and it plays. Nothing asks for a name or vibes here; the page
 * offers those once a session has ended.
 */
export default function DjFirstVisit({
    starting,
    text,
    onTextChange,
    onDiscover,
    onSelectPreset,
    onSubmit,
}: DjFirstVisitProps) {
    const t = useTranslations("DjFirstVisit");
    const id = useId();
    const busy = starting !== null;
    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!busy && text.trim()) onSubmit();
    };

    return (
        <section className="dj-first" aria-labelledby={`${id}-title`} data-testid="dj-first-visit">
            <h2 id={`${id}-title`} className="dj-first__title">{t("title")}</h2>
            <p className="dj-first__lede">{t("lede")}</p>
            <ul className="dj-first__moments">
                {MOMENTS.map((moment) => {
                    const preset = SESSION_PRESETS.find((candidate) => candidate.intent === moment);
                    if (moment !== "discover" && !preset) return null;
                    const key = MOMENT_KEYS[moment];
                    return (
                        <li key={moment}>
                            <button
                                type="button"
                                className="dj-first__moment"
                                style={{ "--moment": preset?.gradient ?? DISCOVER_GRADIENT } as CSSProperties}
                                disabled={busy}
                                aria-busy={starting === moment}
                                onClick={() => (preset ? onSelectPreset(preset) : onDiscover())}
                            >
                                <span className="dj-first__moment-name">{t(`${key}.name`)}</span>
                                <span className="dj-first__moment-hint">
                                    {starting === moment ? t("starting") : t(`${key}.hint`)}
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ul>
            <form className="dj-first__ask" onSubmit={submit}>
                <label htmlFor={`${id}-text`}>{t("askLabel")}</label>
                <div className="dj-first__ask-row">
                    <input
                        id={`${id}-text`}
                        type="text"
                        value={text}
                        maxLength={SESSION_REQUEST_MAX_TEXT_LENGTH}
                        placeholder={t("askPlaceholder")}
                        autoComplete="off"
                        enterKeyHint="go"
                        disabled={busy}
                        onChange={(event) => onTextChange(event.target.value)}
                    />
                    <button type="submit" disabled={busy || text.trim().length === 0}>
                        {starting === "prompt" ? t("starting") : t("askPlay")}
                    </button>
                </div>
            </form>
            <p className="visually-hidden" role="status">{busy ? t("starting") : ""}</p>
        </section>
    );
}
