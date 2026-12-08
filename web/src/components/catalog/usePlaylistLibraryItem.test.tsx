import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePlaylistLibraryItem } from "./usePlaylistLibraryItem";

const auth = { token: "tok" as string | null, userId: "me" as string | null };
let saved = new Map<string, string>();

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("../ui/Toast", () => ({ useToast: () => ({ addToast: vi.fn() }) }));
vi.mock("../../lib/savedPlaylistIndex", () => ({
  useSavedPlaylistIndex: () => saved,
  setSavedPlaylistEntry: vi.fn(),
}));

function Probe({ ownerUserId }: { ownerUserId: string }) {
  const item = usePlaylistLibraryItem({ id: "pl-1", name: "Night Drive", ownerUserId });
  return <span>{item ? item.label : "none"}</span>;
}

describe("usePlaylistLibraryItem", () => {
  beforeEach(() => {
    auth.token = "tok";
    auth.userId = "me";
    saved = new Map();
  });

  it("offers Add to Library on someone else's playlist", () => {
    expect(renderToStaticMarkup(<Probe ownerUserId="ada" />)).toContain("Add to Library");
  });

  it("offers Remove from Library once saved", () => {
    saved = new Map([["pl-1", "sv-1"]]);
    expect(renderToStaticMarkup(<Probe ownerUserId="ada" />)).toContain("Remove from Library");
  });

  it("offers nothing on the listener's own playlist", () => {
    expect(renderToStaticMarkup(<Probe ownerUserId="me" />)).toContain("none");
  });

  it("still offers Add to Library when signed out (it prompts to sign in)", () => {
    auth.token = null;
    auth.userId = null;
    expect(renderToStaticMarkup(<Probe ownerUserId="ada" />)).toContain("Add to Library");
  });
});
