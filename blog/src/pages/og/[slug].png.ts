import type { APIRoute } from 'astro';
import { SITE, absolute } from '../../lib/site';
import { findBySlug } from '../../lib/posts';
import { renderOg } from '../../lib/og';

export const GET: APIRoute = async ({ params }) => {
  const slug = (params.slug || '').trim();
  const post = await findBySlug(slug);
  const png = await renderOg(
    post
      ? {
          eyebrow: (post.tags[0] || 'BLOG').toUpperCase(),
          title: post.title,
          description: post.description,
          url: post.canonical ?? absolute(post.slug),
        }
      : {
          eyebrow: 'BLOG',
          title: SITE.title,
          description: SITE.description,
          url: SITE.url,
        },
  );
  return new Response(new Uint8Array(png), {
    headers: { 'Content-Type': 'image/png' },
  });
};
