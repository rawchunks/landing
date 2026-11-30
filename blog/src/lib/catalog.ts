import { SITE } from './site';

export interface Track {
  id: string;
  title: string;
  creator: string;
  creatorHandle: string | null;
  cover: string | null;
  tags: string[];
  duration: number;
  plays: number;
  likes: number;
  licensePrice: number;
  licenses: number;
  extractSeconds: number;
  peaks?: number[];
  snippetUrl?: string;
  songUrl?: string;
  embedUrl?: string;
}

export interface Catalog {
  totalPublished: number;
  tracks: Track[];
}

interface SnippetCard {
  id: string;
  title: string;
  creator: string;
  creatorHandle: string | null;
  cover: string | null;
  tags: string[];
  duration: number;
  plays: number;
  likes: number;
  snippet: {
    url: string;
    duration: number;
    peaks: number[];
    source?: string;
  };
  songUrl: string;
  embedUrl: string;
}

interface SongItem {
  id: string;
  title: string;
  creator: string;
  image?: string | null;
  tags?: string[];
  duration?: number | null;
  plays?: number;
  likes?: number;
  license_price?: number;
  licenses?: number;
  snippet?: {
    url?: string;
    duration?: number;
    peaks?: number[];
  } | null;
}

function toSlug(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim().replace(/^@+/, '').trim();
  if (!trimmed) return '';
  const hyphenated = trimmed
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return hyphenated ? encodeURIComponent(hyphenated) : '';
}

export function audioUrl(id: string): string {
  return `${SITE.api}/api/snippets/${encodeURIComponent(id)}/audio`;
}

export function marketUrl(track: Pick<Track, 'creator' | 'creatorHandle' | 'title'> & { songUrl?: string }): string {
  if (track.songUrl) return track.songUrl;
  const creatorSlug = toSlug(track.creatorHandle || track.creator);
  const titleSlug = toSlug(track.title);
  if (creatorSlug && titleSlug) return `${SITE.app}/${creatorSlug}/${titleSlug}`;
  return `${SITE.app}/market`;
}

export function creatorLabel(track: Pick<Track, 'creator' | 'creatorHandle'>): string {
  if (track.creatorHandle) return `@${track.creatorHandle}`;
  if (!track.creator) return 'creator';
  return track.creator.startsWith('0x')
    ? `${track.creator.slice(0, 6)}…${track.creator.slice(-4)}`
    : `${track.creator.slice(0, 4)}…${track.creator.slice(-4)}`;
}

export async function fetchTrack(id: string, signal?: AbortSignal): Promise<Track | null> {
  const res = await fetch(`${SITE.api}/api/snippets/${encodeURIComponent(id)}`, { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Track preview unavailable (${res.status})`);
  const card = (await res.json()) as SnippetCard;
  if (!card?.id || !card.snippet?.url) throw new Error('Invalid preview payload');
  return {
    id: card.id,
    title: card.title,
    creator: card.creator,
    creatorHandle: card.creatorHandle ?? null,
    cover: card.cover ?? null,
    tags: Array.isArray(card.tags) ? card.tags : [],
    duration: Number(card.duration) || 0,
    plays: Number(card.plays) || 0,
    likes: Number(card.likes) || 0,
    licensePrice: 0,
    licenses: 0,
    extractSeconds: Math.round(Number(card.snippet.duration) || 18),
    peaks: Array.isArray(card.snippet.peaks) ? card.snippet.peaks : undefined,
    snippetUrl: card.snippet.source
      ? `${SITE.api}/api/snippets/${encodeURIComponent(card.id)}/${encodeURIComponent(card.snippet.source)}.mp3`
      : audioUrl(card.id),
    songUrl: card.songUrl,
    embedUrl: card.embedUrl,
  };
}

export async function searchTracks(query: string, signal?: AbortSignal): Promise<Track[]> {
  const params = new URLSearchParams({
    paginated: 'true',
    limit: '20',
    sort: 'popular',
  });
  const trimmed = query.trim();
  if (trimmed) params.set('search', trimmed);

  const res = await fetch(`${SITE.api}/api/songs?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(`Track search unavailable (${res.status})`);
  const data = (await res.json()) as { items?: SongItem[] } | SongItem[];
  const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
  return items.map((song) => ({
    id: song.id,
    title: song.title || 'Untitled',
    creator: song.creator || '',
    creatorHandle: null,
    cover: song.image ?? null,
    tags: Array.isArray(song.tags) ? song.tags : [],
    duration: Number(song.duration) || 0,
    plays: Number(song.plays) || 0,
    likes: Number(song.likes) || 0,
    licensePrice: Number(song.license_price) || 0,
    licenses: Number(song.licenses) || 0,
    extractSeconds: Math.round(Number(song.snippet?.duration) || 18),
    peaks: Array.isArray(song.snippet?.peaks) ? song.snippet.peaks : undefined,
    snippetUrl: song.snippet?.url,
  }));
}
