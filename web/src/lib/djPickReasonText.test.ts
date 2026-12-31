import { describe, expect, it } from "vitest";
import {
  DISCOVERY_EXPLANATIONS,
  DISCOVERY_EXPLANATION_VARIANTS,
  energyMatchExplanation,
  trendingExplanation,
} from "../../../backend/src/modules/recommendations/discovery-explanations";
import { testTranslator } from "../i18n/testTranslator";
import { pickReasonCodeText, pickReasonText } from "./djPickReasonText";

const en = testTranslator("Dj");
const fr = testTranslator("Dj", "fr");

describe("pick reasons", () => {
  // "Catalog candidate" says nothing a listener can use, so it is never shown.
  const sentences = [...Object.values(DISCOVERY_EXPLANATIONS), ...Object.values(DISCOVERY_EXPLANATION_VARIANTS)].filter(
    (sentence) => sentence !== DISCOVERY_EXPLANATIONS.catalog,
  );

  it("words every sentence the server can send, in French too", () => {
    for (const sentence of sentences) {
      expect([sentence, pickReasonText(sentence, fr) === sentence]).toEqual([sentence, false]);
      // No sentence repeats another's words, so none was mapped to the wrong one.
      expect(sentences.filter((other) => pickReasonText(other, en) === pickReasonText(sentence, en))).toEqual([sentence]);
    }
  });

  it("words every reason code except the one that says nothing", () => {
    for (const [code, sentence] of Object.entries(DISCOVERY_EXPLANATIONS)) {
      expect([code, pickReasonCodeText(code, en)]).toEqual([
        code,
        code === "catalog" ? null : pickReasonText(sentence, en),
      ]);
    }
    expect(pickReasonCodeText("constructor", en)).toBeNull();
    expect(pickReasonCodeText(undefined, en)).toBeNull();
  });

  it("fills in the templated ones", () => {
    expect(pickReasonText(energyMatchExplanation("low"), en)).toBe("Low energy, as you asked");
    expect(pickReasonText(energyMatchExplanation("high"), fr)).toBe("Énergie forte, comme demandé");
    expect(pickReasonText(trendingExplanation("World"), fr)).toBe("Tendance cette semaine\u00a0: World");
    expect(pickReasonText("120\u2013125 BPM match", fr)).toBe("120\u2013125 BPM, comme demandé");
    expect(pickReasonText("under 100 BPM match", en)).toBe("Under 100 BPM, as you asked");
  });

  it("shows a sentence it does not know as the server wrote it", () => {
    expect(pickReasonText("A new kind of reason", fr)).toBe("A new kind of reason");
    expect(pickReasonText("toString", fr)).toBe("toString");
  });
});
