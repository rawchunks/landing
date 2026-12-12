/**
 * Zero-GC Chaikin spline camera rig with analytical NDC safe-zone minZ guarantee.
 *
 * Framing guarantee:
 * - Desktop (>= 900px): frames focal 3D center inside the right safe box
 *   x in [44%, 92%] (clear of left copy & right 64px rail),
 *   y in [header + 24px, H - footer/deck - 24px] (e.g. Ch 5 diameter <= 520px at 1280x720).
 * - Portrait Mobile (< 900px): frames focal 3D center inside the upper safe box
 *   y in [56px, 49% H] with adaptiveZ pullback so copy & controls sit unobstructed below.
 * - Seam 4->5 (scroll ~3.62) fires a crisp 40ms hit-stop & spark ring burst (0 under reduced).
 */

import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { emitSparks, type Frame } from './bridge';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const MAX_PARALLAX_RAD = 3.5 * DEG2RAD;
const MAX_ROLL_RAD = 4.5 * DEG2RAD;
const MAX_SCROLL = 5;
const HIT_STOP_POINT = 4.62;
const HIT_STOP_DURATION_S = 0.04;
const HIT_STOP_COOLDOWN_S = 0.6;

export interface Knot {
  p: number;
  dir: [number, number, number]; // unit view direction from target -> camera
  focalMm: number;
  roll: number;
  radius: number;
  pullMul: number; // optional dramatic dive (<1) or margin (>=1)
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smooth01(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

/**
 * Full-frame 35mm focal length (24mm sensor height) -> vertical FOV in degrees.
 */
export function focalToFovDeg(focalMm: number): number {
  return 2 * Math.atan(12 / Math.max(focalMm, 8)) * RAD2DEG;
}

/**
 * Analytical minimum camera distance so a bounding sphere of radius R never
 * exceeds safeHalfH (vertical NDC half-extent) or safeHalfW (horizontal NDC half-extent).
 */
export function computeMinZ(
  radius: number,
  vFovDeg: number,
  aspect: number,
  safeHalfW: number,
  safeHalfH: number,
): number {
  const tanHalf = Math.max(Math.tan(vFovDeg * 0.5 * DEG2RAD), 0.04);
  const safeAspect = Math.max(aspect, 0.35);
  const limitingHalf = Math.max(0.08, Math.min(safeHalfH, safeHalfW * safeAspect));
  return radius / (tanHalf * limitingHalf);
}

// 6 Chapter knots + 5 transition waymarks across scroll 0..5 (Desktop)
const DESKTOP_KNOTS: readonly Knot[] = [
  // Ch 0 SIGNAL: 42mm 3/4 machined disc-player hero
  { p: 0.0, dir: [0.22, 0.56, 0.80], focalMm: 42, roll: 0.0, radius: 2.25, pullMul: 1.04 },
  // Seam 0->1: dive toward spinning spindle
  { p: 0.52, dir: [0.06, 0.36, 0.93], focalMm: 34, roll: 2.6 * DEG2RAD, radius: 1.85, pullMul: 0.84 },
  // Ch 1 CREATE: 50mm architectural song blueprint prism
  { p: 1.0, dir: [0.24, 0.34, 0.91], focalMm: 50, roll: 0.0, radius: 2.25, pullMul: 1.05 },
  // Seam 1->2: ascending crane orbit into 4 exploded stems
  { p: 1.52, dir: [0.22, 0.36, 0.91], focalMm: 78, roll: -2.6 * DEG2RAD, radius: 2.32, pullMul: 1.02 },
  // Ch 2 STEMS: 100mm architectural telephoto keeping 4 titanium strata parallel & crisp
  { p: 2.0, dir: [0.16, 0.34, 0.93], focalMm: 100, roll: 0.0, radius: 2.40, pullMul: 1.06 },
  // Seam 2->3: descending sweep into optical bench
  { p: 2.52, dir: [0.30, 0.38, 0.87], focalMm: 62, roll: 2.4 * DEG2RAD, radius: 2.48, pullMul: 1.04 },
  // Ch 3 STUDIO: 45mm three-quarter hero over 64 fluted dichroic bars & floor caustics
  { p: 3.0, dir: [0.26, 0.36, 0.90], focalMm: 45, roll: 0.0, radius: 2.50, pullMul: 1.05 },
  // Seam 3->4: wide cinema dolly sweep into Video Studio storyboard arc
  { p: 3.52, dir: [-0.22, 0.24, 0.95], focalMm: 42, roll: -2.4 * DEG2RAD, radius: 2.42, pullMul: 1.03 },
  // Ch 4 DIRECT: 40mm cinema storyboard prism arc
  { p: 4.0, dir: [-0.14, 0.16, 0.97], focalMm: 40, roll: 0.0, radius: 2.35, pullMul: 1.05 },
  // Seam 4->5 (DIRECT -> OWN): curl implosion snap toward Master Disc (40ms hit-stop @ 4.62)
  { p: 4.62, dir: [0.06, 0.14, 0.98], focalMm: 48, roll: 2.2 * DEG2RAD, radius: 2.35, pullMul: 1.02 },
  // Ch 5 OWN: 50mm monumental upright framing for Miura sleeve + Master Disc + 80/20 ring
  { p: 5.0, dir: [-0.06, 0.08, 0.99], focalMm: 50, roll: 0.0, radius: 2.35, pullMul: 1.08 },
];

// Portrait / narrow knots (frontal Ch 3 & Ch 4 yaw so bars & storyboard plates span edge-to-edge)
const PORTRAIT_KNOTS: readonly Knot[] = [
  { p: 0.0, dir: [0.12, 0.56, 0.82], focalMm: 42, roll: 0.0, radius: 2.25, pullMul: 1.06 },
  { p: 0.52, dir: [0.02, 0.36, 0.93], focalMm: 34, roll: 1.8 * DEG2RAD, radius: 1.85, pullMul: 0.88 },
  { p: 1.0, dir: [0.10, 0.32, 0.94], focalMm: 50, roll: 0.0, radius: 2.25, pullMul: 1.07 },
  { p: 1.52, dir: [0.12, 0.34, 0.93], focalMm: 76, roll: -1.8 * DEG2RAD, radius: 2.32, pullMul: 1.04 },
  { p: 2.0, dir: [0.08, 0.32, 0.94], focalMm: 100, roll: 0.0, radius: 2.40, pullMul: 1.08 },
  { p: 2.52, dir: [0.14, 0.36, 0.92], focalMm: 60, roll: 1.6 * DEG2RAD, radius: 2.48, pullMul: 1.06 },
  { p: 3.0, dir: [0.06, 0.38, 0.92], focalMm: 45, roll: 0.0, radius: 2.55, pullMul: 1.08 },
  { p: 3.52, dir: [-0.10, 0.24, 0.96], focalMm: 42, roll: -1.6 * DEG2RAD, radius: 2.42, pullMul: 1.06 },
  { p: 4.0, dir: [-0.04, 0.14, 0.99], focalMm: 40, roll: 0.0, radius: 2.40, pullMul: 1.08 },
  { p: 4.62, dir: [0.03, 0.14, 0.99], focalMm: 48, roll: 1.6 * DEG2RAD, radius: 2.35, pullMul: 1.04 },
  { p: 5.0, dir: [0.0, 0.06, 0.998], focalMm: 50, roll: 0.0, radius: 2.35, pullMul: 1.10 },
];

function lerpKnot(a: Knot, b: Knot, t: number): Knot {
  const dx = lerp(a.dir[0], b.dir[0], t);
  const dy = lerp(a.dir[1], b.dir[1], t);
  const dz = lerp(a.dir[2], b.dir[2], t);
  const len = Math.max(Math.hypot(dx, dy, dz), 1e-6);
  return {
    p: lerp(a.p, b.p, t),
    dir: [dx / len, dy / len, dz / len],
    focalMm: Math.exp(lerp(Math.log(a.focalMm), Math.log(b.focalMm), t)),
    roll: lerp(a.roll, b.roll, t),
    radius: lerp(a.radius, b.radius, t),
    pullMul: lerp(a.pullMul, b.pullMul, t),
  };
}

/**
 * 3-pass endpoint-preserving Chaikin corner-cutting subdivision (precomputed once).
 */
function chaikinSubdivide(knots: readonly Knot[], passes = 3): Knot[] {
  let pts = knots.slice();
  for (let pass = 0; pass < passes; pass++) {
    const next: Knot[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      next.push(lerpKnot(a, b, 0.25));
      next.push(lerpKnot(a, b, 0.75));
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts;
}

const DESKTOP_CURVE = chaikinSubdivide(DESKTOP_KNOTS, 3);
const PORTRAIT_CURVE = chaikinSubdivide(PORTRAIT_KNOTS, 3);

interface Pose {
  dx: number;
  dy: number;
  dz: number;
  focalMm: number;
  roll: number;
  radius: number;
  pullMul: number;
}

function sampleCurve(curve: readonly Knot[], scroll: number, out: Pose): void {
  const p = clamp(scroll, 0, MAX_SCROLL);
  const last = curve.length - 1;
  if (p <= curve[0].p) {
    const k = curve[0];
    out.dx = k.dir[0];
    out.dy = k.dir[1];
    out.dz = k.dir[2];
    out.focalMm = k.focalMm;
    out.roll = k.roll;
    out.radius = k.radius;
    out.pullMul = k.pullMul;
    return;
  }
  if (p >= curve[last].p) {
    const k = curve[last];
    out.dx = k.dir[0];
    out.dy = k.dir[1];
    out.dz = k.dir[2];
    out.focalMm = k.focalMm;
    out.roll = k.roll;
    out.radius = k.radius;
    out.pullMul = k.pullMul;
    return;
  }

  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (curve[mid].p <= p) lo = mid;
    else hi = mid;
  }

  const a = curve[lo];
  const b = curve[hi];
  const t = clamp((p - a.p) / Math.max(b.p - a.p, 1e-6), 0, 1);

  const dx = lerp(a.dir[0], b.dir[0], t);
  const dy = lerp(a.dir[1], b.dir[1], t);
  const dz = lerp(a.dir[2], b.dir[2], t);
  const len = Math.max(Math.hypot(dx, dy, dz), 1e-6);

  out.dx = dx / len;
  out.dy = dy / len;
  out.dz = dz / len;
  out.focalMm = Math.exp(lerp(Math.log(a.focalMm), Math.log(b.focalMm), t));
  out.roll = lerp(a.roll, b.roll, t);
  out.radius = lerp(a.radius, b.radius, t);
  out.pullMul = lerp(a.pullMul, b.pullMul, t);
}

export class Rig {
  private evalScroll = 0;
  private prevScroll = 0;
  private hitStopTimer = 0;
  private hitStopCooldown = 0;
  private parX = 0;
  private parY = 0;
  private smoothRoll = 0;
  private initialized = false;

  // Pre-allocated scratch state (strict zero per-frame GC)
  private readonly deskPose: Pose = {
    dx: 0.22, dy: 0.56, dz: 0.80, focalMm: 42, roll: 0, radius: 2.25, pullMul: 1,
  };
  private readonly portPose: Pose = {
    dx: 0.12, dy: 0.56, dz: 0.82, focalMm: 42, roll: 0, radius: 2.25, pullMul: 1,
  };
  private readonly viewDir = new Vector3();
  private readonly camPos = new Vector3();
  private readonly tgtPos = new Vector3();
  private readonly rightVec = new Vector3();
  private readonly upWorld = new Vector3(0, 1, 0);
  private readonly localUp = new Vector3();
  private readonly fwdVec = new Vector3();
  private readonly rollQuat = new Quaternion();

  public getScroll(): number {
    return this.evalScroll;
  }

  public isHitStopped(): boolean {
    return this.hitStopTimer > 0;
  }

  public update(
    camera: PerspectiveCamera,
    f: Frame,
    dt: number,
    width: number,
    height: number,
    chapterRadiusOverride = 0,
    overrideScroll = -1,
  ): number {
    const safeDt = clamp(dt, 0.001, 0.05);
    const safeW = Math.max(width, 320);
    const safeH = Math.max(height, 320);
    const aspect = safeW / safeH;
    const rawScroll =
      overrideScroll >= 0 ? clamp(overrideScroll, 0, MAX_SCROLL) : clamp(f.scroll, 0, MAX_SCROLL);

    if (!this.initialized) {
      this.evalScroll = rawScroll;
      this.prevScroll = rawScroll;
      this.initialized = true;
    }

    if (this.hitStopCooldown > 0) {
      this.hitStopCooldown = Math.max(0, this.hitStopCooldown - safeDt);
    }

    // Seam 4->5 (3.62) 40ms hit-stop & spark burst (disabled under reduced-motion)
    if (!f.reduced && overrideScroll < 0 && this.hitStopCooldown <= 0) {
      const fwd = this.prevScroll < HIT_STOP_POINT && rawScroll >= HIT_STOP_POINT;
      const rev = this.prevScroll > HIT_STOP_POINT + 0.06 && rawScroll <= HIT_STOP_POINT;
      if (fwd || rev) {
        this.hitStopTimer = HIT_STOP_DURATION_S;
        this.hitStopCooldown = HIT_STOP_COOLDOWN_S;
        emitSparks(0, 0, 0, 0x00ff41, 34, 1.35);
      }
    }
    this.prevScroll = rawScroll;

    if (this.hitStopTimer > 0 && !f.reduced && !f.paused) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - safeDt);
    } else if (f.reduced || f.paused) {
      // Static snap framing under prefers-reduced-motion or Motion Pause
      this.evalScroll = f.reduced ? Math.round(rawScroll) : rawScroll;
    } else {
      this.evalScroll = damp(this.evalScroll, rawScroll, 18, safeDt);
    }

    // Blend desktop & portrait splines smoothly across aspect [0.78, 1.12]
    const deskBlend = smooth01(0.78, 1.12, aspect);
    sampleCurve(DESKTOP_CURVE, this.evalScroll, this.deskPose);
    sampleCurve(PORTRAIT_CURVE, this.evalScroll, this.portPose);

    const dx = lerp(this.portPose.dx, this.deskPose.dx, deskBlend);
    const dy = lerp(this.portPose.dy, this.deskPose.dy, deskBlend);
    const dz = lerp(this.portPose.dz, this.deskPose.dz, deskBlend);
    this.viewDir.set(dx, dy, dz).normalize();

    const focalMm = Math.exp(
      lerp(Math.log(this.portPose.focalMm), Math.log(this.deskPose.focalMm), deskBlend),
    );
    const baseRoll = lerp(this.portPose.roll, this.deskPose.roll, deskBlend);
    const splineRadius = lerp(this.portPose.radius, this.deskPose.radius, deskBlend);
    const radius = chapterRadiusOverride > 0 ? Math.max(splineRadius, chapterRadiusOverride) : splineRadius;
    const pullMul = lerp(this.portPose.pullMul, this.deskPose.pullMul, deskBlend);
    const vFov = focalToFovDeg(focalMm);

    // Compute exact pixel-safe NDC box for BOTH Desktop (>= 900px) and Mobile (< 900px)
    const isDesktop = safeW >= 900;
    let ndcCenterX: number;
    let ndcCenterY: number;
    let safeHalfW: number;
    let safeHalfH: number;

    if (isDesktop) {
      // Right safe zone: x in [44% W, min(92% W, W - 76px)], y in [header+24, H - footer-24]
      const xMin = Math.max(safeW * 0.44, 512);
      const xMax = Math.min(safeW * 0.92, safeW - 76);
      const yMin = 56 + 24;
      const yMax = safeH - 44 - 24;
      const boxW = Math.max(200, xMax - xMin);
      const boxH = Math.max(200, yMax - yMin);
      const cxPx = xMin + boxW * 0.5;
      const cyPx = yMin + boxH * 0.5;

      ndcCenterX = (cxPx / safeW) * 2 - 1;
      ndcCenterY = 1 - (cyPx / safeH) * 2;
      // 0.88 fill margin guarantees <= 520px outer diameter on 1280x720 with zero clipping
      safeHalfW = (boxW / safeW) * 0.88;
      safeHalfH = (boxH / safeH) * 0.86;
    } else {
      // Portrait mobile upper safe zone: y in [56px, 50% H], horizontal 8% padding
      const xPad = Math.max(safeW * 0.06, 18);
      const yMin = 56;
      const yMax = Math.max(yMin + 140, safeH * 0.49);
      const boxW = Math.max(160, safeW - xPad * 2);
      const boxH = Math.max(140, yMax - yMin);
      const cyPx = yMin + boxH * 0.5;

      ndcCenterX = 0;
      ndcCenterY = 1 - (cyPx / safeH) * 2;
      safeHalfW = (boxW / safeW) * 0.88;
      safeHalfH = (boxH / safeH) * 0.86;
    }

    // Analytical NDC Safe-Zone minZ guarantee
    const minDist = computeMinZ(radius, vFov, aspect, safeHalfW, safeHalfH);
    let finalDist = minDist * pullMul;

    // Chapter 4 (DIRECT): cinema arc + LIVE VIDEO controller alignment
    const directW = 1 - smooth01(0.0, 0.72, Math.abs(this.evalScroll - 4.0));
    if (directW > 0.001) {
      const tanHalfDir = Math.max(Math.tan(vFov * 0.5 * DEG2RAD), 0.04);
      if (isDesktop) {
        // Keep desktop screen size identical, lift screens + rail so [screens + rail + LIVE VIDEO]
        // centers vertically alongside the left copy/tabs/detail block
        const liftedNdcY = ndcCenterY + 0.084;
        ndcCenterY = lerp(ndcCenterY, liftedNdcY, directW);
      } else {
        // Mobile / tablet: fit the wide 16:9 cinema arc tightly (anisotropic bounds instead of 2.40 sphere)
        // and align the timeline rail cleanly at 37% viewport height directly above the LIVE VIDEO bar
        const directBoxW = Math.min(Math.max(160, safeW - 32), 580);
        const directSafeHalfW = directBoxW / safeW;
        const targetRailY = safeH * 0.37;
        const availH = Math.max(116, targetRailY - 64);
        const distW = 2.02 / (tanHalfDir * directSafeHalfW * Math.max(aspect, 0.35));
        const distH = (1.62 * safeH) / (2 * tanHalfDir * availH);
        const directDist = Math.max(distW, distH);

        const pxPerWorld = (safeH * 0.5) / (directDist * tanHalfDir);
        const railBotPx = 0.88 * pxPerWorld;
        const topPx = 0.71 * pxPerWorld;
        const directCyPx = Math.max(64 + topPx, targetRailY - railBotPx);
        const directNdcY = 1 - (directCyPx / safeH) * 2;

        finalDist = lerp(finalDist, directDist, directW);
        ndcCenterY = lerp(ndcCenterY, directNdcY, directW);
      }
    }

    // Clamped pointer + gyro parallax (<= +-3.5 deg), zero under reduced-motion
    const rawInX = f.reduced ? 0 : clamp(f.pointerX * 0.7 + f.gyroX * 0.65, -1, 1);
    const rawInY = f.reduced ? 0 : clamp(f.pointerY * 0.7 + f.gyroY * 0.65, -1, 1);
    this.parX = damp(this.parX, rawInX, 6, safeDt);
    this.parY = damp(this.parY, rawInY, 6, safeDt);

    // Build orthonormal camera basis around viewDir
    this.rightVec.crossVectors(this.upWorld, this.viewDir);
    if (this.rightVec.lengthSq() < 1e-6) {
      this.rightVec.set(1, 0, 0);
    } else {
      this.rightVec.normalize();
    }
    this.localUp.crossVectors(this.viewDir, this.rightVec).normalize();

    // Exact world-space target & camera shift so origin (0,0,0) projects onto (ndcCenterX, ndcCenterY)
    const tanHalf = Math.tan(vFov * 0.5 * DEG2RAD);
    const halfHWorld = finalDist * tanHalf;
    const halfWWorld = halfHWorld * aspect;
    const offsetRight = -ndcCenterX * halfWWorld;
    const offsetUp = -ndcCenterY * halfHWorld;

    this.tgtPos
      .set(0, 0, 0)
      .addScaledVector(this.rightVec, offsetRight)
      .addScaledVector(this.localUp, offsetUp);

    const yawShift = Math.sin(this.parX * MAX_PARALLAX_RAD) * finalDist;
    const pitchShift = Math.sin(this.parY * (MAX_PARALLAX_RAD * 0.65)) * finalDist;

    this.camPos
      .copy(this.tgtPos)
      .addScaledVector(this.viewDir, finalDist)
      .addScaledVector(this.rightVec, yawShift)
      .addScaledVector(this.localUp, pitchShift);

    camera.position.copy(this.camPos);
    if (Math.abs(camera.fov - vFov) > 0.01 || Math.abs(camera.aspect - aspect) > 1e-4) {
      camera.fov = vFov;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(this.tgtPos);

    // Subtle velocity-coupled banking roll (<= 4.5 deg), 0 under reduced-motion
    const velRoll = f.reduced ? 0 : clamp(f.velocity * 0.016, -2.0 * DEG2RAD, 2.0 * DEG2RAD);
    const targetRoll = f.reduced ? 0 : clamp(baseRoll + velRoll, -MAX_ROLL_RAD, MAX_ROLL_RAD);
    this.smoothRoll = damp(this.smoothRoll, targetRoll, 10, safeDt);

    if (Math.abs(this.smoothRoll) > 1e-5) {
      this.fwdVec.subVectors(this.tgtPos, camera.position).normalize();
      this.rollQuat.setFromAxisAngle(this.fwdVec, this.smoothRoll);
      camera.quaternion.premultiply(this.rollQuat);
    }

    return this.evalScroll;
  }
}
