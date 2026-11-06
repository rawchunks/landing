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

interface Deck {
  trackId: string;
  separated: boolean;
  duration: number;
  startedAt: number;
  offsetAtStart: number;
  loopStart: number;
  loopEnd: number;
  sources: AudioBufferSourceNode[];
  stemGains: Record<StemKey, GainNode>;
  analysers: Record<StemKey, AnalyserNode>;
  outGain: GainNode;
  hp: BiquadFilterNode;
  lowShelf: BiquadFilterNode;
  midPeak: BiquadFilterNode;
  highShelf: BiquadFilterNode;
  lp: BiquadFilterNode;
  shaper: WaveShaperNode;
  dryDrive: GainNode;
  wetDrive: GainNode;
  postDrive: GainNode;
  delay: DelayNode;
  delayFb: GainNode;
  delayWet: GainNode;
  trim: GainNode;
  panner: StereoPannerNode;
  stopTimer: number | null;
}

class Player {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sectionGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeDeck: Deck | null = null;
  private fadeOutDeck: Deck | null = null;

  private bufferCache = new Map<string, AudioBuffer>();
  private inflight = new Map<string, Promise<AudioBuffer | null>>();
  private peaksCache = new Map<string, Float32Array>();
  private stemBuffer = new Float32Array(256);

  private track: Track | null = null;
  private section: SectionId = 'hero';
  private stage: StageId = 'stems';
  private tool: ToolId = 'mixer';
  private mode: EngineMode = 'master';
  private levelsState: StemLevels = { voc: 0.9, drm: 0.95, bas: 0.85, syn: 0.85 };
  private mixerState: Mixer = { ...DEFAULT_MIXER };
  private loopState: Loop | null = null;
  private idleOffset = 0;
  private idleEpoch = typeof performance !== 'undefined' ? performance.now() / 1000 : 0;

  private armed = true;
  private muted = false;
  private playing = false;
  private loading = false;
  private switchToken = 0;
  private gestureBound = false;
  private listeners = new Set<(snap: Snapshot) => void>();

  public subscribe(fn: (snap: Snapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => this.listeners.delete(fn);
  }

  public snapshot(): Snapshot {
    return {
      armed: this.armed,
      playing: this.playing && !this.muted,
      loading: this.loading,
      muted: this.muted,
      separated: Boolean(this.activeDeck?.separated),
      trackId: this.track?.id ?? null,
    };
  }

  private emit() {
    const snap = this.snapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC();
      const sectionGain = ctx.createGain();
      sectionGain.gain.value = this.section === 'studio' ? ACTIVE_GAIN : AMBIENT_GAIN;
      const masterGain = ctx.createGain();
      masterGain.gain.value = 0;
      sectionGain.connect(masterGain);
      masterGain.connect(ctx.destination);

      const voiceGain = ctx.createGain();
      voiceGain.gain.value = 0.44;
      voiceGain.connect(ctx.destination);

      this.ctx = ctx;
      this.sectionGain = sectionGain;
      this.masterGain = masterGain;
      this.voiceGain = voiceGain;
    }
    return this.ctx;
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const len = Math.floor(ctx.sampleRate * 0.4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  public armAutoUnlock() {
    if (this.gestureBound || typeof window === 'undefined') return;
    this.gestureBound = true;
    const unlock = () => {
      if (this.muted || !this.armed) return;
      void this.resume(false);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  private async fetchBuffer(trackId: string, stem: 'master' | SeparatedStem): Promise<AudioBuffer | null> {
    const key = `${trackId}:${stem}`;
    const hit = this.bufferCache.get(key);
    if (hit) return hit;
    const existing = this.inflight.get(key);
    if (existing) return existing;

    const ctx = this.ensureContext();
    if (!ctx) return null;

    const promise = (async () => {
      try {
        const res = await fetch(extractUrl(trackId, stem));
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.bufferCache.set(key, decoded);
        this.peaksCache.set(key, computePeaks(decoded, PEAK_BARS));
        return decoded;
      } catch {
        return null;
      } finally {
        this.inflight.delete(key);
      }
    })();

    this.inflight.set(key, promise);
    return promise;
  }
}