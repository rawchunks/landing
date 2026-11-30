export const SITE = {
  name: 'RAWCHUNKS',
  title: 'Rawchunks Blog',
  description:
    'Notes on multitrack creation, stem craft, licensing, and open music engineering from Rawchunks.',
  manifesto: 'CREATE AT YOUR OWN CONDITIONS.',
  origin: 'https://www.rawchunks.space',
  base: '/blog',
  url: 'https://www.rawchunks.space/blog',
  app: 'https://app.rawchunks.space',
  docs: 'https://docs.rawchunks.space',
  api: 'https://api.rawchunks.space',
  github: 'https://github.com/rawchunks',
  locale: 'en_US',
} as const;

export function href(path = ''): string {
  const clean = path.replace(/^\/+/, '');
  return clean ? `${SITE.base}/${clean}` : SITE.base;
}

export function absolute(path = ''): string {
  return `${SITE.origin}${href(path)}`;
}
