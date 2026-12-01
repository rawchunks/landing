import { defineMiddleware } from 'astro:middleware';

const LINK_HEADER =
  '</blog/llms.txt>; rel="llms-txt", </blog/llms-full.txt>; rel="llms-full-txt", </blog/rss.xml>; rel="alternate"; type="application/rss+xml"';

const NON_ARTICLE_PREFIXES = [
  '/blog/admin',
  '/blog/topic/',
  '/blog/author/',
  '/blog/og/',
  '/blog/brand/',
  '/blog/media/',
  '/blog/_astro/',
];

const SPECIAL_FILES = new Set([
  '/blog/llms.txt',
  '/blog/llms-full.txt',
  '/blog/rss.xml',
  '/blog/sitemap.xml',
  '/blog/search.json',
]);

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) {
    return next();
  }
  const { pathname } = context.url;
  const accept = context.request.headers.get('accept') || '';
  const wantsMarkdown = accept.includes('text/markdown') && !accept.includes('text/html');

  if (wantsMarkdown) {
    if (pathname === '/blog' || pathname === '/blog/') {
      return context.rewrite('/blog/llms.txt');
    }
    const isSpecial =
      pathname.endsWith('.md') ||
      SPECIAL_FILES.has(pathname) ||
      NON_ARTICLE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
    if (!isSpecial && pathname.startsWith('/blog/')) {
      const slug = pathname.slice('/blog/'.length).replace(/\/+$/, '');
      if (slug && !slug.includes('/')) {
        return context.rewrite(`/blog/${slug}.md`);
      }
    }
  }

  const response = await next();
  const headers = new Headers(response.headers);

  if (pathname === '/blog/admin' || pathname.startsWith('/blog/admin/')) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    headers.set('Cache-Control', 'no-store');
  } else if (pathname.endsWith('.md')) {
    headers.set('X-Robots-Tag', 'noindex, follow');
    headers.set('Vary', 'Accept');
    headers.set('CDN-Cache-Control', 'public, s-maxage=15, stale-while-revalidate=3600');
  } else if (pathname.startsWith('/blog/og/')) {
    headers.set('CDN-Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400');
  } else if (!pathname.startsWith('/blog/_astro/') && !pathname.startsWith('/blog/brand/')) {
    headers.set('Vary', 'Accept');
    headers.set('Link', LINK_HEADER);
    headers.set('CDN-Cache-Control', 'public, s-maxage=15, stale-while-revalidate=3600');
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
