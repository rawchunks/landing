import React from 'react';
import type { Stem } from '../lib/audio';
import { useStudio } from '../lib/studio';
import { emitSparks, frame } from '../scene/bridge';

const STEM_META: readonly { key: Stem; short: string; name: string; hex: number }[] = [
  { key: 'voc', short: 'VOC', name: 'Vocals', hex: 0x00ccff },
  { key: 'drm', short: 'DRM', name: 'Drums', hex: 0x00ff41 },
  { key: 'bas', short: 'BAS', name: 'Bass', hex: 0xff00a0 },
  { key: 'syn', short: 'SYN', name: 'Synths', hex: 0xffaa00 },
] as const;

export const Stems: React.FC = () => {
  const { stemsMuted, solo, toggleStem, soloStem, playTick } = useStudio();

  return (
    <section id="stems" className="snap-section chapter-stems" aria-labelledby="heading-stems">
      <div className="chapter-scrim" aria-hidden="true" />
      <div className="chapter-body">
        <div className="chapter-copy-block" data-ui>
          <h2 id="heading-stems" tabIndex={-1} className="chapter-title">
            GRANULAR CONTROL. PHYSICAL SEPARATION.
          </h2>
          <p className="chapter-copy">
            Split any track into isolated stems: vocals, drums, bass, synths, and fine instruments into live lanes. Or sample and generate new ones from scratch.
          </p>

          <div className="stem-grid" role="group" aria-label="Stem mixer">
            {STEM_META.map((item, idx) => {
              const isSolo = solo === item.key;
              const isMuted = solo !== null ? !isSolo : Boolean(stemsMuted[item.key]);
              return (
                <div
                  key={item.key}
                  className={`stem-cell stem-${item.key} ${isMuted ? 'is-muted' : ''} ${isSolo ? 'is-solo' : ''}`}
                  onPointerEnter={() => {
                    frame.hoverStem = idx;
                  }}
                  onPointerLeave={() => {
                    if (frame.hoverStem === idx) frame.hoverStem = -1;
                  }}
                >
                  <button
                    type="button"
                    className="stem-main"
                    aria-label={isMuted ? `Unmute ${item.name}` : `Mute ${item.name}`}
                    onClick={() => {
                      playTick('latch');
                      toggleStem(item.key);
                      emitSparks(0, (1.5 - idx) * 0.45, 0, item.hex, 22, 1.0);
                    }}
                  >
                    <span className="stem-pip" aria-hidden="true" />
                    <span className="stem-code">{item.short}</span>
                  </button>
                  <button
                    type="button"
                    className={`stem-solo ${isSolo ? 'is-active' : ''}`}
                    aria-label={`Solo ${item.name}`}
                    aria-pressed={isSolo}
                    onClick={() => {
                      playTick('switch');
                      soloStem(item.key);
                      emitSparks(0, (1.5 - idx) * 0.45, 0, item.hex, 26, 1.2);
                    }}
                  >
                    S
                  </button>
                </div>
              );
            })}
          </div>

          <p className="chapter-spec">
            Fine targets: backing vocals · guitar · keys · strings · brass · percussion · FX.
          </p>
        </div>
      </div>
    </section>
  );
};
