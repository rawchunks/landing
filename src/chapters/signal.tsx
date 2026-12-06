import React, { useEffect, useRef } from 'react';
import { player } from '../lib/audio';
import { creatorLabel, marketUrl } from '../lib/catalog';
import { BRANDING } from '../lib/theme';
import { useStudio } from '../lib/studio';
import { Glitch } from '../components/glitch';
import { emitSparks, frame } from '../scene/bridge';

const fmt = (sec: number): string => {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m < 10 ? '0' : ''}${m}:${r < 10 ? '0' : ''}${r}`;
};

interface Props {
  onNext: () => void;
}

export const Signal: React.FC<Props> = ({ onNext }) => {
  const {
    chapter,
    activeTrack,
    totalPublished,
    playing,
    paused,
    togglePlay,
    prevTrack,
    nextTrack,
    playTick,
  } = useStudio();
  const timeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const trackDur = activeTrack?.extractSeconds || activeTrack?.duration || 0;
    const paint = () => {
      if (paused) player.readTelemetry(frame.telemetry);
      const t = frame.telemetry;
      const dur = t.duration > 0 ? t.duration : trackDur;
      const text = dur > 0 ? `${fmt(t.time)} / ${fmt(dur)}` : '--:-- / --:--';
      if (timeRef.current && timeRef.current.textContent !== text) {
        timeRef.current.textContent = text;
      }
    };

    paint();
    if (!playing || chapter !== 'signal') return;

    let raf = 0;
    const tick = () => {
      if (!document.hidden) paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [chapter, playing, paused, activeTrack]);

  return (
    <section id="signal" className="snap-section chapter-signal" aria-labelledby="heading-signal">
      <div className="chapter-scrim" aria-hidden="true" />
      <div className="chapter-body">
        <div className="chapter-copy-block" data-ui>
          <Glitch
            as="h1"
            id="heading-signal"
            tabIndex={-1}
            text="CREATE AT YOUR OWN CONDITIONS."
            className="chapter-title is-hero"
          />
          <p className="chapter-copy">
            Generate your tracks & lyrics from a simple "vibe." Publish them, and earn with every stream and remix. No subscriptions, no ads. Ever.
          </p>

          <div className="signal-strip" role="region" aria-label="Active record">
            <div className="strip-nav">
              <button
                type="button"
                className={`strip-play ${playing ? 'is-live' : ''}`}
                aria-label={playing ? 'Pause record' : 'Play record'}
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
                className="strip-step"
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
                className="strip-step"
                aria-label="Next track"
                onClick={() => {
                  playTick('skip');
                  nextTrack();
                }}
              >
                ›
              </button>
            </div>

            <div className="strip-track">
              {activeTrack ? (
                <>
                  <a
                    href={marketUrl(activeTrack)}
                    target="_blank"
                    rel="noreferrer"
                    className="strip-title"
                  >
                    {activeTrack.title}
                  </a>
                  <span className="strip-creator">{creatorLabel(activeTrack)}</span>
                </>
              ) : (
                <span className="strip-title">Loading catalog</span>
              )}
            </div>

            <span ref={timeRef} className="strip-time">
              {(activeTrack?.extractSeconds || activeTrack?.duration || 0) > 0
                ? `00:00 / ${fmt(activeTrack?.extractSeconds || activeTrack?.duration || 0)}`
                : '--:-- / --:--'}
            </span>
          </div>

          <div className="signal-actions">
            <a
              href={BRANDING.appUrl}
              className="action-primary"
              onPointerDown={() => {
                playTick('tap');
                emitSparks(0, 0, 0, 0x00ff41, 18, 1.0);
              }}
            >
              Open studio <span aria-hidden="true">↗</span>
            </a>
            <a href={`${BRANDING.appUrl}/market`} className="action-link">
              {totalPublished > 0 ? `Market (${totalPublished} live)` : 'Market'}{' '}
              <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>
      </div>

      <button
        type="button"
        className="scroll-cue"
        aria-label="Scroll to Create"
        onClick={() => {
          playTick('tap');
          onNext();
        }}
        data-ui
      >
        <span aria-hidden="true">↓</span>
      </button>
    </section>
  );
};
