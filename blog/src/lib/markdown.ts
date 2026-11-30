import { SITE, absolute } from './site';
import { extractTrackRef } from './render';
import type { Story } from './posts';

function unwrapAttr(tag: string, attr: string): string {
  const quoted = `${attr}="`;
  const start = tag.indexOf(quoted);
  if (start === -1) return '';
  const valueStart = start + quoted.length;
  const end = tag.indexOf('"', valueStart);
  return end === -1 ? '' : tag.slice(valueStart, end);
}

export function cleanBody(raw: string): string {
  const lines = raw.split('\n');
  const out: string[] = [];
  let inFence = false;
  let calloutLabel: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      out.push(line);
      continue;
    }

    if (inFence) {
      out.push(line);
      continue;
    }

    if (trimmed.startsWith('import ') && trimmed.includes(' from ')) {
      continue;
    }

    const track = extractTrackRef(trimmed);
    if (track) {
      out.push(
        `> Interactive audio showcase: ${SITE.api}/api/snippets/${encodeURIComponent(track)}/audio`,
      );
      out.push(`> Embeddable player: ${SITE.app}/embed/${encodeURIComponent(track)}`);
      continue;
    }

    if (trimmed.startsWith('<Callout')) {
      calloutLabel = unwrapAttr(trimmed, 'label') || 'Note';
      if (trimmed.endsWith('</Callout>')) {
        const openEnd = trimmed.indexOf('>');
        const inner = trimmed.slice(openEnd + 1, trimmed.lastIndexOf('</Callout>')).trim();
        out.push(`> **${calloutLabel}:** ${inner}`);
        calloutLabel = null;
      } else {
        out.push(`> **${calloutLabel}**`);
      }
      continue;
    }

    if (calloutLabel !== null) {
      if (trimmed === '</Callout>') {
        calloutLabel = null;
        continue;
      }
      out.push(trimmed ? `> ${line}` : '>');
      continue;
    }

    out.push(line);
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function serialize(post: Story): string {
  const canonical = post.canonical ?? absolute(post.slug);
  const published = post.published.toISOString().slice(0, 10);
  const updated = (post.updated ?? post.published).toISOString().slice(0, 10);
  const sections: string[] = [`# ${post.title}`, ''];

  if (post.tldr) {
    sections.push(`> ${post.tldr}`, '');
  }

  sections.push(
    `- **Canonical URL:** ${canonical}`,
    `- **Topics:** ${post.tags.join(', ')}`,
    `- **Author:** ${post.author.name} — ${absolute(`author/${encodeURIComponent(post.author.handle)}`)}`,
    `- **Published:** ${published}`,
    `- **Updated:** ${updated}`,
  );

  if (post.track) {
    sections.push(
      `- **Live Audio Showcase:** ${SITE.api}/api/snippets/${encodeURIComponent(post.track)}/audio`,
      `- **Embed Player:** ${SITE.app}/embed/${encodeURIComponent(post.track)}`,
    );
  }

  sections.push('', '---', '', cleanBody(post.body ?? ''));

  if (post.faqs && post.faqs.length > 0) {
    sections.push('', '## Frequently Asked Questions', '');
    for (const faq of post.faqs) {
      sections.push(`### ${faq.q}`, '', faq.a, '');
    }
  }

  return `${sections.join('\n').trim()}\n`;
}

export function llmsIndex(posts: Story[]): string {
  const lines: string[] = [
    `# ${SITE.title}`,
    '',
    `> ${SITE.description}`,
    '',
    '## Core Surfaces',
    `- [Website](${SITE.origin}): Rawchunks home and interactive product overview`,
    `- [Studio & Market App](${SITE.app}): Create, edit, separate stems, license, and remix`,
    `- [Documentation](${SITE.docs}): Workstation guides, HTTP API reference, and MCP server`,
    `- [Full Blog Corpus](${absolute('llms-full.txt')}): Complete plain-Markdown archive of all articles`,
    `- [RSS Feed](${absolute('rss.xml')}): Machine-readable publication feed`,
    '',
    '## Articles',
  ];

  if (posts.length === 0) {
    lines.push('- No published articles yet.');
  } else {
    for (const post of posts) {
      lines.push(`- [${post.title}](${absolute(`${post.slug}.md`)}): ${post.description}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

export function llmsFull(posts: Story[]): string {
  const header = [
    `# ${SITE.title} — Full Archive`,
    '',
    `> ${SITE.description}`,
    '',
    `Canonical index: ${SITE.url}`,
    '',
  ].join('\n');

  if (posts.length === 0) {
    return `${header}No published articles yet.\n`;
  }

  const body = posts.map((post) => serialize(post)).join('\n\n---\n\n');
  return `${header}\n---\n\n${body}`;
}
