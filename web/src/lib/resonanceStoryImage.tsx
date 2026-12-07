/**
 * Draws one Resonance story as an image with `next/og` (Satori): the link
 * preview behind a shared story, and the picture a listener downloads. Satori
 * reads inline styles only and every box needs `display: flex`.
 */
import { signatureRings } from "./resonance";
import { storyInitials, type StoryImageModel, type StoryVisual } from "./resonanceStory";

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
      const inner = 108;
      const outer = inner + 8 + (minutes / max) * 36;
      const x1 = 200 + Math.cos(angle) * inner;
      const y1 = 200 + Math.sin(angle) * inner;
      const x2 = 200 + Math.cos(angle) * outer;
      const y2 = 200 + Math.sin(angle) * outer;
      const colour = index === peak ? CORAL : VIOLET;
      return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${colour}" stroke-width="13" stroke-linecap="round"/>`;
    })
    .join("");
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400"><circle cx="200" cy="200" r="190" fill="${SURFACE_HIGH}"/><circle cx="200" cy="200" r="98" fill="none" stroke="${VIOLET}" stroke-width="3"/><circle cx="200" cy="200" r="140" fill="none" stroke="${HAIRLINE}" stroke-width="2"/><circle cx="200" cy="200" r="186" fill="none" stroke="${HAIRLINE}" stroke-width="2" stroke-dasharray="2 8"/>${bars}</svg>`,
  );
}

/**
 * The needle drop as on the card: a record ringed in violet, its sleeve leaning
 * in front (a gradient sleeve; `Needle` lays the cover over it when there is one)
 * and the arm on it.
 */
function needleSvg(size: number): string {
  const grooves = [118, 100, 82]
    .map((r) => `<circle cx="232" cy="200" r="${r}" fill="none" stroke="rgba(244,242,255,0.08)" stroke-width="2"/>`)
    .join("");
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400"><defs><linearGradient id="l" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${VIOLET}"/><stop offset="100%" stop-color="${CORAL}"/></linearGradient></defs><circle cx="232" cy="200" r="150" fill="none" stroke="${VIOLET}" stroke-width="3"/><circle cx="232" cy="200" r="138" fill="#0B0A12" stroke="${HAIRLINE}" stroke-width="2"/>${grooves}<circle cx="232" cy="200" r="44" fill="#D9D4F2" opacity="0.85"/><circle cx="232" cy="200" r="5" fill="${INK}"/><g transform="rotate(-8 128 214)"><rect x="34" y="120" width="188" height="188" rx="12" fill="url(#l)" stroke="${CORAL}" stroke-width="3"/><rect x="34" y="120" width="188" height="188" rx="12" fill="#FFFFFF" opacity="0.06"/></g><circle cx="364" cy="46" r="18" fill="#D9D4F2"/><line x1="364" y1="46" x2="318" y2="222" stroke="#B9B3D6" stroke-width="12" stroke-linecap="round"/><rect x="304" y="214" width="28" height="20" rx="4" fill="${CORAL}" transform="rotate(15 318 224)"/></svg>`,
  );
}

/** The needle drop, with the first song's cover on the sleeve when the download has one. */
function Needle({ size, cover }: { size: number; cover?: string | null }) {
  const u = size / 400;
  const side = 188 * u;
  return (
    <div style={{ display: "flex", position: "relative", width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
      <img src={needleSvg(size)} width={size} height={size} alt="" />
      {cover && (
        // eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image
        <img
          src={cover}
          width={side}
          height={side}
          alt=""
          style={{
            position: "absolute",
            left: 34 * u,
            top: 120 * u,
            width: side,
            height: side,
            objectFit: "cover",
            borderRadius: 12 * u,
            border: `${Math.max(2, 3 * u)}px solid ${CORAL}`,
            transform: "rotate(-8deg)",
          }}
        />
      )}
    </div>
  );
}

const initials = storyInitials;

/** A record for the stems turntable: violet dotted and Tomato dashed rings, grooves, and the arm. */
function turntableSvg(size: number): string {
  const grooves = [0.4, 0.34, 0.28]
    .map((f) => `<circle cx="200" cy="200" r="${f * 400}" fill="none" stroke="rgba(244,242,255,0.08)" stroke-width="2" stroke-dasharray="${f > 0.3 ? "10 8" : "none"}"/>`)
    .join("");
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400"><defs><radialGradient id="v" cx="0.4" cy="0.35" r="0.8"><stop offset="0%" stop-color="#22202e"/><stop offset="75%" stop-color="#0b0a12"/></radialGradient></defs><circle cx="200" cy="200" r="196" fill="#15141d" stroke="${HAIRLINE}" stroke-width="2"/><circle cx="200" cy="200" r="182" fill="none" stroke="${CORAL}" stroke-width="4" stroke-dasharray="16 10"/><circle cx="200" cy="200" r="170" fill="url(#v)"/><circle cx="200" cy="200" r="164" fill="none" stroke="${VIOLET}" stroke-width="3" stroke-dasharray="2 7" stroke-linecap="round"/>${grooves}</svg>`,
  );
}

/** The tonearm alone, on the turntable's 400 grid. */
function armSvg(size: number): string {
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400"><circle cx="352" cy="40" r="20" fill="#D9D4F2"/><line x1="352" y1="40" x2="290" y2="230" stroke="#B9B3D6" stroke-width="12" stroke-linecap="round"/><rect x="276" y="222" width="30" height="20" rx="4" fill="${CORAL}" transform="rotate(18 290 232)"/></svg>`,
  );
}

/** A soft cone of light from above onto the record. */
function spotlightSvg(size: number): string {
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400"><defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${VIOLET}" stop-opacity="0.55"/><stop offset="100%" stop-color="${VIOLET}" stop-opacity="0"/></linearGradient><radialGradient id="g" cx="0.5" cy="0.5" r="0.5"><stop offset="0%" stop-color="${CORAL}" stop-opacity="0.35"/><stop offset="100%" stop-color="${CORAL}" stop-opacity="0"/></radialGradient></defs><polygon points="170,0 230,0 380,330 20,330" fill="url(#b)"/><ellipse cx="200" cy="230" rx="190" ry="170" fill="url(#g)"/><rect x="160" y="0" width="80" height="10" rx="4" fill="#D9D4F2" opacity="0.8"/></svg>`,
  );
}

/** What joins two decks: a crossfader for the DJ, a patch cable for remixes. */
function linkSvg(link: "crossfader" | "cable", width: number, height: number): string {
  const w = 400;
  const h = (400 * height) / width;
  const body =
    link === "crossfader"
      ? `<rect x="120" y="${h / 2 - 3}" width="160" height="6" rx="3" fill="${HAIRLINE}"/><rect x="186" y="${h / 2 - 12}" width="28" height="24" rx="5" fill="${CORAL}"/>`
      : `<path d="M 80 2 C 80 ${h}, 320 ${h}, 320 2" fill="none" stroke="${CORAL}" stroke-width="5" stroke-linecap="round"/><circle cx="80" cy="4" r="7" fill="${CORAL}"/><circle cx="320" cy="4" r="7" fill="${VIOLET}"/>`;
  return svgData(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${w} ${h.toFixed(1)}">${body}</svg>`);
}

/** A record label: the cover when there is one, else initials on the brand gradient. */
function Label({ size, left, top, cover, text }: { size: number; left: number; top: number; cover?: string | null; text: string }) {
  if (cover) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image
      <img src={cover} width={size} height={size} alt="" style={{ position: "absolute", left, top, width: size, height: size, borderRadius: 999, objectFit: "cover" }} />
    );
  }
  return (
    <div
      style={{
        position: "absolute",
        left,
        top,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        borderRadius: 999,
        background: `linear-gradient(135deg, ${VIOLET}, ${CORAL})`,
        color: TEXT,
        fontWeight: 800,
        fontSize: size * 0.34,
      }}
    >
      {text}
    </div>
  );
}

/** The spindle dot on a label. */
function Spindle({ size, centre }: { size: number; centre: number }) {
  const dot = Math.max(6, size * 0.025);
  return <div style={{ position: "absolute", left: centre - dot / 2, top: centre - dot / 2, width: dot, height: dot, borderRadius: 999, background: INK }} />;
}

/** One deck: a record with a number and a word on its label. */
function Deck({ size, value, label, lead }: { size: number; value: string; label: string; lead: boolean }) {
  const inner = size * 0.46;
  return (
    <div style={{ display: "flex", position: "relative", width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
      <img src={vinylSvg(size, lead ? CORAL : VIOLET)} width={size} height={size} alt="" />
      <div
        style={{
          position: "absolute",
          left: (size - inner) / 2,
          top: (size - inner) / 2,
          width: inner,
          height: inner,
          borderRadius: 999,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: lead ? CORAL : SURFACE_HIGH,
          border: `2px solid ${lead ? CORAL : HAIRLINE}`,
          color: lead ? CORAL_INK : TEXT,
        }}
      >
        <div style={{ display: "flex", fontWeight: 800, fontSize: inner * 0.34, lineHeight: 1 }}>{value}</div>
        <div style={{ display: "flex", fontFamily: MONO, fontSize: inner * 0.12, letterSpacing: "0.08em", textTransform: "uppercase", marginTop: inner * 0.04 }}>{label}</div>
      </div>
    </div>
  );
}

/** Deterministic dots around the orbit, one per new artist up to a cap. */
function orbitSvg(count: number, size: number): string {
  const rings = [0.46, 0.36, 0.26];
  const ringSvg = rings
    .map((f, i) => `<circle cx="200" cy="200" r="${f * 400}" fill="none" stroke="${i === 0 ? VIOLET : HAIRLINE}" stroke-width="2" ${i === 0 ? 'stroke-dasharray="3 9" stroke-linecap="round"' : ""}/>`)
    .join("");
  const dots: string[] = [];
  const shown = Math.min(Math.max(count, 0), 36);
  for (let i = 0; i < shown; i++) {
    const ring = rings[i % 3];
    const angle = (i * 137.5 * Math.PI) / 180;
    const x = 200 + Math.cos(angle) * ring * 400;
    const y = 200 + Math.sin(angle) * ring * 400;
    const r = i === 0 ? 11 : 4 + ((i * 7) % 5);
    const fill = i === 0 ? CORAL : i % 4 === 1 ? VIOLET_TEXT : i % 4 === 2 ? VIOLET : "rgba(244,242,255,0.55)";
    dots.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${fill}"/>`);
  }
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400">${ringSvg}<circle cx="200" cy="200" r="78" fill="#0B0A12" stroke="${HAIRLINE}" stroke-width="2"/>${dots.join("")}</svg>`,
  );
}

/** A vinyl record (grooves, no label): the label sits on top as a box. */
function vinylSvg(size: number, ring: string | null): string {
  const grooves = [0.46, 0.4, 0.34, 0.28]
    .map((f) => `<circle cx="100" cy="100" r="${f * 200}" fill="none" stroke="rgba(244,242,255,0.07)" stroke-width="1.5"/>`)
    .join("");
  const edge = ring ? `<circle cx="100" cy="100" r="98" fill="none" stroke="${ring}" stroke-width="3"/>` : "";
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 200 200"><defs><radialGradient id="v" cx="0.35" cy="0.3" r="0.8"><stop offset="0%" stop-color="#2a2836"/><stop offset="70%" stop-color="#0b0a12"/></radialGradient></defs><circle cx="100" cy="100" r="96" fill="url(#v)" stroke="${HAIRLINE}" stroke-width="1.5"/>${grooves}${edge}</svg>`,
  );
}

/** A record row: one vinyl per artist, sized by plays, the leader ringed in Tomato. */
function Records({ artists, scale, wide }: { artists: Array<{ name: string; share: string; detail?: string; weight: number; cover?: string | null }>; scale: number; wide: boolean }) {
  const max = Math.max(...artists.map((a) => a.weight), 0.01);
  // Tall formats get bigger records, three over two; the wide preview keeps one row.
  const base = (wide ? 70 : 200) * scale;
  const cell = wide ? base + 10 : base + 40 * scale;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "flex-end", columnGap: (wide ? 8 : 30) * scale, rowGap: 36 * scale, maxWidth: wide ? 440 : cell * 3 + 60 * scale }}>
      {artists.map((artist, index) => {
        const size = Math.round(base * (0.7 + 0.3 * Math.sqrt(artist.weight / max)));
        const label = size * 0.4;
        return (
          <div key={artist.name} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 * scale, width: cell }}>
            <div style={{ display: "flex", position: "relative", width: size, height: size }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
              <img src={vinylSvg(size, index === 0 ? CORAL : null)} width={size} height={size} alt="" />
              {artist.cover ? (
                // eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image
                <img
                  src={artist.cover}
                  width={label}
                  height={label}
                  alt=""
                  style={{ position: "absolute", left: (size - label) / 2, top: (size - label) / 2, width: label, height: label, borderRadius: 999, objectFit: "cover" }}
                />
              ) : (
              <div
                style={{
                  position: "absolute",
                  left: (size - label) / 2,
                  top: (size - label) / 2,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: label,
                  height: label,
                  borderRadius: 999,
                  background: `linear-gradient(135deg, ${VIOLET}, ${CORAL})`,
                  color: TEXT,
                  fontWeight: 800,
                  fontSize: label * 0.34,
                }}
              >
                {initials(artist.name)}
              </div>
              )}
            </div>
            <div style={{ display: "flex", marginTop: 6 * scale, fontSize: (wide ? 14 : 30) * scale, fontWeight: 700, maxWidth: cell, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>
              {artist.name}
            </div>
            <div style={{ display: "flex", fontFamily: MONO, fontSize: (wide ? 13 : 24) * scale, color: index === 0 ? CORAL : MUTED }}>{artist.share}</div>
            {artist.detail && (
              <div style={{ display: "flex", fontFamily: MONO, fontSize: (wide ? 12 : 22) * scale, color: MUTED }}>{artist.detail}</div>
            )}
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
  cover,
}: {
  cover?: string | null;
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
    case "months": {
      const size = objectSize;
      const labels = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
      const font = Math.round(size * 0.036);
      return (
        <div style={{ display: "flex", position: "relative", width: size, height: size }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
          <img src={monthDialSvg(visual.months, visual.peak, size)} width={size} height={size} alt="" />
          {labels.map((label, index) => {
            const angle = (index / 12) * Math.PI * 2 - Math.PI / 2;
            const r = size * 0.44;
            const x = size / 2 + Math.cos(angle) * r;
            const y = size / 2 + Math.sin(angle) * r;
            return (
              <div
                key={label}
                style={{
                  position: "absolute",
                  display: "flex",
                  justifyContent: "center",
                  left: x - font * 2,
                  top: y - font * 0.7,
                  width: font * 4,
                  fontFamily: MONO,
                  fontSize: font,
                  letterSpacing: "0.08em",
                  color: index === visual.peak ? CORAL : MUTED,
                }}
              >
                {label}
              </div>
            );
          })}
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: size,
              height: size,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: size * 0.01,
            }}
          >
            <div style={{ display: "flex", fontFamily: MONO, fontSize: font * 1.1, color: CORAL, letterSpacing: "0.08em" }}>{visual.centre.year}</div>
            <div style={{ display: "flex", fontWeight: 800, fontSize: font * 1.9 }}>{visual.centre.label}</div>
          </div>
        </div>
      );
    }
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
                {item.cover && (
                  // eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image
                  <img
                    src={item.cover}
                    width={(wide ? 44 : 84) * scale}
                    height={(wide ? 44 : 84) * scale}
                    alt=""
                    style={{ width: (wide ? 44 : 84) * scale, height: (wide ? 44 : 84) * scale, borderRadius: 10 * scale, objectFit: "cover", flexShrink: 0 }}
                  />
                )}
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
    case "turntable": {
      // Leaves room for the chips under it.
      const size = Math.round(objectSize * (wide ? 0.62 : 0.82));
      const label = size * 0.36;
      return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 36 * scale }}>
          <div style={{ display: "flex", position: "relative", width: size, height: size }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
            <img src={turntableSvg(size)} width={size} height={size} alt="" />
            <Label size={label} left={(size - label) / 2} top={(size - label) / 2} cover={visual.cover} text={visual.initials} />
            <Spindle size={size} centre={size / 2} />
            {/* The arm sits over the label, drawn on its own layer. */}
            {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
            <img src={armSvg(size)} width={size} height={size} alt="" style={{ position: "absolute", left: 0, top: 0 }} />
          </div>
          <Visual visual={{ kind: "words", words: visual.words }} kind={kind} seed={seed} scale={scale} wide={wide} objectSize={objectSize} />
        </div>
      );
    }
    case "spotlight": {
      const size = objectSize;
      const label = size * 0.42;
      return (
        <div style={{ display: "flex", position: "relative", width: size, height: size }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
          <img src={spotlightSvg(size)} width={size} height={size} alt="" />
          <div style={{ display: "flex", position: "absolute", left: size * 0.12, top: size * 0.16, width: size * 0.76, height: size * 0.76 }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
            <img src={vinylSvg(size * 0.76, CORAL)} width={size * 0.76} height={size * 0.76} alt="" />
            <Label size={label} left={(size * 0.76 - label) / 2} top={(size * 0.76 - label) / 2} cover={visual.cover} text={visual.initials} />
            <Spindle size={size} centre={(size * 0.76) / 2} />
          </div>
        </div>
      );
    }
    case "orbit": {
      const size = Math.round(objectSize * (visual.picks.length > 0 ? (wide ? 0.5 : 0.78) : 1));
      return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 28 * scale, width: "100%" }}>
          {visual.count > 0 && (
            <div style={{ display: "flex", position: "relative", width: size, height: size }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
              <img src={orbitSvg(visual.count, size)} width={size} height={size} alt="" />
              <div style={{ position: "absolute", left: 0, top: 0, width: size, height: size, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                <div style={{ display: "flex", fontWeight: 800, fontSize: size * 0.11, lineHeight: 1 }}>{visual.value}</div>
                <div style={{ display: "flex", fontFamily: MONO, fontSize: size * 0.035, color: VIOLET_TEXT, letterSpacing: "0.08em", textTransform: "uppercase", marginTop: size * 0.015 }}>{visual.label}</div>
              </div>
            </div>
          )}
          {visual.picks.length > 0 && (
            <Visual
              visual={{ kind: "list", items: visual.picks.slice(0, wide ? 2 : 3).map((pick) => ({ title: pick.title, detail: pick.detail, cover: pick.cover })) }}
              kind={kind}
              seed={seed}
              scale={scale * (wide ? 0.7 : 0.8)}
              wide={wide}
              objectSize={objectSize}
            />
          )}
        </div>
      );
    }
    case "decks": {
      const size = Math.round(objectSize * (wide ? 0.62 : 0.6));
      const gap = size * 0.34;
      return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap }}>
            <Deck size={size} value={visual.left.value} label={visual.left.label} lead />
            <Deck size={size} value={visual.right.value} label={visual.right.label} lead={false} />
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
          <img src={linkSvg(visual.link, size * 2 + gap, size * 0.34)} width={size * 2 + gap} height={size * 0.34} alt="" />
        </div>
      );
    }
    case "none":
      return kind === "first" ? <Needle size={objectSize} cover={cover} /> : null;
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
  const objectSize = format === "story" ? 660 : format === "square" ? 340 : 300;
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
  const visual = <Visual visual={model.visual} kind={model.kind} seed={seed} scale={scale} wide={wide} objectSize={objectSize} cover={model.cover} />;
  const after = (model.cue || model.note) && (
    <div style={{ display: "flex", flexDirection: "column", alignItems: wide ? "flex-start" : "center", gap: 10 * scale, maxWidth: wide ? 520 : width - 200 * scale }}>
      {model.cue && (
        <div style={{ display: "flex", fontFamily: MONO, color: CORAL, fontSize: (wide ? 15 : 26) * scale, letterSpacing: "0.1em", textTransform: "uppercase", textAlign: wide ? "left" : "center" }}>
          {model.cue}
        </div>
      )}
      {model.note && (
        <div style={{ display: "flex", color: MUTED, fontSize: (wide ? 18 : 32) * scale, textAlign: wide ? "left" : "center" }}>{model.note}</div>
      )}
    </div>
  );
  const drawn = (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%", gap: (wide ? 14 : 36) * scale }}>
      {visual}
      {after}
    </div>
  );
  const hasVisual = model.visual.kind !== "none" || model.kind === "first" || Boolean(after);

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
