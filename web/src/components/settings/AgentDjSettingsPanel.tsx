"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { useAgentConfig } from "../../hooks/useAgentConfig";
import { useToast } from "../ui/Toast";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import { useAuth } from "../auth/AuthProvider";
import AgentSetupWizard from "../agent/AgentSetupWizard";
import { PRESET_VIBES } from "../agent/AgentTasteCard";
import type { AgentConfig } from "../../lib/api";
import { readDjIntrosEnabled, recordDjIntroAnalytics, writeDjIntrosEnabled } from "../../lib/djIntros";
import type { Translator } from "../../i18n/translator";

const MAX_NAME_LENGTH = 40;

/** The three taste inputs a listener can mistake for each other (#2239). */
export const DJ_TASTE_GUIDE: ReadonlyArray<{ nameKey: Parameters<Translator<"DjSettings">>[0]; whatKey: Parameters<Translator<"DjSettings">>[0]; whenKey: Parameters<Translator<"DjSettings">>[0] }> = [
    {
        nameKey: "guide.vibes.name",
        whatKey: "guide.vibes.what",
        whenKey: "guide.vibes.when",
    },
    {
        nameKey: "guide.taste.name",
        whatKey: "guide.taste.what",
        whenKey: "guide.taste.when",
    },
    {
        nameKey: "guide.mix.name",
        whatKey: "guide.mix.what",
        whenKey: "guide.mix.when",
    },
];

const GUIDE_CELL_STYLE = { whiteSpace: "normal", verticalAlign: "top" } as const;

/** One short table: how saved vibes, Taste memory and My Mix differ. */
export function DjTasteGuide() {
    const t = useTranslations("DjSettings");
    return (
        <div className="usage-history-scroll" data-testid="dj-taste-guide" style={{ marginTop: 16 }}>
            <table className="usage-history-table">
                <caption className="visually-hidden">{t("guide.title")}</caption>
                <thead>
                    <tr>
                        <th scope="col">{t("guide.setting")}</th>
                        <th scope="col">{t("guide.whatIs")}</th>
                        <th scope="col">{t("guide.whatDoes")}</th>
                    </tr>
                </thead>
                <tbody>
                    {DJ_TASTE_GUIDE.map((row) => (
                        <tr key={row.nameKey}>
                            <th scope="row" style={GUIDE_CELL_STYLE}>{t(row.nameKey)}</th>
                            <td style={GUIDE_CELL_STYLE}>{t(row.whatKey)}</td>
                            <td style={GUIDE_CELL_STYLE}>{t(row.whenKey)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/**
 * "Play artist intros" (#2796): on by default, kept on this device. Read after
 * mount so the server render and the first client render match.
 */
export function DjArtistIntrosSetting() {
    const t = useTranslations("DjSettings");
    const [enabled, setEnabled] = useState(true);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR hydration guard: the setting lives in browser storage
    useEffect(() => setEnabled(readDjIntrosEnabled()), []);
    return (
        <label className="settings-toggle" style={{ marginTop: 16 }}>
            <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => {
                    setEnabled(event.target.checked);
                    writeDjIntrosEnabled(event.target.checked);
                    recordDjIntroAnalytics(event.target.checked ? "turned_on" : "turned_off");
                }}
            />
            <span>
                <strong>{t("intros")}</strong>
                <small>
                    {t("introsHint")}
                </small>
            </span>
        </label>
    );
}

type ToastFn = (toast: { type: "success" | "error" | "info" | "warning"; title: string; message: string }) => void;

/** True when the draft differs from the stored DJ and is valid to save. */
export function canSaveDjPreferences(
    config: Pick<AgentConfig, "name" | "vibes"> | null,
    draft: { name: string; vibes: string[] },
): boolean {
    if (!config) return false;
    const name = draft.name.trim();
    // Vibes can't be emptied, but a DJ that never had any can still be named (#3028).
    if (name.length === 0 || (draft.vibes.length === 0 && config.vibes.length > 0)) return false;
    return (
        name !== config.name ||
        draft.vibes.length !== config.vibes.length ||
        draft.vibes.some((vibe) => !config.vibes.includes(vibe))
    );
}

/** Persist the DJ's name and vibes, toasting the outcome. Resolves true on success. */
export async function saveDjPreferences(args: {
    draft: { name: string; vibes: string[] };
    updateConfig: (input: { name?: string; vibes?: string[] }) => Promise<unknown>;
    addToast: ToastFn;
}, t: Translator<"DjSettings">): Promise<boolean> {
    try {
        await args.updateConfig({ name: args.draft.name.trim(), vibes: args.draft.vibes });
        args.addToast({ type: "success", title: t("saved.title"), message: t("saved.message") });
        return true;
    } catch (error) {
        args.addToast({
            type: "error",
            title: t("saveFailed.title"),
            message: error instanceof Error ? error.message : t("saveFailed.message"),
        });
        return false;
    }
}

/**
 * Settings → AI DJ: the DJ's name and the vibes its sessions start from.
 * Starting, stopping and following sessions lives on the AI DJ page
 * (#2746); this panel only holds preferences.
 */
export default function AgentDjSettingsPanel() {
    const t = useTranslations("DjSettings");
    const { token } = useAuth();
    const { config, isLoading, createConfig, updateConfig } = useAgentConfig();
    const { addToast } = useToast();
    const [wizardOpen, setWizardOpen] = useState(false);
    const [name, setName] = useState("");
    const [vibes, setVibes] = useState<string[]>([]);
    const [customInput, setCustomInput] = useState("");
    const [saving, setSaving] = useState(false);

    // Seed the form whenever the stored config changes (initial load, save).
    const savedName = config?.name;
    const savedVibes = config?.vibes;
    useEffect(() => {
        if (savedName === undefined || savedVibes === undefined) return;
        setName(savedName);
        setVibes([...savedVibes]);
    }, [savedName, savedVibes]);

    const handleWizardComplete = async (data: { name: string; vibes: string[]; monthlyCapUsd: number }) => {
        await createConfig(data);
        setWizardOpen(false);
        void recordProductAnalytics(token, "onboarding.completed", {
            source: "agent_setup",
            subjectType: "agent_config",
            payload: {
                flow: "agent",
                surface: "settings",
                vibeCount: data.vibes.length,
                walletEnabled: false,
                monthlyCapUsd: data.monthlyCapUsd,
            },
        });
        addToast({ type: "success", title: t("ready.title"), message: t("ready.message", { name: data.name }) });
    };

    const toggleVibe = (vibe: string) => {
        setVibes((prev) => (prev.includes(vibe) ? prev.filter((v) => v !== vibe) : [...prev, vibe]));
    };

    const addCustomGenre = () => {
        const genre = customInput.trim();
        if (genre && !vibes.includes(genre)) {
            setVibes((prev) => [...prev, genre]);
        }
        setCustomInput("");
    };

    const handleCustomKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
            e.preventDefault();
            addCustomGenre();
        }
    };

    const canSave = canSaveDjPreferences(config, { name, vibes }) && !saving;

    const handleSave = async () => {
        if (!canSave) return;
        setSaving(true);
        try {
            await saveDjPreferences({ draft: { name, vibes }, updateConfig, addToast }, t);
        } finally {
            setSaving(false);
        }
    };

    const customVibes = vibes.filter((v) => !PRESET_VIBES.includes(v));

    return (
        <div className="settings-section" data-testid="agent-dj-settings">
            <div className="settings-section-header">
                <div>
                    <span className="settings-kicker">{t("kicker")}</span>
                    <h2 className="settings-section-title">{t("title")}</h2>
                    <p className="settings-copy">
                        {t("lead")}
                    </p>
                </div>
            </div>

            <DjTasteGuide />

            <DjArtistIntrosSetting />

            {isLoading && !config ? (
                <p className="settings-copy">{t("loading")}</p>
            ) : !config ? (
                <div className="aid-empty">
                    <div className="aid-empty-icon">🤖</div>
                    <h2>{t("none")}</h2>
                    <p>{t("noneHint")}</p>
                    <button type="button" className="aid-primary-btn" onClick={() => setWizardOpen(true)}>
                        {t("setUp")}
                    </button>
                </div>
            ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 16 }}>
                    <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <span className="aid-taste-lbl">{t("name")}</span>
                        <input
                            className="aid-custom-input"
                            type="text"
                            aria-label={t("name")}
                            maxLength={MAX_NAME_LENGTH}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                        />
                    </label>

                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <span className="aid-taste-lbl">{t("vibes")}</span>
                        <div className="aid-vibes-grid">
                            {PRESET_VIBES.map((vibe) => (
                                <button
                                    key={vibe}
                                    type="button"
                                    className={`aid-vibe-chip ${vibes.includes(vibe) ? "aid-vibe-chip--active" : ""}`}
                                    aria-pressed={vibes.includes(vibe)}
                                    onClick={() => toggleVibe(vibe)}
                                >
                                    {vibe}
                                </button>
                            ))}
                            {customVibes.map((vibe) => (
                                <button
                                    key={vibe}
                                    type="button"
                                    className="aid-vibe-chip aid-vibe-chip--active aid-vibe-chip--custom"
                                    aria-pressed
                                    onClick={() => toggleVibe(vibe)}
                                    title={t("clickRemove")}
                                >
                                    {vibe} &times;
                                </button>
                            ))}
                        </div>
                        <div className="aid-custom-row">
                            <input
                                className="aid-custom-input"
                                type="text"
                                aria-label={t("addGenre")}
                                placeholder={t("addGenrePlaceholder")}
                                value={customInput}
                                onChange={(e) => setCustomInput(e.target.value)}
                                onKeyDown={handleCustomKeyDown}
                            />
                            <button type="button" className="aid-ghost-btn" onClick={addCustomGenre} disabled={!customInput.trim()}>
                                {t("add")}
                            </button>
                        </div>
                    </div>

                    <div className="aid-edit-actions">
                        <button type="button" className="aid-primary-btn" onClick={handleSave} disabled={!canSave}>
                            {saving ? t("saving") : t("save")}
                        </button>
                    </div>
                </div>
            )}

            {wizardOpen && <AgentSetupWizard onComplete={handleWizardComplete} onClose={() => setWizardOpen(false)} />}
        </div>
    );
}
