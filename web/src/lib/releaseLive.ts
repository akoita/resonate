/** The "your music is live" screen (#3033): shown to the artist once per release, in this browser. */
const STORAGE_KEY = "resonate.releaseLiveSeen";
const KEEP = 50;

function read(): string[] | null {
  try {
    const value = JSON.parse(globalThis.localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return null;
  }
}

/** Storage that can't be read counts as seen: a screen that can't be remembered would come back every time. */
export function hasSeenReleaseLive(releaseId: string): boolean {
  return read()?.includes(releaseId) ?? true;
}

export function markReleaseLiveSeen(releaseId: string): void {
  const seen = (read() ?? []).filter((id) => id !== releaseId);
  try {
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify([...seen, releaseId].slice(-KEEP)));
  } catch {
    // Full or blocked storage: nothing to remember it with.
  }
}
