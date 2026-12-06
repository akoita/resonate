/**
 * #2836: the server-rendered list is what a signed-out viewer keeps; a signed-in
 * viewer's list is read again in the browser (effects don't run here).
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ token: null }) }));
vi.mock("./ShowsCampaignFilters", () => ({ ShowsCampaignFilters: () => null }));
vi.mock("./CampaignCard", () => ({
  CampaignCard: ({ campaign }: { campaign: { title: string } }) =>
    React.createElement("article", { className: "campaign-card" }, campaign.title),
}));

import { ShowsExplorer } from "./ShowsExplorer";
import type { Campaign } from "../../lib/shows";

describe("ShowsExplorer", () => {
  it("renders the server list for a signed-out viewer", () => {
    const campaign = { id: "a", title: "Open Artist in Lyon", backerCount: 2 } as Campaign;
    const html = renderToStaticMarkup(
      <ShowsExplorer initialCampaigns={[campaign]} activeFilter="default" options={{}} />,
    );
    expect(html).toContain("Open Artist in Lyon");
    expect(html).toContain("Fans backing");
  });
});
