// Application state and its URL-hash encoding (so any configuration can be shared as a link).

import type { View } from './view.ts';

export type Mode = 'roots' | 'fractal';

export interface RootsState {
  degree: number;
  lead: [number, number];
  roots: [number, number][];
  glow: number;
  view: View | null; // null = fit to screen on load
}

export interface FractalState {
  degree: number;
  legal: [number, number][];
  log10Budget: number;
  brightness: number; // higher = brighter; the colormap uses v^(1/brightness)
  cmap: number;
  view: View | null;
}

export interface AppState {
  mode: Mode;
  axes: boolean;
  roots: RootsState;
  fractal: FractalState;
}

export const DEFAULT_LEGAL: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.5, 0.5]];

export function defaultState(): AppState {
  return {
    mode: 'roots',
    axes: true,
    roots: {
      degree: 3,
      lead: [1, 0],
      roots: [[-1.1, 0.35], [0.9, 0.8], [0.4, -0.95]],
      glow: 0.45,
      view: null,
    },
    fractal: {
      degree: 16,
      legal: DEFAULT_LEGAL.slice(0, 2).map((c) => [...c] as [number, number]),
      log10Budget: 6.6,
      brightness: 1,
      cmap: 0,
      view: null,
    },
  };
}

const r5 = (x: number) => +x.toFixed(6);
const pair = (p: [number, number]) => `${r5(p[0])},${r5(p[1])}`;
const viewStr = (v: View) => `${r5(v.cx)},${r5(v.cy)},${+v.scale.toPrecision(6)}`;

export function encodeState(s: AppState): string {
  const q = new URLSearchParams();
  q.set('m', s.mode);
  if (!s.axes) q.set('ax', '0');
  q.set('rd', String(s.roots.degree));
  q.set('ra', pair(s.roots.lead));
  q.set('rr', s.roots.roots.map(pair).join(';'));
  q.set('rg', String(r5(s.roots.glow)));
  if (s.roots.view) q.set('rv', viewStr(s.roots.view));
  q.set('fd', String(s.fractal.degree));
  q.set('fc', s.fractal.legal.map(pair).join(';'));
  q.set('fb', String(r5(s.fractal.log10Budget)));
  q.set('fe', String(r5(s.fractal.brightness)));
  q.set('fm', String(s.fractal.cmap));
  if (s.fractal.view) q.set('fv', viewStr(s.fractal.view));
  return q.toString().replace(/%2C/g, ',').replace(/%3B/g, ';');
}

const num = (x: string | undefined, lo: number, hi: number): number | null => {
  if (x === undefined) return null;
  const v = Number(x);
  return Number.isFinite(v) && v >= lo && v <= hi ? v : null;
};
const LIM = 1e6;
function parsePair(s: string): [number, number] | null {
  const [a, b] = s.split(',');
  const x = num(a, -LIM, LIM), y = num(b, -LIM, LIM);
  return x === null || y === null ? null : [x, y];
}
function parsePairs(s: string | null, max: number): [number, number][] | null {
  if (!s) return null;
  const parts = s.split(';').slice(0, max).map(parsePair);
  return parts.every((p) => p) ? (parts as [number, number][]) : null;
}
function parseView(s: string | null): View | null {
  if (!s) return null;
  const [a, b, c] = s.split(',');
  const cx = num(a, -LIM, LIM), cy = num(b, -LIM, LIM), sc = num(c, 1e-9, 1e3);
  return cx === null || cy === null || sc === null ? null : { cx, cy, scale: sc, cssPerDevice: 1 };
}

/** Decode a hash into state, falling back to defaults for anything missing or invalid. */
export function decodeState(hash: string): AppState {
  const s = defaultState();
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  if (q.get('m') === 'fractal') s.mode = 'fractal';
  if (q.get('ax') === '0') s.axes = false;

  const rd = num(q.get('rd') ?? undefined, 1, 8);
  const rr = parsePairs(q.get('rr'), 8);
  if (rd !== null && rr && rr.length === rd && Number.isInteger(rd)) {
    s.roots.degree = rd;
    s.roots.roots = rr;
  }
  const ra = q.get('ra') ? parsePair(q.get('ra')!) : null;
  if (ra && Math.hypot(ra[0], ra[1]) > 1e-6) s.roots.lead = ra;
  const rg = num(q.get('rg') ?? undefined, 0.05, 2);
  if (rg !== null) s.roots.glow = rg;
  s.roots.view = parseView(q.get('rv'));

  const fd = num(q.get('fd') ?? undefined, 1, 24);
  if (fd !== null && Number.isInteger(fd)) s.fractal.degree = fd;
  const fc = parsePairs(q.get('fc'), 5);
  if (fc && fc.length >= 2) s.fractal.legal = fc;
  const fb = num(q.get('fb') ?? undefined, 5, 7.4);
  if (fb !== null) s.fractal.log10Budget = fb;
  const fe = num(q.get('fe') ?? undefined, 0.4, 3);
  if (fe !== null) s.fractal.brightness = fe;
  else {
    // older links stored a gamma exponent ("contrast") instead
    const fg = num(q.get('fg') ?? undefined, 0.3, 2.5);
    if (fg !== null) s.fractal.brightness = Math.min(3, Math.max(0.4, 1 / fg));
  }
  const fm = num(q.get('fm') ?? undefined, 0, 3);
  if (fm !== null && Number.isInteger(fm)) s.fractal.cmap = fm;
  s.fractal.view = parseView(q.get('fv'));
  return s;
}
