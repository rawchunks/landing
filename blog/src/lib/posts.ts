import { getCollection } from 'astro:content';
import { SITE } from './site';
import { slugify } from './render';

export { slugify };

export interface Social {
  platform: string;
  handle: string;
  url: string;
  verified?: boolean;
}

export interface Author {
  address: string;
  handle: string;
  name: string;
  avatar: string | null;
  bio: string | null;
  banner: string | null;
  socials: Social[];
  url: string;
}

export interface Faq {
  q: string;
  a: string;
}

export interface Story {
  id: string;
  slug: string;
  title: string;
  description: string;
  tldr: string;
  body: string;
  cover: string | null;
  coverAlt: string | null;
  tags: string[];
  featured: boolean;
  track: string | null;
  faqs: Faq[];
  canonical: string | null;
  published: Date;
  updated?: Date;
  readingMinutes: number;
  author: Author;
  source: 'db' | 'mdx';
}

export interface Topic {
  slug: string;
  label: string;
  count: number;
}

export interface AuthorCount extends Author {
  postCount: number;
}

interface ApiPost {
  id: string;
  slug: string;
  title: string;
  description: string;
  tldr?: string;
  body?: string;
  cover?: string | null;
  coverAlt?: string | null;
  tags?: string[];
  featured?: boolean;
  track?: string | null;
  faqs?: Faq[];
  canonical?: string | null;
  readingMinutes?: number;
  authorAddress?: string;
  author?: Partial<Author>;
  publishedAt?: string | null;
  updatedAt?: string;
  createdAt?: string;
}

const CACHE_TTL_MS = 5_000;
let cachedDb: { expiresAt: number; stories: Story[] } | null = null;

export function reading(body = ''): number {
  const words = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 220));
}

export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function normalizeAuthor(raw?: Partial<Author>, fallbackAddr = ''): Author {
  const name = raw?.name?.trim() || 'Rawchunks';
  const handle = raw?.handle?.trim() || slugify(name) || fallbackAddr || 'rawchunks';
  return {
    address: raw?.address || fallbackAddr,
    handle,
    name,
    avatar: raw?.avatar ?? null,
    bio: raw?.bio ?? null,
    banner: raw?.banner ?? null,
    socials: Array.isArray(raw?.socials) ? raw.socials : [],
    url: raw?.url || `${SITE.app}/${encodeURIComponent(handle)}`,
  };
}

function fromApi(item: ApiPost): Story {
  const published = new Date(item.publishedAt || item.createdAt || Date.now());
  const updatedDate = item.updatedAt ? new Date(item.updatedAt) : undefined;
  const updated =
    updatedDate && updatedDate.getTime() - published.getTime() > 60_000 ? updatedDate : undefined;
  const body = item.body || '';
  return {
    id: item.id || item.slug,
    slug: item.slug,
    title: item.title,
    description: item.description,
    tldr: item.tldr || '',
    body,
    cover: item.cover ?? null,
    coverAlt: item.coverAlt ?? null,
    tags: Array.isArray(item.tags) ? item.tags.filter(Boolean) : [],
    featured: Boolean(item.featured),
    track: item.track ?? null,
    faqs: Array.isArray(item.faqs) ? item.faqs : [],
    canonical: item.canonical ?? null,
    published,
    updated,
    readingMinutes: item.readingMinutes || reading(body),
    author: normalizeAuthor(item.author, item.authorAddress),
    source: 'db',
  };
}

async function fetchDbPosts(): Promise<Story[]> {
  if (cachedDb && cachedDb.expiresAt > Date.now()) {
    return cachedDb.stories;
  }
  const base = (process.env.PUBLIC_API_URL || SITE.api).replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/api/blog/posts`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return cachedDb?.stories ?? [];
    const data = (await res.json()) as { posts?: ApiPost[] };
    const stories = Array.isArray(data?.posts) ? data.posts.map(fromApi) : [];
    cachedDb = { expiresAt: Date.now() + CACHE_TTL_MS, stories };
    return stories;
  } catch {
    return cachedDb?.stories ?? [];
  }
}

async function loadMdxPosts(): Promise<Story[]> {
  try {
    const entries = await getCollection('posts', ({ data }) => !data.draft);
    return entries.map((entry) => {
      const handle = entry.data.author.handle || slugify(entry.data.author.name);
      const body = entry.body ?? '';
      return {
        id: entry.id,
        slug: entry.id,
        title: entry.data.title,
        description: entry.data.description,
        tldr: entry.data.tldr ?? '',
        body,
        cover: entry.data.cover ?? null,
        coverAlt: entry.data.coverAlt ?? null,
        tags: entry.data.tags,
        featured: Boolean(entry.data.featured),
        track: entry.data.track ?? null,
        faqs: entry.data.faqs ?? [],
        canonical: entry.data.canonical ?? null,
        published: entry.data.published,
        updated: entry.data.updated,
        readingMinutes: reading(body),
        author: {
          address: '',
          handle,
          name: entry.data.author.name,
          avatar: entry.data.author.avatar ?? null,
          bio: entry.data.author.bio ?? null,
          banner: null,
          socials: [],
          url: entry.data.author.url || `${SITE.app}/${encodeURIComponent(handle)}`,
        },
        source: 'mdx',
      };
    });
  } catch {
    return [];
  }
}

export async function list(): Promise<Story[]> {
  const [dbPosts, mdxPosts] = await Promise.all([fetchDbPosts(), loadMdxPosts()]);
  const merged = new Map<string, Story>();
  for (const post of mdxPosts) merged.set(post.slug, post);
  for (const post of dbPosts) merged.set(post.slug, post);
  return [...merged.values()].sort((a, b) => b.published.getTime() - a.published.getTime());
}

export async function findBySlug(slug: string): Promise<Story | null> {
  const clean = slugify(slug);
  if (!clean) return null;
  const all = await list();
  const match = all.find((item) => item.slug === clean);
  if (match) return match;

  const base = (process.env.PUBLIC_API_URL || SITE.api).replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/api/blog/posts/${encodeURIComponent(clean)}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const item = (await res.json()) as ApiPost;
    return item?.slug ? fromApi(item) : null;
  } catch {
    return null;
  }
}

export async function findAuthor(handle: string): Promise<{ author: Author; posts: Story[] } | null> {
  const clean = slugify(handle);
  const all = await list();
  const localPosts = all.filter(
    (p) =>
      p.author.handle.toLowerCase() === clean ||
      p.author.handle.toLowerCase() === handle.trim().toLowerCase() ||
      p.author.address.toLowerCase() === handle.trim().toLowerCase(),
  );

  const base = (process.env.PUBLIC_API_URL || SITE.api).replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/api/blog/authors/${encodeURIComponent(handle.trim())}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const data = (await res.json()) as { author?: Partial<Author>; posts?: ApiPost[] };
      if (data?.author) {
        const merged = new Map<string, Story>();
        for (const p of localPosts) merged.set(p.slug, p);
        for (const p of Array.isArray(data.posts) ? data.posts.map(fromApi) : []) merged.set(p.slug, p);
        return {
          author: normalizeAuthor(data.author),
          posts: [...merged.values()].sort((a, b) => b.published.getTime() - a.published.getTime()),
        };
      }
    }
  } catch { /* fall through to local */ }

  if (localPosts.length > 0) {
    return { author: localPosts[0].author, posts: localPosts };
  }
  return null;
}

export function topics(posts: Story[]): Topic[] {
  const map = new Map<string, Topic>();
  for (const post of posts) {
    for (const tag of post.tags) {
      const key = slugify(tag);
      if (!key) continue;
      const existing = map.get(key);
      if (existing) existing.count += 1;
      else map.set(key, { slug: key, label: tag, count: 1 });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function authors(posts: Story[]): AuthorCount[] {
  const map = new Map<string, AuthorCount>();
  for (const post of posts) {
    const key = post.author.handle.toLowerCase();
    const existing = map.get(key);
    if (existing) existing.postCount += 1;
    else map.set(key, { ...post.author, postCount: 1 });
  }
  return [...map.values()].sort((a, b) => b.postCount - a.postCount || a.name.localeCompare(b.name));
}

export function related(current: Story, posts: Story[], limit = 3): Story[] {
  const currentTags = new Set(current.tags.map(slugify));
  return posts
    .filter((item) => item.slug !== current.slug)
    .map((item) => {
      const sharedTags = item.tags.filter((t) => currentTags.has(slugify(t))).length;
      const sameAuthor = item.author.handle === current.author.handle ? 1 : 0;
      return { item, score: sharedTags * 3 + sameAuthor };
    })
    .sort((a, b) => b.score - a.score || b.item.published.getTime() - a.item.published.getTime())
    .slice(0, limit)
    .map((entry) => entry.item);
}

export function neighbors(current: Story, posts: Story[]): { newer: Story | null; older: Story | null } {
  const idx = posts.findIndex((p) => p.slug === current.slug);
  if (idx === -1) return { newer: null, older: null };
  return {
    newer: idx > 0 ? posts[idx - 1] : null,
    older: idx < posts.length - 1 ? posts[idx + 1] : null,
  };
}
