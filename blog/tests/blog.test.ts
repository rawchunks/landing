import { describe, expect, it } from 'vitest';
import { cleanBody, llmsFull, llmsIndex, serialize } from '../src/lib/markdown';
import { renderOg } from '../src/lib/og';
import { renderMarkdown } from '../src/lib/render';
import { authorGraph, indexGraph, postGraph, topicGraph } from '../src/lib/schema';
import { SITE, absolute, href } from '../src/lib/site';
import type { Story } from '../src/lib/posts';

const samplePost: Story = {
  id: 'pst-1',
  slug: 'multitrack-stem-loops',
  title: 'Sculpting Multitrack Stems Without Leaving the Browser',
  description: 'A technical walkthrough of stem separation, bar-accurate region editing, and clean export.',
  tldr: 'Split a mix into drums, bass, vocals, and other stems, edit regions non-destructively, and export at full quality.',
  body: `import Player from '../components/embed.astro';

<Player track="sng-123" />

## Separating Stems

<Callout label="Tip" tone="cyan">
Keep vocal takes isolated before applying saturation.
</Callout>

| Stem | Peak | Export |
| --- | --- | --- |
| Vocals | -1.2 dB | WAV |
| Drums | -0.8 dB | WAV |
`,
  cover: null,
  coverAlt: null,
  tags: ['Stems', 'Production'],
  featured: true,
  track: 'sng-123',
  faqs: [
    {
      q: 'Can stems be edited individually?',
      a: 'Yes, each separated stem sits on its own lane with independent volume, pan, mute, and solo controls.',
    },
  ],
  canonical: null,
  published: new Date('2026-11-29T10:00:00.000Z'),
  readingMinutes: 3,
  author: {
    address: '0xfafe4721cd793c6acc377ea9596e0a940fd9173c',
    handle: 'jabyl',
    name: 'jabyl',
    avatar: null,
    bio: 'Reality - is yet to be invented.',
    banner: null,
    socials: [],
    url: 'https://app.rawchunks.space/jabyl',
  },
  source: 'db',
};

describe('blog routes, Markdown renderer, JSON-LD, and OG cards', () => {
  it('builds clean /blog paths and canonical URLs', () => {
    expect(href()).toBe('/blog');
    expect(href('multitrack-stem-loops')).toBe('/blog/multitrack-stem-loops');
    expect(absolute('topic/stems')).toBe('https://www.rawchunks.space/blog/topic/stems');
  });

  it('renders Markdown to semantic HTML and ordered inline player blocks for Player tags, iframes, and embed URLs', () => {
    const out = renderMarkdown(samplePost.body);
    expect(out.headings).toEqual([{ depth: 2, slug: 'separating-stems', text: 'Separating Stems' }]);
    expect(out.tracks).toEqual(['sng-123']);
    expect(out.blocks[0]).toEqual({ kind: 'track', track: 'sng-123' });
    expect(out.blocks[1]?.kind).toBe('html');
    expect(out.html).toContain('<h2 id="separating-stems">Separating Stems</h2>');
    expect(out.html).toContain('data-label="Stem"');
    expect(out.html).toContain('class="callout callout-cyan"');
    expect(out.html).not.toContain('import Player');

    const mixed = renderMarkdown([
      'Intro paragraph.',
      '',
      '<iframe src="https://app.rawchunks.space/embed/sng-abc-1" width="100%" height="152" frameborder="0"></iframe>',
      '',
      'Middle paragraph.',
      '',
      'https://app.rawchunks.space/embed/sng-def-2',
      '',
      'Outro paragraph.',
    ].join('\n'));
    expect(mixed.tracks).toEqual(['sng-abc-1', 'sng-def-2']);
    expect(mixed.blocks.map((b) => b.kind)).toEqual(['html', 'track', 'html', 'track', 'html']);
    expect(mixed.blocks[1]).toEqual({ kind: 'track', track: 'sng-abc-1' });
    expect(mixed.blocks[3]).toEqual({ kind: 'track', track: 'sng-def-2' });
  });

  it('serializes clean plain Markdown and llms indexes without raw JSX directives', () => {
    const cleaned = cleanBody(samplePost.body);
    expect(cleaned).not.toContain('<Player');
    expect(cleaned).not.toContain('<Callout');
    expect(cleaned).toContain('Interactive audio showcase:');

    const md = serialize(samplePost);
    expect(md).toContain('# Sculpting Multitrack Stems Without Leaving the Browser');
    expect(md).toContain('## Frequently Asked Questions');
    expect(llmsIndex([samplePost])).toContain('https://www.rawchunks.space/blog/multitrack-stem-loops.md');
    expect(llmsFull([samplePost])).toContain('Full Archive');
  });

  it('emits valid Schema.org JSON-LD graphs for index, topic, author, and post pages', () => {
    const idx = indexGraph([samplePost])['@graph'] as Record<string, unknown>[];
    expect(idx.some((n) => n['@type'] === 'Blog')).toBe(true);

    const topic = topicGraph('Stems', 'stems', [samplePost])['@graph'] as Record<string, unknown>[];
    expect(topic.some((n) => n['@type'] === 'CollectionPage')).toBe(true);

    const auth = authorGraph(samplePost.author, [samplePost])['@graph'] as Record<string, unknown>[];
    expect(auth.some((n) => n['@type'] === 'ProfilePage')).toBe(true);

    const article = postGraph(
      samplePost,
      absolute(samplePost.slug),
      absolute(`og/${samplePost.slug}.png`),
    )['@graph'] as Record<string, unknown>[];
    expect(article.some((n) => n['@type'] === 'BlogPosting')).toBe(true);
    expect(article.some((n) => n['@type'] === 'FAQPage')).toBe(true);
    expect(article.some((n) => n['@type'] === 'AudioObject')).toBe(true);
  });

  it('renders a valid 1200x630 PNG OG image via Satori + Resvg', async () => {
    const png = await renderOg({
      eyebrow: 'STEMS',
      title: samplePost.title,
      description: samplePost.description,
      url: SITE.url,
    });
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });
});
