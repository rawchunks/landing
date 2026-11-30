import type { APIRoute } from 'astro';
import { href } from '../lib/site';
import { list } from '../lib/posts';

export const GET: APIRoute = async () => {
  const posts = await list();
  const items = posts.map((post) => ({
    slug: post.slug,
    url: href(post.slug),
    title: post.title,
    description: post.description,
    tags: post.tags,
    author: post.author.name,
    date: post.published.toISOString(),
  }));
  return new Response(JSON.stringify({ items }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
