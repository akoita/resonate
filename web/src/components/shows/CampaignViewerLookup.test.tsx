/**
 * #2836: a campaign the server could not read (no session there) is looked up
 * again in the browser. Effects don't run under renderToStaticMarkup, so this
 * covers what the viewer sees before and without a session.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  current: { token: null as string | null, sessionChecked: false },
}));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => auth.current }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

import { CampaignViewerLookup } from "./CampaignViewerLookup";

afterEach(() => {
  auth.current = { token: null, sessionChecked: false };
});

describe("CampaignViewerLookup", () => {
  it("shows a neutral loading state while the session is being checked", () => {
    const html = renderToStaticMarkup(<CampaignViewerLookup requestedId="x" view="detail" />);
    expect(html).toContain("Loading the campaign");
    expect(html).not.toContain("isn&#x27;t available");
  });

  it("tells a signed-out viewer the campaign isn't available", () => {
    auth.current = { token: null, sessionChecked: true };
    const html = renderToStaticMarkup(<CampaignViewerLookup requestedId="x" view="detail" />);
    expect(html).toContain("This campaign isn&#x27;t available.");
    expect(html).toContain('href="/shows"');
  });

  it("waits for the signed-in lookup instead of saying not found", () => {
    auth.current = { token: "jwt", sessionChecked: true };
    const html = renderToStaticMarkup(<CampaignViewerLookup requestedId="x" view="edit" />);
    expect(html).toContain("Loading the campaign");
  });
});
