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

  private computeDsp() {
    const m = this.mixerState;
    if (this.section !== 'studio') {
      return {
        trimGain: 1,
        hpFreq: 45,
        lpFreq: 720,
        lpQ: 0.75,
        bassDb: 0,
        midDb: 0,
        highDb: 0,
        pan: 0,
        drive: 0,
        delayMix: 0,
        delayTime: m.delayTime,
      };
    }

    let hpFreq = 22;
    let lpFreq = m.fltOn ? m.filterHz : 20000;
    let lpQ = m.fltOn ? m.filterQ : 0.7;
    let bassDb = m.eqOn ? m.bassDb : 0;
    let midDb = m.eqOn ? m.midDb : 0;
    let highDb = m.eqOn ? m.highDb : 0;
    let pan = m.pan;
    let drive = m.drvOn ? m.drive : 0;
    let delayMix = m.dlyOn ? m.delayMix : 0;
    const trimGain = Math.pow(10, Math.max(-12, Math.min(6, m.trimDb)) / 20);

    if (this.stage === 'vibe' && m.hum) {
      hpFreq = 260;
      lpFreq = Math.min(lpFreq, 1850);
      lpQ = Math.max(lpQ, 1.5);
    } else if (this.stage === 'generate' && this.mode === 'fast') {
      lpFreq = Math.min(lpFreq, 9600);
    }

    return {
      trimGain,
      hpFreq,
      lpFreq: Math.max(120, Math.min(20000, lpFreq)),
      lpQ: Math.max(0.5, Math.min(10, lpQ)),
      bassDb: Math.max(-12, Math.min(12, bassDb)),
      midDb: Math.max(-12, Math.min(12, midDb)),
      highDb: Math.max(-12, Math.min(12, highDb)),
      pan: Math.max(-1, Math.min(1, pan)),
      drive: Math.max(0, Math.min(1, drive)),
      delayMix: Math.max(0, Math.min(0.65, delayMix)),
      delayTime: Math.max(0.1, Math.min(0.5, m.delayTime)),
    };
  }

  private loopBounds(duration: number): { loopStart: number; loopEnd: number } {
    if (!this.loopState || duration <= 0) return { loopStart: 0, loopEnd: duration };
    const start = Math.max(0, Math.min(duration - 0.6, this.loopState.start * duration));
    const end = Math.max(start + 0.6, Math.min(duration, this.loopState.end * duration));
    return { loopStart: start, loopEnd: end };
  }

  private applyDeckDsp(deck: Deck, durationS: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const dsp = this.computeDsp();
    const tau = Math.max(0.025, durationS * 0.3);

    deck.hp.frequency.cancelScheduledValues(now);
    deck.hp.frequency.setTargetAtTime(dsp.hpFreq, now, tau);

    deck.lp.frequency.cancelScheduledValues(now);
    deck.lp.frequency.setTargetAtTime(dsp.lpFreq, now, tau);
    deck.lp.Q.cancelScheduledValues(now);
    deck.lp.Q.setTargetAtTime(dsp.lpQ, now, tau);

    deck.lowShelf.gain.cancelScheduledValues(now);
    deck.lowShelf.gain.setTargetAtTime(dsp.bassDb, now, tau);

    deck.midPeak.gain.cancelScheduledValues(now);
    deck.midPeak.gain.setTargetAtTime(dsp.midDb, now, tau);

    deck.highShelf.gain.cancelScheduledValues(now);
    deck.highShelf.gain.setTargetAtTime(dsp.highDb, now, tau);

    deck.panner.pan.cancelScheduledValues(now);
    deck.panner.pan.setTargetAtTime(dsp.pan, now, tau);

    deck.shaper.curve = makeDriveCurve(dsp.drive);
    deck.dryDrive.gain.cancelScheduledValues(now);
    deck.dryDrive.gain.setTargetAtTime(1 - dsp.drive * 0.42, now, tau);
    deck.wetDrive.gain.cancelScheduledValues(now);
    deck.wetDrive.gain.setTargetAtTime(dsp.drive * 0.68, now, tau);

    deck.delay.delayTime.cancelScheduledValues(now);
    deck.delay.delayTime.setTargetAtTime(dsp.delayTime, now, tau);
    deck.delayWet.gain.cancelScheduledValues(now);
    deck.delayWet.gain.setTargetAtTime(dsp.delayMix, now, tau);

    deck.trim.gain.cancelScheduledValues(now);
    deck.trim.gain.setTargetAtTime(dsp.trimGain, now, tau);
  }

  private applyDeckStems(deck: Deck, durationS = FADE_PAUSE_S) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const apply = this.section === 'studio';
    for (const key of STEM_KEYS) {
      const g = deck.stemGains[key].gain;
      const target = apply ? this.levelsState[key] : 1;
      const cur = g.value;
      g.cancelScheduledValues(now);
      if (Math.abs(target - cur) < 0.005) {
        g.setValueAtTime(target, now);
      } else {
        g.setValueCurveAtTime(target > cur ? curveSin(cur, target) : curveCos(cur, target), now, durationS);
      }
    }
  }

  private destroyDeck(deck: Deck | null) {
    if (!deck) return;
    if (deck.stopTimer !== null) {
      window.clearTimeout(deck.stopTimer);
      deck.stopTimer = null;
    }
    for (const src of deck.sources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    const nodes: AudioNode[] = [
      deck.outGain,
      deck.hp,
      deck.lowShelf,
      deck.midPeak,
      deck.highShelf,
      deck.lp,
      deck.shaper,
      deck.dryDrive,
      deck.wetDrive,
      deck.postDrive,
      deck.delay,
      deck.delayFb,
      deck.delayWet,
      deck.trim,
      deck.panner,
    ];
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
  }

  private fadeOutAndDispose(deck: Deck | null, fadeS: number) {
    if (!deck || !this.ctx) {
      this.destroyDeck(deck);
      return;
    }
    if (this.fadeOutDeck && this.fadeOutDeck !== deck) {
      this.destroyDeck(this.fadeOutDeck);
    }
    this.fadeOutDeck = deck;
    const now = this.ctx.currentTime;
    const g = deck.outGain.gain;
    const startVol = Math.max(0, g.value);
    g.cancelScheduledValues(now);
    if (startVol > 0.001) {
      g.setValueCurveAtTime(curveCos(startVol, 0), now, fadeS);
    } else {
      g.setValueAtTime(0, now);
    }
    deck.stopTimer = window.setTimeout(() => {
      if (this.fadeOutDeck === deck) this.fadeOutDeck = null;
      this.destroyDeck(deck);
    }, Math.ceil(fadeS * 1000) + 40);
  }
}