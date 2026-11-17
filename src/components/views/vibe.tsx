import React, { useEffect, useState } from 'react';
import { ENGINES } from '../../anatomy/model';
import { BRANDING } from '../../lib/theme';
import { useStudio } from '../../lib/studio';

const SEEDS = [
  {
    label: 'SYNTH POP',
    text: 'A late-night synth pop song about missing the last train home. Airy vocals, 90 seconds, around 110 BPM.',
  },
  {
    label: 'ACID BREAK',
    text: 'Dry broken drums with a squelchy 303 bassline in A minor, raw warehouse room tone, 128 BPM.',
  },
  {
    label: 'LO-FI SOUL',
    text: 'Warm tape-saturated electric piano, swung acoustic snare, close vocal harmonies in F minor, 94 BPM.',
  },
];

export const Vibe: React.FC = () => {
  const { activeTrack, mode, setMode, setStage, mixer, setMixer } = useStudio();
  const [prompt, setPrompt] = useState(SEEDS[0].text);
  const [imageAttached, setImageAttached] = useState(true);
  const [filling, setFilling] = useState(false);

  useEffect(() => {
    if (!activeTrack) return;
    const tagList = activeTrack.tags.length ? activeTrack.tags.slice(0, 3).join(', ') : 'electronic, indie';
    setPrompt(
      `"${activeTrack.title}" — ${tagList}. Warm punchy mix, tight pocket, 120s arrangement ready for stems.`,
    );
  }, [activeTrack]);

  const handleHandoff = () => {
    setFilling(true);
    window.setTimeout(() => {
      setFilling(false);
      setStage('generate');
    }, 220);
  };

  const eng = ENGINES[mode];

  return (
    <div className="app-view view-vibe">
      <div className="app-bar">
        <div className="app-tabs" role="tablist" aria-label="Studio mode">
          <button type="button" role="tab" aria-selected="true" className="app-tab is-vibe">
            VIBE
          </button>
          <button
            type="button"
            role="tab"
            aria-selected="false"
            className="app-tab is-control"
            onClick={() => setStage('generate')}
          >
            CONTROL
          </button>
        </div>

        <button
          type="button"
          className={`app-credit-pill ${mode === 'master' ? 'is-master' : ''}`}
          onClick={() => setMode(mode === 'fast' ? 'master' : 'fast')}
          title="Switch Fast (5 CR) or Master (10 CR)"
        >
          {eng.name} · {eng.credits} CR ▾
        </button>
      </div>

      <div className="vibe-prompt-box">
        <div className="vibe-prompt-head">
          <span className="app-micro">PROMPT</span>
          <div className="vibe-seeds">
            {SEEDS.map((s) => (
              <button
                key={s.label}
                type="button"
                className="vibe-seed"
                onClick={() => setPrompt(s.text)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <textarea
          className="vibe-textarea"
          aria-label="Song idea prompt"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={3}
          spellCheck={false}
        />
      </div>

      <div className="vibe-inputs">
        <button
          type="button"
          className={`vibe-drop ${imageAttached ? 'is-on' : ''}`}
          aria-pressed={imageAttached}
          onClick={() => setImageAttached((v) => !v)}
        >
          <span className="app-micro">IMAGE PROMPT</span>
          <span className="vibe-drop-body">
            {imageAttached && activeTrack?.cover ? (
              <>
                <img className="vibe-thumb" src={activeTrack.cover} alt="" width="24" height="24" />
                <span>COVER ATTACHED</span>
              </>
            ) : (
              <span>+ ATTACH IMAGE</span>
            )}
          </span>
        </button>

        <button
          type="button"
          className={`vibe-drop ${mixer.hum ? 'is-hum' : ''}`}
          aria-pressed={mixer.hum}
          onClick={() => setMixer({ hum: !mixer.hum })}
          title="Audition vocal-band hum seed filter on live audio"
        >
          <span className="app-micro">HUM / VOICE</span>
          <span className="vibe-drop-body">
            <span className={`vibe-rec-dot ${mixer.hum ? 'is-on' : ''}`} aria-hidden="true" />
            <span>{mixer.hum ? 'HUM FILTER ON' : 'AUDITION HUM'}</span>
          </span>
        </button>
      </div>

      <div className="vibe-foot">
        <button type="button" className="rc-grad-btn" onClick={handleHandoff}>
          {filling ? 'FILLING CONTROL…' : 'VIBE → CONTROL'}
        </button>
        <a
          className="app-ext-link"
          href={`${BRANDING.appUrl}/studio`}
          target="_blank"
          rel="noreferrer"
          title="Run Songwriter Agent in Rawchunks Studio"
        >
          Studio ↗
        </a>
      </div>
    </div>
  );
};
