"use client";

import { useEffect } from "react";
import { startImageRecovery } from "../../lib/imageRecovery";

/**
 * Covers and pictures that failed to load try again by themselves, without a
 * reload. Mounted once in the root layout; renders nothing.
 */
export function ImageRecovery() {
  useEffect(() => startImageRecovery(), []);
  return null;
}
