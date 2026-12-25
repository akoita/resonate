"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { registerVisibleInterval } from "../../lib/visibleInterval";
import { activeLocale } from "../../i18n/format";
import type { Translator } from "../../i18n/translator";

interface ExpiryBadgeProps {
    expiresAt: string;
}

function getTimeRemaining(expiresAt: string, t: Translator<"Marketplace">) {
    const now = Date.now();
    const expiry = new Date(expiresAt).getTime();
    const diff = expiry - now;

    if (diff <= 0) return { label: t("expiry.expired"), urgency: "expired" as const };

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

    if (days > 7) return { label: t("expiry.days", { days }), urgency: "calm" as const };
    if (days >= 1) return { label: t("expiry.daysHours", { days, hours }), urgency: "warning" as const };
    if (hours >= 1) return { label: t("expiry.hoursMinutes", { hours, minutes }), urgency: "urgent" as const };
    return { label: t("expiry.soon"), urgency: "critical" as const };
}

export function ExpiryBadge({ expiresAt }: ExpiryBadgeProps) {
    const t = useTranslations("Marketplace");
    const [time, setTime] = useState(() => getTimeRemaining(expiresAt, t));

    useEffect(() => {
        // Every minute while visible; paused in a hidden tab, refreshed on return (#2436).
        return registerVisibleInterval(() => setTime(getTimeRemaining(expiresAt, t)), 60_000);
    }, [expiresAt, t]);

    return (
        <span className={`expiry-badge expiry-badge--${time.urgency}`} title={t("expiry.title", { value: new Date(expiresAt).toLocaleString(activeLocale()) })}>
            ⏱ {time.label}
        </span>
    );
}
