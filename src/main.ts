import { DomainRenderer, DensityRenderer } from './gl.ts';
import { coeffsFromRoots, trackRoots } from './solver.ts';
import { decodeState, encodeState, DEFAULT_LEGAL, type AppState } from './state.ts';
import { toScreen, toWorld, zoomAt, fitView, niceStep, type View } from './view.ts';
import { fmtComplex, fmtTick, fmtCount, sup, sub } from './format.ts';
import FractalWorker from './fractal.worker.ts?worker';
import type { FractalJob, FractalMsg } from './fractal.worker.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function fatal(msg: string): never {
  document.body.innerHTML = `<div class="fatal"><p>${msg}</p></div>`;
  throw new Error(msg);
}

const glCanvas = $<HTMLCanvasElement>('gl');
const overlay = $<HTMLCanvasElement>('overlay');
const gl = glCanvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false });
if (!gl) fatal('This viewer needs WebGL2, which your browser does not provide.');
let domain: DomainRenderer, density: DensityRenderer;
try {
  domain = new DomainRenderer(gl);
  density = new DensityRenderer(gl);
} catch (e) {
  fatal('Could not initialise WebGL shaders: ' + (e as Error).message);
}
const octx = overlay.getContext('2d')!;

// ---------------------------------------------------------------- state
let state: AppState = decodeState(location.hash);
let cssW = 1, cssH = 1, dpr = 1;

const LETTERS = 'abcdefghi';
const ROOT_COLORS = ['#ff6b81', '#ffd166', '#06d6a0', '#4cc9f0', '#c39bff', '#ff9f43', '#f2f2ff', '#a6e22e'];

// Roots-mode model (source of truth while running; copied into state on save).
const R = {
  n: 3,
  zr: new Float64Array(8), zi: new Float64Array(8),
  cr: new Float64Array(9), ci: new Float64Array(9),
  lead: [1, 0] as [number, number],
};
let trails: number[][] = [];
let ref: { zr: Float64Array; zi: Float64Array } | null = null;

function recomputeCoeffs() {
  coeffsFromRoots(R.n, R.lead[0], R.lead[1], R.zr, R.zi, R.cr, R.ci);
}

function loadRootsModel() {
  const s = state.roots;
  R.n = s.degree;
  R.lead = [...s.lead];
  s.roots.forEach(([x, y], k) => { R.zr[k] = x; R.zi[k] = y; });
  recomputeCoeffs();
  trails = Array.from({ length: R.n }, () => []);
  ref = null;
}

function saveRootsModel() {
  state.roots.degree = R.n;
  state.roots.lead = [...R.lead];
  state.roots.roots = Array.from({ length: R.n }, (_, k) => [R.zr[k], R.zi[k]]);
}

const curView = (): View => (state.mode === 'roots' ? state.roots.view! : state.fractal.view!);

// ---------------------------------------------------------------- URL hash
let saveTimer = 0;
let lastHash = '';
function saveHashNow() {
  saveRootsModel();
  lastHash = '#' + encodeState(state);
  history.replaceState(null, '', lastHash);
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveHashNow, 300);
}
window.addEventListener('hashchange', () => {
  if (location.hash === lastHash) return;
  state = decodeState(location.hash);
  applyState();
});

// ---------------------------------------------------------------- rendering
let raf = 0;
let readoutDirty = true;
let jobRequested: false | 'preview' | 'full' = false;
function invalidate() { if (!raf) raf = requestAnimationFrame(frame); }

function frame() {
  raf = 0;
  if (jobRequested) { startFractalJob(jobRequested === 'preview'); jobRequested = false; }
  renderGL(glCanvas.width, glCanvas.height, dpr);
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  octx.clearRect(0, 0, cssW, cssH);
  drawOverlay(octx, cssW, cssH);
  if (readoutDirty) { updateReadout(); readoutDirty = false; }
}

function renderGL(w: number, h: number, pxRatio: number) {
  const v = curView();
  v.cssPerDevice = 1 / pxRatio;
  if (state.mode === 'roots') {
    const coef = new Float64Array(2 * (R.n + 1));
    for (let j = 0; j <= R.n; j++) { coef[2 * j] = R.cr[j]; coef[2 * j + 1] = R.ci[j]; }
    domain.draw(v, w, h, coef, R.n, state.roots.glow);
  } else {
    density.draw(v, w, h, 1, 1 / state.fractal.brightness, state.fractal.cmap);
  }
}

// ---------------------------------------------------------------- overlay
function drawAxes(ctx: CanvasRenderingContext2D, w: number, h: number, v: View) {
  const step = niceStep(80 * v.scale);
  const [x0, y1] = toWorld(v, w, h, 0, 0);
  const [x1, y0] = toWorld(v, w, h, w, h);
  let [ox, oy] = toScreen(v, w, h, 0, 0);
  const pinnedX = ox < 0 || ox > w, pinnedY = oy < 0 || oy > h;
  ox = Math.min(w - 1, Math.max(1, ox));
  oy = Math.min(h - 1, Math.max(1, oy));
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(210, 215, 255, 0.35)';
  ctx.beginPath();
  if (!pinnedY) { ctx.moveTo(0, oy + 0.5); ctx.lineTo(w, oy + 0.5); }
  if (!pinnedX) { ctx.moveTo(ox + 0.5, 0); ctx.lineTo(ox + 0.5, h); }
  ctx.stroke();
  ctx.font = '11px ui-monospace, Menlo, Consolas, monospace';
  ctx.fillStyle = 'rgba(220, 222, 255, 0.6)';
  ctx.strokeStyle = 'rgba(210, 215, 255, 0.45)';
  // real axis ticks
  ctx.textAlign = 'center';
  ctx.textBaseline = oy > h - 20 ? 'bottom' : 'top';
  const ly = oy > h - 20 ? oy - 6 : oy + 6;
  for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
    if (Math.abs(x) < step / 2) continue;
    const [sx] = toScreen(v, w, h, x, 0);
    ctx.beginPath(); ctx.moveTo(sx, oy - 3); ctx.lineTo(sx, oy + 3); ctx.stroke();
    ctx.fillText(fmtTick(x, step, false), sx, ly);
  }
  // imaginary axis ticks
  ctx.textBaseline = 'middle';
  ctx.textAlign = ox > w - 50 ? 'right' : 'left';
  const lx = ox > w - 50 ? ox - 6 : ox + 6;
  for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
    if (Math.abs(y) < step / 2) continue;
    const [, sy] = toScreen(v, w, h, 0, y);
    ctx.beginPath(); ctx.moveTo(ox - 3, sy); ctx.lineTo(ox + 3, sy); ctx.stroke();
    ctx.fillText(fmtTick(y, step, true), lx, sy);
  }
  ctx.restore();
}

/** Screen position clamped into view; `off` says whether it was clamped. */
function place(v: View, w: number, h: number, x: number, y: number) {
  const [sx, sy] = toScreen(v, w, h, x, y);
  const m = 14;
  const cx = Math.min(w - m, Math.max(m, sx)), cy = Math.min(h - m, Math.max(m, sy));
  return { sx: cx, sy: cy, off: cx !== sx || cy !== sy };
}

function drawOverlay(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const v = curView();
  if (state.axes) drawAxes(ctx, w, h, v);
  ctx.save();
  if (state.mode === 'roots') {
    const showTrails = $<HTMLInputElement>('r-trails').checked;
    if (showTrails) {
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      trails.forEach((t, k) => {
        if (t.length < 4) return;
        ctx.strokeStyle = ROOT_COLORS[k % ROOT_COLORS.length];
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        for (let p = 0; p < t.length; p += 2) {
          const [sx, sy] = toScreen(v, w, h, t[p], t[p + 1]);
          if (p === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }
    if (ref) {
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      for (let k = 0; k < R.n; k++) {
        const [sx, sy] = toScreen(v, w, h, ref.zr[k], ref.zi[k]);
        ctx.beginPath(); ctx.arc(sx, sy, 9, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    if ($<HTMLInputElement>('r-coefs').checked) {
      ctx.font = 'italic 17px "STIX Two Math", "Cambria Math", "Times New Roman", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let j = R.n; j >= 0; j--) {
        const { sx, sy, off } = place(v, w, h, R.cr[j], R.ci[j]);
        ctx.globalAlpha = off ? 0.5 : 1;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath(); ctx.arc(sx, sy, 11, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff';
        ctx.beginPath(); ctx.arc(sx, sy, 11, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(10,10,30,0.35)'; ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(LETTERS[R.n - j], sx, sy - 1);
      }
      ctx.globalAlpha = 1;
    }
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let k = 0; k < R.n; k++) {
      const { sx, sy, off } = place(v, w, h, R.zr[k], R.zi[k]);
      const col = ROOT_COLORS[k % ROOT_COLORS.length];
      ctx.globalAlpha = off ? 0.5 : 1;
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(sx, sy, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // label chip
      const lx = sx + 13, ly = sy - 13;
      ctx.fillStyle = 'rgba(8,8,24,0.78)';
      ctx.beginPath(); ctx.arc(lx, ly, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col;
      ctx.fillText(String(k + 1), lx, ly + 0.5);
    }
    ctx.globalAlpha = 1;
  } else {
    const L = state.fractal.legal;
    ctx.font = '11px ui-monospace, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    L.forEach(([x, y]) => {
      const { sx, sy, off } = place(v, w, h, x, y);
      ctx.globalAlpha = off ? 0.5 : 1;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath(); ctx.arc(sx, sy, 8, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#e8ecff';
      ctx.beginPath(); ctx.arc(sx, sy, 8, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#e8ecff';
      ctx.beginPath(); ctx.arc(sx, sy, 2, 0, Math.PI * 2); ctx.fill();
      const label = fmtComplex(x, y, 2);
      ctx.fillStyle = 'rgba(8,8,24,0.7)';
      const tw = ctx.measureText(label).width;
      ctx.fillRect(sx + 12, sy - 8, tw + 8, 16);
      ctx.fillStyle = '#e8ecff';
      ctx.fillText(label, sx + 16, sy);
    });
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// ---------------------------------------------------------------- readout
function permutationText(): string {
  if (!ref) return '—';
  const n = R.n;
  const tol = 30 * state.roots.view!.scale;
  const pairs: [number, number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    pairs.push([Math.hypot(R.zr[i] - ref.zr[j], R.zi[i] - ref.zi[j]), i, j]);
  }
  pairs.sort((a, b) => a[0] - b[0]);
  const pi = new Array<number>(n).fill(-1), used = new Array<boolean>(n).fill(false);
  for (const [d, i, j] of pairs) {
    if (pi[i] >= 0 || used[j]) continue;
    if (d > tol) return 'roots are away from the reference';
    pi[i] = j; used[j] = true;
  }
  const seen = new Array<boolean>(n).fill(false);
  const cycles: string[] = [];
  for (let i = 0; i < n; i++) {
    if (seen[i] || pi[i] === i) { seen[i] = true; continue; }
    const c: number[] = [];
    for (let k = i; !seen[k]; k = pi[k]) { seen[k] = true; c.push(k + 1); }
    cycles.push('(' + c.join(' ') + ')');
  }
  return cycles.length ? cycles.join('') : 'identity';
}

let jobInfo = { polys: 0, done: 0, exhaustive: false, finished: true, ms: 0, t0: 0, preview: false };

function updateReadout() {
  const el = $('readout');
  if (state.mode === 'roots') {
    const n = R.n;
    const terms: string[] = [];
    for (let j = n; j >= 0; j--) {
      const z = j >= 2 ? `z<sup>${j}</sup>` : j === 1 ? 'z' : '';
      terms.push(LETTERS[n - j] + z);
    }
    const coefRows = Array.from({ length: n + 1 }, (_, i) => {
      const j = n - i;
      return `<tr><td class="k">${LETTERS[i]}</td><td>${fmtComplex(R.cr[j], R.ci[j])}</td></tr>`;
    }).join('');
    const rootRows = Array.from({ length: n }, (_, k) =>
      `<tr><td class="k" style="color:${ROOT_COLORS[k % ROOT_COLORS.length]}">z${sub(k + 1)}</td><td>${fmtComplex(R.zr[k], R.zi[k])}</td></tr>`,
    ).join('');
    el.innerHTML = `<div class="eq">p(z) = ${terms.join(' + ')}</div>
      <div class="cols"><table class="coefs">${coefRows}</table><table>${rootRows}</table></div>`;
    $('r-perm').textContent = permutationText();
  } else {
    const f = state.fractal;
    const k = f.legal.length;
    const pct = jobInfo.polys ? Math.min(100, (100 * jobInfo.done) / jobInfo.polys) : 0;
    const secs = ((jobInfo.finished ? jobInfo.ms : performance.now() - jobInfo.t0) / 1000).toFixed(1);
    const combos = Math.pow(k, f.degree + 1);
    const how = jobInfo.exhaustive ? 'all' : `sampled from ${k}${sup(f.degree + 1)} = ${fmtCount(combos)}`;
    const note = density.precisionNote;
    const littlewood = k === 2 && f.legal.every(([x, y]) => Math.abs(Math.abs(x) - 1) < 1e-9 && Math.abs(y) < 1e-9)
      && f.legal[0][0] !== f.legal[1][0];
    el.innerHTML = `<div class="status"><b>${littlewood ? 'Littlewood' : 'Generalized Littlewood'} fractal</b><br>
      degree ${f.degree} · ${k} allowed values<br>
      ${fmtCount(jobInfo.done)} / ${fmtCount(jobInfo.polys)} polynomials (${how})<br>
      <b>${fmtCount(density.totalPoints)}</b> roots · ${secs} s${jobInfo.preview ? ' · preview' : ''}${note ? ' · ' + note : ''}</div>
      <div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>`;
  }
}

// ---------------------------------------------------------------- fractal jobs
const nWorkers = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
let gen = 0, workersDone = 0, pendingClear = false;
let lastJobKey = '';
const workers = Array.from({ length: nWorkers }, () => {
  const w = new FractalWorker();
  w.onmessage = (e: MessageEvent<FractalMsg>) => onWorkerMsg(e.data);
  return w;
});

function jobKey() {
  const f = state.fractal;
  return JSON.stringify([f.degree, f.legal, f.log10Budget]);
}

function startFractalJob(preview: boolean) {
  const f = state.fractal;
  gen++;
  const n = f.degree, k = f.legal.length;
  let budget = Math.pow(10, f.log10Budget);
  if (preview) budget = Math.min(budget, 1.5e5);
  const T = Math.pow(k, n + 1);
  const polyBudget = Math.max(1, Math.floor(budget / n));
  const exhaustive = T <= polyBudget;
  const polys = exhaustive ? T : polyBudget;
  const legal = f.legal.flat();
  workersDone = 0;
  pendingClear = true;
  jobInfo = { polys, done: 0, exhaustive, finished: false, ms: 0, t0: performance.now(), preview };
  lastJobKey = preview ? '' : jobKey();
  workers.forEach((w, i) => {
    const job: FractalJob = { type: 'job', gen, degree: n, legal, worker: i, workers: nWorkers, polys, exhaustive, seed: 1 };
    w.postMessage(job);
  });
  readoutDirty = true;
}

function onWorkerMsg(m: FractalMsg) {
  if (m.gen !== gen) return;
  if (pendingClear) { density.clear(); pendingClear = false; }
  if (m.type === 'roots') {
    density.add(m.data);
    jobInfo.done += m.polys;
  } else {
    workersDone++;
    if (workersDone === nWorkers) {
      jobInfo.finished = true;
      jobInfo.ms = performance.now() - jobInfo.t0;
    }
  }
  readoutDirty = true;
  if (state.mode === 'fractal') invalidate();
}

function requestJob(preview: boolean) {
  jobRequested = preview ? 'preview' : 'full';
  invalidate();
}

// ---------------------------------------------------------------- interaction
type Drag =
  | { kind: 'root'; i: number }
  | { kind: 'coef'; j: number }
  | { kind: 'legal'; i: number }
  | { kind: 'pan' }
  | { kind: 'pinch'; dist: number; mx: number; my: number };

const pointers = new Map<number, { x: number; y: number }>();
let drag: Drag | null = null;

function hitTest(sx: number, sy: number, touch: boolean): Drag | null {
  const v = curView();
  const rad = touch ? 22 : 13;
  let best: Drag | null = null, bestD = rad;
  const consider = (x: number, y: number, d: Drag) => {
    const p = place(v, cssW, cssH, x, y);
    const dist = Math.hypot(p.sx - sx, p.sy - sy);
    if (dist < bestD) { bestD = dist; best = d; }
  };
  if (state.mode === 'roots') {
    if ($<HTMLInputElement>('r-coefs').checked) for (let j = 0; j <= R.n; j++) consider(R.cr[j], R.ci[j], { kind: 'coef', j });
    // roots win ties: checked last with a slight bonus
    bestD += 0.001;
    for (let i = 0; i < R.n; i++) consider(R.zr[i], R.zi[i], { kind: 'root', i });
  } else {
    state.fractal.legal.forEach(([x, y], i) => consider(x, y, { kind: 'legal', i }));
  }
  return best;
}

function pushTrails() {
  const v = state.roots.view!;
  const minStep = 1.5 * v.scale;
  for (let k = 0; k < R.n; k++) {
    const t = trails[k] ?? (trails[k] = []);
    const L = t.length;
    if (L >= 2 && Math.hypot(t[L - 2] - R.zr[k], t[L - 1] - R.zi[k]) < minStep) continue;
    t.push(R.zr[k], R.zi[k]);
    if (t.length > 8000) t.splice(0, 2000);
  }
}

function moveHandle(d: Drag, wx: number, wy: number) {
  if (d.kind === 'root') {
    R.zr[d.i] = wx; R.zi[d.i] = wy;
    recomputeCoeffs();
    pushTrails();
  } else if (d.kind === 'coef') {
    const n = R.n;
    const ocr = R.cr.slice(0, n + 1), oci = R.ci.slice(0, n + 1);
    const ncr = ocr.slice(), nci = oci.slice();
    if (d.j === n) {
      const m = Math.hypot(wx, wy);
      if (m < 1e-3) { const s = 1e-3 / Math.max(m, 1e-12); wx = m === 0 ? 1e-3 : wx * s; wy *= s; }
    }
    ncr[d.j] = wx; nci[d.j] = wy;
    const zr = R.zr.slice(0, n), zi = R.zi.slice(0, n);
    trackRoots(n, ocr, oci, ncr, nci, zr, zi, 32);
    R.zr.set(zr); R.zi.set(zi);
    R.cr.set(ncr); R.ci.set(nci);
    R.lead = [ncr[n], nci[n]];
    pushTrails();
  } else if (d.kind === 'legal') {
    state.fractal.legal[d.i] = [wx, wy];
    requestJob(true);
  }
  readoutDirty = true;
}

function localXY(e: PointerEvent | WheelEvent) {
  const r = overlay.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

overlay.addEventListener('pointerdown', (e) => {
  overlay.setPointerCapture(e.pointerId);
  const p = localXY(e);
  pointers.set(e.pointerId, p);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    if (drag?.kind === 'legal') requestJob(false);
    drag = { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    return;
  }
  if (pointers.size > 2) return;
  drag = hitTest(p.x, p.y, e.pointerType === 'touch') ?? { kind: 'pan' };
  overlay.classList.add('dragging');
});

overlay.addEventListener('pointermove', (e) => {
  const p = localXY(e);
  if (!pointers.has(e.pointerId)) {
    overlay.classList.toggle('over-handle', !!hitTest(p.x, p.y, false));
    return;
  }
  const prev = pointers.get(e.pointerId)!;
  pointers.set(e.pointerId, p);
  if (!drag) return;
  const v = curView();
  if (drag.kind === 'pinch') {
    const [a, b] = [...pointers.values()];
    if (!a || !b) return;
    const dist = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    v.cx -= (mx - drag.mx) * v.scale; v.cy += (my - drag.my) * v.scale;
    if (dist > 0 && drag.dist > 0) zoomAt(v, cssW, cssH, mx, my, drag.dist / dist);
    drag.dist = dist; drag.mx = mx; drag.my = my;
  } else if (drag.kind === 'pan') {
    v.cx -= (p.x - prev.x) * v.scale;
    v.cy += (p.y - prev.y) * v.scale;
  } else {
    const [wx, wy] = toWorld(v, cssW, cssH, p.x, p.y);
    moveHandle(drag, wx, wy);
  }
  scheduleSave();
  invalidate();
});

function endPointer(e: PointerEvent) {
  if (!pointers.delete(e.pointerId)) return;
  if (drag?.kind === 'legal') requestJob(false);
  if (pointers.size === 0) { drag = null; overlay.classList.remove('dragging'); }
  else if (drag?.kind === 'pinch') drag = { kind: 'pan' };
  scheduleSave();
}
overlay.addEventListener('pointerup', endPointer);
overlay.addEventListener('pointercancel', endPointer);

overlay.addEventListener('wheel', (e) => {
  e.preventDefault();
  const p = localXY(e);
  const k = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 1 : 0.0015;
  zoomAt(curView(), cssW, cssH, p.x, p.y, Math.exp(Math.max(-1, Math.min(1, e.deltaY * k))));
  scheduleSave();
  invalidate();
}, { passive: false });

// ---------------------------------------------------------------- controls
function bindRange(id: string, get: () => number, set: (v: number) => void, fmt: (v: number) => string, onInput: () => void, onChange?: () => void) {
  const input = $<HTMLInputElement>(id), out = $<HTMLOutputElement>(id + '-out');
  const sync = () => { input.value = String(get()); out.textContent = fmt(get()); };
  input.addEventListener('input', () => { set(+input.value); out.textContent = fmt(get()); onInput(); scheduleSave(); invalidate(); });
  if (onChange) input.addEventListener('change', onChange);
  return sync;
}

function setRootsDegree(n: number) {
  const v = state.roots.view!;
  while (R.n < n) {
    const t = Math.random() * Math.PI * 2, r = (0.2 + 0.5 * Math.random()) * cssH * v.scale * 0.5;
    R.zr[R.n] = v.cx + r * Math.cos(t); R.zi[R.n] = v.cy + r * Math.sin(t);
    R.n++;
  }
  R.n = n;
  recomputeCoeffs();
  trails = Array.from({ length: R.n }, () => []);
  ref = null;
  readoutDirty = true;
}

const syncers = [
  bindRange('r-deg', () => R.n, (v) => setRootsDegree(v), String, () => {}),
  bindRange('r-glow', () => state.roots.glow, (v) => { state.roots.glow = v; }, (v) => v.toFixed(2), () => {}),
  bindRange('f-deg', () => state.fractal.degree, (v) => { state.fractal.degree = v; }, String, () => requestJob(true), () => requestJob(false)),
  bindRange('f-k', () => state.fractal.legal.length, (k) => {
    const L = state.fractal.legal;
    while (L.length < k) L.push([...DEFAULT_LEGAL[L.length]] as [number, number]);
    L.length = k;
  }, String, () => requestJob(false)),
  bindRange('f-budget', () => state.fractal.log10Budget, (v) => { state.fractal.log10Budget = v; },
    (v) => fmtCount(Math.pow(10, v)) + ' roots', () => {}, () => requestJob(false)),
  bindRange('f-bright', () => state.fractal.brightness, (v) => { state.fractal.brightness = v; }, (v) => v.toFixed(2), () => {}),
];

$<HTMLSelectElement>('f-cmap').addEventListener('change', (e) => {
  state.fractal.cmap = +(e.target as HTMLSelectElement).value;
  scheduleSave(); invalidate();
});
for (const id of ['r-coefs', 'r-trails']) $(id).addEventListener('change', invalidate);
$<HTMLInputElement>('axes').addEventListener('change', (e) => {
  state.axes = (e.target as HTMLInputElement).checked; scheduleSave(); invalidate();
});

$('r-ref').addEventListener('click', () => {
  ref = { zr: R.zr.slice(0, R.n), zi: R.zi.slice(0, R.n) };
  trails = Array.from({ length: R.n }, () => []);
  readoutDirty = true; invalidate();
});
$('r-clear').addEventListener('click', () => { trails = Array.from({ length: R.n }, () => []); invalidate(); });
$('r-random').addEventListener('click', () => {
  for (let k = 0; k < R.n; k++) {
    const t = Math.random() * Math.PI * 2, r = 0.3 + 1.2 * Math.sqrt(Math.random());
    R.zr[k] = r * Math.cos(t); R.zi[k] = r * Math.sin(t);
  }
  R.lead = [1, 0];
  recomputeCoeffs();
  trails = Array.from({ length: R.n }, () => []);
  ref = null;
  readoutDirty = true; scheduleSave(); invalidate();
});
$('f-reset').addEventListener('click', () => {
  const k = state.fractal.legal.length;
  state.fractal.legal = DEFAULT_LEGAL.slice(0, k).map((c) => [...c] as [number, number]);
  requestJob(false); scheduleSave();
});

function defaultView(): View {
  return state.mode === 'roots' ? fitView(cssH, 2.2) : fitView(cssH, 1.9);
}
$('reset-view').addEventListener('click', () => {
  if (state.mode === 'roots') state.roots.view = defaultView(); else state.fractal.view = defaultView();
  scheduleSave(); invalidate();
});

function setMode(mode: AppState['mode']) {
  state.mode = mode;
  document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) =>
    b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
  document.querySelectorAll<HTMLElement>('section[data-for]').forEach((s) => { s.hidden = s.dataset.for !== mode; });
  if (mode === 'roots' && !state.roots.view) state.roots.view = defaultView();
  if (mode === 'fractal') {
    if (!state.fractal.view) state.fractal.view = defaultView();
    if (jobKey() !== lastJobKey) requestJob(false);
  }
  $('export-overlay').parentElement!.hidden = false;
  readoutDirty = true;
  scheduleSave();
  invalidate();
}
document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) =>
  b.addEventListener('click', () => setMode(b.dataset.mode as AppState['mode'])));

function toast(msg: string) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 1800);
}

$('copy-link').addEventListener('click', async () => {
  saveHashNow();
  try { await navigator.clipboard.writeText(location.href); toast('Link copied'); }
  catch { window.prompt('Copy this link:', location.href); }
});

$('export').addEventListener('click', () => {
  let s = +$<HTMLSelectElement>('export-scale').value;
  const lim = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), 8192);
  while (s > 1 && Math.max(cssW, cssH) * s > lim) s /= 2;
  const W = Math.round(cssW * s), H = Math.round(cssH * s);
  glCanvas.width = W; glCanvas.height = H;
  renderGL(W, H, s);
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const c = out.getContext('2d')!;
  c.drawImage(glCanvas, 0, 0);
  if ($<HTMLInputElement>('export-overlay').checked) { c.setTransform(s, 0, 0, s, 0, 0); drawOverlay(c, cssW, cssH); }
  resize();
  out.toBlob((blob) => {
    if (!blob) { toast('Export failed'); return; }
    const a = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    a.download = `quintic-${state.mode}-${stamp}.png`;
    a.href = URL.createObjectURL(blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`Exported ${W}×${H}`);
  }, 'image/png');
});

const panel = $('panel'), expand = $('expand');
$('collapse').addEventListener('click', () => { panel.hidden = true; expand.hidden = false; });
expand.addEventListener('click', () => { panel.hidden = false; expand.hidden = true; });
if (innerWidth < 640) { panel.hidden = true; expand.hidden = false; }

// ---------------------------------------------------------------- sizing & init
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cssW = Math.max(1, window.innerWidth);
  cssH = Math.max(1, window.innerHeight);
  for (const c of [glCanvas, overlay]) {
    c.width = Math.round(cssW * dpr);
    c.height = Math.round(cssH * dpr);
  }
  invalidate();
}
window.addEventListener('resize', resize);

function applyState() {
  loadRootsModel();
  $<HTMLInputElement>('axes').checked = state.axes;
  $<HTMLSelectElement>('f-cmap').value = String(state.fractal.cmap);
  syncers.forEach((s) => s());
  lastJobKey = '';
  setMode(state.mode);
}

resize();
applyState();
