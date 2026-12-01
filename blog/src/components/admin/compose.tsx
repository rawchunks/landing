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

export const Compose: React.FC<Props> = ({
  post,
  allTags,
  user,
  isActive = true,
  onBackToStories,
  onSaved,
  onDeleted,
  onNewStory,
  onNotify,
}) => {
  const [title, setTitle] = useState(post?.title || '');
  const [slug, setSlug] = useState(post?.slug || '');
  const [slugEdited, setSlugEdited] = useState(Boolean(post));
  const [description, setDescription] = useState(post?.description || '');
  const [tldr, setTldr] = useState(post?.tldr || '');
  const [body, setBody] = useState(post?.body || '');
  const [cover, setCover] = useState<string | null>(post?.cover || null);
  const [coverAlt, setCoverAlt] = useState(post?.coverAlt || '');
  const [tags, setTags] = useState<string[]>(post?.tags || []);
  const [tagDraft, setTagDraft] = useState('');
  const [featured, setFeatured] = useState(Boolean(post?.featured));
  const [track, setTrack] = useState(post?.track || '');
  const [canonical, setCanonical] = useState(post?.canonical || '');
  const [faqs, setFaqs] = useState<Faq[]>(post?.faqs || []);

  const [view, setView] = useState<'write' | 'preview'>('write');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [replaceInlineIdx, setReplaceInlineIdx] = useState<number | null>(null);
  const [activeSegmentIdx, setActiveSegmentIdx] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState('');
  const [slashIndex, setSlashIndex] = useState(0);

  const [tracks, setTracks] = useState<Track[]>([]);
  const [uploading, setUploading] = useState<'cover' | 'inline' | null>(null);
  const [saving, setSaving] = useState<'draft' | 'published' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [draggingCover, setDraggingCover] = useState(false);
  const [draggingBody, setDraggingBody] = useState(false);

  const [hasSelection, setHasSelection] = useState(false);
  const [toolbarOutOfView, setToolbarOutOfView] = useState(false);
  const [isFinePointer, setIsFinePointer] = useState(false);

  const headlineRef = useRef<HTMLTextAreaElement>(null);
  const summaryRef = useRef<HTMLTextAreaElement>(null);
  const segmentRefs = useRef<(HTMLTextAreaElement | null)[]>([]);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const slashAnchorRef = useRef<HTMLDivElement>(null);
  const slashRangeRef = useRef<{ segIdx: number; start: number; end: number } | null>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const moreToolsRef = useRef<HTMLButtonElement>(null);
  const imeGuard = useMemo(() => createImeGuard(), []);

  const bodyParts = useMemo(() => splitBody(body), [body]);
  const safeActiveSegment = Math.min(activeSegmentIdx, bodyParts.texts.length - 1);

  useAutoGrow(headlineRef, title);
  useAutoGrow(summaryRef, description);

  // Fallback auto-grow for segmented body textareas on browsers without field-sizing: content
  useLayoutEffect(() => {
    if (supportsFieldSizing()) return;
    const els = segmentRefs.current.filter((el): el is HTMLTextAreaElement => Boolean(el));
    if (els.length === 0) return;

    const resizeAll = () => {
      const scrollX = window.scrollX;
      const scrollY = window.scrollY;
      for (const el of els) {
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
      }
      window.scrollTo(scrollX, scrollY);
    };

    resizeAll();
    const ro = new ResizeObserver(resizeAll);
    for (const el of els) ro.observe(el);
    return () => ro.disconnect();
  }, [body, view, inspectorOpen]);

  useEffect(() => {
    setTitle(post?.title || '');
    setSlug(post?.slug || '');
    setSlugEdited(Boolean(post));
    setDescription(post?.description || '');
    setTldr(post?.tldr || '');
    setBody(post?.body || '');
    setCover(post?.cover || null);
    setCoverAlt(post?.coverAlt || '');
    setTags(post?.tags || []);
    setTagDraft('');
    setFeatured(Boolean(post?.featured));
    setTrack(post?.track || '');
    setCanonical(post?.canonical || '');
    setFaqs(post?.faqs || []);
    setView('write');
    setActiveSegmentIdx(0);
    setReplaceInlineIdx(null);
    setSlashOpen(false);
    setHasSelection(false);
  }, [post]);

  useEffect(() => {
    fetch(`${SITE.api}/api/showcase`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Catalog | null) => {
        if (data && Array.isArray(data.tracks)) setTracks(data.tracks);
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(pointer: fine)');
    const sync = () => setIsFinePointer(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const el = toolbarRef.current;
    if (!el || view !== 'write' || !isActive) {
      setToolbarOutOfView(false);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setToolbarOutOfView(!entry.isIntersecting && entry.boundingClientRect.bottom <= 64);
      },
      { threshold: 0, rootMargin: '-56px 0px 0px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [view, isActive, inspectorOpen]);

  const openInspector = useCallback((open: boolean) => {
    setInspectorOpen(open);
    if (
      open &&
      typeof window !== 'undefined' &&
      (window.innerWidth < 1024 || window.innerHeight < 680)
    ) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const isDirty = useMemo(() => {
    if (!post) {
      return Boolean(
        title.trim() ||
        description.trim() ||
        tldr.trim() ||
        body.trim() ||
        cover ||
        tags.length > 0 ||
        featured ||
        track.trim() ||
        canonical.trim() ||
        faqs.some((f) => f.q.trim() || f.a.trim()),
      );
    }
    return (
      title !== (post.title || '') ||
      slug !== (post.slug || '') ||
      description !== (post.description || '') ||
      tldr !== (post.tldr || '') ||
      body !== (post.body || '') ||
      cover !== (post.cover || null) ||
      coverAlt !== (post.coverAlt || '') ||
      featured !== Boolean(post.featured) ||
      track !== (post.track || '') ||
      canonical !== (post.canonical || '') ||
      JSON.stringify(tags) !== JSON.stringify(post.tags || []) ||
      JSON.stringify(faqs) !== JSON.stringify(post.faqs || [])
    );
  }, [post, title, slug, description, tldr, body, cover, coverAlt, tags, featured, track, canonical, faqs]);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const handleTitleChange = (raw: string) => {
    const clean = raw.replace(/[\r\n]+/g, ' ');
    setTitle(clean);
    if (!slugEdited) setSlug(slugify(clean));
  };

  const addTag = (raw: string) => {
    const clean = raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, 40);
    const key = slugify(clean);
    if (!clean || !key) return;
    if (tags.length >= 8) {
      onNotify('info', 'Up to 8 topics per story.');
      return;
    }
    if (tags.some((t) => slugify(t) === key)) {
      setTagDraft('');
      return;
    }
    setTags((prev) => [...prev, clean]);
    setTagDraft('');
  };

  const removeTag = (label: string) => {
    setTags((prev) => prev.filter((t) => t !== label));
  };

  const tagSuggestions = useMemo(() => {
    const existing = new Set(tags.map(slugify));
    const q = tagDraft.trim().toLowerCase();
    return allTags
      .filter((t) => !existing.has(slugify(t)) && (!q || t.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [allTags, tags, tagDraft]);

  const insertAtCursor = useCallback(
    (
      before: string,
      after = '',
      placeholder = '',
      replaceRange?: { segIdx: number; start: number; end: number },
    ) => {
      const segIdx = replaceRange ? replaceRange.segIdx : safeActiveSegment;
      const clampedIdx = Math.max(0, Math.min(segIdx, bodyParts.texts.length - 1));
      const segText = bodyParts.texts[clampedIdx] ?? '';
      const el = segmentRefs.current[clampedIdx];

      const nextTexts = [...bodyParts.texts];
      if (!el && !replaceRange) {
        nextTexts[clampedIdx] = `${segText}${segText ? '\n' : ''}${before}${placeholder}${after}`;
        setBody(joinBody(nextTexts, bodyParts.tracks));
        return;
      }

      const start = replaceRange ? replaceRange.start : (el?.selectionStart ?? segText.length);
      const end = replaceRange ? replaceRange.end : (el?.selectionEnd ?? segText.length);
      const selected = replaceRange ? placeholder : segText.slice(start, end) || placeholder;
      nextTexts[clampedIdx] = `${segText.slice(0, start)}${before}${selected}${after}${segText.slice(end)}`;
      setBody(joinBody(nextTexts, bodyParts.tracks));
      setHasSelection(false);
      setActiveSegmentIdx(clampedIdx);

      requestAnimationFrame(() => {
        const target = segmentRefs.current[clampedIdx];
        if (!target) return;
        target.focus({ preventScroll: true });
        const pos = start + before.length + selected.length;
        target.setSelectionRange(pos, pos);
      });
    },
    [bodyParts, safeActiveSegment],
  );

  const insertInlineTrack = useCallback(
    (trackId: string) => {
      if (replaceInlineIdx !== null && replaceInlineIdx < bodyParts.tracks.length) {
        const nextTracks = [...bodyParts.tracks];
        nextTracks[replaceInlineIdx] = trackId;
        setBody(joinBody(bodyParts.texts, nextTracks));
        setReplaceInlineIdx(null);
        onNotify('ok', 'Inline track updated.');
        return;
      }

      const clampedIdx = Math.max(0, Math.min(safeActiveSegment, bodyParts.texts.length - 1));
      const segText = bodyParts.texts[clampedIdx] ?? '';
      const el = segmentRefs.current[clampedIdx];
      const start = el ? el.selectionStart : segText.length;
      const end = el ? el.selectionEnd : segText.length;

      const before = segText.slice(0, start);
      const after = segText.slice(end);
      const nextTexts = [
        ...bodyParts.texts.slice(0, clampedIdx),
        before,
        after,
        ...bodyParts.texts.slice(clampedIdx + 1),
      ];
      const nextTracks = [
        ...bodyParts.tracks.slice(0, clampedIdx),
        trackId,
        ...bodyParts.tracks.slice(clampedIdx),
      ];
      setBody(joinBody(nextTexts, nextTracks));
      setHasSelection(false);
      const nextFocusIdx = clampedIdx + 1;
      setActiveSegmentIdx(nextFocusIdx);
      onNotify('ok', 'Inline track inserted.');

      requestAnimationFrame(() => {
        const target = segmentRefs.current[nextFocusIdx];
        if (!target) return;
        target.focus({ preventScroll: true });
        target.setSelectionRange(0, 0);
      });
    },
    [bodyParts, replaceInlineIdx, safeActiveSegment, onNotify],
  );

  const removeInlineTrack = useCallback(
    (trackIdx: number) => {
      if (trackIdx < 0 || trackIdx >= bodyParts.tracks.length) return;
      const left = bodyParts.texts[trackIdx] ?? '';
      const right = bodyParts.texts[trackIdx + 1] ?? '';
      let merged = '';
      if (!left) merged = right.replace(/^\n/, '');
      else if (!right) merged = left.replace(/\n$/, '');
      else if (left.endsWith('\n') && right.startsWith('\n')) merged = `${left}${right.slice(1)}`;
      else if (left.endsWith('\n') || right.startsWith('\n')) merged = `${left}${right}`;
      else merged = `${left}\n\n${right}`;

      const nextTexts = [
        ...bodyParts.texts.slice(0, trackIdx),
        merged,
        ...bodyParts.texts.slice(trackIdx + 2),
      ];
      const nextTracks = [
        ...bodyParts.tracks.slice(0, trackIdx),
        ...bodyParts.tracks.slice(trackIdx + 1),
      ];
      setBody(joinBody(nextTexts, nextTracks));
      setActiveSegmentIdx(trackIdx);
      onNotify('info', 'Inline track removed.');

      requestAnimationFrame(() => {
        const target = segmentRefs.current[trackIdx];
        if (!target) return;
        const pos = left.length;
        target.focus({ preventScroll: true });
        target.setSelectionRange(pos, pos);
      });
    },
    [bodyParts, onNotify],
  );

  const consumeSlashTrigger = useCallback(() => {
    const range = slashRangeRef.current;
    slashRangeRef.current = null;
    setSlashOpen(false);
    setSlashQuery('');
    if (!range) return undefined;
    return range;
  }, []);

  const clearSlashText = useCallback(() => {
    const range = consumeSlashTrigger();
    if (!range) return;
    const clampedIdx = Math.max(0, Math.min(range.segIdx, bodyParts.texts.length - 1));
    const segText = bodyParts.texts[clampedIdx] ?? '';
    const nextTexts = [...bodyParts.texts];
    nextTexts[clampedIdx] = `${segText.slice(0, range.start)}${segText.slice(range.end)}`;
    setBody(joinBody(nextTexts, bodyParts.tracks));
    setActiveSegmentIdx(clampedIdx);

    requestAnimationFrame(() => {
      const target = segmentRefs.current[clampedIdx];
      if (!target) return;
      target.focus({ preventScroll: true });
      target.setSelectionRange(range.start, range.start);
    });
  }, [bodyParts, consumeSlashTrigger]);

  const uploadCover = async (file: File) => {
    setUploading('cover');
    try {
      const url = await adminApi.uploadMedia(file);
      setCover(url);
      if (!coverAlt.trim() && title.trim()) setCoverAlt(title.trim());
      onNotify('ok', 'Cover image uploaded.');
    } catch (err: any) {
      onNotify('err', err.message || 'Cover upload failed.');
    } finally {
      setUploading(null);
    }
  };

  const uploadInline = useCallback(
    async (file: File, segIdx?: number) => {
      setUploading('inline');
      try {
        const url = await adminApi.uploadMedia(file);
        const alt = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
        if (typeof segIdx === 'number') setActiveSegmentIdx(segIdx);
        insertAtCursor(`\n![${alt}](${url})\n`);
        onNotify('ok', 'Inline image inserted.');
      } catch (err: any) {
        onNotify('err', err.message || 'Image upload failed.');
      } finally {
        setUploading(null);
      }
    },
    [insertAtCursor, onNotify],
  );

  const saveArticle = useCallback(
    async (status: 'draft' | 'published') => {
      if (!title.trim()) {
        setView('write');
        requestAnimationFrame(() => headlineRef.current?.focus());
        onNotify('err', 'Add a story headline first.');
        return;
      }
      if (!description.trim()) {
        setView('write');
        requestAnimationFrame(() => summaryRef.current?.focus());
        onNotify('err', 'Add a summary before saving.');
        return;
      }
      if (status === 'published' && tags.length === 0) {
        openInspector(true);
        requestAnimationFrame(() => {
          document.getElementById('details-topics')?.focus();
        });
        onNotify('err', 'Add at least one topic tag before publishing.');
        return;
      }

      setSaving(status);
      try {
        const payload = {
          slug: slug.trim() || slugify(title),
          title: title.trim(),
          description: description.trim(),
          tldr: tldr.trim(),
          body,
          cover,
          coverAlt: coverAlt.trim() || null,
          tags,
          featured,
          track: track.trim() || null,
          faqs: faqs.filter((f) => f.q.trim() && f.a.trim()),
          canonical: canonical.trim() || null,
          status,
        };
        const saved = post
          ? await adminApi.updatePost(post.id, payload)
          : await adminApi.createPost(payload);
        onSaved(saved);
        onNotify('ok', status === 'published' ? 'Story published live.' : 'Draft saved.');
      } catch (err: any) {
        onNotify('err', err.message || 'Could not save story.');
      } finally {
        setSaving(null);
      }
    },
    [
      title,
      description,
      tags,
      slug,
      tldr,
      body,
      cover,
      coverAlt,
      featured,
      track,
      faqs,
      canonical,
      post,
      openInspector,
      onSaved,
      onNotify,
    ],
  );

  const confirmDelete = async () => {
    if (!post) return;
    setDeleting(true);
    try {
      await adminApi.deletePost(post.id);
      setActiveModal(null);
      onDeleted(post.id);
      onNotify('ok', 'Story deleted.');
    } catch (err: any) {
      onNotify('err', err.message || 'Could not delete story.');
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    if (!isActive) return;
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        if (saving === null) {
          void saveArticle(post?.status === 'published' ? 'published' : 'draft');
        }
      } else if (key === 'p' && e.shiftKey) {
        e.preventDefault();
        setView((v) => (v === 'write' ? 'preview' : 'write'));
      } else if (e.key === '.') {
        e.preventDefault();
        openInspector(!inspectorOpen);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [isActive, saving, post?.status, inspectorOpen, openInspector, saveArticle]);

  const slashItems = useMemo<SlashItem[]>(
    () => [
      {
        id: 'h2',
        label: 'Heading 2',
        hint: '##',
        keywords: 'h2 heading section title',
        Icon: Heading2,
        run: () => insertAtCursor('## ', '', 'Heading', consumeSlashTrigger()),
      },
      {
        id: 'h3',
        label: 'Heading 3',
        hint: '###',
        keywords: 'h3 subheading',
        Icon: Heading3,
        run: () => insertAtCursor('### ', '', 'Subheading', consumeSlashTrigger()),
      },
      {
        id: 'quote',
        label: 'Blockquote',
        hint: '>',
        keywords: 'quote blockquote pullquote',
        Icon: Quote,
        run: () => insertAtCursor('> ', '', 'Quote', consumeSlashTrigger()),
      },
      {
        id: 'code',
        label: 'Code block',
        hint: '```',
        keywords: 'code snippet fence',
        Icon: Code,
        run: () => insertAtCursor('```\n', '\n```\n', 'code', consumeSlashTrigger()),
      },
      {
        id: 'image',
        label: 'Image',
        hint: 'Upload',
        keywords: 'image photo picture img upload',
        Icon: ImageIcon,
        run: () => {
          clearSlashText();
          inlineInputRef.current?.click();
        },
      },
      {
        id: 'track',
        label: 'Audio track',
        hint: 'Player',
        keywords: 'audio track song stem player music',
        Icon: Music,
        run: () => {
          clearSlashText();
          setReplaceInlineIdx(null);
          setActiveModal('track');
        },
      },
      {
        id: 'callout',
        label: 'Callout',
        hint: 'Note',
        keywords: 'callout note box aside',
        Icon: Sparkles,
        run: () =>
          insertAtCursor('<Callout label="Note">\n', '\n</Callout>\n', 'Key note', consumeSlashTrigger()),
      },
      {
        id: 'table',
        label: 'Table',
        hint: 'Grid',
        keywords: 'table grid columns data',
        Icon: Table,
        run: () =>
          insertAtCursor(
            '| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |\n',
            '',
            '',
            consumeSlashTrigger(),
          ),
      },
    ],
    [insertAtCursor, consumeSlashTrigger, clearSlashText],
  );

  const filteredSlashItems = useMemo(() => {
    const q = slashQuery.trim().toLowerCase();
    if (!q) return slashItems;
    return slashItems.filter(
      (item) => item.label.toLowerCase().includes(q) || item.keywords.includes(q),
    );
  }, [slashItems, slashQuery]);

  useEffect(() => {
    setSlashIndex(0);
  }, [slashQuery]);

  const handleSegmentChange = (segIdx: number, e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    const nextTexts = [...bodyParts.texts];
    nextTexts[segIdx] = val;
    setBody(joinBody(nextTexts, bodyParts.tracks));
    setActiveSegmentIdx(segIdx);

    const pos = e.target.selectionStart;
    if (pos === e.target.selectionEnd) {
      const lineStart = val.lastIndexOf('\n', pos - 1) + 1;
      const prefix = val.slice(lineStart, pos);
      if (prefix.startsWith('/') && !/\s/.test(prefix) && prefix.length <= 16) {
        slashRangeRef.current = { segIdx, start: lineStart, end: pos };
        setSlashQuery(prefix.slice(1));
        setSlashOpen(true);
        return;
      }
    }
    if (slashOpen) {
      slashRangeRef.current = null;
      setSlashOpen(false);
      setSlashQuery('');
    }
  };

  const syncSelectionState = (segIdx: number) => {
    const el = segmentRefs.current[segIdx];
    if (!el) return;
    setActiveSegmentIdx(segIdx);
    setHasSelection(el.selectionStart !== el.selectionEnd);
  };

  const handleSegmentKeyDown = (segIdx: number, e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    setActiveSegmentIdx(segIdx);

    if (slashOpen) {
      if (e.key === 'ArrowDown' && filteredSlashItems.length > 0) {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % filteredSlashItems.length);
        return;
      }
      if (e.key === 'ArrowUp' && filteredSlashItems.length > 0) {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + filteredSlashItems.length) % filteredSlashItems.length);
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && filteredSlashItems.length > 0 && !imeGuard.isComposing(e)) {
        e.preventDefault();
        filteredSlashItems[Math.min(slashIndex, filteredSlashItems.length - 1)]?.run();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        slashRangeRef.current = null;
        setSlashOpen(false);
        return;
      }
    }

    const el = e.currentTarget;
    const segText = bodyParts.texts[segIdx] ?? '';
    if (
      !(e.metaKey || e.ctrlKey || e.altKey) &&
      el.selectionStart !== el.selectionEnd &&
      (e.key === '`' || e.key === '*' || e.key === '[')
    ) {
      e.preventDefault();
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const selected = segText.slice(start, end);
      const nextTexts = [...bodyParts.texts];
      if (e.key === '[') {
        const urlPlaceholder = 'https://';
        nextTexts[segIdx] = `${segText.slice(0, start)}[${selected}](${urlPlaceholder})${segText.slice(end)}`;
        setBody(joinBody(nextTexts, bodyParts.tracks));
        setHasSelection(false);
        requestAnimationFrame(() => {
          const target = segmentRefs.current[segIdx];
          if (!target) return;
          target.focus({ preventScroll: true });
          const urlStart = start + selected.length + 3;
          target.setSelectionRange(urlStart, urlStart + urlPlaceholder.length);
        });
      } else {
        const wrap = e.key;
        nextTexts[segIdx] = `${segText.slice(0, start)}${wrap}${selected}${wrap}${segText.slice(end)}`;
        setBody(joinBody(nextTexts, bodyParts.tracks));
        setHasSelection(false);
        requestAnimationFrame(() => {
          const target = segmentRefs.current[segIdx];
          if (!target) return;
          target.focus({ preventScroll: true });
          target.setSelectionRange(start + 1, end + 1);
        });
      }
      return;
    }

    if (!(e.metaKey || e.ctrlKey)) return;
    const key = e.key.toLowerCase();
    if (key === 'b') {
      e.preventDefault();
      insertAtCursor('**', '**', 'bold text');
    } else if (key === 'i') {
      e.preventDefault();
      insertAtCursor('*', '*', 'italic text');
    } else if (key === 'k') {
      e.preventDefault();
      insertAtCursor('[', '](https://)', 'link label');
    }
  };

  const handleSegmentPaste = (segIdx: number, e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData?.files ?? []);
    const imageFile = files.find((f) => f.type.startsWith('image/'));
    if (imageFile) {
      e.preventDefault();
      void uploadInline(imageFile, segIdx);
    }
  };

  const handleSegmentDrop = (segIdx: number, e: React.DragEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.dataTransfer?.files ?? []);
    const imageFile = files.find((f) => f.type.startsWith('image/'));
    setDraggingBody(false);
    if (imageFile) {
      e.preventDefault();
      void uploadInline(imageFile, segIdx);
    }
  };

  const wordCount = useMemo(
    () => bodyParts.texts.join(' ').trim().split(/\s+/).filter(Boolean).length,
    [bodyParts.texts],
  );
  const readMins = Math.max(1, Math.ceil(wordCount / 220));
  const liveUrl = `${SITE.origin}${SITE.base}/${slug || slugify(title) || 'your-story'}`;
  const validFaqCount = faqs.filter((f) => f.q.trim() && f.a.trim()).length;
  const activeTrackTitle = tracks.find((t) => t.id === track)?.title || track;
  const isPublished = post?.status === 'published';

  const saveStatusText =
    saving === 'published'
      ? 'Publishing…'
      : saving === 'draft'
        ? 'Saving…'
        : uploading
          ? 'Uploading…'
          : isDirty
            ? 'Unsaved'
            : post
              ? 'Saved'
              : '';

  const configuredCount = [
    tags.length > 0,
    Boolean(tldr.trim()),
    validFaqCount > 0,
    Boolean(canonical.trim()),
  ].filter(Boolean).length;

  const showSelectionBar =
    view === 'write' && hasSelection && toolbarOutOfView && !slashOpen && isFinePointer;

  const modalSelectedTrack =
    replaceInlineIdx !== null ? (bodyParts.tracks[replaceInlineIdx] ?? '') : track;

  return (
    <div className="compose-shell">
      {/* Hidden file pickers */}
      <input
        ref={coverInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        className="hidden-file-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void uploadCover(file);
          e.target.value = '';
        }}
      />
      <input
        ref={inlineInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        className="hidden-file-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void uploadInline(file);
          e.target.value = '';
        }}
      />

      {/* SOLE STICKY TOP BAR IN WRITE MODE */}
      <header className="compose-topbar">
        <div className="compose-topbar-left">
          <button
            type="button"
            className="compose-back-btn"
            onClick={onBackToStories}
            aria-label="Back to stories"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span className="compose-back-label">Stories</span>
          </button>

          <span className={`compose-status ${isPublished ? 'is-live' : 'is-draft'}`}>
            <span aria-hidden="true">{isPublished ? '■' : '□'}</span>
            <span>{isPublished ? 'LIVE' : 'DRAFT'}</span>
          </span>

          <span className="compose-save-state" role="status" aria-live="polite">
            {saveStatusText}
          </span>

          {saveStatusText && (
            <span className="compose-bar-sep" aria-hidden="true">
              ·
            </span>
          )}

          <span className="compose-word-count" aria-live="off">
            {wordCount} words · {readMins} min
          </span>
        </div>

        <div className="compose-topbar-right">
          <div className="compose-view-switch" role="group" aria-label="Editor mode">
            <button
              type="button"
              className={`compose-view-btn ${view === 'write' ? 'active' : ''}`}
              aria-pressed={view === 'write'}
              onClick={() => setView('write')}
            >
              Write
            </button>
            <button
              type="button"
              className={`compose-view-btn ${view === 'preview' ? 'active' : ''}`}
              aria-pressed={view === 'preview'}
              onClick={() => setView('preview')}
            >
              Preview
            </button>
          </div>

          <button
            type="button"
            className={`compose-icon-btn compose-preview-icon-btn ${view === 'preview' ? 'active' : ''}`}
            aria-label={view === 'write' ? 'Preview story' : 'Back to editor'}
            aria-pressed={view === 'preview'}
            onClick={() => setView((v) => (v === 'write' ? 'preview' : 'write'))}
          >
            {view === 'write' ? <Eye size={14} /> : <PenLine size={14} />}
          </button>

          <Tooltip title={isPublished ? 'Save changes' : 'Save draft'} shortcut="⌘S" position="bottom">
            <button
              type="button"
              className="compose-bar-btn"
              disabled={saving !== null}
              aria-label={isPublished ? 'Save changes' : 'Save draft'}
              onClick={() => void saveArticle(isPublished ? 'published' : 'draft')}
            >
              <Save size={14} aria-hidden="true" />
              <span className="compose-btn-label">{saving === 'draft' ? 'Saving…' : 'Save'}</span>
            </button>
          </Tooltip>

          <button
            type="button"
            className="compose-publish-btn"
            disabled={saving !== null}
            onClick={() => void saveArticle('published')}
          >
            {saving === 'published' ? 'Publishing…' : isPublished ? 'Update' : 'Publish'}
          </button>

          <Tooltip title="Story settings" shortcut="⌘." position="bottom">
            <button
              type="button"
              className={`compose-icon-btn ${inspectorOpen ? 'active' : ''}`}
              aria-label="Story settings"
              aria-expanded={inspectorOpen}
              onClick={() => openInspector(!inspectorOpen)}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              {configuredCount > 0 && <span className="compose-btn-dot" aria-hidden="true" />}
            </button>
          </Tooltip>

          <Tooltip title="Story actions" position="bottom">
            <button
              ref={menuTriggerRef}
              type="button"
              className="compose-icon-btn"
              aria-label="Story actions"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <MoreHorizontal size={15} aria-hidden="true" />
            </button>
          </Tooltip>

          <Popover
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            anchorRef={menuTriggerRef}
            placement="bottom"
            align="end"
            mobileSheet
            sheetTitle="Story actions"
            className="editorial-menu"
          >
            <button
              type="button"
              className="editorial-menu-item"
              onClick={() => {
                setMenuOpen(false);
                onNewStory();
              }}
            >
              <FilePlus size={13} /> New story
            </button>
            {isPublished && post && (
              <a
                href={`${SITE.base}/${post.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="editorial-menu-item is-accent"
                onClick={() => setMenuOpen(false)}
              >
                <ExternalLink size={13} /> View live
              </a>
            )}
            {isPublished && (
              <button
                type="button"
                className="editorial-menu-item"
                onClick={() => {
                  setMenuOpen(false);
                  void saveArticle('draft');
                }}
              >
                <Save size={13} /> Move to draft
              </button>
            )}
            {post && (
              <>
                <div className="editorial-menu-divider" />
                <button
                  type="button"
                  className="editorial-menu-item is-danger"
                  onClick={() => {
                    setMenuOpen(false);
                    setActiveModal('delete');
                  }}
                >
                  <Trash2 size={13} /> Delete story
                </button>
              </>
            )}
          </Popover>
        </div>
      </header>

      {/* MAIN WORKSPACE: CENTERED 68ch STAGE + OPTIONAL IN-FLOW 340px INSPECTOR */}
      <div className={`compose-workspace ${inspectorOpen ? 'has-inspector' : ''}`}>
        <div className="compose-stage">
          {view === 'write' ? (
            <div className="compose-document">
              {/* Quiet mobile-only telemetry whisper */}
              <div className="compose-canvas-whisper" aria-live="off">
                <span>
                  {wordCount} words · {readMins} min
                </span>
                {saveStatusText && <span>· {saveStatusText}</span>}
              </div>

              {/* Cover preview */}
              {cover && (
                <figure className="compose-cover-figure">
                  <img
                    src={cover}
                    alt={coverAlt || title || 'Story cover'}
                    className="compose-cover-img"
                  />
                  <figcaption className="compose-cover-actions">
                    <button
                      type="button"
                      className="compose-ghost-btn"
                      onClick={() => setActiveModal('cover')}
                    >
                      Alt text
                    </button>
                    <button
                      type="button"
                      className="compose-ghost-btn"
                      disabled={uploading === 'cover'}
                      onClick={() => coverInputRef.current?.click()}
                    >
                      {uploading === 'cover' ? 'Uploading…' : 'Replace'}
                    </button>
                    <button
                      type="button"
                      className="compose-ghost-btn is-danger"
                      onClick={() => {
                        setCover(null);
                        setCoverAlt('');
                      }}
                    >
                      Remove
                    </button>
                  </figcaption>
                </figure>
              )}

              {/* Quiet top ghost strip for unattached cover / header track */}
              {(!cover || !track) && (
                <div className="compose-media-strip">
                  {!cover && (
                    <button
                      type="button"
                      className={`compose-ghost-btn ${draggingCover ? 'drag-over' : ''}`}
                      disabled={uploading === 'cover'}
                      onClick={() => coverInputRef.current?.click()}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDraggingCover(true);
                      }}
                      onDragLeave={() => setDraggingCover(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDraggingCover(false);
                        const file = e.dataTransfer.files?.[0];
                        if (file) void uploadCover(file);
                      }}
                    >
                      <Upload size={12} aria-hidden="true" />
                      <span>{uploading === 'cover' ? 'Uploading cover…' : '+ Add cover'}</span>
                    </button>
                  )}

                  {!track && (
                    <button
                      type="button"
                      className="compose-ghost-btn"
                      onClick={() => {
                        setReplaceInlineIdx(null);
                        setActiveModal('track');
                      }}
                    >
                      <Music size={12} aria-hidden="true" />
                      <span>+ Header track</span>
                    </button>
                  )}
                </div>
              )}

              {/* Live Playable Header Track Preview Directly in Write Mode */}
              {track && (
                <div className="compose-track-card">
                  <div className="compose-track-card-head">
                    <span className="compose-track-card-label">Header track</span>
                    <div className="compose-track-card-actions">
                      <button
                        type="button"
                        className="compose-ghost-btn"
                        onClick={() => {
                          setReplaceInlineIdx(null);
                          setActiveModal('track');
                        }}
                      >
                        Change
                      </button>
                      <button
                        type="button"
                        className="compose-ghost-btn is-danger"
                        onClick={() => setTrack('')}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <Player track={track} />
                </div>
              )}

              {/* Borderless Auto-Growing Headline */}
              <textarea
                ref={headlineRef}
                rows={1}
                aria-label="Story headline"
                className="compose-headline"
                value={title}
                maxLength={180}
                placeholder="Story headline"
                onChange={(e) => handleTitleChange(e.target.value)}
                onCompositionEnd={imeGuard.onCompositionEnd}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !imeGuard.isComposing(e)) {
                    e.preventDefault();
                    summaryRef.current?.focus();
                  }
                }}
              />

              {/* Borderless Auto-Growing Inline Summary (description) */}
              <textarea
                ref={summaryRef}
                rows={1}
                aria-label="Summary"
                className="compose-summary"
                value={description}
                maxLength={400}
                placeholder="Write a short summary..."
                onChange={(e) => setDescription(e.target.value.replace(/[\r\n]+/g, ' '))}
                onCompositionEnd={imeGuard.onCompositionEnd}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !imeGuard.isComposing(e)) {
                    e.preventDefault();
                    segmentRefs.current[0]?.focus();
                  }
                }}
              />

              {/* Quiet Non-Sticky Hairline Formatting Strip */}
              <div ref={toolbarRef} className="compose-toolbar" role="toolbar" aria-label="Formatting">
                <div className="compose-toolbar-group">
                  <Tooltip title="Heading 2" position="bottom">
                    <button
                      type="button"
                      className="compose-tool-btn"
                      aria-label="Heading 2"
                      onClick={() => insertAtCursor('\n## ', '\n', 'Heading')}
                    >
                      <Heading2 size={14} />
                    </button>
                  </Tooltip>
                  <Tooltip title="Heading 3" position="bottom">
                    <button
                      type="button"
                      className="compose-tool-btn"
                      aria-label="Heading 3"
                      onClick={() => insertAtCursor('\n### ', '\n', 'Subheading')}
                    >
                      <Heading3 size={14} />
                    </button>
                  </Tooltip>
                  <Tooltip title="Bold" shortcut="⌘B" position="bottom">
                    <button
                      type="button"
                      className="compose-tool-btn"
                      aria-label="Bold"
                      onClick={() => insertAtCursor('**', '**', 'bold text')}
                    >
                      <Bold size={14} />
                    </button>
                  </Tooltip>
                  <Tooltip title="Italic" shortcut="⌘I" position="bottom">
                    <button
                      type="button"
                      className="compose-tool-btn"
                      aria-label="Italic"
                      onClick={() => insertAtCursor('*', '*', 'italic text')}
                    >
                      <Italic size={14} />
                    </button>
                  </Tooltip>
                  <Tooltip title="Link" shortcut="⌘K" position="bottom">
                    <button
                      type="button"
                      className="compose-tool-btn"
                      aria-label="Insert link"
                      onClick={() => insertAtCursor('[', '](https://)', 'link label')}
                    >
                      <LinkIcon size={14} />
                    </button>
                  </Tooltip>

                  <span className="compose-tool-sep compose-tool-secondary" aria-hidden="true" />

                  <Tooltip title="Blockquote" position="bottom" className="compose-tool-secondary">
                    <button
                      type="button"
                      className="compose-tool-btn"
                      aria-label="Blockquote"
                      onClick={() => insertAtCursor('\n> ', '\n', 'Quote')}
                    >
                      <Quote size={14} />
                    </button>
                  </Tooltip>
                  <Tooltip title="Code block" position="bottom" className="compose-tool-secondary">
                    <button
                      type="button"
                      className="compose-tool-btn"
                      aria-label="Code block"
                      onClick={() => insertAtCursor('\n```\n', '\n```\n', 'code')}
                    >
                      <Code size={14} />
                    </button>
                  </Tooltip>
                </div>

                <div className="compose-toolbar-group">
                  <Tooltip title="Upload inline image" position="bottom">
                    <button
                      type="button"
                      className="compose-tool-btn"
                      disabled={uploading === 'inline'}
                      onClick={() => inlineInputRef.current?.click()}
                      aria-label="Upload inline image"
                    >
                      <ImageIcon size={14} />
                      <span className="compose-tool-text">
                        {uploading === 'inline' ? '…' : 'Image'}
                      </span>
                    </button>
                  </Tooltip>

                  <Tooltip title="Embed audio track" position="bottom" className="compose-tool-secondary">
                    <button
                      type="button"
                      className="compose-tool-btn"
                      onClick={() => {
                        setReplaceInlineIdx(null);
                        setActiveModal('track');
                      }}
                      aria-label="Embed audio track"
                    >
                      <Music size={14} />
                      <span className="compose-tool-text">Track</span>
                    </button>
                  </Tooltip>

                  <button
                    ref={moreToolsRef}
                    type="button"
                    className="compose-tool-btn"
                    aria-label="Insert block"
                    aria-expanded={moreToolsOpen}
                    onClick={() => setMoreToolsOpen((v) => !v)}
                  >
                    <Plus size={14} />
                    <span className="compose-tool-text">Block</span>
                  </button>

                  <Popover
                    open={moreToolsOpen}
                    onClose={() => setMoreToolsOpen(false)}
                    anchorRef={moreToolsRef}
                    placement="bottom"
                    align="end"
                    mobileSheet
                    sheetTitle="Insert block"
                    className="editorial-menu"
                  >
                    <button
                      type="button"
                      className="editorial-menu-item compose-more-mobile-only"
                      onClick={() => {
                        setMoreToolsOpen(false);
                        insertAtCursor('\n> ', '\n', 'Quote');
                      }}
                    >
                      <Quote size={13} /> Quote
                    </button>
                    <button
                      type="button"
                      className="editorial-menu-item compose-more-mobile-only"
                      onClick={() => {
                        setMoreToolsOpen(false);
                        insertAtCursor('\n```\n', '\n```\n', 'code');
                      }}
                    >
                      <Code size={13} /> Code block
                    </button>
                    <button
                      type="button"
                      className="editorial-menu-item compose-more-mobile-only"
                      onClick={() => {
                        setMoreToolsOpen(false);
                        setReplaceInlineIdx(null);
                        setActiveModal('track');
                      }}
                    >
                      <Music size={13} /> Audio track
                    </button>
                    <button
                      type="button"
                      className="editorial-menu-item"
                      onClick={() => {
                        setMoreToolsOpen(false);
                        insertAtCursor(
                          '\n| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |\n',
                        );
                      }}
                    >
                      <Table size={13} /> Table
                    </button>
                    <button
                      type="button"
                      className="editorial-menu-item"
                      onClick={() => {
                        setMoreToolsOpen(false);
                        insertAtCursor('\n<Callout label="Note">\n', '\n</Callout>\n', 'Key note');
                      }}
                    >
                      <Sparkles size={13} /> Callout
                    </button>
                  </Popover>
                </div>
              </div>

              {/* Borderless Auto-Growing Markdown Canvas with In-Place Playable <Player /> Cards */}
              <div className={`compose-body-wrap ${draggingBody ? 'drag-over' : ''}`}>
                <div ref={slashAnchorRef} className="compose-slash-anchor" aria-hidden="true" />

                {bodyParts.texts.map((segText, idx) => {
                  const hasInlineTracks = bodyParts.tracks.length > 0;
                  const isLast = idx === bodyParts.texts.length - 1;
                  const segClass = !hasInlineTracks
                    ? 'compose-canvas'
                    : isLast
                      ? 'compose-canvas is-segment is-last-segment'
                      : 'compose-canvas is-segment';
                  const placeholder = !hasInlineTracks
                    ? 'Write your story...'
                    : isLast
                      ? 'Continue writing...'
                      : '';
                  const inlineTrackId = bodyParts.tracks[idx];

                  return (
                    <React.Fragment key={`seg-${idx}`}>
                      <textarea
                        ref={(el) => {
                          segmentRefs.current[idx] = el;
                        }}
                        rows={1}
                        aria-label={hasInlineTracks ? `Story body section ${idx + 1}` : 'Story body'}
                        className={segClass}
                        value={segText}
                        placeholder={placeholder}
                        onFocus={() => setActiveSegmentIdx(idx)}
                        onChange={(e) => handleSegmentChange(idx, e)}
                        onKeyDown={(e) => handleSegmentKeyDown(idx, e)}
                        onSelect={() => syncSelectionState(idx)}
                        onKeyUp={() => syncSelectionState(idx)}
                        onMouseUp={() => syncSelectionState(idx)}
                        onBlur={() => setHasSelection(false)}
                        onPaste={(e) => handleSegmentPaste(idx, e)}
                        onDragOver={(e) => {
                          if (e.dataTransfer?.types?.includes('Files')) {
                            e.preventDefault();
                            setDraggingBody(true);
                          }
                        }}
                        onDragLeave={() => setDraggingBody(false)}
                        onDrop={(e) => handleSegmentDrop(idx, e)}
                      />

                      {inlineTrackId && (
                        <div className="compose-track-card is-inline">
                          <div className="compose-track-card-head">
                            <span className="compose-track-card-label">Inline track</span>
                            <div className="compose-track-card-actions">
                              <button
                                type="button"
                                className="compose-ghost-btn"
                                onClick={() => {
                                  setReplaceInlineIdx(idx);
                                  setActiveModal('track');
                                }}
                              >
                                Replace
                              </button>
                              <button
                                type="button"
                                className="compose-ghost-btn is-danger"
                                onClick={() => removeInlineTrack(idx)}
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                          <Player track={inlineTrackId} />
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}

                {/* / Slash Block Inserter reusing untouched ui/popover.tsx */}
                <Popover
                  open={slashOpen && filteredSlashItems.length > 0}
                  onClose={() => {
                    slashRangeRef.current = null;
                    setSlashOpen(false);
                    setSlashQuery('');
                  }}
                  anchorRef={slashAnchorRef}
                  placement="bottom"
                  align="start"
                  mobileSheet
                  sheetTitle="Insert block"
                  className="editorial-menu slash-menu"
                  role="listbox"
                  ariaLabel="Insert block"
                >
                  {filteredSlashItems.map((item, idx) => {
                    const Icon = item.Icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={idx === slashIndex}
                        className={`editorial-menu-item slash-menu-item ${idx === slashIndex ? 'is-selected' : ''}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => item.run()}
                      >
                        <Icon size={13} />
                        <span className="slash-menu-label">{item.label}</span>
                        <span className="slash-menu-hint">{item.hint}</span>
                      </button>
                    );
                  })}
                </Popover>
              </div>
            </div>
          ) : (
            <Preview
              title={title}
              description={description}
              tldr={tldr}
              body={body}
              cover={cover}
              coverAlt={coverAlt}
              track={track || null}
              tags={tags}
              faqs={faqs}
              authorName={user.nickname || 'Author'}
              readMins={readMins}
              liveUrl={liveUrl}
              canonical={canonical}
              onBackToCompose={() => setView('write')}
            />
          )}
        </div>

        {/* COLLAPSIBLE IN-FLOW 340px STORY INSPECTOR */}
        {inspectorOpen && (
          <aside className="compose-inspector" aria-label="Story settings">
            <div className="inspector-head">
              <button
                type="button"
                className="inspector-mobile-back"
                onClick={() => openInspector(false)}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span>Back to draft</span>
              </button>
              <span className="inspector-title">Story settings</span>
              <button
                type="button"
                className="compose-icon-btn inspector-desktop-close"
                aria-label="Close story settings"
                onClick={() => openInspector(false)}
              >
                <X size={14} />
              </button>
            </div>

            <div className="inspector-body">
              {/* 1. Slug & Featured */}
              <div className="inspector-field">
                <label className="inspector-label" htmlFor="details-slug">
                  URL slug
                </label>
                <div className="slug-prefix-box">
                  <span className="slug-prefix-text">/blog/</span>
                  <input
                    id="details-slug"
                    type="text"
                    className="slug-inline-input"
                    value={slug}
                    placeholder="story-slug"
                    onChange={(e) => {
                      setSlugEdited(true);
                      setSlug(slugify(e.target.value));
                    }}
                  />
                </div>
                <label className={`inspector-check ${featured ? 'active' : ''}`}>
                  <input
                    type="checkbox"
                    className="cyber-checkbox"
                    checked={featured}
                    onChange={(e) => setFeatured(e.target.checked)}
                  />
                  <span>Featured story</span>
                </label>
              </div>

              {/* 2. Topics */}
              <div className="inspector-field">
                <label className="inspector-label" htmlFor="details-topics">
                  <span>Topics</span>
                  <span className="inspector-meta">{tags.length}/8</span>
                </label>
                <div className="tag-chip-input-box">
                  {tags.map((tag) => (
                    <span key={tag} className="tag-chip-pill">
                      #{tag}
                      <button
                        type="button"
                        onClick={() => removeTag(tag)}
                        aria-label={`Remove topic ${tag}`}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                  {tags.length < 8 && (
                    <input
                      id="details-topics"
                      type="text"
                      className="tag-chip-field"
                      value={tagDraft}
                      placeholder={tags.length ? 'Add topic…' : 'Type a topic and press Enter…'}
                      onChange={(e) => setTagDraft(e.target.value)}
                      onCompositionEnd={imeGuard.onCompositionEnd}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ',') {
                          e.preventDefault();
                          if (imeGuard.isComposing(e)) return;
                          addTag(tagDraft);
                        } else if (e.key === 'Backspace' && !tagDraft && tags.length) {
                          removeTag(tags[tags.length - 1]);
                        }
                      }}
                      onBlur={() => {
                        if (tagDraft.trim()) addTag(tagDraft);
                      }}
                    />
                  )}
                </div>
                {tagSuggestions.length > 0 && (
                  <div className="tag-suggestions-row">
                    {tagSuggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className="tag-suggest-chip"
                        onClick={() => addTag(s)}
                      >
                        + {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Compact Cover + Inline Alt Text */}
              <div className="inspector-field">
                <span className="inspector-label">Cover image</span>
                {cover ? (
                  <div className="inspector-cover-row">
                    <img src={cover} alt={coverAlt || 'Story cover'} className="inspector-cover-thumb" />
                    <div className="inspector-cover-meta">
                      <input
                        id="inspector-cover-alt"
                        type="text"
                        aria-label="Cover alt text"
                        className="cyber-input-field inspector-alt-input"
                        value={coverAlt}
                        placeholder="Alt text..."
                        onChange={(e) => setCoverAlt(e.target.value)}
                      />
                      <div className="inspector-inline-actions">
                        <button
                          type="button"
                          className="compose-ghost-btn"
                          disabled={uploading === 'cover'}
                          onClick={() => coverInputRef.current?.click()}
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          className="compose-ghost-btn is-danger"
                          onClick={() => {
                            setCover(null);
                            setCoverAlt('');
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="inspector-upload-btn"
                    disabled={uploading === 'cover'}
                    onClick={() => coverInputRef.current?.click()}
                  >
                    <Upload size={13} aria-hidden="true" />
                    <span>{uploading === 'cover' ? 'Uploading…' : 'Upload cover image'}</span>
                  </button>
                )}
              </div>

              {/* 4. Header Track */}
              <div className="inspector-field">
                <span className="inspector-label">Header track</span>
                <div className="inspector-track-row">
                  <span className="inspector-track-name">
                    <Music size={13} aria-hidden="true" />
                    <span>{activeTrackTitle || 'None attached'}</span>
                  </span>
                  <div className="inspector-inline-actions">
                    <button
                      type="button"
                      className="compose-ghost-btn"
                      onClick={() => {
                        setReplaceInlineIdx(null);
                        setActiveModal('track');
                      }}
                    >
                      {track ? 'Change' : 'Choose'}
                    </button>
                    {track && (
                      <button
                        type="button"
                        className="compose-ghost-btn is-danger"
                        onClick={() => setTrack('')}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 5. Three 1-line hairline rows opening existing modals */}
              <div className="inspector-rows">
                <button
                  type="button"
                  className="inspector-row-btn"
                  onClick={() => setActiveModal('tldr')}
                >
                  <span className="inspector-row-left">
                    <FileText size={13} aria-hidden="true" />
                    <span>Key takeaways</span>
                  </span>
                  <span className={`inspector-row-right ${tldr.trim() ? 'is-set' : ''}`}>
                    <span>{tldr.trim() ? 'Added' : 'Optional'}</span>
                    <ChevronRight size={13} aria-hidden="true" />
                  </span>
                </button>

                <button
                  type="button"
                  className="inspector-row-btn"
                  onClick={() => setActiveModal('faq')}
                >
                  <span className="inspector-row-left">
                    <HelpCircle size={13} aria-hidden="true" />
                    <span>Q&amp;A / FAQ</span>
                  </span>
                  <span className={`inspector-row-right ${validFaqCount > 0 ? 'is-set' : ''}`}>
                    <span>{validFaqCount > 0 ? `${validFaqCount} pairs` : 'Add'}</span>
                    <ChevronRight size={13} aria-hidden="true" />
                  </span>
                </button>

                <button
                  type="button"
                  className="inspector-row-btn"
                  onClick={() => setActiveModal('seo')}
                >
                  <span className="inspector-row-left">
                    <Globe size={13} aria-hidden="true" />
                    <span>Canonical &amp; search</span>
                  </span>
                  <span className={`inspector-row-right ${canonical.trim() ? 'is-set' : ''}`}>
                    <span>{canonical.trim() ? 'Custom' : 'Default'}</span>
                    <ChevronRight size={13} aria-hidden="true" />
                  </span>
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* DESKTOP-ONLY BOTTOM SELECTION MICRO-BAR (ONLY WHEN TOP STRIP IS SCROLLED OUT OF VIEW) */}
      {showSelectionBar && (
        <div className="compose-selection-bar" role="toolbar" aria-label="Selection formatting">
          <button
            type="button"
            className="compose-tool-btn"
            aria-label="Bold"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertAtCursor('**', '**', 'bold text')}
          >
            <Bold size={14} />
          </button>
          <button
            type="button"
            className="compose-tool-btn"
            aria-label="Italic"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertAtCursor('*', '*', 'italic text')}
          >
            <Italic size={14} />
          </button>
          <button
            type="button"
            className="compose-tool-btn"
            aria-label="Inline code"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertAtCursor('`', '`', 'code')}
          >
            <Code size={14} />
          </button>
          <button
            type="button"
            className="compose-tool-btn"
            aria-label="Link"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertAtCursor('[', '](https://)', 'link label')}
          >
            <LinkIcon size={14} />
          </button>
          <button
            type="button"
            className="compose-tool-btn"
            aria-label="Heading 2"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertAtCursor('\n## ', '\n', 'Heading')}
          >
            <Heading2 size={14} />
          </button>
          <button
            type="button"
            className="compose-tool-btn"
            aria-label="Blockquote"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertAtCursor('\n> ', '\n', 'Quote')}
          >
            <Quote size={14} />
          </button>
        </div>
      )}

      {/* PARAMETER MODALS */}
      <CoverModal
        isOpen={activeModal === 'cover'}
        onClose={() => setActiveModal(null)}
        cover={cover}
        coverAlt={coverAlt}
        uploading={uploading === 'cover'}
        onCoverAlt={setCoverAlt}
        onPickFile={() => coverInputRef.current?.click()}
        onRemove={() => {
          setCover(null);
          setCoverAlt('');
          setActiveModal(null);
        }}
      />

      <TrackModal
        isOpen={activeModal === 'track'}
        onClose={() => {
          setActiveModal(null);
          setReplaceInlineIdx(null);
        }}
        tracks={tracks}
        selectedTrack={modalSelectedTrack}
        replaceInlineMode={replaceInlineIdx !== null}
        onSetHeaderTrack={(id) => {
          setTrack(id);
          onNotify('info', id ? 'Header track attached.' : 'Header track cleared.');
        }}
        onInsertInline={(id) => {
          insertInlineTrack(id);
        }}
      />

      <TldrModal
        isOpen={activeModal === 'tldr'}
        onClose={() => setActiveModal(null)}
        tldr={tldr}
        onChange={setTldr}
      />

      <FaqModal
        isOpen={activeModal === 'faq'}
        onClose={() => setActiveModal(null)}
        faqs={faqs}
        onChange={setFaqs}
      />

      <SeoModal
        isOpen={activeModal === 'seo'}
        onClose={() => setActiveModal(null)}
        title={title}
        description={description}
        liveUrl={liveUrl}
        canonical={canonical}
        onCanonical={setCanonical}
      />

      <ConfirmModal
        isOpen={activeModal === 'delete'}
        title="DELETE STORY"
        message="Permanently delete"
        targetName={post?.title}
        busy={deleting}
        onCancel={() => setActiveModal(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
};
