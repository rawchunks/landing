import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { creatorLabel, fetchCatalog, type Track } from './catalog';
import {
  CHAPTERS,
  player,
  STEMS,
  type Chapter,
  type Drum,
  type Loop,
  type Mixer,
  type State,
  type Stem,
  type Tick,
} from './audio';
import {
  frame,
  seedHash,
  syncPeaks,
  type CreateFocus,
  type CutStyle,
  type OwnTab,
  type StudioTab,
} from '../scene/bridge';

export type { CreateFocus, StudioTab, CutStyle, OwnTab };

export interface Studio {
  tracks: readonly Track[];
  videoTracks: readonly Track[];
  activeVideoTrack: Track | null;
  marketTracks: readonly Track[];
  totalPublished: number;
  trackIndex: number;
  activeTrack: Track | null;
  chapter: Chapter;
  setChapter: (chapter: Chapter) => void;
  createFocus: CreateFocus;
  setCreateFocus: (focus: CreateFocus) => void;
  studioTab: StudioTab;
  setStudioTab: (tab: StudioTab) => void;
  cutStyle: CutStyle;
  setCutStyle: (style: CutStyle) => void;
  ownTab: OwnTab;
  setOwnTab: (tab: OwnTab) => void;
  apiIndex: number;
  setApiIndex: (index: number) => void;
  playing: boolean;
  muted: boolean;
  togglePlay: () => void;
  selectTrack: (index: number, autoPlay?: boolean) => void;
  playTrack: (track: Track, autoPlay?: boolean) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  stemsMuted: Record<Stem, boolean>;
  solo: Stem | null;
  toggleStem: (stem: Stem) => void;
  soloStem: (stem: Stem) => void;
  mixer: Mixer;
  setMixer: (patch: Partial<Mixer>) => void;
  loop: Loop;
  setLoop: (start: number, end: number) => void;
  clearLoop: () => void;
  triggerDrum: (drum: Drum, accent?: number) => void;
  triggerNote: (midi: number, velocity?: number, durS?: number) => void;
  seek: (ratio: number, autoPlay?: boolean) => void;
  setRate: (rate: number) => void;
  playTick: (kind: Tick) => void;
  paused: boolean;
  togglePaused: () => void;
  reduced: boolean;
  prices: readonly [number, number, number];
  activePrice: number;
  setActivePrice: (price: number) => void;
  stemCount: number;
}

const Context = createContext<Studio | null>(null);

const BASE_PRICES: readonly [number, number, number] = [5, 15, 50];
const PRICE_POOL: readonly number[] = [25, 100, 2, 10, 250, 3, 1, 500, 1000];
const PRICE_RATIO = 1.8;

/** Returns exactly 3 cleanly spaced license prices, preventing near-duplicate collisions like $5 | $6. */
export function pricePresets(licensePrice: number): [number, number, number] {
  const p = Number.isFinite(licensePrice) && licensePrice > 0 ? Math.round(licensePrice * 100) / 100 : 0;
  if (p <= 0) return [BASE_PRICES[0], BASE_PRICES[1], BASE_PRICES[2]];

  const spaced = (a: number, b: number) => Math.max(a, b) / Math.min(a, b) > PRICE_RATIO;
  const kept = BASE_PRICES.filter((v) => spaced(v, p));

  if (kept.length === 3) {
    let closestIdx = 0;
    let closestDist = Infinity;
    for (let i = 0; i < kept.length; i++) {
      const dist = Math.abs(Math.log(kept[i] / p));
      if (dist < closestDist) {
        closestDist = dist;
        closestIdx = i;
      }
    }
    kept.splice(closestIdx, 1);
  }

  const out: number[] = [...kept, p];
  while (out.length < 3) {
    let added = false;
    for (const candidate of PRICE_POOL) {
      if (out.every((existing) => spaced(existing, candidate))) {
        out.push(candidate);
        added = true;
        break;
      }
    }
    if (!added) {
      out.push(Math.round(Math.max(...out) * 3));
    }
  }

  out.sort((a, b) => a - b);
  return [out[0], out[1], out[2]];
}

export const Provider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [reduced, setReduced] = useState(false);
  const [paused, setPaused] = useState(false);
  const [chapter, setChapterState] = useState<Chapter>('signal');
  const [createFocus, setCreateFocusState] = useState<CreateFocus>(0);
  const [studioTab, setStudioTabState] = useState<StudioTab>('edit');
  const [cutStyle, setCutStyleState] = useState<CutStyle>('cut');
  const [ownTab, setOwnTabState] = useState<OwnTab>('market');
  const [apiIndex, setApiIndexState] = useState<number>(0);
  const [tracks, setTracks] = useState<readonly Track[]>([]);
  const [marketTracks, setMarketTracks] = useState<readonly Track[]>([]);
  const [totalPublished, setTotalPublished] = useState(0);
  const [trackIndex, setTrackIndex] = useState(0);
  const [overrideTrack, setOverrideTrack] = useState<Track | null>(null);
  const [audio, setAudio] = useState<State>(() => player.state);
  const [activePrice, setActivePriceState] = useState<number>(5);

  const activeTrack = overrideTrack ?? tracks[trackIndex] ?? null;

  const videoTracks = useMemo(() => tracks.filter((t) => Boolean(t.video)), [tracks]);
  const activeVideoTrack = useMemo(
    () => (activeTrack?.video ? activeTrack : (videoTracks[0] ?? null)),
    [activeTrack, videoTracks],
  );

  const prices = useMemo(() => pricePresets(activeTrack?.licensePrice ?? 0), [activeTrack?.licensePrice]);

  useEffect(() => {
    if (activeTrack && activeTrack.licensePrice > 0) {
      setActivePriceState(activeTrack.licensePrice);
    }
  }, [activeTrack]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    player.armAutoUnlock();
    const unsub = player.subscribe(setAudio);
    const ac = new AbortController();
    fetchCatalog(ac.signal)
      .then((data) => {
        setTracks(data.tracks);
        setMarketTracks(data.marketTracks);
        setTotalPublished(data.totalPublished);
      })
      .catch(() => {
        // Silent tolerance when offline
      });
    return () => {
      ac.abort();
      unsub();
      player.dispose();
    };
  }, []);

  useEffect(() => {
    if (activeTrack && player.state.trackId !== activeTrack.id) {
      void player.loadTrack(activeTrack, false);
    }
  }, [activeTrack]);

  // Keep mutable zero-GC scene bridge synced on discrete state changes
  useEffect(() => {
    frame.chapter = chapter;
    frame.chapterIndex = CHAPTERS.indexOf(chapter);
  }, [chapter]);

  useEffect(() => {
    frame.createFocus = createFocus;
  }, [createFocus]);

  useEffect(() => {
    frame.studioTab = studioTab;
  }, [studioTab]);

  useEffect(() => {
    frame.cutStyle = cutStyle;
  }, [cutStyle]);

  useEffect(() => {
    frame.ownTab = ownTab;
  }, [ownTab]);

  useEffect(() => {
    frame.playing = audio.playing;
    frame.loopStart = audio.loop.start;
    frame.loopEnd = audio.loop.end;
    frame.loopActive = audio.loop.active;
    frame.cutoff = audio.mixer.cutoff;
    frame.drive = audio.mixer.drive;
    frame.soloIndex = audio.solo ? STEMS.indexOf(audio.solo) : -1;
    for (let i = 0; i < STEMS.length; i++) {
      const k = STEMS[i];
      const mutedStem = audio.solo !== null ? audio.solo !== k : audio.stemsMuted[k];
      frame.stemsMuted[i] = mutedStem ? 1 : 0;
    }
    syncPeaks(player.peaks());
  }, [audio]);

  useEffect(() => {
    frame.paused = paused;
    frame.reduced = reduced;
  }, [paused, reduced]);

  useEffect(() => {
    frame.activePrice = activePrice;
  }, [activePrice]);

  useEffect(() => {
    frame.coverUrl = activeTrack?.cover ?? null;
    frame.trackTitle = activeTrack?.title ?? '';
    frame.trackCreator = activeTrack ? creatorLabel(activeTrack) : '';
    frame.trackSeed = activeTrack ? seedHash(activeTrack.id) : 0.42;
    syncPeaks(player.peaks());
  }, [activeTrack]);

  useEffect(() => {
    frame.videoUrl = activeVideoTrack?.video ?? '';
    frame.snippetStart = activeVideoTrack?.snippetStart ?? 0;
    frame.extractSeconds = activeVideoTrack?.extractSeconds ?? 18;
  }, [activeVideoTrack]);

  const setChapter = useCallback((next: Chapter) => {
    setChapterState(next);
  }, []);

  const setCreateFocus = useCallback((focus: CreateFocus) => {
    setCreateFocusState(focus);
    frame.createFocus = focus;
    frame.createPulse = 1;
    player.playTick('latch');
  }, []);

  const setStudioTab = useCallback((tab: StudioTab) => {
    setStudioTabState(tab);
    frame.studioTab = tab;
    player.playTick('tap');
  }, []);

  const setCutStyle = useCallback((style: CutStyle) => {
    setCutStyleState(style);
    frame.cutStyle = style;
    frame.cutPulse = 1;
    player.playTick('latch');
  }, []);

  const setOwnTab = useCallback((tab: OwnTab) => {
    setOwnTabState(tab);
    frame.ownTab = tab;
    player.playTick('tap');
  }, []);

  const setApiIndex = useCallback((index: number) => {
    setApiIndexState(index);
    frame.apiPulse = 1;
    player.playTick('skip');
  }, []);

  const togglePlay = useCallback(() => {
    player.togglePlay();
  }, []);

  const selectTrack = useCallback(
    (index: number, autoPlay = true) => {
      if (tracks.length === 0) return;
      const safeIdx = ((index % tracks.length) + tracks.length) % tracks.length;
      const t = tracks[safeIdx];
      setOverrideTrack(null);
      setTrackIndex(safeIdx);
      if (t) {
        if (t.licensePrice > 0) {
          setActivePriceState(t.licensePrice);
          frame.activePrice = t.licensePrice;
        }
        player.clearLoop();
        void player.loadTrack(t, autoPlay);
      }
    },
    [tracks],
  );

  const playTrack = useCallback(
    (track: Track, autoPlay = true) => {
      const idx = tracks.findIndex((item) => item.id === track.id);
      if (idx >= 0) {
        setOverrideTrack(null);
        setTrackIndex(idx);
      } else {
        setOverrideTrack(track);
      }
      if (track.licensePrice > 0) {
        setActivePriceState(track.licensePrice);
        frame.activePrice = track.licensePrice;
      }
      player.clearLoop();
      void player.loadTrack(track, autoPlay);
    },
    [tracks],
  );

  const nextTrack = useCallback(() => {
    if (tracks.length <= 1) return;
    setOverrideTrack(null);
    setTrackIndex((i) => {
      const next = (i + 1) % tracks.length;
      const t = tracks[next];
      if (t) {
        if (t.licensePrice > 0) {
          setActivePriceState(t.licensePrice);
          frame.activePrice = t.licensePrice;
        }
        player.clearLoop();
        void player.loadTrack(t, true);
      }
      return next;
    });
  }, [tracks]);

  const prevTrack = useCallback(() => {
    if (tracks.length <= 1) return;
    setOverrideTrack(null);
    setTrackIndex((i) => {
      const next = (i - 1 + tracks.length) % tracks.length;
      const t = tracks[next];
      if (t) {
        if (t.licensePrice > 0) {
          setActivePriceState(t.licensePrice);
          frame.activePrice = t.licensePrice;
        }
        player.clearLoop();
        void player.loadTrack(t, true);
      }
      return next;
    });
  }, [tracks]);

  const toggleStem = useCallback((stem: Stem) => {
    player.toggleStem(stem);
  }, []);

  const soloStem = useCallback((stem: Stem) => {
    player.soloStem(stem);
  }, []);

  const setMixer = useCallback((patch: Partial<Mixer>) => {
    player.setMixer(patch);
  }, []);

  const setLoop = useCallback((start: number, end: number) => {
    player.setLoop(start, end);
  }, []);

  const clearLoop = useCallback(() => {
    player.clearLoop();
  }, []);

  const triggerDrum = useCallback((drum: Drum, accent?: number) => {
    player.triggerDrum(drum, accent);
  }, []);

  const triggerNote = useCallback((midi: number, velocity?: number, durS?: number) => {
    player.triggerNote(midi, velocity, durS);
  }, []);

  const seek = useCallback((ratio: number, autoPlay = true) => {
    player.seek(ratio, autoPlay);
  }, []);

  const setRate = useCallback((rate: number) => {
    player.setRate(rate);
  }, []);

  const playTick = useCallback((kind: Tick) => {
    player.playTick(kind);
  }, []);

  const togglePaused = useCallback(() => {
    setPaused((prev) => !prev);
  }, []);

  const setActivePrice = useCallback((price: number) => {
    setActivePriceState(price);
    frame.activePrice = price;
    frame.splitPulse = 1;
  }, []);

  const value = useMemo<Studio>(
    () => ({
      tracks,
      videoTracks,
      activeVideoTrack,
      marketTracks,
      totalPublished,
      trackIndex,
      activeTrack,
      chapter,
      setChapter,
      createFocus,
      setCreateFocus,
      studioTab,
      setStudioTab,
      cutStyle,
      setCutStyle,
      ownTab,
      setOwnTab,
      apiIndex,
      setApiIndex,
      playing: audio.playing,
      muted: audio.muted,
      togglePlay,
      selectTrack,
      playTrack,
      nextTrack,
      prevTrack,
      stemsMuted: audio.stemsMuted,
      solo: audio.solo,
      toggleStem,
      soloStem,
      mixer: audio.mixer,
      setMixer,
      loop: audio.loop,
      setLoop,
      clearLoop,
      triggerDrum,
      triggerNote,
      seek,
      setRate,
      playTick,
      paused,
      togglePaused,
      reduced,
      prices,
      activePrice,
      setActivePrice,
      stemCount: audio.stemCount,
    }),
    [
      tracks,
      videoTracks,
      activeVideoTrack,
      marketTracks,
      totalPublished,
      trackIndex,
      activeTrack,
      chapter,
      setChapter,
      createFocus,
      setCreateFocus,
      studioTab,
      setStudioTab,
      cutStyle,
      setCutStyle,
      ownTab,
      setOwnTab,
      apiIndex,
      setApiIndex,
      audio,
      togglePlay,
      selectTrack,
      playTrack,
      nextTrack,
      prevTrack,
      toggleStem,
      soloStem,
      setMixer,
      setLoop,
      clearLoop,
      triggerDrum,
      triggerNote,
      seek,
      setRate,
      playTick,
      paused,
      togglePaused,
      reduced,
      prices,
      activePrice,
      setActivePrice,
    ],
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
};

export function useStudio(): Studio {
  const ctx = useContext(Context);
  if (!ctx) throw new Error('useStudio must be used inside Studio Provider');
  return ctx;
}
