"use client";

import { useCallback, useEffect, useState } from "react";
import {
  createResonanceShare,
  getResonanceShare,
  type ResonanceShareLink,
  revokeResonanceShare,
} from "../../lib/api";
import { resonanceSharePath } from "../../lib/resonancePublic";
import { useAuth } from "../auth/AuthProvider";

/**
 * The signed-in listener's public link to one year, if they made one. Links
 * are opt-in: nothing is public until `create` runs, and `revoke` stops it.
 */
export function useResonanceShareLink(year: number) {
  const { token } = useAuth();
  const [link, setLink] = useState<ResonanceShareLink | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getResonanceShare(token, year).then(
      (value) => {
        if (cancelled) return;
        setLink(value);
        setLoaded(true);
      },
      () => {
        if (!cancelled) setLoaded(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [token, year]);

  const create = useCallback(async () => {
    if (!token) return null;
    setBusy(true);
    try {
      const value = await createResonanceShare(token, year);
      setLink(value);
      return value;
    } finally {
      setBusy(false);
    }
  }, [token, year]);

  const revoke = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    try {
      await revokeResonanceShare(token, year);
      setLink(null);
    } finally {
      setBusy(false);
    }
  }, [token, year]);

  const urlFor = useCallback(
    (story?: string | null, value: ResonanceShareLink | null = link) =>
      value ? `${origin}${resonanceSharePath(value.token, story)}` : null,
    [link, origin],
  );

  return { link, loaded, busy, create, revoke, urlFor };
}
