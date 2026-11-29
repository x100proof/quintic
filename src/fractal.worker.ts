// Web Worker: enumerate (or sample) polynomials whose coefficients come from a
// small set of legal values, solve each one, and stream the roots back.

import { aberth, initialGuesses } from './solver.ts';

export interface FractalJob {
  type: 'job';
  gen: number;
  degree: number;
  legal: number[]; // [re0, im0, re1, im1, ...]
  worker: number;
  workers: number;
  polys: number; // total number of polynomials to solve across all workers
  exhaustive: boolean; // enumerate every combination (polys === k^(n+1)) vs random sample
  seed: number;
}

export type FractalMsg =
  | { type: 'roots'; gen: number; data: Float32Array; polys: number }
  | { type: 'done'; gen: number };

let currentGen = -1;

// Prime > 5, so it is coprime with k^(n+1) for k <= 5: i -> i*P mod T is a permutation,
// which spreads partial progress evenly over the whole fractal.
const P = 1000003;

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mulmod(a: number, b: number, m: number): number {
  // a, b < m <= ~2^40 in practice; split to stay within 2^53.
  if (a * b < Number.MAX_SAFE_INTEGER) return (a * b) % m;
  let r = 0; a %= m;
  while (b > 0) {
    if (b & 1) r = (r + a) % m;
    a = (a * 2) % m;
    b = Math.floor(b / 2);
  }
  return r;
}

const sleep = () => new Promise<void>((r) => setTimeout(r, 0));

async function run(job: FractalJob) {
  const { gen, degree: n, legal, worker, workers, polys, exhaustive } = job;
  const k = legal.length / 2;
  const T = Math.pow(k, n + 1);
  const cr = new Float64Array(n + 1), ci = new Float64Array(n + 1);
  const zr = new Float64Array(n), zi = new Float64Array(n);
  const conv = new Uint8Array(n);
  const rand = mulberry32(job.seed * 7919 + worker * 104729 + 1);

  const CHUNK_ROOTS = 1 << 16;
  let out = new Float32Array(CHUNK_ROOTS * 2);
  let outLen = 0, outPolys = 0;
  const flush = () => {
    if (outLen === 0) return;
    const data = out.slice(0, outLen * 2);
    postMessage({ type: 'roots', gen, data, polys: outPolys } satisfies FractalMsg, { transfer: [data.buffer] });
    outLen = 0; outPolys = 0;
  };

  let sliceStart = performance.now();
  let counter = 0;
  for (let i = worker; i < polys; i += workers) {
    // choose coefficient digits
    if (exhaustive) {
      let idx = mulmod(i, P % T || 1, T);
      for (let j = 0; j <= n; j++) {
        const d = idx % k; idx = (idx - d) / k;
        cr[j] = legal[2 * d]; ci[j] = legal[2 * d + 1];
      }
    } else {
      for (let j = 0; j <= n; j++) {
        const d = Math.min(k - 1, Math.floor(rand() * k));
        cr[j] = legal[2 * d]; ci[j] = legal[2 * d + 1];
      }
    }
    // strip vanishing leading coefficients (degree drops)
    let m = n;
    while (m > 0 && Math.abs(cr[m]) + Math.abs(ci[m]) < 1e-12) m--;
    if (m >= 1) {
      initialGuesses(m, cr, ci, zr, zi);
      aberth(m, cr, ci, zr, zi, 60, conv);
      if (outLen + m > CHUNK_ROOTS) flush();
      for (let r = 0; r < m; r++) {
        if (!isFinite(zr[r]) || !isFinite(zi[r])) continue;
        out[2 * outLen] = zr[r]; out[2 * outLen + 1] = zi[r];
        outLen++;
      }
      outPolys++;
    }
    if ((++counter & 63) === 0) {
      const now = performance.now();
      if (now - sliceStart > 40) {
        flush();
        await sleep();
        if (currentGen !== gen) return;
        sliceStart = performance.now();
      }
    }
  }
  flush();
  postMessage({ type: 'done', gen } satisfies FractalMsg);
}

self.onmessage = (e: MessageEvent<FractalJob>) => {
  const job = e.data;
  if (job.type !== 'job') return;
  currentGen = job.gen;
  void run(job);
};
