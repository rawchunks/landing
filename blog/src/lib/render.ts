import { Marked, type Tokens } from 'marked';

export interface Heading {
  depth: number;
  slug: string;
  text: string;
}

export type Block =
  | { kind: 'html'; html: string }
  | { kind: 'track'; track: string };

export interface Rendered {
  html: string;
  blocks: Block[];
  headings: Heading[];
  tracks: string[];
}

export function slugify(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(raw?: string | null): string {
  if (!raw) return '#';
  const trimmed = raw.trim();
  if (/^(https?:\/\/|\/|#)/i.test(trimmed)) return trimmed;
  return '#';
}

const EMBED_HOSTS = new Set([
  'app.rawchunks.space',
  'api.rawchunks.space',
  'www.rawchunks.space',
  'rawchunks.space',
  'localhost',
  '127.0.0.1',
]);

function unwrapAttr(tag: string, attr: string): string {
  const match = tag.match(new RegExp(`${attr}\\s*=\\s*(?:"([^"]+)"|'([^']+)')`, 'i'));
  return (match?.[1] || match?.[2] || '').trim();
}

function trackFromEmbedUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return null;
  if (!EMBED_HOSTS.has(parsed.hostname.toLowerCase())) return null;
  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
  if (segments[0]?.toLowerCase() !== 'embed') return null;
  if (segments.length === 2 && segments[1]) return segments[1];
  if (segments.length === 3 && segments[2]) return segments[2];
  return null;
}

export function extractTrackRef(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (/^<Player\b[^>]*\/?>$/i.test(trimmed)) {
    const track = unwrapAttr(trimmed, 'track');
    return track || null;
  }
  if (/^<iframe\b[^>]*>[\s\S]*<\/iframe>$/i.test(trimmed) || /^<iframe\b[^>]*\/>$/i.test(trimmed)) {
    const src = unwrapAttr(trimmed, 'src');
    return src ? trackFromEmbedUrl(src) : null;
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return trackFromEmbedUrl(trimmed);
  }
  return null;
}

type Segment = { kind: 'md'; lines: string[] } | { kind: 'track'; track: string };

function preprocessDirectives(source: string): { segments: Segment[]; tracks: string[] } {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const segments: Segment[] = [];
  const tracks: string[] = [];
  let current: string[] = [];
  let inFence = false;
  let calloutOpen: { label: string; tone: string; lines: string[] } | null = null;

  const flushMd = () => {
    if (current.length > 0) {
      segments.push({ kind: 'md', lines: current });
      current = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      if (calloutOpen) calloutOpen.lines.push(line);
      else current.push(line);
      continue;
    }
    if (inFence) {
      if (calloutOpen) calloutOpen.lines.push(line);
      else current.push(line);
      continue;
    }
    if (trimmed.startsWith('import ') && trimmed.includes(' from ')) {
      continue;
    }
    if (!calloutOpen) {
      const track = extractTrackRef(trimmed);
      if (track) {
        flushMd();
        tracks.push(track);
        segments.push({ kind: 'track', track });
        continue;
      }
    }
    if (/^<Callout\b/.test(trimmed)) {
      const label = unwrapAttr(trimmed, 'label') || 'Note';
      const tone = unwrapAttr(trimmed, 'tone') || 'green';
      if (trimmed.endsWith('</Callout>')) {
        const inner = trimmed.slice(trimmed.indexOf('>') + 1, trimmed.lastIndexOf('</Callout>')).trim();
        current.push(
          `<aside class="callout callout-${escapeHtml(tone)}"><p class="callout-label">${escapeHtml(label)}</p><p>${escapeHtml(inner)}</p></aside>`,
        );
      } else {
        calloutOpen = { label, tone, lines: [] };
      }
      continue;
    }
    if (calloutOpen) {
      if (trimmed === '</Callout>') {
        const body = calloutOpen.lines.join('\n').trim();
        current.push(
          `<aside class="callout callout-${escapeHtml(calloutOpen.tone)}"><p class="callout-label">${escapeHtml(calloutOpen.label)}</p><p>${escapeHtml(body)}</p></aside>`,
        );
        calloutOpen = null;
      } else {
        calloutOpen.lines.push(line);
      }
      continue;
    }
    current.push(line);
  }
  flushMd();

  return { segments, tracks };
}