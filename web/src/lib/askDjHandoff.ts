/**
 * "Ask the DJ" handoff (#2773): a sentence typed in Now Playing that starts or
 * steers a session is carried to the AI DJ page in memory only, for one
 * navigation. It is never written to storage, the URL or history.
 */
export type AskDjHandoff = { intent: "start" | "steer"; text: string };

let pending: AskDjHandoff | null = null;

export function handOffToDj(handoff: AskDjHandoff): void {
  pending = { intent: handoff.intent, text: handoff.text.slice(0, 200) };
}

/** Takes the pending sentence, once. */
export function takeDjHandoff(): AskDjHandoff | null {
  const next = pending;
  pending = null;
  return next;
}
