import type { APIRoute } from 'astro';
import { list } from '../lib/posts';
import { llmsIndex } from '../lib/markdown';

export const GET: APIRoute = async () => {
  const posts = await list();
  return new Response(llmsIndex(posts), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
