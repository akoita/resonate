import { Playfair } from "next/font/google";

/**
 * Resonance's editorial serif: the big story titles only. Everything else in
 * Resonance stays in the brand face (Be Vietnam Pro) and the app mono. Not
 * preloaded, so pages that only show the Home banner pay nothing up front.
 */
export const resonanceSerif = Playfair({
  subsets: ["latin", "latin-ext"],
  weight: ["700"],
  style: ["normal", "italic"],
  display: "swap",
  preload: false,
  variable: "--font-rz-serif",
  fallback: ["Georgia", "Times New Roman", "serif"],
});
