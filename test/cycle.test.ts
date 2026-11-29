import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCycle, progress, arcPoint, groupPositions, segAngle, wrapPi } from '../src/cycle.ts';

const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;

// An irregular triangle (not equilateral) plus a 2-cycle.
const tri = { px: [-1.1, 0.9, 0.4], py: [0.35, 0.8, -0.95] };

test('members land on the next start position at every integer progress, both directions', () => {
  for (const dir of [1, -1] as const) {
    for (let d = 0; d < 3; d++) {
      const c = makeCycle(tri.px, tri.py, d);
      for (let t = 0; t <= 4; t++) {
        for (let k = 0; k < 3; k++) {
          const [x, y] = arcPoint(c, k, t + 1e-12, dir);
          const s = (k + t) % 3;
          assert.ok(close(x, tri.px[s], 1e-6) && close(y, tri.py[s], 1e-6), `dir ${dir} d ${d} t ${t} k ${k}`);
        }
      }
    }
  }
});

test('arcs are continuous at the end of each leg', () => {
  const c = makeCycle(tri.px, tri.py, 0);
  for (const dir of [1, -1] as const) {
    for (let k = 0; k < 3; k++) {
      const [x0, y0] = arcPoint(c, k, 1 - 1e-9, dir);
      const [x1, y1] = arcPoint(c, k, 1, dir);
      assert.ok(close(x0, x1, 1e-6) && close(y0, y1, 1e-6));
    }
  }
});

test('the group sum (coefficient b) is preserved, even with the pointer off the arc', () => {
  const c = makeCycle(tri.px, tri.py, 1);
  for (let i = 0; i <= 50; i++) {
    const t = (i / 50) * 2.5;
    const [ax, ay] = arcPoint(c, 1, t, 1);
    const { xs, ys } = groupPositions(c, ax + 0.3 * Math.sin(i), ay - 0.2 * Math.cos(i), t, 1, false);
    assert.ok(close(xs.reduce((a, b) => a + b), c.sumX) && close(ys.reduce((a, b) => a + b), c.sumY));
  }
});

test('progress follows the swept angle of the dragged member, segment by segment', () => {
  const c = makeCycle(tri.px, tri.py, 0);
  // sweep from member 0's start angle to member 1's start angle, counter-clockwise
  const a0 = Math.atan2(tri.py[0] - c.cy, tri.px[0] - c.cx), a1 = Math.atan2(tri.py[1] - c.cy, tri.px[1] - c.cx);
  let sweep = a1 - a0; if (sweep < 0) sweep += 2 * Math.PI;
  assert.ok(close(progress(c, sweep).t, 1));
  // a full cycle sweeps a whole number of turns (this triangle's order is clockwise, so
  // counter-clockwise takes 2 turns and clockwise 1)
  const full = (dir: 1 | -1) => [0, 1, 2].reduce((a, k) => a + segAngle(c, k, dir), 0);
  assert.ok(close(full(1), 4 * Math.PI) && close(full(-1), 2 * Math.PI));
  assert.ok(close(progress(c, full(1)).t, 3));
  const back = progress(c, -full(-1));
  assert.equal(back.dir, -1);
  assert.ok(close(back.t, 3));
});

test('a 2-group swaps through point reflection about the midpoint', () => {
  const c = makeCycle([0, 2], [0, 0], 0);
  const { xs, ys } = groupPositions(c, 1, 1, 0.5, 1, false);
  assert.ok(close(xs[1], 1) && close(ys[1], -1));
  const snap = groupPositions(c, 2, 0, 1, 1, true);
  assert.deepEqual([snap.xs, snap.ys], [[2, 0], [0, 0]]);
});

test('a member on the centroid still gets well-defined arcs', () => {
  const c = makeCycle([-1, 0, 1], [0, 0, 0], 0);
  for (let i = 0; i <= 30; i++) {
    const [x, y] = arcPoint(c, 1, i / 10, 1);
    assert.ok(Number.isFinite(x) && Number.isFinite(y));
  }
});

test('wrapPi', () => {
  assert.ok(close(wrapPi(3 * Math.PI / 2), -Math.PI / 2));
  assert.ok(close(wrapPi(-3 * Math.PI / 2), Math.PI / 2));
});
