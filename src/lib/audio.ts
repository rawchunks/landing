import type { EngineMode, StageId, StemKey, ToolId } from '../anatomy/model';
import { extractUrl, type SeparatedStem, type Track } from './catalog';

export type SectionId = 'hero' | 'studio' | 'build';
export type Drum = 'kick' | 'snare' | 'clap' | 'hat' | 'perc';

export interface StemLevels {
  voc: number;
  drm: number;
  bas: number;
  syn: number;
}

export interface Loop {
  start: number;
  end: number;
}

export interface Mixer {
  trimDb: number;
  eqOn: boolean;
  bassDb: number;
  midDb: number;
  highDb: number;
  fltOn: boolean;
  filterHz: number;
  filterQ: number;
  drvOn: boolean;
  drive: number;
  dlyOn: boolean;
  delayMix: number;
  delayTime: number;
  pan: number;
  hum: boolean;
}

export const DEFAULT_MIXER: Mixer = {
  trimDb: 0,
  eqOn: true,
  bassDb: 0,
  midDb: 0,
  highDb: 0,
  fltOn: true,
  filterHz: 20000,
  filterQ: 0.8,
  drvOn: false,
  drive: 0.35,
  dlyOn: false,
  delayMix: 0.24,
  delayTime: 0.25,
  pan: 0,
  hum: false,
};

export interface Peaks {
  master: Float32Array | null;
  stems: Record<StemKey, Float32Array | null>;
}

export interface Snapshot {
  armed: boolean;
  playing: boolean;
  loading: boolean;
  muted: boolean;
  separated: boolean;
  trackId: string | null;
}

// App-identical envelope timings (app/src/lib/audio.ts)
const FADE_IN_S = 0.14;
const FADE_PAUSE_S = 0.12;
const FADE_STOP_S = 0.3;
const XFADE_MANUAL_S = 0.32;
const XFADE_SECTION_S = 0.42;
const SEEK_FADE_S = 0.028;
const AMBIENT_GAIN = 0.26;
const ACTIVE_GAIN = 0.88;
const PEAK_BARS = 96;

const STEM_KEYS: readonly StemKey[] = ['voc', 'drm', 'bas', 'syn'];
const STEM_ENDPOINT: Record<StemKey, SeparatedStem> = {
  voc: 'vocals',
  drm: 'drums',
  bas: 'bass',
  syn: 'other',
};

function curveSin(from: number, to: number, steps = 32): Float32Array<ArrayBuffer> {
  const arr = new Float32Array(new ArrayBuffer(steps * 4));
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    arr[i] = Math.max(0, from + Math.sin(t * Math.PI * 0.5) * (to - from));
  }
  return arr;
}

function curveCos(from: number, to: number, steps = 32): Float32Array<ArrayBuffer> {
  const arr = new Float32Array(new ArrayBuffer(steps * 4));
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    arr[i] = Math.max(0, to + Math.cos(t * Math.PI * 0.5) * (from - to));
  }
  return arr;
}

function makeDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 256;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const k = 1 + amount * 28;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

function computePeaks(buffer: AudioBuffer, bars = PEAK_BARS): Float32Array {
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const out = new Float32Array(bars);
  const block = Math.max(1, Math.floor(ch0.length / bars));
  const step = Math.max(1, Math.floor(block / 64));
  let maxPeak = 0.001;
  for (let i = 0; i < bars; i++) {
    const start = i * block;
    const end = Math.min(ch0.length, start + block);
    let peak = 0;
    for (let j = start; j < end; j += step) {
      const v = Math.max(Math.abs(ch0[j]), Math.abs(ch1[j]));
      if (v > peak) peak = v;
    }
    out[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }
  const norm = 1 / maxPeak;
  for (let i = 0; i < bars; i++) {
    out[i] = Math.min(1, Math.pow(out[i] * norm, 0.82));
  }
  return out;
}