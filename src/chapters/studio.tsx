import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Drum } from '../lib/audio';
import { useStudio, type StudioTab } from '../lib/studio';
import { emitSparks, frame } from '../scene/bridge';

const TABS: readonly { id: StudioTab; label: string }[] = [
  { id: 'edit', label: 'EDIT' },
  { id: 'play', label: 'PLAY' },
  { id: 'mix', label: 'MIX' },
] as const;

const TOOLS: readonly { title: string; detail: string; hex: number }[] = [
  { title: 'Edit', detail: 'Regenerate selected sections', hex: 0x00ff41 },
  { title: 'Layer & Accompany', detail: 'Add new instruments or full band', hex: 0x00ccff },
  { title: 'Extend & Restyle', detail: 'Continue or full cover', hex: 0xff00a0 },
  { title: 'Wave Sculpt', detail: 'Drag peaks, curves & fades', hex: 0xffaa00 },
  { title: 'Synced Lyrics', detail: 'Click any word to seek', hex: 0x00ccff },
  { title: 'Takes & Commits', detail: 'Layer-up or compare #TK extracts', hex: 0x00ff41 },
] as const;

const PADS: readonly { drum: Drum; label: string; key: string; hex: number }[] = [
  { drum: 'kick', label: 'KICK', key: '1', hex: 0x00ff41 },
  { drum: 'snare', label: 'SNARE', key: '2', hex: 0x00ccff },
  { drum: 'hat', label: 'HAT', key: '3', hex: 0xffaa00 },
  { drum: 'synth', label: 'SYNTH', key: '4', hex: 0xff00a0 },
] as const;

export const Studio: React.FC = () => {
  const {
    chapter,
    studioTab,
    setStudioTab,
    mixer,
    setMixer,
    loop,
    clearLoop,
    triggerDrum,
    playTick,
  } = useStudio();

  const [activeTool, setActiveTool] = useState(0);
  const [litPad, setLitPad] = useState(-1);
  const padRef = useRef<HTMLDivElement>(null);
  const flashTimerRef = useRef(0);

  const hitPad = useCallback(
    (idx: number) => {
      const item = PADS[idx];
      if (!item) return;
      triggerDrum(item.drum);
      frame.padPulse[idx] = 1;
      emitSparks((idx - 1.5) * 0.75, 0.2, 0, item.hex, 28, 1.35);
      setLitPad(idx);
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setLitPad(-1), 130);
    },
    [triggerDrum],
  );

  useEffect(() => () => window.clearTimeout(flashTimerRef.current), []);

  useEffect(() => {
    if (chapter !== 'studio') return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const idx = PADS.findIndex((p) => p.key === event.key);
      if (idx >= 0) {
        event.preventDefault();
        hitPad(idx);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chapter, hitPad]);

  const updateXy = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cutoff = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const drive = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    setMixer({ cutoff, drive });
  };

  const handleXyKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.12 : 0.05;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      setMixer({ cutoff: Math.min(1, mixer.cutoff + step) });
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setMixer({ cutoff: Math.max(0, mixer.cutoff - step) });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setMixer({ drive: Math.min(1, mixer.drive + step) });
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setMixer({ drive: Math.max(0, mixer.drive - step) });
    }
  };

  const focusTool = (idx: number, spark = false) => {
    setActiveTool(idx);
    frame.editFocus = idx;
    if (spark) {
      playTick('tap');
      emitSparks((idx - 2.5) * 0.4, 0.25, 0, TOOLS[idx].hex, 18, 1.0);
    }
  };

  const xPos = `calc(8px + ${mixer.cutoff} * (100% - 16px))`;
  const yPos = `calc(8px + ${1 - mixer.drive} * (100% - 16px))`;

  return (
    <section id="studio" className="snap-section chapter-studio" aria-labelledby="heading-studio">
      <div className="chapter-scrim" aria-hidden="true" />
      <div className="chapter-body">
        <div className="chapter-copy-block" data-ui>
          <h2 id="heading-studio" tabIndex={-1} className="chapter-title">
            FROM RAW CHUNKS TO A STUDIO RELEASE.
          </h2>
          <p className="chapter-copy">
            Professional DAW studio to control & edit any layer with down to millisecond control. Remix, add new instruments and FX, or shape your song's waveforms with your finger to hear it change in real-time.
          </p>

          <div className="studio-bar">
            <div className="studio-tabs" role="tablist" aria-label="Workstation tools">
              {TABS.map((item) => {
                const selected = studioTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    id={`tab-studio-${item.id}`}
                    aria-selected={selected}
                    aria-controls={`panel-studio-${item.id}`}
                    className={`tab-btn ${selected ? 'is-active' : ''}`}
                    onClick={() => setStudioTab(item.id)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {loop.active && (
              <button
                type="button"
                className="clear-loop-btn"
                onClick={() => {
                  playTick('latch');
                  clearLoop();
                }}
              >
                Clear loop
              </button>
            )}
          </div>

          {studioTab === 'edit' && (
            <div
              id="panel-studio-edit"
              role="tabpanel"
              aria-labelledby="tab-studio-edit"
              className="studio-panel"
            >
              <div className="tool-grid" role="group" aria-label="Surgical editing tools">
                {TOOLS.map((tool, idx) => {
                  const active = activeTool === idx;
                  return (
                    <button
                      key={tool.title}
                      type="button"
                      className={`tool-cell ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      onPointerEnter={() => focusTool(idx, false)}
                      onFocus={() => focusTool(idx, false)}
                      onClick={() => focusTool(idx, true)}
                    >
                      <span className="tool-title">{tool.title}</span>
                      <span className="tool-detail">{tool.detail}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {studioTab === 'play' && (
            <div
              id="panel-studio-play"
              role="tabpanel"
              aria-labelledby="tab-studio-play"
              className="studio-panel"
            >
              <div className="beats-grid">
                {PADS.map((pad, idx) => (
                  <button
                    key={pad.drum}
                    type="button"
                    className={`beat-pad beat-${pad.drum} ${litPad === idx ? 'is-hit' : ''}`}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      hitPad(idx);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        hitPad(idx);
                      }
                    }}
                  >
                    <span className="beat-name">{pad.label}</span>
                    <span className="beat-key" aria-hidden="true">{pad.key}</span>
                  </button>
                ))}
              </div>
              <p className="panel-spec">
                Keys piano roll (1/4–1/32) · 16-step Drums · Live Code & Algorithmic Composer · Slice Sampler.
              </p>
            </div>
          )}

          {studioTab === 'mix' && (
            <div
              id="panel-studio-mix"
              role="tabpanel"
              aria-labelledby="tab-studio-mix"
              className="studio-panel"
            >
              <div
                ref={padRef}
                tabIndex={0}
                role="slider"
                aria-label="Filter cutoff and drive pad. Use arrow keys or drag."
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(mixer.cutoff * 100)}
                aria-valuetext={`Filter ${Math.round(mixer.cutoff * 100)}%, Drive ${Math.round(mixer.drive * 100)}%`}
                className="xy-pad"
                onKeyDown={handleXyKey}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  playTick('tap');
                  updateXy(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (e.buttons > 0 || e.currentTarget.hasPointerCapture(e.pointerId)) {
                    updateXy(e.clientX, e.clientY);
                  }
                }}
              >
                <span className="xy-axis xy-x" aria-hidden="true">
                  FLT {Math.round(mixer.cutoff * 100)}
                </span>
                <span className="xy-axis xy-y" aria-hidden="true">
                  DRV {Math.round(mixer.drive * 100)}
                </span>
                <span className="xy-cross-h" aria-hidden="true" style={{ top: yPos }} />
                <span className="xy-cross-v" aria-hidden="true" style={{ left: xPos }} />
                <span className="xy-dot" aria-hidden="true" style={{ left: xPos, top: yPos }} />
              </div>
              <p className="panel-spec">
                Per-lane 3-band EQ, Filter, Drive, Chorus, Delay, Reverb, Compressor & 3D Spatial.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
