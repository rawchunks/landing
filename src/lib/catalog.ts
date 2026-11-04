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
  tags: string[];
  duration: number;
  plays: number;
  likes: number;
  licensePrice: number;
  licenses: number;
  stems: SeparatedStem[];
  extractSeconds: number;
}

export interface Catalog {
  totalPublished: number;
  tracks: Track[];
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

export async function fetchCatalog(signal?: AbortSignal): Promise<Catalog> {
  const res = await fetch(`${API_URL}/api/showcase`, { signal });
  if (!res.ok) throw new Error(`Catalog unavailable (${res.status})`);
  const data = (await res.json()) as Catalog;
  if (!data || !Array.isArray(data.tracks)) throw new Error('Invalid catalog payload');
  return data;
}
