/**
 * Playable addresses for the listener's own music kept online (#3081).
 *
 * The API signs each address for a few hours. The same address is reused until
 * shortly before it ends, because the player tells "resume" from "load a new
 * track" by comparing addresses.
 */
import { API_BASE, getPersonalUploadLinkAPI } from "./api";

/** Never hand out an address about to end: a long track must be able to finish. */
const RENEW_BEFORE_MS = 60 * 60 * 1000;
const links = new Map<string, { url: string; expiresAt: number }>();

export async function onlineCopyUrl(uploadId: string, token: string): Promise<string> {
    const cached = links.get(uploadId);
    if (cached && cached.expiresAt - Date.now() > RENEW_BEFORE_MS) return cached.url;
    const link = await getPersonalUploadLinkAPI(token, uploadId);
    const entry = { url: `${API_BASE}${link.url}`, expiresAt: new Date(link.expiresAt).getTime() };
    links.set(uploadId, entry);
    return entry.url;
}

/** Whether an address plays one of the listener's online copies. */
export function isOnlineCopyUrl(url: string | null | undefined): boolean {
    return Boolean(url?.startsWith(`${API_BASE}/library/uploads/`));
}

/** Forget an address that stopped working, so the next play asks for a new one. */
export function forgetOnlineCopyUrl(url: string): void {
    for (const [id, entry] of links) {
        if (entry.url === url) links.delete(id);
    }
}
