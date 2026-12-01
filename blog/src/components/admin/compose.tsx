import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bold,
  ChevronRight,
  Code,
  ExternalLink,
  Eye,
  FilePlus,
  FileText,
  Globe,
  Heading2,
  Heading3,
  HelpCircle,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  MoreHorizontal,
  Music,
  PenLine,
  Plus,
  Quote,
  Save,
  SlidersHorizontal,
  Sparkles,
  Table,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { adminApi, type AdminPost, type Faq, type User } from '../../lib/admin';
import type { Catalog, Track } from '../../lib/catalog';
import { extractTrackRef, slugify } from '../../lib/render';
import { SITE } from '../../lib/site';
import { createImeGuard } from '../../hooks/dismissal';
import { Player } from '../player';
import { Popover } from '../ui/popover';
import { Tooltip } from '../ui/tooltip';
import { ConfirmModal, CoverModal, FaqModal, SeoModal, TldrModal, TrackModal } from './modals';
import { Preview } from './preview';

export interface Props {
  post: AdminPost | null;
  allTags: string[];
  user: User;
  isActive?: boolean;
  onBackToStories: () => void;
  onSaved: (saved: AdminPost) => void;
  onDeleted: (id: string) => void;
  onNewStory: () => void;
  onNotify: (kind: 'ok' | 'err' | 'info', text: string) => void;
}

type ActiveModal = 'cover' | 'track' | 'tldr' | 'faq' | 'seo' | 'delete' | null;

interface SlashItem {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  Icon: React.ComponentType<{ size?: number }>;
  run: () => void;
}

interface BodyParts {
  texts: string[];
  tracks: string[];
}

function splitBody(source: string): BodyParts {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const texts: string[] = [];
  const tracks: string[] = [];
  let current: string[] = [];
  let inFence = false;
  let inCallout = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      current.push(line);
      continue;
    }
    if (inFence) {
      current.push(line);
      continue;
    }
    if (/^<Callout\b/.test(trimmed)) {
      if (!trimmed.endsWith('</Callout>')) inCallout = true;
      current.push(line);
      continue;
    }
    if (inCallout) {
      if (trimmed === '</Callout>') inCallout = false;
      current.push(line);
      continue;
    }

    const trackId = extractTrackRef(trimmed);
    if (trackId) {
      texts.push(current.join('\n'));
      tracks.push(trackId);
      current = [];
      continue;
    }

    current.push(line);
  }

  texts.push(current.join('\n'));
  return { texts, tracks };
}

function joinBody(texts: string[], tracks: string[]): string {
  if (tracks.length === 0) return texts[0] ?? '';
  const parts: string[] = [];
  for (let i = 0; i < texts.length; i++) {
    parts.push(texts[i] ?? '');
    if (i < tracks.length) {
      parts.push(`<Player track="${tracks[i]}" />`);
    }
  }
  return parts.join('\n');
}

function supportsFieldSizing(): boolean {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('field-sizing', 'content')
  );
}

function useAutoGrow(ref: React.RefObject<HTMLTextAreaElement | null>, value: string) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || supportsFieldSizing()) return;

    const resize = () => {
      const scrollX = window.scrollX;
      const scrollY = window.scrollY;
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
      window.scrollTo(scrollX, scrollY);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, value]);
}