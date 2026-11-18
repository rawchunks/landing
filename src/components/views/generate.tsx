import React, { useState } from 'react';
import { BRANDING } from '../../lib/theme';
import { useStudio } from '../../lib/studio';

interface TagDef {
  id: string;
  label: string;
}

const STYLE_TAGS: readonly TagDef[] = [
  { id: 'bass', label: 'PUNCHY 808 BASS' },
  { id: 'synth', label: 'WARM ANALOG SYNTH' },
  { id: 'drums', label: 'CRISP ACOUSTIC DRUMS' },
  { id: 'vocals', label: 'AIRY LEAD VOCALS' },
  { id: 'lofi', label: 'LO-FI TAPE SATURATION' },
  { id: 'strings', label: 'WIDE STEREO REVERB' },
];

const DURATIONS = ['60s', '120s (DEFAULT)', '180s'] as const;
const TEMPOS = ['AUTO', '98 BPM', '118 BPM', '128 BPM'] as const;
const KEYS = ['AUTO', 'A MINOR', 'C MAJOR', 'F# MINOR'] as const;
const VOICES = ['DEFAULT', 'CUSTOM VOICE', 'INSTRUMENTAL'] as const;

export const Generate: React.FC = () => {
  const { mode, setMode, setStage, setMixer, applyPreset, activeTrack } = useStudio();
  const [selected, setSelected] = useState<string[]>(['bass', 'synth']);
  const [durIdx, setDurIdx] = useState(1);
  const [tempoIdx, setTempoIdx] = useState(0);
  const [keyIdx, setKeyIdx] = useState(0);
  const [voiceIdx, setVoiceIdx] = useState(0);

  const syncTagDsp = (tags: string[]) => {
    const has = (id: string) => tags.includes(id);
    setMixer({
      eqOn: true,
      bassDb: has('bass') ? 4.5 : 0,
      midDb: has('synth') ? 2.5 : has('drums') ? 1.5 : 0,
      highDb: has('vocals') ? 4.0 : has('drums') ? 2.0 : 0,
      fltOn: true,
      filterHz: has('lofi') ? 5400 : 20000,
      drvOn: has('lofi'),
      drive: has('lofi') ? 0.42 : 0.25,
      dlyOn: has('strings'),
      delayMix: has('strings') ? 0.26 : 0.18,
    });
  };

  const toggleTag = (id: string) => {
    setSelected((prev) => {
      const next = prev.includes(id)
        ? prev.filter((t) => t !== id)
        : prev.length < 5
          ? [...prev, id]
          : [...prev.slice(1), id];
      syncTagDsp(next);
      return next;
    });
  };

  const cycleVoice = () => {
    const next = (voiceIdx + 1) % VOICES.length;
    setVoiceIdx(next);
    if (VOICES[next] === 'INSTRUMENTAL') {
      applyPreset('instrumental');
    } else {
      applyPreset('all');
    }
  };

  return (
    <div className="app-view view-generate">
      <div className="app-bar">
        <span className="app-code-title">
          STUDIO_CREATE {activeTrack ? `· ${activeTrack.title.toUpperCase()}` : ''}
        </span>
        <div className="gen-mode-group" role="group" aria-label="Synthesis engine">
          <button
            type="button"
            className="gen-mode-btn is-fast"
            aria-pressed={mode === 'fast'}
            onClick={() => setMode('fast')}
          >
            FAST · 5
          </button>
          <button
            type="button"
            className="gen-mode-btn is-master"
            aria-pressed={mode === 'master'}
            onClick={() => setMode('master')}
          >
            MASTER · 10
          </button>
        </div>
      </div>

      <div className="gen-section-strip">
        <span className="gen-strip-label is-cyan">DETAILS</span>
        <span className="app-pill">CORE</span>
        <span className="gen-strip-meta">
          {activeTrack ? activeTrack.title : 'Untitled Draft'} · {VOICES[voiceIdx]}
        </span>
      </div>

      <div className="gen-panel">
        <div className="gen-panel-head">
          <span className="gen-panel-title">GLOBAL PARAMETERS</span>
          <span className="gen-count">{selected.length}/5 TAGS · LIVE EQ</span>
        </div>

        <div className="gen-tags" role="group" aria-label="Style tags">
          {STYLE_TAGS.map((tag) => {
            const on = selected.includes(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                className="gen-tag"
                aria-pressed={on}
                onClick={() => toggleTag(tag.id)}
              >
                {tag.label}
              </button>
            );
          })}
        </div>

        <div className="gen-grid">
          <button
            type="button"
            className="gen-field"
            onClick={() => setDurIdx((i) => (i + 1) % DURATIONS.length)}
          >
            <span className="app-micro">DURATION</span>
            <span className="gen-field-val">{DURATIONS[durIdx]}</span>
          </button>

          <button
            type="button"
            className="gen-field"
            onClick={() => setTempoIdx((i) => (i + 1) % TEMPOS.length)}
          >
            <span className="app-micro">TEMPO (BPM)</span>
            <span className="gen-field-val">{TEMPOS[tempoIdx]}</span>
          </button>

          <button
            type="button"
            className="gen-field"
            onClick={() => setKeyIdx((i) => (i + 1) % KEYS.length)}
          >
            <span className="app-micro">KEY &amp; SCALE</span>
            <span className="gen-field-val">{KEYS[keyIdx]}</span>
          </button>

          <button
            type="button"
            className={`gen-field ${VOICES[voiceIdx] === 'INSTRUMENTAL' ? 'is-accent' : ''}`}
            onClick={cycleVoice}
            title="Click to switch Default, Custom Voice, or Instrumental (mutes live vocals)"
          >
            <span className="app-micro">VOICE</span>
            <span className="gen-field-val">{VOICES[voiceIdx]}</span>
          </button>
        </div>
      </div>

      <div className="gen-section-strip">
        <span className="gen-strip-label is-pink">FINANCIALS</span>
        <span className="app-pill">RATES</span>
        <span className="gen-strip-meta">$0.01/MIN STREAM · $5 LICENSE · 80/20 SPLIT</span>
      </div>

      <div className="vibe-foot">
        <a
          className="rc-grad-btn"
          href={`${BRANDING.appUrl}/studio`}
          target="_blank"
          rel="noreferrer"
        >
          GENERATE IN STUDIO ↗
        </a>
        <button type="button" className="app-ext-link" onClick={() => setStage('stems')}>
          Stems →
        </button>
      </div>
    </div>
  );
};
