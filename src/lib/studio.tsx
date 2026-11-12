import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { STEMS, type EngineMode, type StageId, type StemKey, type ToolId } from '../anatomy/model';
import { fetchCatalog, type Track } from './catalog';
import {
  DEFAULT_MIXER,
  player,
  type Loop,
  type Mixer,
  type SectionId,
  type Snapshot,
  type StemLevels,
} from './audio';

export type Preset = 'all' | 'instrumental' | StemKey;

export interface Studio {
  paused: boolean;
  reduced: boolean;
  section: SectionId;
  tracks: readonly Track[];
  totalPublished: number;
  trackIndex: number;
  activeTrack: Track | null;
  audio: Snapshot;
  stage: StageId;
  tool: ToolId;
  mode: EngineMode;
  stems: StemLevels;
  solo: StemKey | null;
  mixer: Mixer;
  loop: Loop | null;
  setSection: (section: SectionId) => void;
  toggleMotion: () => void;
  toggleAudio: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  setStage: (stage: StageId) => void;
  setTool: (tool: ToolId) => void;
  setMode: (mode: EngineMode) => void;
  toggleStem: (key: StemKey) => void;
  setStem: (key: StemKey, level: number) => void;
  soloStem: (key: StemKey) => void;
  applyPreset: (preset: Preset) => void;
  setMixer: (patch: Partial<Mixer>) => void;
  resetMixer: () => void;
  setLoop: (start: number | null, end: number | null) => void;
  seek: (ratio: number, autoPlay?: boolean) => void;
}

const Context = createContext<Studio | null>(null);

const initialStems: StemLevels = {
  voc: STEMS[0].defaultLevel,
  drm: STEMS[1].defaultLevel,
  bas: STEMS[2].defaultLevel,
  syn: STEMS[3].defaultLevel,
};

export const Provider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [reduced, setReduced] = useState(false);
  const [paused, setPaused] = useState(false);
  const [section, setSectionState] = useState<SectionId>('hero');
  const [tracks, setTracks] = useState<readonly Track[]>([]);
  const [totalPublished, setTotalPublished] = useState(0);
  const [trackIndex, setTrackIndex] = useState(0);
  const [audio, setAudio] = useState<Snapshot>(() => player.snapshot());
  const [stage, setStageState] = useState<StageId>('stems');
  const [tool, setToolState] = useState<ToolId>('mixer');
  const [mode, setModeState] = useState<EngineMode>('master');
  const [stems, setStems] = useState<StemLevels>(initialStems);
  const [solo, setSolo] = useState<StemKey | null>(null);
  const [mixer, setMixerState] = useState<Mixer>(DEFAULT_MIXER);
  const [loop, setLoopState] = useState<Loop | null>(null);
  const savedBeforeSolo = useRef<StemLevels>(initialStems);

  const activeTrack = tracks[trackIndex] ?? null;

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
        setTotalPublished(data.totalPublished);
      })
      .catch(() => {
        // Silent network tolerance when offline
      });
    return () => {
      ac.abort();
      unsub();
      player.dispose();
    };
  }, []);

  useEffect(() => {
    if (activeTrack) {
      setLoopState(null);
      player.setLoop(null, null);
      void player.loadTrack(activeTrack, false);
    }
  }, [activeTrack]);

  useEffect(() => {
    player.setSection(section);
  }, [section]);

  useEffect(() => {
    player.setStage(stage);
  }, [stage]);

  useEffect(() => {
    player.setTool(tool);
  }, [tool]);

  useEffect(() => {
    player.setMode(mode);
  }, [mode]);

  useEffect(() => {
    player.setLevels(stems);
  }, [stems]);

  useEffect(() => {
    player.setMixer(mixer);
  }, [mixer]);

  const setSection = useCallback((next: SectionId) => {
    setSectionState(next);
  }, []);

  const toggleMotion = useCallback(() => {
    setPaused((prev) => !prev);
  }, []);

  const toggleAudio = useCallback(() => {
    player.toggle();
  }, []);

  const nextTrack = useCallback(() => {
    setTrackIndex((i) => {
      if (tracks.length <= 1) return 0;
      const next = (i + 1) % tracks.length;
      const t = tracks[next];
      if (t) {
        setLoopState(null);
        player.setLoop(null, null);
        void player.loadTrack(t, true);
      }
      return next;
    });
  }, [tracks]);

  const prevTrack = useCallback(() => {
    setTrackIndex((i) => {
      if (tracks.length <= 1) return 0;
      const next = (i - 1 + tracks.length) % tracks.length;
      const t = tracks[next];
      if (t) {
        setLoopState(null);
        player.setLoop(null, null);
        void player.loadTrack(t, true);
      }
      return next;
    });
  }, [tracks]);

  const toggleStem = useCallback((key: StemKey) => {
    setSolo(null);
    setStems((prev) => {
      const def = STEMS.find((s) => s.key === key)?.defaultLevel ?? 0.85;
      return { ...prev, [key]: prev[key] > 0.05 ? 0 : def };
    });
  }, []);

  const setStem = useCallback((key: StemKey, level: number) => {
    setSolo(null);
    const clamped = Math.max(0, Math.min(1, level));
    setStems((prev) => ({ ...prev, [key]: clamped }));
  }, []);

  const soloStem = useCallback((key: StemKey) => {
    setSolo((curSolo) => {
      if (curSolo === key) {
        setStems(savedBeforeSolo.current);
        return null;
      }
      setStems((prev) => {
        if (curSolo === null) savedBeforeSolo.current = prev;
        const def = STEMS.find((s) => s.key === key)?.defaultLevel ?? 0.9;
        return {
          voc: key === 'voc' ? Math.max(0.75, prev.voc || def) : 0,
          drm: key === 'drm' ? Math.max(0.75, prev.drm || def) : 0,
          bas: key === 'bas' ? Math.max(0.75, prev.bas || def) : 0,
          syn: key === 'syn' ? Math.max(0.75, prev.syn || def) : 0,
        };
      });
      return key;
    });
  }, []);

  const applyPreset = useCallback((preset: Preset) => {
    if (preset === 'all') {
      setSolo(null);
      setStems(initialStems);
      return;
    }
    if (preset === 'instrumental') {
      setSolo(null);
      setStems({
        voc: 0,
        drm: STEMS[1].defaultLevel,
        bas: STEMS[2].defaultLevel,
        syn: STEMS[3].defaultLevel,
      });
      return;
    }
    setSolo(preset);
    savedBeforeSolo.current = initialStems;
    setStems({
      voc: preset === 'voc' ? STEMS[0].defaultLevel : 0,
      drm: preset === 'drm' ? STEMS[1].defaultLevel : 0,
      bas: preset === 'bas' ? STEMS[2].defaultLevel : 0,
      syn: preset === 'syn' ? STEMS[3].defaultLevel : 0,
    });
  }, []);

  const setMixer = useCallback((patch: Partial<Mixer>) => {
    setMixerState((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetMixer = useCallback(() => {
    setMixerState(DEFAULT_MIXER);
    player.resetMixer();
  }, []);

  const setLoop = useCallback((start: number | null, end: number | null) => {
    if (start === null || end === null) {
      setLoopState(null);
      player.setLoop(null, null);
      return;
    }
    const a = Math.max(0, Math.min(0.95, Math.min(start, end)));
    const b = Math.max(a + 0.05, Math.min(1, Math.max(start, end)));
    setLoopState({ start: a, end: b });
    player.setLoop(a, b);
  }, []);

  const seek = useCallback((ratio: number, autoPlay = true) => {
    setLoopState((prev) => {
      if (prev && (ratio < prev.start - 0.005 || ratio > prev.end + 0.005)) {
        return null;
      }
      return prev;
    });
    player.seek(ratio, autoPlay);
  }, []);

  return (
    <Context.Provider
      value={{
        paused: paused || reduced,
        reduced,
        section,
        tracks,
        totalPublished,
        trackIndex,
        activeTrack,
        audio,
        stage,
        tool,
        mode,
        stems,
        solo,
        mixer,
        loop,
        setSection,
        toggleMotion,
        toggleAudio,
        nextTrack,
        prevTrack,
        setStage: setStageState,
        setTool: setToolState,
        setMode: setModeState,
        toggleStem,
        setStem,
        soloStem,
        applyPreset,
        setMixer,
        resetMixer,
        setLoop,
        seek,
      }}
    >
      {children}
    </Context.Provider>
  );
};

export function useStudio(): Studio {
  const ctx = useContext(Context);
  if (!ctx) throw new Error('useStudio must be used inside Studio Provider');
  return ctx;
}
