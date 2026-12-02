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
const VIOLET = "#7C5CFF";
const CORAL = "#FF6B4A";
const TEXT = "#F4F2FF";
const MUTED = "rgba(244, 242, 255, 0.66)";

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

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

function drawBackground(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, width, height);
  const glowA = ctx.createRadialGradient(width * 0.2, height * 0.15, 0, width * 0.2, height * 0.15, Math.max(width, height) * 0.7);
  glowA.addColorStop(0, "rgba(124, 92, 255, 0.45)");
  glowA.addColorStop(1, "rgba(124, 92, 255, 0)");
  ctx.fillStyle = glowA;
  ctx.fillRect(0, 0, width, height);
  const glowB = ctx.createRadialGradient(width * 0.9, height * 0.95, 0, width * 0.9, height * 0.95, Math.max(width, height) * 0.6);
  glowB.addColorStop(0, "rgba(255, 107, 74, 0.35)");
  glowB.addColorStop(1, "rgba(255, 107, 74, 0)");
  ctx.fillStyle = glowB;
  ctx.fillRect(0, 0, width, height);
}

function drawSignature(ctx: CanvasRenderingContext2D, recap: YearRecap, seed: string, x: number, y: number, size: number) {
  const rings = signatureRings(monthlyMinutes(recap), seed, 400);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 400, size / 400);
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

interface Layout {
  signature: { x: number; y: number; size: number };
  text: { x: number; y: number; width: number; align: CanvasTextAlign };
  scale: number;
}

function layoutFor(format: ShareFormat): Layout {
  switch (format) {
    case "story":
      return { signature: { x: 190, y: 190, size: 700 }, text: { x: 540, y: 1010, width: 900, align: "center" }, scale: 1 };
    case "square":
      return { signature: { x: 60, y: 200, size: 520 }, text: { x: 600, y: 300, width: 430, align: "left" }, scale: 0.78 };
    case "wide":
      return { signature: { x: 50, y: 85, size: 460 }, text: { x: 560, y: 150, width: 590, align: "left" }, scale: 0.62 };
  }
}

/**
 * Draws one share card. `fontFamily` is the page's own font stack, so the card
 * uses the brand typeface once it has loaded.
 */
export function drawShareCard(
  canvas: HTMLCanvasElement,
  recap: YearRecap,
  archetype: ResonanceArchetype,
  options: { format: ShareFormat; fontFamily: string; seed: string; host: string },
) {
  const { width, height } = SHARE_FORMATS[options.format];
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const layout = layoutFor(options.format);
  const font = (weight: number, px: number) => `${weight} ${Math.round(px * layout.scale)}px ${options.fontFamily}`;

  drawBackground(ctx, width, height);
  drawSignature(ctx, recap, options.seed, layout.signature.x, layout.signature.y, layout.signature.size);

  const { x, width: textWidth, align } = layout.text;
  let y = layout.text.y;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = CORAL;
  ctx.font = font(700, 34);
  ctx.fillText(fitText(ctx, `MY ${recap.year} IN RESONANCE`, textWidth), x, y);
  y += 96 * layout.scale;

  ctx.fillStyle = TEXT;
  // The name shrinks to fit rather than being cut.
  let namePx = 84;
  ctx.font = font(800, namePx);
  while (namePx > 48 && ctx.measureText(archetype.name).width > textWidth) {
    namePx -= 4;
    ctx.font = font(800, namePx);
  }
  ctx.fillText(fitText(ctx, archetype.name, textWidth), x, y);
  y += 90 * layout.scale;

  for (const line of shareCardLines(recap)) {
    ctx.fillStyle = MUTED;
    ctx.font = font(500, 30);
    ctx.fillText(fitText(ctx, line.label, textWidth), x, y);
    y += 50 * layout.scale;
    ctx.fillStyle = TEXT;
    ctx.font = font(700, 48);
    ctx.fillText(fitText(ctx, line.value, textWidth), x, y);
    y += 74 * layout.scale;
  }

  // Footer: wordmark and tagline, bottom corner.
  ctx.textAlign = options.format === "story" ? "center" : "left";
  const footerX = options.format === "story" ? width / 2 : layout.text.x;
  const footerY = height - (options.format === "story" ? 120 : 52);
  ctx.fillStyle = TEXT;
  ctx.font = font(800, 40);
  ctx.fillText("Resonate", footerX, footerY);
  ctx.fillStyle = MUTED;
  ctx.font = font(500, 26);
  ctx.fillText(fitText(ctx, `Fair music, from stem to stage · ${options.host}`, textWidth), footerX, footerY + 40 * layout.scale);
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}
