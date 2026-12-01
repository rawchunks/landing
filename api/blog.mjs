import { handler } from '../blog/dist/server/entry.mjs';

export default function blogHandler(req, res) {
  const url = new URL(req.url || '/blog', 'https://www.rawchunks.space');
  const rewrittenPath = url.searchParams.get('__p');
  if (rewrittenPath !== null) {
    url.searchParams.delete('__p');
    const clean = rewrittenPath.replace(/^\/+/, '');
    const nextPath = clean ? `/blog/${clean}` : '/blog';
    const qs = url.searchParams.toString();
    req.url = qs ? `${nextPath}?${qs}` : nextPath;
  } else if (!url.pathname.startsWith('/blog')) {
    req.url = '/blog';
  }
  return handler(req, res);
}
