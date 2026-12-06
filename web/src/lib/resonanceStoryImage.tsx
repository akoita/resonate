/**
 * Draws one Resonance story as an image with `next/og` (Satori): the link
 * preview behind a shared story, and the picture a listener downloads. Satori
 * reads inline styles only and every box needs `display: flex`.
 */
import { signatureRings } from "./resonance";
import type { StoryImageModel, StoryVisual } from "./resonanceStory";

export type StoryImageFormat = "story" | "square" | "wide";

export const STORY_IMAGE_SIZES: Record<StoryImageFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  wide: { width: 1200, height: 630 },
};

export function isStoryImageFormat(value: unknown): value is StoryImageFormat {
  return value === "story" || value === "square" || value === "wide";
}

const INK = "#08080F";
const SURFACE = "#12111A";
const SURFACE_HIGH = "#1B1A26";
const HAIRLINE = "rgba(244,242,255,0.12)";
const VIOLET = "#7C5CFF";
const VIOLET_TEXT = "#B7A6FF";
const CORAL = "#FF6B4A";
const CORAL_INK = "#1A0700";
const TEXT = "#F4F2FF";
const MUTED = "rgba(244,242,255,0.7)";
const SERIF = "'Playfair', Georgia, serif";
const MONO = "'JetBrains Mono', monospace";
const SANS = "'Be Vietnam Pro', sans-serif";

/** The brand mark (the Resonant R), drawn without the file's metadata. */
const MARK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" fill="none"><path d="M17 10V54" stroke="#7C5CFF" stroke-width="7" stroke-linecap="round"/><path d="M17 10H24A14 14 0 0 1 24 38H17" stroke="#7C5CFF" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 19A5 5 0 0 1 24 29" stroke="#FFFFFF" stroke-opacity="0.9" stroke-width="4" stroke-linecap="round"/><path d="M31 41L46 54" stroke="#FF6B4A" stroke-width="7" stroke-linecap="round"/></svg>';

function svgData(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

const MARK = svgData(MARK_SVG);

function signatureSvg(months: number[], seed: string, size: number): string {
  const rings = signatureRings(months, seed, 400);
  const paths = [...rings]
    .reverse()
    .map(
      (ring) =>
        `<path d="${ring.d}" fill="none" stroke="url(#g)" stroke-width="${ring.width}" stroke-linejoin="round" opacity="${ring.opacity}"/>`,
    )
    .join("");
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${VIOLET}"/><stop offset="100%" stop-color="${CORAL}"/></linearGradient></defs>${paths}<circle cx="200" cy="200" r="5" fill="${TEXT}"/></svg>`,
  );
}

/** The month dial: twelve radial bars, the loudest month in Tomato. */
function monthDialSvg(months: number[], peak: number | null, size: number): string {
  const max = Math.max(...months, 1);
  const bars = months
    .map((minutes, index) => {
      const angle = (index / 12) * Math.PI * 2 - Math.PI / 2;
      const inner = 112;
      const outer = inner + 14 + (minutes / max) * 62;
      const x1 = 200 + Math.cos(angle) * inner;
      const y1 = 200 + Math.sin(angle) * inner;
      const x2 = 200 + Math.cos(angle) * outer;
      const y2 = 200 + Math.sin(angle) * outer;
      const colour = index === peak ? CORAL : VIOLET;
      return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${colour}" stroke-width="13" stroke-linecap="round"/>`;
    })
    .join("");
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400"><circle cx="200" cy="200" r="190" fill="${SURFACE_HIGH}"/><circle cx="200" cy="200" r="98" fill="none" stroke="${HAIRLINE}" stroke-width="2"/><circle cx="200" cy="200" r="186" fill="none" stroke="${HAIRLINE}" stroke-width="2" stroke-dasharray="2 8"/>${bars}</svg>`,
  );
}

/** A record with a turntable arm: the needle drop. */
function needleSvg(size: number): string {
  const grooves = [150, 128, 106, 84]
    .map((r) => `<circle cx="190" cy="210" r="${r}" fill="none" stroke="rgba(244,242,255,0.08)" stroke-width="2"/>`)
    .join("");
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400"><defs><linearGradient id="l" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${VIOLET}"/><stop offset="100%" stop-color="${CORAL}"/></linearGradient></defs><circle cx="190" cy="210" r="172" fill="#0B0A12" stroke="${HAIRLINE}" stroke-width="2"/>${grooves}<circle cx="190" cy="210" r="58" fill="url(#l)"/><circle cx="190" cy="210" r="6" fill="${INK}"/><circle cx="350" cy="58" r="20" fill="#D9D4F2"/><line x1="350" y1="58" x2="262" y2="250" stroke="#B9B3D6" stroke-width="12" stroke-linecap="round"/><rect x="246" y="240" width="30" height="22" rx="4" fill="${CORAL}" transform="rotate(25 261 251)"/></svg>`,
  );
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0][0]}${words[1][0]}` : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

/** A record row: one disc per artist, sized by share, the leader ringed in Tomato. */
function Records({ artists, scale, wide }: { artists: Array<{ name: string; share: string; weight: number }>; scale: number; wide: boolean }) {
  const max = Math.max(...artists.map((a) => a.weight), 0.01);
  const base = (wide ? 70 : 150) * scale;
  return (
    <div style={{ display: "flex", justifyContent: "center", alignItems: "flex-end", gap: (wide ? 8 : 18) * scale }}>
      {artists.map((artist, index) => {
        const size = Math.round(base * (0.62 + 0.38 * Math.sqrt(artist.weight / max)));
        return (
          <div key={artist.name} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 * scale, width: base + 10 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: size,
                height: size,
                borderRadius: 999,
                background: "radial-gradient(circle, #1A1924 0%, #0B0A12 70%)",
                border: index === 0 ? `3px solid ${CORAL}` : `2px solid ${HAIRLINE}`,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: size * 0.42,
                  height: size * 0.42,
                  borderRadius: 999,
                  background: `linear-gradient(135deg, ${VIOLET}, ${CORAL})`,
                  color: TEXT,
                  fontWeight: 800,
                  fontSize: size * 0.14,
                }}
              >
                {initials(artist.name)}
              </div>
            </div>
            <div style={{ display: "flex", fontSize: (wide ? 14 : 26) * scale, fontWeight: 700, maxWidth: base + 10, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>
              {artist.name}
            </div>
            <div style={{ display: "flex", fontFamily: MONO, fontSize: (wide ? 13 : 22) * scale, color: index === 0 ? CORAL : MUTED }}>{artist.share}</div>
          </div>
        );
      })}
    </div>
  );
}

function Visual({
  visual,
  kind,
  seed,
  scale,
  wide,
  objectSize,
}: {
  visual: StoryVisual;
  kind: string;
  seed: string;
  scale: number;
  wide: boolean;
  objectSize: number;
}) {
  switch (visual.kind) {
    case "signature": {
      const size = objectSize;
      return (
        <div
          style={{
            display: "flex",
            padding: 20 * scale,
            borderRadius: 32 * scale,
            border: `2px solid ${HAIRLINE}`,
            background: "#0B0A12",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
          <img src={signatureSvg(visual.months, seed, size)} width={size} height={size} alt="" />
        </div>
      );
    }
    case "months":
      // eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image
      return <img src={monthDialSvg(visual.months, visual.peak, objectSize)} width={objectSize} height={objectSize} alt="" />;
    case "planets":
      return <Records artists={visual.artists} scale={scale} wide={wide} />;
    case "list":
      return (
        <div style={{ display: "flex", flexDirection: "column", width: "100%", maxWidth: wide ? 520 : 860 * scale }}>
          {visual.items.map((item, index) => {
            const numbered = !/^\d/.test(item.title);
            return (
              <div
                key={`${item.title}-${index}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 24 * scale,
                  padding: `${(wide ? 10 : 20) * scale}px ${(wide ? 12 : 24) * scale}px`,
                  borderRadius: 18 * scale,
                  border: index === 0 && numbered ? `2px solid ${CORAL}` : `2px solid ${HAIRLINE}`,
                  background: SURFACE_HIGH,
                  marginBottom: (wide ? 8 : 14) * scale,
                }}
              >
                <div style={{ display: "flex", fontFamily: MONO, color: CORAL, fontSize: (wide ? 20 : 30) * scale, minWidth: (wide ? 34 : 52) * scale }}>
                  {numbered ? String(index + 1).padStart(2, "0") : item.title}
                </div>
                <div style={{ display: "flex", flexDirection: "column", flexGrow: 1 }}>
                  {numbered && (
                    <div style={{ display: "flex", fontSize: (wide ? 24 : 40) * scale, fontWeight: 700 }}>{item.title}</div>
                  )}
                  <div style={{ display: "flex", fontSize: (wide ? 18 : numbered ? 28 : 36) * scale, color: numbered ? MUTED : TEXT, fontWeight: numbered ? 400 : 700 }}>
                    {item.detail}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      );
    case "words": {
      const stems = kind === "stems";
      const dots = [CORAL, VIOLET, VIOLET_TEXT, "#FFB199", "#5B3DE0"];
      return (
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: wide ? "flex-start" : "center", gap: 16 * scale, maxWidth: wide ? 520 : 880 * scale }}>
          {visual.words.map((word, index) => {
            const lead = index === 0 && !stems;
            return (
              <div
                key={word}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12 * scale,
                  padding: `${12 * scale}px ${26 * scale}px`,
                  borderRadius: 999,
                  fontSize: (wide ? 22 : 36) * scale,
                  fontWeight: 700,
                  color: lead ? CORAL_INK : TEXT,
                  background: lead ? CORAL : SURFACE_HIGH,
                  border: `2px solid ${lead ? CORAL : HAIRLINE}`,
                }}
              >
                {stems && (
                  <div style={{ display: "flex", width: 14 * scale, height: 14 * scale, borderRadius: 999, background: dots[index % dots.length] }} />
                )}
                {word}
              </div>
            );
          })}
        </div>
      );
    }
    case "none":
      // eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image
      return kind === "first" ? <img src={needleSvg(objectSize)} width={objectSize} height={objectSize} alt="" /> : null;
    default:
      return null;
  }
}

/** The image as Satori elements, sized for `format`. `site` is the host shown in the footer. */
export function StoryImage({
  model,
  seed,
  format,
  site,
}: {
  model: StoryImageModel;
  seed: string;
  format: StoryImageFormat;
  site: string;
}) {
  const { width, height } = STORY_IMAGE_SIZES[format];
  const wide = format === "wide";
  const scale = format === "story" ? 1 : format === "square" ? 0.78 : 1;
  const objectSize = format === "story" ? 600 : format === "square" ? 360 : 300;
  const align = wide ? "flex-start" : "center";
  const textAlign = wide ? "left" : "center";
  const long = (value: string) => value.length > 16;
  const bigSize = (model.big && long(model.big) ? (wide ? 64 : 104) : wide ? 104 : 180) * scale;
  const titleSize = (model.big ? (wide ? 36 : 60) : long(model.title) ? (wide ? 50 : 84) : wide ? 60 : 100) * scale;

  const text = (
    <div style={{ display: "flex", flexDirection: "column", alignItems: align, textAlign, gap: (wide ? 12 : 26) * scale, maxWidth: wide ? 560 : width - 200 * scale }}>
      <div
        style={{
          display: "flex",
          padding: `${(wide ? 6 : 10) * scale}px ${(wide ? 14 : 24) * scale}px`,
          borderRadius: 999,
          background: CORAL,
          color: CORAL_INK,
          fontFamily: MONO,
          fontSize: (wide ? 17 : 26) * scale,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
        }}
      >
        {model.eyebrow}
      </div>
      {model.big && (
        <div style={{ display: "flex", fontFamily: SERIF, fontStyle: "italic", fontSize: bigSize, fontWeight: 700, lineHeight: 1.02 }}>
          {model.big}
        </div>
      )}
      <div style={{ display: "flex", fontFamily: SERIF, fontStyle: "italic", fontSize: titleSize, fontWeight: 700, lineHeight: 1.08 }}>
        {model.title}
      </div>
      {model.lines.map((line) => (
        <div key={line} style={{ display: "flex", fontSize: (wide ? 22 : 34) * scale, color: MUTED, lineHeight: 1.4 }}>
          {line}
        </div>
      ))}
    </div>
  );
  const drawn = <Visual visual={model.visual} kind={model.kind} seed={seed} scale={scale} wide={wide} objectSize={objectSize} />;
  const hasVisual = model.visual.kind !== "none" || model.kind === "first";

  return (
    <div
      style={{
        width,
        height,
        display: "flex",
        padding: wide ? 24 : 40 * scale,
        backgroundColor: INK,
        color: TEXT,
        fontFamily: SANS,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          flexGrow: 1,
          padding: wide ? "28px 44px" : `${56 * scale}px ${60 * scale}px`,
          borderRadius: (wide ? 28 : 48) * scale,
          border: `2px solid ${HAIRLINE}`,
          backgroundColor: SURFACE,
          backgroundImage: "radial-gradient(circle at 50% 46%, rgba(124,92,255,0.16) 0%, transparent 62%)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 * scale, fontFamily: MONO, fontSize: (wide ? 18 : 28) * scale, letterSpacing: "0.16em", color: MUTED }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
          <img src={MARK} width={(wide ? 34 : 52) * scale} height={(wide ? 34 : 52) * scale} alt="" />
          <div style={{ display: "flex" }}>
            RESONANCE&nbsp;<span style={{ color: CORAL }}>{model.year}</span>
          </div>
        </div>

        {wide ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 36 }}>
            {text}
            {hasVisual && <div style={{ display: "flex", maxWidth: 440, flexShrink: 0, justifyContent: "center" }}>{drawn}</div>}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: (format === "square" ? 36 : 64) * scale, flexGrow: 1, justifyContent: "center" }}>
            {text}
            {hasVisual && <div style={{ display: "flex", justifyContent: "center", width: "100%" }}>{drawn}</div>}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 24 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ display: "flex", fontWeight: 800, fontSize: (wide ? 24 : 38) * scale }}>Resonate</div>
            <div style={{ display: "flex", color: MUTED, fontSize: (wide ? 17 : 26) * scale }}>A music streaming app in development</div>
          </div>
          <div style={{ display: "flex", fontFamily: MONO, color: VIOLET_TEXT, fontSize: (wide ? 16 : 24) * scale }}>{site}</div>
        </div>
      </div>
    </div>
  );
}
