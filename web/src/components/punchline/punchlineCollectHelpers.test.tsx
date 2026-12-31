import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  collectableDrops,
  describeCollectError,
  dropSetProgress,
  formatCollectSummaryValue,
  formatEditionsRemaining,
  momentCollectState,
  resolveClipUrl,
  summarizeCollectableDrops,
} from "./punchlineCollectHelpers";
import {
  CollectButton,
  CollectedShareAction,
  DropShareAction,
  PunchlineBonusReveal,
} from "./PunchlineCollectModule";
import { ToastProvider } from "../ui/Toast";
import {
  PunchlineInventory,
  formatAcquiredAt,
  groupCollectiblesByDrop,
} from "./PunchlineInventory";
import type { PunchlineCollectibleItem } from "../../lib/api";
import { API_BASE, type PunchlineDrop, type PunchlineMoment } from "../../lib/api";
import { testTranslator } from "../../i18n/testTranslator";

const tDrops = testTranslator("Drops");

function moment(overrides: Partial<PunchlineMoment> = {}): PunchlineMoment {
  return {
    id: "m1",
    title: "Hook",
    lyricText: "The punchline",
    artworkUrl: null,
    sourceStemType: "vocals",
    startMs: 1000,
    endMs: 6000,
    clipAssetUri: "/catalog/stems/clip.mp3/blob",
    editionSize: 100,
    priceCents: 0,
    rightsLabel: "NON_COMMERCIAL_COLLECTIBLE",
    collectedCount: 0,
    ...overrides,
  };
}

function drop(overrides: Partial<PunchlineDrop> = {}): PunchlineDrop {
  return {
    id: "d1",
    trackId: "t1",
    artistId: "a1",
    status: "published",
    title: "Drop",
    description: null,
    createdAt: "2026-07-11T00:00:00.000Z",
    updatedAt: "2026-07-11T00:00:00.000Z",
    publishedAt: "2026-07-11T00:00:00.000Z",
    rightsLabel: "NON_COMMERCIAL_COLLECTIBLE",
    rightsSummary: "Personal collectible only.",
    moments: [moment()],
    ...overrides,
  };
}

describe("resolveClipUrl", () => {
  it("passes absolute URLs through and prefixes relative paths with API_BASE", () => {
    expect(resolveClipUrl("https://storage.googleapis.com/b/clip.mp3")).toBe(
      "https://storage.googleapis.com/b/clip.mp3",
    );
    expect(resolveClipUrl("/catalog/stems/clip.mp3/blob")).toBe(
      `${API_BASE}/catalog/stems/clip.mp3/blob`,
    );
    expect(resolveClipUrl("catalog/x.mp3")).toBe(`${API_BASE}/catalog/x.mp3`);
  });

  it("returns null for missing or blank uris", () => {
    expect(resolveClipUrl(null)).toBeNull();
    expect(resolveClipUrl("   ")).toBeNull();
  });
});

describe("momentCollectState", () => {
  const base = {
    momentId: "m1",
    ownedMomentIds: new Set<string>(),
    signedIn: true,
  };

  it("owned wins over everything", () => {
    expect(
      momentCollectState({
        ...base,
        ownedMomentIds: new Set(["m1"]),
        moment: moment({ collectedCount: 100, priceCents: 500 }),
      }),
    ).toBe("owned");
  });

  it("sold out wins over price", () => {
    expect(
      momentCollectState({
        ...base,
        moment: moment({ collectedCount: 100, priceCents: 500 }),
      }),
    ).toBe("sold_out");
  });

  it("priced moments are collectable_paid; free collect; signed-out asks to sign in", () => {
    expect(
      momentCollectState({ ...base, moment: moment({ priceCents: 150 }) }),
    ).toBe("collectable_paid");
    expect(momentCollectState({ ...base, moment: moment() })).toBe(
      "collectable",
    );
    // Signed-out fans get the sign-in CTA whether the moment is free or priced.
    expect(
      momentCollectState({ ...base, signedIn: false, moment: moment() }),
    ).toBe("sign_in");
    expect(
      momentCollectState({
        ...base,
        signedIn: false,
        moment: moment({ priceCents: 150 }),
      }),
    ).toBe("sign_in");
  });
});

describe("formatEditionsRemaining", () => {
  it("counts down and reads sold out at zero", () => {
    expect(formatEditionsRemaining(100, 3)).toBe("97 of 100 left");
    expect(formatEditionsRemaining(2, 2)).toBe("Sold out");
    expect(formatEditionsRemaining(2, 5)).toBe("Sold out");
  });
});

describe("collectableDrops / dropSetProgress", () => {
  it("keeps only published drops that have moments", () => {
    const drops = [
      drop({ id: "keep" }),
      drop({ id: "empty", moments: [] }),
      drop({ id: "draft", status: "draft" }),
    ];
    expect(collectableDrops(drops).map((d) => d.id)).toEqual(["keep"]);
  });

  it("computes set progress only when signed in", () => {
    const d = drop({
      moments: [moment({ id: "a" }), moment({ id: "b" })],
    });
    expect(dropSetProgress(d, new Set(["a"]), false)).toBeNull();
    expect(dropSetProgress(d, new Set(["a"]), true)).toEqual({
      owned: 1,
      total: 2,
      complete: false,
    });
    expect(dropSetProgress(d, new Set(["a", "b"]), true)).toEqual({
      owned: 2,
      total: 2,
      complete: true,
    });
  });
});

describe("describeCollectError", () => {
  it("maps stable codes onto readable messages and state nudges", () => {
    expect(describeCollectError(new Error("sold_out: gone"))).toMatchObject({
      becameState: "sold_out",
    });
    expect(
      describeCollectError(new Error("already_collected")),
    ).toMatchObject({ becameState: "owned" });
    expect(describeCollectError(new Error("boom"))).toMatchObject({
      becameState: null,
    });
  });

  it("honestly explains a verified-but-unfulfilled paid collect", () => {
    const described = describeCollectError({
      code: "paid_but_unfulfilled",
      message: "server message",
    });
    expect(described.becameState).toBeNull();
    expect(described.message).toContain("refund");
  });

  it("prefers a structured code over message text", () => {
    expect(
      describeCollectError({ code: "sold_out", message: "generic" }),
    ).toMatchObject({ becameState: "sold_out" });
  });
});

describe("CollectButton states", () => {
  const render = (state: Parameters<typeof CollectButton>[0]["state"]) =>
    renderToStaticMarkup(
      <CollectButton
        state={state}
        editionNumber={null}
        priceCents={150}
        busy={false}
        onCollect={() => undefined}
      />,
    );

  it("renders each state with an honest label", () => {
    expect(render("collectable")).toContain("Collect free");
    expect(render("sign_in")).toContain("Sign in to collect");
    expect(render("owned")).toContain("Owned");
    expect(render("sold_out")).toContain("Sold out");
    // Priced moments collect on the live x402 rail and show their price (#1462).
    const paid = render("collectable_paid");
    expect(paid).toContain("Collect");
    expect(paid).toContain("$1.50");
  });
});

describe("collect summary (above-the-fold discovery)", () => {
  it("aggregates drops and moments across tracks", () => {
    const byTrack = new Map([
      ["t1", [drop({ moments: [moment({ id: "a" }), moment({ id: "b" })] })]],
      ["t2", [drop({ id: "d2", moments: [moment({ id: "c" })] })]],
      ["t3", []],
    ]);
    expect(summarizeCollectableDrops(byTrack)).toEqual({
      dropCount: 2,
      momentCount: 3,
    });
    expect(summarizeCollectableDrops(new Map())).toEqual({
      dropCount: 0,
      momentCount: 0,
    });
  });

  it("formats the strip cell value with singular/plural", () => {
    expect(formatCollectSummaryValue({ dropCount: 1, momentCount: 1 })).toBe(
      "1 moment",
    );
    expect(formatCollectSummaryValue({ dropCount: 2, momentCount: 3 })).toBe(
      "3 moments",
    );
  });
});

function collectible(
  overrides: Partial<PunchlineCollectibleItem> = {},
): PunchlineCollectibleItem {
  return {
    id: "c1",
    editionNumber: 4,
    editionSize: 100,
    acquiredAt: "2026-07-11T10:00:00.000Z",
    paymentRail: "free_claim",
    pricePaidCents: 0,
    moment: {
      id: "m1",
      title: "Hook",
      lyricText: "The punchline",
      artworkUrl: null,
      startMs: 1000,
      endMs: 6000,
      clipAssetUri: "/catalog/stems/clip.mp3/blob",
      rightsLabel: "NON_COMMERCIAL_COLLECTIBLE",
    },
    drop: {
      id: "d1",
      title: "Drop One",
      trackId: "t1",
      trackTitle: "Track One",
      releaseId: "r1",
      artistId: "a1",
      artistName: "The Artist",
      momentCount: 2,
    },
    ...overrides,
  };
}

describe("inventory grouping (#487)", () => {
  it("groups by drop and computes set completion", () => {
    const items = [
      collectible({ id: "c1", moment: { ...collectible().moment, id: "m1" } }),
      collectible({ id: "c2", moment: { ...collectible().moment, id: "m2" } }),
      collectible({
        id: "c3",
        drop: { ...collectible().drop, id: "d2", title: "Solo", momentCount: 3 },
      }),
    ];
    const groups = groupCollectiblesByDrop(items);
    expect(groups).toHaveLength(2);
    const first = groups.find((g) => g.dropId === "d1")!;
    expect(first.items).toHaveLength(2);
    expect(first.complete).toBe(true);
    const second = groups.find((g) => g.dropId === "d2")!;
    expect(second.items).toHaveLength(1);
    expect(second.complete).toBe(false);
  });

  it("formats acquisition dates and tolerates bad input", () => {
    expect(formatAcquiredAt("2026-07-11T10:00:00.000Z", tDrops)).toMatch(/^Acquired /);
    expect(formatAcquiredAt(null, tDrops)).toBeNull();
    expect(formatAcquiredAt("not-a-date", tDrops)).toBeNull();
  });
});

describe("PunchlineInventory states", () => {
  it("renders the signed-out and empty states", () => {
    const signedOut = renderToStaticMarkup(
      <PunchlineInventory items={[]} loading={false} signedIn={false} />,
    );
    expect(signedOut).toContain("Sign in");

    const empty = renderToStaticMarkup(
      <PunchlineInventory items={[]} loading={false} signedIn={true} />,
    );
    expect(empty).toContain("No moments yet");
    expect(empty).toContain("/catalog");
  });

  it("renders owned cards with edition, set progress, and release link", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <PunchlineInventory
          items={[collectible()]}
          loading={false}
          signedIn={true}
        />
      </ToastProvider>,
    );
    expect(html).toContain("Edition #4 of 100");
    expect(html).toContain("You own 1 of 2");
    expect(html).toContain("/release/r1");
    expect(html).toContain("The Artist");
  });

  it("offers a tailored share of the owned edition (#1917)", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <PunchlineInventory items={[collectible()]} loading={false} signedIn={true} />
      </ToastProvider>,
    );
    const xHref = decodeURIComponent(html.match(/href="(https:\/\/x\.com[^"]+)"/)?.[1] ?? "");
    expect(xHref).toContain("edition №4 of 100");
    expect(xHref).toContain("?c=");
    expect(xHref).toContain("utm_campaign=collectible_share");
  });
});

describe("tailored collectible shares in the collect module (#1917)", () => {
  const track = { title: "Track One", artist: "The Artist", releaseId: "r1" };
  const xText = (html: string) =>
    new URL((html.match(/href="(https:\/\/x\.com[^"]+)"/)?.[1] ?? "").replace(/&amp;/g, "&"))
      .searchParams.get("text") ?? "";

  it("prominently offers sharing the edition just collected, with the pride link", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <CollectedShareAction
          drop={drop()}
          moment={moment({ priceCents: 250 })}
          track={track}
          edition={{ collectibleId: "c9", editionNumber: 9, pricePaidCents: 250, held: false }}
          editionsLeft={10}
          prominent
        />
      </ToastProvider>,
    );
    expect(html).toContain("Share edition №9");
    expect(html).toContain("punchline-btn-primary");
    expect(html).toContain("c%3Dc9");
    expect(xText(html)).toContain("I collected edition №9 of 100 on Resonate.");
    expect(xText(html)).toContain("at least 85% of the sale");
  });

  it("never makes the sale claim for a free claim", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <CollectedShareAction
          drop={drop()}
          moment={moment()}
          track={track}
          edition={{ collectibleId: "c1", editionNumber: 1, pricePaidCents: 0, held: false }}
          editionsLeft={10}
          prominent={false}
        />
      </ToastProvider>,
    );
    expect(html).toContain(">Share<");
    expect(xText(html)).toContain("Free to collect while editions last.");
    expect(xText(html)).not.toContain("85%");
  });

  it("renders a drop share with honest price copy, linking the release", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <DropShareAction
          drop={drop({ moments: [moment({ priceCents: 199 })] })}
          track={track}
          collectedCount={(m) => m.collectedCount}
        />
      </ToastProvider>,
    );
    expect(html).toContain("Share this drop");
    expect(html).toContain("%2Frelease%2Fr1%3Ffocus%3Dmoments");
    expect(xText(html)).toContain("$1.99 an edition.");
    expect(xText(html)).toContain("at least 85% of each sale");
  });

  it("hides the drop share when the track has no public release", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <DropShareAction drop={drop()} track={{ ...track, releaseId: "" }} collectedCount={() => 0} />
      </ToastProvider>,
    );
    expect(html).toBe("");
  });
});

describe("PunchlineBonusReveal (#488)", () => {
  it("renders the note and the play control when a clip exists", () => {
    const html = renderToStaticMarkup(
      <PunchlineBonusReveal
        reward={{
          kind: "bonus_clip",
          startMs: 2000,
          endMs: 6000,
          message: "Just for you",
          clipAssetUri: "/catalog/stems/bonus.mp3/blob",
        }}
        playing={false}
        onPlay={() => undefined}
        onStop={() => undefined}
      />,
    );
    expect(html).toContain("Set bonus unlocked");
    expect(html).toContain("Just for you");
    expect(html).toContain("Play bonus clip");
  });

  it("renders without message or clip gracefully", () => {
    const html = renderToStaticMarkup(
      <PunchlineBonusReveal
        reward={null}
        playing={false}
        onPlay={() => undefined}
        onStop={() => undefined}
      />,
    );
    expect(html).toContain("Set bonus unlocked");
    expect(html).not.toContain("Play bonus clip");
  });
});
