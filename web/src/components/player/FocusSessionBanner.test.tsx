import { describe, expect, it, vi } from "vitest";
import type { AssistantFocusSession } from "../../lib/api";

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ status: "unauthenticated", token: null, sessionChecked: true }) }));
vi.mock("../ui/Toast", () => ({ useToast: () => ({ addToast: vi.fn() }) }));
vi.mock("../../lib/playerContext", () => ({ usePlayer: () => ({ stop: vi.fn() }) }));

import { focusArtistsLine, focusChoicesLabel, minutesLeft } from "./FocusSessionBanner";
import { testTranslator } from "../../i18n/testTranslator";

const session: AssistantFocusSession = {
  id: "s1",
  state: "playing",
  minutes: 50,
  energy: "low",
  vocals: false,
  trackCount: 12,
  startedAt: "2026-12-02T10:00:00.000Z",
  endsAt: "2026-12-02T10:50:00.000Z",
  minutesLeft: 50,
  endReason: null,
  artists: [
    { artistId: "a1", name: "Night Signals", trackCount: 2, url: null },
    { artistId: "a2", name: "Ada Mix", trackCount: 2, url: null },
    { artistId: "a3", name: "Low Tide", trackCount: 1, url: null },
    { artistId: "a4", name: "Field Notes", trackCount: 1, url: null },
  ],
};

describe("focus session banner (#2824)", () => {
  it("labels the listener's choices", () => {
    expect(focusChoicesLabel(session, testTranslator("FocusSession"))).toBe("50 min · Instrumental · Low energy");
    expect(focusChoicesLabel({ ...session, vocals: true, energy: null }, testTranslator("FocusSession"))).toBe("50 min · With vocals");
  });

  it("counts down from the end time and never below zero", () => {
    expect(minutesLeft(session, Date.parse("2026-12-02T10:20:30.000Z"))).toBe(30);
    expect(minutesLeft(session, Date.parse("2026-12-02T11:00:00.000Z"))).toBe(0);
  });

  it("names the artists of the set, briefly", () => {
    expect(focusArtistsLine(session, testTranslator("FocusSession"))).toBe("Artists in this set: Night Signals, Ada Mix, Low Tide and 1 more.");
    expect(focusArtistsLine({ ...session, artists: [] }, testTranslator("FocusSession"))).toBe("");
  });
});
