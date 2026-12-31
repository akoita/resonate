import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../i18n/messages/en.json";
import type { Release } from "../../lib/api";
import { HomePlayHero } from "./HomePlayHero";

vi.mock("../../lib/playerContext", () => ({
  usePlayer: () => ({ queue: [], currentTrack: null, queueSource: null, isPlaying: false, togglePlay: vi.fn() }),
}));

const release = (id: string) =>
  ({ id, title: `Album ${id}`, primaryArtist: "Lune Mercier", artworkMimeType: "image/png", tracks: [{ id: `t-${id}`, title: `Song ${id}` }] }) as unknown as Release;

const render = (set: Release[], guest = false) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en}>
      <HomePlayHero set={set} onPlay={() => {}} guest={guest} />
    </NextIntlClientProvider>,
  );

describe("HomePlayHero (#3026)", () => {
  it("leads with one Play button that names the first song", () => {
    const html = render([release("a"), release("b")]);
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Play a first set"');
    expect(html).toContain("2 songs from the artists on Resonate.");
    expect(html).toContain("Starts with Song a by Lune Mercier");
  });

  it("tells a signed-out visitor no account is needed, and nobody else", () => {
    expect(render([release("a")], true)).toContain("No account needed");
    expect(render([release("a")])).not.toContain("No account needed");
  });

  it("says so plainly when the catalog is empty, with a next step and no Play", () => {
    const html = render([]);
    expect(html).toContain("There is nothing to play in the catalog yet.");
    expect(html).toContain('href="/artist/upload"');
    expect(html).not.toContain("<button");
  });
});
