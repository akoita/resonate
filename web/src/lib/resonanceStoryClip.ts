/**
 * A Resonance story as a short silent clip: the story image's layout, drawn
 * on a canvas frame by frame, with the card's motion (bars grow, the record
 * spins and the arm drops, records roll in, numbers count up), recorded in
 * the browser with MediaRecorder. Like the downloaded images it shows numbers,
 * names and the listener's covers; it is silent, so no catalog audio.
 */
import type { YearRecap } from "./api";
import type { ResonanceCardKind } from "./resonance";
import { drawMark, drawStage, drawTag, fitText, roundRect, type ShareFonts } from "./resonanceShareImage";
import { API_BASE } from "./api";
import { storyImageModel, storyInitials, type StoryImageModel } from "./resonanceStory";

export type ClipFormat = "story" | "square";

export const CLIP_SIZES: Record<ClipFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
};

/** The stories that move enough to be worth a clip. */
export const CLIP_KINDS: readonly ResonanceCardKind[] = ["time", "first", "fair-share"];

export function hasClip(kind: ResonanceCardKind): boolean {
  return CLIP_KINDS.includes(kind);
}

/** Seconds: the motion, then a hold on the finished story. */
export const CLIP_SECONDS = 7;
const MOTION_END = 0.72;

const SURFACE_HIGH = "#1B1A26";
const HAIRLINE = "rgba(244, 242, 255, 0.12)";
const VIOLET = "#7C5CFF";
const VIOLET_TEXT = "#B7A6FF";
const CORAL = "#FF6B4A";
const TEXT = "#F4F2FF";
const MUTED = "rgba(244, 242, 255, 0.7)";
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

const clamp = (value: number) => Math.min(1, Math.max(0, value));
/** Progress of a step that runs from `start` to `end` of the clip, eased out. */
function step(t: number, start: number, end: number): number {
  const p = clamp((t - start) / (end - start));
  return 1 - Math.pow(1 - p, 3);
}

/** Counts a number up inside a label ("1,629 plays" → "814 plays" half way). */
function countUp(label: string, p: number): string {
  return label.replace(/[\d,]+/, (digits) => Math.round(Number(digits.replace(/,/g, "")) * p).toLocaleString("en"));
}

/** Words of `text` broken into lines no wider than `maxWidth` in the current font. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function spacedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, align: "left" | "center") {
  const width = [...text].reduce((sum, char) => sum + ctx.measureText(char).width + spacing, -spacing);
  let cursor = align === "center" ? x - width / 2 : x;
  ctx.textAlign = "left";
  for (const char of text) {
    ctx.fillText(char, cursor, y);
    cursor += ctx.measureText(char).width + spacing;
  }
}

interface Layout {
  width: number;
  height: number;
  scale: number;
  object: number;
}

function layoutFor(format: ClipFormat): Layout {
  const { width, height } = CLIP_SIZES[format];
  return format === "story"
    ? { width, height, scale: 1, object: 660 }
    : { width, height, scale: 0.78, object: 340 };
}

/** One text block line, measured before drawing so the block can be centred. */
interface TextRow {
  height: number;
  draw: (ctx: CanvasRenderingContext2D, top: number, alpha: number) => void;
}

function textRows(ctx: CanvasRenderingContext2D, model: StoryImageModel, fonts: ShareFonts, l: Layout): TextRow[] {
  const s = l.scale;
  const cx = l.width / 2;
  const maxWidth = l.width - 220 * s;
  const rows: TextRow[] = [];
  const tagPx = 26 * s;
  rows.push({
    height: tagPx * 1.9,
    draw: (c, top) => {
      drawTag(c, model.eyebrow, cx, top, tagPx, fonts.mono, "center");
    },
  });
  const serifRows = (text: string, px: number) => {
    ctx.font = `italic 700 ${px}px ${fonts.serif}`;
    for (const line of wrap(ctx, text, maxWidth)) {
      rows.push({
        height: px * 1.06,
        draw: (c, top) => {
          c.font = `italic 700 ${px}px ${fonts.serif}`;
          c.fillStyle = TEXT;
          c.textAlign = "center";
          c.fillText(line, cx, top + px * 0.86);
        },
      });
    }
  };
  const long = (value: string) => value.length > 16;
  if (model.big) serifRows(model.big, (long(model.big) ? 104 : 180) * s);
  serifRows(model.title, (model.big ? 60 : long(model.title) ? 84 : 100) * s);
  for (const text of model.lines) {
    const px = 34 * s;
    ctx.font = `400 ${px}px ${fonts.sans}`;
    for (const line of wrap(ctx, text, maxWidth)) {
      rows.push({
        height: px * 1.4,
        draw: (c, top) => {
          c.font = `400 ${px}px ${fonts.sans}`;
          c.fillStyle = MUTED;
          c.textAlign = "center";
          c.fillText(line, cx, top + px * 1.05);
        },
      });
    }
  }
  return rows;
}

function afterRows(ctx: CanvasRenderingContext2D, model: StoryImageModel, fonts: ShareFonts, l: Layout): TextRow[] {
  const s = l.scale;
  const cx = l.width / 2;
  const rows: TextRow[] = [];
  if (model.cue) {
    const px = 26 * s;
    const cue = model.cue.toUpperCase();
    rows.push({
      height: px * 1.5,
      draw: (c, top) => {
        c.font = `500 ${px}px ${fonts.mono}`;
        c.fillStyle = CORAL;
        spacedText(c, fitText(c, cue, l.width - 200 * s), cx, top + px * 1.1, px * 0.1, "center");
      },
    });
  }
  if (model.note) {
    const px = 32 * s;
    ctx.font = `400 ${px}px ${fonts.sans}`;
    for (const line of wrap(ctx, model.note, l.width - 220 * s)) {
      rows.push({
        height: px * 1.4,
        draw: (c, top) => {
          c.font = `400 ${px}px ${fonts.sans}`;
          c.fillStyle = MUTED;
          c.textAlign = "center";
          c.fillText(line, cx, top + px * 1.05);
        },
      });
    }
  }
  return rows;
}

/** The month dial: bars grow month by month, the count in the centre climbs. */
function drawMonths(ctx: CanvasRenderingContext2D, visual: Extract<StoryImageModel["visual"], { kind: "months" }>, x: number, y: number, size: number, t: number, fonts: ShareFonts) {
  const u = size / 400;
  const cx = x + size / 2;
  const cy = y + size / 2;
  const show = step(t, 0.12, 0.3);
  ctx.save();
  ctx.globalAlpha = show;
  ctx.beginPath();
  ctx.arc(cx, cy, 190 * u, 0, Math.PI * 2);
  ctx.fillStyle = SURFACE_HIGH;
  ctx.fill();
  ctx.setLineDash([2 * u, 8 * u]);
  ctx.strokeStyle = HAIRLINE;
  ctx.lineWidth = 2 * u;
  ctx.beginPath();
  ctx.arc(cx, cy, 186 * u, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(cx, cy, 140 * u, 0, Math.PI * 2);
  ctx.stroke();
  // The violet ring draws itself round.
  ctx.strokeStyle = VIOLET;
  ctx.lineWidth = 3 * u;
  ctx.beginPath();
  ctx.arc(cx, cy, 98 * u, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * step(t, 0.15, 0.45));
  ctx.stroke();

  const max = Math.max(...visual.months, 1);
  visual.months.forEach((minutes, index) => {
    const grow = step(t, 0.25 + index * 0.028, 0.4 + index * 0.028);
    if (grow <= 0) return;
    const angle = (index / 12) * Math.PI * 2 - Math.PI / 2;
    const inner = 108 * u;
    const outer = inner + (8 + (minutes / max) * 36) * u * grow;
    ctx.strokeStyle = index === visual.peak && t > 0.6 ? CORAL : VIOLET;
    ctx.lineWidth = 13 * u;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    ctx.stroke();
  });

  const label = size * 0.036;
  ctx.font = `500 ${label}px ${fonts.mono}`;
  ctx.textBaseline = "middle";
  MONTHS.forEach((name, index) => {
    const angle = (index / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.fillStyle = index === visual.peak && t > 0.6 ? CORAL : MUTED;
    ctx.globalAlpha = show * step(t, 0.2 + index * 0.02, 0.35 + index * 0.02);
    spacedText(ctx, name, cx + Math.cos(angle) * size * 0.44, cy + Math.sin(angle) * size * 0.44, label * 0.08, "center");
  });
  ctx.globalAlpha = show;
  ctx.font = `500 ${label * 1.1}px ${fonts.mono}`;
  ctx.fillStyle = CORAL;
  spacedText(ctx, visual.centre.year, cx, cy - label * 1.2, label * 0.09, "center");
  ctx.font = `800 ${label * 1.9}px ${fonts.sans}`;
  ctx.fillStyle = TEXT;
  ctx.textAlign = "center";
  ctx.fillText(countUp(visual.centre.label, step(t, 0.25, MOTION_END)), cx, cy + label * 0.9);
  ctx.textBaseline = "alphabetic";
  ctx.restore();
}

/** The needle drop: the sleeve slides in, the record spins up, the arm swings onto it. */
function drawNeedle(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, t: number, cover?: CanvasImageSource | null) {
  const u = size / 400;
  const rx = x + 232 * u;
  const ry = y + 200 * u;
  const show = step(t, 0.12, 0.3);
  ctx.save();
  ctx.globalAlpha = show;
  ctx.beginPath();
  ctx.arc(rx, ry, 150 * u, 0, Math.PI * 2);
  ctx.strokeStyle = VIOLET;
  ctx.lineWidth = 3 * u;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(rx, ry, 138 * u, 0, Math.PI * 2);
  ctx.fillStyle = "#0B0A12";
  ctx.fill();
  ctx.strokeStyle = HAIRLINE;
  ctx.lineWidth = 2 * u;
  ctx.stroke();
  // The record turns once the arm lands; a light sheen shows it moving.
  const spin = Math.max(0, t - 0.45) * 14;
  ctx.save();
  ctx.translate(rx, ry);
  ctx.rotate(spin);
  for (const r of [118, 100, 82]) {
    ctx.beginPath();
    ctx.arc(0, 0, r * u, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(244, 242, 255, 0.08)";
    ctx.lineWidth = 1.5 * u;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 126 * u, -0.5, 0.2);
  ctx.strokeStyle = "rgba(244, 242, 255, 0.14)";
  ctx.lineWidth = 10 * u;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 44 * u, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(217, 212, 242, 0.85)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(30 * u, 0, 4 * u, 0, Math.PI * 2);
  ctx.fillStyle = VIOLET;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, 5 * u, 0, Math.PI * 2);
  ctx.fillStyle = "#08080F";
  ctx.fill();
  ctx.restore();

  // The sleeve slides in from the left.
  const slide = step(t, 0.15, 0.42);
  ctx.save();
  ctx.globalAlpha = show * slide;
  ctx.translate(x + 128 * u - (1 - slide) * 120 * u, y + 214 * u);
  ctx.rotate((-8 * Math.PI) / 180);
  const sleeve = ctx.createLinearGradient(-94 * u, -94 * u, 94 * u, 94 * u);
  sleeve.addColorStop(0, VIOLET);
  sleeve.addColorStop(1, CORAL);
  roundRect(ctx, -94 * u, -94 * u, 188 * u, 188 * u, 12 * u);
  ctx.fillStyle = sleeve;
  ctx.fill();
  if (cover) {
    ctx.save();
    ctx.clip();
    drawCoverFill(ctx, cover, -94 * u, -94 * u, 188 * u);
    ctx.restore();
    roundRect(ctx, -94 * u, -94 * u, 188 * u, 188 * u, 12 * u);
  }
  ctx.strokeStyle = CORAL;
  ctx.lineWidth = 3 * u;
  ctx.stroke();
  ctx.restore();

  // The arm swings from its rest onto the record.
  const pivotX = x + 364 * u;
  const pivotY = y + 46 * u;
  const down = Math.atan2(222 - 46, 318 - 364);
  const rest = down - 0.42;
  const angle = rest + (down - rest) * step(t, 0.3, 0.48);
  const length = Math.hypot(318 - 364, 222 - 46) * u;
  const endX = pivotX + Math.cos(angle) * length;
  const endY = pivotY + Math.sin(angle) * length;
  ctx.strokeStyle = "#B9B3D6";
  ctx.lineWidth = 12 * u;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(pivotX, pivotY);
  ctx.lineTo(endX, endY);
  ctx.stroke();
  ctx.save();
  ctx.translate(endX, endY);
  ctx.rotate(angle - Math.PI / 2);
  roundRect(ctx, -14 * u, -4 * u, 28 * u, 20 * u, 4 * u);
  ctx.fillStyle = CORAL;
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(pivotX, pivotY, 18 * u, 0, Math.PI * 2);
  ctx.fillStyle = "#D9D4F2";
  ctx.fill();
  ctx.restore();
}

/** Draws a cover into a square, cropped to fill it. */
function drawCoverFill(ctx: CanvasRenderingContext2D, image: CanvasImageSource, x: number, y: number, side: number) {
  const w = "width" in image ? Number(image.width) : side;
  const h = "height" in image ? Number(image.height) : side;
  const crop = Math.min(w, h) || side;
  ctx.drawImage(image, (w - crop) / 2, (h - crop) / 2, crop, crop, x, y, side, side);
}

/** Covers loaded for one clip, by URL. */
export type ClipCovers = Map<string, CanvasImageSource>;

const coverOf = (covers: ClipCovers | undefined, url?: string | null) => (url && covers?.get(url)) || null;

/** The records row: each record rolls in, spinning, and its plays count up. Returns its height. */
function drawRecords(
  ctx: CanvasRenderingContext2D | null,
  visual: Extract<StoryImageModel["visual"], { kind: "planets" }>,
  l: Layout,
  top: number,
  t: number,
  fonts: ShareFonts,
  covers?: ClipCovers,
): number {
  const s = l.scale;
  const base = 200 * s;
  const cell = base + 40 * s;
  const gapX = 30 * s;
  const rowGap = 36 * s;
  const max = Math.max(...visual.artists.map((a) => a.weight), 0.01);
  const rows = [visual.artists.slice(0, 3), visual.artists.slice(3, 6)].filter((row) => row.length > 0);
  const textHeight = (8 + 30 * 1.3 + 24 * 1.3 + 22 * 1.3) * s;
  let y = top;
  let index = 0;
  for (const row of rows) {
    const sizes = row.map((artist) => Math.round(base * (0.7 + 0.3 * Math.sqrt(artist.weight / max))));
    const rowDisc = Math.max(...sizes);
    const rowWidth = row.length * cell + (row.length - 1) * gapX;
    let x = (l.width - rowWidth) / 2;
    row.forEach((artist, i) => {
      const n = index++;
      if (!ctx) return;
      const size = sizes[i];
      const enter = step(t, 0.2 + n * 0.07, 0.42 + n * 0.07);
      const cx = x + cell / 2;
      const cy = y + rowDisc - size / 2;
      ctx.save();
      ctx.globalAlpha = enter;
      ctx.translate(cx + (1 - enter) * 60 * s, cy);
      ctx.rotate((1 - enter) * 2.4 + Math.max(0, t - 0.4) * 1.4);
      ctx.scale(0.6 + 0.4 * enter, 0.6 + 0.4 * enter);
      const vinyl = ctx.createRadialGradient(-size * 0.15, -size * 0.2, 0, 0, 0, size * 0.5);
      vinyl.addColorStop(0, "#2a2836");
      vinyl.addColorStop(0.7, "#0b0a12");
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.48, 0, Math.PI * 2);
      ctx.fillStyle = vinyl;
      ctx.fill();
      ctx.strokeStyle = n === 0 ? CORAL : HAIRLINE;
      ctx.lineWidth = n === 0 ? 3 : 1.5;
      ctx.stroke();
      for (const f of [0.42, 0.36, 0.3]) {
        ctx.beginPath();
        ctx.arc(0, 0, size * f, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(244, 242, 255, 0.07)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      const label = ctx.createLinearGradient(-size * 0.2, -size * 0.2, size * 0.2, size * 0.2);
      label.addColorStop(0, VIOLET);
      label.addColorStop(1, CORAL);
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = label;
      ctx.fill();
      const image = coverOf(covers, artist.cover);
      if (image) {
        // The cover turns with its record.
        ctx.save();
        ctx.clip();
        drawCoverFill(ctx, image, -size * 0.2, -size * 0.2, size * 0.4);
        ctx.restore();
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.02, 0, Math.PI * 2);
        ctx.fillStyle = "#08080F";
        ctx.fill();
      }
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = enter;
      ctx.fillStyle = TEXT;
      ctx.textAlign = "center";
      if (!image) {
        // The initials stay upright, like the deck numbers in the app.
        ctx.font = `800 ${size * 0.136}px ${fonts.sans}`;
        ctx.textBaseline = "middle";
        ctx.fillText(storyInitials(artist.name), cx + (1 - enter) * 60 * s, cy);
      }
      ctx.textBaseline = "alphabetic";
      let ty = y + rowDisc + 8 * s;
      ctx.font = `700 ${30 * s}px ${fonts.sans}`;
      ctx.fillText(fitText(ctx, artist.name, cell), cx, ty + 30 * s);
      ty += 30 * 1.3 * s;
      ctx.font = `500 ${24 * s}px ${fonts.mono}`;
      ctx.fillStyle = n === 0 ? CORAL : MUTED;
      ctx.fillText(countUp(artist.share, step(t, 0.25 + n * 0.07, MOTION_END)), cx, ty + 24 * s);
      ty += 24 * 1.3 * s;
      if (artist.detail) {
        ctx.font = `500 ${22 * s}px ${fonts.mono}`;
        ctx.fillStyle = MUTED;
        ctx.fillText(artist.detail, cx, ty + 22 * s);
      }
      ctx.restore();
      x += cell + gapX;
    });
    y += rowDisc + textHeight + rowGap;
  }
  return y - top - rowGap;
}

/** Height the drawing takes, so the story can be centred before drawing it. */
function visualHeight(model: StoryImageModel, l: Layout, fonts: ShareFonts, t: number): number {
  if (model.visual.kind === "months" || model.kind === "first") return l.object;
  if (model.visual.kind === "planets") return drawRecords(null, model.visual, l, 0, t, fonts);
  return 0;
}

function drawVisual(ctx: CanvasRenderingContext2D, model: StoryImageModel, l: Layout, top: number, t: number, fonts: ShareFonts, covers?: ClipCovers) {
  const x = (l.width - l.object) / 2;
  if (model.visual.kind === "months") drawMonths(ctx, model.visual, x, top, l.object, t, fonts);
  else if (model.kind === "first") drawNeedle(ctx, x, top, l.object, t, coverOf(covers, model.cover));
  else if (model.visual.kind === "planets") drawRecords(ctx, model.visual, l, top, t, fonts, covers);
}

/** Draws the story at time `t` (0 to 1 of the clip). */
export function drawStoryFrame(
  ctx: CanvasRenderingContext2D,
  model: StoryImageModel,
  options: { format: ClipFormat; fonts: ShareFonts; host: string; t: number; covers?: ClipCovers },
) {
  const l = layoutFor(options.format);
  const { fonts, t } = options;
  const s = l.scale;
  const inset = 40 * s;
  drawStage(ctx, l.width, l.height, inset, 48 * s);

  // Header: the mark and RESONANCE <year>.
  const padX = inset + 60 * s;
  const headY = inset + 56 * s;
  drawMark(ctx, padX, headY, 52 * s);
  ctx.font = `500 ${28 * s}px ${fonts.mono}`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = MUTED;
  spacedText(ctx, "RESONANCE", padX + 66 * s, headY + 26 * s, 4.5 * s, "left");
  const resonanceWidth = [..."RESONANCE"].reduce((sum, c) => sum + ctx.measureText(c).width + 4.5 * s, 0);
  ctx.fillStyle = CORAL;
  spacedText(ctx, ` ${model.year}`, padX + 66 * s + resonanceWidth, headY + 26 * s, 4.5 * s, "left");
  ctx.textBaseline = "alphabetic";

  // Footer: what Resonate is and where.
  const footBottom = l.height - inset - 56 * s;
  ctx.textAlign = "left";
  ctx.fillStyle = TEXT;
  ctx.font = `800 ${38 * s}px ${fonts.sans}`;
  ctx.fillText("Resonate", padX, footBottom - 34 * s);
  ctx.fillStyle = MUTED;
  ctx.font = `400 ${26 * s}px ${fonts.sans}`;
  ctx.fillText("A music streaming app in development", padX, footBottom);
  ctx.fillStyle = VIOLET_TEXT;
  ctx.font = `500 ${24 * s}px ${fonts.mono}`;
  ctx.textAlign = "right";
  ctx.fillText(options.host, l.width - padX, footBottom);

  // Body: text, drawing, cue and note, centred between header and footer.
  const rows = textRows(ctx, model, fonts, l);
  const after = afterRows(ctx, model, fonts, l);
  const rowGap = (options.format === "square" ? 18 : 26) * s;
  const blockGap = (options.format === "square" ? 36 : 64) * s;
  const textH = rows.reduce((sum, row) => sum + row.height, 0) + rowGap * (rows.length - 1);
  const visualH = visualHeight(model, l, fonts, t);
  const afterH = after.reduce((sum, row) => sum + row.height, 0) + 10 * s * Math.max(0, after.length - 1);
  const total = textH + (visualH ? blockGap + visualH : 0) + (after.length ? 36 * s + afterH : 0);
  const areaTop = headY + 52 * s;
  const areaBottom = footBottom - 80 * s;
  let y = areaTop + Math.max(0, (areaBottom - areaTop - total) / 2);

  rows.forEach((row, index) => {
    const appear = step(t, index * 0.04, 0.16 + index * 0.04);
    ctx.save();
    ctx.globalAlpha = appear;
    ctx.translate(0, (1 - appear) * 24 * s);
    row.draw(ctx, y, appear);
    ctx.restore();
    y += row.height + rowGap;
  });
  y += blockGap - rowGap;
  if (visualH) {
    drawVisual(ctx, model, l, y, t, fonts, options.covers);
    y += visualH + 36 * s;
  }
  after.forEach((row) => {
    const appear = step(t, 0.55, MOTION_END);
    ctx.save();
    ctx.globalAlpha = appear;
    row.draw(ctx, y, appear);
    ctx.restore();
    y += row.height + 10 * s;
  });
}

/** The video type this browser can record: MP4 where it can, else WebM. */
export function clipMimeType(): { mime: string; extension: "mp4" | "webm" } | null {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates: Array<{ mime: string; extension: "mp4" | "webm" }> = [
    { mime: "video/mp4;codecs=avc1.640028", extension: "mp4" },
    { mime: "video/mp4;codecs=avc1", extension: "mp4" },
    { mime: "video/mp4", extension: "mp4" },
    { mime: "video/webm;codecs=vp9", extension: "webm" },
    { mime: "video/webm", extension: "webm" },
  ];
  return candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate.mime)) ?? null;
}

export function canRecordClips(): boolean {
  return typeof document !== "undefined" && "captureStream" in HTMLCanvasElement.prototype && clipMimeType() !== null;
}

/** Every cover a model draws. */
function modelCoverUrls(model: StoryImageModel): string[] {
  const urls = [model.cover];
  if (model.visual.kind === "planets") urls.push(...model.visual.artists.map((a) => a.cover));
  return [...new Set(urls.filter((url): url is string => Boolean(url)))];
}

/**
 * Loads covers with CORS so the canvas stays recordable. A cover that can't be
 * read is left out and its drawn label shows instead.
 */
async function loadCovers(urls: string[]): Promise<ClipCovers> {
  const covers: ClipCovers = new Map();
  await Promise.all(
    urls.map(async (url) => {
      try {
        const res = await fetch(url, { mode: "cors", credentials: "omit", signal: AbortSignal.timeout(5000) });
        if (!res.ok) return;
        covers.set(url, await createImageBitmap(await res.blob()));
      } catch {
        // Drawn label instead.
      }
    }),
  );
  return covers;
}

/**
 * Plays the story on an off-screen canvas in real time and records it.
 * Resolves with the video and its file extension.
 */
export async function recordStoryClip(
  recap: YearRecap,
  kind: ResonanceCardKind,
  options: { format: ClipFormat; fonts: ShareFonts; host: string; onProgress?: (share: number) => void },
): Promise<{ blob: Blob; extension: "mp4" | "webm" }> {
  const type = clipMimeType();
  if (!type) throw new Error("This browser can't record video");
  const model = storyImageModel(recap, kind, { days: true, coverBase: API_BASE });
  const covers = await loadCovers(modelCoverUrls(model));
  const { width, height } = CLIP_SIZES[options.format];
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  await document.fonts?.ready;
  drawStoryFrame(ctx, model, { ...options, t: 0, covers });

  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start(250);
  const started = performance.now();
  await new Promise<void>((resolve) => {
    const frame = () => {
      const t = Math.min(1, (performance.now() - started) / (CLIP_SECONDS * 1000));
      drawStoryFrame(ctx, model, { ...options, t, covers });
      options.onProgress?.(t);
      if (t < 1) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
  recorder.stop();
  await stopped;
  stream.getTracks().forEach((track) => track.stop());
  return { blob: new Blob(chunks, { type: type.mime.split(";")[0] }), extension: type.extension };
}
