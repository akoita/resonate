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
const VIOLET = "#7C5CFF";
const CORAL = "#FF6B4A";
const TEXT = "#F4F2FF";
const MUTED = "rgba(244,242,255,0.7)";

/** Per-story colour world, matching the cards on screen. */
const WORLDS: Record<string, [string, string]> = {
  time: ["#2A1A5E", "#5A2A3A"],
  first: ["#1D2350", "#3B1F4A"],
  "top-artist": ["#3A1838", "#1C1650"],
  "fair-share": ["#1E1750", "#3A2030"],
  tracks: ["#1A2148", "#341A44"],
  stems: ["#14283A", "#2D1A4A"],
  sound: ["#33183F", "#1A2650"],
  discovery: ["#101C3C", "#2E1648"],
  support: ["#3A1E24", "#1E1A4A"],
  making: ["#2A1240", "#3E2018"],
  dj: ["#16224A", "#3A1A3A"],
};

function signatureSvg(months: number[], seed: string, size: number): string {
  const rings = signatureRings(months, seed, 400);
  const paths = [...rings]
    .reverse()
    .map(
      (ring) =>
        `<path d="${ring.d}" fill="none" stroke="url(#g)" stroke-width="${ring.width}" stroke-linejoin="round" opacity="${ring.opacity}"/>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${VIOLET}"/><stop offset="100%" stop-color="${CORAL}"/></linearGradient></defs>${paths}<circle cx="200" cy="200" r="5" fill="${TEXT}"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

function Visual({
  visual,
  seed,
  scale,
  wide,
  signatureSize,
}: {
  visual: StoryVisual;
  seed: string;
  scale: number;
  wide: boolean;
  signatureSize: number;
}) {
  switch (visual.kind) {
    case "signature": {
      const size = signatureSize;
      // eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image
      return <img src={signatureSvg(visual.months, seed, size)} width={size} height={size} alt="" />;
    }
    case "months": {
      const max = Math.max(...visual.months, 1);
      const height = (wide ? 240 : 420) * scale;
      return (
        <div style={{ display: "flex", alignItems: "flex-end", gap: 10 * scale, height }}>
          {visual.months.map((minutes, index) => (
            <div
              key={index}
              style={{
                display: "flex",
                width: (wide ? 22 : 46) * scale,
                height: Math.max(6, (minutes / max) * height),
                borderRadius: 999,
                background:
                  index === visual.peak
                    ? `linear-gradient(180deg, ${CORAL}, ${VIOLET})`
                    : "linear-gradient(180deg, rgba(124,92,255,0.85), rgba(124,92,255,0.25))",
              }}
            />
          ))}
        </div>
      );
    }
    case "planets": {
      const max = Math.max(...visual.artists.map((a) => a.weight), 0.01);
      const colours = [VIOLET, CORAL, "#B7A6FF", "#FFB199", "#5B3DE0"];
      return (
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 28 * scale }}>
          {visual.artists.map((artist, index) => {
            const size = Math.round((wide ? 70 : 120) * scale * (0.55 + 0.75 * Math.sqrt(artist.weight / max)));
            return (
              <div key={artist.name} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 * scale }}>
                <div
                  style={{
                    display: "flex",
                    width: size,
                    height: size,
                    borderRadius: 999,
                    background: `radial-gradient(circle at 32% 30%, rgba(255,255,255,0.75), ${colours[index % colours.length]} 38%, rgba(8,8,15,0.9) 100%)`,
                  }}
                />
                <div style={{ display: "flex", fontSize: (wide ? 20 : 30) * scale, fontWeight: 700, maxWidth: 260 * scale }}>
                  {artist.name}
                </div>
                <div style={{ display: "flex", fontSize: (wide ? 18 : 26) * scale, color: MUTED }}>{artist.share}</div>
              </div>
            );
          })}
        </div>
      );
    }
    case "list":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: (wide ? 10 : 22) * scale, width: "100%" }}>
          {visual.items.map((item, index) => (
            <div key={`${item.title}-${index}`} style={{ display: "flex", alignItems: "baseline", gap: 18 * scale }}>
              <div style={{ display: "flex", color: CORAL, fontWeight: 800, fontSize: (wide ? 26 : 44) * scale, minWidth: 40 * scale }}>
                {visual.items.length > 1 && !/^\d/.test(item.title) ? String(index + 1) : ""}
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", fontSize: (wide ? 28 : 48) * scale, fontWeight: 700 }}>{item.title}</div>
                <div style={{ display: "flex", fontSize: (wide ? 20 : 32) * scale, color: MUTED }}>{item.detail}</div>
              </div>
            </div>
          ))}
        </div>
      );
    case "words":
      return (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16 * scale }}>
          {visual.words.map((word, index) => (
            <div
              key={word}
              style={{
                display: "flex",
                padding: `${10 * scale}px ${24 * scale}px`,
                borderRadius: 999,
                fontSize: (wide ? 26 : 44) * scale * (index === 0 ? 1.25 : 1),
                fontWeight: index === 0 ? 800 : 600,
                color: index === 0 ? INK : TEXT,
                background: index === 0 ? CORAL : "rgba(124,92,255,0.28)",
                border: "1px solid rgba(244,242,255,0.18)",
              }}
            >
              {word}
            </div>
          ))}
        </div>
      );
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
  const scale = format === "story" ? 1 : format === "square" ? 0.8 : 1;
  const [from, to] = WORLDS[model.kind] ?? ["#1C1650", "#3A1838"];
  const bigSize = (model.big && model.big.length > 14 ? (wide ? 72 : 110) : wide ? 110 : 190) * scale;

  const text = (
    <div style={{ display: "flex", flexDirection: "column", gap: (wide ? 10 : 22) * scale, maxWidth: wide ? 640 : width - 160 }}>
      <div style={{ display: "flex", color: CORAL, fontSize: (wide ? 22 : 34) * scale, fontWeight: 700, letterSpacing: "0.16em", textTransform: "uppercase" }}>
        {model.eyebrow}
      </div>
      {model.big && (
        <div style={{ display: "flex", fontSize: bigSize, fontWeight: 800, lineHeight: 1, letterSpacing: "-0.03em" }}>{model.big}</div>
      )}
      <div style={{ display: "flex", fontSize: (wide ? 48 : 76) * scale, fontWeight: 800, lineHeight: 1.08, letterSpacing: "-0.02em" }}>
        {model.title}
      </div>
      {model.lines.map((line) => (
        <div key={line} style={{ display: "flex", fontSize: (wide ? 24 : 38) * scale, color: MUTED, lineHeight: 1.35 }}>
          {line}
        </div>
      ))}
    </div>
  );
  const visual = model.visual.kind === "none" ? null : (
      <Visual
        visual={model.visual}
        seed={seed}
        scale={scale}
        wide={wide}
        signatureSize={format === "story" ? 620 : format === "square" ? 340 : 380}
      />
    );

  return (
    <div
      style={{
        width,
        height,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: wide ? "48px 64px" : `${90 * scale}px ${80 * scale}px`,
        color: TEXT,
        fontFamily: "'Be Vietnam Pro', sans-serif",
        backgroundColor: INK,
        backgroundImage: `radial-gradient(circle at 18% 12%, ${from} 0%, transparent 60%), radial-gradient(circle at 88% 92%, ${to} 0%, transparent 62%)`,
        position: "relative",
      }}
    >
      <div
        style={{
          position: "absolute",
          display: "flex",
          right: wide ? -20 : -40,
          bottom: wide ? -60 : -80,
          fontSize: wide ? 300 : 460 * scale,
          fontWeight: 900,
          color: "rgba(244,242,255,0.05)",
          letterSpacing: "-0.04em",
        }}
      >
        {model.backdrop}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: (wide ? 22 : 32) * scale, letterSpacing: "0.18em", fontWeight: 700 }}>
        <div style={{ display: "flex", color: MUTED }}>
          RESONANCE&nbsp;<span style={{ color: CORAL }}>{model.year}</span>
        </div>
      </div>

      {wide ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 40 }}>
          {text}
          {visual && <div style={{ display: "flex", maxWidth: 440, justifyContent: "center" }}>{visual}</div>}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: (format === "square" ? 40 : 70) * scale, flexGrow: 1, justifyContent: "center" }}>
          {text}
          {visual && <div style={{ display: "flex", justifyContent: "center" }}>{visual}</div>}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", fontSize: (wide ? 20 : 30) * scale }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", fontWeight: 800, fontSize: (wide ? 26 : 40) * scale }}>
            <span style={{ color: VIOLET }}>R</span>&nbsp;Resonate
          </div>
          <div style={{ display: "flex", color: MUTED }}>Fair music, from stem to stage.</div>
        </div>
        <div style={{ display: "flex", color: MUTED }}>{site}</div>
      </div>
    </div>
  );
}
