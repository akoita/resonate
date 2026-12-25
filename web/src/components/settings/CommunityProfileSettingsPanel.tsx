"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  getMyCommunityProfile,
  updateMyCommunityProfile,
  type CommunityProfileResponse,
  type CommunityProfileVisibility,
  type CommunityVisibilitySettings,
} from "../../lib/api";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import { refreshAccountName } from "../../hooks/useAccountName";
import { Button } from "../ui/Button";
import type { Translator } from "../../i18n/translator";

type ToastFn = (toast: { type: "success" | "error" | "info" | "warning"; title: string; message: string }) => void;

type Props = {
  token: string | null | undefined;
  addToast: ToastFn;
};

const VISIBILITY_OPTIONS: { value: CommunityProfileVisibility; labelKey: Parameters<Translator<"CommunityProfileSettings">>[0]; descriptionKey: Parameters<Translator<"CommunityProfileSettings">>[0] }[] = [
  { value: "private", labelKey: "visibility.private.label", descriptionKey: "visibility.private.description" },
  { value: "community", labelKey: "visibility.community.label", descriptionKey: "visibility.community.description" },
  { value: "followers", labelKey: "visibility.followers.label", descriptionKey: "visibility.followers.description" },
  { value: "public", labelKey: "visibility.public.label", descriptionKey: "visibility.public.description" },
];

const SHOWCASE_TOGGLES: {
  key: keyof CommunityVisibilitySettings;
  labelKey: Parameters<Translator<"CommunityProfileSettings">>[0];
  descriptionKey: Parameters<Translator<"CommunityProfileSettings">>[0];
}[] = [
  {
    key: "showTasteBadges",
    labelKey: "show.badges.label",
    descriptionKey: "show.badges.description",
  },
  {
    key: "showOwnedItems",
    labelKey: "show.items.label",
    descriptionKey: "show.items.description",
  },
  {
    key: "showCampaignSupport",
    labelKey: "show.campaigns.label",
    descriptionKey: "show.campaigns.description",
  },
  {
    key: "showSupporterBadges",
    labelKey: "show.supporter.label",
    descriptionKey: "show.supporter.description",
  },
  {
    key: "showCollectorBadges",
    labelKey: "show.collector.label",
    descriptionKey: "show.collector.description",
  },
  {
    key: "showShowAttendance",
    labelKey: "show.attendance.label",
    descriptionKey: "show.attendance.description",
  },
  {
    key: "showPlaylists",
    labelKey: "show.playlists.label",
    descriptionKey: "show.playlists.description",
  },
  {
    key: "showWalletAddress",
    labelKey: "show.wallet.label",
    descriptionKey: "show.wallet.description",
  },
  {
    key: "allowTasteMatching",
    labelKey: "show.matching.label",
    descriptionKey: "show.matching.description",
  },
  {
    key: "allowCityScenes",
    labelKey: "show.city.label",
    descriptionKey: "show.city.description",
  },
];

export default function CommunityProfileSettingsPanel({ token, addToast }: Props) {
  const t = useTranslations("CommunityProfileSettings");
  const tCommon = useTranslations("Common");
  const [profileState, setProfileState] = useState<CommunityProfileResponse | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const response = await getMyCommunityProfile(token);
      setProfileState(response);
      setDisplayName(response.profile.displayName);
      setBio(response.profile.bio ?? "");
      setAvatarUrl(response.profile.avatarUrl ?? "");
    } catch {
      addToast({
        type: "error",
        title: t("loadFailed.title"),
        message: t("loadFailed.message"),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- token changes are the reload boundary.
  }, [token]);

  const saveProfile = async () => {
    if (!token || !profileState || !displayName.trim()) return;
    setSavingKey("profile");
    try {
      const response = await updateMyCommunityProfile(token, {
        displayName,
        bio: bio || null,
        avatarUrl: avatarUrl || null,
      });
      setProfileState(response);
      refreshAccountName();
      void recordProductAnalytics(token, "community.profile_updated", {
        source: "settings",
        subjectType: "community_profile",
        payload: { hasBio: Boolean(bio.trim()), hasAvatarUrl: Boolean(avatarUrl.trim()) },
      });
      addToast({ type: "success", title: t("saved.title"), message: t("saved.message") });
    } catch {
      addToast({ type: "error", title: t("notSaved.title"), message: t("notSaved.message") });
    } finally {
      setSavingKey(null);
    }
  };

  const updateVisibility = async (profileVisibility: CommunityProfileVisibility) => {
    if (!token || !profileState) return;
    const previous = profileState;
    setSavingKey("profileVisibility");
    setProfileState({
      ...profileState,
      profile: { ...profileState.profile, profileVisibility },
    });
    try {
      const response = await updateMyCommunityProfile(token, { profileVisibility });
      setProfileState(response);
      void recordProductAnalytics(token, "community.profile_visibility_updated", {
        source: "settings",
        subjectType: "community_profile",
        payload: { profileVisibility },
      });
    } catch {
      setProfileState(previous);
      addToast({ type: "error", title: t("visibilityFailed"), message: tCommon("pleaseTryAgain") });
    } finally {
      setSavingKey(null);
    }
  };

  const updateShowcase = async (key: keyof CommunityVisibilitySettings, value: boolean) => {
    if (!token || !profileState) return;
    const previous = profileState;
    setSavingKey(key);
    setProfileState({
      ...profileState,
      visibility: { ...profileState.visibility, [key]: value },
    });
    try {
      const response = await updateMyCommunityProfile(token, {
        visibility: { [key]: value },
      });
      setProfileState(response);
      void recordProductAnalytics(token, "community.profile_showcase_updated", {
        source: "settings",
        subjectType: "community_profile",
        payload: { setting: key, enabled: value },
      });
    } catch {
      setProfileState(previous);
      addToast({ type: "error", title: t("showcaseFailed"), message: tCommon("pleaseTryAgain") });
    } finally {
      setSavingKey(null);
    }
  };

  const selectedVisibility = profileState?.profile.profileVisibility ?? "private";
  const publicProfileHref = profileState
    ? `/community/profile/${encodeURIComponent(profileState.profile.userId)}`
    : null;

  return (
    <div className="settings-section">
      <div className="settings-section-header">
        <div>
          <h3 className="settings-section-title">{t("title")}</h3>
          <p className="home-subtitle">
            {t("lead")}
          </p>
        </div>
        <Button variant="ghost" onClick={load} disabled={loading || !token}>
          {loading ? t("refreshing") : t("refresh")}
        </Button>
      </div>

      <div className="community-profile-form">
        <label className="taste-memory-field">
          <span>{t("displayName")}</span>
          <input
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            maxLength={80}
            placeholder={t("displayNamePlaceholder")}
          />
        </label>
        <label className="taste-memory-field">
          <span>{t("bio")}</span>
          <textarea
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            maxLength={280}
            placeholder={t("bioPlaceholder")}
          />
        </label>
        <label className="taste-memory-field">
          <span>{t("avatar")}</span>
          <input
            value={avatarUrl}
            onChange={(event) => setAvatarUrl(event.target.value)}
            maxLength={500}
            placeholder="https://..."
          />
        </label>
        <div className="settings-source-actions">
          <Button onClick={saveProfile} disabled={!displayName.trim() || savingKey === "profile" || !profileState}>
            {t("save")}
          </Button>
          {selectedVisibility === "public" && publicProfileHref ? (
            <Link href={publicProfileHref} className="community-profile-public-link">
              {t("viewPublic")}
            </Link>
          ) : null}
        </div>
      </div>

      <div className="community-visibility-options">
        {VISIBILITY_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`community-visibility-option ${selectedVisibility === option.value ? "active" : ""}`}
            disabled={!profileState || savingKey === "profileVisibility"}
            onClick={() => updateVisibility(option.value)}
          >
            <strong>{t(option.labelKey)}</strong>
            <span>{t(option.descriptionKey)}</span>
          </button>
        ))}
      </div>

      <div className="taste-memory-controls">
        {SHOWCASE_TOGGLES.map((toggle) => (
          <CommunityToggle
            key={toggle.key}
            label={t(toggle.labelKey)}
            description={t(toggle.descriptionKey)}
            checked={profileState?.visibility[toggle.key] ?? false}
            disabled={!profileState || savingKey === toggle.key}
            onChange={(checked) => updateShowcase(toggle.key, checked)}
          />
        ))}
      </div>
    </div>
  );
}

function CommunityToggle({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="taste-memory-toggle">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <strong>{label}</strong>
        <small>{description}</small>
      </span>
    </label>
  );
}
