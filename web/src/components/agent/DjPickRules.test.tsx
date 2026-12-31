import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import DjPickRules from "./DjPickRules";
import { DJ_PICK_RULES, DJ_PICK_RULES_HREF, DJ_PICK_RULES_ID, openDjPickRules } from "../../lib/djPickRules";
import { DJ_PICK_RULES_INTRO, DJ_PICK_RULES_TITLE } from "../../lib/djPickRules";
import { testTranslator } from "../../i18n/testTranslator";
import { HELP_ARTICLES } from "../../lib/help/content";

describe("How your DJ picks (#2775)", () => {
  it("is a closed disclosure listing every rule, with its fragment id", () => {
    const html = renderToStaticMarkup(<DjPickRules />);
    expect(html).toContain(`<details id="${DJ_PICK_RULES_ID}" class="dj-pick-rules"><summary`);
    for (const rule of DJ_PICK_RULES) expect(html).toContain(`<dt>${rule.term}</dt>`);
    expect(html).toContain('href="/help/how-recommendations-work"');
    expect(DJ_PICK_RULES_HREF).toBe("/dj#how-your-dj-picks");
  });

  it("says on the page exactly what the User Guide says", () => {
    const t = testTranslator("Dj");
    expect(t("rules.title")).toBe(DJ_PICK_RULES_TITLE);
    expect(t("rules.intro")).toBe(DJ_PICK_RULES_INTRO);
    for (const rule of DJ_PICK_RULES) {
      expect(t(`rules.${rule.messageKey}.term`)).toBe(rule.term);
      expect(t(`rules.${rule.messageKey}.description`)).toBe(rule.description);
    }
  });

  it("states the decisions it rests on", () => {
    const text = DJ_PICK_RULES.map((rule) => `${rule.term} ${rule.description}`).join(" ");
    expect(text).toMatch(/Nobody pays to be picked/); // ADR-TE-2: no paid ranking
    expect(text).toMatch(/never pads a session with AI-generated tracks/); // ADR-TE-4
    expect(text).toMatch(/never imitates an artist/); // ADR-TE-8
    expect(text).toMatch(/is not kept/); // ADR-TE-8.3
    expect(text).toMatch(/approve it yourself/); // ADR-TE-1
    expect(new Set(DJ_PICK_RULES.map((rule) => rule.id)).size).toBe(DJ_PICK_RULES.length);
  });

  it("opens the section from a link on the same page", () => {
    const summary = { focus: vi.fn() };
    const details = {
      tagName: "DETAILS",
      open: false,
      scrollIntoView: vi.fn(),
      querySelector: vi.fn(() => summary),
    };
    const doc = { getElementById: vi.fn((id: string) => (id === DJ_PICK_RULES_ID ? details : null)) };
    expect(openDjPickRules(doc as unknown as Document)).toBe(true);
    expect(details.open).toBe(true);
    expect(details.scrollIntoView).toHaveBeenCalled();
    expect(summary.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("does not take focus when the page arrives on the fragment", () => {
    const summary = { focus: vi.fn() };
    const details = { tagName: "DETAILS", open: false, scrollIntoView: vi.fn(), querySelector: () => summary };
    expect(openDjPickRules({ getElementById: () => details } as unknown as Document, { focus: false })).toBe(true);
    expect(details.open).toBe(true);
    expect(summary.focus).not.toHaveBeenCalled();
  });

  it("lets the link navigate when the section is not on the page", () => {
    expect(openDjPickRules({ getElementById: () => null } as unknown as Document)).toBe(false);
    const other = { tagName: "DIV" };
    expect(openDjPickRules({ getElementById: () => other } as unknown as Document)).toBe(false);
  });

  it("shows the same rules in the User Guide", () => {
    const article = HELP_ARTICLES.find((entry) => entry.slug === "ai-dj");
    const section = article?.sections.find((entry) => entry.id === "how-your-dj-picks");
    const definitions = section?.blocks.find((block) => block.kind === "definitions");
    expect(definitions && "items" in definitions ? definitions.items.map((item) => item.term) : []).toEqual(
      DJ_PICK_RULES.map((rule) => rule.term),
    );
  });
});
