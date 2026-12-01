import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Edit3,
  ExternalLink,
  FileText,
  Globe,
  MoreHorizontal,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { AdminPost, User } from '../../lib/admin';
import { SITE } from '../../lib/site';
import { Button } from '../ui/button';
import { Popover } from '../ui/popover';
import { Tooltip } from '../ui/tooltip';
import { ConfirmModal } from './modals';

const PAGE_SIZE = 20;

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(iso));
}

export interface Props {
  posts: AdminPost[];
  allTags: string[];
  loading: boolean;
  user: User;
  onEdit: (post: AdminPost) => void;
  onNew: () => void;
  onTogglePublish: (post: AdminPost) => Promise<void>;
  onDelete: (post: AdminPost) => Promise<void>;
}

export const Stories: React.FC<Props> = ({
  posts,
  allTags,
  loading,
  user,
  onEdit,
  onNew,
  onTogglePublish,
  onDelete,
}) => {
  const [status, setStatus] = useState<'all' | 'published' | 'draft'>('all');
  const [topic, setTopic] = useState<string>('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [topicOpen, setTopicOpen] = useState(false);
  const [menuPostId, setMenuPostId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminPost | null>(null);
  const [deleting, setDeleting] = useState(false);

  const topicTriggerRef = useRef<HTMLButtonElement | null>(null);
  const menuAnchorsRef = useRef<Map<string, HTMLButtonElement | null>>(new Map());

  const canEdit = (post: AdminPost): boolean => {
    if (user.isAdmin) return true;
    const author = post.authorAddress.toLowerCase();
    return (
      (Boolean(user.evmAddress) && user.evmAddress.toLowerCase() === author) ||
      (Boolean(user.svmAddress) && user.svmAddress.toLowerCase() === author)
    );
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((p) => {
      if (status !== 'all' && p.status !== status) return false;
      if (topic && !p.tags.includes(topic)) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.author.name.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [posts, status, topic, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  useEffect(() => {
    setPage((prev) => Math.min(prev, totalPages - 1));
  }, [totalPages]);

  const visible = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const activeMenuPost = visible.find((p) => p.id === menuPostId) || null;
  const activeMenuAnchor = useMemo(
    () => ({ current: menuPostId ? menuAnchorsRef.current.get(menuPostId) ?? null : null }),
    [menuPostId],
  );

  const publishedCount = posts.filter((p) => p.status === 'published').length;
  const draftCount = posts.filter((p) => p.status === 'draft').length;

  return (
    <section className="editorial-page" aria-label="Stories">
      <div className="editorial-head">
        <div className="editorial-head-top">
          <h1 className="editorial-title">Stories</h1>
          <Button variant="primary" size="sm" onClick={onNew}>
            <Plus size={14} />
            <span>New story</span>
          </Button>
        </div>

        <div className="editorial-toolbar">
          <div className="editorial-tabs" role="group" aria-label="Filter by status">
            {(
              [
                { id: 'all', label: 'All', count: posts.length },
                { id: 'published', label: 'Live', count: publishedCount },
                { id: 'draft', label: 'Drafts', count: draftCount },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`editorial-tab ${status === item.id ? 'active' : ''}`}
                aria-pressed={status === item.id}
                onClick={() => {
                  setStatus(item.id);
                  setPage(0);
                }}
              >
                <span>{item.label}</span>
                <span className="editorial-tab-count">{item.count}</span>
              </button>
            ))}
          </div>

          <div className="editorial-controls">
            <div className="editorial-search">
              <Search size={13} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search stories"
                className="editorial-search-input"
                value={query}
                placeholder="Search stories..."
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
              {query && (
                <button
                  type="button"
                  className="editorial-search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery('');
                    setPage(0);
                  }}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {allTags.length > 0 && (
              <>
                <button
                  ref={topicTriggerRef}
                  type="button"
                  className={`editorial-filter-btn ${topicOpen || topic ? 'open' : ''}`}
                  aria-expanded={topicOpen}
                  onClick={() => setTopicOpen((v) => !v)}
                >
                  <span>{topic ? `#${topic}` : 'Topics'}</span>
                  <ChevronDown size={13} aria-hidden="true" />
                </button>
                <Popover
                  open={topicOpen}
                  onClose={() => setTopicOpen(false)}
                  anchorRef={topicTriggerRef}
                  placement="bottom"
                  align="end"
                  mobileSheet
                  sheetTitle="Filter by topic"
                  className="editorial-menu"
                >
                  <button
                    type="button"
                    className={`select-item ${!topic ? 'select-item-selected' : ''}`}
                    onClick={() => {
                      setTopic('');
                      setTopicOpen(false);
                      setPage(0);
                    }}
                  >
                    All topics
                  </button>
                  {allTags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`select-item ${topic === t ? 'select-item-selected' : ''}`}
                      onClick={() => {
                        setTopic(t);
                        setTopicOpen(false);
                        setPage(0);
                      }}
                    >
                      #{t}
                    </button>
                  ))}
                </Popover>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="story-list">
        {loading ? (
          <div className="studio-empty-state">
            <span className="studio-empty-desc">Loading stories…</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="studio-empty-state">
            <span className="studio-empty-title">
              {posts.length === 0 ? 'No stories yet' : 'No matching stories'}
            </span>
            <p className="studio-empty-desc">
              {posts.length === 0
                ? 'Use New story above to write and publish your first piece.'
                : 'Clear your filter or search query to see all stories.'}
            </p>
          </div>
        ) : (
          visible.map((post) => {
            const editable = canEdit(post);
            const isLive = post.status === 'published';

            const rowContent = (
              <>
                {post.cover ? (
                  <img src={post.cover} alt="" className="story-thumb" />
                ) : (
                  <span className="story-thumb-fallback" aria-hidden="true">
                    <FileText size={14} />
                  </span>
                )}
                <div className="story-copy">
                  <div className="story-title-row">
                    <span className="story-title">{post.title}</span>
                    {post.featured && <Star size={12} color="#ffaa00" aria-label="Featured" />}
                  </div>
                  {post.description && <p className="story-excerpt">{post.description}</p>}
                  <div className="story-meta">
                    <span className={`story-status ${isLive ? 'is-live' : 'is-draft'}`}>
                      {isLive ? '■ Live' : '□ Draft'}
                    </span>
                    <span className="story-meta-sep" aria-hidden="true">·</span>
                    <span>{post.author.name}</span>
                    <span className="story-meta-sep" aria-hidden="true">·</span>
                    <span>{formatShortDate(post.updatedAt)}</span>
                    <span className="story-meta-sep" aria-hidden="true">·</span>
                    <span>{post.readingMinutes} min</span>
                    {post.tags.length > 0 && (
                      <>
                        <span className="story-meta-sep" aria-hidden="true">·</span>
                        <span className="story-meta-tags">
                          {post.tags.slice(0, 3).map((t) => `#${t}`).join(' ')}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </>
            );

            return (
              <article key={post.id} className="story-row">
                {editable ? (
                  <button
                    type="button"
                    className="story-row-main"
                    onClick={() => onEdit(post)}
                  >
                    {rowContent}
                  </button>
                ) : (
                  <div className="story-row-main is-readonly">{rowContent}</div>
                )}

                <div className="story-row-actions">
                  {editable && (
                    <Tooltip title="Edit story" position="top">
                      <button
                        type="button"
                        className="editorial-icon-btn"
                        aria-label={`Edit ${post.title}`}
                        onClick={() => onEdit(post)}
                      >
                        <Edit3 size={13} />
                      </button>
                    </Tooltip>
                  )}
                  <button
                    ref={(el) => {
                      menuAnchorsRef.current.set(post.id, el);
                    }}
                    type="button"
                    className="editorial-icon-btn"
                    aria-label={`Actions for ${post.title}`}
                    aria-expanded={menuPostId === post.id}
                    onClick={() => setMenuPostId((prev) => (prev === post.id ? null : post.id))}
                  >
                    <MoreHorizontal size={14} />
                  </button>
                </div>
              </article>
            );
          })
        )}
      </div>

      {filtered.length > PAGE_SIZE && (
        <div className="editorial-pager">
          <span className="editorial-pager-meta">
            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filtered.length)} of {filtered.length}
          </span>
          <div className="pager-controls">
            <button
              type="button"
              className="pager-btn"
              disabled={page <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              aria-label="Previous page"
            >
              <ChevronLeft size={13} />
            </button>
            <span className="pager-info">
              {page + 1} / {totalPages}
            </span>
            <button
              type="button"
              className="pager-btn"
              disabled={page >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              aria-label="Next page"
            >
              <ChevronRight size={13} />
            </button>
          </div>
        </div>
      )}

      {activeMenuPost && (
        <Popover
          open={Boolean(activeMenuPost)}
          onClose={() => setMenuPostId(null)}
          anchorRef={activeMenuAnchor}
          placement="bottom"
          align="end"
          mobileSheet
          sheetTitle={activeMenuPost.title}
          className="editorial-menu"
        >
          {canEdit(activeMenuPost) && (
            <button
              type="button"
              className="editorial-menu-item is-primary"
              onClick={() => {
                setMenuPostId(null);
                onEdit(activeMenuPost);
              }}
            >
              <Edit3 size={13} /> Edit story
            </button>
          )}
          {activeMenuPost.status === 'published' && (
            <a
              href={`${SITE.base}/${activeMenuPost.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="editorial-menu-item is-accent"
              onClick={() => setMenuPostId(null)}
            >
              <ExternalLink size={13} /> View live
            </a>
          )}
          {canEdit(activeMenuPost) && (
            <>
              <button
                type="button"
                className="editorial-menu-item"
                onClick={() => {
                  const target = activeMenuPost;
                  setMenuPostId(null);
                  void onTogglePublish(target);
                }}
              >
                <Globe size={13} />
                {activeMenuPost.status === 'published' ? 'Move to draft' : 'Publish live'}
              </button>
              <div className="editorial-menu-divider" />
              <button
                type="button"
                className="editorial-menu-item is-danger"
                onClick={() => {
                  setDeleteTarget(activeMenuPost);
                  setMenuPostId(null);
                }}
              >
                <Trash2 size={13} /> Delete
              </button>
            </>
          )}
        </Popover>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="DELETE STORY"
        message="Permanently delete"
        targetName={deleteTarget?.title}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await onDelete(deleteTarget);
            setDeleteTarget(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </section>
  );
};
