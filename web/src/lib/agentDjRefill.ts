import { useSyncExternalStore } from "react";

/**
 * What the background refill (AgentDjContinuation) last ran into, so the AI DJ
 * card can say it. In memory only: a reload asks the DJ again.
 */
export type DjRefillNotice = { sessionId: string; message: string };

let current: DjRefillNotice | null = null;
const listeners = new Set<() => void>();

export function getDjRefillNotice(): DjRefillNotice | null {
    return current;
}

export function setDjRefillNotice(next: DjRefillNotice | null): void {
    if (current === next || (current && next && current.sessionId === next.sessionId && current.message === next.message)) return;
    current = next;
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** The notice for this session, or null. */
export function useDjRefillNotice(sessionId: string | null): string | null {
    const notice = useSyncExternalStore(subscribe, getDjRefillNotice, () => null);
    return notice && notice.sessionId === sessionId ? notice.message : null;
}
