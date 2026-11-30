// "Bad spots" for one coefficient: the values it can take, with every other coefficient held
// fixed, at which two roots collide. Looping that coefficient once around a bad spot swaps the
// two roots that collide there.
//
// Write p(z) = q(z) + c·z^j, where c is the coefficient being moved and q holds the rest.
// Two roots collide where p = 0 and p' = 0 together. Eliminating c:
//   j = 0:  p' = q', so the collision points z are the roots of q', and c = -q(z).
//   j >= 1: c = -q(z)/z^j, and p' = 0 becomes z·q'(z) - j·q(z) = 0.
// For the leading coefficient (j = n), c = 0 is also special: the degree drops and a root
// escapes to infinity.

import { aberth, initialGuesses, trackRoots } from './solver.ts';

export interface BadSpot {
  /** the coefficient value (a point in the coefficient's plane) */
  x: number;
  y: number;
  /** where the two roots meet */
  zx: number;
  zy: number;
  /**
   * Indices of the two roots that collide here if the coefficient moves straight from its
   * current value to this spot; for the escape spot of the leading coefficient, the single
   * root that runs off to infinity. Null if it could not be determined.
   */
  roots: number[] | null;
  escape: boolean;
}

/** Roots of the polynomial r[0] + r[1] z + ... (real/imag arrays), ignoring vanishing top terms. */
function polyRoots(rr: Float64Array, ri: Float64Array): { zr: Float64Array; zi: Float64Array } {
  let m = rr.length - 1;
  const scale = Math.max(1e-300, ...Array.from(rr, (x, k) => Math.hypot(x, ri[k])));
  while (m > 0 && Math.hypot(rr[m], ri[m]) < 1e-12 * scale) m--;
  const zr = new Float64Array(m), zi = new Float64Array(m);
  if (m >= 1) {
    initialGuesses(m, rr, ri, zr, zi);
    aberth(m, rr, ri, zr, zi, 200);
  }
  return { zr, zi };
}

/** q(z) evaluated by Horner; q given as real/imag coefficient arrays of length n+1. */
function evalPoly(n: number, qr: Float64Array, qi: Float64Array, x: number, y: number): [number, number] {
  let pr = qr[n], pi = qi[n];
  for (let k = n - 1; k >= 0; k--) {
    const nr = pr * x - pi * y + qr[k];
    pi = pr * y + pi * x + qi[k];
    pr = nr;
  }
  return [pr, pi];
}

/**
 * Bad spots of coefficient j for the degree-n polynomial with coefficients (cr, ci) and current
 * roots (zr, zi). Root labels are found by tracking the roots along the straight path from the
 * coefficient's current value toward each spot.
 */
export function badSpots(
  n: number, j: number,
  cr: Float64Array, ci: Float64Array,
  zr: Float64Array, zi: Float64Array,
): BadSpot[] {
  const qr = cr.slice(0, n + 1), qi = ci.slice(0, n + 1);
  qr[j] = 0; qi[j] = 0;

  // the polynomial whose roots are the collision points
  let rr: Float64Array, ri: Float64Array;
  if (j === 0) {
    rr = new Float64Array(n); ri = new Float64Array(n);
    for (let m = 0; m < n; m++) { rr[m] = (m + 1) * qr[m + 1]; ri[m] = (m + 1) * qi[m + 1]; }
  } else {
    rr = new Float64Array(n + 1); ri = new Float64Array(n + 1);
    for (let m = 0; m <= n; m++) { rr[m] = (m - j) * qr[m]; ri[m] = (m - j) * qi[m]; }
  }
  const crit = polyRoots(rr, ri);

  const spots: BadSpot[] = [];
  for (let k = 0; k < crit.zr.length; k++) {
    const x = crit.zr[k], y = crit.zi[k];
    if (!isFinite(x) || !isFinite(y)) continue;
    const [vr, vi] = evalPoly(n, qr, qi, x, y);
    let sx: number, sy: number;
    if (j === 0) { sx = -vr; sy = -vi; } else {
      // -q(z) / z^j
      if (Math.hypot(x, y) < 1e-9) continue;
      let pr = 1, pi = 0;
      for (let e = 0; e < j; e++) { const t = pr * x - pi * y; pi = pr * y + pi * x; pr = t; }
      const d = pr * pr + pi * pi;
      sx = -(vr * pr + vi * pi) / d;
      sy = -(vi * pr - vr * pi) / d;
    }
    if (!isFinite(sx) || !isFinite(sy)) continue;
    spots.push({ x: sx, y: sy, zx: x, zy: y, roots: null, escape: false });
  }
  if (j === n) spots.push({ x: 0, y: 0, zx: NaN, zy: NaN, roots: null, escape: true });

  // label each spot by tracking the roots most of the way toward it
  for (const s of spots) {
    const tr = cr.slice(0, n + 1), ti = ci.slice(0, n + 1);
    const f = s.escape ? 0.995 : 0.999;
    tr[j] = cr[j] + (s.x - cr[j]) * f;
    ti[j] = ci[j] + (s.y - ci[j]) * f;
    const wr = zr.slice(0, n), wi = zi.slice(0, n);
    trackRoots(n, cr.slice(0, n + 1), ci.slice(0, n + 1), tr, ti, wr, wi, 48);
    if (s.escape) {
      let best = 0;
      for (let i = 1; i < n; i++) if (Math.hypot(wr[i], wi[i]) > Math.hypot(wr[best], wi[best])) best = i;
      s.roots = [best];
    } else if (n >= 2) {
      const order = Array.from({ length: n }, (_, i) => i)
        .sort((a, b) => Math.hypot(wr[a] - s.zx, wi[a] - s.zy) - Math.hypot(wr[b] - s.zx, wi[b] - s.zy));
      s.roots = order.slice(0, 2).sort((a, b) => a - b);
    }
  }
  return spots;
}
