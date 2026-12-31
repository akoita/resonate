/**
 * The drawn objects of the Resonance cards ("the living instrument"): a month
 * dial, records, sleeves, a turntable, a day dial, an orbit, a patchbay and a
 * pair of decks. All are decorative pictures of numbers the card also states
 * in words, so they are hidden from assistive tech unless they hold controls.
 * Nothing inside an <svg> moves: a record turns on its HTML wrapper, and only
 * while sound plays (web/AGENTS.md animation budget).
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { YearRecap } from "../../lib/api";
import { formatListeningTime, MOMENT_LABELS, MOMENT_ORDER } from "../../lib/listeningStats";

const MONTH_INDEXES = Array.from({ length: 12 }, (_, index) => index);
import { useResonanceWords } from "./useResonanceWords";

const GREY = "#8C8C8C";
const GREY_SOFT = "#C8C8C8";
const CORAL = "#FF6B4A";
const LINE = "rgba(245, 245, 245, 0.16)";

export function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "♪"
  );
}

export function Cover({ src, name, className = "" }: { src: string | null | undefined; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`rz-cover ${className}`} aria-hidden="true">
      {src && !failed ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="rz-cover-fallback">{initials(name)}</span>
      )}
    </span>
  );
}

/** The chapter tag above a title: a small mono label on a Tomato chip. */
export function Tag({ children }: { children: ReactNode }) {
  return <p className="rz-tag">{children}</p>;
}

/**
 * A vinyl record with a label in the middle. Turns only while `spinning`. `readout` (numbers,
 * words) sits over the label but outside the turning platter, so text never rotates.
 */
export function Disc({
  label,
  readout,
  size = "md",
  spinning = false,
  ring,
  className = "",
}: {
  label: ReactNode;
  readout?: ReactNode;
  size?: "sm" | "md" | "lg";
  spinning?: boolean;
  ring?: "grey" | "coral";
  className?: string;
}) {
  return (
    <span
      className={`rz-disc is-${size}${spinning ? " is-spinning" : ""}${ring ? ` has-ring-${ring}` : ""} ${className}`}
      aria-hidden="true"
    >
      <span className="rz-disc-platter">
        <span className="rz-disc-label">{label}</span>
      </span>
      {readout ? <span className="rz-disc-readout">{readout}</span> : null}
    </span>
  );
}

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const a = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

function arcPath(cx: number, cy: number, r: number, from: number, to: number) {
  const start = polar(cx, cy, r, from);
  const end = polar(cx, cy, r, to);
  const large = to - from > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/** The intro's sound signature with the year's four headline numbers around it. */
export function IntroLabels({ labels }: { labels: string[] }) {
  const spots = ["is-top", "is-right", "is-bottom", "is-left"];
  return (
    <>
      {labels.slice(0, 4).map((label, index) => (
        <span key={spots[index]} className={`rz-ring-label ${spots[index]}`} aria-hidden="true">
          {label}
        </span>
      ))}
    </>
  );
}

/** The year as a dial: one bar per month, longest where you listened most. */
export function MonthDial({
  months,
  peak,
  selected,
  centre,
  year,
}: {
  months: number[];
  peak: number | null;
  selected: number | null;
  centre: string;
  year: number;
}) {
  const words = useResonanceWords();
  const max = Math.max(...months, 1);
  const gradient = `rz-dial-${year}`;
  return (
    <div className="rz-month-dial" aria-hidden="true">
      <svg viewBox="0 0 400 400" focusable="false">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={CORAL} />
            <stop offset="100%" stopColor={GREY} />
          </linearGradient>
        </defs>
        <circle cx="200" cy="200" r="186" fill="rgba(10, 10, 10,0.55)" stroke={LINE} strokeDasharray="2 6" />
        <circle cx="200" cy="200" r="132" fill="none" stroke={LINE} />
        <circle cx="200" cy="200" r="84" fill="none" stroke={LINE} />
        {months.map((minutes, index) => {
          const angle = index * 30;
          const length = 8 + (minutes / max) * 82;
          const from = polar(200, 200, 92, angle);
          const to = polar(200, 200, 92 + length, angle);
          const isPeak = index === peak;
          const isSelected = index === selected;
          return (
            <line
              key={index}
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke={isPeak ? `url(#${gradient})` : isSelected ? GREY_SOFT : GREY}
              strokeOpacity={isPeak || isSelected ? 1 : 0.35 + 0.55 * (minutes / max)}
              strokeWidth={isPeak ? 13 : 9}
              strokeLinecap="round"
            />
          );
        })}
        {MONTH_INDEXES.map((index) => {
          const spot = polar(200, 200, 168, index * 30);
          return (
            <text
              key={index}
              x={spot.x}
              y={spot.y}
              className={`rz-dial-month${index === peak ? " is-peak" : ""}${index === selected ? " is-selected" : ""}`}
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {words.monthShort(index).replace(".", "").toUpperCase()}
            </text>
          );
        })}
        <circle cx="200" cy="200" r="66" fill="#1D1D1D" stroke={GREY} strokeWidth="2" />
      </svg>
      <span className="rz-dial-centre">
        <span className="rz-dial-year">{year}</span>
        <span className="rz-dial-value">{centre}</span>
      </span>
    </div>
  );
}

/** Months around the peak as chips; picking one tells its share of the year. */
export function MonthChips({
  months,
  peak,
  selected,
  onSelect,
}: {
  months: number[];
  peak: number;
  selected: number;
  onSelect: (index: number) => void;
}) {
  const t = useTranslations("Resonance");
  const words = useResonanceWords();
  const start = Math.max(0, Math.min(12 - 5, peak - 2));
  const shown = Array.from({ length: 5 }, (_, i) => start + i);
  return (
    <div className="rz-chips" role="group" aria-label={t("visual.monthsAria")}>
      {shown.map((index) => (
        <button
          key={index}
          type="button"
          className={`rz-chip-month${index === selected ? " is-selected" : ""}`}
          aria-pressed={index === selected}
          onClick={() => onSelect(index)}
          disabled={months[index] === undefined}
        >
          {words.monthShort(index)}
          {index === peak ? <span className="rz-chip-peak">{" "}{t("visual.peak")}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** The first song as a needle drop: the sleeve slid half off its record. */
export function NeedleDrop({ cover, title }: { cover: string | null; title: string }) {
  return (
    <div className="rz-needle" aria-hidden="true">
      <Disc size="lg" ring="grey" label={<Cover src={cover} name={title} className="rz-cover-label" />} />
      <span className="rz-sleeve">
        <Cover src={cover} name={title} className="rz-cover-sleeve" />
      </span>
      <span className="rz-tonearm" />
    </div>
  );
}

/** The top artist as a stage poster: their name printed over and over behind the frame. */
export function StagePoster({ name, cover, children }: { name: string; cover: string | null; children: ReactNode }) {
  const row = Array.from({ length: 6 }, () => name).join(" · ");
  return (
    <div className="rz-poster">
      <div className="rz-poster-print" aria-hidden="true">
        {[0, 1, 2, 3].map((line) => (
          <span key={line} className={line % 2 ? "is-alt" : ""}>
            {row}
          </span>
        ))}
      </div>
      <div className="rz-poster-frame">
        <Cover src={cover} name={name} className="rz-cover-poster" />
        <div className="rz-poster-plate">{children}</div>
      </div>
    </div>
  );
}

/** Where the listening went: the top artists as records, ranked and sized by plays. */
export function RecordRow({ artists }: { artists: YearRecap["listening"]["topArtists"] }) {
  const words = useResonanceWords();
  const t = useTranslations("Resonance");
  const max = Math.max(...artists.map((artist) => artist.plays), 1);
  return (
    <ol className="rz-record-row">
      {artists.map((artist, index) => (
        <li key={`${artist.name}-${index}`} style={{ "--rz-scale": (0.7 + 0.3 * Math.sqrt(artist.plays / max)).toFixed(3) } as CSSProperties}>
          <Disc
            size="md"
            ring={index === 0 ? "coral" : undefined}
            label={<Cover src={artist.artworkUrl} name={artist.name} className="rz-cover-label" />}
          />
          <span className="rz-record-name">{artist.name}</span>
          <span className="rz-record-meta">
            {artist.plays.toLocaleString(words.locale)} {artist.plays === 1 ? t("visual.play") : t("visual.plays")}
          </span>
          <span className="rz-record-meta is-time">{formatListeningTime(artist.minutes).text}</span>
        </li>
      ))}
    </ol>
  );
}

/** The top songs as a crate of sleeves (wide) or a cue sheet (narrow). */
export function Crate({ tracks }: { tracks: YearRecap["listening"]["topTracks"] }) {
  const words = useResonanceWords();
  const t = useTranslations("Resonance");
  return (
    <ol className="rz-crate">
      {tracks.map((track, index) => (
        <li key={track.trackId} className={index === 0 ? "is-first" : ""} style={{ "--rz-i": index } as CSSProperties}>
          <span className="rz-crate-rank">{String(index + 1).padStart(2, "0")}</span>
          <Cover src={track.artworkUrl} name={track.title} className="rz-cover-crate" />
          <span className="rz-crate-text">
            <span className="rz-crate-title">{track.title}</span>
            <span className="rz-crate-artist">{track.artistName}</span>
          </span>
          <span className="rz-crate-plays">{t("visual.playCount", { plays: track.plays.toLocaleString(words.locale) })}</span>
        </li>
      ))}
    </ol>
  );
}

const STEM_COLORS = [CORAL, GREY, GREY_SOFT, "#FFB199", "#5C5C5C", "#F5F5F5"];

/**
 * The #1 song on a turntable: one groove per stem, lit while that stem plays.
 * With sound on, each stem's chip plays it alone; pressing it again brings
 * the whole song back.
 */
export function Turntable({
  stems,
  cover,
  title,
  stemsIn,
  soundOn,
  spinning,
  solo,
  onSolo,
}: {
  stems: Array<{ id: string; type: string }>;
  cover: string | null;
  title: string;
  stemsIn: number;
  soundOn: boolean;
  spinning: boolean;
  solo: number | null;
  onSolo?: (index: number | null) => void;
}) {
  const words = useResonanceWords();
  const t = useTranslations("Resonance");
  const audible = (index: number) => (solo !== null ? index === solo : soundOn ? index < stemsIn : true);
  return (
    <div className="rz-turntable">
      <div className="rz-deck" aria-hidden="true">
        <span className={`rz-deck-platter${spinning ? " is-spinning" : ""}`}>
          <svg viewBox="0 0 400 400" focusable="false">
            {stems.map((stem, index) => {
              const r = 186 - index * 22;
              const on = audible(index);
              return (
                <circle
                  key={stem.id}
                  cx="200"
                  cy="200"
                  r={r}
                  fill="none"
                  stroke={STEM_COLORS[index % STEM_COLORS.length]}
                  strokeOpacity={on ? 0.95 : 0.2}
                  strokeWidth={on ? 4 : 2}
                  strokeDasharray={index % 2 ? "3 7" : "14 6"}
                />
              );
            })}
          </svg>
          <span className="rz-deck-label">
            <Cover src={cover} name={title} className="rz-cover-label" />
          </span>
        </span>
        <span className="rz-tonearm is-deck" />
      </div>
      <ul className="rz-stem-chips" aria-label={t("visual.stemsAria")}>
        {stems.map((stem, index) => {
          const name = words.stem(stem.type);
          const on = audible(index);
          const swatch = { "--rz-swatch": STEM_COLORS[index % STEM_COLORS.length] } as CSSProperties;
          return (
            <li key={stem.id}>
              {soundOn && onSolo ? (
                <button
                  type="button"
                  className={`rz-stem-chip${on ? " is-on" : ""}`}
                  style={swatch}
                  aria-pressed={solo === index}
                  onClick={() => onSolo(solo === index ? null : index)}
                >
                  {solo === index ? t("visual.solo", { name }) : name}
                </button>
              ) : (
                <span className={`rz-stem-chip${on ? " is-on" : ""}`} style={swatch}>
                  {name}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The day as a dial: when in the day the plays came, the busiest part lit. */
export function MomentDial({ moments, top }: { moments: YearRecap["listening"]["moments"]; top: string | null }) {
  const tListening = useTranslations("Listening");
  const t = useTranslations("Resonance");
  const total = MOMENT_ORDER.reduce((sum, moment) => sum + (moments[moment] ?? 0), 0) || 1;
  // Morning 6–12, afternoon 12–18, evening 18–24, night 0–6, on a 24 h clock with midnight on top.
  const START: Record<string, number> = { night: 0, morning: 90, afternoon: 180, evening: 270 };
  const topShare = top ? Math.round(((moments[top as keyof typeof moments] ?? 0) / total) * 100) : 0;
  return (
    <div className="rz-moment-dial" aria-hidden="true">
      <svg viewBox="0 0 400 400" focusable="false">
        <defs>
          <linearGradient id="rz-moment-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={GREY} />
            <stop offset="100%" stopColor={CORAL} />
          </linearGradient>
        </defs>
        <circle cx="200" cy="200" r="170" fill="rgba(10, 10, 10,0.55)" stroke={LINE} />
        <circle cx="200" cy="200" r="112" fill="none" stroke={LINE} />
        {MOMENT_ORDER.map((moment) => {
          const share = (moments[moment] ?? 0) / total;
          const from = START[moment] + 4;
          const to = START[moment] + 86;
          const isTop = moment === top;
          return (
            <path
              key={moment}
              d={arcPath(200, 200, 142, from, to)}
              fill="none"
              stroke={isTop ? "url(#rz-moment-grad)" : GREY}
              strokeOpacity={isTop ? 1 : 0.25 + share}
              strokeWidth={6 + share * 26}
              strokeLinecap="round"
            />
          );
        })}
        {[
          ["MIDNIGHT", 0],
          [t("visual.sixAm"), 90],
          ["NOON", 180],
          [t("visual.sixPm"), 270],
        ].map(([label, angle]) => {
          const spot = polar(200, 200, 190, Number(angle));
          return (
            <text key={label} x={spot.x} y={spot.y} className="rz-dial-month" textAnchor="middle" dominantBaseline="middle">
              {label}
            </text>
          );
        })}
        <circle cx="200" cy="200" r="64" fill="#1D1D1D" stroke={GREY} strokeWidth="2" />
      </svg>
      {top && (
        <span className="rz-dial-centre">
          <span className="rz-dial-year">{tListening(`moment.${top as keyof typeof MOMENT_LABELS}`)}</span>
          <span className="rz-dial-value">{topShare}%</span>
        </span>
      )}
    </div>
  );
}

/** New artists as points on an orbit around the number. */
export function Orbit({ count, seedValue, children }: { count: number; seedValue: number; children: ReactNode }) {
  const dots = Math.min(48, Math.max(0, count));
  const inner = Math.ceil(dots / 3);
  return (
    <div className="rz-orbit">
      <svg viewBox="0 0 400 400" focusable="false" aria-hidden="true">
        <circle cx="200" cy="200" r="178" fill="rgba(10, 10, 10,0.55)" stroke={LINE} strokeDasharray="2 6" />
        <circle cx="200" cy="200" r="120" fill="none" stroke={LINE} />
        {Array.from({ length: dots }, (_, index) => {
          const onInner = index < inner;
          const ringCount = onInner ? inner : dots - inner;
          const position = onInner ? index : index - inner;
          const angle = (position / Math.max(1, ringCount)) * 360 + (onInner ? 12 : 0) + (seedValue % 30);
          const spot = polar(200, 200, onInner ? 120 : 178, angle);
          const accent = (index + seedValue) % 5 === 0;
          return <circle key={index} cx={spot.x} cy={spot.y} r={accent ? 6 : 4} fill={accent ? CORAL : GREY_SOFT} />;
        })}
      </svg>
      <div className="rz-orbit-centre">{children}</div>
    </div>
  );
}

/** From listener to maker: stems patched into the remixes you started and published. */
export function Patchbay({ started, published }: { started: number; published: number }) {
  const words = useResonanceWords();
  const t = useTranslations("Resonance");
  const inputs = Math.min(5, Math.max(1, started));
  const drafts = Math.max(0, started - published);
  return (
    <div className="rz-patchbay" aria-hidden="true">
      <svg viewBox="0 0 400 220" focusable="false">
        {Array.from({ length: inputs }, (_, index) => {
          const y = 30 + index * (160 / Math.max(1, inputs - 1 || 1));
          const isDraft = index >= inputs - Math.min(inputs, drafts) && published > 0;
          return (
            <g key={index}>
              <path
                d={`M 52 ${y} C 190 ${y}, 220 110, 318 110`}
                fill="none"
                stroke={index % 2 ? GREY_SOFT : index === 0 ? GREY : CORAL}
                strokeWidth="2.5"
                strokeDasharray={isDraft ? "5 6" : undefined}
                strokeOpacity={isDraft ? 0.55 : 0.95}
              />
              <circle cx="42" cy={y} r="9" fill="#1D1D1D" stroke={index % 2 ? GREY_SOFT : GREY} strokeWidth="2.5" />
            </g>
          );
        })}
        <circle cx="340" cy="110" r="40" fill="#1D1D1D" stroke={CORAL} strokeWidth="2.5" />
        <circle cx="340" cy="110" r="50" fill="none" stroke={CORAL} strokeOpacity="0.35" />
      </svg>
      <span className="rz-patch-out">
        <span className="rz-dial-year">{published > 0 ? t("visual.published") : t("visual.started")}</span>
        <span className="rz-dial-value">{(published > 0 ? published : started).toLocaleString(words.locale)}</span>
      </span>
    </div>
  );
}

/** Two decks and a crossfader: the AI DJ's sets. */
export function Decks({ left, right, spinning }: { left: ReactNode; right: ReactNode; spinning: boolean }) {
  const t = useTranslations("Resonance");
  return (
    <div className="rz-decks" aria-hidden="true">
      <Disc size="md" ring="grey" spinning={spinning} label={null} readout={left} />
      <span className="rz-fader">
        <span className="rz-fader-track">
          <span className="rz-fader-knob">{t("visual.blend")}</span>
        </span>
        <span className="rz-fader-ends">
          <span>A</span>
          <span>B</span>
        </span>
      </span>
      <Disc size="md" ring="coral" spinning={spinning} label={null} readout={right} />
    </div>
  );
}

/** A number with its label, as a small instrument readout. */
export function Readout({ value, label, accent = false }: { value: ReactNode; label: string; accent?: boolean }) {
  return (
    <div className={`rz-readout${accent ? " is-accent" : ""}`}>
      <span className="rz-readout-value">{value}</span>
      <span className="rz-readout-label">{label}</span>
    </div>
  );
}
