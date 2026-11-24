import React, { useEffect, useRef } from 'react';
import { STAGES, STEMS } from '../anatomy/model';
import { useStudio } from '../lib/studio';
import { Machine } from '../components/machine';
import { Wave } from '../components/wave';
import { Screen } from '../components/screen';

export const Pipeline: React.FC = () => {
  const {
    stage,
    setStage,
    mode,
    setMode,
    stems,
    toggleStem,
    tracks,
    nextTrack,
    prevTrack,
    audio,
    toggleAudio,
  } = useStudio();

  const barRef = useRef<HTMLDivElement>(null);

  // Roving tabindex fallback only when native focusgroup is unsupported
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || 'focusGroup' in HTMLElement.prototype) return;

    const getItems = () => Array.from(bar.querySelectorAll<HTMLButtonElement>('button'));
    const init = getItems();
    init.forEach((b, i) => {
      b.tabIndex = i === 0 ? 0 : -1;
    });

    const onFocusIn = (e: FocusEvent) => {
      const items = getItems();
      const target = e.target as HTMLButtonElement | null;
      if (target && items.includes(target)) {
        items.forEach((b) => {
          b.tabIndex = b === target ? 0 : -1;
        });
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const items = getItems();
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (idx === -1) return;
      const rtl = getComputedStyle(bar).direction === 'rtl';
      let next = -1;
      if (e.key === 'ArrowRight') next = (idx + (rtl ? -1 : 1) + items.length) % items.length;
      else if (e.key === 'ArrowLeft') next = (idx + (rtl ? 1 : -1) + items.length) % items.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = items.length - 1;
      else return;
      e.preventDefault();
      items.forEach((b, i) => {
        b.tabIndex = i === next ? 0 : -1;
      });
      items[next].focus();
    };

    bar.addEventListener('focusin', onFocusIn);
    bar.addEventListener('keydown', onKeyDown);
    return () => {
      bar.removeEventListener('focusin', onFocusIn);
      bar.removeEventListener('keydown', onKeyDown);
    };
  }, [tracks.length]);

  const toolbarFocusGroup = { focusgroup: 'toolbar wrap' } as React.HTMLAttributes<HTMLDivElement>;

  return (
    <div className="section-content pipeline-viewport">
      <div className="studio-split">
        <div className="studio-deck-col">
          <div className="studio-press-slot">
            <Machine stage={stage} onStageChange={setStage} />
          </div>

          <Wave />

          <div
            ref={barRef}
            className="hw-dock"
            role="toolbar"
            aria-label="Live studio deck controls"
            {...toolbarFocusGroup}
          >
            <div className="hw-group" role="group" aria-label="Track playback">
              <button
                type="button"
                className="hw-icon"
                aria-pressed={audio.playing}
                onClick={toggleAudio}
                title="Toggle extract audio"
                aria-label="Toggle extract audio"
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  {audio.playing ? (
                    <>
                      <rect x="6" y="4" width="4" height="16" />
                      <rect x="14" y="4" width="4" height="16" />
                    </>
                  ) : (
                    <path d="M6 4l14 8-14 8V4z" />
                  )}
                </svg>
              </button>

              {tracks.length > 1 && (
                <>
                  <button
                    type="button"
                    className="hw-icon"
                    onClick={prevTrack}
                    title="Previous Market track"
                    aria-label="Previous Market track"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                      <path d="M15 6l-6 6 6 6" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="hw-icon"
                    onClick={nextTrack}
                    title="Next Market track"
                    aria-label="Next Market track"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </button>
                </>
              )}
            </div>

            <span className="hw-sep" role="separator" aria-orientation="vertical" />

            <div className="hw-group" role="group" aria-label="Stages">
              {STAGES.map((item) => {
                const on = item.id === stage;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={on}
                    title={`${item.code} ${item.title}`}
                    aria-label={`${item.code} ${item.title}`}
                    className="hw-pip"
                    style={on ? { borderColor: item.color, color: item.color } : undefined}
                    onClick={() => setStage(item.id)}
                  >
                    {item.code}
                  </button>
                );
              })}
            </div>

            <span className="hw-sep" role="separator" aria-orientation="vertical" />

            <button
              type="button"
              className="hw-mode"
              aria-pressed={mode === 'master'}
              title="Toggle 8-step Fast or 50-step Master"
              aria-label="Toggle 50-step Master synthesis"
              onClick={() => {
                setMode(mode === 'master' ? 'fast' : 'master');
                if (stage === 'vibe') setStage('generate');
              }}
            >
              {mode === 'master' ? '50' : '8'}
            </button>

            <span className="hw-sep" role="separator" aria-orientation="vertical" />

            <div className="hw-group" role="group" aria-label="Stems">
              {STEMS.map((s) => {
                const active = stems[s.key] > 0.05;
                return (
                  <button
                    key={s.key}
                    type="button"
                    className="hw-stem"
                    aria-pressed={active}
                    title={`Toggle ${s.name} stem`}
                    aria-label={`Toggle ${s.name} stem`}
                    style={{
                      borderColor: active ? s.color : '#2a2a2a',
                      color: active ? s.color : '#555',
                    }}
                    onClick={() => {
                      toggleStem(s.key);
                      if (stage !== 'stems' && stage !== 'edit') setStage('stems');
                    }}
                  >
                    <span className="hw-stem-bar" style={{ backgroundColor: active ? s.color : '#333' }} />
                    {s.label[0]}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="studio-app-col">
          <Screen />
        </div>
      </div>
    </div>
  );
};
