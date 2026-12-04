import { afterEach, describe, expect, it, vi } from "vitest";
import { showcaseFeaturesUrl, showcaseSiteUrl } from "./showcase";

afterEach(() => vi.unstubAllEnvs());

describe("showcase site links", () => {
  it("are absent when no showcase site is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SHOWCASE_URL", "");
    expect(showcaseSiteUrl()).toBeNull();
    expect(showcaseFeaturesUrl()).toBeNull();
  });

  it("ignore a value that is not an http(s) address", () => {
    vi.stubEnv("NEXT_PUBLIC_SHOWCASE_URL", "javascript:alert(1)");
    expect(showcaseSiteUrl()).toBeNull();
  });

  it("point at the site and its features page", () => {
    vi.stubEnv("NEXT_PUBLIC_SHOWCASE_URL", " https://site.example.test/ ");
    expect(showcaseSiteUrl()).toBe("https://site.example.test/");
    expect(showcaseFeaturesUrl()).toBe("https://site.example.test/features/");
  });
});
