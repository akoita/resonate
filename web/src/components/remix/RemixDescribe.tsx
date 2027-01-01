"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useTranslations } from "next-intl";
import {
  parseRemixDescription,
  planToEdits,
  REMIX_DESCRIBE_MAX_LENGTH,
  removeDescribeChange,
  sameDescribeEdits,
  withStemVolumesOf,
  type RemixDescribeChange,
  type RemixDescribeContext,
  type RemixDescribeEdits,
  type RemixIntentPlan,
} from "../../lib/remixDescribe";
import { mergeAssistedDirectives, sanitizeAssistedDirectives } from "../../lib/remixDescribeAssist";

// ---------------------------------------------------------------------------
// "Describe it" (#1900): plain words → a visible diff of control changes.

/**
 * Tappable ideas under the box (#3148): each chip's own label is what gets
 * read, in the listener's language, so the chips also show the vocabulary.
 * `remixDescribe.test.ts` checks every label parses in every catalog.
 */
export const DESCRIBE_IDEA_KEYS = [
  "ideaSlower",
  "ideaDreamy",
  "ideaDarker",
  "ideaHeavier",
  "ideaMoreBass",
  "ideaNoDrums",
  "ideaOnlyVocals",
  "ideaLonger",
] as const;

/**
 * The optional model reader (#3148), provided by the editor only when the
 * server says it is on. Null: words are read on the device and never sent.
 */
export type RemixDescribeAssist = { read(text: string): Promise<unknown> };
export const RemixDescribeAssistContext = createContext<RemixDescribeAssist | null>(null);

export const DESCRIBE_APPLIED_NOTE = "Applied. Remove any change you don't want.";
export const DESCRIBE_PRIVACY_NOTE = "Understood on your device — nothing is sent.";

/** What the words would change for a parsed description. */
export type DescribeProposal = {
  /** Proposed edits (unchanged when there is nothing to change). */
  edits: RemixDescribeEdits;
  changes: RemixDescribeChange[];
  /** Missing parts, refused shapes and unsupported asks, in plain words. */
  skipped: string[];
  unrecognizedWords: string[];
  /** Whether any word was understood (a directive or an honest note). */
  understood: boolean;
};

/** The proposal for a plan against the current edits (pure). */
export function describeProposal(
  plan: RemixIntentPlan,
  context: RemixDescribeContext,
): DescribeProposal {
  const result = planToEdits(plan, context);
  return {
    edits: result.edits,
    changes: result.changes,
    skipped: [...result.skipped, ...plan.notes],
    unrecognizedWords: plan.unrecognizedWords,
    understood: plan.directives.length > 0 || plan.notes.length > 0,
  };
}

export type DescribeRemixViewProps = {
  text: string;
  onTextChange(text: string): void;
  /** Understand the words and apply them to the live preview (#2948). */
  onSubmit(): void;
  /** The last description's outcome; null before any. */
  result: DescribeProposal | null;
  /**
   * The changes still in place from the last description, as removable
   * chips; empty once undone or overtaken by other edits.
   */
  liveChanges: RemixDescribeChange[];
  onRemoveChange(index: number): void;
  /** Puts back everything the last description changed. */
  onUndo(): void;
  onDismiss(): void;
  locked: boolean;
  /** Reads an idea chip's label as if it were typed. */
  onIdea?(text: string): void;
  /** The model reader is on: unread words are sent, and the note says so. */
  assisted?: boolean;
  /** A model reading is in flight. */
  reading?: boolean;
};

/** Stateless "Describe it" box; every state renders from props. */
export function DescribeRemixView({
  text,
  onTextChange,
  onSubmit,
  result,
  liveChanges,
  onRemoveChange,
  onUndo,
  onDismiss,
  locked,
  onIdea,
  assisted = false,
  reading = false,
}: DescribeRemixViewProps) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const id = useId();
  const inputId = `${id}-describe`;
  const privacyId = `${id}-describe-privacy`;
  const busy = locked || reading;
  const canSubmit = !busy && text.trim().length > 0;
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (canSubmit) onSubmit();
  };
  const applied = liveChanges.length > 0;
  return (
    <form className="remix-describe" onSubmit={handleSubmit}>
      <label htmlFor={inputId} className="block text-xs text-zinc-500 mb-1">
        {t("create.describe")}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={inputId}
          type="text"
          value={text}
          maxLength={REMIX_DESCRIBE_MAX_LENGTH}
          placeholder={t("create.describePlaceholder")}
          disabled={busy}
          autoComplete="off"
          enterKeyHint="go"
          aria-describedby={privacyId}
          className="min-w-[12rem] flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-ds-primary/60 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 remix-describe-input"
          onChange={(event) =>
            onTextChange(event.target.value.slice(0, REMIX_DESCRIBE_MAX_LENGTH))
          }
        />
        <button
          type="submit"
          disabled={!canSubmit}
          className="shrink-0 rounded-md border border-ds-primary bg-ds-primary-container px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-ds-primary-hover disabled:cursor-not-allowed disabled:opacity-50 remix-describe-submit"
        >
          {reading ? t("create.describeReading") : t("create.tryIt")}
        </button>
      </div>
      {onIdea && (
        <ul
          aria-label={t("create.describeIdeas")}
          className="m-0 mt-2 flex list-none flex-wrap gap-1.5 p-0 remix-describe-ideas"
        >
          {DESCRIBE_IDEA_KEYS.map((key) => {
            const label = t(`create.${key}`);
            return (
              <li key={key}>
                <button
                  type="button"
                  disabled={busy}
                  className="rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-ds-primary/60 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 remix-describe-idea"
                  onClick={() => onIdea(label)}
                >
                  {label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p id={privacyId} className="mt-2 text-xs text-zinc-500 remix-describe-privacy">
        {t("create.describeScope")}{" "}
        {assisted ? t("create.describePrivacyAssisted") : say(DESCRIBE_PRIVACY_NOTE)}
      </p>
      <div aria-live="polite" className="remix-describe-proposal">
        {applied && (
          <div className="mt-2 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 remix-describe-applied">
            <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
              <span>{say(DESCRIBE_APPLIED_NOTE)}</span>
              <button
                type="button"
                disabled={locked}
                className="shrink-0 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 remix-describe-undo"
                onClick={onUndo}
              >
                {t("create.undoAll")}
              </button>
            </div>
            <ul className="mt-2 flex flex-wrap gap-1.5 remix-describe-changes">
              {liveChanges.map((change, index) => (
                <li
                  key={`${change.label}-${index}`}
                  className="flex items-center gap-1 rounded-full border border-ds-primary/40 bg-ds-primary-container/10 py-0.5 pl-2.5 pr-1 text-xs remix-describe-change"
                >
                  <span className="text-zinc-200">{say(change.label)}</span>
                  <span className="tabular-nums text-zinc-400">
                    {say(change.from)} <span aria-hidden="true">→</span>
                    <span className="sr-only">{t("create.to")}</span>{" "}
                    <span className="text-ds-primary">{say(change.to)}</span>
                  </span>
                  <button
                    type="button"
                    disabled={locked}
                    aria-label={t("create.removeChange", { label: say(change.label) })}
                    title={t("create.removeChangeTitle")}
                    className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-full border-0 bg-transparent text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-50 remix-describe-remove"
                    onClick={() => onRemoveChange(index)}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {result && !applied && (
          <div className="mt-2 flex items-start justify-between gap-2 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2">
            {result.understood ? (
              result.changes.length === 0 && result.skipped.length > 0 ? (
                // Why nothing changed (#3148): a missing part, or an ask no
                // control can do, said in the box itself.
                <div className="space-y-1 text-sm text-zinc-300 remix-describe-nothing">
                  {result.skipped.map((note) => (
                    <p key={note} className="remix-describe-skipped">
                      {say(note)}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-zinc-300 remix-describe-nothing">
                  {result.changes.length > 0 ? t("create.noLonger") : t("create.nothingAlready")}
                </p>
              )
            ) : (
              <p className="text-sm text-zinc-300 remix-describe-not-understood">
                {result.unrecognizedWords.length > 0
                  ? t("create.describeUnknownWords", {
                      words: result.unrecognizedWords
                        .slice(0, 4)
                        .map((word) => `"${word}"`)
                        .join(", "),
                    })
                  : t("create.describeUnknown")}{" "}
                {onIdea ? t("create.describeTryIdea") : t("create.describeTryWords")}
              </p>
            )}
            <button
              type="button"
              aria-label={t("create.dismiss")}
              className="shrink-0 rounded-md bg-transparent px-1.5 text-sm text-zinc-500 hover:text-zinc-200 remix-describe-dismiss"
              onClick={onDismiss}
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        )}
        {result &&
          (applied || result.changes.length > 0) &&
          result.skipped.map((note) => (
            <p key={note} className="mt-1 text-xs text-zinc-500 remix-describe-skipped">
              {say(note)}
            </p>
          ))}
        {result?.understood && result.unrecognizedWords.length > 0 && (
          <p className="mt-1 text-xs text-zinc-500 remix-describe-unrecognized">
            {t("create.notUnderstood", { unrecognizedWords: result.unrecognizedWords.join(", ") })}
          </p>
        )}
      </div>
    </form>
  );
}

/**
 * "Describe it" (#1900, live since #2948): the words apply to the live
 * preview at once, like every other control. Each change shows as a chip
 * that removes just that change; Undo all puts back everything from before
 * the description while nothing else has changed since.
 */
/** Describe it's text, proposal and applied chips; the editor keeps it so
 * it survives a switch between the Play and Studio views. */
export type DescribeRemixState = {
  text: string;
  result: DescribeProposal | null;
  applied: {
    before: RemixDescribeEdits;
    after: RemixDescribeEdits;
    changes: RemixDescribeChange[];
    /** What the first apply returned, handed back on Undo all. */
    undoToken: unknown;
  } | null;
};

export const EMPTY_DESCRIBE_STATE: DescribeRemixState = {
  text: "",
  result: null,
  applied: null,
};

export function DescribeRemixSection({
  context,
  onApplyEdits,
  locked,
  state: controlled,
  onStateChange,
}: {
  context: RemixDescribeContext;
  onApplyEdits(edits: RemixDescribeEdits, undo?: { token: unknown }): unknown;
  locked: boolean;
  /** Optional lifted state (the editor's), else the section keeps its own. */
  state?: DescribeRemixState;
  onStateChange?(state: DescribeRemixState): void;
}) {
  const [own, setOwn] = useState<DescribeRemixState>(EMPTY_DESCRIBE_STATE);
  const state = controlled ?? own;
  const setState = onStateChange ?? setOwn;
  const { text, result, applied } = state;
  const assist = useContext(RemixDescribeAssistContext);
  const [reading, setReading] = useState(false);
  // A model reading takes a moment: apply it to what is on screen when it
  // comes back, not to the edits from when it was asked.
  const latest = useRef({ state, setState, context, onApplyEdits, locked });
  useEffect(() => {
    latest.current = { state, setState, context, onApplyEdits, locked };
  });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Chips and Undo stay only while the described edits are still in place.
  // Volumes count only when the description changed one (#3148); otherwise
  // they stay the listener's own, through Undo too.
  const touchesVolume =
    applied?.changes.some((change) => change.target.kind === "stemGain") ?? false;
  const live =
    !!applied && sameDescribeEdits(context.edits, applied.after, { volume: touchesVolume });
  const keepVolumes = <E extends RemixDescribeEdits>(edits: E): E =>
    touchesVolume ? edits : withStemVolumesOf(edits, context.edits);

  const applyPlan = (plan: RemixIntentPlan, words: string) => {
    const now = latest.current;
    if (now.locked) return;
    const proposal = describeProposal(plan, now.context);
    if (proposal.changes.length === 0) {
      now.setState({ ...now.state, text: words, result: proposal, applied: null });
      return;
    }
    const undoToken = now.onApplyEdits(proposal.edits);
    now.setState({
      ...now.state,
      text: words,
      result: proposal,
      applied: {
        before: now.context.edits,
        after: proposal.edits,
        changes: proposal.changes,
        undoToken,
      },
    });
  };
  const submit = (words: string) => {
    if (locked || reading || words.trim().length === 0) return;
    const plan = parseRemixDescription(words);
    // The device read every word, or the model reader is off: done here.
    if (!assist || plan.unrecognizedWords.length === 0) {
      latest.current = { state, setState, context, onApplyEdits, locked };
      applyPlan(plan, words);
      return;
    }
    setState({ ...state, text: words });
    setReading(true);
    assist
      .read(words)
      .then(
        (answer) => mergeAssistedDirectives(plan, sanitizeAssistedDirectives(answer)),
        // Any failure: the on-device reading stands.
        () => plan,
      )
      .then((read) => {
        if (!mounted.current) return;
        setReading(false);
        applyPlan(read, words);
      });
  };
  return (
    <DescribeRemixView
      text={text}
      onTextChange={(value) => setState({ ...state, text: value })}
      onSubmit={() => submit(text)}
      onIdea={submit}
      assisted={assist !== null}
      reading={reading}
      result={result}
      liveChanges={live && applied ? applied.changes : []}
      onRemoveChange={(index) => {
        if (locked || !applied || !live) return;
        const removed = removeDescribeChange(applied, index);
        const next = keepVolumes(removed.edits);
        const { changes } = removed;
        onApplyEdits(next);
        setState(
          changes.length > 0
            ? { ...state, applied: { ...applied, after: next, changes } }
            : { ...state, applied: null, result: null },
        );
      }}
      onUndo={() => {
        if (locked || !applied) return;
        onApplyEdits(keepVolumes(applied.before), { token: applied.undoToken });
        setState({ ...state, applied: null, result: null });
      }}
      onDismiss={() => setState({ ...state, result: null })}
      locked={locked}
    />
  );
}
