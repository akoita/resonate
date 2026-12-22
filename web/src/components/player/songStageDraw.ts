/** Draws the parts of a song on a canvas (#3035). No React, no timers: one call is one picture. */
import { levelAt, type PartKind, type SongPart, type SongParts } from "../../lib/songParts";

/** Where "now" sits across the stage. What is left of it has been played. */
const PLAYHEAD = 0.36;
/** Room above and below the lanes, so that nothing is cut off at the edge. */
export const STAGE_BLEED = 64;
const TAU = Math.PI * 2;

export interface StageFrame {
  width: number;
  height: number;
  /** Seconds into the song. */
  time: number;
  song: SongParts;
  /** One colour for each part. */
  colours: string[];
  /** The part heard alone, or null. */
  solo: number | null;
  /** Draw the whole song at once, for someone who asked for less motion. */
  still: boolean;
}

/** A shape is given the level at x, and draws around y = 0 within ±half. */
type Shape = (context: CanvasRenderingContext2D, view: { width: number; half: number; step: (x: number) => number; seconds: number; perSecond: number; left: number }) => void;

/** Voice: one ribbon that opens and closes, with a finer line inside. */
const ribbon: Shape = (context, { width, half, step }) => {
  const edge = (scale: number) => {
    context.beginPath();
    for (let x = -8; x <= width + 8; x += 8) context.lineTo(x, -(step(x) * scale + 0.012) * half);
    for (let x = width + 8; x >= -8; x -= 8) context.lineTo(x, (step(x) * scale + 0.012) * half);
    context.closePath();
    context.fill();
  };
  const alpha = context.globalAlpha;
  context.globalAlpha = alpha * 0.4;
  edge(0.95);
  context.globalAlpha = alpha;
  edge(0.45);
};

/** Drums: separate strokes, each as tall as that moment is loud. They sit on the beat grid of the curve, so they travel with the song. */
const strokes: Shape = (context, { width, half, step, perSecond, left }) => {
  const every = Math.max(0.1, 9 / perSecond);
  const thick = Math.max(2, every * perSecond * 0.42);
  context.beginPath();
  for (let time = Math.floor(left / every) * every; (time - left) * perSecond <= width; time += every) {
    const x = (time - left) * perSecond;
    const reach = Math.max(thick / 2, step(x) * half * 0.95);
    context.roundRect(x - thick / 2, -reach, thick, reach * 2, thick / 2);
  }
  context.fill();
};

/** Bass: a heavy wave that lies flat and thin when the bass is out. */
const wave: Shape = (context, { width, half, step, perSecond, left }) => {
  const swells = Math.min(0.55, 70 / perSecond);
  const alpha = context.globalAlpha;
  // A bass moves slowly: take the level around each point, not each pluck.
  const soft = (x: number) => (step(x - 32) + step(x - 16) + step(x) + step(x + 16) + step(x + 32)) / 5;
  const body = (thickness: number) => {
    const at = (x: number, side: number) => {
      const level = soft(x);
      return Math.sin((left + x / perSecond) * TAU * swells) * level * half * 0.62 + side * (1 + level * half * thickness);
    };
    context.beginPath();
    for (let x = -8; x <= width + 8; x += 8) context.lineTo(x, at(x, -1));
    for (let x = width + 8; x >= -8; x -= 8) context.lineTo(x, at(x, 1));
    context.closePath();
    context.fill();
  };
  context.globalAlpha = alpha * 0.4;
  body(0.3);
  context.globalAlpha = alpha;
  body(0.1);
};

/** The rest: a field of points that fills up as more is playing. */
const points: Shape = (context, { width, half, step, perSecond, left }) => {
  const every = 20 / perSecond;
  context.beginPath();
  for (let time = Math.floor(left / every) * every; (time - left) * perSecond <= width; time += every) {
    const x = (time - left) * perSecond;
    const level = step(x);
    for (let row = -2; row <= 2; row += 1) {
      const size = Math.max(row === 0 ? 1.2 : 0, Math.min(8.5, (level * 1.35 - Math.abs(row) * 0.26) * half * 0.13));
      if (size <= 0) continue;
      const y = row * half * 0.38;
      context.moveTo(x + size, y);
      context.arc(x, y, size, 0, TAU);
    }
  }
  context.fill();
};

const SHAPES: Record<PartKind, Shape> = { voice: ribbon, drums: strokes, bass: wave, rest: points, mix: ribbon };

export function drawStage(context: CanvasRenderingContext2D, frame: StageFrame): void {
  const { width, height, song, time, still } = frame;
  context.clearRect(0, 0, width, height);
  // Wide screens look further ahead; the speed stays easy to follow on each.
  const perSecond = still ? width / song.seconds : Math.max(46, Math.min(96, width / 13));
  const left = still ? 0 : time - (width * PLAYHEAD) / perSecond;
  const lane = (height - STAGE_BLEED * 2) / song.parts.length;
  song.parts.forEach((part, index) => {
    context.save();
    context.translate(0, STAGE_BLEED + lane * (index + 0.5));
    drawPart(context, frame, part, index, { left, perSecond, half: lane * 0.6 });
    context.restore();
  });
}

function drawPart(
  context: CanvasRenderingContext2D,
  { width, time, song, colours, solo, still }: StageFrame,
  part: SongPart,
  index: number,
  { left, perSecond, half }: { left: number; perSecond: number; half: number },
) {
  const colour = colours[index % colours.length];
  const quiet = solo !== null && solo !== index;
  const now = levelAt(part.levels, song.hz, time);
  if (!still && !quiet) {
    // The light under the playhead is this part's loudness right now.
    const radius = half * (0.8 + now);
    const light = context.createRadialGradient(width * PLAYHEAD, 0, 0, width * PLAYHEAD, 0, radius);
    light.addColorStop(0, `${colour}${Math.round(now * 150).toString(16).padStart(2, "0")}`);
    light.addColorStop(1, `${colour}00`);
    context.fillStyle = light;
    context.fillRect(width * PLAYHEAD - radius, -radius, radius * 2, radius * 2);
  }
  // Played, playing, to come.
  const fade = context.createLinearGradient(0, 0, width, 0);
  if (still) {
    fade.addColorStop(0, colour);
  } else {
    fade.addColorStop(0, `${colour}10`);
    fade.addColorStop(PLAYHEAD - 0.02, `${colour}90`);
    fade.addColorStop(PLAYHEAD, colour);
    fade.addColorStop(PLAYHEAD + 0.05, `${colour}e0`);
    fade.addColorStop(1, `${colour}70`);
  }
  context.fillStyle = fade;
  context.globalAlpha = quiet ? 0.14 : 1;
  SHAPES[part.kind](context, {
    width,
    half,
    left,
    perSecond,
    seconds: song.seconds,
    step: (x) => levelAt(part.levels, song.hz, left + x / perSecond),
  });
}
