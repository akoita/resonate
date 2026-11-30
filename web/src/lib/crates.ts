// Crate types and helpers live in shared client code; this file adds the browser's sessionStorage.
import {
  readCrateCreationNotes as readFrom,
  storeCrateCreationNotes as storeIn,
  type CrateCreationNotes,
  type CrateSessionStore,
  type CreateCrateResponse,
} from "../shared/crates";

export * from "../shared/crates";

function sessionStore(): CrateSessionStore | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Remember what the response said so the crate page can show it once. */
export function storeCrateCreationNotes(
  crateId: string,
  response: Pick<CreateCrateResponse, "coverage" | "request">,
  store: CrateSessionStore | null = sessionStore(),
): void {
  storeIn(crateId, response, store);
}

export function readCrateCreationNotes(
  crateId: string,
  store: CrateSessionStore | null = sessionStore(),
): CrateCreationNotes | null {
  return readFrom(crateId, store);
}
