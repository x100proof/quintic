import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badSpots } from '../src/badspots.ts';
import { aberth, initialGuesses, coeffsFromRoots } from '../src/solver.ts';

// p(z) = z^3 - z + 0.6i, roots numbered left to right (as in the hand-loop instructions)
const n = 3;
const cr = Float64Array.from([0, -1, 0, 1]), ci = Float64Array.from([0.6, 0, 0, 0]);
const zr = Float64Array.from([-1.084808, 0, 1.084808]), zi = Float64Array.from([-0.242768, 0.485537, -0.242768]);

/** smallest distance between two roots of the polynomial with coefficient j set to v */
function minGap(j: number, vx: number, vy: number): number {
  const r = cr.slice(), i = ci.slice();
  r[j] = vx; i[j] = vy;
  const m = r[n] === 0 && i[n] === 0 ? n - 1 : n;
  const wr = new Float64Array(m), wi = new Float64Array(m);
  initialGuesses(m, r, i, wr, wi); aberth(m, r, i, wr, wi, 400);
  let g = Infinity;
  for (let a = 0; a < m; a++) for (let b = a + 1; b < m; b++) g = Math.min(g, Math.hypot(wr[a] - wr[b], wi[a] - wi[b]));
  return g;
}

test('d (constant term) has two bad spots at ±2/(3√3), labelled with the pairs that collide', () => {
  const s = badSpots(n, 0, cr, ci, zr, zi).sort((a, b) => a.x - b.x);
  assert.equal(s.length, 2);
  const v = 2 / (3 * Math.sqrt(3));
  assert.ok(Math.abs(s[0].x + v) < 1e-9 && Math.abs(s[0].y) < 1e-9);
  assert.ok(Math.abs(s[1].x - v) < 1e-9 && Math.abs(s[1].y) < 1e-9);
  assert.deepEqual(s[0].roots, [0, 1]); // -0.385: roots 1 and 2 (loop B)
  assert.deepEqual(s[1].roots, [1, 2]); // +0.385: roots 2 and 3 (loop A)
});

test('at every bad spot of every coefficient, two roots really do coincide', () => {
  for (let j = 0; j < n; j++) {
    const spots = badSpots(n, j, cr, ci, zr, zi);
    assert.ok(spots.length >= n - 1, `coefficient ${j}: ${spots.length} spots`);
    for (const s of spots) assert.ok(minGap(j, s.x, s.y) < 1e-4, `coefficient ${j} spot ${s.x},${s.y}`);
  }
});

test('the leading coefficient also has an escape-to-infinity spot at 0', () => {
  const spots = badSpots(n, n, cr, ci, zr, zi);
  const esc = spots.filter((s) => s.escape);
  assert.equal(esc.length, 1);
  assert.equal(esc[0].roots!.length, 1);
  for (const s of spots.filter((x) => !x.escape)) assert.ok(minGap(n, s.x, s.y) < 1e-4);
});

test('works for a random quintic (4 spots for the constant term)', () => {
  const m = 5;
  const rr = Float64Array.from([0.3, -1.2, 0.8, 0.1, -0.5]), ri = Float64Array.from([0.9, 0.2, -0.7, -1.1, 0.4]);
  const qr = new Float64Array(m + 1), qi = new Float64Array(m + 1);
  coeffsFromRoots(m, 1, 0, rr, ri, qr, qi);
  const spots = badSpots(m, 0, qr, qi, rr, ri);
  assert.equal(spots.length, 4);
  for (const s of spots) {
    assert.ok(s.roots && s.roots.length === 2 && s.roots[0] !== s.roots[1]);
  }
});
