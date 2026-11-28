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

/* ============================================================================
   1. DISC — Block 1 Machined Vinyl Platter & Brushed Aluminum Skirt
   Distilled from materials/19 (damascusEtch_box) + sculpt/16 (damSpiral)
   + metals/01 (D_GGX_Aniso) + print/11 (marbling) + electronics/04 (diffraction)
   + wear/08 (touch smudge)
   ============================================================================ */

export const DISC_VERT = /* glsl */ `
out vec3 vLocalPos;
out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vWorldX;
out vec3 vWorldZ;

void main() {
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  mat3 m3 = mat3(modelMatrix);
  vWorldNormal = normalize(m3 * normal);
  vWorldX = m3 * vec3(1.0, 0.0, 0.0);
  vWorldZ = m3 * vec3(0.0, 0.0, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const DISC_FRAG = /* glsl */ `
${GLSL_COMMON}

uniform sampler2D uWaveTex;
uniform float uRadius;
uniform float uAngle;
uniform vec4  uStems;     // (drm, bas, voc, syn)
uniform vec4  uBands;     // (sub, bass, mid, high)
uniform float uCentroid;
uniform float uLive;
uniform float uSeed;
uniform vec2  uTouchUv;
uniform float uTouchAge;
uniform float uAlpha;

in vec3 vLocalPos;
in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vWorldX;
in vec3 vWorldZ;

out vec4 fragColor;

// 3-lobe CIE Gaussian spectral response (electronics/04)
vec3 spectralRGB(float nm) {
  vec3 v = (nm - vec3(606.0, 536.0, 452.0)) / vec3(42.0, 32.0, 26.0);
  float mask = smoothstep(380.0, 415.0, nm) * (1.0 - smoothstep(685.0, 725.0, nm));
  return exp(-0.5 * v * v) * mask;
}

// Track-seeded combed marbling sheen (print/11)
vec3 marbleTint(vec2 p, float seed) {
  float a = seed * 6.13;
  mat2 rm = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 q = rm * p * 1.45;
  q.x += 0.04 * sin(q.y * 6.5 + q.x * 3.0 + seed * 11.0);
  float t = q.x * 5.2 + 0.14 * sin(q.y * 2.8 + seed * 4.3);
  float rake = exp(-5.0 * abs(fract(t + 0.5) - 0.5));
  float dy = q.y - 0.28 * rake;
  float s = dy * 4.2 + 0.38 * fbm3(vec2(q.x * 3.2, dy * 5.2) + seed * 7.1);
  float v = fract(s);
  vec3 cDark = vec3(0.012, 0.014, 0.018);
  vec3 cTintA = mix(vec3(0.01, 0.065, 0.035), vec3(0.01, 0.052, 0.078), hash11(seed * 1.7 + 0.3));
  vec3 cTintB = mix(vec3(0.068, 0.010, 0.048), vec3(0.072, 0.046, 0.008), hash11(seed * 2.9 + 1.1));
  vec3 col = mix(cDark, cTintA, smoothstep(0.18, 0.38, v) * (1.0 - smoothstep(0.45, 0.62, v)));
  col = mix(col, cTintB, smoothstep(0.66, 0.78, v) * (1.0 - smoothstep(0.84, 0.94, v)));
  return col;
}

// Sebaceous fingerprint dislocation whorl (wear/08)
float touchDislocation(vec2 q, vec2 s, vec2 e) {
  vec2 a = q - s;
  vec2 b = q - e;
  return atan(a.y * b.x - a.x * b.y, dot(a, b) + 1e-5);
}

float evalTouchSmudge(vec2 xz, vec2 uvTouch, float age) {
  if (age <= 0.005) return 0.0;
  vec2 q = (xz - uvTouch) * 4.6;
  float boundary = length(q * vec2(1.04, 0.86));
  if (boundary > 1.25) return 0.0;
  float pressure = 1.0 - smoothstep(0.58, 1.04, boundary);
  vec2 v = q - vec2(-0.12, 0.14);
  float field = length(vec2(v.x, max(v.y, 0.0) + 0.15 * min(v.y, 0.0)));
  float phase = field * 64.0 + touchDislocation(q, vec2(-0.38, 0.12), vec2(-0.44, 0.28));
  float fw = clamp(64.0 * fwidth(field), 0.0, 2.8);
  float ridge = mix(smoothstep(-0.2, 0.55, cos(phase)), 0.45, smoothstep(1.6, 2.8, fw));
  return pressure * ridge * age * 0.42;
}

void main() {
  // Normalize local radius relative to outer platter edge via uRadius
  vec2 xz = vLocalPos.xz / max(uRadius, 1e-4);
  float r = length(xz);
  float ang = atan(xz.y, xz.x);

  vec3 N = normalize(vWorldNormal + vec3(1e-6));
  vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-6));

  vec3 localT = (r > 1e-4) ? vec3(-xz.y / r, 0.0, xz.x / r) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(localT.x * vWorldX + localT.z * vWorldZ + vec3(1e-6));
  T = normalize(T - N * dot(T, N) + vec3(1e-6));
  vec3 B = normalize(cross(N, T) + vec3(1e-6));

  // Region masks: center label (<0.34), grooved vinyl (0.34..0.90), brushed aluminum skirt (>0.90)
  float isVinyl = smoothstep(0.325, 0.355, r) * (1.0 - smoothstep(0.895, 0.922, r));
  float isSkirt = smoothstep(0.898, 0.926, r);

  // Zero-moire spiral vinyl grooves: damascusEtch_box on continuous damSpiral coordinate L
  float L = r * 145.0 + ang / TAU;
  vec2 dL = vec2(dFdx(L), dFdy(L));
  float W = sqrt(dot(dL, dL) + 0.0064);
  float grooveRidge = damascusEtch_box(L, 0.08, 0.56, W);
  float grooveSlope = damascusEtch_box(L + 0.22, 0.08, 0.56, W) - grooveRidge;

  // Radial-turned brushed aluminum skirt (metals/01 Gaussian fwidth-damped concentric lathe grooves)
  float dr = max(fwidth(r), 1e-4);
  float w1 = 230.0 * TAU;
  float w2 = 520.0 * TAU;
  float aa1 = exp(-0.5 * sq(dr * w1 * 0.42));
  float aa2 = exp(-0.5 * sq(dr * w2 * 0.42));
  float lathe = (cos(r * w1) * aa1 * 0.65 + cos(r * w2 + 1.37) * aa2 * 0.35);
  float chatter = (vnoise(vec2(r * 165.0, 2.1)) - 0.5) * exp(-0.5 * sq(dr * 165.0 * 1.3));

  // Track-band lead-out dividers between the 4 concentric stem bands
  float trackGap = smoothstep(0.010, 0.002, abs(r - 0.485))
                 + smoothstep(0.010, 0.002, abs(r - 0.620))
                 + smoothstep(0.010, 0.002, abs(r - 0.755));
  trackGap = clamp(trackGap, 0.0, 1.0);

  // Touch oil smudge mask (wear/08)
  float smudge = evalTouchSmudge(xz, uTouchUv, uTouchAge) * isVinyl;

  // Perturb normal across groove flanks / lathe ridges
  float bumpVinyl = grooveSlope * (0.24 - 0.14 * trackGap);
  float bumpSkirt = (lathe * 0.065 + chatter * 0.045);
  vec3 nPert = normalize(N + B * mix(bumpVinyl, bumpSkirt, isSkirt));
  vec3 tPert = normalize(T - nPert * dot(T, nPert) + vec3(1e-6));
  vec3 bPert = normalize(cross(nPert, tPert) + vec3(1e-6));

  float noV = max(dot(nPert, V), 1e-4);
  float fres = pow(max(1.0 - noV, 1e-6), 4.2);

  // Anisotropic roughness (metals/01 + smudge roughness bump)
  float at = mix(0.032 + smudge * 0.18, 0.045, isSkirt);
  float ab = mix(0.22 + smudge * 0.24, 0.38, isSkirt) * (1.0 + 0.15 * chatter);

  // Negative-fill studio lighting (key + acid rim + cyan rim)
  vec3 lKey  = normalize(vec3(0.48, 0.76, 0.44));
  vec3 lAcid = normalize(vec3(-0.78, 0.36, -0.50));
  vec3 lCyan = normalize(vec3(0.76, 0.32, -0.56));

  vec3 hKey  = normalize(lKey + V);
  vec3 hAcid = normalize(lAcid + V);
  vec3 hCyan = normalize(lCyan + V);

  float ndlKey  = max(dot(nPert, lKey), 0.0);
  float ndlAcid = max(dot(nPert, lAcid), 0.0);
  float ndlCyan = max(dot(nPert, lCyan), 0.0);

  float dKey  = dGgxAniso(max(dot(nPert, hKey), 0.0), dot(tPert, hKey), dot(bPert, hKey), at, ab);
  float dAcid = dGgxAniso(max(dot(nPert, hAcid), 0.0), dot(tPert, hAcid), dot(bPert, hAcid), at * 1.4, ab * 1.1);
  float dCyan = dGgxAniso(max(dot(nPert, hCyan), 0.0), dot(tPert, hCyan), dot(bPert, hCyan), at * 1.4, ab * 1.1);

  // Base albedos: marbled pressed black vinyl vs brushed aluminum F0 (0.913, 0.921, 0.925)
  vec3 vinylCol = marbleTint(xz, uSeed) * (0.85 + 0.32 * grooveRidge);
  vec3 skirtCol = vec3(0.22, 0.24, 0.26) * (1.0 + 0.14 * chatter);
  vec3 baseCol = mix(vinylCol, skirtCol, isSkirt);

  vec3 f0 = mix(vec3(0.048), vec3(0.913, 0.921, 0.925), isSkirt);
  vec3 schlick = f0 + (vec3(1.0) - f0) * fres;

  // Negative-fill studio reflection band (crisp black-to-silver contrast)
  vec3 refl = reflect(-V, nPert);
  float negFlag = smoothstep(0.62, 0.88, dot(refl, normalize(vec3(-0.18, 0.34, 0.92))));
  float envMask = 1.0 - 0.72 * negFlag;

  vec3 col = baseCol * (0.26 + 0.74 * ndlKey);
  col += schlick * vec3(0.96, 0.98, 1.0) * dKey * ndlKey * mix(0.26, 0.62, isSkirt) * envMask;
  col += schlick * vec3(0.04, 1.0, 0.28) * dAcid * ndlAcid * 0.24;
  col += schlick * vec3(0.04, 0.80, 1.0) * dCyan * ndlCyan * 0.22;
  col += mix(vec3(0.04, 0.05, 0.065), vec3(0.16, 0.19, 0.22), isSkirt) * fres * envMask;
  col = mix(col, col * 0.82 + vec3(0.05, 0.055, 0.06) * fres, smudge);

  // Radial groove diffraction orders m=1..2 (electronics/04)
  float pitchNm = 1480.0 + 280.0 * uCentroid * uLive;
  float sinTerm = abs(dot(bPert, lKey) + dot(bPert, V));
  vec3 diffSpec = spectralRGB(pitchNm * sinTerm) + 0.45 * spectralRGB(pitchNm * sinTerm * 0.5);
  float bow = 1.0 - abs(dot(tPert, hKey));
  col += diffSpec * isVinyl * (0.10 + 0.22 * sq(bow)) * (0.65 + 0.35 * grooveRidge) * (1.0 + 0.45 * uBands.w * uLive);

  // Subtle etched band divider hairlines
  col += vec3(0.05, 0.065, 0.07) * trackGap * isVinyl;

  // 4 live concentric stem rings + 128-bin uWaveTex trace — STRICTLY 0.0 when uLive == 0.0!
  float live = clamp(uLive, 0.0, 1.0);
  if (live > 0.001 && isVinyl > 0.01) {
    float normR = clamp((r - 0.355) / 0.54, 0.0, 1.0);
    float waveU = fract((ang / TAU) + 0.5);
    float waveVal = (texture(uWaveTex, vec2(waveU, 0.5)).r - 0.5) * 2.0;

    float bVoc = smoothstep(0.355, 0.380, r) * (1.0 - smoothstep(0.460, 0.485, r));
    float bDrm = smoothstep(0.490, 0.515, r) * (1.0 - smoothstep(0.595, 0.620, r));
    float bBas = smoothstep(0.625, 0.650, r) * (1.0 - smoothstep(0.730, 0.755, r));
    float bSyn = smoothstep(0.760, 0.785, r) * (1.0 - smoothstep(0.870, 0.895, r));

    float grooveMod = 0.55 + 0.45 * grooveRidge;
    vec3 stemGlow = vec3(0.0);
    stemGlow += vec3(0.0, 1.28, 1.65) * bVoc * pow(max(uStems.z, 1e-6), 1.2) * 1.25;
    stemGlow += vec3(0.0, 1.70, 0.44) * bDrm * pow(max(uStems.x, 1e-6), 1.2) * 1.35;
    stemGlow += vec3(1.62, 0.0, 1.02) * bBas * pow(max(uStems.y, 1e-6), 1.2) * 1.30;
    stemGlow += vec3(1.58, 1.02, 0.04) * bSyn * pow(max(uStems.w, 1e-6), 1.2) * 1.20;

    // Live 128-bin oscilloscope groove trace sweeping at active mid radius
    float waveDist = abs(normR - (0.50 + waveVal * 0.24));
    float traceLine = smoothstep(0.024, 0.004, waveDist) * abs(waveVal) * 1.8;
    vec3 traceCol = mix(vec3(0.0, 1.55, 0.42), vec3(0.0, 1.15, 1.55), normR);

    col += (stemGlow + traceCol * traceLine) * grooveMod * isVinyl * live;
  }

  // Outer machined rim bevel highlight
  float outerLip = smoothstep(0.982, 0.999, r);
  col += vec3(0.28, 0.34, 0.34) * outerLip;

  col = max(col + (ign(gl_FragCoord.xy) - 0.5) / 255.0, vec3(0.0));
  fragColor = vec4(col, uAlpha);
}
`;