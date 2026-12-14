import React from 'react';
import type { Chapter } from '../lib/audio';

export const CHAPTER_META: readonly { id: Chapter; label: string; title: string }[] = [
  { id: 'signal', label: 'SIGNAL', title: 'CREATE AT YOUR OWN CONDITIONS' },
  { id: 'create', label: 'CREATE', title: 'A SONG THAT TRULY REPRESENTS YOU' },
  { id: 'stems', label: 'STEMS', title: 'GRANULAR CONTROL. PHYSICAL SEPARATION' },
  { id: 'studio', label: 'STUDIO', title: 'LIMITLESS VARIATIONS. TACTILE FEEL' },
  { id: 'direct', label: 'DIRECT', title: 'A VIDEO PRODUCTION CREW FOR YOUR SONG' },
  { id: 'own', label: 'OWN', title: 'SET YOUR OWN RULES' },
] as const;

interface Props {
  active: Chapter;
  pending: Chapter;
  onJump: (chapter: Chapter) => void;
}

export const Rail: React.FC<Props> = ({ active, pending, onJump }) => (
  <nav className="rail" aria-label="Chapters" data-ui>
    {CHAPTER_META.map((item) => {
      const isSettled = active === item.id;
      const isVisual = pending === item.id;
      return (
        <button
          key={item.id}
          type="button"
          className={`rail-item ${isVisual ? 'is-active' : ''}`}
          aria-current={isSettled ? 'location' : undefined}
          aria-label={`Jump to ${item.label}: ${item.title}`}
          onClick={() => onJump(item.id)}
        >
          <span className="rail-label">{item.label}</span>
          <span className="rail-tick" aria-hidden="true" />
        </button>
      );
    })}
  </nav>
);
