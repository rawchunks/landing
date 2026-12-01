import { useEffect, useRef, useState } from 'react';
import {
  audioUrl,
  creatorLabel,
  fetchTrack,
  marketUrl,
  type Track,
} from '../lib/catalog';
import { SITE, href } from '../lib/site';

const EMPTY_PEAKS = Array.from({ length: 48 }, () => 0.22);

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function Player({ track: id }: { track: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveRef = useRef<HTMLDivElement | null>(null);
  const [meta, setMeta] = useState<Track | null>(null);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setEnded(false);
    setPlaying(false);
    setCurrent(0);
    setDuration(0);
    setError(null);
    fetchTrack(id, controller.signal)
      .then((found) => {
        if (!found) setError('Track preview unavailable.');
        else setMeta(found);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Track preview unavailable.');
      });
    return () => controller.abort();
  }, [id]);

  const activeSrc = meta?.snippetUrl || audioUrl(id);
  const totalSeconds = duration || meta?.extractSeconds || 18;
  const peaks = meta?.peaks && meta.peaks.length > 0 ? meta.peaks : EMPTY_PEAKS;
  const ratio = totalSeconds > 0 ? Math.min(1, Math.max(0, current / totalSeconds)) : 0;
  const songHref = meta ? marketUrl(meta) : `${SITE.app}/market`;
  const title = meta ? meta.title : 'Loading…';
  const creator = meta ? creatorLabel(meta) : 'Rawchunks';

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    setError(null);
    if (el.paused) {
      if (ended || (el.duration && el.currentTime >= el.duration - 0.05)) {
        el.currentTime = 0;
        setCurrent(0);
      }
      setEnded(false);
      try {
        await el.play();
        setPlaying(true);
      } catch {
        setError('Playback blocked by browser.');
      }
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  const replay = async () => {
    const el = audioRef.current;
    if (!el) return;
    setEnded(false);
    setError(null);
    el.currentTime = 0;
    setCurrent(0);
    try {
      await el.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  };

  const seekToRatio = (fraction: number) => {
    const el = audioRef.current;
    const clamped = Math.min(1, Math.max(0, fraction));
    const target = clamped * totalSeconds;
    setEnded(false);
    setCurrent(target);
    if (el) el.currentTime = target;
  };

  const handleWaveClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = waveRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    seekToRatio((e.clientX - box.left) / box.width);
  };

  const handleWaveKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      seekToRatio((current + 2) / totalSeconds);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seekToRatio((current - 2) / totalSeconds);
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      void togglePlay();
    }
  };

  return (
    <section
      className={`deck${playing ? ' is-playing' : ''}${ended ? ' is-ended' : ''}`}
      aria-label={meta ? `Audio preview: ${meta.title}` : 'Audio preview'}
    >
      <audio
        ref={audioRef}
        src={activeSrc}
        preload="none"
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onPlay={() => {
          setPlaying(true);
          setEnded(false);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setEnded(true);
        }}
      />

      <button
        type="button"
        className="deck-art-btn"
        aria-label={playing ? `Pause ${title}` : `Play ${title}`}
        onClick={() => void togglePlay()}
      >
        {meta?.cover ? (
          <img
            src={meta.cover}
            alt={title}
            className="deck-cover"
            width="76"
            height="76"
            loading="lazy"
          />
        ) : (
          <img
            src={href('brand/icon.webp')}
            alt=""
            className="deck-art-icon"
            width="28"
            height="28"
            loading="lazy"
            decoding="async"
          />
        )}
      </button>

      <div className="deck-body">
        <div className="deck-head">
          <div className="deck-meta">
            <a
              className="deck-title"
              href={songHref}
              target="_blank"
              rel="noopener noreferrer"
              title={title}
            >
              {title}
            </a>
            <span className="deck-creator">{creator}</span>
          </div>
        </div>

        <div className="deck-controls">
          <button
            type="button"
            className="deck-play"
            aria-label={playing ? 'Pause preview' : 'Play preview'}
            aria-pressed={playing}
            onClick={() => void togglePlay()}
          >
            {playing ? (
              <svg viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <rect x="2" y="1.5" width="3" height="9" />
                <rect x="7" y="1.5" width="3" height="9" />
              </svg>
            ) : (
              <svg className="deck-play-glyph" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <path d="M2 1.5l9 4.5-9 4.5V1.5z" />
              </svg>
            )}
          </button>

          <div className="deck-wave-wrap">
            <div
              ref={waveRef}
              className="deck-wave"
              role="slider"
              tabIndex={0}
              aria-label="Seek preview position"
              aria-valuemin={0}
              aria-valuemax={Math.round(totalSeconds)}
              aria-valuenow={Math.round(current)}
              onClick={handleWaveClick}
              onKeyDown={handleWaveKeyDown}
            >
              {peaks.map((peak, index) => {
                const played = (index + 0.5) / peaks.length <= ratio;
                const pct = Math.max(14, Math.min(100, Math.round(peak * 100)));
                return (
                  <span
                    key={index}
                    className={`deck-bar${played ? ' played' : ''}`}
                    style={{ height: `${pct}%` }}
                  />
                );
              })}
            </div>

            {ended ? (
              <div className="deck-foot is-ended">
                <span className="deck-ended-note">Preview ended</span>
                <div className="deck-foot-actions">
                  <button
                    type="button"
                    className="deck-replay"
                    aria-label="Replay preview"
                    onClick={() => void replay()}
                  >
                    Replay
                  </button>
                  <span className="deck-foot-sep" aria-hidden="true">·</span>
                  <a
                    className="deck-full"
                    href={songHref}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Full song ↗
                  </a>
                </div>
              </div>
            ) : (
              <div className="deck-foot">
                <span className="deck-time">
                  {formatClock(current)} / {formatClock(totalSeconds)}
                </span>
                <a
                  className="deck-full"
                  href={songHref}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Full song ↗
                </a>
              </div>
            )}
          </div>
        </div>

        {error && <p className="deck-status">{error}</p>}
      </div>
    </section>
  );
}
