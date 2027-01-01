import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { API_BASE } from "../../lib/api/core";
import { CoverThumb } from "./CoverThumb";

const COVER = `${API_BASE}/catalog/releases/rel_1/artwork/v3`;

describe("CoverThumb", () => {
  it("asks for a public release's cover at the size it is shown, and leaves the size to CSS", () => {
    const html = renderToStaticMarkup(<CoverThumb src={COVER} alt="Low Sun" size={48} className="c" />);
    expect(html).toContain('srcSet="/release/rel_1/cover/v3/48 1x, /release/rel_1/cover/v3/96 2x"');
    expect(html).toContain('class="c"');
    expect(html).not.toMatch(/ (width|height|style)=/);
    // Safari and Firefox may start the download before they read what comes after the address.
    expect(html.indexOf('loading="lazy"')).toBeGreaterThan(-1);
    expect(html.indexOf('loading="lazy"')).toBeLessThan(html.indexOf("srcSet="));
  });

  it("asks for the current cover when the address names no version", () => {
    const html = renderToStaticMarkup(<CoverThumb src={COVER.replace("/v3", "")} alt="" size={300} />);
    expect(html).toContain('srcSet="/release/rel_1/cover/current/384 1x, /release/rel_1/cover/current/640 2x"');
  });

  it.each([
    "blob:http://localhost/abc",
    "https://pictures.example/a.jpg",
    `${API_BASE}/catalog/me/releases/rel_1/artwork/v3`,
    `${API_BASE}/library/uploads/u1/artwork`,
    `${COVER}?token=1`,
  ])("loads any other picture as it is: %s", (src) => {
    const html = renderToStaticMarkup(<CoverThumb src={src} alt="" size={48} />);
    expect(html).toContain(`src="${src}"`);
    expect(html).not.toContain("srcSet");
  });
});
