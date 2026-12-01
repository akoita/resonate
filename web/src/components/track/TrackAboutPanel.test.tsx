import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { TrackAbout } from "../../lib/api";

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ token: null, connect: vi.fn() }) }));
vi.mock("../artist/FollowArtistButton", () => ({
  FollowArtistButton: ({ artistId }: { artistId: string }) => <button data-follow={artistId}>Follow</button>,
}));

import { TrackAboutPanel, TrackAboutView } from "./TrackAboutPanel";

function about(overrides: Partial<TrackAbout> = {}): TrackAbout {
  return {
    trackId: "trk-1",
    title: { value: "Night Swim", source: "release" },
    artists: {
      value: [
        { name: "Ama", artistId: "art-1", role: "primary" },
        { name: "Lina", artistId: null, role: "featured" },
      ],
      source: "credits",
    },
    release: { value: { id: "rel-1", title: "Tides" }, source: "release" },
    year: { value: 2024, source: "release" },
    label: { value: null, source: "release" },
    genre: { value: "Afrobeat", source: "release" },
    tempoBpm: { value: 118, source: "measurement" },
    key: { value: null, source: "measurement" },
    energy: { value: "medium", source: "measurement" },
    aiDisclosure: { value: "NONE", source: "artist_declaration" },
    artistNote: { value: { artistId: "art-1", name: "Ama", text: "Warm late-night music." }, source: "artist_profile" },
    pick: { value: { reasons: ["Matches your Afrobeat mix."], curatedBy: "rules" }, source: "pick_note" },
    show: { value: { id: "show-1", slug: "ama-live", title: "Ama live", city: "Lagos", country: "NG" }, source: "shows" },
    ...overrides,
  };
}

describe("TrackAboutView (#2771)", () => {
  it("shows credits with links, facts with their sources and unknowns as not known yet", () => {
    const html = renderToStaticMarkup(<TrackAboutView about={about()} source="test" />);
    expect(html).toContain('href="/artist/art-1"');
    expect(html).toContain("feat. <span>Lina</span>");
    expect(html).toContain('data-follow="art-1"');
    expect(html).toContain("Warm late-night music.");
    expect(html).toContain("From Ama&#x27;s profile");
    expect(html).toContain('href="/release/rel-1"');
    expect(html).toContain("118 BPM");
    expect(html).toContain("Measured from the full mix");
    expect(html).toContain("From the release details the artist entered");
    expect(html.match(/Not known yet/g)).toHaveLength(2); // label and key
    expect(html).toContain("Why the DJ&#x27;s rules picked it for you");
    expect(html).toContain('href="/shows/show-1"');
  });

  it("leaves out the note, pick and show when there are none", () => {
    const html = renderToStaticMarkup(
      <TrackAboutView
        about={about({
          artistNote: { value: null, source: "artist_profile" },
          pick: { value: null, source: "pick_note" },
          show: { value: null, source: "shows" },
        })}
        source="test"
      />,
    );
    expect(html).not.toContain("profile</figcaption>");
    expect(html).not.toContain("picked it for you");
    expect(html).not.toContain("/shows/");
    expect(html).not.toContain('href="/player"');
  });

  it("links to Now Playing for Save and Add to playlist away from it", () => {
    const html = renderToStaticMarkup(<TrackAboutView about={about()} source="test" nowPlayingLink />);
    expect(html).toContain('href="/player"');
  });

  it("starts closed and loads nothing until opened", () => {
    const html = renderToStaticMarkup(<TrackAboutPanel trackId="trk-1" source="test" />);
    expect(html).toContain("<details");
    expect(html).not.toContain("<details open");
    expect(html).toContain("About this track");
  });
});

describe("the artist's track note (#2794)", () => {
  it("shows the note first, labelled as the artist's, with a report link", () => {
    const html = renderToStaticMarkup(
      <TrackAboutView
        about={about({ trackNote: { value: { name: "Ama", text: "Recorded in one take." }, source: "artist_note" } })}
        source="test"
      />,
    );
    expect(html).toContain("Recorded in one take.");
    expect(html).toContain("Ama, about this track");
    expect(html).toContain('href="/report?release=rel-1&amp;track=trk-1"');
    expect(html.indexOf("Recorded in one take.")).toBeLessThan(html.indexOf("Warm late-night music."));
  });

  it("shows nothing for a missing or older response", () => {
    expect(renderToStaticMarkup(<TrackAboutView about={about()} source="test" />)).not.toContain("about this track");
    expect(
      renderToStaticMarkup(<TrackAboutView about={about({ trackNote: { value: null, source: "artist_note" } })} source="test" />),
    ).not.toContain("Report this note");
  });
});

describe("the artist's recorded intro (#2795)", () => {
  it("offers the intro to play, with its source and a report link", () => {
    const html = renderToStaticMarkup(
      <TrackAboutView about={about({ intro: { value: { name: "Ama", durationMs: 8_200 }, source: "artist_intro" } })} source="test" />,
    );
    expect(html).toContain("Ama recorded an intro · 8 s");
    expect(html).toMatch(/<audio[^>]*preload="none"[^>]*src="[^"]*\/catalog\/tracks\/trk-1\/intro\/audio"/);
    expect(html).toContain("Recorded by the artist in their own voice");
    expect(html).toContain("Report this intro");
  });

  it("shows no player without an intro", () => {
    expect(renderToStaticMarkup(<TrackAboutView about={about()} source="test" />)).not.toContain("<audio");
  });
});
