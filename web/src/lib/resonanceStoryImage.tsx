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

/** The card's moment dial (same geometry): four arcs of the day, the peak in the brand gradient. */
function momentSvg(shares: Record<"morning" | "afternoon" | "evening" | "night", number>, top: string | null, size: number): string {
  const order = ["morning", "afternoon", "evening", "night"] as const;
  const start: Record<string, number> = { night: 0, morning: 90, afternoon: 180, evening: 270 };
  const total = order.reduce((sum, m) => sum + (shares[m] ?? 0), 0) || 1;
  const arcs = order
    .map((m) => {
      const share = (shares[m] ?? 0) / total;
      const isTop = m === top;
      return `<path d="${arcPath(200, 200, 142, start[m] + 4, start[m] + 86)}" fill="none" stroke="${isTop ? "url(#m)" : VIOLET}" stroke-opacity="${isTop ? 1 : (0.25 + share).toFixed(2)}" stroke-width="${(6 + share * 26).toFixed(1)}" stroke-linecap="round"/>`;
    })
    .join("");
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400"><defs><linearGradient id="m" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${VIOLET}"/><stop offset="100%" stop-color="${CORAL}"/></linearGradient></defs><circle cx="200" cy="200" r="170" fill="rgba(8,8,15,0.55)" stroke="${HAIRLINE}"/><circle cx="200" cy="200" r="112" fill="none" stroke="${HAIRLINE}"/>${arcs}<circle cx="200" cy="200" r="64" fill="#16141F" stroke="${VIOLET}" stroke-width="2"/></svg>`,
  );
}

/** The card's patchbay (same geometry): remix inputs wired into the published output. */
function patchbaySvg(started: number, published: number, width: number): string {
  const inputs = Math.min(5, Math.max(1, started));
  const drafts = Math.max(0, started - published);
  const wires = Array.from({ length: inputs }, (_, index) => {
    const y = 30 + index * (160 / Math.max(1, inputs - 1 || 1));
    const isDraft = index >= inputs - Math.min(inputs, drafts) && published > 0;
    const stroke = index % 2 ? VIOLET_TEXT : index === 0 ? VIOLET : CORAL;
    return `<path d="M 52 ${y} C 190 ${y}, 220 110, 318 110" fill="none" stroke="${stroke}" stroke-width="2.5" ${isDraft ? 'stroke-dasharray="5 6"' : ""} stroke-opacity="${isDraft ? 0.55 : 0.95}"/><circle cx="42" cy="${y}" r="9" fill="#16141F" stroke="${index % 2 ? VIOLET_TEXT : VIOLET}" stroke-width="2.5"/>`;
  }).join("");
  const height = (width * 220) / 400;
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 400 220">${wires}<circle cx="340" cy="110" r="40" fill="#16141F" stroke="${CORAL}" stroke-width="2.5"/><circle cx="340" cy="110" r="50" fill="none" stroke="${CORAL}" stroke-opacity="0.35"/></svg>`,
  );
}

/** The tonearm alone, on the turntable's 400 grid. */
function armSvg(size: number): string {
  return svgData(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400"><circle cx="352" cy="40" r="20" fill="#D9D4F2"/><line x1="352" y1="40" x2="290" y2="230" stroke="#B9B3D6" stroke-width="12" stroke-linecap="round"/><rect x="276" y="222" width="30" height="20" rx="4" fill="${CORAL}" transform="rotate(18 290 232)"/></svg>`,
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
function Deck({ size, value, label, ring }: { size: number; value: string; label: string; ring: string }) {
  const inner = size * 0.42;
  return (
    <div style={{ display: "flex", position: "relative", width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
      <img src={vinylSvg(size, ring)} width={size} height={size} alt="" />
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
          background: "#14131C",
          border: `2px solid ${HAIRLINE}`,
          color: TEXT,
        }}
      >
        <div style={{ display: "flex", fontWeight: 800, fontSize: inner * 0.34, lineHeight: 1 }}>{value}</div>
        <div style={{ display: "flex", fontFamily: MONO, fontSize: inner * 0.13, color: MUTED, letterSpacing: "0.08em", textTransform: "uppercase", marginTop: inner * 0.04 }}>{label}</div>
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
    case "poster": {
      // As on the card: the name printed behind, a framed cover, a plate with the name.
      const side = Math.round(objectSize * (wide ? 0.8 : 0.72));
      const plateFont = Math.round(side * 0.09);
      const row = Array.from({ length: 6 }, () => visual.name).join(" · ");
      return (
        <div style={{ display: "flex", position: "relative", alignItems: "center", justifyContent: "center", width: wide ? side * 1.3 : objectSize * 1.4, height: side * 1.08, overflow: "hidden" }}>
          <div style={{ position: "absolute", left: 0, top: 0, display: "flex", flexDirection: "column", width: "100%", height: "100%", justifyContent: "space-around", opacity: 0.22 }}>
            {[0, 1, 2, 3].map((line) => (
              <div
                key={line}
                style={{ display: "flex", whiteSpace: "nowrap", fontFamily: SERIF, fontStyle: "italic", fontWeight: 700, fontSize: side * 0.13, color: line % 2 ? CORAL : VIOLET_TEXT, marginLeft: line % 2 ? -side * 0.4 : 0 }}
              >
                {row}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", position: "relative", width: side, height: side, borderRadius: side * 0.06, border: `3px solid ${CORAL}`, overflow: "hidden", background: `linear-gradient(135deg, ${VIOLET}, ${CORAL})` }}>
            {visual.cover ? (
              // eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image
              <img src={visual.cover} width={side} height={side} alt="" style={{ width: side, height: side, objectFit: "cover" }} />
            ) : (
              <div style={{ display: "flex", width: side, height: side, alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: side * 0.3, color: TEXT }}>{visual.initials}</div>
            )}
            <div
              style={{
                position: "absolute",
                left: side * 0.08,
                right: side * 0.08,
                bottom: side * 0.07,
                display: "flex",
                justifyContent: "center",
                padding: `${plateFont * 0.35}px ${plateFont * 0.6}px`,
                borderRadius: side * 0.04,
                background: "rgba(8,8,15,0.82)",
                border: `1px solid ${HAIRLINE}`,
                fontFamily: SERIF,
                fontStyle: "italic",
                fontWeight: 700,
                fontSize: plateFont,
                color: TEXT,
                whiteSpace: "nowrap",
                overflow: "hidden",
              }}
            >
              {visual.name}
            </div>
          </div>
        </div>
      );
    }
    case "moment": {
      const size = Math.round(objectSize * (wide ? 0.45 : 0.78));
      return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 30 * scale }}>
          <div style={{ display: "flex", position: "relative", width: size, height: size }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
            <img src={momentSvg(visual.shares, visual.top, size)} width={size} height={size} alt="" />
            {[
              ["MIDNIGHT", 0],
              ["6 AM", 90],
              ["NOON", 180],
              ["6 PM", 270],
            ].map(([label, angle]) => {
              const a = ((Number(angle) - 90) * Math.PI) / 180;
              const font = size * 0.034;
              const x = size / 2 + Math.cos(a) * size * 0.475;
              const y = size / 2 + Math.sin(a) * size * 0.475;
              return (
                <div key={label} style={{ position: "absolute", left: x - font * 3, top: y - font * 0.7, width: font * 6, display: "flex", justifyContent: "center", fontFamily: MONO, fontSize: font, color: MUTED, letterSpacing: "0.08em" }}>
                  {label}
                </div>
              );
            })}
            <div style={{ position: "absolute", left: 0, top: 0, width: size, height: size, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
              <div style={{ display: "flex", fontFamily: MONO, fontSize: size * 0.04, color: CORAL, letterSpacing: "0.08em", textTransform: "uppercase" }}>{visual.label}</div>
              <div style={{ display: "flex", fontWeight: 800, fontSize: size * 0.08 }}>{`${visual.percent}%`}</div>
            </div>
          </div>
          {visual.words.length > 0 && <Visual visual={{ kind: "words", words: visual.words }} kind={kind} seed={seed} scale={scale} wide={wide} objectSize={objectSize} />}
        </div>
      );
    }
    case "patchbay": {
      const width = Math.round(objectSize * (wide ? 1 : 1.2));
      const height = Math.round((width * 220) / 400);
      const out = visual.published > 0 ? visual.published : visual.started;
      return (
        <div style={{ display: "flex", position: "relative", width, height }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
          <img src={patchbaySvg(visual.started, visual.published, width)} width={width} height={height} alt="" />
          <div style={{ position: "absolute", left: (width * 300) / 400, top: (height * 70) / 220, width: (width * 80) / 400, height: (height * 80) / 220, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
            <div style={{ display: "flex", fontFamily: MONO, fontSize: width * 0.022, color: CORAL, letterSpacing: "0.08em" }}>{visual.published > 0 ? "PUBLISHED" : "STARTED"}</div>
            <div style={{ display: "flex", fontWeight: 800, fontSize: width * 0.06 }}>{out.toLocaleString("en")}</div>
          </div>
        </div>
      );
    }
    case "readouts":
      return (
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 20 * scale, maxWidth: wide ? 520 : 820 * scale }}>
          {visual.items.map((item, index) => (
            <div
              key={item.label}
              style={{
                display: "flex",
                flexDirection: "column",
                padding: `${(wide ? 14 : 26) * scale}px ${(wide ? 18 : 32) * scale}px`,
                minWidth: (wide ? 140 : 300) * scale,
                borderRadius: 20 * scale,
                border: `2px solid ${HAIRLINE}`,
                background: SURFACE_HIGH,
              }}
            >
              <div style={{ display: "flex", fontWeight: 800, fontSize: (wide ? 40 : 84) * scale, color: index === 0 ? CORAL : TEXT, lineHeight: 1.05 }}>{item.value}</div>
              <div style={{ display: "flex", fontFamily: MONO, fontSize: (wide ? 14 : 24) * scale, color: MUTED, letterSpacing: "0.08em", textTransform: "uppercase", marginTop: 8 * scale }}>{item.label}</div>
            </div>
          ))}
        </div>
      );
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
            <div style={{ display: "flex", gap: (wide ? 12 : 24) * scale, justifyContent: "center" }}>
              {visual.picks.slice(0, 3).map((pick) => {
                const tile = (wide ? 80 : 200) * scale;
                return (
                  <div key={`${pick.title}-${pick.detail}`} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: tile + 20 * scale }}>
                    <div style={{ display: "flex", width: tile, height: tile, borderRadius: 14 * scale, overflow: "hidden", alignItems: "center", justifyContent: "center", background: `linear-gradient(135deg, ${VIOLET}, ${CORAL})`, fontWeight: 800, fontSize: tile * 0.3 }}>
                      {pick.cover ? (
                        // eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image
                        <img src={pick.cover} width={tile} height={tile} alt="" style={{ width: tile, height: tile, objectFit: "cover" }} />
                      ) : (
                        initials(pick.title)
                      )}
                    </div>
                    <div style={{ display: "flex", marginTop: 10 * scale, fontWeight: 700, fontSize: (wide ? 14 : 28) * scale, maxWidth: tile + 20 * scale, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{pick.title}</div>
                    <div style={{ display: "flex", fontSize: (wide ? 12 : 24) * scale, color: MUTED, maxWidth: tile + 20 * scale, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{pick.detail}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    }
    case "decks": {
      const size = Math.round(objectSize * (wide ? 0.62 : 0.6));
      if (visual.link === "crossfader") {
        // As on the card: violet deck A, the BLEND fader between, Tomato deck B.
        const deck = Math.round(objectSize * (wide ? 0.5 : 0.46));
        const fader = deck * 0.5;
        const font = Math.max(11, deck * 0.07);
        return (
          <div style={{ display: "flex", alignItems: "center", gap: deck * 0.06 }}>
            <Deck size={deck} value={visual.left.value} label={visual.left.label} ring={VIOLET} />
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: fader }}>
              <div style={{ display: "flex", position: "relative", alignItems: "center", justifyContent: "center", width: fader, height: font * 2 }}>
                <div style={{ position: "absolute", left: 0, top: font - 3, width: fader, height: 6, borderRadius: 3, background: HAIRLINE }} />
                <div
                  style={{
                    display: "flex",
                    padding: `${font * 0.3}px ${font * 0.8}px`,
                    borderRadius: 999,
                    background: CORAL,
                    color: CORAL_INK,
                    fontFamily: MONO,
                    fontSize: font,
                    letterSpacing: "0.08em",
                  }}
                >
                  BLEND
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", width: fader, fontFamily: MONO, fontSize: font, color: MUTED, marginTop: font * 0.4 }}>
                <div style={{ display: "flex" }}>A</div>
                <div style={{ display: "flex" }}>B</div>
              </div>
            </div>
            <Deck size={deck} value={visual.right.value} label={visual.right.label} ring={CORAL} />
          </div>
        );
      }
      const gap = size * 0.34;
      return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap }}>
            <Deck size={size} value={visual.left.value} label={visual.left.label} ring={CORAL} />
            <Deck size={size} value={visual.right.value} label={visual.right.label} ring={VIOLET} />
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
          <img src={linkSvg("cable", size * 2 + gap, size * 0.34)} width={size * 2 + gap} height={size * 0.34} alt="" />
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
