/**
 * The picture behind a shared release (#3033): its cover, the real shape of
 * its opening song, and its name, on the cover's own colours. Drawn with
 * `next/og` (Satori): inline styles only, and every box needs `display: flex`.
 */
export type ReleaseImageFormat = "wide" | "square" | "story";

export const RELEASE_IMAGE_SIZES: Record<ReleaseImageFormat, { width: number; height: number }> = {
  wide: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
};

export function isReleaseImageFormat(value: unknown): value is ReleaseImageFormat {
  return value === "wide" || value === "square" || value === "story";
}

export interface ReleaseImageModel {
  title: string;
  artist: string;
  /** The cover as a data URI, or null when the release has none. */
  cover: string | null;
  /** The cover blurred to fill the picture, as a data URI. */
  backdrop: string | null;
  /** A bright colour taken from the cover. */
  accent: string;
  /** Bar heights from 0 to 1, or empty when the song isn't measured yet: never a made-up shape. */
  bars: number[];
}

const TEXT = "#F4F2FF";
const INK = "#08080F";
const MARK =
  "data:image/svg+xml;base64," +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" fill="none"><path d="M17 10V54" stroke="#F4F2FF" stroke-width="7" stroke-linecap="round"/><path d="M17 10H24A14 14 0 0 1 24 38H17" stroke="#F4F2FF" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 19A5 5 0 0 1 24 29" stroke="#F4F2FF" stroke-opacity="0.7" stroke-width="4" stroke-linecap="round"/><path d="M31 41L46 54" stroke="#F4F2FF" stroke-width="7" stroke-linecap="round"/></svg>',
  );

/** Wide scripts take about twice the room of Latin letters. */
export function visualLength(text: string): number {
  return Array.from(text).reduce((sum, char) => sum + (/[\u1100-\u11ff\u2e80-\ud7af\uf900-\ufaff\uff00-\uff60]/.test(char) ? 1.9 : 1), 0);
}

/**
 * Whether Satori can draw this text. It neither joins letters nor sets text
 * from right to left, so Arabic, Hebrew and the Indic scripts would come out
 * wrong. The picture leaves such a name out rather than garble it; the link
 * preview shows it as text right beside.
 */
export function isDrawable(text: string): boolean {
  return !/[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Tibetan}\p{Script=Myanmar}\p{Script=Khmer}\p{Script=Mongolian}]/u.test(text);
}

/** The largest size at which `text` fits in `lines` lines of `width` pixels. */
export function fitFontSize(text: string, width: number, lines: number, max: number, min: number): number {
  const longestWord = Math.max(...text.split(/\s+/).map(visualLength));
  // Bold Be Vietnam Pro averages 0.58em a letter; wrapping wastes about a tenth of each line.
  const byArea = (width * lines * 0.9) / (visualLength(text) * 0.58);
  const byWord = width / (longestWord * 0.62);
  return Math.round(Math.max(min, Math.min(max, byArea, byWord)));
}

function Waveform({ bars, accent, width, height }: { bars: number[]; accent: string; width: number; height: number }) {
  const pitch = width / bars.length;
  const thick = pitch * 0.58;
  const shapes = bars
    .map((bar, index) => {
      const tall = Math.max(thick, bar * height);
      return `<rect x="${(index * pitch + (pitch - thick) / 2).toFixed(1)}" y="${((height - tall) / 2).toFixed(1)}" width="${thick.toFixed(1)}" height="${tall.toFixed(1)}" rx="${(thick / 2).toFixed(1)}"/>`;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><g fill="${accent}">${shapes}</g></svg>`;
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- Satori draws images from <img>
  return <img src={`data:image/svg+xml;base64,${btoa(svg)}`} width={width} height={height} />;
}

function Cover({ model, size }: { model: ReleaseImageModel; size: number }) {
  const radius = Math.round(size * 0.05);
  const shadow = "0 30px 80px rgba(0,0,0,0.55)";
  if (model.cover) {
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- Satori draws images from <img>
    return <img src={model.cover} width={size} height={size} style={{ borderRadius: radius, objectFit: "cover", boxShadow: shadow }} />;
  }
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        borderRadius: radius,
        background: "linear-gradient(135deg, #7C5CFF, #FF6B4A)",
        boxShadow: shadow,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- Satori draws images from <img> */}
      <img src={MARK} width={size * 0.5} height={size * 0.5} />
    </div>
  );
}

function Words({ model, width, lines, max, centred }: { model: ReleaseImageModel; width: number; lines: number; max: number; centred: boolean }) {
  const title = isDrawable(model.title);
  const artist = isDrawable(model.artist);
  if (!title && !artist) return null;
  const size = fitFontSize(model.title, width, lines, max, Math.round(max * 0.42));
  const clamp = { display: "block", maxWidth: width, textAlign: centred ? "center" : "left", textOverflow: "ellipsis", overflow: "hidden" } as const;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: centred ? "center" : "flex-start", width }}>
      {title ? (
        <div style={{ ...clamp, lineClamp: lines, fontSize: size, fontWeight: 800, lineHeight: 1.12, letterSpacing: "-0.02em", paddingBottom: size * 0.08 }}>
          {model.title}
        </div>
      ) : null}
      {artist ? (
        <div style={{ ...clamp, lineClamp: 1, marginTop: Math.round(max * 0.1), fontSize: Math.round(max * 0.42), fontWeight: 700, lineHeight: 1.3, color: model.accent }}>
          {model.artist}
        </div>
      ) : null}
    </div>
  );
}

function Wordmark({ size }: { size: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: size * 0.35, fontSize: size, fontWeight: 700, letterSpacing: "-0.01em" }}>
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- Satori draws images from <img> */}
      <img src={MARK} width={size * 1.3} height={size * 1.3} />
      Resonate
    </div>
  );
}

export function ReleaseImage({ model, format }: { model: ReleaseImageModel; format: ReleaseImageFormat }) {
  const { width, height } = RELEASE_IMAGE_SIZES[format];
  const wide = format === "wide";
  const pad = wide ? 60 : 84;
  const inner = width - pad * 2;
  const bars = model.bars.length > 0;
  // Without a title to read, the song takes its place.
  const titled = isDrawable(model.title);
  return (
    <div style={{ display: "flex", position: "relative", width, height, background: INK, color: TEXT, fontFamily: "'Be Vietnam Pro', sans-serif" }}>
      {model.backdrop ? (
        // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- Satori draws images from <img>
        <img src={model.backdrop} width={width} height={height} style={{ position: "absolute", top: 0, left: 0 }} />
      ) : null}
      <div style={{ display: "flex", position: "absolute", top: 0, left: 0, width, height, background: "linear-gradient(180deg, rgba(8,8,15,0.5), rgba(8,8,15,0.82))" }} />
      {wide ? (
        <div style={{ display: "flex", width, height, padding: pad, gap: 56, alignItems: "center" }}>
          <Cover model={model} size={510} />
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: inner - 566, height: 510 }}>
            <Wordmark size={26} />
            <Words model={model} width={inner - 566} lines={3} max={84} centred={false} />
            {bars ? <Waveform bars={model.bars} accent={model.accent} width={inner - 566} height={titled ? 110 : 280} /> : <div style={{ display: "flex" }} />}
          </div>
        </div>
      ) : (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "space-between",
            width,
            height,
            // A story keeps clear of the app's own bars at the top and bottom.
            padding: format === "story" ? `250px ${pad}px 300px` : `64px ${pad}px 56px`,
          }}
        >
          <Cover model={model} size={format === "story" ? inner - 60 : 500} />
          {bars ? <Waveform bars={model.bars} accent={model.accent} width={inner} height={format === "story" ? 170 : 100} /> : null}
          <Words model={model} width={inner} lines={format === "story" ? 3 : 2} max={format === "story" ? 104 : 76} centred />
          <Wordmark size={format === "story" ? 38 : 28} />
        </div>
      )}
    </div>
  );
}
