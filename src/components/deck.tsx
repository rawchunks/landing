import React, { useEffect, useRef } from 'react';
import { player } from '../lib/audio';
import { creatorLabel, marketUrl } from '../lib/catalog';
import { useStudio } from '../lib/studio';
import { frame } from '../scene/bridge';

const fmt = (sec: number): string => {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m < 10 ? '0' : ''}${m}:${r < 10 ? '0' : ''}${r}`;
};

interface Props {
  visible: boolean;
}

export const Deck: React.FC<Props> = ({ visible }) => {
  const {
    activeTrack,
    playing,
    paused,
    loop,
    stemCount,
    togglePlay,
    nextTrack,
    prevTrack,
    seek,
    playTick,
  } = useStudio();

  const fillRef = useRef<HTMLDivElement>(null);
  const rangeRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const trackDur = activeTrack?.extractSeconds || activeTrack?.duration || 0;
    const paint = () => {
      if (paused) player.readTelemetry(frame.telemetry);
      const t = frame.telemetry;
      const dur = t.duration > 0 ? t.duration : trackDur;
      const ratio = Math.max(0, Math.min(1, t.progress));
      if (!draggingRef.current) {
        if (fillRef.current) fillRef.current.style.transform = `scaleX(${ratio})`;
        if (rangeRef.current) rangeRef.current.value = String(Math.round(ratio * 1000));
      }
      if (timeRef.current) {
        const text = dur > 0 ? `${fmt(t.time)} / ${fmt(dur)}` : '--:-- / --:--';
        if (timeRef.current.textContent !== text) timeRef.current.textContent = text;
      }
    };

    paint();
    if (!visible || !playing) return;

    let raf = 0;
    const tick = () => {
      if (!document.hidden) paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [visible, playing, paused, activeTrack]);

  const handleScrub = (raw: number) => {
    const ratio = Math.max(0, Math.min(1, raw / 1000));
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${ratio})`;
    seek(ratio, true);
  };

  return (
    <aside
      className={`deck ${visible ? 'is-visible' : 'is-hidden'}`}
      aria-label="Track transport"
      aria-hidden={!visible}
      inert={!visible}
      data-ui
    >
      <div className="deck-bar">
        <div className="deck-track" aria-hidden="true">
          {loop.active && (
            <div
              className="deck-loop"
              style={{
                left: `${loop.start * 100}%`,
                width: `${Math.max(2, (loop.end - loop.start) * 100)}%`,
              }}
            />
          )}
          <div ref={fillRef} className="deck-fill" />
        </div>
        <input
          ref={rangeRef}
          type="range"
          min={0}
          max={1000}
          step={1}
          defaultValue={0}
          className="deck-range"
          aria-label="Seek track position"
          onPointerDown={() => {
            draggingRef.current = true;
          }}
          onPointerUp={() => {
            draggingRef.current = false;
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
          onChange={(e) => handleScrub(Number(e.target.value))}
        />
      </div>

      <div className="deck-inner">
        <div className="deck-controls">
          <button
            type="button"
            className={`deck-btn deck-play ${playing ? 'is-live' : ''}`}
            aria-label={playing ? 'Pause track' : 'Play track'}
            onClick={() => {
              playTick('switch');
              togglePlay();
            }}
          >
            {playing ? (
              <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <rect x="2" y="1.5" width="3" height="9" />
                <rect x="7" y="1.5" width="3" height="9" />
              </svg>
            ) : (
              <svg className="play-glyph" width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <path d="M2 1.5l9 4.5-9 4.5V1.5z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="deck-btn"
            aria-label="Previous track"
            onClick={() => {
              playTick('skip');
              prevTrack();
            }}
          >
            ‹
          </button>
          <button
            type="button"
            className="deck-btn"
            aria-label="Next track"
            onClick={() => {
              playTick('skip');
              nextTrack();
            }}
          >
            ›
          </button>
        </div>

        <div className="deck-info">
          {activeTrack ? (
            <>
              <a
                href={marketUrl(activeTrack)}
                target="_blank"
                rel="noreferrer"
                className="deck-title"
              >
                {activeTrack.title}
              </a>
              <span className="deck-creator">{creatorLabel(activeTrack)}</span>
            </>
          ) : (
            <span className="deck-title">Live catalog</span>
          )}
        </div>

        <div className="deck-meta">
          <span className="deck-badge">{stemCount >= 4 ? '4 STEMS' : 'STEREO'}</span>
          <span ref={timeRef} className="deck-time">
            {(activeTrack?.extractSeconds || activeTrack?.duration || 0) > 0
              ? `00:00 / ${fmt(activeTrack?.extractSeconds || activeTrack?.duration || 0)}`
              : '--:-- / --:--'}
          </span>
        </div>
      </div>
    </aside>
  );
};
