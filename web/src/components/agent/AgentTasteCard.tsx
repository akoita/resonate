"use client";

import { useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import type { AgentConfig } from "../../lib/api";

export const PRESET_VIBES = [
    "Deep House", "Lo-fi", "Focus", "Ambient", "Jazz", "Electronic",
    "Hip Hop", "Classical", "R&B", "Soul", "Trap", "Drill",
    "Afrobeats", "Reggaeton", "Techno", "Indie", "Pop", "Rock",
];

type Props = {
    config: AgentConfig;
    onUpdateVibes?: (vibes: string[]) => Promise<void>;
    onMintIdentity?: () => Promise<void>;
    onAttestReputation?: () => Promise<void>;
};

export default function AgentTasteCard({ config, onUpdateVibes, onMintIdentity, onAttestReputation }: Props) {
    const t = useTranslations("DjSetup");
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState<string[]>(config.vibes);
    const [saving, setSaving] = useState(false);
    const [customInput, setCustomInput] = useState("");
    const [mintingIdentity, setMintingIdentity] = useState(false);
    const [attestingReputation, setAttestingReputation] = useState(false);

    const toggleVibe = (vibe: string) => {
        setDraft((prev) =>
            prev.includes(vibe) ? prev.filter((v) => v !== vibe) : [...prev, vibe]
        );
    };

    const addCustomGenre = () => {
        const genre = customInput.trim();
        if (genre && !draft.includes(genre)) {
            setDraft((prev) => [...prev, genre]);
        }
        setCustomInput("");
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
            e.preventDefault();
            addCustomGenre();
        }
    };

    const handleEdit = () => {
        setDraft([...config.vibes]);
        setCustomInput("");
        setEditing(true);
    };

    const handleCancel = () => {
        setEditing(false);
    };

    const handleSave = async () => {
        if (draft.length === 0 || !onUpdateVibes) return;
        setSaving(true);
        try {
            await onUpdateVibes(draft);
            setEditing(false);
        } finally {
            setSaving(false);
        }
    };

    // Custom vibes that aren't in the preset list
    const customVibes = draft.filter((v) => !PRESET_VIBES.includes(v));
    const learnedTaste = config.learnedTasteProfile;
    const reputation = config.reputationSnapshot;
    const score = Math.max(0, Math.min(100, config.tasteScore ?? learnedTaste?.score ?? config.reputationScore ?? reputation?.score ?? 0));
    const tier = learnedTaste?.tier ?? reputation?.tier ?? t("taste.new");
    const exploredGenres = learnedTaste?.genresExplored?.length
        ? learnedTaste.genresExplored
        : (reputation?.genresExplored?.length ? reputation.genresExplored : config.vibes);
    const signalCount = learnedTaste?.signals ?? 0;
    const acceptanceRate = Math.round((learnedTaste?.acceptanceRate ?? reputation?.acceptanceRate ?? 0) * 100);
    const credentialAvailable = Boolean(config.identityCredential);
    // ADR-TE-6: ERC-8004 identity and reputation are frozen; only surface them when the backend flag is on.
    const showIdentity = config.erc8004Enabled === true;

    const handleCredentialExport = async () => {
        if (!config.identityCredential) return;
        const blob = new Blob([JSON.stringify(config.identityCredential, null, 2)], {
            type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${config.id}-identity-credential.json`;
        link.click();
        URL.revokeObjectURL(url);
    };

    const handleMintIdentity = async () => {
        if (!onMintIdentity) return;
        setMintingIdentity(true);
        try {
            await onMintIdentity();
        } finally {
            setMintingIdentity(false);
        }
    };

    const handleAttestReputation = async () => {
        if (!onAttestReputation) return;
        setAttestingReputation(true);
        try {
            await onAttestReputation();
        } finally {
            setAttestingReputation(false);
        }
    };

    return (
        <div className="aid-card aid-card--taste">
            <div className="aid-card-header">
                <div className="aid-card-title-row">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                    </svg>
                    <span className="aid-card-title">{t("taste.title")}</span>
                </div>
            </div>

            <div className="aid-taste-grid" style={{ gridTemplateColumns: "1.3fr 1fr" }}>
                {/* ── Main column: Vibes + Stem Types ── */}
                <div className="aid-taste-col">
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <div className="aid-taste-col-header">
                            <span className="aid-taste-lbl">{t("taste.selected")}</span>
                            {onUpdateVibes && !editing && (
                                <button className="aid-ghost-btn" onClick={handleEdit}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                                        <path d="m15 5 4 4" />
                                    </svg>
                                    {t("taste.edit")}
                                </button>
                            )}
                        </div>

                        {editing ? (
                            <>
                                <div className="aid-vibes-grid">
                                    {PRESET_VIBES.map((vibe) => (
                                        <button
                                            key={vibe}
                                            className={`aid-vibe-chip ${draft.includes(vibe) ? "aid-vibe-chip--active" : ""}`}
                                            onClick={() => toggleVibe(vibe)}
                                        >
                                            {vibe}
                                        </button>
                                    ))}
                                    {/* Show custom vibes as removable chips */}
                                    {customVibes.map((vibe) => (
                                        <button
                                            key={vibe}
                                            className="aid-vibe-chip aid-vibe-chip--active aid-vibe-chip--custom"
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
                                        placeholder={t("customPlaceholder")}
                                        value={customInput}
                                        onChange={(e) => setCustomInput(e.target.value)}
                                        onKeyDown={handleKeyDown}
                                    />
                                    <button
                                        className="aid-ghost-btn"
                                        onClick={addCustomGenre}
                                        disabled={!customInput.trim()}
                                    >
                                        {t("add")}
                                    </button>
                                </div>
                                <div className="aid-edit-actions">
                                    <button className="aid-ghost-btn" onClick={handleCancel}>
                                        {t("cancel")}
                                    </button>
                                    <button
                                        className="aid-primary-btn"
                                        onClick={handleSave}
                                        disabled={saving || draft.length === 0}
                                    >
                                        {saving ? t("saving") : t("taste.save")}
                                    </button>
                                </div>
                            </>
                        ) : (
                            <div className="aid-vibes-row">
                                {config.vibes.map((vibe) => (
                                    <span key={vibe} className="aid-vibe-chip aid-vibe-chip--active">{vibe}</span>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                {/* ── Side column: Score + Genres + Identity ── */}
                <div className="aid-taste-col">
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <span className="aid-taste-lbl">{t("taste.score")}</span>
                        <div className="aid-score-bar-wrap">
                            <div className="aid-score-bar-track">
                                <div className="aid-score-bar-fill" style={{ width: `${score}%` }} />
                            </div>
                            <span className="aid-score-val">{score}</span>
                        </div>
                        <div className="aid-score-pills">
                            <span className="aid-tier-pill">{tier}</span>
                            {showIdentity && <span className="aid-tier-pill">{config.identityStatus}</span>}
                        </div>
                        <p className="aid-taste-hint">
                            {learnedTaste
                                ? t("taste.signals", { signalCount, acceptanceRate })
                                : reputation
                                    ? t("taste.curated", { tracksCurated: reputation.tracksCurated, sessions: reputation.sessions })
                                    : t("taste.start")}
                        </p>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <span className="aid-taste-lbl">{t("taste.explored")}</span>
                        <div className="aid-genre-tags">
                            {exploredGenres.map((genre) => (
                                <span key={genre} className="aid-genre-tag">{genre}</span>
                            ))}
                        </div>
                        {learnedTaste?.favoredGenres?.length ? (
                            <p className="aid-taste-hint">
                                {t("taste.favors", { favoredGenres: learnedTaste.favoredGenres.slice(0, 3).join(", ") })}
                            </p>
                        ) : null}
                    </div>

                    {showIdentity && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                            <div className="aid-taste-col-header">
                                <span className="aid-taste-lbl">{t("taste.identity")}</span>
                                <button
                                    className="aid-ghost-btn"
                                    onClick={handleCredentialExport}
                                    disabled={!credentialAvailable}
                                >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                        <polyline points="7 10 12 15 17 10" />
                                        <line x1="12" x2="12" y1="15" y2="3" />
                                    </svg>
                                    VC
                                </button>
                            </div>
                            <p className="aid-taste-hint">
                                {config.identityTokenId
                                    ? t("taste.token", { identityTokenId: config.identityTokenId })
                                    : t("taste.localIdentity")}
                            </p>
                            <div className="aid-identity-actions">
                                <button
                                    className="aid-ghost-btn"
                                    onClick={handleMintIdentity}
                                    disabled={!onMintIdentity || mintingIdentity || config.identityStatus === "minted" || config.identityStatus === "attested"}
                                >
                                    {mintingIdentity ? t("taste.minting") : t("taste.mint")}
                                </button>
                                <button
                                    className="aid-ghost-btn"
                                    onClick={handleAttestReputation}
                                    disabled={!onAttestReputation || attestingReputation || !config.identityTokenId}
                                >
                                    {attestingReputation ? t("taste.attesting") : t("taste.attest")}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
