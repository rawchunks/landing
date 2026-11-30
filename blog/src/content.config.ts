import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/posts' }),
  schema: z
    .object({
      title: z.string().min(4).max(160),
      description: z.string().min(16).max(360),
      tldr: z.string().max(600).default(''),
      published: z.coerce.date(),
      updated: z.coerce.date().optional(),
      author: z.object({
        name: z.string().min(2),
        handle: z.string().optional(),
        avatar: z.string().optional(),
        bio: z.string().optional(),
        url: z.url().optional(),
      }),
      tags: z.array(z.string().min(1).max(40)).min(1).max(8),
      featured: z.boolean().default(false),
      cover: z.string().optional(),
      coverAlt: z.string().optional(),
      track: z.string().optional(),
      faqs: z
        .array(
          z.object({
            q: z.string().min(4),
            a: z.string().min(8),
          }),
        )
        .optional(),
      canonical: z.url().optional(),
      draft: z.boolean().default(false),
    }),
});

export const collections = { posts };
