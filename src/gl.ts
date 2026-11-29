// WebGL2 renderers: domain coloring of a polynomial, and a log-density
// heatmap of a large point cloud of roots.

import type { View } from './view.ts';

export const MAX_DOMAIN_DEGREE = 8;

const FULLSCREEN_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const DOMAIN_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;      // device px
uniform vec3 uView;     // cx, cy, units per device px
uniform vec2 uCoef[${MAX_DOMAIN_DEGREE + 1}];
uniform int uDeg;
uniform float uGlow;
out vec4 outColor;

vec2 cmul(vec2 a, vec2 b) { return vec2(a.x*b.x - a.y*b.y, a.x*b.y + a.y*b.x); }

vec3 hue(float h) {
  // h in [0,1). Red / green / blue pinwheel with soft dark gaps between.
  vec3 c = 0.5 + 0.5 * cos(6.2831853 * (h + vec3(0.0, -1.0/3.0, -2.0/3.0)));
  return pow(c, vec3(1.6));
}

void main() {
  vec2 z = uView.xy + (gl_FragCoord.xy - 0.5 * uRes) * uView.z;
  vec2 p = uCoef[uDeg];
  for (int j = ${MAX_DOMAIN_DEGREE} - 1; j >= 0; j--) {
    if (j < uDeg) p = cmul(p, z) + uCoef[j];
  }
  vec2 lead = uCoef[uDeg];
  float leadMag = max(length(lead), 1e-12);
  // Geometric-mean distance to the roots: |p/a|^(1/n). Degree-independent brightness.
  float g = pow(length(p) / leadMag, 1.0 / float(max(uDeg, 1)));
  float l = 1.0 / (1.0 + (g / uGlow) * (g / uGlow));
  float ang = atan(p.y, p.x) / 6.2831853 + 1.0;
  vec3 base = hue(fract(ang + 0.25)) * (0.10 + 0.9 * sqrt(l));
  vec3 col = mix(base + vec3(0.02, 0.02, 0.06), vec3(1.0), smoothstep(0.55, 1.0, l));
  outColor = vec4(col, 1.0);
}`;

const POINTS_VS = `#version 300 es
in vec2 aPos;
uniform vec2 uRes;
uniform vec3 uView;
uniform float uSize;
void main() {
  vec2 px = (aPos - uView.xy) / uView.z;     // device px from center, y up
  gl_Position = vec4(px / (0.5 * uRes), 0.0, 1.0);
  gl_PointSize = uSize;
}`;

const POINTS_FS = `#version 300 es
precision highp float;
out vec4 outColor;
void main() { outColor = vec4(1.0, 0.0, 0.0, 1.0); }`;

const REDUCE_FS = `#version 300 es
precision highp float;
uniform highp sampler2D uSrc;
uniform ivec2 uSrcSize;
out vec4 outColor;
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy) * 2;
  ivec2 m = uSrcSize - 1;
  float a = texelFetch(uSrc, min(o, m), 0).r;
  float b = texelFetch(uSrc, min(o + ivec2(1,0), m), 0).r;
  float c = texelFetch(uSrc, min(o + ivec2(0,1), m), 0).r;
  float d = texelFetch(uSrc, min(o + ivec2(1,1), m), 0).r;
  outColor = vec4(max(max(a,b), max(c,d)), 0.0, 0.0, 1.0);
}`;

const COLORMAP_FS = `#version 300 es
precision highp float;
uniform highp sampler2D uDensity;
uniform highp sampler2D uMax;
uniform float uGamma;
uniform int uMap;
out vec4 outColor;

vec3 inferno(float t) {
  const vec3 c0 = vec3(0.0002189403691192265, 0.001651004631001012, -0.01948089843709184);
  const vec3 c1 = vec3(0.1065134194856116, 0.5639564367884091, 3.932712388889277);
  const vec3 c2 = vec3(11.60249308247187, -3.972853965665698, -15.9423941062914);
  const vec3 c3 = vec3(-41.70399613139459, 17.43639888205313, 44.35414519872813);
  const vec3 c4 = vec3(77.162935699427, -33.40235894210092, -81.80730925738993);
  const vec3 c5 = vec3(-71.31942824499214, 32.62606426397723, 73.20951985803202);
  const vec3 c6 = vec3(25.13112622477341, -12.24266895238567, -23.07032500287172);
  return c0+t*(c1+t*(c2+t*(c3+t*(c4+t*(c5+t*c6)))));
}
vec3 magma(float t) {
  const vec3 c0 = vec3(-0.002136485053939582, -0.000749655052795221, -0.005386127855323933);
  const vec3 c1 = vec3(0.2516605407371642, 0.6775232436837668, 2.494026599312351);
  const vec3 c2 = vec3(8.353717279216625, -3.577719514958484, 0.3144679030132573);
  const vec3 c3 = vec3(-27.66873308576866, 14.26473078096533, -13.64921318813922);
  const vec3 c4 = vec3(52.17613981234068, -27.94360607168351, 12.94416944238394);
  const vec3 c5 = vec3(-50.76852536473588, 29.04658282127291, 4.23415299384598);
  const vec3 c6 = vec3(18.65570506591883, -11.48977351997711, -5.601961508734096);
  return c0+t*(c1+t*(c2+t*(c3+t*(c4+t*(c5+t*c6)))));
}
vec3 viridis(float t) {
  const vec3 c0 = vec3(0.2777273272234177, 0.005407344544966578, 0.3340998053353061);
  const vec3 c1 = vec3(0.1050930431085774, 1.404613529898575, 1.384590162594685);
  const vec3 c2 = vec3(-0.3308618287255563, 0.214847559468213, 0.09509516302823659);
  const vec3 c3 = vec3(-4.634230498983486, -5.799100973351585, -19.33244095627987);
  const vec3 c4 = vec3(6.228269936347081, 14.17993336680509, 56.69055260068105);
  const vec3 c5 = vec3(4.776384997670288, -13.74514537774601, -65.35303263337234);
  const vec3 c6 = vec3(-5.435455855934631, 4.645852612178535, 26.3124352495832);
  return c0+t*(c1+t*(c2+t*(c3+t*(c4+t*(c5+t*c6)))));
}
vec3 turbo(float x) {
  const vec4 kR4 = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
  const vec4 kG4 = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
  const vec4 kB4 = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
  const vec2 kR2 = vec2(-152.94239396, 59.28637943);
  const vec2 kG2 = vec2(4.27729857, 2.82956604);
  const vec2 kB2 = vec2(-89.90310912, 27.34824973);
  vec4 v4 = vec4(1.0, x, x*x, x*x*x);
  vec2 v2 = v4.zw * v4.z;
  return vec3(dot(v4,kR4)+dot(v2,kR2), dot(v4,kG4)+dot(v2,kG2), dot(v4,kB4)+dot(v2,kB2));
}

void main() {
  float d = texelFetch(uDensity, ivec2(gl_FragCoord.xy), 0).r;
  float mx = texelFetch(uMax, ivec2(0), 0).r;
  float v = mx > 0.0 ? log(1.0 + d) / log(1.0 + mx) : 0.0;
  v = clamp(pow(v, uGamma), 0.0, 1.0);
  vec3 c = uMap == 0 ? inferno(v) : uMap == 1 ? magma(v) : uMap == 2 ? viridis(v) : turbo(v);
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const mk = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error');
  return p;
}

function uniforms(gl: WebGL2RenderingContext, p: WebGLProgram) {
  const cache = new Map<string, WebGLUniformLocation | null>();
  return (name: string) => {
    if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name));
    return cache.get(name)!;
  };
}

export class DomainRenderer {
  private prog: WebGLProgram;
  private u: (n: string) => WebGLUniformLocation | null;
  private vao: WebGLVertexArrayObject;
  constructor(private gl: WebGL2RenderingContext) {
    this.prog = compile(gl, FULLSCREEN_VS, DOMAIN_FS);
    this.u = uniforms(gl, this.prog);
    this.vao = gl.createVertexArray()!;
  }
  /** coef: interleaved [re0, im0, re1, im1, ...] of length 2*(deg+1). */
  draw(view: View, w: number, h: number, coef: Float64Array, deg: number, glow: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    const arr = new Float32Array(2 * (MAX_DOMAIN_DEGREE + 1));
    for (let j = 0; j <= deg; j++) { arr[2 * j] = coef[2 * j]; arr[2 * j + 1] = coef[2 * j + 1]; }
    gl.uniform2f(this.u('uRes'), w, h);
    gl.uniform3f(this.u('uView'), view.cx, view.cy, view.scale * view.cssPerDevice);
    gl.uniform2fv(this.u('uCoef'), arr);
    gl.uniform1i(this.u('uDeg'), deg);
    gl.uniform1f(this.u('uGlow'), glow);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

interface Chunk { buf: WebGLBuffer; vao: WebGLVertexArrayObject; count: number }
interface Target { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number }

export class DensityRenderer {
  private pointsProg: WebGLProgram;
  private reduceProg: WebGLProgram;
  private cmapProg: WebGLProgram;
  private up: (n: string) => WebGLUniformLocation | null;
  private ur: (n: string) => WebGLUniformLocation | null;
  private uc: (n: string) => WebGLUniformLocation | null;
  private emptyVao: WebGLVertexArrayObject;
  private chunks: Chunk[] = [];
  private density: Target | null = null;
  private chain: Target[] = [];
  private internalFormat: number;
  private blendable: boolean;
  totalPoints = 0;

  constructor(private gl: WebGL2RenderingContext) {
    const cbf = gl.getExtension('EXT_color_buffer_float');
    const fb = gl.getExtension('EXT_float_blend');
    const cbh = gl.getExtension('EXT_color_buffer_half_float');
    if (cbf && fb) { this.internalFormat = gl.R32F; this.blendable = true; }
    else if (cbf || cbh) { this.internalFormat = gl.RGBA16F; this.blendable = true; }
    else { this.internalFormat = gl.RGBA8; this.blendable = false; }
    this.pointsProg = compile(gl, POINTS_VS, POINTS_FS);
    this.reduceProg = compile(gl, FULLSCREEN_VS, REDUCE_FS);
    this.cmapProg = compile(gl, FULLSCREEN_VS, COLORMAP_FS);
    this.up = uniforms(gl, this.pointsProg);
    this.ur = uniforms(gl, this.reduceProg);
    this.uc = uniforms(gl, this.cmapProg);
    this.emptyVao = gl.createVertexArray()!;
  }

  get precisionNote(): string {
    const gl = this.gl;
    if (!this.blendable) return 'no float render targets: density is 8-bit';
    return this.internalFormat === gl.R32F ? '' : 'half-float density buffer';
  }

  clear() {
    const gl = this.gl;
    for (const c of this.chunks) { gl.deleteBuffer(c.buf); gl.deleteVertexArray(c.vao); }
    this.chunks = [];
    this.totalPoints = 0;
  }

  add(data: Float32Array) {
    const gl = this.gl;
    const buf = gl.createBuffer()!;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.pointsProg, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.chunks.push({ buf, vao, count: data.length / 2 });
    this.totalPoints += data.length / 2;
  }

  private makeTarget(w: number, h: number): Target {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const fmt = this.internalFormat;
    const [format, type] = fmt === gl.R32F ? [gl.RED, gl.FLOAT]
      : fmt === gl.RGBA16F ? [gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA, gl.UNSIGNED_BYTE];
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  }

  private ensureTargets(w: number, h: number) {
    if (this.density && this.density.w === w && this.density.h === h) return;
    const gl = this.gl;
    for (const t of [this.density, ...this.chain]) {
      if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    }
    this.density = this.makeTarget(w, h);
    this.chain = [];
    let cw = w, ch = h;
    while (cw > 1 || ch > 1) {
      cw = Math.max(1, Math.ceil(cw / 2)); ch = Math.max(1, Math.ceil(ch / 2));
      this.chain.push(this.makeTarget(cw, ch));
    }
    if (this.chain.length === 0) this.chain.push(this.makeTarget(1, 1));
  }

  draw(view: View, w: number, h: number, pointSize: number, gamma: number, map: number) {
    const gl = this.gl;
    this.ensureTargets(w, h);
    const dens = this.density!;
    // 1. splat points additively
    gl.bindFramebuffer(gl.FRAMEBUFFER, dens.fb);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.pointsProg);
    gl.uniform2f(this.up('uRes'), w, h);
    gl.uniform3f(this.up('uView'), view.cx, view.cy, view.scale * view.cssPerDevice);
    gl.uniform1f(this.up('uSize'), pointSize);
    for (const c of this.chunks) {
      gl.bindVertexArray(c.vao);
      gl.drawArrays(gl.POINTS, 0, c.count);
    }
    gl.disable(gl.BLEND);
    // 2. max reduction
    gl.useProgram(this.reduceProg);
    gl.bindVertexArray(this.emptyVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.ur('uSrc'), 0);
    let src = dens;
    for (const t of this.chain) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.viewport(0, 0, t.w, t.h);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform2i(this.ur('uSrcSize'), src.w, src.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      src = t;
    }
    // 3. colormap to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.cmapProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dens.tex);
    gl.uniform1i(this.uc('uDensity'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.chain[this.chain.length - 1].tex);
    gl.uniform1i(this.uc('uMax'), 1);
    gl.uniform1f(this.uc('uGamma'), gamma);
    gl.uniform1i(this.uc('uMap'), map);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }
}
