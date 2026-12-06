/**
 * Resonance share cards, drawn on a canvas in three shapes so they fit where
 * people post: a 9:16 story, a 1:1 square for feeds, and a wide card for
 * messages and link posts. Drawn from numbers only (no catalog artwork), so the
 * image never carries another artist's cover and needs no cross-origin reads.
 */
import type { YearRecap } from "./api";
import { formatListeningTime } from "./listeningStats";
import { monthlyMinutes, type ResonanceArchetype, signatureRings } from "./resonance";

export type ShareFormat = "story" | "square" | "wide";

export const SHARE_FORMATS: Record<ShareFormat, { width: number; height: number; label: string; hint: string }> = {
  story: { width: 1080, height: 1920, label: "Story", hint: "9:16, for stories and status" },
  square: { width: 1080, height: 1080, label: "Square", hint: "1:1, for feeds" },
  wide: { width: 1200, height: 630, label: "Wide", hint: "For messages and link posts" },
};

const INK = "#08080F";
const SURFACE = "#12111A";
const SURFACE_HIGH = "#1B1A26";
const HAIRLINE = "rgba(244, 242, 255, 0.12)";
const VIOLET = "#7C5CFF";
const VIOLET_TEXT = "#B7A6FF";
const CORAL = "#FF6B4A";
const CORAL_INK = "#1A0700";
const TEXT = "#F4F2FF";
const MUTED = "rgba(244, 242, 255, 0.7)";

export interface ShareCardLine {
  label: string;
  value: string;
}

/** The facts on a share card, most telling first. Never names another listener. */
export function shareCardLines(recap: YearRecap): ShareCardLine[] {
  const lines: ShareCardLine[] = [];
  const { listening, support, making } = recap;
  if (listening.minutes > 0) lines.push({ label: "Listened", value: formatListeningTime(listening.minutes).text });
  const top = listening.topArtists[0];
  if (top) lines.push({ label: "Top artist", value: top.name });
  const track = listening.topTracks[0];
  if (track) lines.push({ label: "Top song", value: track.title });
  if (listening.artists > 0) {
    lines.push({ label: "Artists I listened to", value: listening.artists.toLocaleString("en") });
  }
  if (making.remixesStarted > 0) {
    lines.push({ label: "Remixes made", value: making.remixesStarted.toLocaleString("en") });
  } else if (support.stemsBought + support.showsBacked > 0) {
    lines.push({ label: "Direct support", value: `${(support.stemsBought + support.showsBacked).toLocaleString("en")}` });
  }
  return lines.slice(0, 4);
}

export function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** The flat stage the story plays on: ink edge, surface card, one soft violet glow. */
export function drawStage(ctx: CanvasRenderingContext2D, width: number, height: number, inset: number, radius: number) {
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, width, height);
  roundRect(ctx, inset, inset, width - inset * 2, height - inset * 2, radius);
  ctx.fillStyle = SURFACE;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const glow = ctx.createRadialGradient(width / 2, height * 0.46, 0, width / 2, height * 0.46, Math.max(width, height) * 0.55);
  glow.addColorStop(0, "rgba(124, 92, 255, 0.16)");
  glow.addColorStop(1, "rgba(124, 92, 255, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
  roundRect(ctx, inset, inset, width - inset * 2, height - inset * 2, radius);
  ctx.strokeStyle = HAIRLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
}

/** The Resonant R, from the brand mark's own paths (64-unit box). */
export function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 64, size / 64);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 7;
  ctx.strokeStyle = VIOLET;
  ctx.stroke(new Path2D("M17 10V54"));
  ctx.stroke(new Path2D("M17 10H24A14 14 0 0 1 24 38H17"));
  ctx.lineWidth = 4;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
  ctx.stroke(new Path2D("M24 19A5 5 0 0 1 24 29"));
  ctx.lineWidth = 7;
  ctx.strokeStyle = CORAL;
  ctx.stroke(new Path2D("M31 41L46 54"));
  ctx.restore();
}

/** A Tomato tag with mono ink, like the cards' chapter tags. Returns its width. */
export function drawTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, mono: string, align: "left" | "center") {
  ctx.font = `500 ${px}px ${mono}`;
  const label = text.toUpperCase();
  const padX = px * 0.9;
  const w = ctx.measureText(label).width + padX * 2 + label.length * px * 0.12;
  const h = px * 1.9;
  const left = align === "center" ? x - w / 2 : x;
  roundRect(ctx, left, y, w, h, h / 2);
  ctx.fillStyle = CORAL;
  ctx.fill();
  ctx.fillStyle = CORAL_INK;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let cursor = left + padX;
  for (const char of label) {
    ctx.fillText(char, cursor, y + h / 2 + px * 0.05);
    cursor += ctx.measureText(char).width + px * 0.12;
  }
  ctx.textBaseline = "alphabetic";
  return w;
}

function drawSignature(ctx: CanvasRenderingContext2D, recap: YearRecap, seed: string, x: number, y: number, size: number) {
  // Framed like the closing card's signature.
  roundRect(ctx, x, y, size, size, size * 0.06);
  ctx.fillStyle = "#0B0A12";
  ctx.fill();
  ctx.strokeStyle = HAIRLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  const pad = size * 0.08;
  const inner = size - pad * 2;
  const rings = signatureRings(monthlyMinutes(recap), seed, 400);
  ctx.save();
  ctx.translate(x + pad, y + pad);
  ctx.scale(inner / 400, inner / 400);
  const gradient = ctx.createLinearGradient(0, 0, 400, 400);
  gradient.addColorStop(0, VIOLET);
  gradient.addColorStop(1, CORAL);
  ctx.strokeStyle = gradient;
  ctx.lineJoin = "round";
  for (const ring of [...rings].reverse()) {
    ctx.globalAlpha = ring.opacity;
    ctx.lineWidth = ring.width * 1.4;
    ctx.stroke(new Path2D(ring.d));
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = TEXT;
  ctx.beginPath();
  ctx.arc(200, 200, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** One stat tile: a mono label over a bold value, the first value in Tomato. */
function drawTile(
  ctx: CanvasRenderingContext2D,
  line: ShareCardLine,
  box: { x: number; y: number; w: number; h: number },
  px: number,
  fonts: { sans: string; mono: string },
  accent: boolean,
) {
  roundRect(ctx, box.x, box.y, box.w, box.h, px * 0.5);
  ctx.fillStyle = SURFACE_HIGH;
  ctx.fill();
  ctx.strokeStyle = HAIRLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  const padX = px * 0.7;
  ctx.textAlign = "left";
  ctx.fillStyle = accent ? CORAL : TEXT;
  ctx.font = `700 ${px}px ${fonts.sans}`;
  ctx.fillText(fitText(ctx, line.value, box.w - padX * 2), box.x + padX, box.y + box.h * 0.5);
  ctx.fillStyle = MUTED;
  ctx.font = `500 ${px * 0.46}px ${fonts.mono}`;
  ctx.fillText(fitText(ctx, line.label.toUpperCase(), box.w - padX * 2), box.x + padX, box.y + box.h * 0.8);
}

/** The archetype in the serif, shrunk to fit and wrapped onto two lines at most. */
function drawName(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, maxWidth: number, px: number, serif: string, align: CanvasTextAlign) {
  ctx.textAlign = align;
  ctx.fillStyle = TEXT;
  let size = px;
  const font = () => `italic 700 ${size}px ${serif}`;
  ctx.font = font();
  while (size > px * 0.6 && ctx.measureText(name).width > maxWidth * 1.9) {
    size -= 4;
    ctx.font = font();
  }
  const words = name.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(next).width > maxWidth) {
      lines.push(current);
      current = word;
    } else current = next;
  }
  if (current) lines.push(current);
  const shown = lines.slice(0, 2);
  shown.forEach((line, index) => ctx.fillText(fitText(ctx, line, maxWidth), x, y + index * size * 1.1));
  return y + (shown.length - 1) * size * 1.1;
}

/** The page's font stacks: brand sans, the Resonance serif and the mono. */
export interface ShareFonts {
  sans: string;
  serif: string;
  mono: string;
}

/** Reads the font stacks the Resonance page has loaded, so canvas text matches the screen. */
export function pageShareFonts(): ShareFonts {
  if (typeof document === "undefined") return { sans: "sans-serif", serif: "Georgia, serif", mono: "monospace" };
  const body = getComputedStyle(document.body);
  const page = document.querySelector(".rz-page");
  const serif = page ? getComputedStyle(page).getPropertyValue("--font-rz-serif").trim() : "";
  const mono = body.getPropertyValue("--font-mono").trim();
  return {
    sans: body.fontFamily || "sans-serif",
    serif: serif ? `${serif}, Georgia, serif` : "Georgia, serif",
    mono: mono ? `${mono}, monospace` : "monospace",
  };
}

/**
 * Draws one share card in the story's look: a flat stage, a Tomato tag, the
 * year's name in the serif, the framed signature and stat tiles.
 */
export function drawShareCard(
  canvas: HTMLCanvasElement,
  recap: YearRecap,
  archetype: ResonanceArchetype,
  options: { format: ShareFormat; fonts: ShareFonts; seed: string; host: string },
) {
  const { width, height } = SHARE_FORMATS[options.format];
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { sans, serif, mono } = options.fonts;
  const story = options.format === "story";
  const wide = options.format === "wide";
  const inset = story ? 40 : wide ? 22 : 32;
  drawStage(ctx, width, height, inset, story ? 48 : 32);

  // Header: mark and "RESONANCE <year>".
  const headX = inset + (story ? 56 : 40);
  const headY = inset + (story ? 56 : wide ? 30 : 40);
  const markSize = story ? 52 : 40;
  drawMark(ctx, headX, headY, markSize);
  ctx.textAlign = "left";
  ctx.font = `500 ${story ? 28 : 22}px ${mono}`;
  ctx.fillStyle = MUTED;
  const brand = "RESONANCE ";
  ctx.fillText(brand, headX + markSize + 14, headY + markSize * 0.68);
  ctx.fillStyle = CORAL;
  ctx.fillText(String(recap.year), headX + markSize + 14 + ctx.measureText(brand).width, headY + markSize * 0.68);

  const lines = shareCardLines(recap);
  const tag = `My ${recap.year} in Resonance`;

  if (story) {
    drawTag(ctx, tag, width / 2, 330, 26, mono, "center");
    const nameEnd = drawName(ctx, archetype.name, width / 2, 480, 860, 96, serif, "center");
    const sigSize = 600;
    const sigY = nameEnd + 70;
    drawSignature(ctx, recap, options.seed, (width - sigSize) / 2, sigY, sigSize);
    const tileW = 420;
    const tileH = 140;
    const gap = 20;
    const left = (width - tileW * 2 - gap) / 2;
    lines.forEach((line, index) => {
      drawTile(
        ctx,
        line,
        { x: left + (index % 2) * (tileW + gap), y: sigY + sigSize + 50 + Math.floor(index / 2) * (tileH + gap), w: tileW, h: tileH },
        46,
        { sans, mono },
        index === 0,
      );
    });
  } else {
    const sigSize = wide ? 400 : 460;
    const sigX = inset + (wide ? 40 : 58);
    const sigY = wide ? (height - sigSize) / 2 + 14 : 270;
    drawSignature(ctx, recap, options.seed, sigX, sigY, sigSize);
    const textX = sigX + sigSize + (wide ? 40 : 48);
    const textW = width - inset - (wide ? 40 : 58) - textX;
    const top = wide ? 130 : 270;
    drawTag(ctx, tag, textX, top, wide ? 17 : 20, mono, "left");
    const nameEnd = drawName(ctx, archetype.name, textX, top + (wide ? 92 : 110), textW, wide ? 50 : 60, serif, "left");
    const tileH = wide ? 86 : 96;
    const gap = wide ? 12 : 14;
    const columns = wide ? 2 : 1;
    const tileW = (textW - gap * (columns - 1)) / columns;
    const tilesTop = nameEnd + (wide ? 36 : 44);
    lines.forEach((line, index) => {
      drawTile(
        ctx,
        line,
        { x: textX + (index % columns) * (tileW + gap), y: tilesTop + Math.floor(index / columns) * (tileH + gap), w: tileW, h: tileH },
        wide ? 28 : 32,
        { sans, mono },
        index === 0,
      );
    });
  }

  // Footer: wordmark, tagline and host.
  const footY = height - inset - (story ? 64 : wide ? 34 : 44);
  ctx.textAlign = "left";
  ctx.fillStyle = TEXT;
  ctx.font = `800 ${story ? 38 : 26}px ${sans}`;
  ctx.fillText("Resonate", headX, footY);
  ctx.fillStyle = MUTED;
  ctx.font = `500 ${story ? 26 : 18}px ${sans}`;
  ctx.fillText("A music streaming app in development", headX, footY + (story ? 38 : 26));
  ctx.textAlign = "right";
  ctx.fillStyle = VIOLET_TEXT;
  ctx.font = `500 ${story ? 24 : 18}px ${mono}`;
  ctx.fillText(fitText(ctx, options.host, width / 2), width - headX, footY + (story ? 38 : 26));
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}
