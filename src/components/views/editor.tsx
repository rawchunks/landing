import React, { useEffect, useRef, useState } from 'react';
import { TOOLS, type ToolId } from '../../anatomy/model';
import { player, type Drum } from '../../lib/audio';
import { BRANDING } from '../../lib/theme';
import { useStudio } from '../../lib/studio';
import { Slider } from '../slider';

const BARS = 96;
const STEPS = 16;

interface NoteRow {
  label: string;
  key: string;
  midi: number;
}

const KEY_ROWS: readonly NoteRow[] = [
  { label: 'C5', key: 'H', midi: 72 },
  { label: 'A4', key: 'G', midi: 69 },
  { label: 'G4', key: 'F', midi: 67 },
  { label: 'E4', key: 'D', midi: 64 },
  { label: 'D4', key: 'S', midi: 62 },
  { label: 'C4', key: 'A', midi: 60 },
];

const INITIAL_KEYS: boolean[][] = [
  [false, false, false, false, false, false, false, false, false, false, false, false, true, false, false, false],
  [false, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
  [false, false, false, false, false, false, true, false, false, false, false, false, false, false, true, false],
  [false, false, false, false, true, false, false, false, false, false, true, false, false, false, false, false],
  [false, false, true, false, false, false, false, false, false, false, false, false, false, false, false, false],
  [true, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false],
];

const DRUM_ROWS: readonly { id: Drum; key: string; label: string }[] = [
  { id: 'kick', key: '1/Q', label: 'KICK' },
  { id: 'snare', key: '2/W', label: 'SNARE' },
  { id: 'clap', key: '3/E', label: 'CLAP' },
  { id: 'hat', key: '4/R', label: 'HI-HAT' },
  { id: 'perc', key: '5/T', label: 'PERC' },
];

const INITIAL_DRUMS: Record<Drum, boolean[]> = {
  kick: [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
  snare: [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
  clap: [false, false, false, false, false, false, false, false, false, false, false, false, false, false, true, false],
  hat: [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, false],
  perc: [false, false, false, true, false, false, false, false, false, false, true, false, false, false, false, false],
};

interface CodePreset {
  id: string;
  label: string;
  drums: string;
  notes: string;
  kicks: number[];
  snares: number[];
  hats: number[];
  bass: (number | null)[];
  lpf: number;
  delay: number;
}

const CODE_PRESETS: readonly CodePreset[] = [
  {
    id: 'techno',
    label: '4/4 TECHNO',
    drums: "s('bd*4, [~ cp]*2, hh*8').gain(0.6)",
    notes: "note('a2 ~ e3 ~').s('sawtooth')",
    kicks: [0, 4, 8, 12],
    snares: [4, 12],
    hats: [0, 2, 4, 6, 8, 10, 12, 14],
    bass: [45, null, null, null, 52, null, null, null, 45, null, 48, null, 52, null, null, null],
    lpf: 2400,
    delay: 0.2,
  },
  {
    id: 'breakbeat',
    label: 'BREAKBEAT',
    drums: "s('bd ~ ~ bd ~ ~ bd ~, [~ sd]*2, hh*8')",
    notes: "note('c3 ~ g3 a#2').s('triangle')",
    kicks: [0, 3, 6, 10],
    snares: [4, 12, 15],
    hats: [0, 2, 4, 6, 8, 10, 12, 14],
    bass: [48, null, null, 55, null, null, 46, null, 48, null, null, null, 53, null, null, null],
    lpf: 4800,
    delay: 0.28,
  },
  {
    id: 'acid',
    label: 'ACID BASS',
    drums: "s('bd*4, hh*16').gain(0.55)",
    notes: "note('a2 a2 c3 e3 g3 e3 d3 c3').s('sawtooth')",
    kicks: [0, 4, 8, 12],
    snares: [4, 12],
    hats: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    bass: [45, 45, 48, null, 52, null, 55, 52, 45, null, 50, null, 48, null, 45, null],
    lpf: 1450,
    delay: 0.34,
  },
];

const REWORK_PROFILES = [
  { label: 'Subtle', pct: 0, note: 'Preserves melody' },
  { label: 'Light', pct: 25, note: 'Gentle phrasing' },
  { label: 'Balanced', pct: 50, note: 'Fresh variation' },
  { label: 'Strong', pct: 75, note: 'Major rework' },
  { label: 'Bold', pct: 100, note: 'Free re-synth' },
] as const;

const REWORK_QUALITIES = ['Flexible', 'Detailed', 'Fast'] as const;

type FxSlot = 'eq' | 'flt' | 'drv' | 'dly';

function fallbackPeak(i: number): number {
  const t = i / BARS;
  const env = Math.sin(t * Math.PI) * 0.56 + 0.44;
  return Math.min(1, (0.24 + Math.abs(Math.sin(t * Math.PI * 16 + 1.4)) * 0.42 + Math.abs(Math.sin(i * 1.9)) * 0.28) * env);
}

function fmtHz(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(1)}kHz` : `${Math.round(hz)}Hz`;
}

function fmtPan(pan: number): string {
  const v = Math.round(pan * 100);
  if (Math.abs(v) <= 2) return 'C';
  return v < 0 ? `L${Math.abs(v)}` : `R${v}`;
}

function fmtTime(sec: number): string {
  const s = Math.max(0, sec);
  return `00:${s.toFixed(1).padStart(4, '0')}`;
}

function hzToSlider(hz: number): number {
  const minLog = Math.log(200);
  const maxLog = Math.log(20000);
  return Math.round(((Math.log(Math.max(200, Math.min(20000, hz))) - minLog) / (maxLog - minLog)) * 100);
}

function sliderToHz(v: number): number {
  const minLog = Math.log(200);
  const maxLog = Math.log(20000);
  return Math.round(Math.exp(minLog + (Math.max(0, Math.min(100, v)) / 100) * (maxLog - minLog)));
}

export const Editor: React.FC = () => {
  const {
    tool,
    setTool,
    mixer,
    setMixer,
    resetMixer,
    loop,
    setLoop,
    seek,
    paused,
    activeTrack,
  } = useStudio();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hitRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startRatio: number;
    curRatio: number;
    draggingRange: boolean;
  }>({ active: false, startX: 0, startRatio: 0, curRatio: 0, draggingRange: false });

  const [fxSlot, setFxSlot] = useState<FxSlot>('eq');
  const [keysGrid, setKeysGrid] = useState<boolean[][]>(INITIAL_KEYS);
  const [keysSeqOn, setKeysSeqOn] = useState(false);
  const [drumsGrid, setDrumsGrid] = useState<Record<Drum, boolean[]>>(INITIAL_DRUMS);
  const [drumsSeqOn, setDrumsSeqOn] = useState(false);
  const [codePresetIdx, setCodePresetIdx] = useState(0);
  const [codeRun, setCodeRun] = useState(false);
  const [reworkPct, setReworkPct] = useState(50);
  const [reworkSeam, setReworkSeam] = useState(0.4);
  const [reworkQual, setReworkQual] = useState<(typeof REWORK_QUALITIES)[number]>('Flexible');
  const [reworkPrompt, setReworkPrompt] = useState('A dry snare and sparse bass under the vocal.');
  const [stepCursor, setStepCursor] = useState(0);

  const dur = activeTrack?.extractSeconds ?? 16;
  const codePreset = CODE_PRESETS[codePresetIdx] ?? CODE_PRESETS[0];

  const seqRef = useRef({
    tool,
    keysGrid,
    keysSeqOn,
    drumsGrid,
    drumsSeqOn,
    codePreset,
    codeRun,
    paused,
    loop,
  });

  useEffect(() => {
    seqRef.current = {
      tool,
      keysGrid,
      keysSeqOn,
      drumsGrid,
      drumsSeqOn,
      codePreset,
      codeRun,
      paused,
      loop,
    };
  }, [tool, keysGrid, keysSeqOn, drumsGrid, drumsSeqOn, codePreset, codeRun, paused, loop]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frame = 0;
    let lastStep = -1;

    const fit = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return { w, h, dpr };
    };

    const draw = () => {
      const st = seqRef.current;
      const { w, h, dpr } = fit();
      ctx.clearRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = Math.max(1, dpr * 0.6);
      for (let g = 1; g < 8; g++) {
        const gx = (w * g) / 8;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }

      const prog = player.progress();
      const peaks = player.peaks().master;
      const barW = w / BARS;
      const padX = Math.max(1, barW * 0.22);
      const bw = Math.max(1, barW - padX);
      const cy = h * 0.5;
      const maxAmp = h * 0.44;

      for (let i = 0; i < BARS; i++) {
        const u = i / BARS;
        const raw = peaks ? peaks[i] : fallbackPeak(i);
        const amp = raw * maxAmp;
        const x = i * barW + padX * 0.5;
        const played = u <= prog.ratio ? 0.96 : 0.55;

        ctx.fillStyle = '#c42ca8';
        ctx.globalAlpha = played * 0.72;
        ctx.fillRect(x, cy - amp, bw, amp * 2);

        ctx.fillStyle = '#dfa824';
        ctx.globalAlpha = played * 0.85;
        ctx.fillRect(x, cy - amp * 0.66, bw, amp * 1.32);

        ctx.fillStyle = '#32e6ff';
        ctx.globalAlpha = played;
        ctx.fillRect(x, cy - amp * 0.34, bw, amp * 0.68);
      }
      ctx.globalAlpha = 1;

      const drag = dragRef.current;
      const sel =
        drag.active && drag.draggingRange
          ? { start: Math.min(drag.startRatio, drag.curRatio), end: Math.max(drag.startRatio, drag.curRatio) }
          : st.loop;

      if (sel) {
        const x0 = sel.start * w;
        const x1 = sel.end * w;
        ctx.fillStyle = 'rgba(0, 204, 255, 0.18)';
        ctx.fillRect(x0, 0, Math.max(2, x1 - x0), h);
        ctx.strokeStyle = '#00ccff';
        ctx.lineWidth = Math.max(1.5, dpr);
        ctx.beginPath();
        ctx.moveTo(x0, 0);
        ctx.lineTo(x0, h);
        ctx.stroke();

        ctx.strokeStyle = '#ff2a78';
        ctx.beginPath();
        ctx.moveTo(x1, 0);
        ctx.lineTo(x1, h);
        ctx.stroke();
      }

      const px = prog.ratio * w;
      ctx.fillStyle = '#00ff41';
      ctx.fillRect(px - dpr * 0.75, 0, Math.max(1.5, dpr * 1.5), h);

      const step = Math.floor(prog.time * 8) % STEPS;
      if (step !== lastStep && !st.paused) {
        lastStep = step;
        if (st.tool === 'keys' || st.tool === 'drums' || st.tool === 'code') {
          setStepCursor(step);
        }
        if (st.tool === 'keys' && st.keysSeqOn) {
          KEY_ROWS.forEach((row, ri) => {
            if (st.keysGrid[ri]?.[step]) {
              player.triggerNote(row.midi, 0.72, 0.24);
            }
          });
        } else if (st.tool === 'drums' && st.drumsSeqOn) {
          for (const d of DRUM_ROWS) {
            if (st.drumsGrid[d.id]?.[step]) {
              player.triggerDrum(d.id, 0.76);
            }
          }
        } else if (st.tool === 'code' && st.codeRun) {
          const p = st.codePreset;
          if (p.kicks.includes(step)) player.triggerDrum('kick', 0.72);
          if (p.snares.includes(step)) player.triggerDrum('clap', 0.56);
          if (p.hats.includes(step)) player.triggerDrum('hat', 0.45);
          const note = p.bass[step];
          if (note !== null) player.triggerNote(note, 0.65, 0.2);
        }
      }
    };

    const tick = () => {
      draw();
      frame = !seqRef.current.paused ? requestAnimationFrame(tick) : 0;
    };

    draw();
    if (!paused) frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [paused]);

  const ratioFromX = (clientX: number): number => {
    const el = hitRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(0.992, (clientX - rect.left) / Math.max(1, rect.width)));
  };

  const onWaveDown: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (e.button !== 0) return;
    const r = ratioFromX(e.clientX);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startRatio: r,
      curRatio: r,
      draggingRange: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const onWaveMove: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (!dragRef.current.active) return;
    const dx = Math.abs(e.clientX - dragRef.current.startX);
    if (dx > 6) dragRef.current.draggingRange = true;
    dragRef.current.curRatio = ratioFromX(e.clientX);
  };

  const onWaveUp: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (!dragRef.current.active) return;
    const { draggingRange, startRatio } = dragRef.current;
    const endRatio = ratioFromX(e.clientX);
    dragRef.current.active = false;
    dragRef.current.draggingRange = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (draggingRange && Math.abs(endRatio - startRatio) >= 0.04) {
      setLoop(startRatio, endRatio);
      seek(Math.min(startRatio, endRatio), true);
    } else {
      seek(endRatio, true);
    }
  };

  const handleAudition = () => {
    if (loop) {
      seek(loop.start, true);
    } else {
      setLoop(0.25, 0.625);
      seek(0.25, true);
    }
  };

  const toggleKeyCell = (ri: number, ci: number) => {
    setKeysSeqOn(true);
    setKeysGrid((prev) =>
      prev.map((row, r) => (r === ri ? row.map((v, c) => (c === ci ? !v : v)) : row)),
    );
    player.triggerNote(KEY_ROWS[ri].midi, 0.8, 0.28);
  };

  const toggleDrumCell = (voice: Drum, step: number) => {
    setDrumsSeqOn(true);
    setDrumsGrid((prev) => ({
      ...prev,
      [voice]: prev[voice].map((v, i) => (i === step ? !v : v)),
    }));
    player.triggerDrum(voice, 0.85);
  };

  const randomizeDrums = () => {
    setDrumsSeqOn(true);
    setDrumsGrid({
      kick: Array.from({ length: STEPS }, (_, i) => i % 4 === 0 || Math.random() < 0.14),
      snare: Array.from({ length: STEPS }, (_, i) => i === 4 || i === 12 || Math.random() < 0.08),
      clap: Array.from({ length: STEPS }, (_, i) => (i === 4 || i === 12 ? Math.random() < 0.5 : Math.random() < 0.08)),
      hat: Array.from({ length: STEPS }, (_, i) => i % 2 === 0 || Math.random() < 0.35),
      perc: Array.from({ length: STEPS }, () => Math.random() < 0.18),
    });
    player.triggerDrum('kick', 0.85);
  };

  const selectCodePreset = (idx: number) => {
    const p = CODE_PRESETS[idx];
    setCodePresetIdx(idx);
    setCodeRun(true);
    setMixer({ fltOn: true, filterHz: p.lpf, dlyOn: true, delayMix: p.delay });
  };

  const fxEnabled =
    fxSlot === 'eq'
      ? mixer.eqOn
      : fxSlot === 'flt'
        ? mixer.fltOn
        : fxSlot === 'drv'
          ? mixer.drvOn
          : mixer.dlyOn;

  const toggleFxEnabled = () => {
    if (fxSlot === 'eq') setMixer({ eqOn: !mixer.eqOn });
    else if (fxSlot === 'flt') setMixer({ fltOn: !mixer.fltOn });
    else if (fxSlot === 'drv') setMixer({ drvOn: !mixer.drvOn });
    else setMixer({ dlyOn: !mixer.dlyOn });
  };

  const onKeysKeyDown: React.KeyboardEventHandler<HTMLDivElement> = (e) => {
    const ch = e.key.toUpperCase();
    const row = KEY_ROWS.find((r) => r.key === ch);
    if (row) {
      e.preventDefault();
      player.triggerNote(row.midi, 0.82, 0.28);
    }
  };

  const fxCurvePath = (): string => {
    const pts: string[] = [];
    const n = 48;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const x = u * 240;
      let y = 32;
      if (fxSlot === 'eq') {
        const low = Math.exp(-Math.pow((u - 0.16) / 0.2, 2)) * (mixer.eqOn ? mixer.bassDb : 0);
        const mid = Math.exp(-Math.pow((u - 0.5) / 0.18, 2)) * (mixer.eqOn ? mixer.midDb : 0);
        const hi = Math.exp(-Math.pow((u - 0.84) / 0.2, 2)) * (mixer.eqOn ? mixer.highDb : 0);
        y = 32 - (low + mid + hi) * 1.75;
      } else if (fxSlot === 'flt') {
        const cutU = hzToSlider(mixer.filterHz) / 100;
        const slope = mixer.fltOn ? 1 / (1 + Math.exp((u - cutU) * 16)) : 1;
        const res = mixer.fltOn ? Math.exp(-Math.pow((u - cutU) / 0.06, 2)) * (mixer.filterQ - 0.7) * 2.4 : 0;
        y = 56 - slope * 28 - Math.min(18, res);
      } else if (fxSlot === 'drv') {
        const xNorm = u * 2 - 1;
        const k = 1 + (mixer.drvOn ? mixer.drive : 0) * 10;
        const out = Math.tanh(xNorm * k) / Math.tanh(k);
        y = 32 - out * 24;
      } else {
        const step = Math.max(0.12, mixer.delayTime * 0.6);
        let imp = 0;
        for (let t = 0; t < 5; t++) {
          const cx = 0.08 + t * step;
          const amp = t === 0 ? 1 : Math.pow(0.55, t) * (mixer.dlyOn ? mixer.delayMix * 1.6 : 0.05);
          imp += Math.exp(-Math.pow((u - cx) / 0.014, 2)) * amp;
        }
        y = 56 - Math.min(1, imp) * 46;
      }
      pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${Math.max(4, Math.min(60, y)).toFixed(1)}`);
    }
    return pts.join(' ');
  };

  return (
    <div className="app-view view-editor">
      <div className="ed-timeline">
        <div className="ed-tl-bar">
          <div className="ed-tl-left">
            <span className="ed-master-badge">MASTER</span>
            <span className="ed-range-txt">
              {loop ? `${fmtTime(loop.start * dur)} – ${fmtTime(loop.end * dur)}` : 'CLICK SEEK · DRAG LOOP'}
            </span>
          </div>
          <div className="ed-tl-actions">
            <button type="button" className="ed-mini-btn is-cyan" onClick={handleAudition}>
              ▶ AUDITION
            </button>
            {loop && (
              <button
                type="button"
                className="ed-mini-btn"
                onClick={() => setLoop(null, null)}
                aria-label="Clear loop selection"
              >
                ×
              </button>
            )}
          </div>
        </div>

        <div
          ref={hitRef}
          className="ed-wave-hit"
          title="Click to seek or drag horizontally to loop a section"
          onPointerDown={onWaveDown}
          onPointerMove={onWaveMove}
          onPointerUp={onWaveUp}
          onPointerCancel={onWaveUp}
        >
          <canvas ref={canvasRef} className="ed-wave-canvas" />
        </div>
      </div>

      <div className="tool-strip" role="tablist" aria-label="Editor tools">
        {TOOLS.map((t) => {
          const on = t.id === tool;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              className={`tool-pill ${on ? 'is-on' : ''}`}
              onClick={() => setTool(t.id as ToolId)}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="ed-panel">
        {tool === 'mixer' && (
          <div className="ed-mixer">
            <div className="ed-subbar">
              <span className="ed-master-badge">MASTER · OUTPUT BUS</span>
              <button type="button" className="ed-mini-btn" onClick={resetMixer}>
                RESET ALL
              </button>
            </div>
            <Slider
              label="MASTER GAIN"
              valueText={`${mixer.trimDb > 0 ? '+' : ''}${mixer.trimDb.toFixed(1)} dB`}
              min={-12}
              max={6}
              step={0.5}
              value={mixer.trimDb}
              color="#38d9ff"
              onChange={(v) => setMixer({ trimDb: v })}
              onReset={() => setMixer({ trimDb: 0 })}
            />
            <div className="ed-mixer-grid">
              <Slider
                label="BASS"
                valueText={`${mixer.bassDb > 0 ? '+' : ''}${mixer.bassDb} dB`}
                min={-12}
                max={12}
                step={1}
                value={mixer.bassDb}
                color="#38d9ff"
                onChange={(v) => setMixer({ eqOn: true, bassDb: v })}
                onReset={() => setMixer({ bassDb: 0 })}
              />
              <Slider
                label="MID"
                valueText={`${mixer.midDb > 0 ? '+' : ''}${mixer.midDb} dB`}
                min={-12}
                max={12}
                step={1}
                value={mixer.midDb}
                color="#38d9ff"
                onChange={(v) => setMixer({ eqOn: true, midDb: v })}
                onReset={() => setMixer({ midDb: 0 })}
              />
              <Slider
                label="HIGH"
                valueText={`${mixer.highDb > 0 ? '+' : ''}${mixer.highDb} dB`}
                min={-12}
                max={12}
                step={1}
                value={mixer.highDb}
                color="#38d9ff"
                onChange={(v) => setMixer({ eqOn: true, highDb: v })}
                onReset={() => setMixer({ highDb: 0 })}
              />
              <Slider
                label="FILTER"
                valueText={fmtHz(mixer.filterHz)}
                min={0}
                max={100}
                step={1}
                value={hzToSlider(mixer.filterHz)}
                color="#5ea8ff"
                onChange={(v) => setMixer({ fltOn: true, filterHz: sliderToHz(v) })}
                onReset={() => setMixer({ filterHz: 20000 })}
              />
              <Slider
                label="PAN"
                valueText={fmtPan(mixer.pan)}
                min={-100}
                max={100}
                step={1}
                value={Math.round(mixer.pan * 100)}
                color="#b464ff"
                onChange={(v) => setMixer({ pan: v / 100 })}
                onReset={() => setMixer({ pan: 0 })}
              />
            </div>
          </div>
        )}

        {tool === 'fx' && (
          <div className="ed-fx">
            <div className="ed-subbar">
              <div className="fx-tabs" role="tablist" aria-label="FX chain">
                {(
                  [
                    { id: 'eq', label: 'EQ', active: mixer.eqOn },
                    { id: 'flt', label: 'FLT', active: mixer.fltOn },
                    { id: 'drv', label: 'DRV', active: mixer.drvOn },
                    { id: 'dly', label: 'DLY', active: mixer.dlyOn },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={fxSlot === item.id}
                    className={`fx-tab ${fxSlot === item.id ? 'is-sel' : ''}`}
                    onClick={() => setFxSlot(item.id)}
                  >
                    <span className={`fx-dot ${item.active ? 'is-on' : ''}`} aria-hidden="true" />
                    {item.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={`fx-power ${fxEnabled ? 'is-on' : ''}`}
                aria-pressed={fxEnabled}
                onClick={toggleFxEnabled}
              >
                ⏻ {fxEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="fx-graph-box" aria-hidden="true">
              <svg className="fx-graph" viewBox="0 0 240 64" preserveAspectRatio="none">
                <line x1="0" y1="32" x2="240" y2="32" stroke="rgba(255,255,255,0.09)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
                <line x1="60" y1="0" x2="60" y2="64" stroke="rgba(255,255,255,0.06)" vectorEffect="non-scaling-stroke" />
                <line x1="120" y1="0" x2="120" y2="64" stroke="rgba(255,255,255,0.06)" vectorEffect="non-scaling-stroke" />
                <line x1="180" y1="0" x2="180" y2="64" stroke="rgba(255,255,255,0.06)" vectorEffect="non-scaling-stroke" />
                <path
                  d={fxCurvePath()}
                  fill="none"
                  stroke={fxEnabled ? '#00ff41' : '#4a544e'}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            </div>

            <div className="ed-fx-body">
              {fxSlot === 'eq' && (
                <div className="ed-fx-grid is-3">
                  <Slider
                    label="LOW"
                    valueText={`${mixer.bassDb}dB`}
                    min={-12}
                    max={12}
                    value={mixer.bassDb}
                    color="#00ff41"
                    onChange={(v) => setMixer({ eqOn: true, bassDb: v })}
                    onReset={() => setMixer({ bassDb: 0 })}
                  />
                  <Slider
                    label="MID"
                    valueText={`${mixer.midDb}dB`}
                    min={-12}
                    max={12}
                    value={mixer.midDb}
                    color="#00ff41"
                    onChange={(v) => setMixer({ eqOn: true, midDb: v })}
                    onReset={() => setMixer({ midDb: 0 })}
                  />
                  <Slider
                    label="HIGH"
                    valueText={`${mixer.highDb}dB`}
                    min={-12}
                    max={12}
                    value={mixer.highDb}
                    color="#00ff41"
                    onChange={(v) => setMixer({ eqOn: true, highDb: v })}
                    onReset={() => setMixer({ highDb: 0 })}
                  />
                </div>
              )}

              {fxSlot === 'flt' && (
                <div className="ed-fx-grid">
                  <Slider
                    label="CUTOFF"
                    valueText={fmtHz(mixer.filterHz)}
                    min={0}
                    max={100}
                    value={hzToSlider(mixer.filterHz)}
                    color="#00ff41"
                    onChange={(v) => setMixer({ fltOn: true, filterHz: sliderToHz(v) })}
                    onReset={() => setMixer({ filterHz: 20000 })}
                  />
                  <Slider
                    label="RESONANCE"
                    valueText={`${mixer.filterQ.toFixed(1)} Q`}
                    min={7}
                    max={80}
                    value={Math.round(mixer.filterQ * 10)}
                    color="#00ff41"
                    onChange={(v) => setMixer({ fltOn: true, filterQ: v / 10 })}
                    onReset={() => setMixer({ filterQ: 0.8 })}
                  />
                </div>
              )}

              {fxSlot === 'drv' && (
                <div className="ed-fx-grid">
                  <Slider
                    label="SATURATION DRIVE"
                    valueText={`${Math.round(mixer.drive * 100)}%`}
                    min={0}
                    max={100}
                    value={Math.round(mixer.drive * 100)}
                    color="#00ff41"
                    onChange={(v) => setMixer({ drvOn: true, drive: v / 100 })}
                    onReset={() => setMixer({ drvOn: false, drive: 0.35 })}
                  />
                </div>
              )}

              {fxSlot === 'dly' && (
                <div className="ed-fx-grid">
                  <Slider
                    label="ECHO MIX"
                    valueText={`${Math.round(mixer.delayMix * 100)}%`}
                    min={0}
                    max={65}
                    value={Math.round(mixer.delayMix * 100)}
                    color="#00ff41"
                    onChange={(v) => setMixer({ dlyOn: true, delayMix: v / 100 })}
                    onReset={() => setMixer({ dlyOn: false, delayMix: 0.24 })}
                  />
                  <Slider
                    label="DELAY TIME"
                    valueText={`${Math.round(mixer.delayTime * 1000)}ms`}
                    min={120}
                    max={480}
                    step={10}
                    value={Math.round(mixer.delayTime * 1000)}
                    color="#00ff41"
                    onChange={(v) => setMixer({ dlyOn: true, delayTime: v / 1000 })}
                    onReset={() => setMixer({ delayTime: 0.25 })}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {tool === 'keys' && (
          <div className="ed-keys" tabIndex={0} onKeyDown={onKeysKeyDown} aria-label="Interactive piano roll. Press A S D F G H to play notes.">
            <div className="ed-subbar">
              <span className="app-code-title is-green">PIANO ROLL · KEYS (A–H)</span>
              <div className="ed-tl-actions">
                <button
                  type="button"
                  className={`ed-mini-btn ${keysSeqOn ? 'is-green' : ''}`}
                  aria-pressed={keysSeqOn}
                  onClick={() => setKeysSeqOn((v) => !v)}
                >
                  {keysSeqOn ? '■ STOP' : '▶ LAYER'}
                </button>
                <button
                  type="button"
                  className="ed-mini-btn"
                  onClick={() => setKeysGrid(KEY_ROWS.map(() => Array(STEPS).fill(false)))}
                >
                  CLEAR
                </button>
              </div>
            </div>

            <div className="keys-roll">
              {KEY_ROWS.map((row, ri) => (
                <div key={row.label} className="keys-row">
                  <button
                    type="button"
                    className="key-pad"
                    onClick={() => player.triggerNote(row.midi, 0.82, 0.3)}
                    title={`Play ${row.label} (${row.key})`}
                  >
                    <span className="key-kbd">{row.key}</span>
                    <span>{row.label}</span>
                  </button>
                  <div className="keys-cells">
                    {Array.from({ length: STEPS }, (_, ci) => {
                      const on = keysGrid[ri][ci];
                      const cur = keysSeqOn && stepCursor === ci;
                      return (
                        <button
                          key={ci}
                          type="button"
                          aria-label={`${row.label} step ${ci + 1}`}
                          aria-pressed={on}
                          className={`key-cell ${on ? 'is-on' : ''} ${cur ? 'is-cur' : ''} ${ci % 4 === 0 ? 'is-beat' : ''}`}
                          onClick={() => toggleKeyCell(ri, ci)}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tool === 'drums' && (
          <div className="ed-drums">
            <div className="ed-subbar">
              <span className="app-code-title is-green">16-STEP DRUM MATRIX</span>
              <div className="ed-tl-actions">
                <button
                  type="button"
                  className={`ed-mini-btn ${drumsSeqOn ? 'is-green' : ''}`}
                  aria-pressed={drumsSeqOn}
                  onClick={() => setDrumsSeqOn((v) => !v)}
                >
                  {drumsSeqOn ? '■ STOP' : '▶ LAYER'}
                </button>
                <button type="button" className="ed-mini-btn is-cyan" onClick={randomizeDrums}>
                  RANDOMIZE
                </button>
                <button
                  type="button"
                  className="ed-mini-btn"
                  onClick={() =>
                    setDrumsGrid({
                      kick: Array(STEPS).fill(false),
                      snare: Array(STEPS).fill(false),
                      clap: Array(STEPS).fill(false),
                      hat: Array(STEPS).fill(false),
                      perc: Array(STEPS).fill(false),
                    })
                  }
                >
                  CLEAR
                </button>
              </div>
            </div>

            <div className="drums-matrix">
              {DRUM_ROWS.map((d) => (
                <div key={d.id} className="drum-row">
                  <button
                    type="button"
                    className="drum-voice"
                    onClick={() => player.triggerDrum(d.id, 0.88)}
                    title={`Audition ${d.label}`}
                  >
                    <span className="key-kbd">{d.key}</span>
                    <span>{d.label}</span>
                  </button>
                  <div className="drum-steps">
                    {Array.from({ length: STEPS }, (_, si) => {
                      const on = drumsGrid[d.id][si];
                      const cur = drumsSeqOn && stepCursor === si;
                      return (
                        <button
                          key={si}
                          type="button"
                          aria-label={`${d.label} step ${si + 1}`}
                          aria-pressed={on}
                          className={`drum-pad ${on ? 'is-on' : ''} ${cur ? 'is-cur' : ''} ${si % 4 === 0 ? 'is-beat' : ''}`}
                          onClick={() => toggleDrumCell(d.id, si)}
                        >
                          <span className="drum-dot" aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tool === 'code' && (
          <div className="ed-code">
            <div className="ed-subbar">
              <div className="code-presets" role="group" aria-label="Strudel starter patterns">
                {CODE_PRESETS.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`ed-mini-btn ${codePresetIdx === idx ? 'is-cyan' : ''}`}
                    aria-pressed={codePresetIdx === idx}
                    onClick={() => selectCodePreset(idx)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={`ed-run-btn ${codeRun ? 'is-on' : ''}`}
                aria-pressed={codeRun}
                onClick={() => setCodeRun((v) => !v)}
              >
                {codeRun ? '■ STOP' : '▶ RUN'}
              </button>
            </div>

            <div className="ed-fx-grid is-3">
              <Slider
                label="LPF CUTOFF"
                valueText={fmtHz(mixer.filterHz)}
                min={0}
                max={100}
                value={hzToSlider(mixer.filterHz)}
                color="#00ff41"
                compact
                onChange={(v) => setMixer({ fltOn: true, filterHz: sliderToHz(v) })}
                onReset={() => setMixer({ filterHz: 20000 })}
              />
              <Slider
                label="DRIVE"
                valueText={`${Math.round(mixer.drive * 100)}%`}
                min={0}
                max={100}
                value={Math.round(mixer.drive * 100)}
                color="#00ff41"
                compact
                onChange={(v) => setMixer({ drvOn: v > 2, drive: v / 100 })}
                onReset={() => setMixer({ drvOn: false, drive: 0.35 })}
              />
              <Slider
                label="DELAY"
                valueText={`${Math.round(mixer.delayMix * 100)}%`}
                min={0}
                max={65}
                value={Math.round(mixer.delayMix * 100)}
                color="#00ff41"
                compact
                onChange={(v) => setMixer({ dlyOn: v > 2, delayMix: v / 100 })}
                onReset={() => setMixer({ dlyOn: false, delayMix: 0.24 })}
              />
            </div>

            <pre className="code-repl">
              <code>{`stack(\n  ${codePreset.drums},\n  ${codePreset.notes}.lpf(${Math.round(mixer.filterHz)})\n).delay(${mixer.delayMix.toFixed(2)})`}</code>
            </pre>

            <div className="code-log">
              <span className="code-ok">[OK]</span>{' '}
              {codeRun ? `Pattern synced · step ${stepCursor + 1}/16` : 'Ready · click RUN or choose a preset'}
            </div>
          </div>
        )}

        {tool === 'rework' && (
          <div className="ed-rework">
            <div className="rework-cards" role="group" aria-label="Rework intensity presets">
              {REWORK_PROFILES.map((p) => {
                const on = Math.abs(reworkPct - p.pct) <= 12;
                return (
                  <button
                    key={p.label}
                    type="button"
                    className={`rework-card ${on ? 'is-on' : ''}`}
                    aria-pressed={on}
                    onClick={() => setReworkPct(p.pct)}
                  >
                    <span className="rework-name">{p.label}</span>
                    <span className="rework-pct">{p.pct}%</span>
                    <span className="rework-note">{p.note}</span>
                  </button>
                );
              })}
            </div>

            <div className="ed-fx-grid">
              <Slider
                label="REWORK INTENSITY"
                valueText={`${reworkPct}%`}
                min={0}
                max={100}
                step={5}
                value={reworkPct}
                color="#00ff41"
                compact
                onChange={setReworkPct}
                onReset={() => setReworkPct(50)}
              />
              <Slider
                label="SEAM CROSSFADE"
                valueText={`${reworkSeam.toFixed(2)}s`}
                min={0}
                max={200}
                step={5}
                value={Math.round(reworkSeam * 100)}
                color="#00ff41"
                compact
                onChange={(v) => setReworkSeam(v / 100)}
                onReset={() => setReworkSeam(0.4)}
              />
            </div>

            <input
              type="text"
              className="rework-prompt"
              aria-label="Rework section prompt"
              value={reworkPrompt}
              onChange={(e) => setReworkPrompt(e.target.value)}
              spellCheck={false}
            />

            <div className="rework-foot">
              <div className="rework-qual" role="group" aria-label="Synthesis quality">
                {REWORK_QUALITIES.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className={`ed-mini-btn ${reworkQual === q ? 'is-green' : ''}`}
                    aria-pressed={reworkQual === q}
                    onClick={() => setReworkQual(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
              <a
                className="ed-run-btn is-on"
                href={`${BRANDING.appUrl}/studio`}
                target="_blank"
                rel="noreferrer"
              >
                ↑ REWORK IN STUDIO ↗
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
