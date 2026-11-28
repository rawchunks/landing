import { extractUrl, type SeparatedStem, type Track } from './catalog';

export type Chapter = 'signal' | 'create' | 'stems' | 'studio' | 'direct' | 'own';
export const CHAPTERS: readonly Chapter[] = ['signal', 'create', 'stems', 'studio', 'direct', 'own'] as const;

export type Stem = 'voc' | 'drm' | 'bas' | 'syn';
export const STEMS: readonly Stem[] = ['voc', 'drm', 'bas', 'syn'] as const;

export type Drum = 'kick' | 'snare' | 'hat' | 'synth';
export type Tick = 'switch' | 'latch' | 'skip' | 'tap';

export interface Levels {
  voc: number;
  drm: number;
  bas: number;
  syn: number;
}

export interface Mixer {
  cutoff: number;
  drive: number;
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

export const DEFAULT_MIXER: Mixer = {
  cutoff: 1,
  drive: 0,
};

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

const FADE_IN_S = 0.14;
const FADE_PAUSE_S = 0.1;
const FADE_STOP_S = 0.28;
const XFADE_MANUAL_S = 0.3;
const XFADE_UPGRADE_S = 0.26;
const SEEK_FADE_S = 0.028;
const ACTIVE_GAIN = 0.88;
const TICK_GAIN = ACTIVE_GAIN * Math.pow(10, -18 / 20);
const RATE_MIN = 0.25;
const RATE_MAX = 2.2;
const RATE_HOLD_MS = 140;

const TICK_PITCH = [0.97, 1.0, 1.035, 0.99] as const;
const EMPTY_PEAKS = new Float32Array(PEAK_BARS);

const STEM_ENDPOINT: Record<Stem, SeparatedStem> = {
  voc: 'vocals',
  drm: 'drums',
  bas: 'bass',
  syn: 'other',
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function logBand(v: number): number {
  return clamp((20 * Math.log10(Math.max(v, 1e-5)) + 90) / 70, 0, 1);
}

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
  const k = 1 + amount * 26;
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
  rateChangedAt: number;
  posAtRateChange: number;
  rate: number;
  loopStart: number;
  loopEnd: number;
  sources: AudioBufferSourceNode[];
  stemGains: Record<Stem, GainNode>;
  analysers: Record<Stem, AnalyserNode>;
  outGain: GainNode;
  hp: BiquadFilterNode;
  lp: BiquadFilterNode;
  shaper: WaveShaperNode;
  dryDrive: GainNode;
  wetDrive: GainNode;
  postDrive: GainNode;
  stopTimer: number | null;
}

interface Dsp {
  hpFreq: number;
  lpFreq: number;
  lpQ: number;
  drive: number;
}

class Player {
  private ctx: AudioContext | null = null;
  private busGain: GainNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private tickGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeDeck: Deck | null = null;
  private fadeOutDeck: Deck | null = null;

  private bufferCache = new Map<string, AudioBuffer>();
  private inflight = new Map<string, Promise<AudioBuffer | null>>();
  private peaksCache = new Map<string, Float32Array>();

  // Preallocated zero-GC telemetry buffers
  private stemTimeBuf = new Float32Array(256);
  private freqDbBuf = new Float32Array(128);
  private prevMagBuf = new Float32Array(128);
  private masterTimeBytes = new Uint8Array(256);

  private track: Track | null = null;
  private stemsMuted: Record<Stem, boolean> = {
    voc: false,
    drm: false,
    bas: false,
    syn: false,
  };
  private solo: Stem | null = null;
  private mixerState: Mixer = { ...DEFAULT_MIXER };
  private loopState: Loop = { start: 0, end: 1, active: false };

  private targetRate = 1;
  private rateSetAt = 0;
  private pausedOffset = 0;

  private subAvg = 0;
  private subKickEnv = 0;
  private transientEnv = 0;
  private lastTelemetryMs = 0;
  private tickVariant = 0;
  private peaksVersion = 0;

  private armed = true;
  private muted = false;
  private playing = false;
  private loading = false;
  private loadingTrackId: string | null = null;
  private pendingAutoPlay = false;
  private switchToken = 0;
  private gestureBound = false;
  private listeners = new Set<(s: State) => void>();

  public get state(): State {
    return {
      armed: this.armed,
      playing: this.playing && !this.muted,
      loading: this.loading,
      muted: this.muted,
      separated: Boolean(this.activeDeck?.separated),
      stemCount: this.activeDeck?.separated ? 4 : (this.track?.stems.length ?? 0),
      trackId: this.track?.id ?? null,
      stemsMuted: { ...this.stemsMuted },
      solo: this.solo,
      mixer: { ...this.mixerState },
      loop: { ...this.loopState },
      peaksVersion: this.peaksVersion,
    };
  }

  public subscribe(fn: (s: State) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    const snap = this.state;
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

      const busGain = ctx.createGain();
      busGain.gain.value = ACTIVE_GAIN;

      const masterAnalyser = ctx.createAnalyser();
      masterAnalyser.fftSize = 256;
      masterAnalyser.smoothingTimeConstant = 0.78;
      masterAnalyser.minDecibels = -90;
      masterAnalyser.maxDecibels = -10;

      const masterGain = ctx.createGain();
      masterGain.gain.value = 0;

      busGain.connect(masterAnalyser);
      masterAnalyser.connect(masterGain);
      masterGain.connect(ctx.destination);

      const voiceGain = ctx.createGain();
      voiceGain.gain.value = 0.46;
      voiceGain.connect(ctx.destination);

      const tickGain = ctx.createGain();
      tickGain.gain.value = TICK_GAIN;
      tickGain.connect(ctx.destination);

      this.ctx = ctx;
      this.busGain = busGain;
      this.masterAnalyser = masterAnalyser;
      this.masterGain = masterGain;
      this.voiceGain = voiceGain;
      this.tickGain = tickGain;
    }
    return this.ctx;
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const len = Math.floor(ctx.sampleRate * 0.4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let s = 0x51a7c319;
    for (let i = 0; i < len; i++) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      data[i] = ((s >>> 0) / 0xffffffff) * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  /** Pre-warms Web Audio on first user gesture without auto-toggling playback behind explicit controls. */
  public armAutoUnlock() {
    if (this.gestureBound || typeof window === 'undefined') return;
    this.gestureBound = true;
    const warm = () => {
      if (this.muted || !this.armed) return;
      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {
          // Gesture may not satisfy autoplay on passive key events
        });
      }
    };
    window.addEventListener('pointerdown', warm, { passive: true });
    window.addEventListener('keydown', warm, { passive: true });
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
        this.peaksVersion++;
        if (this.track?.id === trackId && stem === 'master') {
          this.emit();
        }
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

  private computeDsp(): Dsp {
    const cutoffNorm = clamp(this.mixerState.cutoff, 0, 1);
    const mixerDrive = clamp(this.mixerState.drive, 0, 1);

    const lpFreq = cutoffNorm >= 0.995 ? 20000 : 220 * Math.pow(20000 / 220, cutoffNorm);
    const lpQ = 0.707 + (1 - cutoffNorm) * 3.6;

    return {
      hpFreq: 20,
      lpFreq: clamp(lpFreq, 180, 20000),
      lpQ: clamp(lpQ, 0.5, 9),
      drive: clamp(mixerDrive * 0.85, 0, 1),
    };
  }

  private effectiveStemGain(stem: Stem): number {
    if (this.solo !== null) return this.solo === stem ? 1 : 0;
    return this.stemsMuted[stem] ? 0 : 1;
  }

  private loopBounds(duration: number): { loopStart: number; loopEnd: number } {
    if (!this.loopState.active || duration <= 0) {
      return { loopStart: 0, loopEnd: duration };
    }
    const start = clamp(this.loopState.start * duration, 0, Math.max(0, duration - 0.5));
    const end = clamp(this.loopState.end * duration, start + 0.5, duration);
    return { loopStart: start, loopEnd: end };
  }

  private applyDeckDsp(deck: Deck, durationS: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const dsp = this.computeDsp();
    const tau = Math.max(0.02, durationS * 0.3);

    deck.hp.frequency.cancelScheduledValues(now);
    deck.hp.frequency.setTargetAtTime(dsp.hpFreq, now, tau);

    deck.lp.frequency.cancelScheduledValues(now);
    deck.lp.frequency.setTargetAtTime(dsp.lpFreq, now, tau);
    deck.lp.Q.cancelScheduledValues(now);
    deck.lp.Q.setTargetAtTime(dsp.lpQ, now, tau);

    deck.shaper.curve = makeDriveCurve(dsp.drive);
    deck.dryDrive.gain.cancelScheduledValues(now);
    deck.dryDrive.gain.setTargetAtTime(1 - dsp.drive * 0.4, now, tau);
    deck.wetDrive.gain.cancelScheduledValues(now);
    deck.wetDrive.gain.setTargetAtTime(dsp.drive * 0.65, now, tau);
  }

  private applyDeckStems(deck: Deck, durationS = FADE_PAUSE_S) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const key of STEMS) {
      const g = deck.stemGains[key].gain;
      const target = this.effectiveStemGain(key);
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
        // ignore stopped nodes
      }
    }
    const nodes: AudioNode[] = [
      deck.outGain,
      deck.hp,
      deck.lp,
      deck.shaper,
      deck.dryDrive,
      deck.wetDrive,
      deck.postDrive,
      ...STEMS.map((k) => deck.stemGains[k]),
      ...STEMS.map((k) => deck.analysers[k]),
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

  private getCachedBuffers(trackId: string): { master?: AudioBuffer; stems?: Record<Stem, AudioBuffer> } | null {
    const stemReady = STEMS.every((k) => this.bufferCache.has(`${trackId}:${STEM_ENDPOINT[k]}`));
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
    buffers: { master?: AudioBuffer; stems?: Record<Stem, AudioBuffer> },
    startOffset: number,
  ): Deck | null {
    const ctx = this.ctx;
    const dest = this.busGain;
    if (!ctx || !dest) return null;

    const dsp = this.computeDsp();

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = dsp.hpFreq;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = dsp.lpFreq;
    lp.Q.value = dsp.lpQ;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDriveCurve(dsp.drive);
    shaper.oversample = '2x';

    const dryDrive = ctx.createGain();
    dryDrive.gain.value = 1 - dsp.drive * 0.4;

    const wetDrive = ctx.createGain();
    wetDrive.gain.value = dsp.drive * 0.65;

    const postDrive = ctx.createGain();
    postDrive.gain.value = 1;

    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    hp.connect(lp);

    lp.connect(dryDrive);
    dryDrive.connect(postDrive);
    lp.connect(shaper);
    shaper.connect(wetDrive);
    wetDrive.connect(postDrive);

    postDrive.connect(outGain);
    outGain.connect(dest);

    const stemGains = {} as Record<Stem, GainNode>;
    const analysers = {} as Record<Stem, AnalyserNode>;
    const sources: AudioBufferSourceNode[] = [];
    const separated = Boolean(buffers.stems);
    const duration = buffers.stems
      ? Math.min(...STEMS.map((k) => buffers.stems![k].duration))
      : buffers.master?.duration ?? 18;

    const { loopStart, loopEnd } = this.loopBounds(duration);
    const safeOffset = duration > 0 ? ((startOffset % duration) + duration) % duration : 0;
    const startAt = ctx.currentTime + 0.014;
    const rate = this.targetRate;

    if (buffers.stems) {
      for (const key of STEMS) {
        const src = ctx.createBufferSource();
        src.buffer = buffers.stems[key];
        src.loop = true;
        src.loopStart = loopStart;
        src.loopEnd = loopEnd;
        src.playbackRate.value = rate;

        const gain = ctx.createGain();
        gain.gain.value = this.effectiveStemGain(key);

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
      src.playbackRate.value = rate;

      const bandSpecs: Record<Stem, { type: BiquadFilterType; freq: number; q: number }> = {
        bas: { type: 'lowpass', freq: 190, q: 0.75 },
        drm: { type: 'bandpass', freq: 520, q: 0.85 },
        voc: { type: 'bandpass', freq: 1900, q: 0.9 },
        syn: { type: 'highpass', freq: 4200, q: 0.75 },
      };

      for (const key of STEMS) {
        const filt = ctx.createBiquadFilter();
        filt.type = bandSpecs[key].type;
        filt.frequency.value = bandSpecs[key].freq;
        filt.Q.value = bandSpecs[key].q;

        const gain = ctx.createGain();
        gain.gain.value = this.effectiveStemGain(key);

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
      rateChangedAt: startAt,
      posAtRateChange: safeOffset,
      rate,
      loopStart,
      loopEnd,
      sources,
      stemGains,
      analysers,
      outGain,
      hp,
      lp,
      shaper,
      dryDrive,
      wetDrive,
      postDrive,
      stopTimer: null,
    };
  }

  private advanceOffset(deck: Deck, pos: number, delta: number): number {
    if (deck.duration <= 0) return 0;
    const next = pos + delta;
    if (next < deck.loopEnd) return ((next % deck.duration) + deck.duration) % deck.duration;
    const span = Math.max(0.2, deck.loopEnd - deck.loopStart);
    return deck.loopStart + ((((next - deck.loopStart) % span) + span) % span);
  }

  private currentOffset(): number {
    const deck = this.activeDeck;
    if (!deck || !this.ctx || deck.duration <= 0) return this.pausedOffset;
    const elapsed = Math.max(0, this.ctx.currentTime - deck.rateChangedAt);
    return this.advanceOffset(deck, deck.posAtRateChange, elapsed * deck.rate);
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
      inGain.setValueCurveAtTime(curveSin(0.2, 1), now, FADE_IN_S);
    }

    if (this.masterGain && !this.muted) {
      const mg = this.masterGain.gain;
      if (mg.value < 0.99) {
        mg.cancelScheduledValues(now);
        mg.setValueCurveAtTime(curveSin(Math.max(0.2, mg.value), 1), now, FADE_IN_S);
      }
    }
    this.playing = true;
    this.emit();
  }

  public async loadTrack(track: Track, autoPlay = false) {
    const isSame = this.track?.id === track.id;
    const shouldPlay = autoPlay || (this.playing && !this.muted);
    this.track = track;
    if (autoPlay) {
      this.muted = false;
      this.armed = true;
    }

    if (isSame && this.activeDeck?.trackId === track.id) {
      if (autoPlay && !this.playing) {
        await this.resume(true);
      }
      return;
    }

    if (isSame && this.loadingTrackId === track.id) {
      if (autoPlay) {
        this.pendingAutoPlay = true;
        const ctx = this.ensureContext();
        if (ctx && ctx.state === 'suspended') {
          void ctx.resume().catch(() => {
            // Unlocked on explicit gesture
          });
        }
      }
      return;
    }

    const token = ++this.switchToken;
    this.loadingTrackId = track.id;
    this.pendingAutoPlay = autoPlay;
    this.pausedOffset = 0;
    this.loading = true;
    this.emit();

    const ctx = this.ensureContext();
    if (!ctx) {
      this.loading = false;
      this.loadingTrackId = null;
      this.pendingAutoPlay = false;
      this.emit();
      return;
    }

    if (shouldPlay && ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Unlocked on explicit user gesture
      }
    }

    const masterBuf = await this.fetchBuffer(track.id, 'master');
    if (token !== this.switchToken) return;
    this.loading = false;
    this.loadingTrackId = null;
    const wantPlay = autoPlay || this.pendingAutoPlay || this.playing;
    this.pendingAutoPlay = false;

    const canPlayNow = wantPlay && !this.muted && ctx.state === 'running';
    if (masterBuf && canPlayNow) {
      const cached = this.getCachedBuffers(track.id) ?? { master: masterBuf };
      const deck = this.createDeck(track.id, cached, 0);
      if (deck) {
        this.mountDeck(deck, XFADE_MANUAL_S);
      }
    } else {
      if (this.activeDeck && this.activeDeck.trackId !== track.id) {
        this.fadeOutAndDispose(this.activeDeck, FADE_PAUSE_S);
        this.activeDeck = null;
      }
      this.emit();
    }

    // Stage 2: Progressive true 4-stem upgrade
    if (track.stems.length === 4) {
      const decoded = await Promise.all(STEMS.map((k) => this.fetchBuffer(track.id, STEM_ENDPOINT[k])));
      if (token !== this.switchToken) return;
      if (decoded.every(Boolean)) {
        const stemBuffers: Record<Stem, AudioBuffer> = {
          voc: decoded[0]!,
          drm: decoded[1]!,
          bas: decoded[2]!,
          syn: decoded[3]!,
        };
        if (this.playing && !this.muted && ctx.state === 'running' && this.activeDeck && !this.activeDeck.separated) {
          const offset = this.activeDeck.trackId === track.id ? this.currentOffset() : 0;
          const stemDeck = this.createDeck(track.id, { stems: stemBuffers }, offset);
          if (stemDeck) {
            this.mountDeck(stemDeck, XFADE_UPGRADE_S);
          }
        } else {
          this.emit();
        }
      }
    }
  }

  private async resume(explicitUserToggle = true): Promise<boolean> {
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
      mg.setValueCurveAtTime(curveSin(Math.max(0.2, mg.value), 1), now, FADE_IN_S);
    }

    if (this.track) {
      const buffers = this.getCachedBuffers(this.track.id);
      if (buffers) {
        const deck = this.createDeck(this.track.id, buffers, this.pausedOffset);
        if (deck) {
          this.mountDeck(deck, FADE_IN_S);
          return true;
        }
      }
      void this.loadTrack(this.track, true);
      return true;
    }
    return false;
  }

  private pause() {
    this.pausedOffset = this.currentOffset();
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
    if (this.activeDeck) {
      this.fadeOutAndDispose(this.activeDeck, FADE_PAUSE_S);
      this.activeDeck = null;
    }
    this.emit();
  }

  public togglePlay(): boolean {
    if (this.muted || !this.playing) {
      void this.resume(true);
      return true;
    }
    this.pause();
    return false;
  }

  public setPlaying(next: boolean) {
    if (next) {
      void this.resume(true);
    } else if (this.playing || !this.muted) {
      this.pause();
    }
  }

  public seek(ratio: number, autoPlay = true) {
    const clamped = clamp(ratio, 0, 0.992);
    if (
      this.loopState.active &&
      (clamped < this.loopState.start - 0.005 || clamped > this.loopState.end + 0.005)
    ) {
      this.loopState = { start: 0, end: 1, active: false };
    }
    const dur = this.activeDeck?.duration ?? this.track?.extractSeconds ?? 18;
    const targetSec = clamped * dur;
    this.pausedOffset = targetSec;

    if (autoPlay && (this.muted || !this.playing)) {
      this.muted = false;
      this.armed = true;
      void this.resume(true);
      return;
    }

    if (!this.ctx || !this.track) {
      this.emit();
      return;
    }
    const buffers = this.getCachedBuffers(this.track.id);
    if (!buffers || this.ctx.state !== 'running' || this.muted || !this.playing) {
      this.emit();
      return;
    }

    const deck = this.createDeck(this.track.id, buffers, targetSec);
    if (deck) {
      this.mountDeck(deck, SEEK_FADE_S);
    }
  }

  /** Real playbackRate scratch/scrub clamped [0.25, 2.2], smoothly settling back to 1.0 on release. */
  public setRate(rate: number) {
    const next = clamp(rate, RATE_MIN, RATE_MAX);
    this.targetRate = next;
    this.rateSetAt = typeof performance !== 'undefined' ? performance.now() : 0;

    const deck = this.activeDeck;
    const ctx = this.ctx;
    if (!deck || !ctx) return;

    const now = ctx.currentTime;
    const elapsed = Math.max(0, now - deck.rateChangedAt);
    deck.posAtRateChange = this.advanceOffset(deck, deck.posAtRateChange, elapsed * deck.rate);
    deck.rateChangedAt = now;
    deck.rate = next;

    const tau = Math.abs(next - 1) < 0.005 ? 0.065 : 0.022;
    for (const src of deck.sources) {
      try {
        src.playbackRate.cancelScheduledValues(now);
        src.playbackRate.setTargetAtTime(next, now, tau);
      } catch {
        // ignore
      }
    }
  }

  public toggleStem(stem: Stem) {
    if (this.solo !== null) {
      if (this.solo === stem) {
        this.solo = null;
      } else {
        for (const k of STEMS) {
          this.stemsMuted[k] = k !== this.solo && k !== stem;
        }
        this.solo = null;
      }
    } else {
      this.stemsMuted[stem] = !this.stemsMuted[stem];
    }
    if (this.activeDeck) {
      this.applyDeckStems(this.activeDeck, FADE_PAUSE_S);
    }
    this.emit();
  }

  public soloStem(stem: Stem) {
    this.solo = this.solo === stem ? null : stem;
    if (this.activeDeck) {
      this.applyDeckStems(this.activeDeck, FADE_PAUSE_S);
    }
    this.emit();
  }

  public setMixer(patch: Partial<Mixer>) {
    this.mixerState = {
      cutoff: patch.cutoff !== undefined ? clamp(patch.cutoff, 0, 1) : this.mixerState.cutoff,
      drive: patch.drive !== undefined ? clamp(patch.drive, 0, 1) : this.mixerState.drive,
    };
    if (this.activeDeck) {
      this.applyDeckDsp(this.activeDeck, 0.065);
    }
    this.emit();
  }

  public setLoop(start: number, end: number) {
    const a = clamp(Math.min(start, end), 0, 0.94);
    const b = clamp(Math.max(start, end), a + 0.06, 1);
    this.loopState = { start: a, end: b, active: true };
    this.applyLoopToDeck();
    this.emit();
  }

  public clearLoop() {
    if (!this.loopState.active) return;
    this.loopState = { start: 0, end: 1, active: false };
    this.applyLoopToDeck();
    this.emit();
  }

  private applyLoopToDeck() {
    const deck = this.activeDeck;
    if (!deck || !this.ctx) return;
    const cur = this.currentOffset();
    const { loopStart, loopEnd } = this.loopBounds(deck.duration);
    deck.loopStart = loopStart;
    deck.loopEnd = loopEnd;
    deck.posAtRateChange = cur;
    deck.rateChangedAt = this.ctx.currentTime;

    for (const src of deck.sources) {
      try {
        src.loopStart = loopStart;
        src.loopEnd = loopEnd;
      } catch {
        // ignore
      }
    }
    if (this.loopState.active && (cur < loopStart || cur >= loopEnd - 0.06)) {
      this.seek(this.loopState.start, false);
    }
  }

  /** Real procedural Web Audio 4-voice drum & synth hit generator. */
  public triggerDrum(drum: Drum, accent = 0.86) {
    const ctx = this.ensureContext();
    const out = this.voiceGain;
    if (!ctx || !out) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const gain = clamp(accent, 0.15, 1);

    if (drum === 'kick') {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(152, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      env.gain.setValueAtTime(0.84 * gain, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(env);
      env.connect(out);
      osc.start(now);
      osc.stop(now + 0.24);

      const click = ctx.createOscillator();
      const cEnv = ctx.createGain();
      click.type = 'triangle';
      click.frequency.setValueAtTime(2200, now);
      click.frequency.exponentialRampToValueAtTime(320, now + 0.012);
      cEnv.gain.setValueAtTime(0.26 * gain, now);
      cEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.016);
      click.connect(cEnv);
      cEnv.connect(out);
      click.start(now);
      click.stop(now + 0.02);
      return;
    }

    if (drum === 'snare') {
      const src = ctx.createBufferSource();
      src.buffer = this.ensureNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1900;
      bp.Q.value = 0.85;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.5 * gain, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.145);
      src.connect(bp);
      bp.connect(env);
      env.connect(out);
      src.start(now);
      src.stop(now + 0.16);

      const body = ctx.createOscillator();
      const bEnv = ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(215, now);
      body.frequency.exponentialRampToValueAtTime(118, now + 0.075);
      bEnv.gain.setValueAtTime(0.34 * gain, now);
      bEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      body.connect(bEnv);
      bEnv.connect(out);
      body.start(now);
      body.stop(now + 0.11);
      return;
    }

    if (drum === 'hat') {
      const src = ctx.createBufferSource();
      src.buffer = this.ensureNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7600;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.3 * gain, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.058);
      src.connect(hp);
      hp.connect(env);
      env.connect(out);
      src.start(now);
      src.stop(now + 0.068);
      return;
    }

    this.triggerNote(60, gain * 0.88, 0.24);
    this.triggerNote(67, gain * 0.62, 0.22);
    this.triggerNote(74, gain * 0.5, 0.2);
  }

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
    const baseCut = 480 + this.mixerState.cutoff * 3100;
    flt.frequency.setValueAtTime(baseCut, now);
    flt.frequency.exponentialRampToValueAtTime(Math.max(260, baseCut * 0.34), now + durS);
    flt.Q.value = 2.4;

    const env = ctx.createGain();
    const amp = clamp(velocity * 0.32, 0.06, 0.4);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(amp, now + 0.007);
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

  /** Four dry 15-55ms procedural mechanical hardware clicks (-18 dB below music, silent when muted). */
  public playTick(kind: Tick) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    const out = this.tickGain;
    if (!ctx || !out) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // ignore if called outside user activation
      });
      return;
    }

    const now = ctx.currentTime;
    const pitch = TICK_PITCH[this.tickVariant++ & 3];
    const noise = this.ensureNoiseBuffer(ctx);

    const fireClick = (offsetS: number, freqHz: number, q: number, durS: number, amp: number) => {
      const t = now + offsetS;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freqHz * pitch;
      bp.Q.value = q;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(amp, t + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, t + durS);
      src.connect(bp);
      bp.connect(env);
      env.connect(out);
      src.start(t);
      src.stop(t + durS + 0.006);
    };

    if (kind === 'tap') {
      fireClick(0, 2800, 2.4, 0.016, 0.72);
      return;
    }

    if (kind === 'switch') {
      fireClick(0, 1950, 2.0, 0.014, 0.65);
      fireClick(0.01, 3400, 2.6, 0.016, 0.8);
      return;
    }

    if (kind === 'skip') {
      fireClick(0, 1600, 1.9, 0.018, 0.72);
      fireClick(0.016, 3100, 2.8, 0.02, 0.6);
      return;
    }

    fireClick(0, 2400, 2.2, 0.02, 0.78);
    const body = ctx.createOscillator();
    const bEnv = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(240 * pitch, now);
    body.frequency.exponentialRampToValueAtTime(92 * pitch, now + 0.036);
    bEnv.gain.setValueAtTime(0.55, now);
    bEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.044);
    body.connect(bEnv);
    bEnv.connect(out);
    body.start(now);
    body.stop(now + 0.052);
  }

  /** Zero-allocation telemetry read for the 3D WebGL stage. Honest zeros when paused or muted. */
  public readTelemetry(out: Telemetry) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
    const dt = this.lastTelemetryMs > 0 ? clamp((nowMs - this.lastTelemetryMs) / 1000, 0.001, 0.1) : 0.016;
    this.lastTelemetryMs = nowMs;

    if (
      this.activeDeck &&
      Math.abs(this.targetRate - 1) > 0.002 &&
      nowMs - this.rateSetAt > RATE_HOLD_MS
    ) {
      this.setRate(1);
    }

    const deck = this.activeDeck;
    const ctx = this.ctx;
    const analyser = this.masterAnalyser;
    const live = Boolean(deck && ctx && analyser && ctx.state === 'running' && this.playing && !this.muted);

    if (!live || !deck || !ctx || !analyser) {
      out.live = 0;
      out.stems[0] = 0;
      out.stems[1] = 0;
      out.stems[2] = 0;
      out.stems[3] = 0;
      out.bands[0] = 0;
      out.bands[1] = 0;
      out.bands[2] = 0;
      out.bands[3] = 0;
      out.subKick = 0;
      out.transient = 0;
      out.centroid = 0;
      out.wave.fill(128);
      this.subAvg = 0;
      this.subKickEnv = 0;
      this.transientEnv = 0;
      this.prevMagBuf.fill(0);

      const dur = deck?.duration ?? this.track?.extractSeconds ?? 18;
      const t = clamp(this.pausedOffset, 0, dur);
      out.time = t;
      out.duration = dur;
      out.progress = dur > 0 ? t / dur : 0;
      out.songPhase = out.progress;
      return;
    }

    out.live = 1;

    // Per-stem RMS in exact contract order: [drm, bas, voc, syn]
    out.stems[0] = this.readStemRms(deck.analysers.drm);
    out.stems[1] = this.readStemRms(deck.analysers.bas);
    out.stems[2] = this.readStemRms(deck.analysers.voc);
    out.stems[3] = this.readStemRms(deck.analysers.syn);

    // Master FFT & 128-byte time-domain wave
    analyser.getFloatFrequencyData(this.freqDbBuf);
    analyser.getByteTimeDomainData(this.masterTimeBytes);
    for (let i = 0; i < 128; i++) {
      out.wave[i] = this.masterTimeBytes[i << 1];
    }

    let subSum = 0;
    let bassSum = 0;
    let midSum = 0;
    let highSum = 0;
    let weightedBin = 0;
    let totalMag = 0;
    let flux = 0;

    for (let i = 1; i < 96; i++) {
      const db = this.freqDbBuf[i];
      const mag = Number.isFinite(db) ? Math.pow(10, db / 20) : 0;
      const diff = mag - this.prevMagBuf[i];
      if (diff > 0 && i <= 64) flux += diff;
      this.prevMagBuf[i] = mag;

      weightedBin += i * mag;
      totalMag += mag;

      if (i === 1) subSum += mag;
      if (i >= 1 && i <= 3) bassSum += mag;
      if (i >= 4 && i <= 16) midSum += mag;
      if (i >= 17 && i <= 64) highSum += mag;
    }

    const sub = logBand(subSum);
    const bass = logBand(bassSum / 3);
    const mid = logBand(midSum / 13);
    const high = logBand(highSum / 48);

    out.bands[0] = sub;
    out.bands[1] = bass;
    out.bands[2] = mid;
    out.bands[3] = high;

    const subDelta = Math.max(0, sub - this.subAvg);
    this.subAvg += (sub - this.subAvg) * (1 - Math.exp(-4.5 * dt));
    const rawKick = clamp(subDelta * 4.0 + Math.max(0, sub - 0.72) * 1.2, 0, 1);
    const kickLambda = rawKick > this.subKickEnv ? 52 : 10;
    this.subKickEnv = rawKick + (this.subKickEnv - rawKick) * Math.exp(-kickLambda * dt);

    const rawTrans = clamp(flux * 1.85, 0, 1);
    const transLambda = rawTrans > this.transientEnv ? 60 : 13;
    this.transientEnv = rawTrans + (this.transientEnv - rawTrans) * Math.exp(-transLambda * dt);

    out.subKick = this.subKickEnv;
    out.transient = this.transientEnv;
    out.centroid = totalMag > 1e-6 ? clamp(weightedBin / totalMag / 64, 0, 1) : 0;

    const time = this.currentOffset();
    const dur = deck.duration > 0 ? deck.duration : 18;
    out.time = time;
    out.duration = dur;
    out.progress = clamp(time / dur, 0, 1);
    if (this.loopState.active) {
      const span = Math.max(0.2, deck.loopEnd - deck.loopStart);
      out.songPhase = clamp((time - deck.loopStart) / span, 0, 1);
    } else {
      out.songPhase = out.progress;
    }
  }

  private readStemRms(analyser: AnalyserNode): number {
    analyser.getFloatTimeDomainData(this.stemTimeBuf);
    let sum = 0;
    const len = this.stemTimeBuf.length;
    for (let i = 0; i < len; i++) {
      const s = this.stemTimeBuf[i];
      sum += s * s;
    }
    return clamp(Math.sqrt(sum / len) * 4.4, 0, 1);
  }

  public peaks(stem?: Stem): Float32Array {
    const id = this.track?.id;
    if (!id) return EMPTY_PEAKS;
    if (stem) {
      const stemPeaks = this.peaksCache.get(`${id}:${STEM_ENDPOINT[stem]}`);
      if (stemPeaks) return stemPeaks;
    }
    return this.peaksCache.get(`${id}:master`) ?? EMPTY_PEAKS;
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
}

export const player = new Player();
