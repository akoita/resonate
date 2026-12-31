import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { TrackCover, savedPlaylistMeta } from "./SavedPlaylistsSection";
import { SAVED_PLAYLISTS_CHANGED_EVENT, notifySavedPlaylistsChanged, subscribeSavedPlaylistsChanged } from "../../lib/savedPlaylistsEvents";
import { testTranslator } from "../../i18n/testTranslator";

describe("Saved playlists in the Playlists panel", () => {
  it("says whose a saved playlist is and how many tracks it has", () => {
    expect(savedPlaylistMeta({ available: true, ownerDisplayName: " Bouba ", trackCount: 19 }, testTranslator("SavedPlaylists"))).toBe("by Bouba · 19 tracks");
    expect(savedPlaylistMeta({ available: true, ownerDisplayName: null, trackCount: 1 }, testTranslator("SavedPlaylists"))).toBe("Public playlist · 1 track");
    expect(savedPlaylistMeta({ available: false, ownerDisplayName: "Bouba", trackCount: 4 }, testTranslator("SavedPlaylists"))).toBe("Unavailable");
  });

  it("shows a track's cover, or a note glyph without one", () => {
    const withCover = renderToStaticMarkup(<TrackCover url="https://example.test/a.jpg" />);
    expect(withCover).toContain('class="gpp-track-cover"');
    expect(withCover).toContain("--cover:url(&quot;https://example.test/a.jpg&quot;)");
    const without = renderToStaticMarkup(<TrackCover url={null} />);
    expect(without).toContain("gpp-track-cover--empty");
    expect(without).toContain("<svg");
  });

  it("tells open lists when a playlist is saved or removed elsewhere", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    try {
      const listener = vi.fn();
      const unsubscribe = subscribeSavedPlaylistsChanged(listener);
      notifySavedPlaylistsChanged();
      expect(listener).toHaveBeenCalledTimes(1);
      unsubscribe();
      target.dispatchEvent(new Event(SAVED_PLAYLISTS_CHANGED_EVENT));
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
