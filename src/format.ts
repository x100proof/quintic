// Number formatting helpers.

const MINUS = '−';

function fmtReal(x: number, digits: number): string {
  if (Math.abs(x) >= 1e5 || (Math.abs(x) < 1e-3 && x !== 0)) {
    const s = x.toExponential(Math.max(1, digits - 1));
    return s.replace('-', MINUS);
  }
  return x.toFixed(digits).replace('-', MINUS);
}

/** Format a complex number like "1.20 − 0.35i". */
export function fmtComplex(re: number, im: number, digits = 2): string {
  const eps = 0.5 * Math.pow(10, -digits);
  const r = Math.abs(re) < eps ? 0 : re;
  const i = Math.abs(im) < eps ? 0 : im;
  if (i === 0) return fmtReal(r, digits);
  const imStr = fmtReal(Math.abs(i), digits) + 'i';
  if (r === 0) return (i < 0 ? MINUS : '') + imStr;
  return `${fmtReal(r, digits)} ${i < 0 ? MINUS : '+'} ${imStr}`;
}

/** Format a short tick label for a real or imaginary axis. */
export function fmtTick(x: number, step: number, imag: boolean): string {
  if (Math.abs(x) < step * 1e-6) return '0';
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  let s = decimals > 6 ? x.toExponential(1) : x.toFixed(decimals);
  s = s.replace('-', MINUS);
  if (imag) s = s === '1' ? 'i' : s === MINUS + '1' ? MINUS + 'i' : s + 'i';
  return s;
}

export function fmtCount(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k';
  return String(Math.round(n));
}

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const SUB = '₀₁₂₃₄₅₆₇₈₉';
export const sup = (n: number) => String(n).split('').map((d) => SUP[+d]).join('');
export const sub = (n: number) => String(n).split('').map((d) => SUB[+d]).join('');
