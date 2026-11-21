import React, { useEffect, useMemo, useState } from 'react';
import { creatorLabel, marketUrl } from '../../lib/catalog';
import { BRANDING } from '../../lib/theme';
import { useStudio } from '../../lib/studio';

export const Market: React.FC = () => {
  const { activeTrack, totalPublished } = useStudio();
  const [price, setPrice] = useState<number>(5);
  const [qty, setQty] = useState<number>(20);

  useEffect(() => {
    if (activeTrack && activeTrack.licensePrice > 0) {
      setPrice(activeTrack.licensePrice);
    } else {
      setPrice(5);
    }
    if (activeTrack && activeTrack.licenses > 0) {
      setQty(activeTrack.licenses);
    } else {
      setQty(20);
    }
  }, [activeTrack]);

  const prices = useMemo(() => {
    const base = [5, 10, 25, 50];
    if (activeTrack && activeTrack.licensePrice > 0 && !base.includes(activeTrack.licensePrice)) {
      return [...base, activeTrack.licensePrice].sort((a, b) => a - b);
    }
    return base;
  }, [activeTrack]);

  const counts = useMemo(() => {
    const base = [1, 5, 20];
    if (activeTrack && activeTrack.licenses > 0 && !base.includes(activeTrack.licenses)) {
      return [...base, activeTrack.licenses].sort((a, b) => a - b);
    }
    return base;
  }, [activeTrack]);

  const creatorEach = price * 0.8;
  const treasuryEach = price * 0.2;
  const totalCreator = creatorEach * qty;

  return (
    <div className="app-view view-market">
      <div className="app-bar">
        <span className="app-code-title is-green">MARKET // RELEASE</span>
        <span className="app-pill is-green">
          {totalPublished > 0 ? `${totalPublished} PUBLISHED` : 'LIVE CATALOG'}
        </span>
      </div>

      {activeTrack ? (
        <div className="mkt-hero">
          <div className="mkt-cover-box">
            {activeTrack.cover ? (
              <img
                className="mkt-cover"
                src={activeTrack.cover}
                alt={activeTrack.title}
                width="120"
                height="120"
              />
            ) : (
              <div className="mkt-cover mkt-cover-empty" aria-hidden="true" />
            )}
          </div>

          <div className="mkt-info">
            <span className="mkt-creator">{creatorLabel(activeTrack)}</span>
            <h4 className="mkt-title">{activeTrack.title}</h4>
            {activeTrack.tags.length > 0 && (
              <div className="mkt-tags">
                {activeTrack.tags.slice(0, 3).map((tag) => (
                  <span key={tag} className="mkt-tag">
                    {tag}
                  </span>
                ))}
              </div>
            )}
            <div className="mkt-stats">
              <span>{activeTrack.plays} PLAYS</span>
              <span>{activeTrack.likes} LIKES</span>
              <span>$0.01/MIN</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="mkt-hero">
          <div className="mkt-info">
            <span className="mkt-creator">/market</span>
            <h4 className="mkt-title">80% direct to creator</h4>
          </div>
        </div>
      )}

      <div className="mkt-meta-strip">
        <div className="mkt-meta-cell">
          <span className="app-micro">STREAM RATE</span>
          <strong>$0.01 / MIN</strong>
        </div>
        <div className="mkt-meta-cell">
          <span className="app-micro">REMIX RIGHTS</span>
          <strong>COMMERCIAL</strong>
        </div>
        <div className="mkt-meta-cell">
          <span className="app-micro">PAYOUT RAIL</span>
          <strong>INSTANT x402</strong>
        </div>
      </div>

      <div className="mkt-terms">
        <div className="mkt-term-row">
          <div className="mkt-term-group">
            <span className="app-micro">LICENSE ($)</span>
            <div className="mkt-chips" role="group" aria-label="License price">
              {prices.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`micro-chip ${price === p ? 'is-on' : ''}`}
                  aria-pressed={price === p}
                  onClick={() => setPrice(p)}
                >
                  ${p}
                </button>
              ))}
            </div>
          </div>

          <div className="mkt-term-group">
            <span className="app-micro">ALLOCATION</span>
            <div className="mkt-chips" role="group" aria-label="License allocation">
              {counts.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`micro-chip ${qty === c ? 'is-on' : ''}`}
                  aria-pressed={qty === c}
                  onClick={() => setQty(c)}
                >
                  {c}×
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mkt-split-head">
          <span className="mkt-split-creator">
            80% CREATOR · ${creatorEach.toFixed(2)}/ea (${totalCreator.toFixed(0)} pool)
          </span>
          <span className="mkt-split-treasury">
            20% TREASURY · ${treasuryEach.toFixed(2)}
          </span>
        </div>
        <div className="split-bar" aria-hidden="true">
          <span className="split-creator" />
          <span className="split-treasury" />
        </div>
      </div>

      <div className="vibe-foot">
        <a
          className="rc-grad-btn"
          href={activeTrack ? marketUrl(activeTrack) : `${BRANDING.appUrl}/market`}
          target="_blank"
          rel="noreferrer"
        >
          OPEN IN MARKET ↗
        </a>
        <a
          className="app-ext-link"
          href={`${BRANDING.appUrl}/market`}
          target="_blank"
          rel="noreferrer"
        >
          All tracks ↗
        </a>
      </div>
    </div>
  );
};
