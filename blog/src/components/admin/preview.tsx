import React, { useMemo, useRef, useState } from 'react';
import type { Faq } from '../../lib/admin';
import { renderMarkdown } from '../../lib/render';
import { Player } from '../player';

export interface Props {
  title: string;
  description: string;
  tldr: string;
  body: string;
  cover: string | null;
  coverAlt: string;
  track: string | null;
  tags: string[];
  faqs: Faq[];
  authorName: string;
  readMins: number;
  liveUrl: string;
  canonical: string;
  onBackToCompose: () => void;
}

export const Preview: React.FC<Props> = ({
  title,
  description,
  tldr,
  body,
  cover,
  coverAlt,
  track,
  tags,
  faqs,
  authorName,
  readMins,
  liveUrl,
  canonical,
  onBackToCompose,
}) => {
  const [view, setView] = useState<'article' | 'search'>('article');
  const articleRef = useRef<HTMLElement | null>(null);

  const rendered = useMemo(() => renderMarkdown(body), [body]);
  const validFaqs = useMemo(() => faqs.filter((f) => f.q.trim() && f.a.trim()), [faqs]);
  const hasContent = Boolean(
    title.trim() || description.trim() || body.trim() || cover || track || tldr.trim() || validFaqs.length,
  );

  const jumpToHeading = (slug: string) => {
    const root = articleRef.current;
    if (!root) return;
    const target = root.querySelector<HTMLElement>(`#${CSS.escape(slug)}`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const resolvedUrl = canonical.trim() || liveUrl;

  return (
    <section className="preview-stage" aria-label="Story preview">
      <div className="preview-bar">
        <div className="preview-view-tabs" role="group" aria-label="Preview mode">
          <button
            type="button"
            className={`preview-tab-btn ${view === 'article' ? 'active' : ''}`}
            aria-pressed={view === 'article'}
            onClick={() => setView('article')}
          >
            Article
          </button>
          <button
            type="button"
            className={`preview-tab-btn ${view === 'search' ? 'active' : ''}`}
            aria-pressed={view === 'search'}
            onClick={() => setView('search')}
          >
            Search &amp; Social
          </button>
        </div>
      </div>

      {view === 'article' && hasContent && rendered.headings.length > 0 && (
        <nav className="preview-outline" aria-label="Story outline">
          {rendered.headings.map((h) => (
            <button
              key={h.slug}
              type="button"
              className={`preview-outline-chip ${h.depth === 3 ? 'is-sub' : ''}`}
              onClick={() => jumpToHeading(h.slug)}
            >
              {h.text}
            </button>
          ))}
        </nav>
      )}

      {view === 'search' ? (
        <div className="search-preview-stack">
          <div className="serp-card">
            <span className="serp-url">{resolvedUrl}</span>
            <strong className="serp-title">{title.trim() || 'Untitled Story'} — Rawchunks</strong>
            <p className="serp-desc">
              {description.trim() || 'Add a summary for [S/A/G]EO optimization.'}
            </p>
          </div>

          <div className="og-preview-card">
            {cover ? (
              <img src={cover} alt={coverAlt || title} className="og-preview-media" />
            ) : (
              <div className="og-preview-plate">
                <span className="preview-topic">{tags[0] ? `#${tags[0]}` : 'RAWCHUNKS'}</span>
                <span className="og-preview-wordmark">RAWCHUNKS // BLOG</span>
              </div>
            )}
            <div className="og-preview-body">
              <span className="serp-url">rawchunks.space</span>
              <strong className="og-preview-title">{title.trim() || 'Untitled Story'}</strong>
              <p className="serp-desc">{description.trim() || 'No summary yet.'}</p>
            </div>
          </div>
        </div>
      ) : !hasContent ? (
        <div className="studio-empty-state">
          <span className="studio-empty-title">Nothing to preview yet</span>
          <p className="studio-empty-desc">
            Start writing a headline or body to preview your story layout.
          </p>
          <button type="button" className="compose-ghost-btn" onClick={onBackToCompose}>
            Return to editor
          </button>
        </div>
      ) : (
        <article ref={articleRef} className="preview-article">
          {tags.length > 0 && (
            <div className="preview-topics">
              {tags.map((t) => (
                <span key={t} className="preview-topic">
                  #{t}
                </span>
              ))}
            </div>
          )}

          <h1 className="preview-h1">{title.trim() || 'Untitled Story'}</h1>
          {description.trim() && <p className="preview-desc">{description.trim()}</p>}

          <div className="preview-byline">
            <strong>{authorName}</strong>
            <span>·</span>
            <span>{readMins} min read</span>
          </div>

          {cover && <img src={cover} alt={coverAlt || title} className="preview-cover" />}

          {tldr.trim() && (
            <section className="preview-tldr">
              <p className="preview-tldr-label">KEY TAKEAWAYS</p>
              <p>{tldr.trim()}</p>
            </section>
          )}

          {track && <Player track={track} />}

          {rendered.blocks.length > 0 && (
            <div className="preview-prose">
              {rendered.blocks.map((block, idx) =>
                block.kind === 'track' ? (
                  <Player key={`track-${block.track}-${idx}`} track={block.track} />
                ) : (
                  <div
                    key={`html-${idx}`}
                    className="preview-prose-chunk"
                    dangerouslySetInnerHTML={{ __html: block.html }}
                  />
                ),
              )}
            </div>
          )}

          {validFaqs.length > 0 && (
            <section className="preview-faq">
              <h2>Questions &amp; Answers</h2>
              {validFaqs.map((faq, idx) => (
                <div key={idx} className="preview-faq-item">
                  <p className="preview-faq-q">{faq.q}</p>
                  <p className="preview-faq-a">{faq.a}</p>
                </div>
              ))}
            </section>
          )}
        </article>
      )}
    </section>
  );
};
