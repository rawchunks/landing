import React, { useEffect, useRef } from 'react';
import { Provider, useStudio } from './lib/studio';
import type { SectionId } from './lib/audio';
import { Header } from './components/header';
import { Footer } from './components/footer';
import { Hero } from './pages/hero';
import { Pipeline } from './pages/pipeline';
import { Stack } from './pages/stack';
import './styles/styles.css';

const SECTIONS: readonly { id: SectionId; label: string }[] = [
  { id: 'hero', label: 'Signal' },
  { id: 'studio', label: 'Studio' },
  { id: 'build', label: 'Build' },
];

const Landing: React.FC = () => {
  const { section, setSection } = useStudio();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    const container = containerRef.current;
    if (!el || !container) return;
    const top = el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    container.scrollTo({ top, behavior: reduced ? 'instant' : 'smooth' });
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const elements = SECTIONS.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            setSection(entry.target.id as SectionId);
          }
        });
      },
      { root: container, threshold: 0.5 },
    );

    elements.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [setSection]);

  return (
    <div className="viewport">
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="scanlines" aria-hidden="true" />
      <Header onNavClick={scrollTo} />

      <main
        id="main"
        ref={containerRef}
        className="snap-container"
        onClick={(event) => {
          const link = (event.target as HTMLElement).closest('a[href^="#"]');
          if (link) {
            event.preventDefault();
            scrollTo(link.getAttribute('href')!.slice(1));
          }
        }}
      >
        <section id="hero" className="snap-section">
          <Hero onExplore={() => scrollTo('studio')} />
        </section>

        <section id="studio" className="snap-section">
          <Pipeline />
        </section>

        <section id="build" className="snap-section snap-stack">
          <Stack />
          <Footer onNavClick={scrollTo} />
        </section>
      </main>

      <nav className="section-dots" aria-label="Sections">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`dot-btn ${section === s.id ? 'is-active' : ''}`}
            onClick={() => scrollTo(s.id)}
            title={s.label}
            aria-label={s.label}
            aria-current={section === s.id ? 'location' : undefined}
          />
        ))}
      </nav>
    </div>
  );
};

export const App: React.FC = () => (
  <Provider>
    <Landing />
  </Provider>
);
