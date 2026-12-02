/** Catalog access notice (#2836): shown only while something is hidden from the viewer. */
import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CatalogAccessNoticeView } from "./CatalogAccessNotice";
import type { CatalogAccessView } from "../../lib/api";

const view = (overrides: Partial<CatalogAccessView> = {}): CatalogAccessView => ({
  restrictedContent: true,
  fullAccess: false,
  status: "none",
  requestedAt: null,
  decidedAt: null,
  ...overrides,
});

const render = (access: CatalogAccessView | null, signedIn = true) =>
  renderToStaticMarkup(<CatalogAccessNoticeView access={access} signedIn={signedIn} sending={false} error={null} />);

describe("CatalogAccessNoticeView", () => {
  it("renders nothing when nothing is hidden or the viewer sees everything", () => {
    expect(render(null)).toBe("");
    expect(render(view({ restrictedContent: false }))).toBe("");
    expect(render(view({ fullAccess: true, status: "approved" }))).toBe("");
  });

  it("asks a signed-out visitor to sign in", () => {
    const html = render(view(), false);
    expect(html).toContain("Sign in");
    expect(html).not.toContain("Request access");
  });

  it("offers a request, then says it was sent", () => {
    expect(render(view())).toContain("Request access");
    const sent = render(view({ status: "requested" }));
    expect(sent).toContain("Request sent");
    expect(sent).not.toContain("<button");
  });

  it("lets a declined or revoked account ask again", () => {
    for (const status of ["declined", "revoked"] as const) {
      const html = render(view({ status }));
      expect(html).toContain("not active");
      expect(html).toContain("Request access");
    }
  });
});
