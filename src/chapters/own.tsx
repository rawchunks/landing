import React, { useEffect, useRef, useState } from 'react';
import { creatorLabel, marketUrl, type Track } from '../lib/catalog';
import { BRANDING } from '../lib/theme';
import { useStudio, type OwnTab } from '../lib/studio';
import { Footer } from '../components/footer';
import { emitSparks, frame } from '../scene/bridge';

const PAGE_SIZE = 3;

const OWN_TABS: readonly { id: OwnTab; label: string }[] = [
  { id: 'market', label: 'MARKET' },
  { id: 'api', label: 'API' },
  { id: 'split', label: '80/20' },
] as const;

const ENDPOINTS: readonly {
  method: string;
  path: string;
  desc: string;
  snippet: string;
  copy: string;
  url: string;
}[] = [
  {
    method: 'POST',
    path: '/api/vibe/',
    desc: 'Songwriter: text, photo, or audio brief -> lyrics, BPM, key & cover.',
    snippet:
      'curl -X POST $API/api/vibe/ \\\n  -H "Authorization: Bearer $TOKEN" \\\n  -d \'{"prompt":"raw dark breakbeat"}\'',
    copy:
      'curl -X POST https://api.rawchunks.space/api/vibe/ \\\n  -H "Authorization: Bearer $SESSION_TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"prompt":"raw dark breakbeat"}\'',
    url: `${BRANDING.docsUrl}/dev/endpoints/vibe/run`,
  },
  {
    method: 'POST',
    path: '/api/generation/generate',
    desc: 'Generate: vocal or instrumental tracks with saved voices & settings.',
    snippet:
      'curl -X POST $API/api/generation/generate \\\n  -H "Authorization: Bearer $TOKEN" \\\n  -d \'{"title":"Night circuit","bpm":124}\'',
    copy:
      'curl -X POST https://api.rawchunks.space/api/generation/generate \\\n  -H "Authorization: Bearer $SESSION_TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"title":"Night circuit","bpm":124,"audioDuration":60}\'',
    url: `${BRANDING.docsUrl}/dev/endpoints/generation/generate`,
  },
  {
    method: 'POST',
    path: '/api/editing/isolate',
    desc: 'Stems & Edit: isolate stems, rework bars, layer, extend, or restyle.',
    snippet:
      'curl -X POST $API/api/editing/isolate \\\n  -H "Authorization: Bearer $TOKEN" \\\n  -d \'{"songId":"$ID","stemType":"all"}\'',
    copy:
      'curl -X POST https://api.rawchunks.space/api/editing/isolate \\\n  -H "Authorization: Bearer $SESSION_TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"songId":"$SONG_ID","stemType":"all"}\'',
    url: `${BRANDING.docsUrl}/dev/endpoints/editing/isolate`,
  },
  {
    method: 'GET',
    path: '/api/earnings',
    desc: 'Creator Economy: 80% stream checkpoints, licenses & payout metrics.',
    snippet:
      'curl "$API/api/earnings?creator=$ADDR" \\\n  -H "x-session-user-address: $ADDR"\n# => { totalProfitUsd, licensesSold, plays }',
    copy:
      'curl "https://api.rawchunks.space/api/earnings?creator=$USER_ADDRESS" \\\n  -H "x-session-user-address: $USER_ADDRESS"',
    url: `${BRANDING.docsUrl}/dev/endpoints/analytics/earnings`,
  },
] as const;

const fmtUsd = (amount: number): string => {
  const rounded = Math.round(amount * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
};

export const Own: React.FC = () => {
  const {
    tracks,
    marketTracks,
    activeTrack,
    playing,
    totalPublished,
    ownTab,
    setOwnTab,
    apiIndex,
    setApiIndex,
    activePrice,
    setActivePrice,
    playTrack,
    togglePlay,
    playTick,
  } = useStudio();

  const [page, setPage] = useState(0);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef(0);

  const catalog = marketTracks.length > 0 ? marketTracks : tracks;
  const totalPages = Math.max(1, Math.ceil(catalog.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageTracks = catalog.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  useEffect(() => {
    setPage((prev) => Math.min(prev, Math.max(0, totalPages - 1)));
  }, [totalPages]);

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);

  const safeApiIdx = ((apiIndex % ENDPOINTS.length) + ENDPOINTS.length) % ENDPOINTS.length;
  const ep = ENDPOINTS[safeApiIdx];

  const displayPrice = activePrice > 0 ? activePrice : activeTrack?.licensePrice || 5;
  const sliderPrice = Math.max(2, Math.min(50, Math.round(displayPrice)));
  const creator = fmtUsd(displayPrice * 0.8);
  const treasury = fmtUsd(displayPrice * 0.2);

  const handlePlayMarketTrack = (track: Track) => {
    if (activeTrack?.id === track.id) {
      playTick('switch');
      togglePlay();
      return;
    }
    playTick('tap');
    playTrack(track, true);
    emitSparks(0, 0, 0, 0x00ff41, 20, 1.2);
  };

  const handleCopy = () => {
    playTick('tap');
    frame.apiPulse = 1;
    emitSparks(0, 0, 0, 0x00ccff, 18, 1.0);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(ep.copy).then(() => {
        setCopied(true);
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
      }).catch(() => {});
    }
  };

  const stepApi = (delta: number) => {
    const next = (safeApiIdx + delta + ENDPOINTS.length) % ENDPOINTS.length;
    setApiIndex(next);
    setCopied(false);
    emitSparks(0, 0, 0, 0x00ccff, 18, 1.1);
  };

  const stepPage = (delta: number) => {
    if (totalPages <= 1) return;
    playTick('skip');
    setPage((prev) => (prev + delta + totalPages) % totalPages);
  };

  return (
    <section id="own" className="snap-section chapter-own" aria-labelledby="heading-own">
      <div className="chapter-scrim" aria-hidden="true" />
      <div className="chapter-body">
        <div className="chapter-copy-block" data-ui>
          <h2 id="heading-own" tabIndex={-1} className="chapter-title">
            CREATE AT YOUR OWN CONDITIONS.
          </h2>
          <p className="chapter-copy">
            Set your stream rate and remix allocation. Keep 80% of every stream and license, or build on our open APIs.
          </p>

          <div className="own-tabs" role="tablist" aria-label="Ownership console">
            {OWN_TABS.map((item) => {
              const selected = ownTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  id={`tab-own-${item.id}`}
                  aria-selected={selected}
                  aria-controls={`panel-own-${item.id}`}
                  className={`tab-btn ${selected ? 'is-active' : ''}`}
                  onClick={() => setOwnTab(item.id)}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div
            id={`panel-own-${ownTab}`}
            role="tabpanel"
            aria-labelledby={`tab-own-${ownTab}`}
            className="own-panel"
          >
            {ownTab === 'market' && (
              <div className="market-pane">
                <div className="market-head">
                  <div className="pager-controls">
                    <button
                      type="button"
                      className="pager-btn"
                      aria-label="Previous market page"
                      disabled={totalPages <= 1}
                      onClick={() => stepPage(-1)}
                    >
                      ‹
                    </button>
                    <span className="pager-count">
                      {safePage + 1}/{totalPages}
                    </span>
                    <button
                      type="button"
                      className="pager-btn"
                      aria-label="Next market page"
                      disabled={totalPages <= 1}
                      onClick={() => stepPage(1)}
                    >
                      ›
                    </button>
                  </div>

                  <a
                    href={`${BRANDING.appUrl}/market`}
                    target="_blank"
                    rel="noreferrer"
                    className="panel-link"
                  >
                    {totalPublished > 0 ? `All ${totalPublished}` : 'Market'}{' '}
                    <span aria-hidden="true">↗</span>
                  </a>
                </div>

                <div className="market-list">
                  {pageTracks.length > 0 ? (
                    pageTracks.map((track) => {
                      const isCurrent = activeTrack?.id === track.id;
                      const isPlayingRow = isCurrent && playing;
                      return (
                        <div
                          key={track.id}
                          className={`market-row ${isCurrent ? 'is-active' : ''}`}
                        >
                          <button
                            type="button"
                            className="market-main"
                            aria-label={`${isPlayingRow ? 'Pause' : 'Play'} ${track.title}`}
                            onClick={() => handlePlayMarketTrack(track)}
                          >
                            {track.cover ? (
                              <img
                                src={track.cover}
                                alt=""
                                width="26"
                                height="26"
                                loading="lazy"
                                decoding="async"
                                className="market-cover"
                              />
                            ) : (
                              <span className="market-cover is-empty" aria-hidden="true" />
                            )}
                            <span className="market-meta">
                              <span className="market-title">{track.title}</span>
                              <span className="market-creator">{creatorLabel(track)}</span>
                            </span>
                            {track.video && <span className="market-vid">VID</span>}
                            <span className="market-stat">{track.plays}▶</span>
                            {track.licensePrice > 0 && (
                              <span className="market-price">${fmtUsd(track.licensePrice)}</span>
                            )}
                          </button>
                          <a
                            href={marketUrl(track)}
                            target="_blank"
                            rel="noreferrer"
                            className="market-open"
                            aria-label={`Open ${track.title} on Market`}
                          >
                            ↗
                          </a>
                        </div>
                      );
                    })
                  ) : (
                    <p className="chapter-spec">Loading live Market releases...</p>
                  )}
                </div>
              </div>
            )}

            {ownTab === 'api' && (
              <div className="api-card">
                <div className="api-head">
                  <span className="api-route">
                    <span className="api-method">{ep.method}</span> {ep.path}
                  </span>
                  <div className="pager-controls">
                    <button
                      type="button"
                      className="pager-btn"
                      aria-label="Previous endpoint"
                      onClick={() => stepApi(-1)}
                    >
                      ‹
                    </button>
                    <span className="pager-count">
                      {safeApiIdx + 1}/{ENDPOINTS.length}
                    </span>
                    <button
                      type="button"
                      className="pager-btn"
                      aria-label="Next endpoint"
                      onClick={() => stepApi(1)}
                    >
                      ›
                    </button>
                  </div>
                </div>

                <p className="api-desc">{ep.desc}</p>

                <pre className="api-code">
                  <code>{ep.snippet}</code>
                </pre>

                <div className="api-foot">
                  <button
                    type="button"
                    className={`copy-btn ${copied ? 'is-copied' : ''}`}
                    onClick={handleCopy}
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={ep.url}
                    target="_blank"
                    rel="noreferrer"
                    className="panel-link"
                  >
                    Docs <span aria-hidden="true">↗</span>
                  </a>
                </div>
              </div>
            )}

            {ownTab === 'split' && (
              <div className="split-panel">
                <div className="split-bar-head">
                  <span className="split-creator">80% CREATOR</span>
                  <span className="split-treasury">20% TREASURY</span>
                </div>
                <div className="split-bar" aria-hidden="true">
                  <span className="split-bar-creator" />
                  <span className="split-bar-treasury" />
                </div>

                <label className="split-slider-row">
                  <span className="sr-only">Remix license price in USD</span>
                  <span className="split-bound">$2</span>
                  <input
                    type="range"
                    min={2}
                    max={50}
                    step={1}
                    value={sliderPrice}
                    className="split-range"
                    aria-label="Remix license price in USD"
                    aria-valuetext={`$${sliderPrice} license: $${fmtUsd(sliderPrice * 0.8)} creator, $${fmtUsd(sliderPrice * 0.2)} treasury`}
                    onChange={(e) => {
                      setActivePrice(Number(e.target.value));
                    }}
                  />
                  <span className="split-bound">$50</span>
                </label>

                <p className="split-summary">
                  <span className="split-val">${fmtUsd(displayPrice)} license</span>{' '}
                  <span className="split-sep" aria-hidden="true">→</span>{' '}
                  <span className="split-creator">${creator} creator</span>{' '}
                  <span className="split-sep" aria-hidden="true">/</span>{' '}
                  <span className="split-treasury">${treasury} treasury</span>
                  <span className="split-stream"> · 80% of every stream</span>
                </p>
              </div>
            )}
          </div>

          <div className="own-actions">
            <a
              href={BRANDING.appUrl}
              className="action-primary"
              onPointerDown={() => {
                playTick('tap');
                frame.splitPulse = 1;
                emitSparks(0, 0, 0, 0x00ff41, 18, 1.0);
              }}
            >
              Launch studio <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>
      </div>

      <Footer />
    </section>
  );
};
