/**
 * The small playback icons Windows shows on the taskbar. Drawn here, so they
 * stay sharp at every screen scale and follow the taskbar's light or dark theme
 * without a picture file for each combination.
 */

/** Shapes on a 24 x 24 grid: convex polygons of [x, y] points, clockwise. */
const rect = (x, y, width, height) => [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
const SHAPES = {
  play: [[[7, 4], [20, 12], [7, 20]]],
  pause: [rect(6, 4, 4, 16), rect(14, 4, 4, 16)],
  next: [[[5, 4], [16, 12], [5, 20]], rect(17, 4, 3, 16)],
  previous: [[[19, 4], [19, 20], [8, 12]], rect(4, 4, 3, 16)],
};
const SCALES = [1, 1.25, 1.5, 2, 3];
/** Samples per pixel side, for smooth edges. */
const SAMPLES = 4;

function isInside(polygon, x, y) {
  return polygon.every(([ax, ay], index) => {
    const [bx, by] = polygon[(index + 1) % polygon.length];
    return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
  });
}

/** Share of a pixel, from 0 to 1, for which `test` holds. */
function coverage(px, py, unit, test) {
  let hits = 0;
  for (let i = 0; i < SAMPLES * SAMPLES; i += 1) {
    const x = (px + ((i % SAMPLES) + 0.5) / SAMPLES) * unit;
    const y = (py + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES) * unit;
    if (test(x, y)) hits += 1;
  }
  return hits / (SAMPLES * SAMPLES);
}

/**
 * Raw BGRA pixels with premultiplied alpha, the format Electron takes.
 * `disc` puts the shape, smaller, on a filled circle.
 */
function drawIcon(shape, { size, color, disc = null }) {
  const pixels = Buffer.alloc(size * size * 4);
  const unit = 24 / size;
  const polygons = SHAPES[shape];
  const shrink = disc ? 0.65 : 1;
  const inShape = (x, y) =>
    polygons.some((polygon) => isInside(polygon, 12 + (x - 12) / shrink, 12 + (y - 12) / shrink));
  const inDisc = (x, y) => Math.hypot(x - 12, y - 12) <= 12;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const front = coverage(px, py, unit, inShape);
      const back = disc ? coverage(px, py, unit, inDisc) * (1 - front) : 0;
      const offset = (py * size + px) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const value = color[2 - channel] * front + (disc ? disc[2 - channel] * back : 0);
        pixels[offset + channel] = Math.round(value);
      }
      pixels[offset + 3] = Math.round((front + back) * 255);
    }
  }
  return pixels;
}

/** A 16 x 16 icon with a version for each screen scale. */
function createIcon(nativeImage, shape, colors) {
  const image = nativeImage.createEmpty();
  for (const scaleFactor of SCALES) {
    const size = Math.round(16 * scaleFactor);
    image.addRepresentation({
      scaleFactor,
      width: size,
      height: size,
      buffer: drawIcon(shape, { ...colors, size }),
    });
  }
  return image;
}

module.exports = { createIcon, drawIcon };
