import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aberth, initialGuesses, coeffsFromRoots, trackRoots } from '../src/solver.ts';

function sorted(zr: Float64Array, zi: Float64Array) {
  return Array.from(zr, (r, k) => [r, zi[k]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

test('roots -> coeffs -> roots round trip', () => {
  const n = 5;
  const rr = Float64Array.from([1, -0.5, 0.3, 2, -1.2]);
  const ri = Float64Array.from([0, 0.7, -1.1, 0.4, -0.2]);
  const cr = new Float64Array(n + 1), ci = new Float64Array(n + 1);
  coeffsFromRoots(n, 1.5, -0.25, rr, ri, cr, ci);
  const zr = new Float64Array(n), zi = new Float64Array(n);
  initialGuesses(n, cr, ci, zr, zi);
  aberth(n, cr, ci, zr, zi, 200);
  const got = sorted(zr, zi), want = sorted(rr, ri);
  for (let k = 0; k < n; k++) {
    assert.ok(Math.hypot(got[k][0] - want[k][0], got[k][1] - want[k][1]) < 1e-9, `root ${k}`);
  }
});

test('z^2 + 1 has roots +-i', () => {
  const cr = [1, 0, 1], ci = [0, 0, 0];
  const zr = new Float64Array(2), zi = new Float64Array(2);
  initialGuesses(2, cr, ci, zr, zi);
  aberth(2, cr, ci, zr, zi);
  const s = sorted(zr, zi).map(([r, i]) => [Math.round(r * 1e9) / 1e9 + 0, Math.round(i * 1e9) / 1e9]);
  assert.deepEqual(s.sort((a, b) => a[1] - b[1]), [[0, -1], [0, 1]]);
});

test('looping the constant term of z^2 - c around 0 swaps the two roots', () => {
  const n = 2;
  const zr = Float64Array.from([1, -1]), zi = new Float64Array(2);
  let pr = Float64Array.from([-1, 0, 1]), pi = new Float64Array(3);
  for (let s = 1; s <= 64; s++) {
    const t = (2 * Math.PI * s) / 64;
    const nr = Float64Array.from([-Math.cos(t), 0, 1]), ni = Float64Array.from([-Math.sin(t), 0, 0]);
    trackRoots(n, pr, pi, nr, ni, zr, zi, 8);
    pr = nr; pi = ni;
  }
  assert.ok(Math.abs(zr[0] + 1) < 1e-9 && Math.abs(zr[1] - 1) < 1e-9);
});
