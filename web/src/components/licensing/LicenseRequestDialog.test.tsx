/**
 * "Ask the artist" (#3133), rendered statically (the unit suite has no DOM):
 * what the form asks, what it promises, and what a signed-out visitor sees.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  value: { token: "jwt" as string | null, status: "authenticated", connectPrivy: () => Promise.resolve() },
}));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => auth.value }));

import { BusinessUseByRequest } from "./BusinessUseByRequest";
import { LicenseRequestDialog } from "./LicenseRequestDialog";

function render(props: Partial<React.ComponentProps<typeof LicenseRequestDialog>> = {}) {
  return renderToStaticMarkup(
    <LicenseRequestDialog open onClose={() => {}} trackId="track-1" kind="business_use" {...props} />,
  );
}

describe("LicenseRequestDialog", () => {
  beforeEach(() => {
    auth.value = { token: "jwt", status: "authenticated", connectPrivy: () => Promise.resolve() };
  });

  it("renders nothing while closed", () => {
    expect(render({ open: false })).toBe("");
  });

  it("asks who, what and where for business use, and says nothing is sold", () => {
    const html = render({ trackTitle: "Night Drive" });
    expect(html).toContain("Ask the artist about business use");
    expect(html).toContain("Night Drive");
    expect(html).toContain("Who is asking (you or your company)");
    expect(html).toContain("The project");
    expect(html).toContain("Where it will be shown or released (optional)");
    expect(html).toContain("Only the artist sees it.");
    expect(html).toContain("Sending a request buys nothing and grants no right.");
    // Nothing to send yet: the button waits for a name and a project.
    expect(html).toMatch(/<button type="submit"[^>]*disabled=""/);
  });

  it("says plainly that an answer does not unlock export for a remix release", () => {
    const html = render({ kind: "release_outside" });
    expect(html).toContain("Ask the artist about releasing your remix");
    expect(html).toContain("Export stays locked for now");
  });

  it("offers sign-in instead of the form to a signed-out visitor", () => {
    auth.value = { token: null, status: "unauthenticated", connectPrivy: () => Promise.resolve() };
    const html = render();
    expect(html).toContain("Sign in to ask the artist.");
    expect(html).not.toContain("<form");
  });
});

describe("BusinessUseByRequest", () => {
  it("offers the request only when the song is known", () => {
    const known = renderToStaticMarkup(<BusinessUseByRequest trackId="track-1" />);
    expect(known).toContain("Business use: by request");
    expect(known).toContain("Ask the artist");
    const unknown = renderToStaticMarkup(<BusinessUseByRequest />);
    expect(unknown).toContain("Business use: by request");
    expect(unknown).not.toContain("Ask the artist");
  });
});
