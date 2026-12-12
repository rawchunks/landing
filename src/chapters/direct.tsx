import React, { useEffect, useRef, useState } from 'react';
import { marketUrl } from '../lib/catalog';
import { useStudio, type CutStyle } from '../lib/studio';
import { emitSparks } from '../scene/bridge';

const COMPACT_QUERY = '(max-width: 899px)';

const CUTS: readonly { id: CutStyle; label: string; detail: string; hex: number }[] = [
  {
    id: 'cut',
    label: 'DIRECTOR',
    detail:
      'Arrange [Intro] [Verse] [Chorus] [Drop] [Silence] blocks and vocal delivery cues. Dial tempo (40–220 BPM), key, scale, and duration (15–300s).',
    hex: 0x00ff41,
  },
  {
    id: 'whip',
    label: 'STORYBOARD',
    detail:
      'Upload a vocal reference (up to 4 min) or Save Voice from any track. Reuse that singer across future records with 10–100% resemblance.',
    hex: 0x00ccff,
  },
  {
    id: 'punch',
    label: 'EDITOR CUT',
    detail:
      'Fast sketches ($0.05) for rapid ideation or Master renders ($0.10) for release-grade density. Pay-per-use credits or USDC.',
    hex: 0xffaa00,
  },
] as const;

export const Direct: React.FC = () => {
  const {
    videoTracks,
    activeVideoTrack,
    playing,
    cutStyle,
    setCutStyle,
    playTrack,
    playTick,
  } = useStudio();

  const [compact, setCompact] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(COMPACT_QUERY).matches,
  );
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const panelRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const mq = window.matchMedia(COMPACT_QUERY);
    const sync = () => setCompact(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const cleanups: (() => void)[] = [];
    for (let i = 0; i < CUTS.length; i++) {
      const panel = panelRefs.current[i];
      if (!panel) continue;
      const item = CUTS[i];
      const onMatch = () => setCutStyle(item.id);
      panel.addEventListener('beforematch', onMatch);
      cleanups.push(() => panel.removeEventListener('beforematch', onMatch));
    }
    return () => cleanups.forEach((fn) => fn());
  }, [setCutStyle]);

  useEffect(() => {
    for (let i = 0; i < CUTS.length; i++) {
      const panel = panelRefs.current[i];
      if (!panel) continue;
      if (CUTS[i].id === cutStyle) {
        panel.removeAttribute('hidden');
      } else {
        panel.setAttribute('hidden', 'until-found');
      }
    }
  }, [cutStyle]);

  const reel = videoTracks.slice(0, 3);
  const activeIdx = Math.max(
    0,
    CUTS.findIndex((item) => item.id === cutStyle),
  );

  const selectCut = (idx: number, moveFocus = false) => {
    const item = CUTS[idx];
    if (!item) return;
    setCutStyle(item.id);
    emitSparks(0, 0.1, 0, item.hex, 24, 1.3);
    if (moveFocus) tabRefs.current[idx]?.focus();
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    let nextIdx = -1;
    if (event.key === 'ArrowRight') {
      nextIdx = (activeIdx + 1) % CUTS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (activeIdx - 1 + CUTS.length) % CUTS.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = CUTS.length - 1;
    }
    if (nextIdx >= 0) {
      event.preventDefault();
      event.stopPropagation();
      selectCut(nextIdx, true);
    }
  };

  const copyBlock = (
    <div key="copy" className="chapter-copy-block" data-ui>
      <h2 id="heading-direct" tabIndex={-1} className="chapter-title">
        A VIDEO PRODUCTION CREW FOR YOUR SONG.
      </h2>
      <p className="chapter-copy">
        A Director to lock storyboards, visual refs, and real-time scenes synced to your beat & lyrics. A Producer to assemble quality and transitions. At $0.50 per song-minute. Infinite
      </p>

      <div
        className="create-tabs is-triple"
        role="tablist"
        aria-label="Video production modes"
        onKeyDown={handleTabKeyDown}
      >
        {CUTS.map((item, idx) => {
          const selected = idx === activeIdx;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              id={`tab-direct-${item.id}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              className={`create-tab ${selected ? 'is-active' : ''}`}
              onClick={() => selectCut(idx)}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="detail-stack">
        {CUTS.map((item, idx) => {
          const selected = idx === activeIdx;
          return (
            <div
              key={item.id}
              ref={(el) => {
                panelRefs.current[idx] = el;
              }}
              id={`panel-direct-${item.id}`}
              role="tabpanel"
              aria-labelledby={`tab-direct-${item.id}`}
              tabIndex={selected ? 0 : undefined}
              hidden={selected ? undefined : ('until-found' as unknown as boolean)}
              className="detail-panel"
            >
              <div className="create-detail">
                <p className="create-detail-text">{item.detail}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const reelBlock =
    reel.length > 0 ? (
      <div key="reel" className="video-reel" data-ui>
        <div className="video-reel-head">
          <span className="video-badge">LIVE VIDEO</span>
          {activeVideoTrack && (
            <a
              href={marketUrl(activeVideoTrack)}
              target="_blank"
              rel="noreferrer"
              className="video-watch"
            >
              Watch full <span aria-hidden="true">↗</span>
            </a>
          )}
        </div>

        <div className="video-reel-chips" role="group" aria-label="Published music videos">
          {reel.map((track) => {
            const active = activeVideoTrack?.id === track.id;
            return (
              <button
                key={track.id}
                type="button"
                className={`reel-chip ${active ? 'is-active' : ''}`}
                aria-pressed={active}
                onClick={() => {
                  playTick('tap');
                  playTrack(track, playing);
                  emitSparks(0, 0.1, 0, 0x00ff41, 22, 1.2);
                }}
              >
                <span className="reel-dot" aria-hidden="true" />
                <span className="reel-title">{track.title}</span>
              </button>
            );
          })}
        </div>
      </div>
    ) : null;

  return (
    <section id="direct" className="snap-section chapter-direct" aria-labelledby="heading-direct">
      <div className="chapter-scrim" aria-hidden="true" />
      <div className="chapter-body">
        {compact ? (
          <>
            {reelBlock}
            {copyBlock}
          </>
        ) : (
          <>
            {copyBlock}
            {reelBlock}
          </>
        )}
      </div>
    </section>
  );
};
