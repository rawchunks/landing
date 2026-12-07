import React from 'react';
import { useStudio, type CreateFocus } from '../lib/studio';
import { emitSparks } from '../scene/bridge';

const LAYERS: readonly { id: CreateFocus; label: string; detail: string; hex: number }[] = [
  {
    id: 0,
    label: 'SONGWRITER',
    detail:
      'Input text, a picture, or just a "hum." Songwriter returns your song DNA, with lyrics, genre and production tags. Complete with title and cover art. For $0.03.',
    hex: 0x00ff41,
  },
  {
    id: 1,
    label: 'LYRICS',
    detail:
      'Arrange [Intro] [Verse] [Chorus] [Drop] [Silence] blocks and vocal delivery cues. Dial tempo (40–220 BPM), key, scale, and duration (15–300s).',
    hex: 0x00ccff,
  },
  {
    id: 2,
    label: 'VOICES',
    detail:
      'Upload a vocal reference (up to 4 min) or Save Voice from any track. Reuse that singer across future records with 10–100% resemblance.',
    hex: 0xff00a0,
  },
  {
    id: 3,
    label: 'RENDER',
    detail:
      'Fast sketches ($0.05) for rapid ideation or Master renders ($0.10) for release-grade density. Pay-per-use credits or USDC.',
    hex: 0xffaa00,
  },
] as const;

export const Create: React.FC = () => {
  const { createFocus, setCreateFocus } = useStudio();
  const activeLayer = LAYERS[createFocus] ?? LAYERS[0];

  return (
    <section id="create" className="snap-section chapter-create" aria-labelledby="heading-create">
      <div className="chapter-scrim" aria-hidden="true" />
      <div className="chapter-body">
        <div className="chapter-copy-block" data-ui>
          <h2 id="heading-create" tabIndex={-1} className="chapter-title">
            A SONG THAT TRULY REPRESENTS YOU.
          </h2>
          <p className="chapter-copy">
            Use more than 250 [tags] to control any single aspect of your songs. From the genres and voice nuances of each stanza, down to style, recording and surrounding noises.
          </p>

          <div className="create-tabs" role="tablist" aria-label="Creation capabilities">
            {LAYERS.map((item) => {
              const selected = createFocus === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  id={`tab-create-${item.id}`}
                  aria-selected={selected}
                  aria-controls="panel-create"
                  className={`create-tab ${selected ? 'is-active' : ''}`}
                  onClick={() => {
                    setCreateFocus(item.id);
                    emitSparks(0, (item.id - 1.5) * 0.3, 0, item.hex, 22, 1.15);
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div
            id="panel-create"
            role="tabpanel"
            aria-labelledby={`tab-create-${activeLayer.id}`}
            className="create-detail"
          >
            <p className="create-detail-text">{activeLayer.detail}</p>
          </div>
        </div>
      </div>
    </section>
  );
};
