import { extractUrl, type SeparatedStem, type Track } from './catalog';

export type Chapter = 'signal' | 'create' | 'stems' | 'studio' | 'direct' | 'own';
export const CHAPTERS: readonly Chapter[] = ['signal', 'create', 'stems', 'studio', 'direct', 'own'] as const;

export type Stem = 'voc' | 'drm' | 'bas' | 'syn';
export const STEMS: readonly Stem[] = ['voc', 'drm', 'bas', 'syn'] as const;

export type SectionId = 'hero' | 'studio' | 'build';

export type Drum = 'kick' | 'snare' | 'hat' | 'synth';
export type Tick = 'switch' | 'latch' | 'skip' | 'tap';

export interface Levels {
  voc: number;
  drm: number;
  bas: number;
  syn: number;
}

export interface StemLevels {
  voc: number;
  drm: number;
  bas: number;
  syn: number;
}

export interface Loop {
  start: number;
  end: number;
  active: boolean;
}

export interface Telemetry {
  stems: Float32Array;
  bands: Float32Array;
  subKick: number;
  transient: number;
  centroid: number;
  wave: Uint8Array;
  songPhase: number;
  live: number;
  progress: number;
  time: number;
  duration: number;
}

export interface State {
  armed: boolean;
  playing: boolean;
  loading: boolean;
  muted: boolean;
  separated: boolean;
  stemCount: number;
  trackId: string | null;
  stemsMuted: Record<Stem, boolean>;
  solo: Stem | null;
  mixer: Mixer;
  loop: Loop;
  peaksVersion: number;
}

export interface Mixer {
  cutoff: number;
  drive: number;
}

export const DEFAULT_MIXER: Mixer = {
  cutoff: 1,
  drive: 0,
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

export const PEAK_BARS = 64;

export function createTelemetry(): Telemetry {
  const wave = new Uint8Array(128);
  wave.fill(128);
  return {
    stems: new Float32Array(4),
    bands: new Float32Array(4),
    subKick: 0,
    transient: 0,
    centroid: 0,
    wave,
    songPhase: 0,
    live: 0,
    progress: 0,
    time: 0,
    duration: 18,
  };
}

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

  private getCachedBuffers(trackId: string): { master?: AudioBuffer; stems?: Record<StemKey, AudioBuffer> } | null {
    const stemReady = STEM_KEYS.every((k) => this.bufferCache.has(`${trackId}:${STEM_ENDPOINT[k]}`));
    if (stemReady) {
      return {
        stems: {
          voc: this.bufferCache.get(`${trackId}:vocals`)!,
          drm: this.bufferCache.get(`${trackId}:drums`)!,
          bas: this.bufferCache.get(`${trackId}:bass`)!,
          syn: this.bufferCache.get(`${trackId}:other`)!,
        },
      };
    }
    const master = this.bufferCache.get(`${trackId}:master`);
    if (master) return { master };
    return null;
  }

  private createDeck(
    trackId: string,
    buffers: { master?: AudioBuffer; stems?: Record<StemKey, AudioBuffer> },
    startOffset: number,
  ): Deck | null {
    const ctx = this.ctx;
    const dest = this.sectionGain;
    if (!ctx || !dest) return null;

    const dsp = this.computeDsp();

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = dsp.hpFreq;

    const lowShelf = ctx.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 160;
    lowShelf.gain.value = dsp.bassDb;

    const midPeak = ctx.createBiquadFilter();
    midPeak.type = 'peaking';
    midPeak.frequency.value = 1100;
    midPeak.Q.value = 1.0;
    midPeak.gain.value = dsp.midDb;

    const highShelf = ctx.createBiquadFilter();
    highShelf.type = 'highshelf';
    highShelf.frequency.value = 4500;
    highShelf.gain.value = dsp.highDb;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = dsp.lpFreq;
    lp.Q.value = dsp.lpQ;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDriveCurve(dsp.drive);
    shaper.oversample = '2x';

    const dryDrive = ctx.createGain();
    dryDrive.gain.value = 1 - dsp.drive * 0.42;

    const wetDrive = ctx.createGain();
    wetDrive.gain.value = dsp.drive * 0.68;

    const postDrive = ctx.createGain();
    postDrive.gain.value = 1;

    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = dsp.delayTime;
    const delayFb = ctx.createGain();
    delayFb.gain.value = 0.36;
    const delayWet = ctx.createGain();
    delayWet.gain.value = dsp.delayMix;

    const trim = ctx.createGain();
    trim.gain.value = dsp.trimGain;

    const panner = ctx.createStereoPanner();
    panner.pan.value = dsp.pan;

    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    hp.connect(lowShelf);
    lowShelf.connect(midPeak);
    midPeak.connect(highShelf);
    highShelf.connect(lp);

    lp.connect(dryDrive);
    dryDrive.connect(postDrive);
    lp.connect(shaper);
    shaper.connect(wetDrive);
    wetDrive.connect(postDrive);

    postDrive.connect(trim);
    postDrive.connect(delay);
    delay.connect(delayFb);
    delayFb.connect(delay);
    delay.connect(delayWet);
    delayWet.connect(trim);

    trim.connect(panner);
    panner.connect(outGain);
    outGain.connect(dest);

    const stemGains = {} as Record<StemKey, GainNode>;
    const analysers = {} as Record<StemKey, AnalyserNode>;
    const sources: AudioBufferSourceNode[] = [];
    const separated = Boolean(buffers.stems);
    const duration = buffers.stems
      ? Math.min(...STEM_KEYS.map((k) => buffers.stems![k].duration))
      : buffers.master?.duration ?? 16;

    const { loopStart, loopEnd } = this.loopBounds(duration);
    const safeOffset = duration > 0 ? ((startOffset % duration) + duration) % duration : 0;
    const applyStems = this.section === 'studio';
    const startAt = ctx.currentTime + 0.015;

    if (buffers.stems) {
      for (const key of STEM_KEYS) {
        const src = ctx.createBufferSource();
        src.buffer = buffers.stems[key];
        src.loop = true;
        src.loopStart = loopStart;
        src.loopEnd = loopEnd;

        const gain = ctx.createGain();
        gain.gain.value = applyStems ? this.levelsState[key] : 1;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;

        src.connect(gain);
        gain.connect(analyser);
        analyser.connect(hp);
        src.start(startAt, safeOffset);

        sources.push(src);
        stemGains[key] = gain;
        analysers[key] = analyser;
      }
    } else if (buffers.master) {
      const src = ctx.createBufferSource();
      src.buffer = buffers.master;
      src.loop = true;
      src.loopStart = loopStart;
      src.loopEnd = loopEnd;

      const bandSpecs: Record<StemKey, { type: BiquadFilterType; freq: number; q: number }> = {
        bas: { type: 'lowpass', freq: 190, q: 0.75 },
        drm: { type: 'bandpass', freq: 520, q: 0.85 },
        voc: { type: 'bandpass', freq: 1900, q: 0.9 },
        syn: { type: 'highpass', freq: 4200, q: 0.75 },
      };

      for (const key of STEM_KEYS) {
        const filt = ctx.createBiquadFilter();
        filt.type = bandSpecs[key].type;
        filt.frequency.value = bandSpecs[key].freq;
        filt.Q.value = bandSpecs[key].q;

        const gain = ctx.createGain();
        gain.gain.value = applyStems ? this.levelsState[key] : 1;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;

        src.connect(filt);
        filt.connect(gain);
        gain.connect(analyser);
        analyser.connect(hp);

        stemGains[key] = gain;
        analysers[key] = analyser;
      }
      src.start(startAt, safeOffset);
      sources.push(src);
    } else {
      return null;
    }

    return {
      trackId,
      separated,
      duration,
      startedAt: startAt,
      offsetAtStart: safeOffset,
      loopStart,
      loopEnd,
      sources,
      stemGains,
      analysers,
      outGain,
      hp,
      lowShelf,
      midPeak,
      highShelf,
      lp,
      shaper,
      dryDrive,
      wetDrive,
      postDrive,
      delay,
      delayFb,
      delayWet,
      trim,
      panner,
      stopTimer: null,
    };
  }

  private currentOffset(): number {
    const deck = this.activeDeck;
    if (!deck || !this.ctx || deck.duration <= 0) return 0;
    const elapsed = Math.max(0, this.ctx.currentTime - deck.startedAt);
    const pos = deck.offsetAtStart + elapsed;
    if (pos < deck.loopEnd) return pos % deck.duration;
    const span = Math.max(0.2, deck.loopEnd - deck.loopStart);
    return deck.loopStart + ((pos - deck.loopStart) % span);
  }

  private mountDeck(next: Deck, xfadeS: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const prev = this.activeDeck;
    this.activeDeck = next;

    const now = ctx.currentTime;
    const inGain = next.outGain.gain;
    inGain.cancelScheduledValues(now);
    if (prev) {
      inGain.setValueCurveAtTime(curveSin(0, 1), now, xfadeS);
      this.fadeOutAndDispose(prev, xfadeS);
    } else {
      inGain.setValueCurveAtTime(curveSin(0.22, 1), now, FADE_IN_S);
    }

    if (this.masterGain && !this.muted) {
      const mg = this.masterGain.gain;
      if (mg.value < 0.99) {
        mg.cancelScheduledValues(now);
        mg.setValueCurveAtTime(curveSin(Math.max(0.22, mg.value), 1), now, FADE_IN_S);
      }
    }
    this.playing = true;
    this.emit();
  }

  public async loadTrack(track: Track, manualSwitch = false) {
    const isSame = this.track?.id === track.id;
    this.track = track;
    if (isSame && this.activeDeck?.trackId === track.id) return;

    const token = ++this.switchToken;
    this.loading = true;
    this.emit();

    const ctx = this.ensureContext();
    if (!ctx) {
      this.loading = false;
      this.emit();
      return;
    }

    if (!this.muted && this.armed && ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Unlocked via armAutoUnlock
      }
    }

    const masterBuf = await this.fetchBuffer(track.id, 'master');
    if (token !== this.switchToken) return;
    this.loading = false;

    if (masterBuf && ctx.state === 'running' && !this.muted) {
      const deck = this.createDeck(track.id, { master: masterBuf }, 0);
      if (deck) {
        this.mountDeck(deck, manualSwitch ? XFADE_MANUAL_S : XFADE_SECTION_S);
      }
    } else {
      this.emit();
    }

    if (track.stems.length === 4) {
      const decoded = await Promise.all(STEM_KEYS.map((k) => this.fetchBuffer(track.id, STEM_ENDPOINT[k])));
      if (token !== this.switchToken) return;
      if (decoded.every(Boolean)) {
        const stemBuffers = {
          voc: decoded[0]!,
          drm: decoded[1]!,
          bas: decoded[2]!,
          syn: decoded[3]!,
        };
        if (ctx.state === 'running' && !this.muted) {
          const offset = this.activeDeck?.trackId === track.id ? this.currentOffset() : 0;
          const stemDeck = this.createDeck(track.id, { stems: stemBuffers }, offset);
          if (stemDeck) {
            this.mountDeck(stemDeck, XFADE_MANUAL_S);
          }
        }
      }
    }
  }

  public async resume(explicitUserToggle = true): Promise<boolean> {
    if (explicitUserToggle) {
      this.muted = false;
      this.armed = true;
    }
    if (this.muted) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    if (ctx.state !== 'running') return false;

    const now = ctx.currentTime;
    if (this.masterGain) {
      const mg = this.masterGain.gain;
      mg.cancelScheduledValues(now);
      mg.setValueCurveAtTime(curveSin(Math.max(0.22, mg.value), 1), now, FADE_IN_S);
    }

    if (!this.activeDeck && this.track) {
      const buffers = this.getCachedBuffers(this.track.id);
      if (buffers) {
        const deck = this.createDeck(this.track.id, buffers, this.idleOffset);
        if (deck) {
          this.mountDeck(deck, FADE_IN_S);
          return true;
        }
      }
      void this.loadTrack(this.track, false);
    } else if (this.activeDeck) {
      this.playing = true;
      this.emit();
    }
    return true;
  }

  public mute() {
    this.idleOffset = this.progress().time;
    this.idleEpoch = performance.now() / 1000;
    this.muted = true;
    this.playing = false;
    const ctx = this.ctx;
    if (ctx && this.masterGain) {
      const now = ctx.currentTime;
      const mg = this.masterGain.gain;
      const cur = Math.max(0, mg.value);
      mg.cancelScheduledValues(now);
      if (cur > 0.001) {
        mg.setValueCurveAtTime(curveCos(cur, 0), now, FADE_PAUSE_S);
      } else {
        mg.setValueAtTime(0, now);
      }
    }
    this.emit();
  }

  public toggle(): boolean {
    if (this.muted || !this.playing) {
      void this.resume(true);
      return true;
    }
    this.mute();
    return false;
  }

  /** Click-free real seek inside the 16s extract; clears loop if seeking outside it. */
  public seek(ratio: number, autoPlay = true) {
    const clamped = Math.max(0, Math.min(0.992, ratio));
    if (this.loopState && (clamped < this.loopState.start - 0.005 || clamped > this.loopState.end + 0.005)) {
      this.loopState = null;
    }
    const dur = this.activeDeck?.duration ?? this.track?.extractSeconds ?? 16;
    const targetSec = clamped * dur;

    this.idleOffset = targetSec;
    this.idleEpoch = performance.now() / 1000;

    if (autoPlay && (this.muted || !this.playing)) {
      this.muted = false;
      this.armed = true;
      void this.resume(true);
    }

    if (!this.ctx || !this.track) return;
    const buffers = this.getCachedBuffers(this.track.id);
    if (!buffers || this.ctx.state !== 'running' || this.muted) return;

    const deck = this.createDeck(this.track.id, buffers, targetSec);
    if (deck) {
      this.mountDeck(deck, SEEK_FADE_S);
    }
  }

  /** Sets or clears a live loop selection (ratios 0..1) on the active extract. */
  public setLoop(startRatio: number | null, endRatio: number | null) {
    if (startRatio === null || endRatio === null) {
      this.loopState = null;
    } else {
      const a = Math.max(0, Math.min(0.95, Math.min(startRatio, endRatio)));
      const b = Math.max(a + 0.05, Math.min(1, Math.max(startRatio, endRatio)));
      this.loopState = { start: a, end: b };
    }

    const deck = this.activeDeck;
    if (!deck || !this.ctx) return;

    const cur = this.currentOffset();
    const { loopStart, loopEnd } = this.loopBounds(deck.duration);
    deck.loopStart = loopStart;
    deck.loopEnd = loopEnd;
    deck.offsetAtStart = cur;
    deck.startedAt = this.ctx.currentTime;

    for (const src of deck.sources) {
      try {
        src.loopStart = loopStart;
        src.loopEnd = loopEnd;
      } catch {
        // ignore
      }
    }

    if (this.loopState && (cur < loopStart || cur >= loopEnd - 0.08)) {
      this.seek(this.loopState.start, false);
    }
  }

  public getLoop(): Loop | null {
    return this.loopState ? { ...this.loopState } : null;
  }

  public setMixer(patch: Partial<Mixer>) {
    this.mixerState = { ...this.mixerState, ...patch };
    if (this.activeDeck) {
      this.applyDeckDsp(this.activeDeck, 0.09);
    }
  }

  public resetMixer() {
    this.mixerState = { ...DEFAULT_MIXER };
    if (this.activeDeck) {
      this.applyDeckDsp(this.activeDeck, 0.14);
    }
  }

  public setSection(section: SectionId) {
    if (this.section === section) return;
    this.section = section;
    const ctx = this.ctx;
    if (ctx && this.sectionGain) {
      const now = ctx.currentTime;
      const target = section === 'studio' ? ACTIVE_GAIN : AMBIENT_GAIN;
      const sg = this.sectionGain.gain;
      const cur = sg.value;
      sg.cancelScheduledValues(now);
      sg.setValueCurveAtTime(target > cur ? curveSin(cur, target) : curveCos(cur, target), now, XFADE_SECTION_S);
    }
    if (this.activeDeck) {
      this.applyDeckDsp(this.activeDeck, XFADE_SECTION_S);
      this.applyDeckStems(this.activeDeck, XFADE_SECTION_S);
    }
  }

  public setStage(stage: StageId) {
    if (this.stage === stage) return;
    this.stage = stage;
    if (this.activeDeck) {
      this.applyDeckDsp(this.activeDeck, XFADE_MANUAL_S);
      this.applyDeckStems(this.activeDeck, XFADE_MANUAL_S);
    }
  }

  public setTool(tool: ToolId) {
    if (this.tool === tool) return;
    this.tool = tool;
    if (this.activeDeck && this.stage === 'edit') {
      this.applyDeckDsp(this.activeDeck, XFADE_MANUAL_S);
    }
  }

  public setMode(mode: EngineMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    if (this.activeDeck && this.stage === 'generate') {
      this.applyDeckDsp(this.activeDeck, XFADE_MANUAL_S);
    }
  }

  public setLevels(levels: StemLevels) {
    this.levelsState = { ...levels };
    if (this.activeDeck) {
      this.applyDeckStems(this.activeDeck, FADE_PAUSE_S);
    }
  }

  /** Clean poly-synth note for interactive Keys & Strudel Code. */
  public triggerNote(midi: number, velocity = 0.78, durS = 0.28) {
    const ctx = this.ensureContext();
    const out = this.voiceGain;
    if (!ctx || !out) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(freq, now);

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(freq * 1.004, now);

    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    const baseCut = this.mixerState.fltOn ? Math.min(3600, this.mixerState.filterHz) : 3400;
    flt.frequency.setValueAtTime(Math.max(420, baseCut), now);
    flt.frequency.exponentialRampToValueAtTime(Math.max(260, baseCut * 0.35), now + durS);
    flt.Q.value = 2.2;

    const env = ctx.createGain();
    const amp = Math.max(0.08, Math.min(0.45, velocity * 0.34));
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(amp, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durS + 0.06);

    oscA.connect(flt);
    oscB.connect(flt);
    flt.connect(env);
    env.connect(out);

    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + durS + 0.08);
    oscB.stop(now + durS + 0.08);
  }

  /** Crisp 5-voice synthesized drum generator for interactive Drum Matrix & Strudel Code. */
  public triggerDrum(voice: Drum, accent = 0.85) {
    const ctx = this.ensureContext();
    const out = this.voiceGain;
    if (!ctx || !out) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const gain = Math.max(0.15, Math.min(1, accent));

    if (voice === 'kick') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(148, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      env.gain.setValueAtTime(0.8 * gain, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(env);
      env.connect(out);
      osc.start(now);
      osc.stop(now + 0.22);
      return;
    }

    if (voice === 'snare') {
      const src = ctx.createBufferSource();
      src.buffer = this.ensureNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1850;
      bp.Q.value = 0.8;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.48 * gain, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      src.connect(bp);
      bp.connect(env);
      env.connect(out);
      src.start(now);
      src.stop(now + 0.16);

      const body = ctx.createOscillator();
      const bEnv = ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(210, now);
      body.frequency.exponentialRampToValueAtTime(120, now + 0.07);
      bEnv.gain.setValueAtTime(0.32 * gain, now);
      bEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      body.connect(bEnv);
      bEnv.connect(out);
      body.start(now);
      body.stop(now + 0.11);
      return;
    }

    if (voice === 'clap') {
      const noise = this.ensureNoiseBuffer(ctx);
      for (let i = 0; i < 3; i++) {
        const t = now + i * 0.011;
        const src = ctx.createBufferSource();
        src.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1350;
        bp.Q.value = 1.1;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.36 * gain, t);
        env.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
        src.connect(bp);
        bp.connect(env);
        env.connect(out);
        src.start(t);
        src.stop(t + 0.1);
      }
      return;
    }

    if (voice === 'hat') {
      const src = ctx.createBufferSource();
      src.buffer = this.ensureNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7400;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.28 * gain, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      src.connect(hp);
      hp.connect(env);
      env.connect(out);
      src.start(now);
      src.stop(now + 0.065);
      return;
    }

    // perc
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(290, now + 0.08);
    env.gain.setValueAtTime(0.38 * gain, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(env);
    env.connect(out);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public dispose() {
    this.switchToken++;
    if (this.activeDeck) {
      this.fadeOutAndDispose(this.activeDeck, FADE_STOP_S);
      this.activeDeck = null;
    }
    this.playing = false;
    this.emit();
  }

  /** Real per-stem FFT RMS energy when playing, smooth harmonic pulse when muted/idle. */
  public levels(clockSec: number): StemLevels {
    const deck = this.activeDeck;
    if (deck && this.ctx?.state === 'running' && this.playing && !this.muted) {
      const readRms = (key: StemKey): number => {
        const analyser = deck.analysers[key];
        analyser.getFloatTimeDomainData(this.stemBuffer);
        let sum = 0;
        for (let i = 0; i < this.stemBuffer.length; i++) {
          const s = this.stemBuffer[i];
          sum += s * s;
        }
        const rms = Math.sqrt(sum / this.stemBuffer.length);
        return Math.min(1, rms * 4.4);
      };
      return {
        voc: readRms('voc'),
        drm: readRms('drm'),
        bas: readRms('bas'),
        syn: readRms('syn'),
      };
    }

    const beat = clockSec * 1.9;
    const kick = Math.pow(0.5 + 0.5 * Math.cos(beat * Math.PI * 2), 6);
    const pulse = (phase: number, speed: number) => 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(beat * speed + phase));
    return {
      voc: this.levelsState.voc * pulse(0.4, 1.3),
      drm: this.levelsState.drm * Math.max(0.18, kick),
      bas: this.levelsState.bas * pulse(1.7, 2.0),
      syn: this.levelsState.syn * pulse(3.1, 0.9),
    };
  }

  public progress(): { time: number; duration: number; ratio: number } {
    const deck = this.activeDeck;
    if (deck && this.ctx?.state === 'running' && this.playing && !this.muted && deck.duration > 0) {
      const time = this.currentOffset();
      return { time, duration: deck.duration, ratio: Math.min(1, Math.max(0, time / deck.duration)) };
    }
    const dur = this.track?.extractSeconds ?? 16;
    const elapsed = Math.max(0, performance.now() / 1000 - this.idleEpoch);
    let t: number;
    if (this.loopState) {
      const ls = this.loopState.start * dur;
      const le = this.loopState.end * dur;
      const span = Math.max(0.5, le - ls);
      t = ls + ((((this.idleOffset + elapsed - ls) % span) + span) % span);
    } else {
      t = (this.idleOffset + elapsed) % dur;
    }
    return { time: t, duration: dur, ratio: Math.min(1, Math.max(0, t / dur)) };
  }

  public peaks(): Peaks {
    const id = this.track?.id;
    if (!id) {
      return { master: null, stems: { voc: null, drm: null, bas: null, syn: null } };
    }
    return {
      master: this.peaksCache.get(`${id}:master`) ?? null,
      stems: {
        voc: this.peaksCache.get(`${id}:vocals`) ?? null,
        drm: this.peaksCache.get(`${id}:drums`) ?? null,
        bas: this.peaksCache.get(`${id}:bass`) ?? null,
        syn: this.peaksCache.get(`${id}:other`) ?? null,
      },
    };
  }
}

export const player = new Player();
