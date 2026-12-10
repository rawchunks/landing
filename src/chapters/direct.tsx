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

  const reel = videoTracks.slice(0, 3);

  return (
    <section id="direct" className="snap-section chapter-direct" aria-labelledby="heading-direct">
      <div className="chapter-scrim" aria-hidden="true" />
      <div className="chapter-body">
        <div className="chapter-copy-block" data-ui>
          <h2 id="heading-direct" tabIndex={-1} className="chapter-title">
            Direct the music video on the same beat.
          </h2>
          <p className="chapter-copy">
            Lock storyboards, transitions, and beat accents to your stems and synced lyrics, then ship straight to your song page.
          </p>

          <div className="cut-group" role="group" aria-label="Video cut style">
            {CUTS.map((item) => {
              const active = cutStyle === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`cut-btn ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => {
                    setCutStyle(item.id);
                    emitSparks(0, 0.1, 0, item.hex, 24, 1.3);
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {reel.length > 0 && (
            <div className="video-reel">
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
          )}
        </div>
      </div>
    </section>
  );
};
