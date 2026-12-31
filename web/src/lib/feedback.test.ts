import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FEEDBACK_PROMPT_COOLDOWN_MS,
  RELEASE_LIVE_WINDOW_MS,
  closeFeedbackMoment,
  feedbackPage,
  getFeedbackMoment,
  isNewlyLive,
  markFeedbackAsked,
  offerFeedbackMoment,
  parseFeedbackPromptState,
  setFeedbackPromptOff,
} from "./feedback";

const consent = vi.hoisted(() => ({ known: true, needsDecision: false }));
vi.mock("./analyticsConsent", () => ({ getAnalyticsConsentState: () => consent }));

describe("feedbackPage", () => {
  it("keeps the kind of page and drops what it was about", () => {
    expect(feedbackPage("/", {})).toBe("/");
    expect(feedbackPage("/artist/upload", {})).toBe("/artist/upload");
    expect(feedbackPage("/release/3f2a-1", { id: "3f2a-1" })).toBe("/release/[id]");
    expect(feedbackPage("/catalog/artists/Nina%20S", { name: "Nina%20S" })).toBe("/catalog/artists/[name]");
    expect(feedbackPage("/resonance/s/tok/two", { token: "tok", story: "two" })).toBe("/resonance/s/[token]/[story]");
    expect(feedbackPage("/x/a/b", { slug: ["a", "b"] })).toBe("/x/[slug]/[slug]");
  });

  it("never passes on a segment it can't name", () => {
    expect(feedbackPage("/release/0xABC123", null)).toBe("/release/[value]");
    expect(feedbackPage("/a/%E0%A4%A", null)).toBe("/a/[value]");
  });
});

describe("the question the app asks by itself", () => {
  const now = 1_800_000_000_000;
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
    closeFeedbackMoment();
  });

  it("asks about each moment once, at most one a week", () => {
    offerFeedbackMoment("dj_session", now);
    expect(getFeedbackMoment()).toBe("dj_session");
    markFeedbackAsked("dj_session", now);
    closeFeedbackMoment();
    offerFeedbackMoment("release_live", now + FEEDBACK_PROMPT_COOLDOWN_MS - 1);
    expect(getFeedbackMoment()).toBeNull();
    offerFeedbackMoment("release_live", now + FEEDBACK_PROMPT_COOLDOWN_MS);
    expect(getFeedbackMoment()).toBe("release_live");
    closeFeedbackMoment();
    offerFeedbackMoment("dj_session", now + 10 * FEEDBACK_PROMPT_COOLDOWN_MS);
    expect(getFeedbackMoment()).toBeNull();
  });

  it("stops for good when turned off, and asks nothing it can't remember", () => {
    offerFeedbackMoment("dj_session", now);
    setFeedbackPromptOff(true);
    expect(getFeedbackMoment()).toBeNull();
    offerFeedbackMoment("release_live", now);
    expect(getFeedbackMoment()).toBeNull();
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); } });
    offerFeedbackMoment("release_live", now);
    expect(getFeedbackMoment()).toBeNull();
  });

  it("doesn't queue up behind the usage question", () => {
    consent.needsDecision = true;
    offerFeedbackMoment("release_live", now);
    consent.needsDecision = false;
    expect(getFeedbackMoment()).toBeNull();
  });

  it("reads damaged storage as never asked", () => {
    for (const raw of [null, "{", "3", '{"asked":["other"],"lastAskedAt":"x"}']) {
      expect(parseFeedbackPromptState(raw)).toEqual({ off: false, asked: [], lastAskedAt: null });
    }
  });

  it("counts only a recent release that is out", () => {
    const createdAt = new Date(now - 1000).toISOString();
    expect(isNewlyLive({ status: "ready", createdAt }, now)).toBe(true);
    expect(isNewlyLive({ status: "processing", createdAt }, now)).toBe(false);
    expect(isNewlyLive({ status: "published", createdAt: new Date(now - RELEASE_LIVE_WINDOW_MS).toISOString() }, now)).toBe(false);
  });
});
