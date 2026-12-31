"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { desktopBridge } from "../../lib/desktopApp";
import { SurfaceGate } from "../system/SurfaceGate";

const never = () => () => {};

/** Leads to /download, except inside the desktop app itself. */
export function DesktopAppLink() {
  const t = useTranslations("Footer");
  const installed = useSyncExternalStore(never, () => desktopBridge() !== null, () => false);
  if (installed) return null;
  return (
    <SurfaceGate surface="desktopApp">
      <Link href="/download">{t("desktopApp")}</Link>
    </SurfaceGate>
  );
}
