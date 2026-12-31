"use client";

import { useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";

const PRESET_VIBES = [
    "Deep House", "Lo-fi", "Focus", "Ambient", "Jazz", "Electronic",
    "Hip Hop", "Classical", "R&B", "Soul", "Trap", "Drill",
    "Afrobeats", "Reggaeton", "Techno", "Indie", "Pop", "Rock",
];

// The DJ is listening-only (ADR-TE-1), so setup no longer asks for a budget.
// The backend contract still requires a monthly cap, so the default is submitted.
const DEFAULT_MONTHLY_CAP_USD = 10;
const LAST_STEP = 1;

type WizardProps = {
    onComplete: (data: { name: string; vibes: string[]; monthlyCapUsd: number }) => Promise<void>;
    onClose: () => void;
};

export default function AgentSetupWizard({ onComplete, onClose }: WizardProps) {
    const t = useTranslations("DjSetup");
    const [step, setStep] = useState(0);
    const [name, setName] = useState("");
    const [selectedVibes, setSelectedVibes] = useState<string[]>(["Focus"]);
    const [submitting, setSubmitting] = useState(false);
    const [customInput, setCustomInput] = useState("");

    const toggleVibe = (vibe: string) => {
        setSelectedVibes((prev) =>
            prev.includes(vibe) ? prev.filter((v) => v !== vibe) : [...prev, vibe]
        );
    };

    const addCustomGenre = () => {
        const genre = customInput.trim();
        if (genre && !selectedVibes.includes(genre)) {
            setSelectedVibes((prev) => [...prev, genre]);
        }
        setCustomInput("");
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
            e.preventDefault();
            addCustomGenre();
        }
    };

    const handleFinish = async () => {
        setSubmitting(true);
        try {
            await onComplete({
                name: name || t("defaultName"),
                vibes: selectedVibes.length > 0 ? selectedVibes : ["Focus"],
                monthlyCapUsd: DEFAULT_MONTHLY_CAP_USD,
            });
        } finally {
            setSubmitting(false);
        }
    };

    const canAdvance = step === 0 ? true : step === 1 ? selectedVibes.length > 0 : true;
    const customVibes = selectedVibes.filter((v) => !PRESET_VIBES.includes(v));

    return (
        <div className="agent-wizard-overlay" onClick={onClose}>
            <div className="agent-wizard" onClick={(e) => e.stopPropagation()}>
                {/* Progress dots */}
                <div className="agent-wizard-dots">
                    {[0, 1].map((i) => (
                        <div key={i} className={`agent-wizard-dot ${i === step ? "active" : ""} ${i < step ? "done" : ""}`} />
                    ))}
                </div>

                {step === 0 && (
                    <div className="agent-wizard-step fade-in-up">
                        <div className="agent-wizard-emoji">🤖</div>
                        <h2 className="agent-wizard-title">{t("nameTitle")}</h2>
                        <p className="agent-wizard-desc">
                            {t("nameLead")}
                        </p>
                        <input
                            className="agent-wizard-input"
                            type="text"
                            placeholder={t("defaultName")}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            autoFocus
                        />
                    </div>
                )}

                {step === 1 && (
                    <div className="agent-wizard-step fade-in-up">
                        <div className="agent-wizard-emoji">🎵</div>
                        <h2 className="agent-wizard-title">{t("vibeTitle")}</h2>
                        <p className="agent-wizard-desc">
                            {t("vibeLead")}
                        </p>
                        <div className="agent-wizard-vibes">
                            {PRESET_VIBES.map((vibe) => (
                                <button
                                    key={vibe}
                                    className={`vibe-chip ${selectedVibes.includes(vibe) ? "selected" : ""}`}
                                    onClick={() => toggleVibe(vibe)}
                                >
                                    {vibe}
                                </button>
                            ))}
                            {customVibes.map((vibe) => (
                                <button
                                    key={vibe}
                                    className="vibe-chip selected custom"
                                    onClick={() => toggleVibe(vibe)}
                                    title={t("clickRemove")}
                                >
                                    {vibe} ×
                                </button>
                            ))}
                        </div>
                        <div className="agent-custom-genre-row" style={{ marginTop: "12px", maxWidth: "360px", width: "100%" }}>
                            <input
                                className="agent-custom-genre-input"
                                type="text"
                                placeholder={t("customPlaceholder")}
                                value={customInput}
                                onChange={(e) => setCustomInput(e.target.value)}
                                onKeyDown={handleKeyDown}
                            />
                            <button
                                className="ui-btn ui-btn-ghost ui-btn-sm"
                                onClick={addCustomGenre}
                                disabled={!customInput.trim()}
                            >
                                {t("add")}
                            </button>
                        </div>
                    </div>
                )}

                <div className="agent-wizard-actions">
                    {step === 0 && (
                        <button type="button" className="ui-btn ui-btn-ghost" onClick={onClose}>
                            {t("notNow")}
                        </button>
                    )}
                    {step > 0 && (
                        <button className="ui-btn ui-btn-ghost" onClick={() => setStep(step - 1)}>
                            {t("back")}
                        </button>
                    )}
                    {step < LAST_STEP ? (
                        <button
                            className="ui-btn ui-btn-primary"
                            onClick={() => setStep(step + 1)}
                            disabled={!canAdvance}
                        >
                            {t("next")}
                        </button>
                    ) : (
                        <button
                            className="ui-btn ui-btn-primary"
                            onClick={handleFinish}
                            disabled={submitting}
                        >
                            {submitting ? t("creating") : t("activate")}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
