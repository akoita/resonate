import { describe, expect, it } from "vitest";
import {
  PARTICIPATION_CHOICES,
  changedChoices,
  choiceIsOn,
  describeChange,
  groupStateLine,
  withChoice,
} from "./participationChoices";

const SAFE = {
  remixConsent: "allowed",
  aiRemixApproval: "required",
  aiSourceUse: "disabled",
  stemListing: "disabled",
  assistantFocusUse: "allowed",
  agentLicensing: "ask",
  agentAiUse: "never",
} as const;

describe("participation choices", () => {
  it("lists the AI choices last in each group", () => {
    const music = PARTICIPATION_CHOICES.filter((c) => c.group === "music").map((c) => c.setting);
    expect(music.slice(-2).sort()).toEqual(["aiRemixApproval", "aiSourceUse"]);
    const agents = PARTICIPATION_CHOICES.filter((c) => c.group === "agents").map((c) => c.setting);
    expect(agents).toEqual(["assistantFocusUse", "agentLicensing", "agentAiUse"]);
  });

  it("starts the agent choices safe: focus on, licensing on request, AI never (#2826)", () => {
    expect(choiceIsOn(SAFE, "assistantFocusUse")).toBe(true);
    expect(choiceIsOn(SAFE, "agentLicensing")).toBe(true);
    expect(choiceIsOn(SAFE, "agentAiUse")).toBe(false);
    expect(withChoice(SAFE, "agentAiUse", true).agentAiUse).toBe("ask");
    expect(describeChange({ setting: "agentAiUse", previousValue: "never", value: "ask" }))
      .toBe("Let agents ask to use my music with AI or for training: off → on");
  });

  it("reads and flips a choice", () => {
    expect(choiceIsOn(SAFE, "aiRemixApproval")).toBe(true);
    expect(choiceIsOn(SAFE, "stemListing")).toBe(false);
    const next = withChoice(SAFE, "stemListing", true);
    expect(next.stemListing).toBe("allowed");
    expect(withChoice(next, "aiRemixApproval", false).aiRemixApproval).toBe("not_required");
  });

  it("sends only what changed", () => {
    expect(changedChoices(SAFE, SAFE)).toEqual({});
    expect(changedChoices(SAFE, withChoice(SAFE, "aiSourceUse", true))).toEqual({ aiSourceUse: "allowed" });
  });

  it("describes a history line in plain words", () => {
    expect(describeChange({ setting: "stemListing", previousValue: "disabled", value: "allowed" }))
      .toBe("Offer my stems as collectibles: off → on");
    expect(describeChange({ setting: "remixConsent", previousValue: null, value: "allowed" }))
      .toContain("not set → on");
  });

  it("names every folded agent choice with its state, defaults included (#3031)", () => {
    expect(groupStateLine(SAFE, "agents")).toBe(
      "Assistant focus sessions: on · Licensing requests: on · AI and training requests: off",
    );
  });
});
