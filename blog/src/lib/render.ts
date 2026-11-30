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