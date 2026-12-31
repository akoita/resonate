/**
 * #2935: Settings › Language. The unit suite has no DOM (node environment), so
 * the markup is checked through static rendering and the cookie write through
 * the exported helper with `document` and `window` stubbed.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import LanguageSettingsPanel, { saveLocaleChoice } from "./LanguageSettingsPanel";

describe("LanguageSettingsPanel (#2935)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists each language in its own name, with the current one chosen", () => {
    const html = renderToStaticMarkup(<LanguageSettingsPanel />);
    expect(html).toContain("English");
    expect(html).toContain("Français");
    expect(html).toContain('lang="fr"');
    expect(html).toMatch(/checked="" value="en"/);
    expect(html).not.toMatch(/checked="" value="fr"/);
    expect(html).toContain("The User Guide and the legal texts are still in English.");
  });

  it("saves the choice for a year, secure on https", () => {
    const doc = { cookie: "" };
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", { location: { protocol: "https:" } });
    saveLocaleChoice("fr");
    expect(doc.cookie).toBe("NEXT_LOCALE=fr; path=/; max-age=31536000; samesite=lax; secure");
  });
});
