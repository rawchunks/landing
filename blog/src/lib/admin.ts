import { readStoredSessionToken, writeStoredSessionToken } from './auth';
import { SITE } from './site';

export interface SocialRecord {
  platform:
    | 'x'
    | 'instagram'
    | 'tiktok'
    | 'farcaster'
    | 'spotify'
    | 'soundcloud'
    | 'youtube'
    | 'discord'
    | 'telegram'
    | 'github'
    | 'twitch'
    | 'google'
    | 'apple';
  handle: string;
  url: string;
  verified?: boolean;
  providerId?: string;
}

export interface User {
  evmAddress: string;
  svmAddress: string;
  nickname?: string | null;
  avatar?: string | null;
  bio?: string | null;
  banner?: string | null;
  socials?: SocialRecord[];
  isAdmin?: boolean;
  isWriter?: boolean;
}

export interface Faq {
  q: string;
  a: string;
}

export interface AdminPost {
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
  status: 'draft' | 'published';
  readingMinutes: number;
  authorAddress: string;
  author: {
    address: string;
    handle: string;
    name: string;
    avatar: string | null;
    bio: string | null;
    banner: string | null;
    socials: SocialRecord[];
    url: string;
  };
  publishedAt: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface PostPayload {
  slug?: string;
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
  status?: 'draft' | 'published';
}

function authHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  const token = readStoredSessionToken();
  if (token && !headers.has('authorization')) {
    headers.set('authorization', `Bearer ${token}`);
  }
  return headers;
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${SITE.api}${path}`, {
    credentials: 'include',
    ...init,
    headers: authHeaders(init.headers),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & { status?: number; payload?: unknown };
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export const adminApi = {
  async me(): Promise<{
    authenticated: boolean;
    authorized: boolean;
    user?: User;
    token?: string;
    thirdwebClientId?: string;
  }> {
    const res = await fetch(`${SITE.api}/api/blog/admin/me`, {
      credentials: 'include',
      headers: authHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (typeof data.token === 'string') {
      writeStoredSessionToken(data.token);
    }
    return {
      authenticated: Boolean(data.authenticated),
      authorized: Boolean(data.authorized),
      user: data.user,
      token: data.token,
      thirdwebClientId: typeof data.thirdwebClientId === 'string' ? data.thirdwebClientId : '',
    };
  },

  listPosts(): Promise<{ posts: AdminPost[] }> {
    return req('/api/blog/admin/posts');
  },

  createPost(payload: PostPayload): Promise<AdminPost> {
    return req('/api/blog/admin/posts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  updatePost(id: string, payload: Partial<PostPayload>): Promise<AdminPost> {
    return req(`/api/blog/admin/posts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  deletePost(id: string): Promise<{ ok: boolean; id: string }> {
    return req(`/api/blog/admin/posts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async uploadMedia(file: File): Promise<string> {
    const form = new FormData();
    form.append('file', file);
    const data = await req<{ url?: string; imageUrl?: string }>('/api/blog/admin/media', {
      method: 'POST',
      body: form,
    });
    const url = data.url || data.imageUrl;
    if (!url) throw new Error('Image upload returned no URL');
    return url;
  },

  updateProfile(payload: {
    nickname?: string | null;
    avatar?: string | null;
    bio?: string | null;
    banner?: string | null;
    socials?: SocialRecord[];
  }): Promise<User> {
    return req('/api/blog/admin/profile', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  listRoles(q?: string): Promise<{ members: User[] }> {
    const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
    return req(`/api/blog/admin/roles${qs}`);
  },

  updateRole(identifier: string, roles: { isAdmin?: boolean; isWriter?: boolean }): Promise<User> {
    return req('/api/blog/admin/roles', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier, ...roles }),
    });
  },
};
