"use client";

import { useId } from "react";
import {
  canRedo,
  canUndo,
  redoLabel,
  undoLabel,
  type EditHistory,
} from "./remixEditHistory";

/**
 * Undo, Redo and the History list (#2942). The buttons name the step they
 * act on; History lists every step of this session, and picking one jumps
 * there. The list is a native popover (light dismiss, Escape closes).
 */
export function RemixHistoryControls({
  history,
  disabled,
  onJump,
}: {
  history: EditHistory;
  disabled: boolean;
  onJump(index: number): void;
}) {
  const listId = `${useId()}-history`;
  const undo = undoLabel(history);
  const redo = redoLabel(history);
  // Same text on the server and in the browser, so hydration matches.
  const mod = "Ctrl/⌘+";
  const button =
    "flex h-7 min-w-7 items-center justify-center rounded-md border border-zinc-700 bg-zinc-900 px-1.5 text-xs text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-zinc-700 disabled:hover:text-zinc-200";
  const steps = history.steps.map((step, index) => ({ ...step, index })).reverse();
  return (
    <div className="flex items-center gap-1 remix-history" role="group" aria-label="Edit history">
      <button
        type="button"
        className={`${button} remix-history-undo`}
        disabled={disabled || !canUndo(history)}
        aria-label={undo ? `Undo: ${undo}` : "Undo"}
        title={undo ? `Undo: ${undo} (${mod}Z)` : "Nothing to undo"}
        onClick={() => onJump(history.index - 1)}
      >
        <span aria-hidden="true">{"↶"}</span>
      </button>
      <button
        type="button"
        className={`${button} remix-history-redo`}
        disabled={disabled || !canRedo(history)}
        aria-label={redo ? `Redo: ${redo}` : "Redo"}
        title={redo ? `Redo: ${redo} (${mod}Shift+Z)` : "Nothing to redo"}
        onClick={() => onJump(history.index + 1)}
      >
        <span aria-hidden="true">{"↷"}</span>
      </button>
      <button
        type="button"
        className={`${button} remix-history-toggle`}
        popoverTarget={listId}
        disabled={history.steps.length < 2}
        title="Every change in this session"
      >
        History
      </button>
      <div
        id={listId}
        popover="auto"
        className="m-auto w-72 max-w-[90vw] rounded-lg border border-zinc-700 bg-zinc-900 p-3 text-zinc-100 shadow-xl backdrop:bg-black/40 remix-history-list"
      >
        <h3 className="mb-1 text-sm font-semibold">History</h3>
        <p className="mb-2 text-xs text-zinc-400">
          Pick a step to go back to it. Changes after it stay until you make a new one.
        </p>
        <ol className="max-h-80 space-y-0.5 overflow-y-auto">
          {steps.map((step) => {
            const current = step.index === history.index;
            const ahead = step.index > history.index;
            return (
              <li key={step.index}>
                <button
                  type="button"
                  aria-current={current ? "step" : undefined}
                  disabled={disabled || current}
                  className={`flex w-full items-center justify-between gap-2 rounded-md border-0 px-2 py-1.5 text-left text-sm transition-colors remix-history-step ${
                    current
                      ? "bg-ds-primary-container/20 text-ds-primary"
                      : ahead
                        ? "bg-transparent text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                        : "bg-transparent text-zinc-200 hover:bg-zinc-800"
                  }`}
                  onClick={() => onJump(step.index)}
                >
                  <span className="truncate">{step.label}</span>
                  {current && <span className="shrink-0 text-[11px] text-ds-primary">Now</span>}
                  {ahead && <span className="shrink-0 text-[11px]">Undone</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
