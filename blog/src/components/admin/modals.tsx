import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Music, Pause, Play, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import type { Faq } from '../../lib/admin';
import { audioUrl, creatorLabel, searchTracks, type Track } from '../../lib/catalog';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Modal } from '../ui/modal';

export const CoverModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  cover: string | null;
  coverAlt: string;
  uploading: boolean;
  onCoverAlt: (val: string) => void;
  onPickFile: () => void;
  onRemove: () => void;
}> = ({ isOpen, onClose, cover, coverAlt, uploading, onCoverAlt, onPickFile, onRemove }) => (
  <Modal isOpen={isOpen} onClose={onClose} title="COVER IMAGE & ALT TEXT" size="md">
    {cover ? (
      <img src={cover} alt={coverAlt || 'Story cover'} className="cover-modal-img" />
    ) : (
      <button type="button" className="media-dropzone" onClick={onPickFile} disabled={uploading}>
        <Upload size={15} className="media-dropzone-icon" />
        <span className="media-dropzone-text">
          {uploading ? 'UPLOADING COVER…' : 'UPLOAD 16:9 COVER IMAGE'}
        </span>
      </button>
    )}

    <div className="cyber-input-wrap">
      <label className="cyber-input-label" htmlFor="modal-cover-alt">
        ALT TEXT DESCRIPTION
      </label>
      <input
        id="modal-cover-alt"
        type="text"
        autoFocus
        className="cyber-input-field"
        value={coverAlt}
        placeholder="Describe the cover image for readers and search engines..."
        onChange={(e) => onCoverAlt(e.target.value)}
      />
    </div>

    <div className="modal-footer-row">
      {cover && (
        <Button variant="danger" size="sm" onClick={onRemove}>
          <Trash2 size={13} /> REMOVE
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={onPickFile} disabled={uploading}>
        <Upload size={13} /> {cover ? 'REPLACE' : 'UPLOAD'}
      </Button>
      <Button variant="primary" size="sm" onClick={onClose}>
        DONE
      </Button>
    </div>
  </Modal>
);

export const TrackModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  tracks: Track[];
  selectedTrack: string;
  replaceInlineMode?: boolean;
  onSetHeaderTrack: (trackId: string) => void;
  onInsertInline: (trackId: string) => void;
}> = ({
  isOpen,
  onClose,
  tracks,
  selectedTrack,
  replaceInlineMode = false,
  onSetHeaderTrack,
  onInsertInline,
}) => {
    const [query, setQuery] = useState('');
    const [remoteTracks, setRemoteTracks] = useState<Track[] | null>(null);
    const [searching, setSearching] = useState(false);
    const [playingId, setPlayingId] = useState<string | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);

    useEffect(() => {
      if (!isOpen && audioRef.current) {
        audioRef.current.pause();
        setPlayingId(null);
      }
      return () => {
        audioRef.current?.pause();
      };
    }, [isOpen]);

    useEffect(() => {
      if (!isOpen) return;
      const trimmed = query.trim();
      if (!trimmed) {
        setRemoteTracks(null);
        setSearching(false);
        return;
      }
      const controller = new AbortController();
      setSearching(true);
      const timer = window.setTimeout(() => {
        searchTracks(trimmed, controller.signal)
          .then((items) => {
            if (!controller.signal.aborted) setRemoteTracks(items);
          })
          .catch(() => {
            if (!controller.signal.aborted) setRemoteTracks(null);
          })
          .finally(() => {
            if (!controller.signal.aborted) setSearching(false);
          });
      }, 250);
      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }, [isOpen, query]);

    const filtered = useMemo(() => {
      const q = query.trim().toLowerCase();
      if (!q) return tracks.slice(0, 6);
      if (remoteTracks) return remoteTracks.slice(0, 6);
      return tracks
        .filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            (t.creator || '').toLowerCase().includes(q) ||
            t.id.toLowerCase().includes(q),
        )
        .slice(0, 6);
    }, [tracks, remoteTracks, query]);

    const togglePlay = (track: Track) => {
      const url = track.snippetUrl || audioUrl(track.id);
      if (playingId === track.id) {
        audioRef.current?.pause();
        setPlayingId(null);
        return;
      }
      if (!audioRef.current) audioRef.current = new Audio();
      audioRef.current.src = url;
      audioRef.current.onended = () => setPlayingId(null);
      void audioRef.current.play().catch(() => setPlayingId(null));
      setPlayingId(track.id);
    };

    return (
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title={replaceInlineMode ? 'REPLACE INLINE TRACK' : 'EMBED AUDIO TRACK'}
        size="lg"
        headerMeta={!replaceInlineMode && selectedTrack ? <Badge variant="primary">ACTIVE</Badge> : undefined}
      >
        <div className="editorial-search is-full">
          <Search size={13} aria-hidden="true" />
          <input
            type="search"
            autoFocus
            className="editorial-search-input"
            value={query}
            placeholder="Search published tracks by title, creator, or ID..."
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" className="editorial-search-clear" onClick={() => setQuery('')} aria-label="Clear search">
              <X size={13} />
            </button>
          )}
        </div>

        <div className="modal-track-list">
          {searching && filtered.length === 0 ? (
            <div className="studio-empty-state" style={{ padding: '24px 12px' }}>
              <Music size={18} />
              <span className="studio-empty-desc">Searching catalog…</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="studio-empty-state" style={{ padding: '24px 12px' }}>
              <Music size={18} />
              <span className="studio-empty-desc">No matching tracks found.</span>
            </div>
          ) : (
            filtered.map((item) => {
              const active = selectedTrack === item.id;
              const playing = playingId === item.id;
              return (
                <div key={item.id} className={`modal-track-row ${active ? 'active' : ''}`}>
                  <div className="modal-track-info">
                    {item.cover ? (
                      <img src={item.cover} alt="" className="modal-track-thumb" />
                    ) : (
                      <span className="modal-track-fallback" aria-hidden="true">
                        <Music size={14} />
                      </span>
                    )}
                    <div className="modal-track-meta">
                      <span className="modal-track-title">{item.title}</span>
                      <span className="modal-track-sub">{creatorLabel(item)}</span>
                    </div>
                  </div>
                  <div className="modal-track-actions">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => togglePlay(item)}
                      aria-label={playing ? `Pause ${item.title}` : `Preview ${item.title}`}
                    >
                      {playing ? <Pause size={12} /> : <Play size={12} />}
                    </Button>
                    {!replaceInlineMode && (
                      <Button
                        variant={active ? 'primary' : 'ghost'}
                        size="xs"
                        onClick={() => {
                          onSetHeaderTrack(item.id);
                          onClose();
                        }}
                      >
                        {active ? 'HEADER ✓' : 'HEADER'}
                      </Button>
                    )}
                    <Button
                      variant={replaceInlineMode ? 'primary' : 'accent'}
                      size="xs"
                      onClick={() => {
                        onInsertInline(item.id);
                        onClose();
                      }}
                    >
                      {replaceInlineMode ? (active ? 'CURRENT ✓' : 'REPLACE') : 'INLINE'}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="modal-footer-row">
          {!replaceInlineMode && selectedTrack && (
            <Button variant="danger" size="sm" onClick={() => onSetHeaderTrack('')}>
              CLEAR HEADER TRACK
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={onClose}>
            DONE
          </Button>
        </div>
      </Modal>
    );
  };

export const TldrModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  tldr: string;
  onChange: (val: string) => void;
}> = ({ isOpen, onClose, tldr, onChange }) => (
  <Modal isOpen={isOpen} onClose={onClose} title="KEY TAKEAWAYS (TL;DR)" size="md">
    <div className="cyber-input-wrap">
      <div className="profile-modal-label-row">
        <label className="cyber-input-label" htmlFor="modal-tldr">
          SUMMARY CALLOUT
        </label>
        <span className="profile-modal-char-count">{tldr.length} / 800</span>
      </div>
      <textarea
        id="modal-tldr"
        autoFocus
        className="cyber-input-field"
        rows={5}
        maxLength={800}
        value={tldr}
        placeholder="Concise 1–2 sentence takeaway displayed at the top of the story..."
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
    <div className="modal-footer-row">
      {tldr.trim() && (
        <Button variant="ghost" size="sm" onClick={() => onChange('')}>
          CLEAR
        </Button>
      )}
      <Button variant="primary" size="sm" onClick={onClose}>
        DONE
      </Button>
    </div>
  </Modal>
);

export const FaqModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  faqs: Faq[];
  onChange: (next: Faq[]) => void;
}> = ({ isOpen, onClose, faqs, onChange }) => (
  <Modal
    isOpen={isOpen}
    onClose={onClose}
    title="QUESTIONS & ANSWERS"
    size="lg"
    headerMeta={<Badge variant="accent">{faqs.length}</Badge>}
  >
    {faqs.length === 0 ? (
      <div className="studio-empty-state" style={{ padding: '20px 12px' }}>
        <span className="studio-empty-desc">Add Q&amp;A pairs to appear at the end of your story.</span>
      </div>
    ) : (
      faqs.map((faq, idx) => (
        <div key={idx} className="faq-modal-row">
          <div className="faq-modal-row-head">
            <span className="editorial-field-label">Q&amp;A #{idx + 1}</span>
            <Button
              variant="danger"
              size="xs"
              onClick={() => onChange(faqs.filter((_, i) => i !== idx))}
              aria-label={`Remove question ${idx + 1}`}
            >
              <Trash2 size={12} />
            </Button>
          </div>
          <input
            type="text"
            className="cyber-input-field"
            value={faq.q}
            placeholder="Question..."
            onChange={(e) =>
              onChange(faqs.map((f, i) => (i === idx ? { ...f, q: e.target.value } : f)))
            }
          />
          <textarea
            className="cyber-input-field"
            rows={2}
            value={faq.a}
            placeholder="Answer..."
            onChange={(e) =>
              onChange(faqs.map((f, i) => (i === idx ? { ...f, a: e.target.value } : f)))
            }
          />
        </div>
      ))
    )}

    <div className="modal-footer-row">
      <Button variant="ghost" size="sm" onClick={() => onChange([...faqs, { q: '', a: '' }])}>
        <Plus size={13} /> ADD Q&amp;A
      </Button>
      <Button variant="primary" size="sm" onClick={onClose}>
        DONE
      </Button>
    </div>
  </Modal>
);

export const SeoModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description: string;
  liveUrl: string;
  canonical: string;
  onCanonical: (val: string) => void;
}> = ({ isOpen, onClose, title, description, liveUrl, canonical, onCanonical }) => (
  <Modal isOpen={isOpen} onClose={onClose} title="SEARCH & CANONICAL" size="md">
    <div className="serp-card">
      <span className="serp-url">{canonical.trim() || liveUrl}</span>
      <strong className="serp-title">{title.trim() || 'Untitled Story'} — RAWCHUNKS</strong>
      <p className="serp-desc">{description.trim() || 'Your summary will appear here.'}</p>
    </div>

    <div className="cyber-input-wrap">
      <label className="cyber-input-label" htmlFor="modal-canonical">
        CANONICAL URL OVERRIDE (OPTIONAL)
      </label>
      <input
        id="modal-canonical"
        type="url"
        autoFocus
        className="cyber-input-field"
        value={canonical}
        placeholder={liveUrl}
        onChange={(e) => onCanonical(e.target.value)}
      />
    </div>

    <div className="modal-footer-row">
      <Button variant="primary" size="sm" onClick={onClose}>
        DONE
      </Button>
    </div>
  </Modal>
);

export const ConfirmModal: React.FC<{
  isOpen: boolean;
  title: string;
  message: string;
  targetName?: string;
  confirmLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({
  isOpen,
  title,
  message,
  targetName,
  confirmLabel = 'DELETE',
  busy = false,
  onCancel,
  onConfirm,
}) => (
    <Modal isOpen={isOpen} onClose={onCancel} title={title} size="sm">
      <div className="modal-confirm-body">
        <p>
          {message}
          {targetName ? (
            <>
              {' '}
              <span className="modal-confirm-target">&ldquo;{targetName}&rdquo;</span>?
            </>
          ) : null}
        </p>
      </div>
      <div className="modal-footer-row">
        <Button variant="ghost" size="sm" autoFocus onClick={onCancel} disabled={busy}>
          CANCEL
        </Button>
        <Button variant="danger" size="sm" onClick={onConfirm} disabled={busy}>
          {busy ? 'DELETING…' : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
