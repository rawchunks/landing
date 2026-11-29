/**
 * Single-draw-call InstancedMesh velocity-oriented additive spark pool.
 * Fed strictly by drainSparks() in bridge.ts — fires ONLY on real musical
 * transients, pad hits, track switches, and snap seams (zero ambient debris!).
 *
 * Deterministic xorshift32 PRNG, zero per-frame heap allocations, 0 draw calls at idle.
 */

import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  Vector3,
} from 'three';
import { drainSparks, type Frame } from './bridge';

const GRAVITY = -4.0;
const DRAG = 2.0;
const BRAND_HEX = [0x00ff41, 0x00ccff, 0xff00a0, 0xffaa00] as const;

export class Sparks {
  public readonly mesh: InstancedMesh;

  private readonly count: number;
  private readonly geometry: BoxGeometry;
  private readonly material: MeshBasicMaterial;
  private cursor = 0;
  private rngState = 0x9e3779b9;

  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly scale: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;

  // Pre-allocated scratch helpers (zero per-frame allocations)
  private readonly dummy = new Object3D();
  private readonly tmpColor = new Color();
  private readonly tmpTarget = new Vector3();

  private readonly handleBurst = (
    x: number,
    y: number,
    z: number,
    colorHex: number,
    burstCount: number,
    spread: number,
  ): void => {
    this.spawn(x, y, z, colorHex, burstCount, spread);
  };

  constructor(isCoarse: boolean) {
    this.count = isCoarse ? 120 : 260;

    this.px = new Float32Array(this.count);
    this.py = new Float32Array(this.count);
    this.pz = new Float32Array(this.count);
    this.vx = new Float32Array(this.count);
    this.vy = new Float32Array(this.count);
    this.vz = new Float32Array(this.count);
    this.life = new Float32Array(this.count);
    this.maxLife = new Float32Array(this.count);
    this.scale = new Float32Array(this.count);
    this.cr = new Float32Array(this.count);
    this.cg = new Float32Array(this.count);
    this.cb = new Float32Array(this.count);

    this.geometry = new BoxGeometry(0.012, 0.012, 0.14);
    this.material = new MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
      transparent: true,
      opacity: 0.94,
      blending: AdditiveBlending,
      depthWrite: false,
    });

    this.mesh = new InstancedMesh(this.geometry, this.material, this.count);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    this.mesh.visible = false;

    this.dummy.position.set(0, -999, 0);
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    this.tmpColor.setRGB(0, 0, 0);
    for (let i = 0; i < this.count; i++) {
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, this.tmpColor);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  private nextRand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 4294967295;
  }

  private spawn(
    ox: number,
    oy: number,
    oz: number,
    colorHex: number,
    burstCount: number,
    spread: number,
  ): void {
    const n = Math.min(this.count, Math.max(4, Math.round(burstCount)));
    const speedBase = (1.5 + spread * 1.45);
    const radialRing = spread >= 1.25;

    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.count;

      const az = this.nextRand() * Math.PI * 2;
      const speed = speedBase * (0.45 + this.nextRand() * 0.95);

      if (radialRing) {
        const ringR = 0.22 + this.nextRand() * 0.55;
        this.px[i] = ox + Math.cos(az) * ringR;
        this.py[i] = oy + Math.sin(az) * ringR;
        this.pz[i] = oz + (this.nextRand() - 0.5) * 0.22;
        this.vx[i] = Math.cos(az) * speed * 1.1;
        this.vy[i] = Math.sin(az) * speed * 1.1 + 0.45;
        this.vz[i] = (this.nextRand() - 0.35) * speed * 0.65;
      } else {
        const el = (this.nextRand() - 0.15) * Math.PI * 0.7;
        const ce = Math.cos(el);
        const jitter = 0.05 * spread;
        this.px[i] = ox + (this.nextRand() - 0.5) * jitter;
        this.py[i] = oy + (this.nextRand() - 0.5) * jitter;
        this.pz[i] = oz + (this.nextRand() - 0.5) * jitter;
        this.vx[i] = Math.cos(az) * ce * speed;
        this.vy[i] = Math.abs(Math.sin(el)) * speed * 1.05 + 0.55;
        this.vz[i] = Math.sin(az) * ce * speed;
      }

      const ml = 0.26 + this.nextRand() * 0.40;
      this.maxLife[i] = ml;
      this.life[i] = ml;
      this.scale[i] = 0.65 + this.nextRand() * 0.9;

      const hex = this.nextRand() < 0.72
        ? colorHex
        : BRAND_HEX[Math.floor(this.nextRand() * BRAND_HEX.length)];
      this.tmpColor.setHex(hex);
      // Linear HDR intensity (> 0.95 crosses selective Mipmap Bloom cleanly)
      const hdr = 1.85 + this.nextRand() * 1.25;
      this.cr[i] = this.tmpColor.r * hdr;
      this.cg[i] = this.tmpColor.g * hdr;
      this.cb[i] = this.tmpColor.b * hdr;
    }
  }

  public update(dt: number, f: Frame): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);

    if (f.reduced) {
      drainSparks(NOOP_DRAIN);
      if (this.mesh.visible) {
        this.mesh.visible = false;
      }
      return;
    }

    drainSparks(this.handleBurst);

    let anyAlive = false;
    const dragFactor = Math.exp(-DRAG * safeDt);

    for (let i = 0; i < this.count; i++) {
      const l = this.life[i];
      if (l <= 0) {
        if (this.mesh.visible) {
          this.dummy.position.set(0, -999, 0);
          this.dummy.scale.set(0, 0, 0);
          this.dummy.updateMatrix();
          this.mesh.setMatrixAt(i, this.dummy.matrix);
        }
        continue;
      }

      const nextLife = l - safeDt;
      this.life[i] = nextLife;
      if (nextLife <= 0) {
        this.dummy.position.set(0, -999, 0);
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      anyAlive = true;
      this.vy[i] += GRAVITY * safeDt;
      this.vx[i] *= dragFactor;
      this.vy[i] *= dragFactor;
      this.vz[i] *= dragFactor;

      const x = this.px[i] + this.vx[i] * safeDt;
      const y = this.py[i] + this.vy[i] * safeDt;
      const z = this.pz[i] + this.vz[i] * safeDt;
      this.px[i] = x;
      this.py[i] = y;
      this.pz[i] = z;

      const t = nextLife / Math.max(this.maxLife[i], 1e-4);
      const fade = t * t;
      const speed = Math.hypot(this.vx[i], this.vy[i], this.vz[i]);
      const streakLen = Math.min(2.2, Math.max(0.24, speed * 0.4)) * this.scale[i] * t;
      const width = this.scale[i] * (0.45 + 0.55 * t);

      this.dummy.position.set(x, y, z);
      this.tmpTarget.set(x + this.vx[i], y + this.vy[i], z + this.vz[i]);
      this.dummy.lookAt(this.tmpTarget);
      this.dummy.scale.set(width, width, streakLen);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);

      this.tmpColor.setRGB(this.cr[i] * fade, this.cg[i] * fade, this.cb[i] * fade);
      this.mesh.setColorAt(i, this.tmpColor);
    }

    const wasVisible = this.mesh.visible;
    this.mesh.visible = anyAlive;
    if (anyAlive || wasVisible) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) {
        this.mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

function NOOP_DRAIN(): void {
  // Drain & drop queued sparks cleanly under prefers-reduced-motion
}
