import { BadRequestException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

/**
 * The artist consent choices (#2666). They live on the Artist row, next to
 * the existing `remixConsent`, so there is one source of truth; every change
 * is also written to `ArtistConsentChange` with who made it and from where.
 */
export const CONSENT_CHOICE_VALUES = {
  remixConsent: ["allowed", "disabled"],
  aiRemixApproval: ["required", "not_required"],
  aiSourceUse: ["allowed", "disabled"],
  stemListing: ["allowed", "disabled"],
  // #2826 "Agents and my music". Defaults: focus sessions allowed, licensing
  // by creator agents only on request, no AI use or training.
  assistantFocusUse: ["allowed", "disabled"],
  agentLicensing: ["ask", "disabled"],
  agentAiUse: ["ask", "never"],
} as const;

export type ConsentSetting = keyof typeof CONSENT_CHOICE_VALUES;
export const CONSENT_SETTINGS = Object.keys(CONSENT_CHOICE_VALUES) as ConsentSetting[];

/**
 * Choices the onboarding acceptance must state. The agent choices (#2826)
 * came later and keep their safe default when an older client leaves them out.
 */
const REQUIRED_AT_ACCEPTANCE: readonly ConsentSetting[] = ["remixConsent", "aiRemixApproval", "aiSourceUse", "stemListing"];

export type ConsentChoices = {
  remixConsent: "allowed" | "disabled";
  aiRemixApproval: "required" | "not_required";
  aiSourceUse: "allowed" | "disabled";
  stemListing: "allowed" | "disabled";
  assistantFocusUse: "allowed" | "disabled";
  agentLicensing: "ask" | "disabled";
  agentAiUse: "ask" | "never";
};

/** The artist columns the choices are read from. */
export type ConsentChoiceColumns = {
  remixConsent: string;
  aiRemixApproval: string;
  aiSourceUse: string;
  stemListing: string;
  assistantFocusUse: string;
  agentLicensing: string;
  agentAiUse: string;
};

/**
 * The choices the onboarding step offers before the artist changes anything:
 * remixing on, AI-assisted remixes of their work need their approval, no AI
 * use of their work, and stems not offered for sale until they decide to.
 */
export const SAFE_DEFAULT_CHOICES: ConsentChoices = {
  remixConsent: "allowed",
  aiRemixApproval: "required",
  aiSourceUse: "disabled",
  stemListing: "disabled",
  assistantFocusUse: "allowed",
  agentLicensing: "ask",
  agentAiUse: "never",
};

export type ConsentChangeSource = "onboarding" | "settings";

/** Read and validate a partial set of choices from a request body. */
export function parseConsentChoices(input: unknown, { requireAll }: { requireAll: boolean }): Partial<ConsentChoices> {
  const body = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: Partial<ConsentChoices> = {};
  for (const setting of CONSENT_SETTINGS) {
    const raw = body[setting];
    if (raw === undefined) {
      if (requireAll && REQUIRED_AT_ACCEPTANCE.includes(setting)) throw new BadRequestException(`${setting} is required`);
      continue;
    }
    const value = typeof raw === "string" ? raw.trim().toLowerCase() : raw;
    const allowed = CONSENT_CHOICE_VALUES[setting] as readonly string[];
    if (typeof value !== "string" || !allowed.includes(value)) {
      throw new BadRequestException(`${setting} must be ${allowed.join(" or ")}`);
    }
    (out as Record<string, string>)[setting] = value;
  }
  return out;
}

export function currentChoices(artist: ConsentChoiceColumns): ConsentChoices {
  return {
    remixConsent: artist.remixConsent === "disabled" ? "disabled" : "allowed",
    aiRemixApproval: artist.aiRemixApproval === "required" ? "required" : "not_required",
    aiSourceUse: artist.aiSourceUse === "disabled" ? "disabled" : "allowed",
    stemListing: artist.stemListing === "disabled" ? "disabled" : "allowed",
    // Unknown values fall back to the more protective choice.
    assistantFocusUse: artist.assistantFocusUse === "disabled" ? "disabled" : "allowed",
    agentLicensing: artist.agentLicensing === "ask" ? "ask" : "disabled",
    agentAiUse: artist.agentAiUse === "ask" ? "ask" : "never",
  };
}

/**
 * Write the changed choices to the artist and one history row per change, in
 * the caller's transaction. With `recordUnchanged` (accepting the agreement),
 * every given choice gets a row, so the record shows exactly what the artist
 * confirmed alongside that version. Returns the rows written.
 */
export async function applyConsentChoices(
  tx: Prisma.TransactionClient,
  artist: { id: string } & ConsentChoiceColumns,
  userId: string,
  choices: Partial<ConsentChoices>,
  source: ConsentChangeSource,
  { now = new Date(), recordUnchanged = false }: { now?: Date; recordUnchanged?: boolean } = {},
): Promise<Array<{ setting: ConsentSetting; previous: string; next: string }>> {
  const before = currentChoices(artist);
  const changes = CONSENT_SETTINGS.filter(
    (setting) => choices[setting] !== undefined && (recordUnchanged || choices[setting] !== before[setting]),
  ).map((setting) => ({ setting, previous: before[setting], next: choices[setting] as string }));
  if (changes.length === 0) return [];
  const updates = changes.filter((c) => c.previous !== c.next);
  if (updates.length > 0) {
    await tx.artist.update({
      where: { id: artist.id },
      data: Object.fromEntries(updates.map((c) => [c.setting, c.next])),
    });
  }
  await tx.artistConsentChange.createMany({
    data: changes.map((c) => ({
      artistId: artist.id,
      userId,
      setting: c.setting,
      previousValue: c.previous,
      value: c.next,
      source,
      changedAt: now,
    })),
  });
  return changes;
}
