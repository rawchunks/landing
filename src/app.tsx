import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CHAPTERS, type Chapter } from './lib/audio';
import { Provider, useStudio } from './lib/studio';
import { frame, type StageCallbacks } from './scene/bridge';
import { Stage } from './scene/stage';
import { Header } from './components/header';
import { CHAPTER_META, Rail } from './components/rail';
import { Deck } from './components/deck';
import { Signal } from './chapters/signal';
import { Create } from './chapters/create';
import { Stems } from './chapters/stems';
import { Studio } from './chapters/studio';
import { Direct } from './chapters/direct';
import { Own } from './chapters/own';
import './styles/styles.css';

interface SnapEvent extends Event {
  snapTargetBlock?: Element | null;
}

const isChapter = (id?: string | null): id is Chapter =>
  Boolean(id && (CHAPTERS as readonly string[]).includes(id));

const nearestChapter = (container: HTMLElement): Chapter => {
  const top = container.getBoundingClientRect().top;
  let best: Chapter = 'signal';
  let bestDist = Infinity;
  for (let i = 0; i < CHAPTERS.length; i++) {
    const id = CHAPTERS[i];
    const el = document.getElementById(id);
    if (!el) continue;
    const d = Math.abs(el.getBoundingClientRect().top - top);
    if (d < bestDist) {
      bestDist = d;
      best = id;
    }
  }
  return best;
};

const Landing: React.FC = () => {
  const {
    chapter,
    setChapter,
    paused,
    reduced,
    togglePlay,
    seek,
    setRate,
    toggleStem,
    soloStem,
    setLoop,
  } = useStudio();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const containerRef = useRef<HTMLElement>(null);
  const [pending, setPending] = useState<Chapter>(chapter);
  const [announcement, setAnnouncement] = useState('');
  const mountedRef = useRef(false);
  const liveTimerRef = useRef(0);

  const cbRef = useRef<StageCallbacks>({
    onTogglePlay: togglePlay,
    onSeek: seek,
    onRate: setRate,
    onToggleStem: toggleStem,
    onSoloStem: soloStem,
    onSetLoop: setLoop,
  });

  cbRef.current = {
    onTogglePlay: togglePlay,
    onSeek: seek,
    onRate: setRate,
    onToggleStem: toggleStem,
    onSoloStem: soloStem,
    onSetLoop: setLoop,
  };

  // Mount ONE persistent WebGL2 Stage for the full lifetime of `/`
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const callbacks: StageCallbacks = {
      onTogglePlay: () => cbRef.current.onTogglePlay(),
      onSeek: (ratio, autoPlay) => cbRef.current.onSeek(ratio, autoPlay),
      onRate: (rate) => cbRef.current.onRate(rate),
      onToggleStem: (stem) => cbRef.current.onToggleStem(stem),
      onSoloStem: (stem) => cbRef.current.onSoloStem(stem),
      onSetLoop: (start, end) => cbRef.current.onSetLoop(start, end),
    };

    const stage = new Stage(canvas, callbacks);
    stageRef.current = stage;

    return () => {
      stageRef.current = null;
      stage.dispose();
    };
  }, []);

  useEffect(() => {
    stageRef.current?.setPaused(paused);
  }, [paused]);

  // Debounced centralized aria-live chapter announcement (skip initial mount)
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    const idx = CHAPTERS.indexOf(chapter);
    const meta = CHAPTER_META[idx];
    if (!meta) return;
    window.clearTimeout(liveTimerRef.current);
    liveTimerRef.current = window.setTimeout(() => {
      setAnnouncement(`Chapter ${idx + 1} of ${CHAPTERS.length}: ${meta.label}. ${meta.title}.`);
    }, 240);
    return () => window.clearTimeout(liveTimerRef.current);
  }, [chapter]);

  const jumpTo = useCallback(
    (id: Chapter, moveFocus = false) => {
      const container = containerRef.current;
      const el = document.getElementById(id);
      if (!container || !el) return;
      const top = el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
      setPending(id);
      container.scrollTo({
        top,
        behavior: reduced ? 'instant' : 'smooth',
      });
      if (moveFocus) {
        const heading = document.getElementById(`heading-${id}`);
        heading?.focus({ preventScroll: true });
      }
    },
    [reduced],
  );

  // Continuous scroll progress + feature-detected scrollsnapchange/changing + Safari/Firefox fallback + initial load sync
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const hasSnapEvents = 'onscrollsnapchanging' in HTMLElement.prototype;
    let lastScroll = 0;
    let lastTs = performance.now();
    let settleTimer = 0;
    let rafId = 0;

    const commitSettled = (next: Chapter) => {
      const idx = CHAPTERS.indexOf(next);
      setPending(next);
      setChapter(next);
      frame.chapter = next;
      frame.chapterIndex = idx >= 0 ? idx : 0;
      frame.velocity = 0;
    };

    const syncProgress = () => {
      const h = Math.max(1, container.clientHeight);
      const s = Math.max(0, Math.min(CHAPTERS.length - 1, container.scrollTop / h));
      const now = performance.now();
      const dt = Math.max(0.008, (now - lastTs) / 1000);
      const vel = Math.max(-8, Math.min(8, (s - lastScroll) / dt));
      lastScroll = s;
      lastTs = now;
      frame.scroll = s;
      frame.targetScroll = s;
      frame.velocity = reduced ? 0 : vel;
    };

    const onScroll = () => {
      syncProgress();
      if (!hasSnapEvents && !rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          setPending(nearestChapter(container));
        });
      }
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        frame.velocity = 0;
        if (!hasSnapEvents) {
          commitSettled(nearestChapter(container));
        }
      }, 110);
    };

    const onSnapChanging = (event: Event) => {
      const targetId = (event as SnapEvent).snapTargetBlock?.id;
      if (isChapter(targetId)) {
        setPending(targetId);
      }
    };

    const onSnapChange = (event: Event) => {
      const targetId = (event as SnapEvent).snapTargetBlock?.id;
      if (isChapter(targetId)) {
        commitSettled(targetId);
      } else {
        commitSettled(nearestChapter(container));
      }
    };

    const onScrollEnd = () => {
      window.clearTimeout(settleTimer);
      frame.velocity = 0;
      if (!hasSnapEvents) {
        commitSettled(nearestChapter(container));
      }
    };

    const syncInitial = () => {
      const hashId = window.location.hash.replace(/^#/, '');
      if (isChapter(hashId)) {
        const el = document.getElementById(hashId);
        if (el) {
          container.scrollTo({ top: el.offsetTop, behavior: 'instant' });
        }
      }
      syncProgress();
      frame.velocity = 0;
      commitSettled(nearestChapter(container));
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    if (hasSnapEvents) {
      container.addEventListener('scrollsnapchanging', onSnapChanging);
      container.addEventListener('scrollsnapchange', onSnapChange);
    }
    if ('onscrollend' in window) {
      container.addEventListener('scrollend', onScrollEnd);
    }

    syncInitial();
    if (document.readyState !== 'complete') {
      window.addEventListener('load', syncInitial, { once: true });
    }

    return () => {
      container.removeEventListener('scroll', onScroll);
      if (hasSnapEvents) {
        container.removeEventListener('scrollsnapchanging', onSnapChanging);
        container.removeEventListener('scrollsnapchange', onSnapChange);
      }
      if ('onscrollend' in window) {
        container.removeEventListener('scrollend', onScrollEnd);
      }
      window.removeEventListener('load', syncInitial);
      window.clearTimeout(settleTimer);
      cancelAnimationFrame(rafId);
    };
  }, [reduced, setChapter]);

  // Keyboard chapter navigation (guarded against inputs/sliders)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          target.getAttribute('role') === 'slider')
      ) {
        return;
      }

      const idx = CHAPTERS.indexOf(pending);
      if (event.key === 'ArrowDown' || event.key === 'PageDown') {
        if (idx < CHAPTERS.length - 1) {
          event.preventDefault();
          jumpTo(CHAPTERS[idx + 1]);
        }
      } else if (event.key === 'ArrowUp' || event.key === 'PageUp') {
        if (idx > 0) {
          event.preventDefault();
          jumpTo(CHAPTERS[idx - 1]);
        }
      } else if (event.key === 'Home') {
        event.preventDefault();
        jumpTo('signal');
      } else if (event.key === 'End') {
        event.preventDefault();
        jumpTo('own');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pending, jumpTo]);

  const showDeck =
    pending === 'create' ||
    pending === 'stems' ||
    pending === 'studio' ||
    pending === 'direct';

  return (
    <div className="viewport">
      <a className="skip-link" href="#main">Skip to content</a>

      <canvas
        ref={canvasRef}
        className="stage-canvas"
        role="img"
        aria-label="Interactive 3D Rawchunks sound sculpture"
      />

      <div className="scanlines" aria-hidden="true" />

      <Header onJump={(id) => jumpTo(id, true)} />
      <Rail active={chapter} pending={pending} onJump={(id) => jumpTo(id, true)} />
      <Deck visible={showDeck} />

      <main
        id="main"
        ref={containerRef}
        className="snap-container"
        tabIndex={0}
        aria-label="Rawchunks chapters"
      >
        <Signal onNext={() => jumpTo('create', true)} />
        <Create />
        <Stems />
        <Studio />
        <Direct />
        <Own />
      </main>

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </div>
  );
};

export const App: React.FC = () => (
  <Provider>
    <Landing />
  </Provider>
);
