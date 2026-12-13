/**
 * #2836: /drops is rendered on the server, which has no session, so drops of
 * restricted artists are missing from that render. The server result is what a
 * signed-out viewer keeps; a signed-in viewer's gallery is read again in the
 * browser (effects don't run in this static render).
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DropsBrowseResponse } from "../../lib/api";

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ token: null }) }));
vi.mock("./DropDiscoveryCard", () => ({
  DropDiscoveryCard: ({ drop }: { drop: { title: string } }) =>
    React.createElement("article", null, drop.title),
}));
vi.mock("./DropsBrowseImpressions", () => ({ DropsBrowseImpressions: () => null }));

import { DropsBrowseExplorer } from "./DropsBrowseExplorer";
import { dropsBrowseRequest, parseDropsBrowseQuery } from "./DropsBrowseView";

function response(titles: string[]): DropsBrowseResponse {
  return {
    items: titles.map((title, index) => ({ id: `drop-${index}`, title })),
    meta: {
      count: titles.length,
      page: 1,
      limit: 24,
      totalCount: titles.length,
      totalPages: titles.length ? 1 : 0,
      hasNextPage: false,
    },
    facets: { genres: [] },
  } as unknown as DropsBrowseResponse;
}

describe("DropsBrowseExplorer", () => {
  it("renders the server gallery for a signed-out viewer", () => {
    const html = renderToStaticMarkup(
      <DropsBrowseExplorer
        initialResult={response(["Open Artist hook"])}
        query={parseDropsBrowseQuery({})}
      />,
    );
    expect(html).toContain("Open Artist hook");
    expect(html).toContain("1 drop");
  });

  it("keeps the failure state from the server render", () => {
    const html = renderToStaticMarkup(
      <DropsBrowseExplorer initialFailed query={parseDropsBrowseQuery({})} />,
    );
    expect(html).toContain("load Drops");
  });
});

describe("dropsBrowseRequest", () => {
  it("asks for available drops by default", () => {
    expect(dropsBrowseRequest(parseDropsBrowseQuery({}))).toEqual({
      page: 1,
      limit: 24,
      kind: "all",
      price: "all",
      availability: "available",
    });
  });

  it("carries every filter of the address", () => {
    expect(
      dropsBrowseRequest(
        parseDropsBrowseQuery({
          page: "2",
          kind: "punchline",
          genre: " Hip-Hop ",
          price: "paid",
          includeSoldOut: "1",
        }),
      ),
    ).toEqual({
      page: 2,
      limit: 24,
      kind: "punchline",
      genre: "Hip-Hop",
      price: "paid",
      availability: "all",
    });
  });
});
