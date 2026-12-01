import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { SITE, absolute } from '../lib/site';
import { list } from '../lib/posts';

export const GET: APIRoute = async () => {
  const posts = await list();
  return rss({
    title: SITE.title,
    description: SITE.description,
    site: SITE.origin,
    items: posts.map((post) => ({
      title: post.title,
      description: post.description,
      pubDate: post.published,
      link: post.canonical ?? absolute(post.slug),
      categories: post.tags,
      author: post.author.name,
    })),
    customData: '<language>en-us</language>',
  });
};
