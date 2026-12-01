import type { APIRoute } from 'astro';
import { SITE, absolute } from '../lib/site';
import { authors, list, topics } from '../lib/posts';

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export const GET: APIRoute = async () => {
  const posts = await list();
  const allTopics = topics(posts);
  const allAuthors = authors(posts);
  const latestMod = posts[0]
    ? (posts[0].updated ?? posts[0].published).toISOString()
    : new Date().toISOString();

  const entries: Array<{ loc: string; lastmod?: string }> = [
    { loc: SITE.url, lastmod: latestMod },
    ...posts.map((p) => ({
      loc: p.canonical ?? absolute(p.slug),
      lastmod: (p.updated ?? p.published).toISOString(),
    })),
    ...allTopics.map((t) => ({ loc: absolute(`topic/${t.slug}`) })),
    ...allAuthors.map((a) => ({ loc: absolute(`author/${encodeURIComponent(a.handle)}`) })),
  ];

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map((entry) =>
      `  <url><loc>${escapeXml(entry.loc)}</loc>${entry.lastmod ? `<lastmod>${entry.lastmod}</lastmod>` : ''}</url>`,
    ),
    '</urlset>',
  ].join('\n');

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
