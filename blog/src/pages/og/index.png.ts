import type { APIRoute } from 'astro';
import { SITE } from '../../lib/site';
import { renderOg } from '../../lib/og';

export const GET: APIRoute = async () => {
  const png = await renderOg({
    eyebrow: 'BLOG',
    title: SITE.title,
    description: SITE.description,
    url: SITE.url,
  });
  return new Response(new Uint8Array(png), {
    headers: { 'Content-Type': 'image/png' },
  });
};
