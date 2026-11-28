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
  const [showcaseRes, folds] = await Promise.all([
    fetch(`${API_URL}/api/showcase`, { signal }),
    fetchFolds(signal),
  ]);

  if (!showcaseRes.ok) throw new Error(`Catalog unavailable (${showcaseRes.status})`);
  const data = (await showcaseRes.json()) as RawShowcase;
  if (!data || !Array.isArray(data.tracks)) throw new Error('Invalid catalog payload');

  const foldList: FoldSong[] = [];
  const foldById = new Map<string, FoldSong>();
  if (folds) {
    const combined = [
      ...(Array.isArray(folds.popular?.songs) ? folds.popular.songs : []),
      ...(Array.isArray(folds.newReleases?.songs) ? folds.newReleases.songs : []),
    ];
    for (const song of combined) {
      if (!song?.id || foldById.has(song.id)) continue;
      foldById.set(song.id, song);
      foldList.push(song);
    }
  }

  const handleByCreator = new Map<string, string>();
  for (const raw of data.tracks) {
    if (raw.creator && raw.creatorHandle) {
      handleByCreator.set(raw.creator, raw.creatorHandle);
    }
  }

  const hydrated: Track[] = data.tracks.map((raw) => {
    const fold = foldById.get(raw.id);
    const video = cleanHttps(fold?.video) ?? cleanHttps(raw.video);
    const snippetStart =
      typeof raw.snippetStart === 'number' && Number.isFinite(raw.snippetStart)
        ? raw.snippetStart
        : typeof fold?.snippet?.start === 'number' && Number.isFinite(fold.snippet.start)
          ? fold.snippet.start
          : 0;
    const extractSeconds =
      typeof raw.extractSeconds === 'number' && raw.extractSeconds > 0
        ? raw.extractSeconds
        : typeof fold?.snippet?.duration === 'number' && fold.snippet.duration > 0
          ? fold.snippet.duration
          : 18;
    return {
      ...raw,
      cover: cleanHttps(raw.cover) ?? cleanHttps(fold?.image) ?? cleanHttps(fold?.snippet?.image),
      video,
      streamPrice: typeof fold?.stream_price === 'number' ? fold.stream_price : undefined,
      isRemix: typeof fold?.is_remix === 'boolean' ? fold.is_remix : undefined,
      extractSeconds,
      snippetStart,
    };
  });

  // Sort so tracks with ALL 4 separated stems AND a real published MP4 video come first
  const showcaseOrder = new Map<string, number>();
  hydrated.forEach((t, idx) => showcaseOrder.set(t.id, idx));

  const tracks = [...hydrated].sort((a, b) => {
    const aFull = a.stems.length === 4 && Boolean(a.video) ? 1 : 0;
    const bFull = b.stems.length === 4 && Boolean(b.video) ? 1 : 0;
    if (aFull !== bFull) return bFull - aFull;

    if (aFull === 1) {
      const aLead = LEAD_VIDEO_IDS.indexOf(a.id);
      const bLead = LEAD_VIDEO_IDS.indexOf(b.id);
      const aRank = aLead === -1 ? 99 : aLead;
      const bRank = bLead === -1 ? 99 : bLead;
      if (aRank !== bRank) return aRank - bRank;
      return b.plays - a.plays;
    }

    const aStems = a.stems.length === 4 ? 1 : 0;
    const bStems = b.stems.length === 4 ? 1 : 0;
    if (aStems !== bStems) return bStems - aStems;

    return (showcaseOrder.get(a.id) ?? 0) - (showcaseOrder.get(b.id) ?? 0);
  });

  const hydratedById = new Map<string, Track>();
  for (const t of tracks) hydratedById.set(t.id, t);

  const marketTracks: Track[] = [];
  if (foldList.length > 0) {
    for (const song of foldList) {
      if (!song.title) continue;
      const existing = hydratedById.get(song.id);
      if (existing) {
        marketTracks.push(existing);
        continue;
      }
      marketTracks.push({
        id: song.id,
        title: song.title,
        creator: song.creator || '',
        creatorHandle: handleByCreator.get(song.creator) ?? null,
        cover: cleanHttps(song.image) ?? cleanHttps(song.snippet?.image),
        video: cleanHttps(song.video),
        tags: Array.isArray(song.tags) ? song.tags : [],
        duration: typeof song.duration === 'number' ? song.duration : 0,
        plays: typeof song.plays === 'number' ? song.plays : 0,
        likes: typeof song.likes === 'number' ? song.likes : 0,
        licensePrice: typeof song.license_price === 'number' ? song.license_price : 0,
        licenses: typeof song.licenses === 'number' ? song.licenses : 0,
        streamPrice: typeof song.stream_price === 'number' ? song.stream_price : undefined,
        isRemix: typeof song.is_remix === 'boolean' ? song.is_remix : undefined,
        stems: [],
        extractSeconds:
          typeof song.snippet?.duration === 'number' && song.snippet.duration > 0
            ? song.snippet.duration
            : 18,
        snippetStart:
          typeof song.snippet?.start === 'number' && Number.isFinite(song.snippet.start)
            ? song.snippet.start
            : 0,
      });
    }
  } else {
    marketTracks.push(...tracks);
  }

  return {
    totalPublished: data.totalPublished,
    tracks,
    marketTracks,
  };
}
