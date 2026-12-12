"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, LOCALE_NAMES, LOCALES, type Locale } from "../../i18n/config";

/** Saves the choice for a year; the server reads it on the next request (#2935). */
export function saveLocaleChoice(locale: Locale): void {
    const secure = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax${secure}`;
}

/**
 * Settings › Language: the app language for this browser. The saved choice
 * wins over the browser's languages. Names are shown in their own language.
 */
export default function LanguageSettingsPanel() {
    const t = useTranslations("Language");
    const current = useLocale();
    const [pending, setPending] = useState(false);

    return (
        <fieldset className="settings-source settings-language" disabled={pending}>
            <legend className="visually-hidden">{t("legend")}</legend>
            {LOCALES.map((locale) => (
                <label key={locale} className="settings-toggle">
                    <input
                        type="radio"
                        name="app-language"
                        value={locale}
                        checked={current === locale}
                        onChange={() => {
                            saveLocaleChoice(locale);
                            setPending(true);
                            // A full reload, so every screen and the document language switch together.
                            window.location.reload();
                        }}
                    />
                    <span lang={locale}>
                        <strong>{LOCALE_NAMES[locale]}</strong>
                        {locale === "fr" ? <small>{t("frenchPreview")}</small> : null}
                    </span>
                </label>
            ))}
            <p className="settings-copy" role="status">{pending ? t("switching") : null}</p>
        </fieldset>
    );
}
