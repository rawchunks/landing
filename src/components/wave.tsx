import React, { useEffect, useRef } from 'react';
import { STEMS, type StemKey } from '../anatomy/model';
import { creatorLabel } from '../lib/catalog';
import { player } from '../lib/audio';
import { useStudio } from '../lib/studio';

const BARS = 96;

function fallbackPeak(i: number, seed: number): number {
  const t = i / BARS;
  const env = Math.sin(t * Math.PI) * 0.58 + 0.42;
  const beat = Math.abs(Math.sin(t * Math.PI * 16 + seed)) * 0.4;
  const detail = Math.abs(Math.sin(i * 1.7 + seed * 3.1) * Math.cos(i * 0.63 - seed)) * 0.48;
  return Math.min(1, (0.2 + beat + detail) * env);
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `00:${String(s).padStart(2, '0')}`;
}

export const Wave: React.FC = () => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const hitRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);

  const { paused, stage, mode, stems, loop, setLoop, seek, activeTrack, audio } = useStudio();
  const stateRef = useRef({ paused, stage, mode, stems, loop, seek });
  const scrubRef = useRef<{ active: boolean; ratio: number; lastSeek: number }>({
    active: false,
    ratio: 0,
    lastSeek: 0,
  });

  useEffect(() => {
    stateRef.current = { paused, stage, mode, stems, loop, seek };
  }, [paused, stage, mode, stems, loop, seek]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let clock = 1.2;
    let last = 0;
    let frame = 0;
    let visible = true;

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
      const st = stateRef.current;
      const { w, h, dpr } = fit();
      ctx.clearRect(0, 0, w, h);

      // Subtle beat grid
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
      const playhead = scrubRef.current.active ? scrubRef.current.ratio : prog.ratio;
      const liveLvls = player.levels(clock);
      const realPeaks = player.peaks();
      const isStems = st.stage === 'stems';
      const gutter = isStems ? Math.round(28 * dpr) : 0;
      const plotW = Math.max(1, w - gutter);
      const barW = plotW / BARS;
      const padX = Math.max(1, barW * 0.24);

      if (timeRef.current) {
        const curSec = scrubRef.current.active ? scrubRef.current.ratio * prog.duration : prog.time;
        const txt = `${fmtSec(curSec)} / ${fmtSec(prog.duration)}`;
        if (timeRef.current.textContent !== txt) {
          timeRef.current.textContent = txt;
        }
      }

      if (isStems) {
        const laneH = h / 4;
        const seeds: Record<StemKey, number> = { voc: 1.1, drm: 2.7, bas: 4.3, syn: 6.1 };

        // Label rail divider
        ctx.fillStyle = 'rgba(8, 12, 10, 0.92)';
        ctx.fillRect(0, 0, gutter, h);
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.beginPath();
        ctx.moveTo(gutter, 0);
        ctx.lineTo(gutter, h);
        ctx.stroke();

        STEMS.forEach((lane, li) => {
          const level = st.stems[lane.key];
          const on = level > 0.05;
          const cy = laneH * li + laneH * 0.5;
          const amp = laneH * 0.38;
          const peakArr = realPeaks.stems[lane.key] || realPeaks.master;
          const energy = liveLvls[lane.key];

          if (li > 0) {
            ctx.strokeStyle = 'rgba(255,255,255,0.07)';
            ctx.beginPath();
            ctx.moveTo(0, laneH * li);
            ctx.lineTo(w, laneH * li);
            ctx.stroke();
          }

          ctx.fillStyle = lane.color;
          for (let i = 0; i < BARS; i++) {
            const u = i / BARS;
            const raw = peakArr ? peakArr[i] : fallbackPeak(i, seeds[lane.key]);
            const dist = Math.abs(u - playhead);
            const boost = on && dist < 0.035 ? 1 + energy * 0.42 : 1;
            const scale = Math.max(0.25, level);
            const bh = Math.max(1.5 * dpr, Math.min(1, raw * boost * scale) * amp * 2);
            ctx.globalAlpha = on ? (u <= playhead ? 0.94 : 0.46) : 0.14;
            ctx.fillRect(gutter + i * barW + padX * 0.5, cy - bh * 0.5, Math.max(1, barW - padX), bh);
          }

          ctx.globalAlpha = on ? 0.95 : 0.36;
          ctx.font = `700 ${Math.round(8 * dpr)}px "Courier New", monospace`;
          ctx.textBaseline = 'middle';
          ctx.fillStyle = lane.color;
          ctx.fillText(lane.label, 5 * dpr, cy + 0.5 * dpr);
        });
        ctx.globalAlpha = 1;
      } else {
        // Signature multi-band frequency-colored symmetric spectrum (matching real Rawchunks DAW)
        const cy = h * 0.5;
        const maxAmp = h * 0.44;
        const peakArr = realPeaks.master;
        const bw = Math.max(1, barW - padX);

        for (let i = 0; i < BARS; i++) {
          const u = i / BARS;
          const raw = peakArr ? peakArr[i] : fallbackPeak(i, 1.4);
          const dist = Math.abs(u - playhead);
          const boost = dist < 0.03 ? 1 + liveLvls.drm * 0.25 : 1;
          const amp = Math.min(1, raw * boost) * maxAmp;
          const x = i * barW + padX * 0.5;
          const dim = u <= playhead ? 0.95 : 0.48;

          ctx.fillStyle = st.stage === 'generate' && st.mode === 'fast' ? '#00ccff' : '#c028a8';
          ctx.globalAlpha = dim * 0.72;
          ctx.fillRect(x, cy - amp, bw, amp * 2);

          ctx.fillStyle = st.stage === 'generate' && st.mode === 'fast' ? '#38d9ff' : '#d8a828';
          ctx.globalAlpha = dim * 0.84;
          ctx.fillRect(x, cy - amp * 0.68, bw, amp * 1.36);

          ctx.fillStyle = st.stage === 'vibe' ? '#ff3cb8' : '#2ee8ff';
          ctx.globalAlpha = dim;
          ctx.fillRect(x, cy - amp * 0.36, bw, amp * 0.72);
        }
        ctx.globalAlpha = 1;
      }

      // Active loop region highlight
      if (st.loop) {
        const lx0 = gutter + st.loop.start * plotW;
        const lx1 = gutter + st.loop.end * plotW;
        ctx.fillStyle = 'rgba(0, 204, 255, 0.14)';
        ctx.fillRect(lx0, 0, Math.max(2, lx1 - lx0), h);
        ctx.strokeStyle = '#00ccff';
        ctx.lineWidth = Math.max(1.5, dpr);
        ctx.beginPath();
        ctx.moveTo(lx0, 0);
        ctx.lineTo(lx0, h);
        ctx.moveTo(lx1, 0);
        ctx.lineTo(lx1, h);
        ctx.stroke();
      }

      // Playhead needle
      const px = gutter + playhead * plotW;
      ctx.fillStyle = '#00ff41';
      ctx.fillRect(px - Math.max(1, dpr * 0.7), 0, Math.max(1.5, dpr * 1.4), h);
      ctx.beginPath();
      ctx.moveTo(px - 4 * dpr, 0);
      ctx.lineTo(px + 4 * dpr, 0);
      ctx.lineTo(px, 5 * dpr);
      ctx.closePath();
      ctx.fill();
    };

    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
      last = now;
      if (!stateRef.current.paused) clock += dt;
      draw();
      frame = visible && !stateRef.current.paused ? requestAnimationFrame(tick) : 0;
    };

    const start = () => {
      if (!frame && visible) {
        last = 0;
        frame = requestAnimationFrame(tick);
      }
    };

    const stop = () => {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };

    const onCv = (e: Event) => {
      visible = !(e as Event & { skipped?: boolean }).skipped;
      if (visible && !stateRef.current.paused) start();
      else stop();
    };
    wrap.addEventListener('contentvisibilityautostatechange', onCv);

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[entries.length - 1]?.isIntersecting ?? false;
        if (visible && !stateRef.current.paused) start();
        else stop();
      },
      { rootMargin: '120px 0px' },
    );
    io.observe(wrap);

    draw();
    if (!stateRef.current.paused) start();

    return () => {
      stop();
      io.disconnect();
      wrap.removeEventListener('contentvisibilityautostatechange', onCv);
    };
  }, [paused, stage, mode]);

  const ratioFromClientX = (clientX: number): number => {
    const el = hitRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const gutter = stateRef.current.stage === 'stems' ? 28 : 0;
    return Math.max(0, Math.min(0.992, (clientX - rect.left - gutter) / Math.max(1, rect.width - gutter)));
  };

  const onPointerDown: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (e.button !== 0) return;
    const r = ratioFromClientX(e.clientX);
    scrubRef.current = { active: true, ratio: r, lastSeek: performance.now() };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    stateRef.current.seek(r, true);
  };

  const onPointerMove: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (!scrubRef.current.active) return;
    const r = ratioFromClientX(e.clientX);
    scrubRef.current.ratio = r;
    const now = performance.now();
    if (now - scrubRef.current.lastSeek > 75) {
      scrubRef.current.lastSeek = now;
      stateRef.current.seek(r, true);
    }
  };

  const endScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubRef.current.active) return;
    const r = ratioFromClientX(e.clientX);
    scrubRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    stateRef.current.seek(r, true);
  };

  const onKeyDown: React.KeyboardEventHandler<HTMLDivElement> = (e) => {
    const cur = player.progress().ratio;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      seek(Math.min(0.98, cur + 1 / 16), true);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seek(Math.max(0, cur - 1 / 16), true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      seek(0, true);
    } else if (e.key === 'End') {
      e.preventDefault();
      seek(0.95, true);
    }
  };

  const dur = activeTrack?.extractSeconds ?? 16;

  return (
    <div ref={wrapRef} className="wave-deck">
      <div className="wave-head">
        <div className="wave-track">
          {activeTrack?.cover && (
            <img className="wave-cover" src={activeTrack.cover} alt="" width="20" height="20" />
          )}
          <span className="wave-title">{activeTrack ? activeTrack.title : 'Market extract'}</span>
          {activeTrack && <span className="wave-creator">{creatorLabel(activeTrack)}</span>}
        </div>
        <div className="wave-meta">
          {loop && (
            <button
              type="button"
              className="wave-loop-pill"
              onClick={() => setLoop(null, null)}
              title="Clear active loop"
            >
              LOOP {Math.round(loop.start * dur)}–{Math.round(loop.end * dur)}s ×
            </button>
          )}
          {audio.separated && <span className="wave-badge">4 STEMS</span>}
          <span ref={timeRef} className="wave-time" data-readout="">
            00:00 / 00:16
          </span>
        </div>
      </div>

      <div
        ref={hitRef}
        className="wave-stage"
        role="slider"
        tabIndex={0}
        aria-label="Scrub audio extract timeline"
        aria-valuemin={0}
        aria-valuemax={dur}
        aria-valuenow={0}
        title="Click or drag to seek"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endScrub}
        onPointerCancel={endScrub}
        onKeyDown={onKeyDown}
      >
        <canvas ref={canvasRef} className="wave-canvas" />
      </div>
    </div>
  );
};
