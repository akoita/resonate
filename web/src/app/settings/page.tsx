"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { Button } from "../../components/ui/Button";
import AuthGate from "../../components/auth/AuthGate";
import NotificationPreferences from "../../components/notifications/NotificationPreferences";
import AgentDjSettingsPanel from "../../components/settings/AgentDjSettingsPanel";
import AccountClosurePanel from "../../components/settings/AccountClosurePanel";
import AnalyticsConsentSettingsPanel from "../../components/settings/AnalyticsConsentSettingsPanel";
import ArtistParticipationSettingsPanel from "../../components/settings/ArtistParticipationSettingsPanel";
import FoundingArtistInvitationsPanel from "../../components/settings/FoundingArtistInvitationsPanel";
import CommunityProfileSettingsPanel from "../../components/settings/CommunityProfileSettingsPanel";
import ConnectedAssistantsPanel from "../../components/settings/ConnectedAssistantsPanel";
import DataExportPanel from "../../components/settings/DataExportPanel";
import EmailNoticesPanel from "../../components/settings/EmailNoticesPanel";
import SignInMethodsPanel from "../../components/settings/SignInMethodsPanel";
import EmailPromptCard from "../../components/email/EmailPromptCard";
import FeatureTipsSettingsPanel from "../../components/settings/FeatureTipsSettingsPanel";
import FeedbackPromptToggle from "../../components/settings/FeedbackPromptToggle";
import TasteMemorySettingsPanel from "../../components/settings/TasteMemorySettingsPanel";
import UsageBillingPanel from "../../components/settings/UsageBillingPanel";
import ArtistPayoutPanel from "../../components/settings/ArtistPayoutPanel";
import GetPaidPanel from "../../components/settings/GetPaidPanel";
import { useToast } from "../../components/ui/Toast";
import { SessionResetDialog } from "../../components/system/SessionResetDialog";
import { resetLocalAppState } from "../../lib/authSession";
import {
    getLibrarySourceHandles,
    getUniqueLibrarySourceHandles,
    addLibrarySourceHandle,
    removeLibrarySourceHandle,
    clearLibrarySourceHandles,
    getSettings,
    updateSettings,
    requestPermission,
    isFileSystemAccessSupported,
    LibrarySettings,
} from "../../lib/librarySettings";
import { scanAndIndex, ScanProgress } from "../../lib/libraryScanner";
import { clearLibrary, listTracks } from "../../lib/localLibrary";
import { summarizeOtherDeviceFolders, type OtherDeviceFolder } from "../../lib/otherDeviceFolders";
import { OtherDeviceFilesNotice } from "../../components/library/OtherDeviceFilesNotice";
import { useAuth } from "../../components/auth/AuthProvider";
import { useProductSurfaces } from "../../hooks/useProductSurfaces";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import { useTranslations } from "next-intl";
import DesktopSettingsPanel from "../../components/settings/DesktopSettingsPanel";
import LanguageSettingsPanel from "../../components/settings/LanguageSettingsPanel";
import { desktopHas } from "../../lib/desktopApp";
import type { Translator } from "../../i18n/translator";
import { activeLocale } from "../../i18n/format";

type SettingsSectionId = "library" | "artist" | "taste" | "dj" | "assistants" | "privacy" | "community" | "cohorts" | "usage" | "get-paid" | "notifications" | "sign-in" | "email" | "language" | "desktop" | "tips" | "troubleshooting";

const subscribeNever = () => () => {};
const hasDesktopSettings = () => desktopHas("now-playing");

const SETTINGS_SECTIONS: Array<{
    id: SettingsSectionId;
    labelKey: Parameters<Translator<"Settings">>[0];
    eyebrowKey: Parameters<Translator<"Settings">>[0];
    descriptionKey: Parameters<Translator<"Settings">>[0];
}> = [
    {
        id: "library",
        labelKey: "section.library.label",
        eyebrowKey: "section.library.eyebrow",
        descriptionKey: "section.library.description",
    },
    {
        id: "taste",
        labelKey: "section.taste.label",
        eyebrowKey: "section.taste.eyebrow",
        descriptionKey: "section.taste.description",
    },
    {
        id: "dj",
        labelKey: "section.dj.label",
        eyebrowKey: "section.dj.eyebrow",
        descriptionKey: "section.dj.description",
    },
    {
        id: "assistants",
        labelKey: "section.assistants.label",
        eyebrowKey: "section.assistants.eyebrow",
        descriptionKey: "section.assistants.description",
    },
    {
        id: "privacy",
        labelKey: "section.privacy.label",
        eyebrowKey: "section.privacy.eyebrow",
        descriptionKey: "section.privacy.description",
    },
    {
        id: "artist",
        labelKey: "section.artist.label",
        eyebrowKey: "section.artist.eyebrow",
        descriptionKey: "section.artist.description",
    },
    {
        id: "community",
        labelKey: "section.community.label",
        eyebrowKey: "section.community.eyebrow",
        descriptionKey: "section.community.description",
    },
    {
        id: "cohorts",
        labelKey: "section.cohorts.label",
        eyebrowKey: "section.cohorts.eyebrow",
        descriptionKey: "section.cohorts.description",
    },
    {
        id: "usage",
        labelKey: "section.billing.label",
        eyebrowKey: "section.billing.eyebrow",
        descriptionKey: "section.billing.description",
    },
    {
        id: "get-paid",
        labelKey: "section.getPaid.label",
        eyebrowKey: "section.getPaid.eyebrow",
        descriptionKey: "section.getPaid.description",
    },
    {
        id: "notifications",
        labelKey: "section.notifications.label",
        eyebrowKey: "section.notifications.eyebrow",
        descriptionKey: "section.notifications.description",
    },
    {
        id: "sign-in",
        labelKey: "section.signIn.label",
        eyebrowKey: "section.signIn.eyebrow",
        descriptionKey: "section.signIn.description",
    },
    {
        id: "email",
        labelKey: "section.emailNotices.label",
        eyebrowKey: "section.emailNotices.eyebrow",
        descriptionKey: "section.emailNotices.description",
    },
    {
        // Shown from the Language messages, so it reads in the chosen language.
        id: "language",
        labelKey: "section.language.label",
        eyebrowKey: "section.language.eyebrow",
        descriptionKey: "section.language.description",
    },
    {
        // Only inside the desktop app; shown from the DesktopSettings messages.
        id: "desktop",
        labelKey: "section.desktop.label",
        eyebrowKey: "section.desktop.eyebrow",
        descriptionKey: "section.desktop.description",
    },
    {
        id: "tips",
        labelKey: "section.help.label",
        eyebrowKey: "section.help.eyebrow",
        descriptionKey: "section.help.description",
    },
    {
        id: "troubleshooting",
        labelKey: "section.troubleshooting.label",
        eyebrowKey: "section.troubleshooting.eyebrow",
        descriptionKey: "section.troubleshooting.description",
    },
];

export default function SettingsPage() {
    const t = useTranslations("Settings");
    const { addToast } = useToast();
    const { surfaces } = useProductSurfaces();
    const { token, disconnect } = useAuth();
    const [activeSection, setActiveSection] = useState<SettingsSectionId>("library");
    const tLanguage = useTranslations("Language");
    const tDesktop = useTranslations("DesktopSettings");
    // Read after hydration: the server can't know which app is asking.
    const inDesktopApp = useSyncExternalStore(subscribeNever, hasDesktopSettings, () => false);
    /** Sections whose menu entry is translated. */
    const translated: Partial<Record<SettingsSectionId, typeof tLanguage>> = { language: tLanguage, desktop: tDesktop };
    const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

    // Deep link: /settings?section=dj (the AI DJ preferences moved here from /agent).
    useEffect(() => {
        const requested = new URLSearchParams(window.location.search).get("section");
        const match = SETTINGS_SECTIONS.find((section) => section.id === requested);
        if (match) setActiveSection(match.id);
    }, []);

    const handleResetLocalSession = () => {
        resetLocalAppState();
        try {
            disconnect();
        } catch {
            // best-effort; the storage clear is what matters.
        }
        window.location.reload();
    };
    const [settings, setSettings] = useState<LibrarySettings | null>(null);
    const [sourceNames, setSourceNames] = useState<string[]>([]);
    const [scanning, setScanning] = useState(false);
    const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
    const [scanSourceIndex, setScanSourceIndex] = useState<number>(0);
    const [scanSourceTotal, setScanSourceTotal] = useState<number>(0);
    const [isSupported, setIsSupported] = useState(true);
    const [otherDeviceFolders, setOtherDeviceFolders] = useState<OtherDeviceFolder[]>([]);

    const loadState = async () => {
        const [s, handles, tracks] = await Promise.all([
            getSettings(),
            getLibrarySourceHandles(),
            listTracks().catch(() => []),
        ]);
        setSettings(s);
        setOtherDeviceFolders(summarizeOtherDeviceFolders(tracks));
        // Drive list from actual handles so it stays in sync after add/remove
        setSourceNames(handles.map((h) => h.name));
    };

    useEffect(() => {
        (async () => {
            setIsSupported(isFileSystemAccessSupported());
            await loadState();
        })();
    }, []);

    const handleAddFolder = async () => {
        try {
            const handle = await window.showDirectoryPicker({ mode: "read" });
            const added = await addLibrarySourceHandle(handle);
            if (!added) {
                addToast({
                    type: "warning",
                    title: t("folderExists.title"),
                    message: t("folderExists.message"),
                });
                return;
            }
            await loadState();
            void recordProductAnalytics(token, "settings.updated", {
                source: "settings",
                subjectType: "library_settings",
                payload: {
                    surface: "library",
                    setting: "library_source_added",
                    sourceCount: sourceNames.length + 1,
                },
            });
            addToast({
                type: "success",
                title: t("folderAdded.title"),
                message: t("folderAdded.message", { name: handle.name }),
            });
        } catch (error) {
            if ((error as Error).name !== "AbortError") {
                addToast({
                    type: "error",
                    title: t("folderFailed.title"),
                    message: t("folderFailed.message"),
                });
            }
        }
    };

    const handleRemoveFolder = async (index: number) => {
        await removeLibrarySourceHandle(index);
        await loadState();
        void recordProductAnalytics(token, "settings.updated", {
            source: "settings",
            subjectType: "library_settings",
            payload: {
                surface: "library",
                setting: "library_source_removed",
                sourceCount: Math.max(0, sourceNames.length - 1),
            },
        });
        addToast({
            type: "info",
            title: t("sourceRemoved.title"),
            message: t("sourceRemoved.message"),
        });
    };

    const handleClearAll = async () => {
        try {
            await clearLibrary();
            await clearLibrarySourceHandles();
            await loadState();
        } catch {
            addToast({ type: "error", title: t("clearFailed.title"), message: t("clearFailed.message") });
            return;
        }
        void recordProductAnalytics(token, "settings.updated", {
            source: "settings",
            subjectType: "library_settings",
            payload: {
                surface: "library",
                setting: "library_sources_cleared",
                sourceCount: 0,
            },
        });
        addToast({
            type: "info",
            title: t("cleared.title"),
            message: t("cleared.message"),
        });
    };

    const handleRescanAll = async () => {
        const handles = await getUniqueLibrarySourceHandles();
        if (handles.length === 0) return;

        setScanning(true);
        setScanProgress(null);
        setScanSourceTotal(handles.length);

        let totalAdded = 0;
        let totalSkipped = 0;

        try {
            for (let i = 0; i < handles.length; i++) {
                setScanSourceIndex(i + 1);
                const handle = handles[i]!;
                const hasPermission = await requestPermission(handle);
                if (!hasPermission) {
                    addToast({
                        type: "error",
                        title: t("denied.title"),
                        message: t("denied.messageNamed", { name: handle.name }),
                    });
                    continue;
                }
                const result = await scanAndIndex(handle, setScanProgress);
                totalAdded += result.added;
                totalSkipped += result.skipped;
            }
            await updateSettings({ lastScanTime: new Date().toISOString() });
            await loadState();
            addToast({
                type: "success",
                title: t("scanDone.title"),
                message: t("scanDone.message", { totalAdded, totalSkipped }),
            });
        } catch (error) {
            addToast({
                type: "error",
                title: t("scanFailed"),
                message: (error as Error).message,
            });
        } finally {
            setScanning(false);
            setScanProgress(null);
        }
    };

    const handleRescanOne = async (index: number) => {
        const handles = await getLibrarySourceHandles();
        const handle = handles[index];
        if (!handle) return;

        const hasPermission = await requestPermission(handle);
        if (!hasPermission) {
            addToast({
                type: "error",
                title: t("denied.title"),
                message: t("denied.message"),
            });
            return;
        }

        setScanning(true);
        setScanProgress(null);
        setScanSourceIndex(1);
        setScanSourceTotal(1);

        try {
            const result = await scanAndIndex(handle, setScanProgress);
            await updateSettings({ lastScanTime: new Date().toISOString() });
            await loadState();
            addToast({
                type: "success",
                title: t("scanDone.title"),
                message: t("scanDone.message", { totalAdded: result.added, totalSkipped: result.skipped }),
            });
        } catch (error) {
            addToast({
                type: "error",
                title: t("scanFailed"),
                message: (error as Error).message,
            });
        } finally {
            setScanning(false);
            setScanProgress(null);
        }
    };

    const handleToggleAutoScan = async () => {
        if (!settings) return;
        const updated = await updateSettings({ autoScanOnLoad: !settings.autoScanOnLoad });
        setSettings(updated);
        void recordProductAnalytics(token, "settings.updated", {
            source: "settings",
            subjectType: "library_settings",
            payload: {
                surface: "library",
                setting: "autoScanOnLoad",
                enabled: updated.autoScanOnLoad,
            },
        });
    };

    const handleToggleOtherDeviceTracks = async () => {
        if (!settings) return;
        const updated = await updateSettings({ showUnreachableFiles: !settings.showUnreachableFiles });
        setSettings(updated);
    };

    const hasSources = sourceNames.length > 0;

    return (
        <AuthGate title={t("signIn")}>
            <main className="settings-workspace">
                <header className="settings-hero">
                    <div>
                        <span className="settings-kicker">{t("kicker")}</span>
                        <h1>{t("title")}</h1>
                        <p>
                            {t("lead")}
                        </p>
                    </div>
                    <div className="settings-hero-metrics" aria-label={t("summary")}>
                        <div>
                            <strong>{sourceNames.length}</strong>
                            <span>{t("sources")}</span>
                        </div>
                        <div>
                            <strong>{settings?.autoScanOnLoad ?? true ? t("on") : t("off")}</strong>
                            <span>{t("autoScan")}</span>
                        </div>
                    </div>
                </header>

                <div className="settings-layout">
                    <nav className="settings-nav" aria-label={t("sections")}>
                        {SETTINGS_SECTIONS.filter((section) => section.id !== "desktop" || inDesktopApp).map((section) => (
                            <button
                                key={section.id}
                                type="button"
                                className={activeSection === section.id ? "active" : ""}
                                onClick={() => setActiveSection(section.id)}
                            >
                                <span>{translated[section.id]?.("sectionEyebrow") ?? t(section.eyebrowKey)}</span>
                                <strong>{translated[section.id]?.("sectionLabel") ?? t(section.labelKey)}</strong>
                                <small>{translated[section.id]?.("sectionDescription") ?? t(section.descriptionKey)}</small>
                            </button>
                        ))}
                    </nav>

                    <section className="settings-panel" aria-live="polite">
                        {activeSection !== "email" ? (
                            <EmailPromptCard context="settings" onNavigate={() => setActiveSection("email")} />
                        ) : null}
                        {activeSection === "library" && !isSupported ? (
                            // Only local folders need the File System Access API;
                            // every other section works in any browser.
                            <div className="settings-section">
                                <div className="settings-unsupported">
                                    <strong>{t("noFolders")}</strong>
                                    <p>
                                        {t("noFoldersHint", { isDesktopApp: (surfaces.desktopApp) ? "yes" : "no" })}{surfaces.personalUploads ? ` ${t("noFoldersUpload")}` : ""}
                                    </p>
                                </div>
                            </div>
                        ) : null}

                        {activeSection === "library" && isSupported ? (
                            <div className="settings-section">
                                <div className="settings-section-header">
                                    <div>
                                        <span className="settings-kicker">{t("section.library.eyebrow")}</span>
                                        <h2 className="settings-section-title">{t("section.library.label")}</h2>
                                        <p className="settings-copy">
                                            {t("library.lead")}
                                        </p>
                                        <p className="settings-copy">
                                            {t("library.privacy")}
                                        </p>
                                    </div>
                                    <Button variant="primary" onClick={handleAddFolder} disabled={scanning}>
                                        {t("library.addFolder")}
                                    </Button>
                                </div>

                                <OtherDeviceFilesNotice
                                    folders={otherDeviceFolders}
                                    showing={settings?.showUnreachableFiles ?? false}
                                    showToggle={false}
                                    onLinked={loadState}
                                />

                                <div className="settings-library-grid">
                                    <div className="settings-source">
                                        <div className="settings-subheader">
                                            <h3>{t("sources")}</h3>
                                            {settings?.lastScanTime && hasSources ? (
                                                <span>{t("library.lastScanned", { value: new Date(settings.lastScanTime).toLocaleString(activeLocale()) })}</span>
                                            ) : null}
                                        </div>

                                        {hasSources ? (
                                            <ul className="settings-source-list">
                                                {sourceNames.map((name, index) => (
                                                    <li key={`${index}-${name}`} className="settings-source-item">
                                                        <div className="settings-source-info">
                                                            <div className="settings-source-path" title={name}>{name}</div>
                                                        </div>
                                                        <div className="settings-source-item-actions">
                                                            <Button
                                                                variant="ghost"
                                                                onClick={() => handleRescanOne(index)}
                                                                disabled={scanning}
                                                            >
                                                                {t("library.rescan")}
                                                            </Button>
                                                            <Button
                                                                variant="ghost"
                                                                onClick={() => handleRemoveFolder(index)}
                                                                disabled={scanning}
                                                            >
                                                                {t("library.remove")}
                                                            </Button>
                                                        </div>
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : (
                                            <div className="settings-source-empty">
                                                <strong>{t("library.none")}</strong>
                                                <span>{t("library.noneHint")}</span>
                                            </div>
                                        )}

                                        {hasSources ? (
                                            <div className="settings-source-actions">
                                                <Button variant="ghost" onClick={handleRescanAll} disabled={scanning}>
                                                    {scanning ? t("library.scanning") : t("library.rescanAll")}
                                                </Button>
                                                <Button variant="ghost" onClick={handleClearAll} disabled={scanning}>
                                                    {t("library.clearAll")}
                                                </Button>
                                            </div>
                                        ) : null}
                                    </div>

                                    <aside className="settings-compact-panel">
                                        <h3>{t("library.scanBehavior")}</h3>
                                        <label className="settings-toggle">
                                            <input
                                                type="checkbox"
                                                checked={settings?.autoScanOnLoad ?? true}
                                                onChange={handleToggleAutoScan}
                                            />
                                            <span>
                                                <strong>{t("library.autoScan")}</strong>
                                                <small>{t("library.autoScanHint")}</small>
                                            </span>
                                        </label>
                                        <label className="settings-toggle">
                                            <input
                                                type="checkbox"
                                                checked={settings?.showUnreachableFiles ?? false}
                                                onChange={handleToggleOtherDeviceTracks}
                                            />
                                            <span>
                                                <strong>{t("library.showMissing")}</strong>
                                                <small>{t("library.showMissingHint")}</small>
                                            </span>
                                        </label>
                                    </aside>
                                </div>

                                {scanning && scanProgress && (
                                    <div className="settings-scan-progress">
                                        {scanSourceTotal > 1 && (
                                            <p>
                                                {t("library.sourceOf", { scanSourceIndex, scanSourceTotal })}
                                            </p>
                                        )}
                                        <p>
                                            {scanProgress.phase === "scanning"
                                                ? t("library.searching")
                                                : t("library.indexing", { filesIndexed: scanProgress.filesIndexed, filesFound: scanProgress.filesFound })}
                                        </p>
                                        {scanProgress.currentFile && (
                                            <p className="settings-scan-file">{scanProgress.currentFile}</p>
                                        )}
                                        <div className="import-progress-bar">
                                            <div
                                                className="import-progress-fill"
                                                style={{
                                                    width:
                                                        scanProgress.phase === "scanning"
                                                            ? "30%"
                                                            : scanProgress.filesFound > 0
                                                                ? `${(scanProgress.filesIndexed / scanProgress.filesFound) * 100}%`
                                                                : "0%",
                                                }}
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : null}

                        {activeSection === "taste" ? (
                            <TasteMemorySettingsPanel token={token} addToast={addToast} />
                        ) : null}

                        {activeSection === "dj" ? <AgentDjSettingsPanel /> : null}

                        {activeSection === "assistants" ? (
                            <ConnectedAssistantsPanel token={token} addToast={addToast} />
                        ) : null}

                        {activeSection === "privacy" ? (
                            <>
                                <AnalyticsConsentSettingsPanel token={token} addToast={addToast} />
                                <DataExportPanel token={token} addToast={addToast} />
                                <AccountClosurePanel token={token} addToast={addToast} />
                            </>
                        ) : null}

                        {activeSection === "artist" ? (
                            <>
                                <ArtistParticipationSettingsPanel token={token} />
                                <FoundingArtistInvitationsPanel token={token} />
                            </>
                        ) : null}

                        {activeSection === "community" ? (
                            <CommunityProfileSettingsPanel token={token} addToast={addToast} />
                        ) : null}

                        {activeSection === "cohorts" ? (
                            <div className="settings-section">
                                <div className="settings-section-header">
                                    <div>
                                        <span className="settings-kicker">{t("section.cohorts.eyebrow")}</span>
                                        <h2 className="settings-section-title">{t("section.cohorts.label")}</h2>
                                        <p className="settings-copy">
                                            {t("cohorts.lead")}
                                        </p>
                                    </div>
                                </div>
                                {surfaces.community ? (
                                <Link href="/community" className="settings-pointer-card">
                                    <div>
                                        <strong>{t("cohorts.open")}</strong>
                                        <span>{t("cohorts.openHint")}</span>
                                    </div>
                                    <span className="settings-pointer-card__arrow" aria-hidden="true">→</span>
                                </Link>
                                ) : null}
                            </div>
                        ) : null}

                        {activeSection === "usage" ? (
                            <UsageBillingPanel token={token} addToast={addToast} />
                        ) : null}

                        {activeSection === "get-paid" ? (
                            <div className="settings-section">
                                <div className="settings-section-header">
                                    <div>
                                        <span className="settings-kicker">{t("section.getPaid.eyebrow")}</span>
                                        <h2 className="settings-section-title">{t("section.getPaid.label")}</h2>
                                        <p className="settings-copy">
                                            {t("getPaidLead")}
                                        </p>
                                    </div>
                                </div>
                                <GetPaidPanel token={token} />
                                <ArtistPayoutPanel token={token} />
                            </div>
                        ) : null}

                        {activeSection === "notifications" ? (
                            <div className="settings-section">
                                <div className="settings-section-header">
                                    <div>
                                        <span className="settings-kicker">{t("section.notifications.eyebrow")}</span>
                                        <h2 className="settings-section-title">{t("section.notifications.label")}</h2>
                                        <p className="settings-copy">
                                            {t("notificationsLead")}
                                        </p>
                                    </div>
                                </div>
                                <NotificationPreferences />
                            </div>
                        ) : null}

                        {activeSection === "sign-in" ? (
                            <div className="settings-section">
                                <div className="settings-section-header">
                                    <div>
                                        <span className="settings-kicker">{t("section.signIn.eyebrow")}</span>
                                        <h2 className="settings-section-title">{t("section.signIn.label")}</h2>
                                        <p className="settings-copy">
                                            {t("signInLead")}
                                        </p>
                                    </div>
                                </div>
                                <SignInMethodsPanel token={token} onOpenEmail={() => setActiveSection("email")} />
                            </div>
                        ) : null}

                        {activeSection === "email" ? (
                            <div className="settings-section">
                                <div className="settings-section-header">
                                    <div>
                                        <span className="settings-kicker">{t("section.emailNotices.eyebrow")}</span>
                                        <h2 className="settings-section-title">{t("section.emailNotices.label")}</h2>
                                        <p className="settings-copy">
                                            {t("emailLead")}
                                        </p>
                                    </div>
                                </div>
                                <EmailNoticesPanel token={token} addToast={addToast} />
                            </div>
                        ) : null}

                        {activeSection === "language" ? (
                            <div className="settings-section">
                                <div className="settings-section-header">
                                    <div>
                                        <span className="settings-kicker">{tLanguage("sectionEyebrow")}</span>
                                        <h2 className="settings-section-title">{tLanguage("sectionLabel")}</h2>
                                        <p className="settings-copy">{tLanguage("intro")}</p>
                                    </div>
                                </div>
                                <LanguageSettingsPanel />
                            </div>
                        ) : null}

                        {activeSection === "desktop" && inDesktopApp ? (
                            <div className="settings-section">
                                <div className="settings-section-header">
                                    <div>
                                        <span className="settings-kicker">{tDesktop("sectionEyebrow")}</span>
                                        <h2 className="settings-section-title">{tDesktop("sectionLabel")}</h2>
                                    </div>
                                </div>
                                <DesktopSettingsPanel />
                            </div>
                        ) : null}

                        {activeSection === "tips" ? (
                            <div className="settings-section">
                                <div className="settings-section-header">
                                    <div>
                                        <span className="settings-kicker">{t("section.help.eyebrow")}</span>
                                        <h2 className="settings-section-title">{t("section.help.label")}</h2>
                                        <p className="settings-copy">
                                            {t("helpLead")}
                                        </p>
                                    </div>
                                </div>
                                <FeatureTipsSettingsPanel />
                                <FeedbackPromptToggle />
                            </div>
                        ) : null}

                        {activeSection === "troubleshooting" ? (
                            <div className="settings-section">
                                <div className="settings-section-header">
                                    <div>
                                        <span className="settings-kicker">{t("section.troubleshooting.eyebrow")}</span>
                                        <h2 className="settings-section-title">{t("section.troubleshooting.label")}</h2>
                                        <p className="settings-copy">
                                            {t("troubleshooting.lead")}
                                        </p>
                                    </div>
                                </div>
                                <div className="settings-source">
                                    <Button
                                        variant="ghost"
                                        onClick={() => setResetConfirmOpen(true)}
                                    >
                                        {t("troubleshooting.reset")}
                                    </Button>
                                </div>
                                <Link href="/support" className="settings-pointer-card">
                                    <div>
                                        <strong>{t("troubleshooting.contact")}</strong>
                                        <span>{t("troubleshooting.contactHint")}</span>
                                    </div>
                                    <span className="settings-pointer-card__arrow" aria-hidden="true">→</span>
                                </Link>
                            </div>
                        ) : null}
                    </section>
                </div>
            </main>
            <SessionResetDialog
                isOpen={resetConfirmOpen}
                onReset={handleResetLocalSession}
                onDismiss={() => setResetConfirmOpen(false)}
            />
        </AuthGate>
    );
}
