/**
 * Browser half of staff page access: hands an admin's or operator's session to
 * the web server, which then lets them open staff pages (`src/proxy.ts`).
 */
const ENDPOINT = "/api/admin-session";
/** Remembers, across reloads, that this browser may hold the staff cookie. Not a secret. */
export const STAFF_SESSION_MARKER = "resonate.staffSession";

export type StaffSessionResult = "open" | "refused" | "unavailable";

let opened: { token: string; result: Promise<StaffSessionResult> } | null = null;
/** Requests run one after another, so a sign-out is never overtaken by an earlier open. */
let queue: Promise<unknown> = Promise.resolve();

function mark(on: boolean) {
  try {
    if (on) localStorage.setItem(STAFF_SESSION_MARKER, "1");
    else localStorage.removeItem(STAFF_SESSION_MARKER);
  } catch {
    // Without storage the cookie still ends with the session token.
  }
}

function send(init: RequestInit): Promise<number> {
  const status = queue.then(() => fetch(ENDPOINT, init)).then(
    (response) => response.status,
    () => 0,
  );
  queue = status;
  return status;
}

/** Hands the session over. Asks once per token, and again after anything but "open". */
export function openStaffSession(token: string): Promise<StaffSessionResult> {
  if (opened?.token === token) return opened.result;
  mark(true);
  const result = send({ method: "POST", headers: { Authorization: `Bearer ${token}` } }).then((status) =>
    status === 204 ? ("open" as const) : status === 403 ? ("refused" as const) : ("unavailable" as const),
  );
  const entry = { token, result };
  opened = entry;
  void result.then((outcome) => {
    if (outcome !== "open" && opened === entry) opened = null;
  });
  return result;
}

/**
 * Takes the cookie back if this browser may hold one. The marker stays until
 * the server confirms, so a sign-out made offline is finished on the next visit.
 */
export async function closeStaffSession(): Promise<void> {
  opened = null;
  try {
    if (!localStorage.getItem(STAFF_SESSION_MARKER)) return;
  } catch {
    // Storage is blocked: ask anyway.
  }
  if ((await send({ method: "DELETE", keepalive: true })) === 204 && !opened) mark(false);
}
