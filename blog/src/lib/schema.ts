import { SITE, absolute } from './site';
import type { Author, Story } from './posts';

export function organization(): Record<string, unknown> {
  return {
    '@type': 'Organization',
    '@id': `${SITE.origin}/#organization`,
    name: SITE.name,
    url: SITE.origin,
    logo: {
      '@type': 'ImageObject',
      url: absolute('brand/logo.png'),
    },
    sameAs: [SITE.github, SITE.docs, SITE.app],
  };
}

export function website(): Record<string, unknown> {
  return {
    '@type': 'WebSite',
    '@id': `${SITE.origin}/#website`,
    url: SITE.origin,
    name: SITE.name,
    publisher: { '@id': `${SITE.origin}/#organization` },
  };
}

function personNode(author: Author): Record<string, unknown> {
  return {
    '@type': 'Person',
    name: author.name,
    url: absolute(`author/${encodeURIComponent(author.handle)}`),
    ...(author.avatar ? { image: author.avatar } : {}),
    ...(author.bio ? { description: author.bio } : {}),
    sameAs: [author.url, ...author.socials.map((s) => s.url).filter((u) => /^https?:\/\//i.test(u))],
  };
}

export function indexGraph(posts: Story[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organization(),
      website(),
      {
        '@type': 'Blog',
        '@id': `${SITE.url}/#blog`,
        url: SITE.url,
        name: SITE.title,
        description: SITE.description,
        publisher: { '@id': `${SITE.origin}/#organization` },
        isPartOf: { '@id': `${SITE.origin}/#website` },
        blogPost: posts.slice(0, 20).map((post) => ({
          '@type': 'BlogPosting',
          headline: post.title,
          description: post.description,
          url: post.canonical ?? absolute(post.slug),
          datePublished: post.published.toISOString(),
          dateModified: (post.updated ?? post.published).toISOString(),
          author: personNode(post.author),
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: SITE.origin },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE.url },
        ],
      },
    ],
  };
}

export function topicGraph(label: string, slug: string, posts: Story[]): Record<string, unknown> {
  const url = absolute(`topic/${slug}`);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organization(),
      website(),
      {
        '@type': 'CollectionPage',
        '@id': `${url}#collection`,
        url,
        name: `${label} — ${SITE.title}`,
        description: `Stories tagged ${label} on ${SITE.title}.`,
        isPartOf: { '@id': `${SITE.url}/#blog` },
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: posts.length,
          itemListElement: posts.slice(0, 20).map((p, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            url: p.canonical ?? absolute(p.slug),
            name: p.title,
          })),
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: SITE.origin },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE.url },
          { '@type': 'ListItem', position: 3, name: label, item: url },
        ],
      },
    ],
  };
}

export function authorGraph(author: Author, posts: Story[]): Record<string, unknown> {
  const url = absolute(`author/${encodeURIComponent(author.handle)}`);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organization(),
      website(),
      {
        '@type': 'ProfilePage',
        '@id': `${url}#profile`,
        url,
        name: `${author.name} — ${SITE.title}`,
        mainEntity: personNode(author),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: SITE.origin },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE.url },
          { '@type': 'ListItem', position: 3, name: author.name, item: url },
        ],
      },
      ...posts.slice(0, 10).map((p) => ({
        '@type': 'BlogPosting',
        headline: p.title,
        url: p.canonical ?? absolute(p.slug),
        datePublished: p.published.toISOString(),
      })),
    ],
  };
}

export function postGraph(post: Story, url: string, image: string): Record<string, unknown> {
  const modified = post.updated ?? post.published;
  const words = (post.body ?? '').trim().split(/\s+/).filter(Boolean).length;
  const graph: Record<string, unknown>[] = [
    organization(),
    website(),
    {
      '@type': 'BlogPosting',
      '@id': `${url}#article`,
      mainEntityOfPage: { '@type': 'WebPage', '@id': url },
      headline: post.title,
      description: post.description,
      ...(post.tldr ? { abstract: post.tldr } : {}),
      image: [image],
      datePublished: post.published.toISOString(),
      dateModified: modified.toISOString(),
      wordCount: words,
      ...(post.tags[0] ? { articleSection: post.tags[0] } : {}),
      keywords: post.tags.join(', '),
      inLanguage: 'en',
      isPartOf: { '@id': `${SITE.url}/#blog` },
      publisher: { '@id': `${SITE.origin}/#organization` },
      author: personNode(post.author),
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE.origin },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE.url },
        { '@type': 'ListItem', position: 3, name: post.title, item: url },
      ],
    },
  ];

  if (post.track) {
    graph.push({
      '@type': 'AudioObject',
      name: `${post.title} — Audio Preview`,
      contentUrl: `${SITE.api}/api/snippets/${encodeURIComponent(post.track)}/audio`,
      embedUrl: `${SITE.app}/embed/${encodeURIComponent(post.track)}`,
      encodingFormat: 'audio/mpeg',
    });
  }

  if (post.faqs && post.faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: post.faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.a,
        },
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
