import { useEffect, useRef, useState } from 'react';
import { BRANDING } from '../lib/theme';
import { useStudio } from '../lib/studio';
import { Button } from './button';

export const Header = ({ onNavClick }: { onNavClick?: (target: string) => void }) => {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const { paused, reduced, audio, toggleMotion, toggleAudio } = useStudio();

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [open]);

  const audioLive = audio.playing;

  return (
    <header className="header">
      <a
        href="#hero"
        className="brand-home"
        aria-label="Rawchunks home"
        onClick={(event) => {
          if (onNavClick) {
            event.preventDefault();
            onNavClick('hero');
          }
          setOpen(false);
        }}
      >
        <img src="/logo.svg" alt="Rawchunks" className="landing-brand-logo" width="590" height="88" />
      </a>

      <nav
        onClick={(event) => {
          const link = (event.target as HTMLElement).closest('a[href^="#"]');
          if (link && onNavClick) {
            event.preventDefault();
            onNavClick(link.getAttribute('href')!.slice(1));
          }
        }}
        id="site-nav"
        className={`site-nav ${open ? 'is-open' : ''}`}
        aria-label="Main navigation"
      >
        <a href="#studio" onClick={() => setOpen(false)}>Studio</a>
        <a href="#build" onClick={() => setOpen(false)}>Build</a>
        <a href={`${BRANDING.appUrl}/market`} onClick={() => setOpen(false)}>Market</a>
        <a href={BRANDING.githubUrl}>GitHub</a>
        <Button size="sm" href={BRANDING.appUrl}>Launch app</Button>
      </nav>

      <div className="header-icons">
        <button
          type="button"
          className={`icon-btn ${audioLive ? 'is-live' : ''}`}
          onClick={toggleAudio}
          title={audioLive ? 'Mute audio' : 'Play live Market audio'}
          aria-label={audioLive ? 'Mute audio' : 'Play live Market audio'}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M11 5L6 9H2v6h4l5 4V5z" />
            {audioLive ? (
              <>
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </>
            ) : (
              <path d="M22 9l-6 6M16 9l6 6" />
            )}
          </svg>
        </button>

        {!reduced && (
          <button
            type="button"
            className={`icon-btn ${paused ? 'is-paused' : ''}`}
            onClick={toggleMotion}
            title={paused ? 'Play motion' : 'Pause motion'}
            aria-label={paused ? 'Play motion' : 'Pause motion'}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              {paused ? (
                <path d="M7 5l13 7-13 7V5z" />
              ) : (
                <>
                  <rect x="6" y="5" width="4" height="14" />
                  <rect x="14" y="5" width="4" height="14" />
                </>
              )}
            </svg>
          </button>
        )}

        <button
          ref={toggle}
          className="menu-toggle"
          type="button"
          aria-expanded={open}
          aria-controls="site-nav"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen(!open)}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>
    </header>
  );
};
