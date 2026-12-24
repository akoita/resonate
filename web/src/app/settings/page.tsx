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

type SettingsSectionId = "library" | "artist" | "taste" | "dj" | "assistants" | "privacy" | "community" | "cohorts" | "usage" | "get-paid" | "notifications" | "sign-in" | "email" | "language" | "desktop" | "tips" | "troubleshooting";

const subscribeNever = () => () => {};
const hasDesktopSettings = () => desktopHas("now-playing");

const SETTINGS_SECTIONS: Array<{
    id: SettingsSectionId;
    label: string;
    eyebrow: string;
    description: string;
}> = [
    {
        id: "library",
        label: "Library",
        eyebrow: "Local audio",
        description: "Folders, scan behavior, and indexed files.",
    },
    {
        id: "taste",
        label: "Taste Memory",
        eyebrow: "Recommendations",
        description: "Signals that guide discovery and AI DJ.",
    },
    {
        id: "dj",
        label: "AI DJ",
        eyebrow: "Listening sessions",
        description: "Your DJ's name and the vibes it starts from.",
    },
    {
        id: "assistants",
        label: "Connected assistants",
        eyebrow: "Outside assistants",
        description: "Assistants you allowed to use Resonate for you, and Disconnect.",
    },
    {
        id: "privacy",
        label: "Privacy",
        eyebrow: "Your data",
        description: "Whether we may measure how you use Resonate, getting a copy of your data, and deleting your account.",
    },
    {
        id: "artist",
        label: "Artist",
        eyebrow: "Remix Studio",
        description: "Catalog-level consent for remix access.",
    },
    {
        id: "community",
        label: "Community",
        eyebrow: "Public profile",
        description: "Visibility, profile identity, and social surfaces.",
    },
    {
        id: "cohorts",
        label: "Listener Cohorts",
        eyebrow: "Discovery",
        description: "Privacy-safe listener groups and shared signals.",
    },
    {
        id: "usage",
        label: "Usage & Billing",
        eyebrow: "Credits & limits",
        description: "Plan, generation credits, usage limits, spend by action, and history.",
    },
    {
        id: "get-paid",
        label: "Get paid",
        eyebrow: "Earnings",
        description: "The identity check our payment provider runs before you can earn money.",
    },
    {
        id: "notifications",
        label: "Notifications",
        eyebrow: "Alerts",
        description: "Disputes, marketplace, and realtime delivery.",
    },
    {
        id: "sign-in",
        label: "Sign-in methods",
        eyebrow: "Account access",
        description: "How you sign in, and what to keep safe.",
    },
    {
        id: "email",
        label: "Email notices",
        eyebrow: "Platform notices",
        description: "An optional address for notices from Resonate. Never marketing.",
    },
    {
        // Shown from the Language messages, so it reads in the chosen language.
        id: "language",
        label: "Language",
        eyebrow: "This browser",
        description: "The language Resonate uses here.",
    },
    {
        // Only inside the desktop app; shown from the DesktopSettings messages.
        id: "desktop",
        label: "Desktop app",
        eyebrow: "This computer",
        description: "How the app behaves on this computer.",
    },
    {
        id: "tips",
        label: "Help & tips",
        eyebrow: "Getting around",
        description: "Occasional tips about features that are easy to miss.",
    },
    {
        id: "troubleshooting",
        label: "Troubleshooting",
        eyebrow: "This browser",
        description: "Reset this browser's saved session, or contact support.",
    },
];

export default function SettingsPage() {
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
                    title: "Already added",
                    message: "This folder is already in your library sources.",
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
                title: "Folder Added",
                message: `"${handle.name}" added to library sources.`,
            });
        } catch (error) {
            if ((error as Error).name !== "AbortError") {
                addToast({
                    type: "error",
                    title: "Error",
                    message: "Failed to select folder.",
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
            title: "Source Removed",
            message: "Library source removed.",
        });
    };

    const handleClearAll = async () => {
        try {
            await clearLibrary();
            await clearLibrarySourceHandles();
            await loadState();
        } catch {
            addToast({ type: "error", title: "Could not finish clearing", message: "Reload to check your library, then try again." });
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
            title: "Cleared",
            message: "Local library sources and indexed local tracks have been removed. Music you play on all your devices stays.",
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
                        title: "Permission Denied",
                        message: `Please grant access to "${handle.name}".`,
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
                title: "Scan Complete",
                message: `Added ${totalAdded} new tracks. ${totalSkipped} skipped.`,
            });
        } catch (error) {
            addToast({
                type: "error",
                title: "Scan Failed",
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
                title: "Permission Denied",
                message: "Please grant access to the folder.",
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
                title: "Scan Complete",
                message: `Added ${result.added} new tracks. ${result.skipped} skipped.`,
            });
        } catch (error) {
            addToast({
                type: "error",
                title: "Scan Failed",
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
        <AuthGate title="Sign in to access settings.">
            <main className="settings-workspace">
                <header className="settings-hero">
                    <div>
                        <span className="settings-kicker">Account controls</span>
                        <h1>Settings</h1>
                        <p>
                            Manage the parts of Resonate that shape your local library, recommendations,
                            public community profile, and delivery preferences.
                        </p>
                    </div>
                    <div className="settings-hero-metrics" aria-label="Settings summary">
                        <div>
                            <strong>{sourceNames.length}</strong>
                            <span>Sources</span>
                        </div>
                        <div>
                            <strong>{settings?.autoScanOnLoad ?? true ? "On" : "Off"}</strong>
                            <span>Auto-scan</span>
                        </div>
                    </div>
                </header>

                <div className="settings-layout">
                    <nav className="settings-nav" aria-label="Settings sections">
                        {SETTINGS_SECTIONS.filter((section) => section.id !== "desktop" || inDesktopApp).map((section) => (
                            <button
                                key={section.id}
                                type="button"
                                className={activeSection === section.id ? "active" : ""}
                                onClick={() => setActiveSection(section.id)}
                            >
                                <span>{translated[section.id]?.("sectionEyebrow") ?? section.eyebrow}</span>
                                <strong>{translated[section.id]?.("sectionLabel") ?? section.label}</strong>
                                <small>{translated[section.id]?.("sectionDescription") ?? section.description}</small>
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
                                    <strong>This browser can&apos;t link folders on your computer.</strong>
                                    <p>
                                        Use Chrome, Edge{surfaces.desktopApp ? ", another Chromium-based browser, or the Resonate desktop app" : " or another Chromium-based browser"}{" "}
                                        to link a folder.{surfaces.personalUploads ? " In this browser, choose Add music in your Library to play your own songs." : ""}
                                    </p>
                                </div>
                            </div>
                        ) : null}

                        {activeSection === "library" && isSupported ? (
                            <div className="settings-section">
                                <div className="settings-section-header">
                                    <div>
                                        <span className="settings-kicker">Local audio</span>
                                        <h2 className="settings-section-title">Library</h2>
                                        <p className="settings-copy">
                                            Add local folders, rescan sources, and decide whether Resonate scans
                                            automatically when the app opens.
                                        </p>
                                        <p className="settings-copy">
                                            Your files stay on your devices. Resonate links to them and reads them
                                            when you press play; nothing is sent to Resonate unless you choose Play on
                                            all my devices. Your library list follows your account, so a file also plays
                                            on any device where you add the folder that holds it.
                                        </p>
                                    </div>
                                    <Button variant="primary" onClick={handleAddFolder} disabled={scanning}>
                                        Add Folder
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
                                            <h3>Sources</h3>
                                            {settings?.lastScanTime && hasSources ? (
                                                <span>Last scanned {new Date(settings.lastScanTime).toLocaleString()}</span>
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
                                                                Rescan
                                                            </Button>
                                                            <Button
                                                                variant="ghost"
                                                                onClick={() => handleRemoveFolder(index)}
                                                                disabled={scanning}
                                                            >
                                                                Remove
                                                            </Button>
                                                        </div>
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : (
                                            <div className="settings-source-empty">
                                                <strong>No library sources</strong>
                                                <span>Add a folder to index tracks for player and AI DJ sessions.</span>
                                            </div>
                                        )}

                                        {hasSources ? (
                                            <div className="settings-source-actions">
                                                <Button variant="ghost" onClick={handleRescanAll} disabled={scanning}>
                                                    {scanning ? "Scanning..." : "Rescan All"}
                                                </Button>
                                                <Button variant="ghost" onClick={handleClearAll} disabled={scanning}>
                                                    Clear All
                                                </Button>
                                            </div>
                                        ) : null}
                                    </div>

                                    <aside className="settings-compact-panel">
                                        <h3>Scan behavior</h3>
                                        <label className="settings-toggle">
                                            <input
                                                type="checkbox"
                                                checked={settings?.autoScanOnLoad ?? true}
                                                onChange={handleToggleAutoScan}
                                            />
                                            <span>
                                                <strong>Auto-scan on load</strong>
                                                <small>Look for new files when the app starts.</small>
                                            </span>
                                        </label>
                                        <label className="settings-toggle">
                                            <input
                                                type="checkbox"
                                                checked={settings?.showUnreachableFiles ?? false}
                                                onChange={handleToggleOtherDeviceTracks}
                                            />
                                            <span>
                                                <strong>Show files that are not on this device</strong>
                                                <small>Your files whose folder is not added here are hidden. Turn on to see them greyed out.</small>
                                            </span>
                                        </label>
                                    </aside>
                                </div>

                                {scanning && scanProgress && (
                                    <div className="settings-scan-progress">
                                        {scanSourceTotal > 1 && (
                                            <p>
                                                Source {scanSourceIndex} of {scanSourceTotal}
                                            </p>
                                        )}
                                        <p>
                                            {scanProgress.phase === "scanning"
                                                ? "Scanning for audio files..."
                                                : `Indexing: ${scanProgress.filesIndexed}/${scanProgress.filesFound}`}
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
                                        <span className="settings-kicker">Discovery</span>
                                        <h2 className="settings-section-title">Listener Cohorts</h2>
                                        <p className="settings-copy">
                                            Your cohorts and their conversations now live in Community — a participation
                                            surface, not a setting. Privacy and consent controls stay here under Community.
                                        </p>
                                    </div>
                                </div>
                                {surfaces.community ? (
                                <Link href="/community" className="settings-pointer-card">
                                    <div>
                                        <strong>Open Community</strong>
                                        <span>Browse your listener cohorts and pick up the conversation.</span>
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
                                        <span className="settings-kicker">Earnings</span>
                                        <h2 className="settings-section-title">Get paid</h2>
                                        <p className="settings-copy">
                                            Before anyone can earn money on Resonate, our payment provider checks who
                                            they are. Listeners who only listen never need this.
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
                                        <span className="settings-kicker">Alerts</span>
                                        <h2 className="settings-section-title">Notifications</h2>
                                        <p className="settings-copy">
                                            Choose which dispute and marketplace events you want to hear about.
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
                                        <span className="settings-kicker">Account access</span>
                                        <h2 className="settings-section-title">Sign-in methods</h2>
                                        <p className="settings-copy">
                                            What this account signs in with, when it was added and when it was last used.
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
                                        <span className="settings-kicker">Platform notices</span>
                                        <h2 className="settings-section-title">Email notices</h2>
                                        <p className="settings-copy">
                                            Get important notices from Resonate by email as well as in the app:
                                            changes to the terms, incidents, and decisions about your account.
                                            Entirely optional.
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
                                        <span className="settings-kicker">Getting around</span>
                                        <h2 className="settings-section-title">Help &amp; tips</h2>
                                        <p className="settings-copy">
                                            Tips are remembered in this browser only; Resonate never records which
                                            ones you saw. The full User Guide is always in Help.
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
                                        <span className="settings-kicker">This browser</span>
                                        <h2 className="settings-section-title">Troubleshooting</h2>
                                        <p className="settings-copy">
                                            If sign-in or data looks wrong after an update, reset this
                                            browser&apos;s saved session and start fresh. This only clears
                                            local data on this device — your passkey is never deleted and
                                            still controls any account it created, and nothing on-chain is
                                            affected.
                                        </p>
                                    </div>
                                </div>
                                <div className="settings-source">
                                    <Button
                                        variant="ghost"
                                        onClick={() => setResetConfirmOpen(true)}
                                    >
                                        Reset local session
                                    </Button>
                                </div>
                                <Link href="/support" className="settings-pointer-card">
                                    <div>
                                        <strong>Contact support</strong>
                                        <span>Still stuck? Send a message to the Resonate team and get an answer by email.</span>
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
