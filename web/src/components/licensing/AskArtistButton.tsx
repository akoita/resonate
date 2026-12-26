"use client";

import { useState, type ReactNode } from "react";
import type { LicenseRequestKind } from "../../lib/api";
import { LicenseRequestDialog } from "./LicenseRequestDialog";

/** A button that opens the "ask the artist" form for one song (#3133). */
export function AskArtistButton({
  trackId,
  trackTitle,
  kind,
  className,
  children,
}: {
  trackId: string;
  trackTitle?: string | null;
  kind: LicenseRequestKind;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      <LicenseRequestDialog
        open={open}
        onClose={() => setOpen(false)}
        trackId={trackId}
        trackTitle={trackTitle}
        kind={kind}
      />
    </>
  );
}
