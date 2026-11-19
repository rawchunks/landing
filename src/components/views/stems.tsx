import React, { useEffect, useRef } from 'react';
import { STEMS, type StemKey } from '../../anatomy/model';
import { player } from '../../lib/audio';
import { useStudio, type Preset } from '../../lib/studio';
import { Slider } from '../slider';

const TARGETS: readonly { id: Preset; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'voc', label: 'Vocals' },
  { id: 'drm', label: 'Drums' },
  { id: 'bas', label: 'Bass' },
  { id: 'syn', label: 'Other' },
  { id: 'instrumental', label: 'Instrumental' },
];

function sparkPath(peaks: Float32Array | null, seed: number): string {
  const n = 36;
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 100;
    const raw = peaks
      ? peaks[Math.min(peaks.length - 1, Math.floor((i / n) * peaks.length))]
      : 0.25 + 0.55 * Math.abs(Math.sin(i * 0.72 + seed) * Math.cos(i * 0.31 - seed * 0.7));
    const amp = Math.max(2, raw * 13);
    pts.push(`M${x.toFixed(1)},${(15 - amp).toFixed(1)}L${x.toFixed(1)},${(15 + amp).toFixed(1)}`);
  }
  return pts.join(' ');
}

export const Stems: React.FC = () => {
  const { stems, solo, setStem, toggleStem, soloStem, applyPreset, audio, paused, setStage } = useStudio();
  const meterRefs = useRef<Record<StemKey, HTMLSpanElement | null>>({
    voc: null,
    drm: null,
    bas: null,
    syn: null,
  });

  useEffect(() => {
    let frame = 0;
    let clock = 0;
    let last = 0;

    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
      last = now;
      if (!paused) clock += dt;
      const lvls = player.levels(clock);
      for (const s of STEMS) {
        const el = meterRefs.current[s.key];
        if (!el) continue;
        const pct = Math.max(5, Math.min(100, Math.round(lvls[s.key] * 100)));
        el.style.transform = `scaleY(${(pct / 100).toFixed(3)})`;
      }
      frame = !paused ? requestAnimationFrame(tick) : 0;
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [paused]);

  const activeTarget = (): Preset | null => {
    const on = (k: StemKey) => stems[k] > 0.05;
    if (on('voc') && on('drm') && on('bas') && on('syn')) return 'all';
    if (!on('voc') && on('drm') && on('bas') && on('syn')) return 'instrumental';
    const live = STEMS.filter((s) => on(s.key));
    if (live.length === 1) return live[0].key;
    return null;
  };

  const curTarget = activeTarget();
  const peaks = player.peaks();
  const seeds: Record<StemKey, number> = { voc: 1.1, drm: 2.7, bas: 4.3, syn: 6.1 };

  return (
    <div className="app-view view-stems">
      <div className="app-bar">
        <span className="app-code-title is-green">AI STUDIO // EXTRACT</span>
        <div className="stems-badges">
          <span className="app-pill is-cyan">
            TARGET: {(TARGETS.find((t) => t.id === curTarget)?.label ?? 'CUSTOM').toUpperCase()}
          </span>
          <span className={`app-pill ${audio.separated ? 'is-green' : ''}`}>
            {audio.separated ? '4 DEMUCS STEMS' : '4-BAND LIVE'}
          </span>
        </div>
      </div>

      <div className="extract-targets" role="group" aria-label="Stem isolation presets">
        {TARGETS.map((t) => {
          const on = curTarget === t.id;
          return (
            <button
              key={t.id}
              type="button"
              className="extract-chip"
              aria-pressed={on}
              onClick={() => applyPreset(t.id)}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="stem-matrix">
        {STEMS.map((s) => {
          const val = stems[s.key];
          const muted = val <= 0.05;
          const isSolo = solo === s.key;
          const pct = Math.round(val * 100);
          return (
            <div
              key={s.key}
              className={`stem-tile ${muted ? 'is-muted' : ''}`}
              style={{ '--stem-col': s.color } as React.CSSProperties}
            >
              <div className="stem-tile-top">
                <div className="stem-id">
                  <span className="stem-tag" style={{ borderColor: s.color, color: s.color }}>
                    {s.label}
                  </span>
                  <span className="stem-name">{s.name}</span>
                </div>
                <div className="stem-ms">
                  <button
                    type="button"
                    className={`stem-ms-btn ${muted ? 'is-mute' : ''}`}
                    aria-pressed={muted}
                    aria-label={`Mute ${s.name}`}
                    onClick={() => toggleStem(s.key)}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    className={`stem-ms-btn ${isSolo ? 'is-solo' : ''}`}
                    aria-pressed={isSolo}
                    aria-label={`Solo ${s.name}`}
                    onClick={() => soloStem(s.key)}
                  >
                    S
                  </button>
                </div>
              </div>

              <div className="stem-spark-row" aria-hidden="true">
                <svg className="stem-spark" viewBox="0 0 100 30" preserveAspectRatio="none">
                  <path
                    d={sparkPath(peaks.stems[s.key] || peaks.master, seeds[s.key])}
                    stroke={s.color}
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    opacity={muted ? 0.25 : 0.78}
                  />
                </svg>
                <div className="stem-meter-track">
                  <span
                    ref={(node) => {
                      meterRefs.current[s.key] = node;
                    }}
                    className="stem-meter-fill"
                    style={{ backgroundColor: s.color }}
                  />
                </div>
              </div>

              <Slider
                label="LEVEL"
                valueText={`${pct}%`}
                min={0}
                max={100}
                step={1}
                value={pct}
                color={s.color}
                compact
                onChange={(v) => setStem(s.key, v / 100)}
                onReset={() => setStem(s.key, s.defaultLevel)}
              />
            </div>
          );
        })}
      </div>

      <div className="stems-foot">
        <span className="app-micro">DRAG FADERS · DOUBLE-CLICK TO RESET</span>
        <button type="button" className="app-ext-link" onClick={() => setStage('edit')}>
          Open Editor →
        </button>
      </div>
    </div>
  );
};
