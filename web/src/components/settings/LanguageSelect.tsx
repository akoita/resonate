"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { LOCALE_NAMES, LOCALES, isLocale } from "../../i18n/config";
import { saveLocaleChoice } from "./LanguageSettingsPanel";

/**
 * The compact language switch in the page footer (#2935), so a visitor who is
 * not signed in can change language too. Same saved choice as Settings.
 */
export function LanguageSelect() {
    const t = useTranslations("Language");
    const current = useLocale();
    const [pending, setPending] = useState(false);

    return (
        <select
            className="language-select"
            aria-label={t("legend")}
            value={current}
            disabled={pending}
            onChange={(event) => {
                const next = event.target.value;
                if (!isLocale(next)) return;
                saveLocaleChoice(next);
                setPending(true);
                // A full reload, so every screen and the document language switch together.
                window.location.reload();
            }}
        >
            {LOCALES.map((locale) => (
                <option key={locale} value={locale} lang={locale}>
                    {LOCALE_NAMES[locale]}
                </option>
            ))}
        </select>
    );
}
