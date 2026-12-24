/**
 * "How your DJ picks" (#2775): the rules the AI DJ follows, in plain words.
 *
 * One list, shown in the AI DJ article of the User Guide (English) and, in the
 * listener's language, on the AI DJ page. A test keeps the page's English equal
 * to this list, so the two cannot drift. Each rule restates an accepted decision (docs/strategy/taste-engine-decisions.md):
 * ADR-TE-1 (quote before spend), ADR-TE-2 (public recommendation rules),
 * ADR-TE-4 (no generated filler), ADR-TE-5 (taste the listener owns) and
 * ADR-TE-8 (artists' own words, no synthetic voice).
 * Change a rule here only when the decision behind it changes.
 */

type RuleKey = "notForSale" | "youComeFirst" | "yourTaste" | "newArtists" | "noFiller" | "saysWhy" | "artistsWords" | "yourWords" | "noSpending";

export interface DjPickRule {
  /** Stable id, used as a React key and in tests. */
  id: string;
  /** The rule on the AI DJ page, under `Dj.rules`; the English there equals the text here. */
  messageKey: RuleKey;
  term: string;
  description: string;
}

/** Fragment of the section on the AI DJ page; the coverage line links to it. */
export const DJ_PICK_RULES_ID = "how-your-dj-picks";
export const DJ_PICK_RULES_HREF = `/dj#${DJ_PICK_RULES_ID}`;
export const DJ_PICK_RULES_TITLE = "How your DJ picks";

export const DJ_PICK_RULES_INTRO =
  "Your DJ only plays music artists put in the catalog, and it follows the same rules for everyone.";

export const DJ_PICK_RULES: readonly DjPickRule[] = [
  {
    id: "not-for-sale",
    messageKey: "notForSale",
    term: "Nobody pays to be picked",
    description:
      "No artist, label or partner can pay, take a lower rate or trade a favour to get into your session. Having stems or items for sale never moves a track up either.",
  },
  {
    id: "you-come-first",
    messageKey: "youComeFirst",
    term: "What you say comes first",
    description:
      "A genre, mood or artist you hid stays out, and “less of this” is respected over anything your DJ guessed. When you steer the session, it follows you.",
  },
  {
    id: "your-taste",
    messageKey: "yourTaste",
    term: "Your taste is yours",
    description:
      "Buying or saving a track counts for more than a single play. You can see, edit and reset your taste in Settings.",
  },
  {
    id: "new-artists",
    messageKey: "newArtists",
    term: "Room for new artists",
    description:
      "By default, about one pick in five goes to a verified human artist you have never played, and its reason says so. Discovery under Fine-tune lets you choose fewer or more.",
  },
  {
    id: "no-filler",
    messageKey: "noFiller",
    term: "No generated filler",
    description:
      "When the catalog cannot fill what you asked for, your DJ plays what it found and tells you, for example that only 3 of 8 picks matched. Other tracks are added, each marked, with Fill with similar sounds on, or when nothing has the energy you asked for. It never pads a session with AI-generated tracks or generated transitions, and fully AI-generated music only plays if you ask for it.",
  },
  {
    id: "says-why",
    messageKey: "saysWhy",
    term: "Every pick says why",
    description:
      "Each track comes with a short reason, such as the vibe you chose or a discovery pick. Reasons describe your own taste, never another listener’s history.",
  },
  {
    id: "artists-words",
    messageKey: "artistsWords",
    term: "Artists speak for themselves",
    description:
      "When your DJ tells you about a track, it uses the credits, the release details, what was measured from the audio and what the artist wrote, and it shows where each fact comes from. If it does not know, it says so. It never invents a host voice and never imitates an artist’s voice.",
  },
  {
    id: "your-words",
    messageKey: "yourWords",
    term: "What you type stays with that request",
    description:
      "A sentence you type to your DJ is used to answer it and is not kept, unless you confirm a change to your taste.",
  },
  {
    id: "no-spending",
    messageKey: "noSpending",
    term: "It never spends your money",
    description:
      "Your DJ does not buy anything for you. A purchase only happens when you see the price and approve it yourself.",
  },
];

/**
 * Opens the section and brings it into view. Links on the AI DJ page call it
 * on click, so a second tap works even when the address already ends in the
 * fragment (no `hashchange` fires then). Returns false when the section is
 * not on this page, so the link falls back to navigating.
 */
export function openDjPickRules(
  doc: Pick<Document, "getElementById"> = document,
  { focus = true }: { focus?: boolean } = {},
): boolean {
  const el = doc.getElementById(DJ_PICK_RULES_ID);
  if (!el || el.tagName !== "DETAILS") return false;
  (el as HTMLDetailsElement).open = true;
  el.scrollIntoView({ block: "start" });
  // Only a click moves focus; arriving on the fragment leaves it where the page puts it.
  if (focus) el.querySelector("summary")?.focus({ preventScroll: true });
  return true;
}
