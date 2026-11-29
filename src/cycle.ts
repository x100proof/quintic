// Cycling a group of roots along arcs.
//
// Group member k starts at P[k] and travels to P[k+1] (indices mod m), all members advancing
// by the same progress t: integer t means every member sits exactly on a start position,
// shifted t places along the cycle. Each leg is an arc around the group's centre whose radius
// is interpolated geometrically. The direction (counter-clockwise dir = 1, clockwise dir = -1)
// is shared by the whole group. The dragged member follows the pointer freely; the others are
// shifted to cancel the drift so the sum of the group's roots (and hence the polynomial's
// coefficient b) never changes.

const TAU = Math.PI * 2;

export interface Cycle {
  px: number[];
  py: number[];
  cx: number;
  cy: number;
  /** index (within the group) of the member being dragged */
  d: number;
  sumX: number;
  sumY: number;
}

export function makeCycle(px: number[], py: number[], d: number): Cycle {
  const m = px.length;
  let sumX = 0, sumY = 0;
  for (let k = 0; k < m; k++) { sumX += px[k]; sumY += py[k]; }
  let cx = sumX / m, cy = sumY / m;
  // Arcs need every start point away from the centre; nudge the centre if one sits on it.
  let meanR = 0;
  for (let k = 0; k < m; k++) meanR += Math.hypot(px[k] - cx, py[k] - cy) / m;
  const eps = Math.max(meanR, 1e-9) * 1e-6;
  if (px.some((x, k) => Math.hypot(x - cx, py[k] - cy) < eps)) cy += Math.max(meanR, 1e-3) * 0.3;
  return { px: px.slice(), py: py.slice(), cx, cy, d, sumX, sumY };
}

const mod = (a: number, m: number) => ((a % m) + m) % m;
const ang = (c: Cycle, k: number) => Math.atan2(c.py[k] - c.cy, c.px[k] - c.cx);

/** Unsigned angle swept going from P[k] to P[k+1] in direction dir; in (0, 2π]. */
export function segAngle(c: Cycle, k: number, dir: 1 | -1): number {
  const m = c.px.length;
  const a = mod(k, m), b = mod(k + 1, m);
  let delta = mod(ang(c, b) - ang(c, a), TAU); // [0, 2π) counter-clockwise
  if (dir < 0) delta = TAU - delta;
  if (delta < 1e-9) delta = TAU;
  return delta;
}

/** Progress t >= 0 of the dragged member after sweeping a signed angle around the centre. */
export function progress(c: Cycle, sweep: number): { t: number; dir: 1 | -1 } {
  const dir: 1 | -1 = sweep >= 0 ? 1 : -1;
  let rem = Math.abs(sweep), t = 0;
  for (let q = 0; q < 10000; q++) {
    const seg = segAngle(c, c.d + q, dir);
    if (rem <= seg) return { t: t + rem / seg, dir };
    rem -= seg; t += 1;
  }
  return { t, dir };
}

/** Position of group member k at progress t. */
export function arcPoint(c: Cycle, k: number, t: number, dir: 1 | -1): [number, number] {
  const m = c.px.length;
  const q = Math.floor(t), f = t - q;
  const a = mod(k + q, m), b = mod(k + q + 1, m);
  if (f === 0) return [c.px[a], c.py[a]];
  const ra = Math.hypot(c.px[a] - c.cx, c.py[a] - c.cy);
  const rb = Math.hypot(c.px[b] - c.cx, c.py[b] - c.cy);
  const r = ra > 0 && rb > 0 ? Math.pow(ra, 1 - f) * Math.pow(rb, f) : ra + (rb - ra) * f;
  const th = ang(c, a) + dir * f * segAngle(c, k + q, dir);
  return [c.cx + r * Math.cos(th), c.cy + r * Math.sin(th)];
}

/**
 * Positions of every group member when the dragged member is at (X, Y) with progress t.
 * The dragged member is placed at (X, Y); the others follow their arcs, shifted equally so the
 * group's sum is unchanged. If `snapped`, t must be an integer and positions are exact.
 */
export function groupPositions(
  c: Cycle, X: number, Y: number, t: number, dir: 1 | -1, snapped: boolean,
): { xs: number[]; ys: number[] } {
  const m = c.px.length;
  const xs = new Array<number>(m), ys = new Array<number>(m);
  if (snapped) {
    for (let k = 0; k < m; k++) {
      const s = mod(k + Math.round(t), m);
      xs[k] = c.px[s]; ys[k] = c.py[s];
    }
    return { xs, ys };
  }
  let sx = X, sy = Y;
  for (let k = 0; k < m; k++) {
    if (k === c.d) continue;
    [xs[k], ys[k]] = arcPoint(c, k, t, dir);
    sx += xs[k]; sy += ys[k];
  }
  const dx = (sx - c.sumX) / (m - 1), dy = (sy - c.sumY) / (m - 1);
  for (let k = 0; k < m; k++) {
    if (k === c.d) { xs[k] = X; ys[k] = Y; continue; }
    xs[k] -= dx; ys[k] -= dy;
  }
  return { xs, ys };
}

/** Wrap an angle difference into (-π, π]. */
export function wrapPi(a: number): number {
  a = mod(a + Math.PI, TAU) - Math.PI;
  return a === -Math.PI ? Math.PI : a;
}
