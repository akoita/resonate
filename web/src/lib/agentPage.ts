import { getAgentPage, type AgentPageData } from "./api";
import { getMyMixLocalContext } from "./agentMyMix";

/**
 * One request for the AI DJ page's initial data (#2752). The page's data hooks each ask for
 * their part with `pagePart` on their first load only: the first ask starts
 * `GET /agents/config/page` and the others join it. Each part is handed out once: asking for a
 * part already handed out means the page was opened again, so a new request starts and nothing
 * stale is reused. Refetches use each part's own route. A part the page could not read falls
 * back to that route.
 */
type PagePartKey = Exclude<keyof AgentPageData, "failed" | "soundsAllowExplicit">;

/** How long a started page request may be joined by a part not yet handed out. */
export const AGENT_PAGE_JOIN_MS = 30_000;

type Entry = {
    token: string;
    startedAt: number;
    promise: Promise<AgentPageData | null>;
    taken: Set<PagePartKey>;
    /** Set once the page answered. */
    data?: AgentPageData | null;
};

let entry: Entry | null = null;

function pageFor(token: string, key: PagePartKey, now: number): Entry {
    if (entry && entry.token === token && now - entry.startedAt < AGENT_PAGE_JOIN_MS && !entry.taken.has(key)) {
        return entry;
    }
    const next: Entry = {
        token,
        startedAt: now,
        // A failed page request is not an error for the page: every part falls back to its route.
        promise: Promise.resolve()
            .then(() => getAgentPage(token, getMyMixLocalContext()))
            .catch(() => null)
            .then((data) => {
                next.data = data;
                return data;
            }),
        taken: new Set(),
    };
    entry = next;
    return next;
}

/**
 * The page's value for `key`, or `fallback()` when the page request failed or could not read
 * that part.
 */
export async function pagePart<K extends PagePartKey>(
    token: string,
    key: K,
    fallback: () => Promise<AgentPageData[K]>,
    now = Date.now(),
): Promise<AgentPageData[K]> {
    const current = pageFor(token, key, now);
    current.taken.add(key);
    const page = await current.promise;
    if (!page || page.failed.includes(key)) return fallback();
    return page[key];
}

/**
 * The explicit choice the page's Sounds counts were read with, once the page has answered
 * (null before, or when the page did not read them).
 */
export function pageSoundsAllowExplicit(token: string): boolean | null {
    if (!entry || entry.token !== token || !entry.data || entry.data.failed.includes("sounds")) return null;
    return entry.data.soundsAllowExplicit;
}

/** Test seam. */
export function resetAgentPageForTests() {
    entry = null;
}
