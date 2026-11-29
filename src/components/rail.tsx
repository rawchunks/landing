import React from 'react';
import type { Chapter } from '../lib/audio';

export const CHAPTER_META: readonly { id: Chapter; label: string; title: string }[] = [
  { id: 'signal', label: 'SIGNAL', title: 'Raw chunks. Your own sound' },
  { id: 'create', label: 'CREATE', title: 'From a raw spark to an editable song' },
  { id: 'stems', label: 'STEMS', title: 'Split any track into isolated stems' },
  { id: 'studio', label: 'STUDIO', title: 'Rework bar nine. Keep the rest' },
  { id: 'direct', label: 'DIRECT', title: 'Direct the music video on the same beat' },
  { id: 'own', label: 'OWN', title: 'Create at your own conditions' },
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
