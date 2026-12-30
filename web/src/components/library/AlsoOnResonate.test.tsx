/**
 * #3180: what the listener sees before their own files give way to the
 * artists' releases, and after. The decisions behind the screen (what is
 * ticked, what is sent) are tested in `lib/catalogSwapReview.test.ts`.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ token: "session-token" as string | null }));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ token: session.token, userId: "user-1" }) }));
vi.mock("../../lib/api", () => ({
    API_BASE: "https://api.test",
    listCatalogMatchesAPI: vi.fn(),
    declineCatalogMatchesAPI: vi.fn(),
}));
vi.mock("../../lib/catalogSwaps", () => ({ restoreOwnFiles: vi.fn(), swapForArtistVersions: vi.fn() }));
// The shared shell waits for the browser before it shows anything: here it is its content.
vi.mock("./LocalFileDialogs", () => ({
    DialogShell: ({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) => (
        <div role="dialog"><h2>{title}</h2>{children}<footer>{footer}</footer></div>
    ),
}));
vi.mock("next/link", () => ({
    default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import type { CatalogMatch } from "../../lib/api";
import type { LocalTrack } from "../../shared/player/track";
import { AlsoOnResonate, ReviewDialog, SwitchedDialog } from "./AlsoOnResonate";

const match = (over: Partial<CatalogMatch> & Pick<CatalogMatch, "trackId">): CatalogMatch => ({
    catalogTrackId: `released_${over.trackId}`,
    releaseId: "rel_night",
    title: "Moonlight",
    artist: "Zoé Lune",
    releaseTitle: "Night LP",
    position: 1,
    duration: 185,
    artworkPath: "/catalog/releases/rel_night/artwork",
    own: { title: "Moonlight", artist: "Zoé Lune", album: "Night LP", duration: 185 },
    confidence: "sure",
    reason: "names",
    namesDiffer: false,
    inLibrary: false,
    ...over,
});
const file = (id: string, title: string): LocalTrack => ({
    id, title, artist: "Zoé Lune", album: null, source: "local", createdAt: "2026-01-01T00:00:00Z",
    replacedBy: { catalogTrackId: `released_${id}` },
} as LocalTrack);
const ticked = (html: string) => [...html.matchAll(/<input type="checkbox"[^>]*>/g)].map((input) => input[0].includes('checked=""'));

beforeEach(() => {
    session.token = "session-token";
});

describe("the line in the Library", () => {
    it("shows nothing to a signed-out visitor, and nothing when there is nothing to say", () => {
        session.token = null;
        expect(renderToStaticMarkup(<AlsoOnResonate ownSongs={3} replacedFiles={[file("local_1", "Moonlight")]} />)).toBe("");
        session.token = "session-token";
        expect(renderToStaticMarkup(<AlsoOnResonate ownSongs={3} />)).toBe("");
    });

    it("says how many files an artist's version plays for, with the way back", () => {
        const html = renderToStaticMarkup(<AlsoOnResonate ownSongs={0} replacedFiles={[file("local_1", "Moonlight"), file("local_2", "Tide")]} />);
        expect(html).toContain("2 of your own songs play the artist’s version.");
        expect(html).toContain("Manage");
    });
});

describe("the review", () => {
    const matches = [
        match({ trackId: "local_1" }),
        match({ trackId: "local_2", title: "Tide", position: 2, reason: "sound", namesDiffer: true, own: { title: "track 02", artist: null, album: null, duration: 201 } }),
        match({ trackId: "local_3", title: "Harbour", releaseId: "rel_sea", releaseTitle: "Sea EP", confidence: "likely", namesDiffer: true, own: { title: "Harbor", artist: "Zoe Lune", album: null, duration: 240 } }),
        match({ trackId: "local_4", title: "Ember", artist: "Kito", releaseId: "rel_fire", releaseTitle: "Fire", confidence: "check", own: { title: "Embers", artist: "Kito", album: null, duration: 200 } }),
    ];
    const html = renderToStaticMarkup(<ReviewDialog matches={matches} token="t" onClose={() => undefined} />);

    it("ticks what nobody would doubt, and never the doubtful song", () => {
        // Select all, the two-song release, its two songs, the single song, then the doubt.
        expect(ticked(html)).toEqual([true, true, true, true, true, false]);
        expect(html).toContain("Switch 3 songs");
    });

    it("groups the songs by release, with the release's cover and a link to it", () => {
        expect(html).toContain('aria-label="Night LP"');
        expect(html).toContain('src="https://api.test/catalog/releases/rel_night/artwork"');
        expect(html.indexOf("Night LP")).toBeLessThan(html.indexOf("Sea EP"));
    });

    it("says why a file with other names is the same recording", () => {
        expect(html).toContain("Same recording");
        expect(html).toContain("track 02");
        expect(html).toContain("Zoe Lune · Harbor");
    });

    it("sets the doubtful song apart, with a way to hear it and to say no", () => {
        const doubts = html.slice(html.indexOf("Have a look first"));
        expect(doubts).toContain("Ember");
        expect(doubts).toContain("Kito · Embers");
        expect(doubts).toContain("Not the same song");
        expect(doubts).not.toContain("Harbour");
    });

    it("offers nothing to switch when every match is a doubt", () => {
        const onlyDoubt = renderToStaticMarkup(<ReviewDialog matches={[matches[3]]} token="t" onClose={() => undefined} />);
        expect(ticked(onlyDoubt)).toEqual([false]);
        expect(onlyDoubt).toMatch(/<button[^>]*disabled=""[^>]*>Nothing ticked<\/button>/);
    });

    it("shows a text name as text", () => {
        const odd = renderToStaticMarkup(<ReviewDialog matches={[match({ trackId: "local_9", title: "<img src=x onerror=alert(1)>" })]} token="t" onClose={() => undefined} />);
        expect(odd).not.toContain("<img src=x");
    });
});

describe("the files an artist's version plays for", () => {
    it("lists each with a way back, and one way back for all", () => {
        const html = renderToStaticMarkup(<SwitchedDialog files={[file("local_1", "Moonlight"), file("local_2", "Tide")]} token="t" onClose={() => undefined} />);
        expect(html).toContain("Moonlight");
        expect(html).toContain('aria-label="Use my file for Moonlight"');
        expect(html).toContain("Use my files for all");
    });

    it("has no way back for all with a single file", () => {
        const html = renderToStaticMarkup(<SwitchedDialog files={[file("local_1", "Moonlight")]} token="t" onClose={() => undefined} />);
        expect(html).not.toContain("Use my files for all");
    });
});
