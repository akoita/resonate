"use client";

import { useEffect, useState } from "react";

/**
 * The image's address, or null once it has failed to load, so every place that
 * shows it falls back to its own placeholder instead of a broken image. The
 * browser shares this load with the visible image.
 */
export function useWorkingImage(url: string | null): string | null {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!url) return;
    const probe = new Image();
    probe.onerror = () => setFailedUrl(url);
    probe.src = url;
    return () => {
      probe.onerror = null;
    };
  }, [url]);

  return url === failedUrl ? null : url;
}
