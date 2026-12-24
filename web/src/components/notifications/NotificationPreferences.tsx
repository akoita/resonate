"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import {
  fetchNotificationPreferences,
  updateNotificationPreferences,
  type NotificationPreferenceValues,
} from "../../lib/walletNotifications";

type Preferences = NotificationPreferenceValues;

export default function NotificationPreferences() {
  const t = useTranslations("NotificationPreferences");
  const { address, status, token } = useAuth();
  const sessionToken = status === "authenticated" ? token : null;
  const [prefs, setPrefs] = useState<Preferences>({
    disputeFiled: true,
    disputeResolved: true,
    disputeAppealed: true,
    evidenceSubmitted: true,
    listingExpiringSoon: true,
    listingExpired: true,
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const fetchPrefs = useCallback(async () => {
    if (!address || !sessionToken) return;
    // Never throws; signed out, refused or failed keeps the defaults.
    const loaded = await fetchNotificationPreferences(address, sessionToken);
    if (loaded) setPrefs(loaded);
  }, [address, sessionToken]);

  useEffect(() => {
    fetchPrefs();
  }, [fetchPrefs]);

  const toggle = async (key: keyof Preferences) => {
    if (!address || !sessionToken) return;
    const updated = { ...prefs, [key]: !prefs[key] };
    setPrefs(updated);
    setSaving(true);
    setSaved(false);
    try {
      const ok = await updateNotificationPreferences(address, sessionToken, { [key]: updated[key] });
      if (ok) {
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } finally {
      setSaving(false);
    }
  };

  if (!address || !sessionToken) return null;

  const items: { key: keyof Preferences; label: string; shortLabel: string; description: string }[] = [
    { key: "disputeFiled", label: t("flagged.label"), shortLabel: "CF", description: t("flagged.description") },
    { key: "disputeResolved", label: t("resolved.label"), shortLabel: "DR", description: t("resolved.description") },
    { key: "disputeAppealed", label: t("appealed.label"), shortLabel: "DA", description: t("appealed.description") },
    { key: "evidenceSubmitted", label: t("evidence.label"), shortLabel: "NE", description: t("evidence.description") },
    { key: "listingExpiringSoon", label: t("endingSoon.label"), shortLabel: "LS", description: t("endingSoon.description") },
    { key: "listingExpired", label: t("expired.label"), shortLabel: "LE", description: t("expired.description") },
  ];

  return (
    <div className="notification-preferences">
      <div className="notification-preferences__header">
        <h3>{t("title")}</h3>
        {saved ? <span>{t("saved")}</span> : saving ? <span>{t("saving")}</span> : null}
      </div>

      <div className="notification-preferences__list">
        {items.map(({ key, label, shortLabel, description }) => (
          <div key={key} className="notification-preference-row">
            <div className="notification-preference-row__copy">
              <span className="notification-preference-row__mark">{shortLabel}</span>
              <div>
                <strong>{label}</strong>
                <small>{description}</small>
              </div>
            </div>
            <button
              onClick={() => toggle(key)}
              disabled={saving}
              className={`notification-toggle ${prefs[key] ? "active" : ""}`}
              type="button"
              aria-label={t("toggle", { isPrefs: (prefs[key]) ? "yes" : "no", label })}
              aria-pressed={prefs[key]}
            >
              <span />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
