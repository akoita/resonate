import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LicenseTermsTable } from "./LicenseTermsPreview";

describe("LicenseTermsTable", () => {
  it("gives the personal licence a file for private use, and nothing to publish", () => {
    const html = renderToStaticMarkup(<LicenseTermsTable licenseType="personal" />);
    expect(html).toContain("as a file to download");
    expect(html).toContain("Publish, share or sell the stem, or anything made with it.");
    expect(html).not.toMatch(/stream only|per-play/i);
  });

  it("limits the remix licence to Resonate and promises no royalty", () => {
    const html = renderToStaticMarkup(<LicenseTermsTable licenseType="remix" />);
    expect(html).toContain("publish them on Resonate");
    expect(html).toContain("Release a remix outside Resonate, sell it");
    expect(html).toContain("A part we separated from the mix does not.");
    expect(html).toContain("No ongoing royalty.");
    expect(html).not.toContain("5%");
  });

  it("links the Terms of Service, which make this the licence", () => {
    expect(renderToStaticMarkup(<LicenseTermsTable licenseType="remix" />)).toContain('href="/terms"');
  });
});
