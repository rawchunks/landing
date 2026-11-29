import React, { useEffect, useRef, useState } from 'react';
import { BRANDING } from '../lib/theme';
import { useStudio } from '../lib/studio';
import type { Chapter } from '../lib/audio';

interface Props {
  onJump: (chapter: Chapter) => void;
}

export const Header: React.FC<Props> = ({ onJump }) => {
  const [open, setOpen] = useState(false);
  const [compactLogo, setCompactLogo] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 439px)').matches : false,
  );
  const [mobileNav, setMobileNav] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 820px)').matches : false,
  );
  const toggleRef = useRef<HTMLButtonElement>(null);
  const { playing, paused, reduced, togglePlay, togglePaused, playTick } = useStudio();

  useEffect(() => {
    const mqLogo = window.matchMedia('(max-width: 439px)');
    const mqNav = window.matchMedia('(max-width: 820px)');
    const syncLogo = () => setCompactLogo(mqLogo.matches);
    const syncNav = () => {
      setMobileNav(mqNav.matches);
      if (!mqNav.matches) setOpen(false);
    };
    syncLogo();
    syncNav();
    mqLogo.addEventListener('change', syncLogo);
    mqNav.addEventListener('change', syncNav);
    return () => {
      mqLogo.removeEventListener('change', syncLogo);
      mqNav.removeEventListener('change', syncNav);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const handleAudioClick = () => {
    playTick('switch');
    togglePlay();
  };

  const handleMotionClick = () => {
    playTick('latch');
    togglePaused();
  };

  const navHidden = mobileNav && !open;

  return (
    <header className="header" data-ui>
      <a
        href="#signal"
        className="brand-home"
        aria-label="Rawchunks home"
        onClick={(event) => {
          event.preventDefault();
          setOpen(false);
          onJump('signal');
        }}
      >
        {compactLogo ? (
          <span className="brand-compact">
            <img
              src="/brand-assets/previews/icon.webp"
              alt=""
              width="26"
              height="26"
              decoding="async"
              className="brand-icon"
            />
            <span className="brand-word">RAWCHUNKS</span>
          </span>
        ) : (
          <img
            src="/brand-assets/previews/rawchunks-logo-color-dark.webp"
            alt="Rawchunks"
            width="1180"
            height="176"
            decoding="async"
            className="brand-logo"
          />
        )}
      </a>

      <nav
        id="site-nav"
        className={`site-nav ${open ? 'is-open' : ''}`}
        aria-label="Main navigation"
        aria-hidden={navHidden || undefined}
        inert={navHidden}
      >
        <a href={`${BRANDING.appUrl}/market`} onClick={() => setOpen(false)}>Market</a>
        <a href={BRANDING.docsUrl} onClick={() => setOpen(false)}>Docs</a>
        <a href={BRANDING.blogUrl} onClick={() => setOpen(false)}>Blog</a>
        <a href={BRANDING.githubUrl} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>GitHub</a>
        <a href={BRANDING.appUrl} className="nav-studio" onClick={() => setOpen(false)}>
          Studio <span aria-hidden="true">↗</span>
        </a>
      </nav>

      <div className="header-controls">
        <button
          type="button"
          className={`chrome-btn ${playing ? 'is-live' : ''}`}
          onClick={handleAudioClick}
          title={playing ? 'Mute audio' : 'Play audio'}
          aria-label={playing ? 'Mute audio' : 'Play audio'}
        >
          <span
            className={`eq ${playing && !paused && !reduced ? 'is-moving' : ''}`}
            aria-hidden="true"
          >
            <i />
            <i />
            <i />
          </span>
        </button>

        {!reduced && (
          <button
            type="button"
            className={`chrome-btn ${paused ? 'is-paused' : ''}`}
            onClick={handleMotionClick}
            title={paused ? 'Play motion' : 'Pause motion'}
            aria-label={paused ? 'Play motion' : 'Pause motion'}
          >
            {paused ? (
              <svg
                className="play-glyph"
                width="12"
                height="12"
                viewBox="0 0 12 12"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M2 1.5l9 4.5-9 4.5V1.5z" />
              </svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <rect x="2" y="1.5" width="3" height="9" />
                <rect x="7" y="1.5" width="3" height="9" />
              </svg>
            )}
          </button>
        )}

        <button
          ref={toggleRef}
          type="button"
          className="chrome-btn menu-toggle"
          aria-expanded={open}
          aria-controls="site-nav"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen((prev) => !prev)}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>
      <div className="header-progress" aria-hidden="true" />
    </header>
  );
};
