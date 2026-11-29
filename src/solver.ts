// Polynomial root finding (Aberth–Ehrlich) on flat Float64Arrays.
//
// Coefficient convention: c[j] is the coefficient of z^j, j = 0..n,
// stored as separate real/imag arrays (cr, ci). Roots likewise (zr, zi).

/** Initial guesses on a circle whose radius is the Fujiwara-style bound. */
export function initialGuesses(
  n: number, cr: ArrayLike<number>, ci: ArrayLike<number>,
  zr: Float64Array, zi: Float64Array,
): void {
  const ar = cr[n], ai = ci[n];
  const an2 = ar * ar + ai * ai;
  let R = 0;
  for (let j = 1; j <= n; j++) {
    const br = cr[n - j], bi = ci[n - j];
    const m = Math.sqrt((br * br + bi * bi) / an2);
    const r = Math.pow(m, 1 / j);
    if (r > R) R = r;
  }
  if (!(R > 0) || !isFinite(R)) R = 1;
  for (let k = 0; k < n; k++) {
    const t = (2 * Math.PI * k) / n + 0.4;
    zr[k] = R * Math.cos(t);
    zi[k] = R * Math.sin(t);
  }
}

/**
 * Gauss–Seidel Aberth iteration, refining zr/zi in place.
 * Root i stays root i as long as the starting guesses are close, which is what
 * makes continuous label tracking work. Returns the number of iterations used.
 */
export function aberth(
  n: number, cr: ArrayLike<number>, ci: ArrayLike<number>,
  zr: Float64Array, zi: Float64Array, maxIter = 80, done?: Uint8Array,
): number {
  if (n < 1) return 0;
  if (n === 1) {
    // -c0 / c1
    const d = cr[1] * cr[1] + ci[1] * ci[1];
    zr[0] = -(cr[0] * cr[1] + ci[0] * ci[1]) / d;
    zi[0] = -(ci[0] * cr[1] - cr[0] * ci[1]) / d;
    return 1;
  }
  const conv = done ?? new Uint8Array(n);
  conv.fill(0, 0, n);
  let remaining = n;
  let it = 0;
  for (; it < maxIter && remaining > 0; it++) {
    for (let i = 0; i < n; i++) {
      if (conv[i]) continue;
      const xr = zr[i], xi = zi[i];
      // Horner for p and p'
      let pr = cr[n], pi = ci[n], dr = 0, di = 0;
      for (let j = n - 1; j >= 0; j--) {
        // d = d*x + p
        const ndr = dr * xr - di * xi + pr;
        const ndi = dr * xi + di * xr + pi;
        dr = ndr; di = ndi;
        // p = p*x + c_j
        const npr = pr * xr - pi * xi + cr[j];
        const npi = pr * xi + pi * xr + ci[j];
        pr = npr; pi = npi;
      }
      if (pr === 0 && pi === 0) { conv[i] = 1; remaining--; continue; }
      // w = p / p'
      const dd = dr * dr + di * di;
      let wr: number, wi: number;
      if (dd === 0) { wr = 1e-3; wi = 1e-3; } else {
        wr = (pr * dr + pi * di) / dd;
        wi = (pi * dr - pr * di) / dd;
      }
      // s = sum 1/(x - z_j)
      let sr = 0, si = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const ur = xr - zr[j], ui = xi - zi[j];
        const uu = ur * ur + ui * ui;
        if (uu === 0) continue;
        sr += ur / uu; si -= ui / uu;
      }
      // off = w / (1 - w*s)
      const qr = 1 - (wr * sr - wi * si);
      const qi = -(wr * si + wi * sr);
      const qq = qr * qr + qi * qi;
      let or_: number, oi: number;
      if (qq === 0) { or_ = wr; oi = wi; } else {
        or_ = (wr * qr + wi * qi) / qq;
        oi = (wi * qr - wr * qi) / qq;
      }
      const nr = xr - or_, ni = xi - oi;
      if (!isFinite(nr) || !isFinite(ni)) { conv[i] = 1; remaining--; continue; }
      zr[i] = nr; zi[i] = ni;
      const step2 = or_ * or_ + oi * oi;
      const mag2 = 1 + nr * nr + ni * ni;
      if (step2 < 1e-24 * mag2) { conv[i] = 1; remaining--; }
    }
  }
  return it;
}

/** Expand a * prod (z - r_k) into coefficients c[0..n]. */
export function coeffsFromRoots(
  n: number, ar: number, ai: number,
  zr: ArrayLike<number>, zi: ArrayLike<number>,
  cr: Float64Array, ci: Float64Array,
): void {
  cr.fill(0, 0, n + 1); ci.fill(0, 0, n + 1);
  cr[0] = ar; ci[0] = ai; // currently degree 0: polynomial = a
  for (let k = 0; k < n; k++) {
    // multiply by (z - r): new[j] = old[j-1] - r*old[j]
    const rr = zr[k], ri = zi[k];
    for (let j = k + 1; j >= 0; j--) {
      const prevR = j > 0 ? cr[j - 1] : 0, prevI = j > 0 ? ci[j - 1] : 0;
      const curR = j <= k ? cr[j] : 0, curI = j <= k ? ci[j] : 0;
      cr[j] = prevR - (rr * curR - ri * curI);
      ci[j] = prevI - (rr * curI + ri * curR);
    }
  }
}

/**
 * Track roots continuously while coefficients move from (c0r, c0i) to (c1r, c1i),
 * by straight-line continuation in small warm-started steps. Updates zr/zi in place.
 */
export function trackRoots(
  n: number,
  c0r: Float64Array, c0i: Float64Array,
  c1r: Float64Array, c1i: Float64Array,
  zr: Float64Array, zi: Float64Array,
  steps = 24,
): void {
  const tr = new Float64Array(n + 1), ti = new Float64Array(n + 1);
  const done = new Uint8Array(n);
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    for (let j = 0; j <= n; j++) {
      tr[j] = c0r[j] + (c1r[j] - c0r[j]) * t;
      ti[j] = c0i[j] + (c1i[j] - c0i[j]) * t;
    }
    aberth(n, tr, ti, zr, zi, 40, done);
  }
}
