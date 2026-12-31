import { describe, expect, it } from "vitest";
import { isSecondaryItemActive, sidebarDestinations } from "./Sidebar";
import { ALL_SURFACES_OFF, PRODUCT_SURFACE_NAMES } from "../../lib/productSurfaces";
import en from "../../i18n/messages/en.json";

const ALL_ON = Object.fromEntries(PRODUCT_SURFACE_NAMES.map((name) => [name, true]));

// Items carry message keys (#838); read them as the English labels a person sees.
const label = (item: { labelKey: keyof typeof en.Navigation.items }) => en.Navigation.items[item.labelKey];

describe("sidebar destinations (#2663)", () => {
  it("offers a listener the everyday destinations, Community included while it is on", () => {
    const { primary, artist, account } = sidebarDestinations({ isArtist: false, surfaces: ALL_ON });
    const names = [...primary, ...artist, ...account].map(label);
    expect(names).toEqual(["Home", "Catalog", "AI DJ", "Player", "Library", "Shows", "Drops", "Crates & Stems", "Community", "Create with AI", "Settings", "User Guide"]);
    expect(names).not.toContain("Wallet");
    expect(names).not.toContain("Disputes");
  });

  it("adds Install app for a phone or tablet only, while its surface is on (#3117)", () => {
    const names = (input: Parameters<typeof sidebarDestinations>[0]) => sidebarDestinations(input).account.map(label);
    expect(names({ isArtist: false, surfaces: ALL_ON, installOffered: true })).toEqual(["Settings", "User Guide", "Install app"]);
    expect(names({ isArtist: false, surfaces: ALL_ON })).not.toContain("Install app");
    expect(names({ isArtist: false, surfaces: { ...ALL_ON, desktopApp: false }, installOffered: true })).not.toContain("Install app");
  });

  it("lists the AI DJ right after Catalog, which stays right under Home (#2746)", () => {
    const { primary } = sidebarDestinations({ isArtist: false, surfaces: ALL_SURFACES_OFF });
    expect(primary.map(label).slice(0, 3)).toEqual(["Home", "Catalog", "AI DJ"]);
    expect(primary.find((item) => label(item) === "AI DJ")?.href).toBe("/dj");
  });

  it("adds Sonic Radar after Library once it has discoveries, and only while its surface is on", () => {
    const withRadar = sidebarDestinations({ isArtist: false, surfaces: ALL_ON, hasDiscoveries: true });
    expect(withRadar.primary.map(label)).toEqual(["Home", "Catalog", "AI DJ", "Player", "Library", "Sonic Radar", "Shows", "Drops", "Crates & Stems", "Community", "Create with AI"]);
    const switchedOff = sidebarDestinations({ isArtist: false, surfaces: { ...ALL_ON, sonicRadar: false }, hasDiscoveries: true });
    expect(switchedOff.primary.map(label)).not.toContain("Sonic Radar");
  });

  it("adds the artist group for artists", () => {
    const { artist } = sidebarDestinations({ isArtist: true, surfaces: ALL_ON });
    expect(artist.map(label)).toEqual(["Upload", "My catalog", "Listings", "Analytics", "Disputes"]);
  });

  it("offers Create with AI once to listeners and artists, last of the shared entries (#3000)", () => {
    for (const isArtist of [false, true]) {
      const { primary, artist } = sidebarDestinations({ isArtist, surfaces: ALL_ON });
      expect(primary.map(label).at(-1)).toBe("Create with AI");
      expect(artist.map(label)).not.toContain("Create with AI");
    }
    const off = sidebarDestinations({ isArtist: false, surfaces: { ...ALL_ON, aiGeneration: false } });
    expect(off.primary.map(label)).not.toContain("Create with AI");
  });

  it("hides entries whose surface is switched off", () => {
    const { primary, artist } = sidebarDestinations({ isArtist: true, surfaces: ALL_SURFACES_OFF });
    expect(primary.map(label)).not.toContain("Community");
    expect(artist.map(label)).toEqual(["Upload", "My catalog", "Listings", "Analytics"]);
  });

  it("adds Resonance after Library during the season only", () => {
    const inSeason = sidebarDestinations({ isArtist: false, surfaces: ALL_ON, resonanceYear: 2026 });
    const names = inSeason.primary.map(label);
    expect(names.slice(0, 3)).toEqual(["Home", "Catalog", "AI DJ"]);
    expect(names[names.indexOf("Library") + 1]).toBe("Resonance");
    expect(inSeason.primary.find((item) => label(item) === "Resonance")).toMatchObject({ href: "/resonance", badge: "dot" });
    const offSeason = sidebarDestinations({ isArtist: false, surfaces: ALL_ON, resonanceYear: null });
    expect(offSeason.primary.map(label)).not.toContain("Resonance");
    const seen = sidebarDestinations({ isArtist: false, surfaces: ALL_ON, resonanceYear: 2026, resonanceSeen: true });
    expect(seen.primary.find((item) => label(item) === "Resonance")?.badge).toBeUndefined();
  });
});

describe("artist and account entries stay highlighted on their sub-pages", () => {
  it("matches the entry and its sub-pages, not look-alike paths", () => {
    expect(isSecondaryItemActive("/artist/catalog", "/artist/catalog")).toBe(true);
    expect(isSecondaryItemActive("/artist/upload/review", "/artist/upload")).toBe(true);
    expect(isSecondaryItemActive("/artist/catalogue", "/artist/catalog")).toBe(false);
    expect(isSecondaryItemActive("/help/sidebar", "/help")).toBe(true);
    expect(isSecondaryItemActive("/", "/help")).toBe(false);
  });
});
