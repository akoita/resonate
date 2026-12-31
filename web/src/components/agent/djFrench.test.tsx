import React from "react";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import fr from "../../i18n/messages/fr.json";
import { testTranslator } from "../../i18n/testTranslator";
import { openingLine } from "../../lib/agentUpNext";
import { chipsFromRequest, coverageLine } from "../../lib/agentSessionRequest";
import AgentCommandBar from "./AgentCommandBar";
import { AgentSessionRadarLine } from "./AgentSessionAside";
import AgentSessionPrompt from "./AgentSessionPrompt";
import { SESSION_PRESETS } from "./sessionPresetData";

const t = testTranslator("Dj", "fr");
const inFrench = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="fr" messages={fr} timeZone="Europe/Paris">
      {node}
    </NextIntlClientProvider>,
  );
const request = { genres: ["Jazz"], moods: [], energy: "low" as const, bpm: { min: null, max: 100 } };

/** The AI DJ page in French (#838): the header, the prompt and the DJ's own sentences. */
describe("the AI DJ in French", () => {
  it("shows the DJ's state and the prompt with no English left", () => {
    expect(inFrench(<AgentCommandBar name="Nova" isLive onStop={() => {}} />)).toContain("Arrêter la session");
    expect(inFrench(<AgentCommandBar name="My DJ" isLive={false} onStop={() => {}} />)).toContain("Mon DJ");
    const html = inFrench(
      <AgentSessionPrompt
        text=""
        onTextChange={() => {}}
        activePresetIntent="Hype"
        onSelectPreset={() => {}}
        request={request}
        onRemoveChip={() => {}}
        onEnergyChange={() => {}}
        onSubmit={() => {}}
        savedVibes={[]}
      />,
    );
    expect(html).toContain("À quoi sert cette session");
    expect(html).toContain("Pleine énergie");
    expect(html).toContain("Énergie faible");
    expect(html).toContain("moins de 100 BPM");
    for (const preset of SESSION_PRESETS) expect(html).not.toContain(preset.description);
    expect(html).not.toMatch(/session for|Start session|Remove filter|Fine-tune|You.{1,6}ll hear/);
  });

  it("says how well the picks matched, and why the DJ opened with a track", () => {
    expect(chipsFromRequest(request, t).map((chip) => chip.label)).toEqual(["Jazz", "Énergie faible", "moins de 100 BPM"]);
    const line = coverageLine({ picks: 5, gaps: [{ filter: "energy", matched: 1 }] }, request, t);
    expect(line?.text).toBe("Seulement 1 titre sur 5 correspond à «\u00a0énergie faible\u00a0»");
    expect(openingLine("Aube", { matched: true }, { sessionIntentName: "High energy" }, t)).toBe(
      "Votre DJ a commencé par «\u00a0Aube\u00a0», qui convient à votre session Pleine énergie.",
    );
    expect(openingLine("Aube", { reason: "Selected vibe match" }, {}, t)).toBe(
      "Votre DJ a commencé par «\u00a0Aube\u00a0»\u00a0: correspond aux ambiances choisies.",
    );
  });

  it("counts saved and replayed tracks", () => {
    expect(inFrench(<AgentSessionRadarLine line={{ kind: "session", saved: 1, replayed: 2 }} />)).toContain(
      "De cette session\u00a0: <strong>1</strong> enregistré, <strong>2</strong> réécoutés",
    );
  });
});
