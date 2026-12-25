import type { ParticipationConsentChoices } from "./api";

export type ChoiceSetting = keyof ParticipationConsentChoices;

export type ChoiceGroup = "music" | "agents";

/** The known-sentence lookup of `useKnownText()`; English when left out. */
type Say = (text: string) => string;
const same: Say = (text) => text;

/** The heading of each group of choices. */
export const CHOICE_GROUP_LEGENDS: Record<ChoiceGroup, string> = {
  music: "How your music may be used",
  agents: "Agents and my music",
};

/**
 * How each participation choice reads to the artist (#2666, #2826). Within
 * each group the non-generative choices come first; AI-related choices last.
 */
export const PARTICIPATION_CHOICES: ReadonlyArray<{
  setting: ChoiceSetting;
  group: ChoiceGroup;
  /** The value the box stands for when it is ticked. */
  on: string;
  off: string;
  label: string;
  /** Names the choice in one line with its on or off state. */
  shortLabel?: string;
  help: string;
}> = [
  {
    setting: "remixConsent",
    group: "music",
    on: "allowed",
    off: "disabled",
    label: "Let listeners remix my music in Remix Studio",
    help: "Remixes credit you and pay you your share. Turning this off stops new remixes and holds published ones.",
  },
  {
    setting: "stemListing",
    group: "music",
    on: "allowed",
    off: "disabled",
    label: "Offer my stems as collectibles",
    help: "Lets you list your stems for sale. Off keeps Mint & List turned off until you decide.",
  },
  {
    setting: "aiRemixApproval",
    group: "music",
    on: "required",
    off: "not_required",
    label: "Ask me before AI-assisted remixes of my music are shared",
    help: "Others can still make a private draft. Each version waits for you to listen and approve it before it can be published or exported.",
  },
  {
    setting: "aiSourceUse",
    group: "music",
    on: "allowed",
    off: "disabled",
    label: "Allow AI-assisted tools to use my music",
    help: "Remix Studio is AI-assisted. Off means nobody else can start a remix of your music.",
  },
  {
    setting: "assistantFocusUse",
    group: "agents",
    on: "allowed",
    off: "disabled",
    label: "Allow my music in assistant focus sessions",
    shortLabel: "Assistant focus sessions",
    help: "A listener's AI assistant can include your tracks in a set they play on Resonate while they work. Plays count like any other once the listener confirms.",
  },
  {
    setting: "agentLicensing",
    group: "agents",
    on: "ask",
    off: "disabled",
    label: "Let creator agents find my music for licensing",
    shortLabel: "Licensing requests",
    help: "Agents helping with videos or podcasts can find your music and send you a licensing request. Nothing is licensed until you accept.",
  },
  {
    setting: "agentAiUse",
    group: "agents",
    on: "ask",
    off: "never",
    label: "Let agents ask to use my music with AI or for training",
    shortLabel: "AI and training requests",
    help: "Off means never: no agent may use your music with AI tools or to train a model. On, they can only ask you first.",
  },
];

export function choiceIsOn(choices: ParticipationConsentChoices, setting: ChoiceSetting): boolean {
  const entry = PARTICIPATION_CHOICES.find((c) => c.setting === setting);
  return !!entry && choices[setting] === entry.on;
}

export function withChoice(
  choices: ParticipationConsentChoices,
  setting: ChoiceSetting,
  on: boolean,
): ParticipationConsentChoices {
  const entry = PARTICIPATION_CHOICES.find((c) => c.setting === setting);
  if (!entry) return choices;
  return { ...choices, [setting]: on ? entry.on : entry.off } as ParticipationConsentChoices;
}

/**
 * What a folded group is set to, choice by choice, so nothing that is on by
 * default is hidden behind the fold (#3031).
 */
export function groupStateLine(choices: ParticipationConsentChoices, group: ChoiceGroup, say: Say = same): string {
  return PARTICIPATION_CHOICES.filter((choice) => choice.group === group)
    .map((choice) => `${say(choice.shortLabel ?? choice.label)}: ${say(choiceIsOn(choices, choice.setting) ? "on" : "off")}`)
    .join(" · ");
}

/** Only the settings whose value differs, for a PATCH. */
export function changedChoices(
  before: ParticipationConsentChoices,
  after: ParticipationConsentChoices,
): Partial<ParticipationConsentChoices> {
  const out: Partial<ParticipationConsentChoices> = {};
  for (const { setting } of PARTICIPATION_CHOICES) {
    if (before[setting] !== after[setting]) {
      (out as Record<string, string>)[setting] = after[setting];
    }
  }
  return out;
}

/** One history line in plain words, e.g. "Stems as collectibles: on → off". */
export function describeChange(
  change: { setting: string; previousValue: string | null; value: string },
  say: Say = same,
): string {
  const entry = PARTICIPATION_CHOICES.find((c) => c.setting === change.setting);
  if (!entry) return `${change.setting}: ${change.value}`;
  const word = (value: string | null) => (value === null ? "not set" : value === entry.on ? "on" : "off");
  return `${say(entry.label)}: ${say(word(change.previousValue))} → ${say(word(change.value))}`;
}
