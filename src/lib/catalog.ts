import { BRANDING } from './theme';

export const API_URL = 'https://api.rawchunks.space';

export type SeparatedStem = 'vocals' | 'drums' | 'bass' | 'other';
export type StemEndpoint = 'master' | SeparatedStem;

export interface Track {
  id: string;
  title: string;
  creator: string;
  creatorHandle: string | null;
  cover: string | null;
  video: string | null;
  tags: string[];
  duration: number;
  plays: number;
  likes: number;
  licensePrice: number;
  licenses: number;
  streamPrice?: number;
  isRemix?: boolean;
  stems: SeparatedStem[];
  extractSeconds: number;
  snippetStart?: number;
}

export interface Catalog {
  totalPublished: number;
  tracks: Track[];
  marketTracks: Track[];
}

interface RawShowcase {
  totalPublished: number;
  tracks: Array<Omit<Track, 'video' | 'streamPrice' | 'isRemix'> & { video?: string | null }>;
}

interface FoldSong {
  id: string;
  title: string;
  creator: string;
  image?: string | null;
  video?: string | null;
  tags?: string[];
  duration?: number;
  plays?: number;
  likes?: number;
  license_price?: number;
  licenses?: number;
  stream_price?: number;
  is_remix?: boolean;
  snippet?: {
    start?: number;
    end?: number;
    duration?: number;
    image?: string | null;
  } | null;
}

interface RawFolds {
  popular?: { songs?: FoldSong[] };
  newReleases?: { songs?: FoldSong[] };
}

const LEAD_VIDEO_IDS: readonly string[] = [
  'sng-4803c94b-f77b-4781-9126-4ecc801e0c09', // Chasing the Antelope
  'sng-b91d208c-3013-4b64-adc5-5ba65585df52', // Steam & Ink
  'sng-0d3ac311-d907-473b-bdbb-057483c51a8e', // Ghost in the Machine
];

function cleanHttps(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.startsWith('https://') ? trimmed : null;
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

export function extractUrl(id: string, stem: StemEndpoint = 'master'): string {
  return `${API_URL}/api/showcase/${encodeURIComponent(id)}/audio?stem=${stem}`;
}

export function marketUrl(track: Pick<Track, 'creator' | 'creatorHandle' | 'title'>): string {
  const creatorSlug = toSlug(track.creatorHandle || track.creator);
  const titleSlug = toSlug(track.title);
  if (creatorSlug && titleSlug) return `${BRANDING.appUrl}/${creatorSlug}/${titleSlug}`;
  return `${BRANDING.appUrl}/market`;
}

export function shortAddress(raw: string): string {
  if (!raw) return 'creator';
  return raw.startsWith('0x') ? `${raw.slice(0, 6)}…${raw.slice(-4)}` : `${raw.slice(0, 4)}…${raw.slice(-4)}`;
}

export function creatorLabel(track: Pick<Track, 'creator' | 'creatorHandle'>): string {
  return track.creatorHandle ? `@${track.creatorHandle}` : shortAddress(track.creator);
}

async function fetchFolds(signal?: AbortSignal): Promise<RawFolds | null> {
  try {
    const res = await fetch(`${API_URL}/api/market/folds`, { signal });
    if (!res.ok) return null;
    return (await res.json()) as RawFolds;
  } catch {
    return null;
  }
}

export async function fetchCatalog(signal?: AbortSignal): Promise<Catalog> {
  const res = await fetch(`${API_URL}/api/showcase`, { signal });
  if (!res.ok) throw new Error(`Catalog unavailable (${res.status})`);
  const data = (await res.json()) as Catalog;
  if (!data || !Array.isArray(data.tracks)) throw new Error('Invalid catalog payload');
  return data;
}
