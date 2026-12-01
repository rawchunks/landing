import type { APIRoute } from 'astro';
import { findBySlug } from '../lib/posts';
import { serialize } from '../lib/markdown';

export const GET: APIRoute = async ({ params }) => {
  const slug = (params.slug || '').trim();
  const post = await findBySlug(slug);
  if (!post) {
    return new Response('# Not Found\n', {
      status: 404,
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
    });
  }
  return new Response(serialize(post), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'X-Robots-Tag': 'noindex, follow',
    },
  });
};
