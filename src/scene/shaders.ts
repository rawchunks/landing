/**
 * Production GLSL ES 3.00 shader library & precomputed physical LUT builders
 * for the Rawchunks single-context WebGL2 stage.
 *
 * Attribution & Licenses (100% MIT / Permissive Open Source):
 * - Optical, metallic, liquid, ceramic, deformation, thermal & print math adapted from
 *   glsl-studies — MIT License, Copyright (c) 2026 Gokay Aydogan.
 * - Backdrop idioms adapted from lumenshaders — MIT License, Copyright (c) 2026 Leonxlnx.
 * - Upstream snippets preserved with attribution:
 *   * David Hoskins — "Hash without Sine" (MIT, 2014, Shadertoy 4djSRW)
 *   * Inigo Quilez — SDF primitives / smooth min (MIT, 2013)
 *   * Jorge Jimenez — Interleaved Gradient Noise (SIGGRAPH 2014)
 *   * Wyman, Sloan & Shirley (2013) — Analytic CIE-1931 spectral curves
 *
 * Engineering laws enforced across every shader:
 * - Strict GLSL ES 3.00 (no pow(negative, ...), no large private float arrays).
 * - Zero full-screen SDF raymarching; all micro-patterns bandwidth-limited via fwidth().
 * - Linear HDR output everywhere — post.ts owns ToneMappingMode.AGX + selective Bloom.
 */

import {
  ClampToEdgeWrapping,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
} from 'three';

/* ============================================================================
   CPU-Precomputed Physical LUT Builders (Zero GPU Register Spill)
   ============================================================================ */

function complexMul(ar: number, ai: number, br: number, bi: number): [number, number] {
  return [ar * br - ai * bi, ar * bi + ai * br];
}

function complexDiv(ar: number, ai: number, br: number, bi: number): [number, number] {
  const denom = Math.max(br * br + bi * bi, 1e-12);
  return [(ar * br + ai * bi) / denom, (ai * br - ar * bi) / denom];
}

/**
 * Air -> TiO2(n1, dNm) -> Ti(n2 + i*k2) complex Airy reflectance (metals/04).
 */
function evalAiryTiO2(
  lambdaNm: number,
  dNm: number,
  cosTheta0: number,
  n1: number,
  n2: number,
  k2: number,
): number {
  const sin2Theta0 = Math.max(0, 1 - cosTheta0 * cosTheta0);
  const cosTheta1 = Math.sqrt(Math.max(0.001, 1 - sin2Theta0 / (n1 * n1)));

  const r01s = (cosTheta0 - n1 * cosTheta1) / (cosTheta0 + n1 * cosTheta1);
  const r01p = (n1 * cosTheta0 - cosTheta1) / (n1 * cosTheta0 + cosTheta1);

  const nFilmS = n1 * cosTheta1;
  const nFilmP = n1 / cosTheta1;

  const [r12sr, r12si] = complexDiv(nFilmS - n2, -k2, nFilmS + n2, k2);
  const [r12pr, r12pi] = complexDiv(n2 - nFilmP, k2, n2 + nFilmP, k2);

  const delta = (4 * Math.PI * n1 * dNm * cosTheta1) / lambdaNm;
  const cD = Math.cos(delta);
  const sD = Math.sin(delta);

  const [sEr, sEi] = complexMul(r12sr, r12si, cD, sD);
  const [rsr, rsi] = complexDiv(r01s + sEr, sEi, 1 + r01s * sEr, r01s * sEi);

  const [pEr, pEi] = complexMul(r12pr, r12pi, cD, sD);
  const [rpr, rpi] = complexDiv(r01p + pEr, pEi, 1 + r01p * pEr, r01p * pEi);

  return 0.5 * (rsr * rsr + rsi * rsi + rpr * rpr + rpi * rpi);
}

/**
 * Pre-bakes 6-band physical voltage-anodized TiO2 thin-film interference into a
 * 64x32 RGBA16F DataTexture (u = thickness 15..240nm, v = cosTheta 0.05..1.0).
 * Replaces ~150 ALU/fragment complex Fresnel math with 1 texture fetch (~6 ALU).
 */
export function buildTitaniumLut(): DataTexture {
  const w = 64;
  const h = 32;
  const data = new Uint16Array(w * h * 4);

  const bands: readonly [number, number, number, number, number, number, number][] = [
    [640, 2.34, 2.72, 3.80, 0.58, 0.04, 0.00],
    [595, 2.37, 2.60, 3.58, 0.42, 0.24, 0.00],
    [550, 2.41, 2.48, 3.36, 0.08, 0.46, 0.02],
    [510, 2.45, 2.38, 3.18, -0.08, 0.28, 0.16],
    [475, 2.50, 2.29, 3.04, 0.00, 0.04, 0.46],
    [445, 2.56, 2.22, 2.94, 0.00, -0.06, 0.36],
  ];

  const oneHalf = DataUtils.toHalfFloat(1.0);

  for (let y = 0; y < h; y++) {
    const cosTheta = 0.05 + (y / (h - 1)) * 0.95;
    for (let x = 0; x < w; x++) {
      const dNm = 15 + (x / (w - 1)) * 225;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = 0; k < bands.length; k++) {
        const band = bands[k];
        const refl = evalAiryTiO2(band[0], dNm, cosTheta, band[1], band[2], band[3]);
        r += refl * band[4];
        g += refl * band[5];
        b += refl * band[6];
      }
      const idx = (y * w + x) * 4;
      data[idx] = DataUtils.toHalfFloat(Math.min(0.96, Math.max(0.035, r)));
      data[idx + 1] = DataUtils.toHalfFloat(Math.min(0.96, Math.max(0.035, g)));
      data[idx + 2] = DataUtils.toHalfFloat(Math.min(0.96, Math.max(0.035, b)));
      data[idx + 3] = oneHalf;
    }
  }

  const tex = new DataTexture(data, w, h, RGBAFormat, HalfFloatType);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/* ============================================================================
   Shared GLSL ES 3.00 Primitives (Hoskins Hash, Dither, Aniso GGX, AA Pulse)
   ============================================================================ */

const GLSL_COMMON = /* glsl */ `
const float PI  = 3.14159265359;
const float TAU = 6.28318530718;

float sq(float x) { return x * x; }

// David Hoskins — Hash without Sine (MIT, 2014)
float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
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

float fbm3(vec2 p) {
  float s = 0.0;
  float a = 0.52;
  mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
  s += a * vnoise(p); p = m * p * 2.04 + vec2(11.7, 7.3); a *= 0.5;
  s += a * vnoise(p); p = m * p * 2.04 + vec2(11.7, 7.3); a *= 0.5;
  s += a * vnoise(p);
  return s / 0.91;
}

// Jorge Jimenez — Interleaved Gradient Noise (SIGGRAPH 2014)
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

// Closed-form box-filtered periodic pulse train (materials/19 damascusEtch_box)
float damascusEtch_prim(float x, float a, float b) {
  return floor(x) * (b - a) + clamp(fract(x) - a, 0.0, b - a);
}

float damascusEtch_box(float x, float a, float b, float W) {
  float w = max(W, 1e-4);
  return (damascusEtch_prim(x + 0.5 * w, a, b) - damascusEtch_prim(x - 0.5 * w, a, b)) / w;
}

// Nyquist-safe box pulse converging cleanly to DC duty (electronics/02 aaPulse)
float aaPulse(float phase, float duty, float fw) {
  float f = fract(phase);
  float w = max(fw * 0.75, 1e-4);
  float p = smoothstep(0.0, w, f) * (1.0 - smoothstep(duty, duty + w, f));
  return mix(p, duty, smoothstep(0.35, 1.15, fw));
}

// Anisotropic GGX NDF (metals/01)
float dGgxAniso(float noH, float toH, float boH, float at, float ab) {
  float a2 = at * ab;
  vec3 v = vec3(ab * toH, at * boH, a2 * noH);
  float v2 = dot(v, v);
  float w2 = a2 / max(v2, 1e-6);
  return a2 * w2 * w2 / PI;
}

// Hexagonal grid edge distance (vfx_animated/07)
float hexEdgeDist(vec2 p) {
  const vec2 s = vec2(1.0, 1.7320508);
  const vec2 h = s * 0.5;
  vec2 a = mod(p, s) - h;
  vec2 b = mod(p - h, s) - h;
  vec2 gv = (dot(a, a) < dot(b, b)) ? a : b;
  vec2 ap = abs(gv);
  return 0.5 - max(ap.x, ap.x * 0.5 + ap.y * 0.8660254);
}
`;