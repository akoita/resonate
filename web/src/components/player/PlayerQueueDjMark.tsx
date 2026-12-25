import { useTranslations } from "next-intl";
import type { DjPickNote } from "../../lib/agentDjSet";
import { pickReasonText } from "../../lib/djPickReasonText";
import type { Translator } from "../../i18n/translator";

/** The accessible name and hover text of the DJ glyph: the pick's reason when there is one. */
export function djPickLabel(note: DjPickNote | undefined, t: Translator<"PlayerDj">, tDj: Translator<"Dj">): string {
    const reason = note?.reason?.trim();
    return reason ? t("pickedReason", { reason: pickReasonText(reason, tDj) }) : t("picked");
}

type Props = {
    /** The DJ's note on this pick; absent for a pick the client has no note on. */
    note?: DjPickNote;
};

/**
 * The marks on a queue row the AI DJ picked (#2312): a small DJ glyph carrying
 * the pick's reason (hover, focus and accessible name), and a muted "Outside
 * your request" mark only when the server said the pick is outside the request
 * (`matched === false`). Since request-first selection (#2316) that is a pick the
 * listener allowed with "Fill with similar sounds"; with it off the DJ returns a
 * shorter set instead. A row with no flag shows no such mark.
 */
export function PlayerQueueDjMark({ note }: Props) {
    const t = useTranslations("PlayerDj");
    const label = djPickLabel(note, t, useTranslations("Dj"));
    return (
        <>
            <span
                className="queue-dj-glyph"
                role="img"
                tabIndex={0}
                aria-label={label}
                title={label}
                data-testid="queue-dj-glyph"
                onClick={(event) => event.stopPropagation()}
            >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
                    <path d="M19 16l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z" />
                </svg>
            </span>
            {note?.matched === false ? (
                <span className="queue-dj-outside" title={t("outsideHint")} data-testid="queue-dj-outside">
                    {t("outside")}
                </span>
            ) : null}
        </>
    );
}
