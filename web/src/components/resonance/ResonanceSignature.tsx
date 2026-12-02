import { useId, useMemo } from "react";
import { signatureRings } from "../../lib/resonance";

/**
 * The listener's sound signature: their year drawn as ripples (see
 * `signatureRings`). Decorative, so hidden from assistive tech; the cards say
 * the same thing in words. Motion lives on the wrapper and an HTML pulse ring,
 * never on SVG children (web/AGENTS.md animation budget).
 */
export function ResonanceSignature({
  months,
  seed,
  className,
  pulse = false,
}: {
  months: number[];
  seed: string;
  className?: string;
  pulse?: boolean;
}) {
  const gradientId = useId().replace(/:/g, "");
  const rings = useMemo(() => signatureRings(months, seed, 400), [months, seed]);
  return (
    <div className={`rz-signature${className ? ` ${className}` : ""}`} aria-hidden="true">
      {pulse && <span className="rz-signature-pulse" />}
      <svg viewBox="0 0 400 400" focusable="false">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#7C5CFF" />
            <stop offset="100%" stopColor="#FF6B4A" />
          </linearGradient>
        </defs>
        {[...rings].reverse().map((ring) => (
          <path
            key={ring.depth}
            d={ring.d}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={ring.width}
            strokeLinejoin="round"
            opacity={ring.opacity}
          />
        ))}
        <circle cx="200" cy="200" r="5" fill="currentColor" />
      </svg>
    </div>
  );
}
