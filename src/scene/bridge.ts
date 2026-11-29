import * as THREE from 'three';
import {
  createTelemetry,
  PEAK_BARS,
  type Chapter,
  type Stem,
  type Telemetry,
} from '../lib/audio';

export type CreateFocus = 0 | 1 | 2 | 3;
export type StudioTab = 'edit' | 'play' | 'mix';
export type CutStyle = 'cut' | 'whip' | 'punch';
export type OwnTab = 'market' | 'api' | 'split';

export interface Frame {
  scroll: number;
  targetScroll: number;
  velocity: number;
  chapter: Chapter;
  chapterIndex: number;
  playing: boolean;
  paused: boolean;
  reduced: boolean;
  pointerX: number;
  pointerY: number;
  pointerDown: boolean;
  gyroX: number;
  gyroY: number;
  createFocus: CreateFocus;
  createPulse: number;
  studioTab: StudioTab;
  cutStyle: CutStyle;
  cutPulse: number;
  editFocus: number;
  ownTab: OwnTab;
  apiPulse: number;
  discScratchVel: number;
  discAngle: number;
  stemsMuted: [number, number, number, number];
  soloIndex: number;
  hoverStem: number;
  loopStart: number;
  loopEnd: number;
  loopActive: boolean;
  cutoff: number;
  drive: number;
  activePrice: number;
  splitRatio: number;
  splitPulse: number;
  padPulse: [number, number, number, number];
  coverUrl: string | null;
  videoUrl: string;
  snippetStart: number;
  extractSeconds: number;
  trackTitle: string;
  trackCreator: string;
  trackSeed: number;
  telemetry: Telemetry;
  waveTex: THREE.DataTexture;
  peaks: Float32Array;
}

export interface ChapterMesh {
  readonly group: THREE.Group;
  readonly radius: number;
  update(dt: number, elapsed: number, weight: number, frame: Frame): void;
  onPointerDown?(raycaster: THREE.Raycaster, ndcX: number, ndcY: number): boolean;
  onPointerMove?(raycaster: THREE.Raycaster, ndcX: number, ndcY: number): void;
  onPointerUp?(): void;
  onClick?(raycaster: THREE.Raycaster, ndcX: number, ndcY: number): boolean;
  onDoubleClick?(raycaster: THREE.Raycaster, ndcX: number, ndcY: number): boolean;
  dispose(): void;
}

export interface StageCallbacks {
  onTogglePlay: () => void;
  onSeek: (ratio: number, autoPlay?: boolean) => void;
  onRate: (rate: number) => void;
  onToggleStem: (stem: Stem) => void;
  onSoloStem: (stem: Stem) => void;
  onSetLoop: (start: number, end: number) => void;
}

const telemetry = createTelemetry();

const waveTex = new THREE.DataTexture(
  telemetry.wave,
  128,
  1,
  THREE.RedFormat,
  THREE.UnsignedByteType,
);
waveTex.minFilter = THREE.LinearFilter;
waveTex.magFilter = THREE.LinearFilter;
waveTex.wrapS = THREE.ClampToEdgeWrapping;
waveTex.wrapT = THREE.ClampToEdgeWrapping;
waveTex.generateMipmaps = false;
waveTex.needsUpdate = true;

export const frame: Frame = {
  scroll: 0,
  targetScroll: 0,
  velocity: 0,
  chapter: 'signal',
  chapterIndex: 0,
  playing: false,
  paused: false,
  reduced: false,
  pointerX: 0,
  pointerY: 0,
  pointerDown: false,
  gyroX: 0,
  gyroY: 0,
  createFocus: 0,
  createPulse: 0,
  studioTab: 'edit',
  cutStyle: 'cut',
  cutPulse: 0,
  editFocus: 0,
  ownTab: 'market',
  apiPulse: 0,
  discScratchVel: 0,
  discAngle: 0,
  stemsMuted: [0, 0, 0, 0],
  soloIndex: -1,
  hoverStem: -1,
  loopStart: 0,
  loopEnd: 1,
  loopActive: false,
  cutoff: 1,
  drive: 0,
  activePrice: 5,
  splitRatio: 0.8,
  splitPulse: 0,
  padPulse: [0, 0, 0, 0],
  coverUrl: null,
  videoUrl: '',
  snippetStart: 0,
  extractSeconds: 18,
  trackTitle: '',
  trackCreator: '',
  trackSeed: 0.42,
  telemetry,
  waveTex,
  peaks: new Float32Array(PEAK_BARS),
};

// Zero-GC fixed ring queue for transient spark bursts
const SPARK_CAP = 32;
const sqX = new Float32Array(SPARK_CAP);
const sqY = new Float32Array(SPARK_CAP);
const sqZ = new Float32Array(SPARK_CAP);
const sqColor = new Uint32Array(SPARK_CAP);
const sqCount = new Uint16Array(SPARK_CAP);
const sqSpread = new Float32Array(SPARK_CAP);
let sqLen = 0;

export function emitSparks(
  x: number,
  y: number,
  z: number,
  colorHex = 0x00ff41,
  count = 16,
  spread = 1,
): void {
  if (sqLen >= SPARK_CAP) return;
  const i = sqLen++;
  sqX[i] = x;
  sqY[i] = y;
  sqZ[i] = z;
  sqColor[i] = colorHex >>> 0;
  sqCount[i] = Math.max(1, Math.min(256, Math.round(count)));
  sqSpread[i] = Math.max(0.05, spread);
}

export function drainSparks(
  cb: (x: number, y: number, z: number, colorHex: number, count: number, spread: number) => void,
): void {
  const n = sqLen;
  if (n === 0) return;
  sqLen = 0;
  for (let i = 0; i < n; i++) {
    cb(sqX[i], sqY[i], sqZ[i], sqColor[i], sqCount[i], sqSpread[i]);
  }
}

/** Framerate-independent exponential damping. */
export function settle(current: number, target: number, lambda: number, dt: number): number {
  return target + (current - target) * Math.exp(-lambda * Math.max(0, dt));
}

/** Smoothstep attack + exponential decay envelope for transient pulses. */
export function burst(age: number, attack = 0.05, decay = 0.14): number {
  if (age <= 0) return 0;
  const t = attack > 0 ? Math.min(1, age / attack) : 1;
  const rise = t * t * (3 - 2 * t);
  const fall = decay > 0 ? Math.exp(-Math.max(0, age - attack) / decay) : 0;
  return rise * fall;
}

/** Copies 64-bar peak data in-place into frame.peaks without allocating. */
export function syncPeaks(source: ArrayLike<number> | null): void {
  const dst = frame.peaks;
  if (!source || source.length === 0) {
    dst.fill(0);
    return;
  }
  const srcLen = source.length;
  if (srcLen === PEAK_BARS) {
    for (let i = 0; i < PEAK_BARS; i++) {
      const v = source[i];
      dst[i] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
    }
    return;
  }
  for (let i = 0; i < PEAK_BARS; i++) {
    const idx = Math.min(srcLen - 1, Math.floor((i * srcLen) / PEAK_BARS));
    const v = source[idx];
    dst[i] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  }
}

/** Deterministic 0..1 seed hash for track-keyed visual variation. */
export function seedHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 0xffffffff;
}
