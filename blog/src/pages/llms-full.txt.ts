import type { APIRoute } from 'astro';
import { list } from '../lib/posts';
import { llmsFull } from '../lib/markdown';

export const GET: APIRoute = async () => {
  const posts = await list();
  return new Response(llmsFull(posts), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
