/** What a listener who is not signed in meets when they add a song to a playlist. */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalTrack } from "../../lib/localLibrary";

const auth = { token: null as string | null, sessionChecked: true, login: vi.fn() };
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("../ui/Toast", () => ({ useToast: () => ({ addToast: vi.fn() }) }));

import { AddToPlaylistModal } from "./AddToPlaylistModal";

const track = { id: "t1", title: "Slow Tide" } as LocalTrack;
const render = () => renderToStaticMarkup(<AddToPlaylistModal tracks={[track]} onClose={() => {}} />);

describe("AddToPlaylistModal", () => {
  beforeEach(() => {
    auth.token = null;
    auth.sessionChecked = true;
  });

  it("asks a signed-out listener to sign in, with a way to create an account", () => {
    const html = render();
    expect(html).toContain("Sign in to make playlists");
    expect(html).toContain("Create account");
    expect(html).not.toContain("New Playlist");
  });

  it("lets a signed-in listener pick or make a playlist", () => {
    auth.token = "token";
    const html = render();
    expect(html).toContain("New Playlist");
    expect(html).toContain("No playlists yet");
    expect(html).not.toContain("Sign in to make playlists");
  });

  it("does not turn a listener away while their session is still being read", () => {
    auth.sessionChecked = false;
    expect(render()).toContain("New Playlist");
  });
});
