import { useMemo } from "react";
import { mixCurve, waveformBars, type TrackLoudness } from "../../lib/loudness";
import styles from "./release.module.css";

const BARS = 72;

/** The real shape of a song (#3033). Keeps its place while the song isn't measured yet. */
export function Waveform({ loudness }: { loudness: TrackLoudness | null }) {
  const bars = useMemo(() => {
    const curve = mixCurve(loudness);
    return curve ? waveformBars(curve, BARS) : [];
  }, [loudness]);
  return (
    <div className={styles.waveform} aria-hidden="true" data-testid="release-waveform">
      {bars.map((bar, index) => (
        <span key={index} style={{ height: `${Math.max(4, bar * 100)}%`, animationDelay: `${index * 9}ms` }} />
      ))}
    </div>
  );
}
