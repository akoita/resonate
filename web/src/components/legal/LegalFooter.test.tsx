import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LegalFooter } from "./LegalFooter";

afterEach(() => vi.unstubAllEnvs());

describe("LegalFooter", () => {
  it("links the showcase site and its features page when one is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SHOWCASE_URL", "https://site.example.test");
    const html = renderToStaticMarkup(<LegalFooter />);
    expect(html).toContain('href="https://site.example.test"');
    expect(html).toContain(">About Resonate</a>");
    expect(html).toContain('href="https://site.example.test/features/"');
    expect(html).toContain("What&#x27;s new");
  });

  it("leaves those links out without a showcase site", () => {
    vi.stubEnv("NEXT_PUBLIC_SHOWCASE_URL", "");
    const html = renderToStaticMarkup(<LegalFooter />);
    expect(html).not.toContain("About Resonate");
    expect(html).toContain('href="/terms"');
  });
});
