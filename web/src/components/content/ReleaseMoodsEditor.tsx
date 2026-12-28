"use client";

import { useState, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { MOOD_TAG_OPTIONS } from "../../lib/catalogVocabulary";

export type ReleaseMoodsEditorProps = {
  moods: readonly string[];
  /** True for the release team: the moods become buttons that switch on and off. */
  canEdit: boolean;
  /** Saves the whole list. Rejects when the save fails. */
  onChange?: (moods: string[]) => Promise<void>;
};

/** Adds the mood when absent, removes it when present, in the vocabulary's order. */
export function toggleMood(moods: readonly string[], mood: string): string[] {
  const next = moods.includes(mood) ? moods.filter((entry) => entry !== mood) : [...moods, mood];
  const known = MOOD_TAG_OPTIONS.filter((entry) => next.includes(entry));
  // A mood set before the vocabulary changed is kept, after the known ones.
  return [...known, ...next.filter((entry) => !MOOD_TAG_OPTIONS.includes(entry))];
}

const rowStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, margin: 0, padding: 0, listStyle: "none" };
const chipStyle: CSSProperties = {
  padding: "3px 10px",
  borderRadius: 999,
  fontSize: 12,
  lineHeight: 1.5,
  color: "#d4d4d8",
  background: "rgba(255, 255, 255, 0.06)",
  border: "1px solid rgba(255, 255, 255, 0.12)",
};
const pressedStyle: CSSProperties = {
  color: "#fff",
  background: "var(--r-primary, #7c5cff)",
  border: "1px solid var(--r-primary, #7c5cff)",
};

/**
 * The moods of a release, on its page. Listeners see the chosen moods as plain
 * tags. The release team sees every mood as a button and switches them on and
 * off after publishing; each change saves at once. Renders nothing for a
 * listener when no mood is set.
 */
export function ReleaseMoodsEditor({ moods, canEdit, onChange }: ReleaseMoodsEditorProps) {
  const t = useTranslations("ReleaseMoods");
  const [saving, setSaving] = useState(false);

  if (!canEdit || !onChange) {
    if (moods.length === 0) return null;
    return (
      <ul aria-label={t("label")} data-testid="release-moods" style={rowStyle}>
        {moods.map((mood) => (
          <li key={mood} style={chipStyle}>{mood}</li>
        ))}
      </ul>
    );
  }

  const options = [...MOOD_TAG_OPTIONS, ...moods.filter((mood) => !MOOD_TAG_OPTIONS.includes(mood))];
  const toggle = async (mood: string) => {
    if (saving) return;
    setSaving(true);
    try {
      await onChange(toggleMood(moods, mood));
    } catch {
      // The page reports the failure; the buttons keep showing what is saved.
    } finally {
      setSaving(false);
    }
  };

  return (
    <fieldset data-testid="release-moods-editor" style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <legend style={{ padding: 0, marginBottom: 4, fontSize: 12, color: "#a1a1aa" }}>{t("legend")}</legend>
      <div style={rowStyle}>
        {options.map((mood) => {
          const pressed = moods.includes(mood);
          return (
            <button
              key={mood}
              type="button"
              aria-pressed={pressed}
              disabled={saving}
              onClick={() => void toggle(mood)}
              style={{ ...chipStyle, ...(pressed ? pressedStyle : {}), cursor: saving ? "progress" : "pointer", font: "inherit", fontSize: 12 }}
            >
              {mood}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
