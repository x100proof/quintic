// Mapping between the complex plane and the screen.
// `scale` is complex units per CSS pixel; `cssPerDevice` is 1/devicePixelRatio
// (or 1/exportScale while exporting), so units per device pixel = scale * cssPerDevice.

export interface View {
  cx: number;
  cy: number;
  scale: number;
  cssPerDevice: number;
}

/** World -> CSS pixel, for a canvas of CSS size w x h. */
export function toScreen(v: View, w: number, h: number, x: number, y: number): [number, number] {
  return [w / 2 + (x - v.cx) / v.scale, h / 2 - (y - v.cy) / v.scale];
}

/** CSS pixel -> world. */
export function toWorld(v: View, w: number, h: number, sx: number, sy: number): [number, number] {
  return [v.cx + (sx - w / 2) * v.scale, v.cy - (sy - h / 2) * v.scale];
}

/** Zoom by `factor` (< 1 zooms in) keeping the world point under (sx, sy) fixed. */
export function zoomAt(v: View, w: number, h: number, sx: number, sy: number, factor: number): void {
  const [wx, wy] = toWorld(v, w, h, sx, sy);
  v.scale = Math.min(1e3, Math.max(1e-9, v.scale * factor));
  const [nx, ny] = toWorld(v, w, h, sx, sy);
  v.cx += wx - nx;
  v.cy += wy - ny;
}

/** A view showing `halfHeight` units above and below the center. */
export function fitView(h: number, halfHeight: number, cx = 0, cy = 0): View {
  return { cx, cy, scale: (2 * halfHeight) / Math.max(h, 1), cssPerDevice: 1 };
}

/** "Nice" tick spacing (1, 2, 5 x 10^k) of at least `minUnits`. */
export function niceStep(minUnits: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(minUnits)));
  for (const m of [1, 2, 5, 10]) if (m * p >= minUnits) return m * p;
  return 10 * p;
}
