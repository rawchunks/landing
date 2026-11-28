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

/* ============================================================================
   2. BLUEPRINT — Block 2 CREATE: 3D Architectural Song Blueprint Prism
   Machined obsidian/glass structural blocks ([INTRO][VERSE][CHORUS][DROP][OUTRO])
   with fwidth-antialiased hairline edges, live active-section/focus HDR edge scan,
   and harmonic vocal contour shimmer.
   ============================================================================ */

export const BLUEPRINT_VERT = /* glsl */ `
out vec2 vUv;
out vec3 vLocalPos;
out vec3 vWorldPos;
out vec3 vWorldNormal;

void main() {
  vUv = uv;
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const BLUEPRINT_FRAG = /* glsl */ `
${GLSL_COMMON}

uniform float uTime;
uniform float uSection;    // 0..4 structural block index
uniform float uActive;     // [0..1] active playback step or selected layer highlight
uniform float uFocus;      // 0=Songwriter, 1=Lyrics, 2=Voices, 3=Render
uniform float uPulse;      // [0..1] decaying tab-switch scan impulse
uniform vec3  uAccent;     // primary HDR accent (#00ff41 / #00ccff / #ff00a0 / #ffaa00)
uniform float uLive;       // [0..1] honest audio gate
uniform float uEnergy;     // [0..1] live RMS energy
uniform float uAlpha;

in vec2 vUv;
in vec3 vLocalPos;
in vec3 vWorldPos;
in vec3 vWorldNormal;

out vec4 fragColor;

void main() {
  vec3 N = normalize(vWorldNormal + vec3(1e-6));
  vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-6));
  float noV = max(dot(N, V), 1e-4);
  float fres = pow(max(1.0 - noV, 1e-6), 3.4);

  // Machined dark obsidian glass body with razor studio strip reflection (negative-fill)
  vec3 lKey = normalize(vec3(0.45, 0.82, 0.36));
  vec3 lRim = normalize(vec3(-0.78, 0.34, -0.52));
  float ndl = max(dot(N, lKey), 0.0);
  float specKey = pow(max(dot(N, normalize(lKey + V)), 1e-6), 110.0);
  float specRim = pow(max(dot(N, normalize(lRim + V)), 1e-6), 44.0);

  vec3 R = reflect(-V, N);
  float trough = 1.0 - 0.88 * smoothstep(0.18, 0.72, dot(R, normalize(vec3(0.0, 0.08, 1.0))));
  float strip = smoothstep(0.08, 0.012, abs(R.y - 0.58 - 0.18 * R.x));

  // Brushed architectural micro-texture
  float grain = (vnoise(vUv * vec2(84.0, 14.0)) - 0.5) * 0.008;
  vec3 col = vec3(0.009, 0.012, 0.016) * (0.42 + 0.58 * ndl) + grain;
  col += vec3(0.55, 0.65, 0.72) * strip * trough * 0.24;
  col += vec3(0.92, 0.96, 1.0) * specKey * 0.85 * (0.35 + 0.65 * trough);
  col += uAccent * specRim * 0.35;

  // fwidth-antialiased architectural hairline perimeter edges on every face
  float edgeX = min(vUv.x, 1.0 - vUv.x);
  float edgeY = min(vUv.y, 1.0 - vUv.y);
  float edgeD = min(edgeX, edgeY);
  float fwE = max(fwidth(edgeD), 0.004);
  float borderLine = 1.0 - smoothstep(0.016, 0.016 + fwE * 1.6, edgeD);

  // Precision blueprint lyric/bar measurement ticks along vertical axis (aaPulse)
  float barGrid = aaPulse(vUv.y * 8.0, 0.07, max(fwidth(vUv.y * 8.0), 0.01));
  float subTick = aaPulse(vUv.x * 16.0, 0.08, max(fwidth(vUv.x * 16.0), 0.01));
  float tickMask = barGrid * smoothstep(0.18, 0.04, edgeX) + subTick * smoothstep(0.14, 0.03, edgeY) * 0.4;

  // Live active-section & createFocus scan sweep
  float act = clamp(uActive, 0.0, 1.0);
  float pulse = clamp(uPulse, 0.0, 1.0);
  float scanPos = fract(uTime * 0.42 + uSection * 0.19);
  float scanBand = exp(-sq((vUv.y - scanPos) / 0.055)) * (0.25 + 0.95 * act + 1.15 * pulse);

  // Subtle vocal harmonic contour ribbon shimmer (boosted when VOICES focus or live audio)
  float voiceMode = 1.0 - smoothstep(0.0, 0.65, abs(uFocus - 2.0));
  float live = clamp(uLive, 0.0, 1.0);
  float contourY = 0.5 + 0.24 * sin(vUv.x * 12.566 + uTime * 2.2 + uSection * 1.4) * (0.35 + 0.65 * live + 0.45 * voiceMode);
  float contourLine = exp(-sq((vUv.y - contourY) / 0.032)) * (0.14 + 0.72 * voiceMode + 0.55 * uEnergy * live);

  // Focus-shifted accent blend: Songwriter=Acid, Lyrics=Cyan, Voices=Magenta, Render=Amber/Acid
  vec3 cCyan = vec3(0.0, 0.85, 1.0);
  vec3 cMag  = vec3(1.0, 0.0, 0.65);
  vec3 contourCol = mix(cCyan, cMag, voiceMode * 0.65);

  // HDR edge rim + architectural grid + scan beam (> 1.0 blooms selectively under AgX)
  float edgeGain = 0.42 + 1.25 * act + 0.95 * pulse;
  col += uAccent * borderLine * edgeGain;
  col += uAccent * tickMask * (0.16 + 0.34 * act);
  col += uAccent * scanBand * (0.32 + 0.65 * fres);
  col += contourCol * contourLine * (0.45 + 0.55 * act);
  col += uAccent * fres * (0.18 + 0.48 * act + 0.35 * uEnergy * live);

  col = max(col + (ign(gl_FragCoord.xy) - 0.5) / 255.0, vec3(0.0));
  fragColor = vec4(col, uAlpha);
}
`;

/* ============================================================================
   3. STORYBOARD — Block 5 DIRECT: 3D Beat-Locked Video Studio Cinema Plates
   5 angled 16:9 cinema glass frames showing live CORS cover art (unique framing
   crop per shot), rule-of-thirds guides, beat timecode bar, kinetic lyric line,
   and real cut-style visual choreography (0=Hard Cut, 1=Whip Pan, 2=Zoom Punch).
   Strictly WCAG 2.3.1 safe (zero harsh full-frame flashing).
   ============================================================================ */

export const STORYBOARD_VERT = /* glsl */ `
out vec2 vUv;
out vec3 vWorldPos;
out vec3 vWorldNormal;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const STORYBOARD_FRAG = /* glsl */ `
${GLSL_COMMON}

uniform sampler2D uCoverTex;
uniform float uHasCover;
uniform sampler2D uVideoTex;
uniform float uHasVideo;
uniform float uFrameIndex; // 0..4 shot index (distinct cinema crop per plate)
uniform float uActive;     // [0..1] active shot emphasis
uniform int   uCutStyle;   // 0=cut, 1=whip, 2=punch
uniform float uCutPulse;   // [0..1] decaying transition impulse
uniform float uBeatPhase;  // [0..1) bar/beat progress
uniform float uSubKick;    // [0..1] live kick energy
uniform float uLive;       // [0..1] honest audio gate
uniform float uTime;
uniform float uAlpha;

in vec2 vUv;
in vec3 vWorldPos;
in vec3 vWorldNormal;

out vec4 fragColor;

// Exact IEC 61966-2-1 sRGB -> linear decode for WebGL2 HTMLVideoElement VideoTexture
vec3 srgbToLinear(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow(max((c + 0.055) / 1.055, vec3(1e-6)), vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}

vec3 sampleSlate(vec2 uv, float shotIdx, float live, float kick, float t) {
  // Procedural dark cinema slate when track cover art is still loading
  vec2 p = (uv - 0.5) * vec2(1.777, 1.0);
  float r = length(p - vec2((shotIdx - 2.0) * 0.14, 0.0));
  float ring = exp(-sq((r - 0.28 - 0.04 * sin(t + shotIdx)) / 0.012));
  float hexD = hexEdgeDist(uv * vec2(14.0, 8.0) + vec2(shotIdx * 1.7, 0.0));
  float hexL = 1.0 - smoothstep(0.018, 0.032, hexD);
  float waveY = 0.5 + 0.16 * sin(uv.x * 16.0 + shotIdx * 1.3 + t * 2.0) * (0.25 + 0.75 * live);
  float waveL = exp(-sq((uv.y - waveY) / 0.018));

  vec3 col = vec3(0.012, 0.016, 0.022);
  col += vec3(0.015, 0.055, 0.040) * hexL;
  col += vec3(0.0, 0.55, 0.72) * ring * (0.45 + 0.45 * kick * live);
  col += vec3(0.0, 0.95, 0.30) * waveL * (0.35 + 0.65 * live);
  return col;
}

vec3 sampleShot(vec2 uv, float shotIdx, float act, float live, float kick, float t) {
  if (uHasVideo > 0.5) {
    // Active hero plate shows full unobstructed 16:9 music video; flanking plates show
    // distinct subtle framing crops of the live stream for storyboard context
    if (act > 0.5) {
      return srgbToLinear(texture(uVideoTex, clamp(uv, vec2(0.002), vec2(0.998))).rgb);
    }
    float zoom = 0.84;
    vec2 pan = vec2((shotIdx - 2.0) * 0.045, (mod(shotIdx, 2.0) - 0.5) * 0.04);
    vec2 vidUv = clamp((uv - 0.5) * zoom + 0.5 + pan, vec2(0.005), vec2(0.995));
    return srgbToLinear(texture(uVideoTex, vidUv).rgb);
  }
  if (uHasCover > 0.5) {
    // 5 distinct cinema camera crops across the live track cover art
    float zoom = 1.0;
    vec2 pan = vec2(0.0);
    if (shotIdx < 0.5) {
      zoom = 1.00; pan = vec2(0.00, 0.00);
    } else if (shotIdx < 1.5) {
      zoom = 0.78; pan = vec2(-0.07, 0.05);
    } else if (shotIdx < 2.5) {
      zoom = 0.86; pan = vec2(0.04, -0.02);
    } else if (shotIdx < 3.5) {
      zoom = 0.72; pan = vec2(0.08, 0.06);
    } else {
      zoom = 0.92; pan = vec2(0.00, -0.04);
    }
    vec2 covUv = clamp((uv - 0.5) * zoom + 0.5 + pan, vec2(0.01), vec2(0.99));
    return texture(uCoverTex, covUv).rgb;
  }
  return sampleSlate(uv, shotIdx, live, kick, t);
}

void main() {
  vec3 N = normalize(vWorldNormal + vec3(1e-6));
  vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-6));
  float noV = max(dot(N, V), 1e-4);
  float fres = pow(max(1.0 - noV, 1e-6), 3.4);

  float act = clamp(uActive, 0.0, 1.0);
  float live = clamp(uLive, 0.0, 1.0);
  float pulse = clamp(uCutPulse, 0.0, 1.0);
  float kick = clamp(uSubKick, 0.0, 1.0);
  float hasVid = step(0.5, uHasVideo);
  float isHeroVid = hasVid * step(0.5, act);

  vec2 uv = vUv;

  // Cut Style 2 — ZOOM PUNCH: rhythmic centered optical zoom + subtle corner vignette
  float punchEnv = 0.0;
  if (uCutStyle == 2) {
    punchEnv = clamp(pulse * 0.92 + kick * live * 0.42 * act, 0.0, 1.0);
    float scale = 1.0 - 0.13 * punchEnv;
    uv = (uv - 0.5) * scale + 0.5;
  }

  // Sample cinema shot — Cut Style 1 (WHIP PAN) adds directional RGB smear strictly during uCutPulse > 0!
  vec3 shotCol;
  if (uCutStyle == 1 && pulse > 0.002) {
    float whipAmt = clamp(pulse * 0.055, 0.0, 0.055);
    vec3 sL = sampleShot(vec2(clamp(uv.x - whipAmt, 0.0, 1.0), uv.y), uFrameIndex, act, live, kick, uTime);
    vec3 sC = sampleShot(uv, uFrameIndex, act, live, kick, uTime);
    vec3 sR = sampleShot(vec2(clamp(uv.x + whipAmt, 0.0, 1.0), uv.y), uFrameIndex, act, live, kick, uTime);
    shotCol = vec3(sL.r * 0.55 + sC.r * 0.45, sC.g, sR.b * 0.55 + sC.b * 0.45);
  } else {
    shotCol = sampleShot(uv, uFrameIndex, act, live, kick, uTime);
  }

  // Full-fidelity true linear color on active video plate; dimmed 0.42 storyboard framing on flanks (Rule 04)
  float grade = hasVid > 0.5 ? mix(0.42, 1.06, act) : mix(0.30, 0.90, act);
  vec3 col = shotCol * grade;

  // Keep hero video full-frame 16:9 unobstructed; keep subtle cinema matte on cover/flanks
  if (isHeroVid < 0.5) {
    float matteBar = smoothstep(0.075, 0.088, vUv.y) * smoothstep(0.075, 0.088, 1.0 - vUv.y);
    col *= mix(0.22, 1.0, matteBar);
  }
  if (punchEnv > 0.01) {
    float r2 = dot((vUv - 0.5) * 2.0, (vUv - 0.5) * 2.0);
    col *= 1.0 - punchEnv * 0.30 * smoothstep(0.45, 1.38, r2);
  }

  // Razor-thin corner viewfinder L-brackets on active video (leaves center footage 100% pure!)
  vec2 cDist = min(vUv, 1.0 - vUv);
  float fwV = max(fwidth(cDist.x), 0.002);
  float armH = (1.0 - smoothstep(0.003, 0.003 + fwV * 1.4, abs(cDist.y - 0.042)))
             * step(0.032, cDist.x) * step(cDist.x, 0.088);
  float armV = (1.0 - smoothstep(0.003, 0.003 + fwV * 1.4, abs(cDist.x - 0.032)))
             * step(0.042, cDist.y) * step(cDist.y, 0.125);
  float brackets = clamp(armH + armV, 0.0, 1.0);
  col += vec3(0.85, 0.96, 0.92) * brackets * (0.28 + 0.52 * act);

  // Subtle rule-of-thirds ticks on non-video cover/flank plates only
  if (isHeroVid < 0.5) {
    float tX = min(abs(vUv.x - 0.3333), abs(vUv.x - 0.6667));
    float tY = min(abs(vUv.y - 0.3333), abs(vUv.y - 0.6667));
    float fwX = max(fwidth(tX), 0.003);
    float fwY = max(fwidth(tY), 0.003);
    float crossH = (1.0 - smoothstep(0.002, 0.002 + fwY * 1.4, tY)) * smoothstep(0.034, 0.004, tX);
    float crossV = (1.0 - smoothstep(0.002, 0.002 + fwX * 1.4, tX)) * smoothstep(0.052, 0.004, tY);
    col += vec3(0.52, 0.68, 0.62) * clamp(crossH + crossV, 0.0, 1.0) * (0.12 + 0.28 * act);
  }

  // Subtle razor-thin bottom progress bar along lower edge
  float barBand = smoothstep(0.012, 0.003, abs(vUv.y - 0.022));
  float barFill = step(vUv.x, clamp(uBeatPhase, 0.01, 1.0));
  col = mix(col, mix(vec3(0.06, 0.08, 0.09), vec3(0.0, 1.15, 0.34), barFill), barBand * (0.35 + 0.55 * act));

  // Machined cinema plate edge bevel & active cut-style HDR border
  float edgeD = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float fwEdge = max(fwidth(edgeD), 0.003);
  float rimLine = 1.0 - smoothstep(0.010, 0.010 + fwEdge * 1.6, edgeD);

  vec3 cAcid = vec3(0.0, 1.55, 0.40);
  vec3 cCyan = vec3(0.0, 1.20, 1.55);
  vec3 cMag  = vec3(1.50, 0.06, 0.94);
  vec3 rimCol = uCutStyle == 1 ? cCyan : (uCutStyle == 2 ? cMag : cAcid);

  // Hard-cut style flashes crisp frame edge strictly during transition (WCAG 2.3.1 safe)
  float cutEdgeBoost = uCutStyle == 0 ? (0.40 + 1.05 * pulse) : (0.35 + 0.70 * pulse);
  col += rimCol * rimLine * (0.20 + 0.85 * act * cutEdgeBoost);

  // Subtle studio glass sheen (reduced on active video so footage stays crisp & pure)
  vec3 lKey = normalize(vec3(0.42, 0.80, 0.42));
  float spec = pow(max(dot(N, normalize(lKey + V)), 1e-6), 96.0);
  col += vec3(0.72, 0.84, 0.92) * spec * mix(0.22, 0.07, isHeroVid);
  col += rimCol * fres * mix(0.24, 0.10, isHeroVid) * act;

  col = max(col + (ign(gl_FragCoord.xy) - 0.5) / 255.0, vec3(0.0));
  fragColor = vec4(col, uAlpha);
}
`;

/* ============================================================================
   4. STEM — Block 3 Voltage-Anodized Titanium Strata + Watchmaker Perlage + VFD
   Distilled from metals/04 (64x32 TiO2 LUT) + metals/07 (3x3 perlage)
   + electronics/09 (VFD segment intensity pulse)
   ============================================================================ */

export const STEM_VERT = /* glsl */ `
out vec2 vUv;
out vec3 vLocalPos;
out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vWorldX;
out vec3 vWorldZ;

void main() {
  vUv = uv;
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

export const STEM_FRAG = /* glsl */ `
${GLSL_COMMON}

uniform sampler2D uTiLut;
uniform float uVoltage;    // [0..1] base TiO2 voltage index
uniform vec3  uStemColor;  // Brand stem accent (VOC/DRM/BAS/SYN)
uniform float uLevel;      // This stem's real RMS [0..1]
uniform float uMuted;      // 0 = active, 1 = muted
uniform float uHighlight;  // 0..1 hover / solo focus highlight
uniform float uPerlage;    // 0 = brushed titanium ring, 1 = 3x3 perlage hub
uniform float uPhase;
uniform float uLive;
uniform float uAlpha;

in vec2 vUv;
in vec3 vLocalPos;
in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vWorldX;
in vec3 vWorldZ;

out vec4 fragColor;

// 3x3 shingled watchmaker perlage rosette swirl (metals/07, mobile-safe)
vec3 evalPerlage3x3(vec2 uv) {
  float pitch = 0.24;
  float dx = pitch;
  float dy = pitch * 0.72;
  float rad = pitch * 0.76;
  float fw = max(length(fwidth(uv)), 0.0008);
  float aa = max(fw * 1.35, 0.001);

  int baseY = int(floor(uv.y / dy));
  vec2 winTan = vec2(1.0, 0.0);
  float slope = 0.0;

  for (int iy = -1; iy <= 1; iy++) {
    int gy = baseY + iy;
    float shift = (mod(float(gy), 2.0) > 0.5) ? (0.5 * dx) : 0.0;
    int baseX = int(floor((uv.x - shift) / dx));
    for (int ix = -1; ix <= 1; ix++) {
      int gx = baseX + ix;
      vec2 gid = vec2(float(gx), float(gy));
      vec2 rnd = hash22(gid + vec2(17.3, 41.7));
      vec2 c = vec2((float(gx) + 0.5) * dx + shift, (float(gy) + 0.5) * dy);
      vec2 rel = uv - c;
      float d = length(rel);
      if (d < rad + aa) {
        float cov = 1.0 - smoothstep(rad - aa, rad + aa, d);
        vec2 rDir = (d > 1e-5) ? (rel / d) : vec2(1.0, 0.0);
        vec2 tDir = vec2(-rDir.y, rDir.x);
        float rNorm = d / rad;
        float cyc = (fw / rad) * 16.0;
        float fade = 1.0 - smoothstep(0.28, 0.92, cyc);
        float g = cos(rNorm * 16.0 * TAU + rnd.x * TAU) * fade;
        winTan = normalize(mix(winTan, tDir, cov));
        slope = mix(slope, g, cov);
      }
    }
  }
  return vec3(winTan, slope);
}

void main() {
  vec3 N = normalize(vWorldNormal + vec3(1e-6));
  vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-6));
  float noV = max(dot(N, V), 1e-4);
  float fres = pow(max(1.0 - noV, 1e-6), 3.4);

  vec2 xz = vLocalPos.xz;
  float r = length(xz);
  float ang = atan(xz.y, xz.x);

  // Circumferential tangent or 3x3 watchmaker perlage tangent on hub
  vec3 localT = (r > 1e-4) ? vec3(-xz.y / r, 0.0, xz.x / r) : vec3(1.0, 0.0, 0.0);
  float microBump = 0.0;
  if (uPerlage > 0.01) {
    vec3 perl = evalPerlage3x3(xz * 1.45);
    vec3 perlT = vec3(perl.x, 0.0, perl.y);
    localT = normalize(mix(localT, perlT, uPerlage));
    microBump = perl.z * 0.09 * uPerlage;
  } else {
    float fw = max(fwidth(r), 1e-4);
    microBump = cos(r * 190.0) * exp(-0.5 * sq(fw * 190.0 * 0.42)) * 0.05;
  }

  vec3 T = normalize(localT.x * vWorldX + localT.z * vWorldZ + vec3(1e-6));
  T = normalize(T - N * dot(T, N) + vec3(1e-6));
  vec3 B = normalize(cross(N, T) + vec3(1e-6));
  vec3 nPert = normalize(N + B * microBump);

  // 1-fetch 64x32 TiO2 thin-film interference LUT (metals/04)
  float live = clamp(uLive, 0.0, 1.0);
  float activeMask = 1.0 - clamp(uMuted, 0.0, 1.0);
  float voltU = clamp(uVoltage + 0.14 * uLevel * live * activeMask, 0.02, 0.98);
  vec3 tiF0 = texture(uTiLut, vec2(voltU, noV)).rgb;
  // Blend physical titanium interference with subtle stem tint; desaturate when muted
  vec3 tintF0 = mix(tiF0, mix(tiF0, uStemColor * 0.85 + 0.15, 0.42), activeMask);
  float grayF0 = dot(tintF0, vec3(0.299, 0.587, 0.114));
  vec3 f0 = mix(vec3(grayF0 * 0.45), tintF0, 0.25 + 0.75 * activeMask);

  vec3 lKey = normalize(vec3(0.45, 0.78, 0.44));
  vec3 lRim = normalize(vec3(-0.76, 0.36, -0.52));
  vec3 hKey = normalize(lKey + V);
  vec3 hRim = normalize(lRim + V);
  float ndlKey = max(dot(nPert, lKey), 0.0);
  float ndlRim = max(dot(nPert, lRim), 0.0);

  float at = mix(0.06, 0.14, uMuted);
  float ab = mix(0.28, 0.42, uMuted);
  float dKey = dGgxAniso(max(dot(nPert, hKey), 0.0), dot(T, hKey), dot(B, hKey), at, ab);
  float dRim = dGgxAniso(max(dot(nPert, hRim), 0.0), dot(T, hRim), dot(B, hRim), at * 1.4, ab * 1.2);

  vec3 schlick = f0 + (vec3(1.0) - f0) * fres;
  vec3 baseDark = vec3(0.018, 0.021, 0.026) * (0.4 + 0.6 * activeMask);

  vec3 col = baseDark * (0.30 + 0.70 * ndlKey);
  col += schlick * vec3(0.95, 0.98, 1.0) * dKey * ndlKey * 0.48;
  col += schlick * mix(vec3(0.55, 0.65, 0.72), uStemColor, activeMask) * dRim * ndlRim * 0.42;
  col += mix(vec3(0.06), uStemColor, 0.35 + 0.65 * activeMask) * fres * (0.28 + 0.52 * uHighlight);

  // Compact VFD perimeter segment ticks (electronics/09) — strictly dark when muted or idle
  float segPhase = (ang / TAU + 0.5) * 48.0;
  float fwSeg = max(fwidth(segPhase), 0.01);
  float tick = aaPulse(segPhase, 0.44, fwSeg);
  float bandY = smoothstep(0.45, 0.92, abs(N.x) + abs(N.z));
  float vfdWave = 0.45 + 0.55 * sin(ang * 4.0 - uPhase * TAU * 2.0);
  float vfdGate = activeMask * (uLevel * live * 1.45 + uHighlight * 0.65);
  col += uStemColor * tick * bandY * vfdWave * vfdGate * (1.0 - uPerlage);

  col = max(col + (ign(gl_FragCoord.xy) - 0.5) / 255.0, vec3(0.0));
  fragColor = vec4(col, uAlpha);
}
`;

/* ============================================================================
   5. LASER — Block 3 Single-Plane Scanning Laser Sheet (volumes/16, 0 raymarch)
   ============================================================================ */

export const LASER_VERT = /* glsl */ `
out vec2 vUv;
out vec3 vLocalPos;

void main() {
  vUv = uv;
  vLocalPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const LASER_FRAG = /* glsl */ `
${GLSL_COMMON}

uniform float uTime;
uniform vec4  uStems;     // (drm, bas, voc, syn)
uniform float uLive;
uniform float uScanY;
uniform vec3  uColor;
uniform float uAlpha;

in vec2 vUv;
in vec3 vLocalPos;

out vec4 fragColor;

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  // Kelvin-Helmholtz shear eddy roll (volumes/16) — single planar evaluation, 0 raymarch!
  float y = p.y + 0.10 - 0.16 * sin(3.9 * p.x + 0.24 * uTime);
  float x = p.x + 0.18 * sin(5.6 * y + 0.45 * uTime);
  vec2 eddy = vec2(x - 0.20, y + 0.02);
  float turn = 3.4 * exp(-4.2 * dot(eddy, eddy));
  float ct = cos(turn);
  float st = sin(turn);
  eddy = vec2(eddy.x * ct - eddy.y * st, eddy.x * st + eddy.y * ct);
  x = eddy.x + 0.20;
  y = eddy.y - 0.02;

  float ripple = 0.18 * sin(4.2 * x + 0.35 * uTime) + 0.08 * sin(7.0 * x - 3.0 * y);
  float layer = exp(-sq((y - ripple) / 0.18));
  float billow = 0.55 + 0.45 * fbm3(vec2(x, y) * 3.2 + vec2(uTime * 0.15, -uTime * 0.08));

  // Razor horizontal scan slit moving smoothly with uScanY
  float slit = exp(-sq((p.y - uScanY) / 0.11));
  float coreLine = exp(-sq((p.y - uScanY) / 0.016));
  float radialFade = (1.0 - smoothstep(0.62, 1.0, length(p)));

  float energy = 0.35 + 0.65 * clamp((uStems.x + uStems.y + uStems.z + uStems.w) * 0.45 * uLive, 0.0, 1.0);
  float intensity = (layer * billow * slit * 0.85 + coreLine * 1.45) * radialFade * energy;

  vec3 col = uColor * intensity * 1.35 + vec3(0.45, 1.0, 0.65) * coreLine * radialFade * 0.55;
  float alpha = clamp(intensity * uAlpha, 0.0, 0.92);
  if (alpha <= 0.002) discard;
  fragColor = vec4(col, alpha);
}
`;

/* ============================================================================
   6. BAR — Block 4 64 Instanced Fluted Dichroic Waveform Monoliths
   Distilled from ceramics/08 (energy-conserving airyDichroic R + T == 1)
   + optics/06 (sinc-AA photoelastic kick stress fringes)
   ============================================================================ */

export const BAR_VERT = /* glsl */ `
uniform float uTime;
uniform float uSubKick;
uniform float uLive;
uniform vec4  uPadPulse;

out vec3 vLocalPos;
out vec3 vWorldPos;
out vec3 vWorldNormal;
out float vBarNorm;
out vec3 vInstColor;

void main() {
  vLocalPos = position;
  vBarNorm = (float(gl_InstanceID) + 0.5) / 64.0;

  // Subtle vertical fluting relief along cylinder/prism sides (interfaces/04)
  vec3 pos = position;
  float ang = atan(pos.z, pos.x);
  float flute = 1.0 + 0.055 * cos(ang * 10.0);
  pos.xz *= flute;

  #ifdef USE_INSTANCING
    mat4 instMat = instanceMatrix;
    vec4 wp = modelMatrix * instMat * vec4(pos, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * mat3(instMat) * normal);
  #else
    vec4 wp = modelMatrix * vec4(pos, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
  #endif

  #ifdef USE_INSTANCING_COLOR
    vInstColor = instanceColor;
  #else
    vInstColor = vec3(1.0);
  #endif

  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const BAR_FRAG = /* glsl */ `
${GLSL_COMMON}

uniform float uTime;
uniform float uPlayhead;
uniform float uLoopStart;
uniform float uLoopEnd;
uniform float uLoopActive;
uniform float uSubKick;
uniform float uCentroid;
uniform float uLive;
uniform float uCutoff;
uniform float uDrive;
uniform float uHoverBar;
uniform vec4  uPadPulse;
uniform float uAlpha;

in vec3 vLocalPos;
in vec3 vWorldPos;
in vec3 vWorldNormal;
in float vBarNorm;
in vec3 vInstColor;

out vec4 fragColor;

// Energy-conserving 6-band stopband dichroic interference: reflRGB + transRGB == 1 (ceramics/08)
float stopbandR(float opd, float lambda) {
  float s = sin(PI * opd / lambda);
  float s2 = s * s;
  return s2 * s2;
}

void airyDichroic(float cosThetaGlass, float thicknessNm, out vec3 reflRGB, out vec3 transRGB) {
  const float IOR_GLASS = 1.52;
  const float IOR_FILM  = 2.28;
  float cG = clamp(abs(cosThetaGlass), 0.05, 1.0);
  float sinG2 = max(0.0, 1.0 - cG * cG);
  float ratio = IOR_GLASS / IOR_FILM;
  float cosFilm = sqrt(max(1e-4, 1.0 - ratio * ratio * sinG2));
  float opd = 2.0 * IOR_FILM * thicknessNm * cosFilm;

  float r0 = stopbandR(opd, 650.0);
  float r1 = stopbandR(opd, 600.0);
  float r2 = stopbandR(opd, 555.0);
  float r3 = stopbandR(opd, 515.0);
  float r4 = stopbandR(opd, 475.0);
  float r5 = stopbandR(opd, 435.0);

  float R = 0.56 * r0 + 0.44 * r1;
  float G = 0.20 * r1 + 0.50 * r2 + 0.30 * r3;
  float B = 0.12 * r3 + 0.46 * r4 + 0.42 * r5;

  reflRGB  = clamp(vec3(R, G, B), 0.0, 1.0);
  transRGB = clamp(vec3(1.0) - reflRGB, 0.0, 1.0);
}

// Analytical crossed-polarizer sinc-AA stress fringes (optics/06)
vec2 stressTensor(vec2 v) {
  float r = dot(v, v) + 0.004;
  return abs(v.x) * vec2(v.x * v.x - v.y * v.y, 2.0 * v.x * v.y) / (r * r);
}

vec3 evalStressFringe(vec2 q, float load) {
  if (load <= 0.01) return vec3(0.0);
  vec2 sAxis = stressTensor(q - vec2(1.0, 0.0)) + stressTensor(q + vec2(1.0, 0.0));
  vec3 ret = length(sAxis) * (2.6 * load) * vec3(0.85, 1.0, 1.145);
  vec3 bw = max(fwidth(ret), vec3(1e-4));
  vec3 intensity = 0.5 - 0.5 * cos(2.0 * ret) * sin(bw) / bw;
  float orient = sq(sin(atan(sAxis.y, sAxis.x) - 1.02));
  return intensity * orient * load * 0.72;
}

void main() {
  vec3 N = normalize(vWorldNormal + vec3(1e-6));
  vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-6));
  float noV = max(dot(N, V), 1e-4);
  float fres = pow(max(1.0 - noV, 1e-6), 3.2);

  // Per-bar dichroic film thickness shifted by bar position, tone filter cutoff, and spectral centroid
  float live = clamp(uLive, 0.0, 1.0);
  float thickNm = 235.0 + vBarNorm * 140.0 + uCutoff * 95.0 + uCentroid * live * 65.0;
  vec3 reflRGB;
  vec3 transRGB;
  airyDichroic(noV, thickNm, reflRGB, transRGB);

  vec3 lKey = normalize(vec3(0.45, 0.82, 0.36));
  vec3 lRim = normalize(vec3(-0.78, 0.32, -0.54));
  float ndl = max(dot(N, lKey), 0.0);
  float specKey = pow(max(dot(N, normalize(lKey + V)), 1e-6), 72.0);
  float specRim = pow(max(dot(N, normalize(lRim + V)), 1e-6), 38.0);

  // Jewel-grade dichroic obsidian crystal body (R + T == 1 energy conserving)
  vec3 bodyCol = mix(transRGB * 0.24, reflRGB * 0.95, fres);
  vec3 col = bodyCol * (0.42 + 0.72 * ndl) * vInstColor;
  col += mix(vec3(0.88, 0.94, 1.0), reflRGB, 0.74) * specKey * 1.85;
  col += mix(vec3(0.0, 0.92, 1.0), reflRGB, 0.45) * (specRim * 0.65 + fres * 0.55);

  // Photoelastic stress fringes pulsing on kick / pad strikes (optics/06)
  float padEnergy = max(max(uPadPulse.x, uPadPulse.y), max(uPadPulse.z, uPadPulse.w));
  float stressLoad = clamp(uSubKick * live * 0.85 + padEnergy * 0.95 + uDrive * 0.35, 0.0, 1.2);
  col += evalStressFringe(vLocalPos.xy * 1.6, stressLoad) * (0.35 + 0.65 * fres);

  // Playhead HDR sweep, loop range tint, and direct hover highlight
  float dPlay = abs(vBarNorm - uPlayhead);
  float playGlow = smoothstep(0.028, 0.004, dPlay) * (0.45 + 1.15 * live);
  float barIdx = floor(vBarNorm * 64.0);
  float isHover = (uHoverBar >= 0.0 && abs(barIdx - uHoverBar) < 0.5) ? 1.0 : 0.0;

  float inLoop = 0.0;
  if (uLoopActive > 0.5) {
    float lo = min(uLoopStart, uLoopEnd);
    float hi = max(uLoopStart, uLoopEnd);
    inLoop = step(lo, vBarNorm) * step(vBarNorm, hi);
    // Dim outside-loop bars subtly so the active chop pops unmistakably
    col *= mix(0.42, 1.15, inLoop);
  }

  // Selective HDR emissives (> 1.0 crosses post.ts Bloom threshold cleanly!)
  vec3 cAcid = vec3(0.0, 1.85, 0.48);
  vec3 cCyan = vec3(0.0, 1.35, 1.75);
  vec3 cHot  = vec3(1.80, 0.05, 1.10);

  col += mix(cAcid, cHot, uDrive * 0.65) * playGlow;
  col += cCyan * inLoop * (0.22 + 0.45 * fres);
  col += cCyan * isHover * (0.85 + 0.65 * fres);
  col += mix(cAcid, cHot, uPadPulse.y + uPadPulse.w) * padEnergy * fres * 0.75;

  col = max(col + (ign(gl_FragCoord.xy) - 0.5) / 255.0, vec3(0.0));
  fragColor = vec4(col, uAlpha);
}
`;

/* ============================================================================
   7. BENCH — Block 4 Optical Floor + Hex Conduit + 64 Ticks + GPU Caustics
   Distilled from vfx_animated/07 + electronics/02 + interfaces/receiver
   ============================================================================ */

export const BENCH_VERT = /* glsl */ `
out vec2 vUv;
out vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const BENCH_FRAG = /* glsl */ `
${GLSL_COMMON}

uniform sampler2D uCausticTex;
uniform float uTime;
uniform float uPlayhead;
uniform float uLoopStart;
uniform float uLoopEnd;
uniform float uLoopActive;
uniform float uSubKick;
uniform float uTransient;
uniform float uLive;
uniform float uDrive;
uniform float uHoverRatio;
uniform vec4  uPadPulse;
uniform float uAlpha;

in vec2 vUv;
in vec3 vWorldPos;

out vec4 fragColor;

void main() {
  // Full-deck brushed obsidian coverage over benchSlab (eliminates mid-grey PMREM bleed!)
  // Crisp chamfer border feather strictly on outermost 3% edge
  float edgeX = min(vUv.x, 1.0 - vUv.x);
  float edgeY = min(vUv.y, 1.0 - vUv.y);
  float edgeFade = smoothstep(0.0, 0.025, min(edgeX, edgeY));
  if (edgeFade <= 0.002) discard;

  // Deep brushed anodized obsidian carbon base (~0.012-0.028 linear) fusing with #000000 void
  float brush = (vnoise(vec2(vUv.x * 140.0, vUv.y * 8.0)) - 0.5) * 0.006;
  float centerVig = 1.0 - smoothstep(0.35, 1.15, length((vUv - 0.5) * vec2(1.4, 1.9)));
  vec3 col = vec3(0.006, 0.008, 0.011) + vec3(0.010, 0.013, 0.016) * centerVig + brush;

  // Crisp fwidth-AA anodized hex conduit grid (vfx_animated/07)
  float hexD = hexEdgeDist(vUv * vec2(22.0, 11.0));
  float fwH = max(fwidth(hexD), 0.002);
  float hexLine = 1.0 - smoothstep(0.018, 0.018 + fwH * 1.4, hexD);
  col += vec3(0.014, 0.085, 0.048) * hexLine * (0.45 + 0.55 * centerVig);

  // Subtle machined hairline border around the optical bench deck
  float rimBorder = (1.0 - smoothstep(0.006, 0.018, min(edgeX, edgeY))) * edgeFade;
  col += vec3(0.04, 0.14, 0.09) * rimBorder;

  // 64-bar precision ruler ticks along bench centerline (electronics/02 aaPulse)
  float tickPhase = vUv.x * 64.0;
  float fwT = max(fwidth(tickPhase), 0.01);
  float tick = aaPulse(tickPhase, 0.16, fwT);
  float majorTick = aaPulse(vUv.x * 8.0, 0.08, max(fwidth(vUv.x * 8.0), 0.01));
  float rulerBand = smoothstep(0.06, 0.02, abs(abs(vUv.y - 0.5) - 0.24));
  col += vec3(0.05, 0.28, 0.14) * tick * rulerBand;
  col += vec3(0.08, 0.52, 0.26) * majorTick * rulerBand;

  // VFD Cyan active loop zone illumination
  if (uLoopActive > 0.5) {
    float lo = min(uLoopStart, uLoopEnd);
    float hi = max(uLoopStart, uLoopEnd);
    float inZone = step(lo, vUv.x) * step(vUv.x, hi) * smoothstep(0.32, 0.20, abs(vUv.y - 0.5));
    float boundEdge = smoothstep(0.010, 0.002, abs(vUv.x - lo)) + smoothstep(0.010, 0.002, abs(vUv.x - hi));
    col += vec3(0.0, 0.18, 0.26) * inZone;
    col += vec3(0.0, 1.30, 1.65) * boundEdge * smoothstep(0.34, 0.12, abs(vUv.y - 0.5));
  }

  // Hover ratio vertical hairline
  if (uHoverRatio >= 0.0) {
    float hov = smoothstep(0.008, 0.001, abs(vUv.x - uHoverRatio)) * smoothstep(0.35, 0.15, abs(vUv.y - 0.5));
    col += vec3(0.0, 0.65, 0.85) * hov;
  }

  // Playhead laser line + expanding EMP shockwave on kick/pads
  float live = clamp(uLive, 0.0, 1.0);
  float dPlay = abs(vUv.x - uPlayhead);
  float playBeam = exp(-sq(dPlay / 0.010)) * smoothstep(0.38, 0.10, abs(vUv.y - 0.5));
  col += mix(vec3(0.0, 1.50, 0.42), vec3(1.65, 0.18, 0.92), uDrive * 0.6) * playBeam * (0.50 + 1.05 * live);

  float padMax = max(max(uPadPulse.x, uPadPulse.y), max(uPadPulse.z, uPadPulse.w));
  float empR = length((vUv - vec2(uPlayhead, 0.5)) * vec2(1.8, 1.0));
  float waveFront = fract(uTime * 1.4);
  float empRing = exp(-sq((empR - waveFront * 0.85) / 0.045)) * (1.0 - waveFront);
  col += vec3(0.0, 1.05, 0.42) * empRing * (uSubKick * live * 0.85 + padMax * 1.15) * (0.4 + 0.6 * hexLine);

  // Sample real dynamic RGB GPU floor caustics (256x256 RGBA16F splat buffer!)
  vec3 caustic = texture(uCausticTex, vUv).rgb;
  col += caustic * (1.15 + 0.95 * live + 0.85 * padMax);

  col = max(col + (ign(gl_FragCoord.xy) - 0.5) / 255.0, vec3(0.0));
  fragColor = vec4(col, edgeFade * uAlpha);
}
`;

/* ============================================================================
   8. CAUSTIC — Block 4 GPU GL_POINTS Stratified RGB Photon Splat (< 0.5 ms)
   Distilled directly from interfaces/examples/receiver.{vert,frag}.glsl
   ============================================================================ */

export const CAUSTIC_VERT = /* glsl */ `
uniform int       uGrid;       // N (64 mobile / 128 desktop)
uniform float     uMapSize;    // 256.0
uniform sampler2D uPeaksTex;   // 64x1 RedFormat UnsignedByteType bar heights
uniform float     uPlayhead;
uniform float     uSubKick;
uniform float     uCentroid;
uniform float     uLive;
uniform vec4      uPadPulse;
uniform float     uTime;

out vec3 vPacket;

void main() {
  int grid = max(uGrid, 1);
  int ix = gl_VertexID % grid;
  int iy = gl_VertexID / grid;

  // Stratified photon grid over bar footprint u,v in [0, 1]
  vec2 uv = (vec2(float(ix), float(iy)) + 0.5) / float(grid);

  // Stratified 3-band dispersive RGB wavelength selection (1 draw call for RGB caustics!)
  int band = (ix + 2 * iy) % 3;
  vec3 energy = vec3(0.0);
  float ior = 1.522;
  if (band == 0) {
    energy = vec3(2.8, 0.35, 0.65); // Hot Magenta-Red dispersion
    ior = 1.510;
  } else if (band == 1) {
    energy = vec3(0.15, 3.0, 0.85); // Acid Green dispersion
    ior = 1.522;
  } else {
    energy = vec3(0.10, 1.65, 2.9); // VFD Cyan dispersion
    ior = 1.541;
  }

  // Sample bar height & finite gradient from 64x1 peaks texture
  float hC = texture(uPeaksTex, vec2(uv.x, 0.5)).r;
  float hR = texture(uPeaksTex, vec2(min(uv.x + 1.0 / 64.0, 1.0), 0.5)).r;
  float hL = texture(uPeaksTex, vec2(max(uv.x - 1.0 / 64.0, 0.0), 0.5)).r;
  float dhDx = (hR - hL) * 24.0;

  // 10-flute prism lens slope along bar circumference + live kick/pad ripple
  float barLocal = fract(uv.x * 64.0) - 0.5;
  float fluteSlopeX = sin(barLocal * 31.4159) * 0.42;
  float padEnergy = max(max(uPadPulse.x, uPadPulse.y), max(uPadPulse.z, uPadPulse.w));
  float live = clamp(uLive, 0.0, 1.0);
  float dynRipple = sin(uv.x * 38.0 - uTime * 4.2) * (0.08 + 0.24 * uSubKick * live + 0.30 * padEnergy);
  float slopeY = (uv.y - 0.5) * 1.45 + dynRipple;

  // Analytic 2-surface refraction onto floor plane (zero SDF raymarching!)
  vec3 N = normalize(vec3(-(dhDx * 0.08 + fluteSlopeX), 1.0, -slopeY * 0.65));
  vec3 lightDir = normalize(vec3(0.18, -1.0, 0.14));
  vec3 refr = refract(lightDir, N, 1.0 / ior);

  float barH = 0.16 + hC * (0.72 + 0.25 * live + 0.22 * padEnergy);
  vec2 landUv = uv + (refr.xz / min(refr.y, -0.15)) * (barH * 0.18);

  // Boost photon density cleanly near active playhead & higher peaks
  float dPlay = (uv.x - uPlayhead) / 0.055;
  float playBoost = 1.0 + exp(-(dPlay * dPlay)) * (1.45 + 1.65 * live);
  float peakGate = 0.38 + 0.95 * hC;
  float gridRatio = uMapSize / float(grid);
  float normScale = gridRatio * gridRatio * 0.028;

  gl_PointSize = 5.5;
  gl_Position = vec4(landUv * 2.0 - 1.0, 0.0, 1.0);
  vPacket = energy * normScale * playBoost * peakGate * (0.85 + 0.55 * uCentroid * live);
}
`;

export const CAUSTIC_FRAG = /* glsl */ `
in vec3 vPacket;
out vec4 fragColor;

void main() {
  vec2 q = 2.0 * gl_PointCoord - 1.0;
  float w = max(0.0, 1.0 - dot(q, q));
  // Normalized C1 quadratic splat kernel (interfaces/examples/receiver.frag.glsl)
  fragColor = vec4(vPacket * (5.2 / (3.14159265 * 6.25)) * w * w, 0.0);
}
`;

/* ============================================================================
   9. SLEEVE — Block 5 Exact 1-DOF Rigid-Foldable Miura-Ori Origami Sleeve
   Distilled from deformation/10 (closed-form Miura kinematics, 0 KB VAT!)
   + optics/02 (tilt-reactive lenticular cover) + print/04 (letterpress crispness)
   ============================================================================ */

export const SLEEVE_VERT = /* glsl */ `
uniform float uOpen;       // [0..1] dihedral unfold parameter
uniform float uBass;       // gentle bass breathing when live
uniform float uLive;
uniform vec2  uGrid;       // (nx, nz) matching PlaneGeometry segments
uniform vec2  uFacet;      // (facetA, facetB) scale in world units

out vec2 vSheetUv;
out vec3 vWorldPos;
out vec2 vFacetUv;
out float vFoldEdge;

void main() {
  // Exact 1-DOF Miura-ori rigid-foldable kinematics (deformation/10)
  const float GAMMA = 1.18682389; // 68 deg acute parallelogram angle
  float u = clamp(uOpen + 0.025 * uBass * uLive, 0.0, 1.0);
  float theta = mix(1.32, 0.14, u);

  float sg = sin(GAMMA);
  float cg = cos(GAMMA);
  float st = sin(theta);
  float ct = cos(theta);

  float sinEta = st * sg;
  float cosEta = sqrt(max(1.0 - sinEta * sinEta, 1e-6));

  float a = uFacet.x;
  float b = uFacet.y;
  float Lx = b * cosEta;
  float H  = b * sinEta;
  float V  = a * cg / cosEta;
  float Lz = a * ct * sg / cosEta;

  float nx = max(uGrid.x, 1.0);
  float nz = max(uGrid.y, 1.0);
  float halfWx = 0.5 * (nx * Lx + V);
  float halfWz = 0.5 * (nz * Lz);

  float fi = floor(uv.x * nx + 0.5);
  float fj = floor(uv.y * nz + 0.5);
  float iMod = mod(fi, 2.0);
  float jMod = mod(fj, 2.0);

  // Oriented upright in XY plane facing +Z with Z fold depth
  vec3 pos = vec3(
    fi * Lx + jMod * V - halfWx,
    fj * Lz - halfWz,
    (iMod - 0.5) * H
  );

  vSheetUv = uv;
  vFacetUv = uv * vec2(nx, nz);
  vFoldEdge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const SLEEVE_FRAG = /* glsl */ `
${GLSL_COMMON}

uniform sampler2D uCoverTex;
uniform float uHasCover;
uniform vec2  uTilt;       // pointer/gyro tilt driving optics/02 lenticular shift
uniform float uOpen;
uniform float uLive;
uniform float uAlpha;

in vec2 vSheetUv;
in vec3 vWorldPos;
in vec2 vFacetUv;
in float vFoldEdge;

out vec4 fragColor;

void main() {
  // Exact flat origami facet normal via screen-space derivatives (zero crease blur!)
  vec3 N = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)) + vec3(1e-6));
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-6));

  float noV = max(dot(N, V), 1e-4);
  float fres = pow(max(1.0 - noV, 1e-6), 3.0);

  // Crisp scored origami mountain/valley crease lines
  vec2 fCell = fract(vFacetUv);
  float creaseDist = min(min(fCell.x, 1.0 - fCell.x), min(fCell.y, 1.0 - fCell.y));
  float fwC = max(fwidth(creaseDist), 0.004);
  float creaseLine = 1.0 - smoothstep(0.012, 0.012 + fwC * 1.6, creaseDist);

  // Tilt-reactive lenticular cylindrical lens selector (optics/02)
  const float pitch = 0.014;
  float lane = fract(vSheetUv.x / pitch) - 0.5;
  vec3 lensN = normalize(vec3(lane * 0.95, 0.0, sqrt(max(1.0 - sq(lane * 0.95), 0.05))));
  float viewShift = dot(V.xy + uTilt * 0.42, vec2(1.0, 0.25));
  float phase = (vSheetUv.x / pitch) + viewShift * 1.35;
  float fwLens = max(fwidth(phase), 0.05);
  float choose = mix(smoothstep(-0.22, 0.22, sin(TAU * phase)), 0.5, smoothstep(0.35, 1.1, fwLens));

  // View A: live pressed sleeve cover art (or cohesive dark anodized carbon sleeve)
  vec3 coverCol = vec3(0.015, 0.019, 0.024);
  if (uHasCover > 0.5) {
    vec2 covUv = clamp(vSheetUv + uTilt * 0.018, vec2(0.01), vec2(0.99));
    coverCol = texture(uCoverTex, covUv).rgb * 0.42;
  }

  // View B: acid-green / cyan schematic blueprint revealed on tilt!
  float hexD = hexEdgeDist(vSheetUv * 12.0);
  float bpLine = 1.0 - smoothstep(0.02, 0.02 + max(fwidth(hexD), 0.004) * 1.5, hexD);
  vec3 blueprintCol = vec3(0.008, 0.016, 0.014) + vec3(0.0, 0.58, 0.20) * bpLine * 0.48;

  // Blend cover art & blueprint smoothly via lenticular tilt angle
  float tiltMag = clamp(length(uTilt) * 1.15, 0.0, 1.0);
  vec3 faceAlbedo = mix(coverCol, mix(coverCol, blueprintCol, choose * 0.72), 0.20 + 0.65 * tiltMag);

  // Print/04 letterpress dark ink-squeeze meniscus border & cotton paper micro-tooth
  float tooth = vnoise(vSheetUv * 96.0);
  float borderD = abs(vFoldEdge - 0.035);
  float meniscus = exp(-sq(borderD / 0.009)) * 0.72;
  faceAlbedo = mix(faceAlbedo, vec3(0.006, 0.008, 0.010), meniscus * 0.72);
  faceAlbedo *= 0.92 + 0.14 * tooth;

  vec3 lKey = normalize(vec3(0.45, 0.78, 0.44));
  vec3 lRim = normalize(vec3(-0.76, 0.32, 0.52));
  float diff = max(dot(N, lKey), 0.0);
  // Clamped dark-anodized specular prevents any single Miura facet from flashing pale grey
  float specRaw = pow(max(dot(normalize(N + lensN * 0.18), normalize(lKey + V)), 1e-6), 56.0);
  float spec = min(specRaw, 0.38);
  float rim  = max(dot(N, lRim), 0.0) * fres;

  vec3 col = faceAlbedo * (0.28 + 0.34 * diff);
  col += vec3(0.20, 0.30, 0.26) * spec * 0.11;
  col += vec3(0.0, 1.02, 0.30) * creaseLine * (0.34 + 0.42 * (1.0 - uOpen) + 0.24 * uLive);
  col += vec3(0.0, 0.32, 0.44) * rim * 0.34;

  // Crisp anodized cut-edge rim catchlight
  float cutEdge = 1.0 - smoothstep(0.0, 0.012, vFoldEdge);
  col += vec3(0.14, 0.24, 0.20) * cutEdge;

  col = max(col + (ign(gl_FragCoord.xy) - 0.5) / 255.0, vec3(0.0));
  fragColor = vec4(col, uAlpha);
}
`;

/* ============================================================================
   10. OWN — Block 5 CNC-Engraved 80/20 Split Ownership Ring + Planck Glint
   Distilled from sculpt/16+23 (profileEngrave V-cutter) + thermal/06 (planckBlackbody)
   ============================================================================ */

export const OWN_VERT = /* glsl */ `
out vec3 vLocalPos;
out vec3 vWorldPos;
out vec3 vWorldNormal;

void main() {
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const OWN_FRAG = /* glsl */ `
${GLSL_COMMON}

uniform float uSplit;       // 0.80 (80% creator / 20% treasury)
uniform float uSplitPulse;  // [0..1] decaying impulse when user selects price chip
uniform float uTime;
uniform float uLive;
uniform float uEnergy;
uniform float uAlpha;

in vec3 vLocalPos;
in vec3 vWorldPos;
in vec3 vWorldNormal;

out vec4 fragColor;

// Exact analytical Planck blackbody radiation (thermal/06)
vec3 planckBlackbody(float tempK) {
  float t = clamp(tempK, 650.0, 2400.0);
  const vec3 lambdaUm = vec3(0.645, 0.538, 0.460);
  const vec3 c2 = vec3(14387.77);
  vec3 l5 = lambdaUm * lambdaUm * lambdaUm * lambdaUm * lambdaUm;

  vec3 rad = (1.0 / l5) / max(exp(c2 / (lambdaUm * t)) - 1.0, vec3(1e-6));
  vec3 radRef = (1.0 / l5) / (exp(c2 / (lambdaUm * 1750.0)) - 1.0);
  vec3 col = rad / max(radRef.r, 1e-6);

  float draper = smoothstep(720.0, 860.0, tempK);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  return col * draper * 4.8 / (1.0 + 0.14 * lum);
}

// Sculpt/23 CNC V-cutter profile engraving (halfAngle ~ 38 deg)
float vCutterRelief(float radialDist, float width) {
  float fw = max(fwidth(radialDist), 0.001);
  float w = max(width, fw * 1.2);
  return 1.0 - smoothstep(0.0, w, radialDist);
}

void main() {
  // Polar angle measured clockwise from 12 o'clock (+Y) in local XY ring plane
  vec2 xy = vLocalPos.xy;
  float r = length(xy);
  float ang = atan(xy.x, xy.y); // 0 at top (+Y), increasing clockwise
  float normA = fract(ang / TAU); // [0, 1)

  vec3 N = normalize(vWorldNormal + vec3(1e-6));
  vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-6));
  float noV = max(dot(N, V), 1e-4);
  float fres = pow(max(1.0 - noV, 1e-6), 3.0);

  // Split boundary detents at 0.0 (top) and uSplit (0.80)
  float split = clamp(uSplit, 0.05, 0.95);
  float dSeam0 = min(normA, 1.0 - normA);
  float dSeam1 = abs(normA - split);
  float seamGap = min(dSeam0, dSeam1);

  float fwA = max(fwidth(normA), 0.001);
  float isGap = 1.0 - smoothstep(0.004, 0.004 + fwA * 1.8, seamGap);
  float isCreator = 1.0 - smoothstep(split - fwA, split + fwA, normA);

  // 20 precision CNC radial ticks (every 5% around circle)
  float tickDist = abs(fract(normA * 20.0 + 0.5) - 0.5) / 20.0;
  float engraveTick = vCutterRelief(tickDist, 0.0018);

  // Concentric CNC V-groove channel running along ring midline
  float midDist = abs(fract(r * 6.0) - 0.5);
  float vGroove = vCutterRelief(midDist, 0.08);

  vec3 cAcid = vec3(0.0, 1.0, 0.255);
  vec3 cMag  = vec3(1.0, 0.0, 0.627);
  vec3 arcTint = mix(cMag, cAcid, isCreator);

  // Dark anodized titanium ring chassis + recessed CNC groove highlights
  vec3 lKey = normalize(vec3(0.45, 0.78, 0.48));
  float ndl = max(dot(N, lKey), 0.0);
  float spec = pow(max(dot(N, normalize(lKey + V)), 1e-6), 54.0);

  vec3 chassis = vec3(0.022, 0.025, 0.030) * (0.35 + 0.65 * ndl) + vec3(0.32, 0.36, 0.40) * spec;
  vec3 emissiveArc = arcTint * (0.82 + 0.42 * vGroove + 0.32 * uEnergy * uLive) * (1.0 - isGap);

  vec3 col = chassis * (1.0 - 0.55 * engraveTick);
  col += emissiveArc * (0.68 + 0.48 * fres);
  // Subtle crisp tick recess highlight
  col += arcTint * engraveTick * 0.45 * (1.0 - isGap);

  // Thermal/06 Planck blackbody spark glint traveling from seam detents on split chip change!
  float pulse = clamp(uSplitPulse, 0.0, 1.0);
  if (pulse > 0.005) {
    float waveDist = abs(seamGap - (1.0 - pulse) * 0.14);
    float hotZone = exp(-sq(waveDist / 0.028)) * pulse;
    float tempK = mix(850.0, 2250.0, clamp(hotZone * 1.25, 0.0, 1.0));
    col += planckBlackbody(tempK) * hotZone * 0.95;
  }

  // Subtle HDR edge glint right on the 80/20 CNC seam bevels
  float bevelGlint = exp(-sq((seamGap - 0.008) / 0.004)) * (0.45 + 1.35 * pulse);
  col += vec3(0.85, 1.0, 0.92) * bevelGlint;

  col = max(col + (ign(gl_FragCoord.xy) - 0.5) / 255.0, vec3(0.0));
  fragColor = vec4(col, uAlpha);
}
`;
