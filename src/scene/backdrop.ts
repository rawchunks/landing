/**
 * Single-context stripped 4-mode Lumenshaders backdrop rendered as ONE full-screen
 * triangle (renderOrder = -100, depthTest: false, depthWrite: false) inside the
 * primary Three.js WebGL2 context.
 *
 * Adapted from lumenshaders (js/shaders.js) — MIT License, Copyright (c) 2026 Leonxlnx.
 * Hash functions adapted from David Hoskins — Hash without Sine (MIT, 2014).
 *
 * Modes strictly mapped by scroll chapter (0..5):
 *   Ch 1 (SIGNAL) -> Reeded Glass (mode 0)
 *   Ch 2 (CREATE) -> Data Glyphs  (mode 1)
 *   Ch 3 (STEMS)  -> Silk Ribbons (mode 2)
 *   Ch 4 (STUDIO) -> Reeded Glass (mode 0)
 *   Ch 5 (DIRECT) -> Data Glyphs  (mode 1)
 *   Ch 6 (OWN)    -> Light Rays   (mode 3)
 *
 * Strictly calibrated to 6%–14% perceived luminance over #000000 so 85%+ pure void
 * black dominates across desktop and mobile.
 */

import {
  BufferAttribute,
  BufferGeometry,
  GLSL3,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import type { Frame } from './bridge';
import { tune } from './tune';

const BACKDROP_VERT = /* glsl */ `
out vec2 vUv;

void main() {
  // Full-screen clip-space triangle: (-1,-1), (3,-1), (-1,3) -> zero quad seam overdraw
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;

const BACKDROP_FRAG = /* glsl */ `
precision highp float;
precision highp int;

uniform vec2  uRes;
uniform float uPhase;      // [0, 1) circular loop phase
uniform float uSeed;
uniform int   uModeA;      // 0=Reeded, 1=Glyphs, 2=Silk, 3=Rays
uniform int   uModeB;
uniform float uBlend;      // [0, 1] smooth crossfade between ModeA & ModeB
uniform float uComplex;    // fbm octaves 2.0..3.5 (governor scalable)
uniform float uBass;       // strictly 0 at idle
uniform float uMid;        // strictly 0 at idle
uniform float uHigh;       // strictly 0 at idle
uniform float uLive;       // 0 paused / 1 playing
uniform float uExposure;   // linear void gain (6%-14% sRGB over #000000)
uniform float uScroll;     // continuous 0..5 chapter progress
uniform vec3  uC1;         // #00ff41 linear
uniform vec3  uC2;         // #00ccff linear
uniform vec3  uC3;         // #ff00a0 linear
uniform vec3  uC4;         // #ffaa00 linear

in vec2 vUv;
out vec4 fragColor;

const float PI  = 3.14159265359;
const float TAU = 6.28318530718;

// David Hoskins — Hash without Sine (MIT, 2014)
float hash11(float n) {
  n = fract(n * 0.1031);
  n *= n + 33.33;
  n *= n + n;
  return fract(n);
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  float tot = 0.0;
  mat2 R = rot2(0.62);
  for (int i = 0; i < 4; i++) {
    float w = clamp(uComplex - float(i), 0.0, 1.0);
    if (w <= 0.0) break;
    v += a * w * vnoise(p);
    tot += a * w;
    a *= 0.55;
    p = R * p * 2.03 + 11.7;
  }
  return v / max(tot, 1e-4);
}

// Seamless circular loop offset in noise space (lumenshaders LT())
vec2 LT(float travel) {
  return vec2(cos(TAU * uPhase), sin(TAU * uPhase)) * travel;
}

vec2 SO() {
  return vec2(hash11(uSeed * 0.137 + 0.731) * 61.7, hash11(uSeed * 0.213 + 7.0) * 47.3);
}

vec3 palette(float t) {
  t = clamp(t, 0.0, 1.0);
  float x = t * 3.0;
  vec3 c = mix(uC1, uC2, smoothstep(0.0, 1.0, x));
  c = mix(c, uC3, smoothstep(1.0, 2.0, x));
  c = mix(c, uC4, smoothstep(2.0, 3.0, x));
  return c;
}

vec3 paletteCyc(float t) {
  t = fract(t);
  float x = t * 4.0;
  vec3 c = mix(uC1, uC2, smoothstep(0.0, 1.0, x));
  c = mix(c, uC3, smoothstep(1.0, 2.0, x));
  c = mix(c, uC4, smoothstep(2.0, 3.0, x));
  c = mix(c, uC1, smoothstep(3.0, 4.0, x));
  return c;
}

vec2 toP(vec2 uv, float scale) {
  float asp = uRes.x / max(uRes.y, 1.0);
  return (uv - 0.5) * vec2(asp, 1.0) * (3.0 / max(scale, 0.15));
}

/* ---------------------------------------------------------
   MODE 0 — REEDED GLASS (Ch 1 SIGNAL & Ch 4 SCULPT)
   --------------------------------------------------------- */
vec3 sceneReeded(vec2 uv) {
  float live = clamp(uLive, 0.0, 1.0);
  float warp = 0.55 + 0.45 * uBass * live;
  float ridgeFreq = mix(38.0, 52.0, smoothstep(0.0, 3.0, uScroll));
  float nx = uv.x * ridgeFreq;
  float ci = floor(nx);
  float lx = fract(nx) - 0.5;
  float lens = sin(lx * PI);
  float refr = lx * 0.22 * warp + lens * 0.08 * warp;
  float srcX = (ci + 0.5 + refr) / ridgeFreq;

  vec2 p = toP(vec2(srcX, uv.y), 1.05) * 0.8;
  vec2 so = SO();
  float f1 = fbm(p * 0.42 + so + LT(0.32));
  float diag = 0.5 + 0.28 * (0.72 * p.x + 0.69 * p.y);
  // Ch 1 leans carbon/acid-green; Ch 4 shifts cool cyan/acid
  float shift = smoothstep(2.2, 3.2, uScroll) * 0.28;
  vec3 tint = mix(uC1, uC2, clamp(diag + shift + (f1 - 0.5) * 0.9, 0.0, 1.0));
  // Ground deeply in #000000 void so 85%+ remains dark
  vec3 col = tint * smoothstep(0.42, 0.86, f1) * 0.58;

  float ridge = cos(lx * PI);
  float groove = smoothstep(0.48, 0.38, abs(lx));
  col *= mix(0.28, 0.72 + 0.30 * ridge, groove);
  float spec = pow(max(ridge, 1e-6), 24.0);
  col += mix(vec3(0.42, 0.58, 0.48), uC2, shift) * spec * (0.14 + 0.12 * uHigh * live);
  return col;
}

/* ---------------------------------------------------------
   MODE 1 — DATA GLYPHS (Ch 2 CREATE & Ch 5 DIRECT)
   --------------------------------------------------------- */
const int GLYPHS[8] = int[8](31599, 11415, 29330, 31727, 1488, 448, 128, 9362);

vec3 sceneGlyphs(vec2 uv) {
  float asp = uRes.x / max(uRes.y, 1.0);
  float cellCount = mix(30.0, 44.0, clamp((asp - 0.5) / 1.2, 0.0, 1.0));
  vec2 gScale = vec2(cellCount, cellCount / max(asp, 0.45) / 1.55);
  vec2 guv = uv * gScale;
  vec2 gp = floor(guv);
  vec2 gf = fract(guv);
  vec2 cuv = (gp + 0.5) / gScale;
  vec2 cp = toP(cuv, 1.15);

  float live = clamp(uLive, 0.0, 1.0);
  float b = fbm(cp * 0.82 + SO() + LT(0.38));
  b = pow(max(clamp(b * 1.60 - 0.46, 0.0, 1.0), 1e-6), 2.5);

  // 8-frame quantized column shimmer (loop-locked)
  float step8 = floor(uPhase * 8.0);
  b *= 0.45 + 0.90 * hash21(vec2(gp.x * 1.31, step8));
  b *= 1.0 + 0.65 * (uHigh + uBass * 0.5) * live;

  float swap = hash21(gp + vec2(step8 * 13.0, uSeed));
  int gi = clamp(int(floor(swap * 7.999)), 0, 7);
  int glyph = GLYPHS[gi];

  vec2 cell = (gf - 0.5) / 0.72 + 0.5;
  vec3 col = vec3(0.0);
  if (cell.x > 0.0 && cell.x < 1.0 && cell.y > 0.0 && cell.y < 1.0) {
    int px = clamp(int(floor(cell.x * 3.0)), 0, 2);
    int py = clamp(int(floor((1.0 - cell.y) * 5.0)), 0, 4);
    int bit = (glyph >> ((4 - py) * 3 + (2 - px))) & 1;
    vec3 ink = mix(uC1, uC2, clamp(b * 1.15, 0.0, 1.0));
    ink = mix(ink, uC3, smoothstep(3.2, 4.2, uScroll) * 0.32);
    col = ink * float(bit) * b * 1.55;
  }
  return col;
}

/* ---------------------------------------------------------
   MODE 2 — SILK RIBBONS (Ch 3 STEMS)
   --------------------------------------------------------- */
vec3 sceneSilk(vec2 uv) {
  vec2 p = toP(uv, 1.0);
  p = rot2(-0.24) * p;

  float live = clamp(uLive, 0.0, 1.0);
  vec2 wq = p * vec2(0.42, 0.50) + SO() + LT(0.40);
  float wave = vnoise(wq) * 0.70 + vnoise(wq * 2.13 + 5.0) * 0.30;

  float freq = 3.2;
  float warp = 0.65 + 0.75 * uMid * live;
  float tt = p.y * freq + (wave - 0.5) * (3.6 + warp * 2.4) + p.x * 0.25;
  float ft = fract(tt) - 0.5;
  float band = abs(ft) * 2.0;
  float prof = sqrt(max(1.0 - band * band, 0.0));

  vec3 n = normalize(vec3(0.32 * (wave - 0.5), ft * 2.0, max(prof, 0.08)));
  vec3 L = normalize(vec3(0.55, 0.58, 0.60));
  float diff = max(dot(n, L), 0.0);
  float spec = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 1e-6), 28.0);

  float id = hash11(floor(tt) * 7.77 + 13.0);
  vec3 alb = paletteCyc(id * 0.97 + wave * 0.18);

  vec3 col = alb * (0.04 + 0.72 * pow(max(diff, 1e-6), 1.9));
  col += alb * spec * (0.95 + 0.65 * uMid * live);
  col *= 0.30 + 0.70 * prof;

  // Confine ribbons tightly to a subtle central band inside pure black void
  float env = smoothstep(1.35, 0.35, abs(p.y * 0.85 + (wave - 0.5) * 2.6));
  return col * env * 0.72;
}

/* ---------------------------------------------------------
   MODE 3 — LIGHT RAYS (Ch 5 OWN)
   --------------------------------------------------------- */
vec3 sceneRays(vec2 uv) {
  vec2 p = toP(uv, 1.0);
  float live = clamp(uLive, 0.0, 1.0);
  // Monumental brutalist skylight cone anchored slightly right of top center
  vec2 O = vec2(0.36, 1.85);
  vec2 dir = p - O;
  float ang = atan(dir.x, -dir.y);
  float r = length(dir);

  float beams = fbm(vec2(ang * 5.2, 0.0) + SO() + LT(0.28));
  beams = pow(max(clamp(beams * 1.18 - 0.18, 0.0, 1.0), 1e-6), 2.8 + uBass * live);

  float cone = smoothstep(0.95, 0.12, abs(ang));
  float fall = smoothstep(3.2, 0.55, r);
  float glowB = beams * fall * cone;

  vec3 beamCol = mix(uC1, uC2, smoothstep(0.0, 0.85, glowB));
  beamCol = mix(beamCol, uC3, 0.14);
  return beamCol * glowB * (0.92 + 0.35 * uBass * live);
}

vec3 evalMode(int m, vec2 uv) {
  if (m == 1) return sceneGlyphs(uv);
  if (m == 2) return sceneSilk(uv);
  if (m == 3) return sceneRays(uv);
  return sceneReeded(uv);
}

void main() {
  vec3 col;
  if (uBlend <= 0.005 || uModeA == uModeB) {
    col = evalMode(uModeA, vUv);
  } else if (uBlend >= 0.995) {
    col = evalMode(uModeB, vUv);
  } else {
    col = mix(evalMode(uModeA, vUv), evalMode(uModeB, vUv), uBlend);
  }

  // Strong radial #000000 edge vignette + subtle darker left-copy calm zone on widescreen
  float asp = uRes.x / max(uRes.y, 1.0);
  vec2 vc = (vUv - 0.5) * vec2(min(asp, 1.6), 1.0);
  float vig = 1.0 - smoothstep(0.22, 0.86, length(vc));

  // Keep left copy column (desktop) or lower copy zone (portrait) extra quiet
  float copyQuiet = asp >= 1.0
    ? smoothstep(0.10, 0.52, vUv.x)
    : smoothstep(0.20, 0.56, vUv.y);
  float mask = vig * (0.35 + 0.65 * copyQuiet);

  // Calibrated strictly to 6%–14% sRGB luminance over pure #000000 void
  col *= uExposure * mask;

  // Micro IGN dither eliminates 8-bit banding on ultra-dark void gradients
  float dither = (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  col = max(col + dither, vec3(0.0));
  fragColor = vec4(col, 1.0);
}
`;

// Chapter -> Backdrop Mode map (6 chapters 0..5):
// 0 SIGNAL -> Reeded (0), 1 CREATE -> Glyphs (1), 2 STEMS -> Silk (2),
// 3 STUDIO -> Reeded (0), 4 DIRECT -> Glyphs (1), 5 OWN -> Rays (3)
const CHAPTER_MODES = [0, 1, 2, 0, 1, 3] as const;

export class Backdrop {
  public readonly mesh: Mesh;
  private readonly geometry: BufferGeometry;
  private readonly material: ShaderMaterial;
  private phase = 0;

  constructor(isCoarse: boolean) {
    this.geometry = new BufferGeometry();
    const verts = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
    this.geometry.setAttribute('position', new BufferAttribute(verts, 3));

    this.material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: BACKDROP_VERT,
      fragmentShader: BACKDROP_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: false,
      uniforms: {
        uRes: { value: new Vector2(1280, 720) },
        uPhase: { value: 0 },
        uSeed: { value: 7.3 },
        uModeA: { value: 0 },
        uModeB: { value: 0 },
        uBlend: { value: 0 },
        uComplex: { value: isCoarse ? 2.4 : 3.2 },
        uBass: { value: 0 },
        uMid: { value: 0 },
        uHigh: { value: 0 },
        uLive: { value: 0 },
        uExposure: { value: 0.048 },
        uScroll: { value: 0 },
        // Rawchunks tokens converted to linear RGB (#00ff41, #00ccff, #ff00a0, #ffaa00)
        uC1: { value: new Vector3(0.0, 1.0, 0.053) },
        uC2: { value: new Vector3(0.0, 0.604, 1.0) },
        uC3: { value: new Vector3(1.0, 0.0, 0.352) },
        uC4: { value: new Vector3(1.0, 0.402, 0.0) },
      },
    });

    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
  }

  public setSize(width: number, height: number): void {
    (this.material.uniforms.uRes.value as Vector2).set(Math.max(width, 1), Math.max(height, 1));
  }

  public setQuality(octaves: number): void {
    this.material.uniforms.uComplex.value = Math.max(1.5, Math.min(3.5, octaves));
  }

  public update(dt: number, scroll: number, f: Frame): void {
    const u = this.material.uniforms;

    if (!f.reduced) {
      this.phase = (this.phase + dt * 0.045) % 1;
    }

    const rawClamped = Math.max(0, Math.min(5, scroll));
    // Snap cleanly onto exact chapter index within 0.004 so damped approach never stalls on prior mode
    const nearest = Math.round(rawClamped);
    const clamped = Math.abs(rawClamped - nearest) < 0.004 ? nearest : rawClamped;
    const idxA = Math.min(5, Math.floor(clamped));
    const idxB = Math.min(5, idxA + 1);
    const frac = clamped - idxA;
    // Smoothstep crossfade strictly between chapter transitions
    const blend = frac * frac * (3 - 2 * frac);

    u.uPhase.value = this.phase;
    u.uSeed.value = 7.3 + f.trackSeed * 0.37;
    u.uModeA.value = CHAPTER_MODES[idxA];
    u.uModeB.value = CHAPTER_MODES[idxB];
    u.uBlend.value = blend;
    u.uScroll.value = clamped;

    const live = f.telemetry.live;
    u.uLive.value = live;
    u.uBass.value = f.telemetry.bands[1] * live;
    u.uMid.value = f.telemetry.bands[2] * live;
    u.uHigh.value = f.telemetry.bands[3] * live;
    u.uExposure.value = tune.backdropGain;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
