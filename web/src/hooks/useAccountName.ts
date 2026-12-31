"use client";

import { useEffect, useState } from "react";
import { getArtistMe, getMyCommunityProfile } from "../lib/api";

/** The name the server gives a profile until its owner chooses one. */
const UNCHOSEN_PROFILE_NAME = "Community member";

/** A profile name its owner chose: not the default, nor the shortened address older profiles got. */
export function chosenProfileName(displayName: string | null | undefined): string | null {
  const name = displayName?.trim();
  if (!name || name === UNCHOSEN_PROFILE_NAME) return null;
  return /^0x[0-9a-f]{4,}(?:(?:\.{3}|…)[0-9a-f]{4})?$/i.test(name) ? null : name;
}

/**
 * The name to show for the signed-in person: their artist name, else the name
 * on their community profile, else nothing (callers then say "Your account").
 *
 * Accounts are passkey-backed and the address behind them is an implementation
 * detail, so the shell never names a person by their address. The lookup is
 * shared by the top bar chip and the sidebar footer: one request pair per
 * session token, not one per component.
 */
const cache = new Map<string, Promise<string | null>>();

async function lookUp(token: string): Promise<string | null> {
  const artist = await getArtistMe(token).catch(() => null);
  const artistName = artist?.displayName?.trim();
  if (artistName) return artistName;
  const community = await getMyCommunityProfile(token).catch(() => null);
  return chosenProfileName(community?.profile?.displayName);
}

export function accountNameFor(token: string): Promise<string | null> {
  let pending = cache.get(token);
  if (!pending) {
    pending = lookUp(token);
    cache.set(token, pending);
  }
  return pending;
}

const listeners = new Set<() => void>();

/** The person just chose or changed their name: look it up again wherever it shows. */
export function refreshAccountName(): void {
  cache.clear();
  for (const listener of listeners) listener();
}

export function useAccountName(token: string | null | undefined, enabled: boolean): string | null {
  const [name, setName] = useState<{ token: string; value: string | null } | null>(null);
  useEffect(() => {
    if (!enabled || !token) return;
    let cancelled = false;
    const load = () => {
      const pending = accountNameFor(token);
      void pending.then((value) => {
        // A refresh meanwhile replaced the lookup: its answer wins.
        if (!cancelled && cache.get(token) === pending) setName({ token, value });
      });
    };
    load();
    listeners.add(load);
    return () => { cancelled = true; listeners.delete(load); };
  }, [enabled, token]);
  return enabled && token && name?.token === token ? name.value : null;
}
