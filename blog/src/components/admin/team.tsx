import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, Shield, X } from 'lucide-react';
import { adminApi, type User } from '../../lib/admin';
import { createImeGuard } from '../../hooks/dismissal';
import { Button } from '../ui/button';
import { shortAddress } from './profile';

const PAGE_SIZE = 20;

export const Team: React.FC<{
  currentUser: User;
  onNotify: (kind: 'ok' | 'err' | 'info', text: string) => void;
}> = ({ currentUser, onNotify }) => {
  const [members, setMembers] = useState<User[]>([]);
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [page, setPage] = useState(0);

  const imeGuard = useMemo(() => createImeGuard(), []);

  const load = useCallback(
    async (q?: string) => {
      setLoading(true);
      try {
        const data = await adminApi.listRoles(q);
        setMembers(data.members || []);
        setActiveQuery((q || '').trim());
        setPage(0);
      } catch (err: any) {
        onNotify('err', err.message || 'Could not load team accounts.');
      } finally {
        setLoading(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const toggleRole = async (member: User, field: 'isAdmin' | 'isWriter') => {
    const id = member.evmAddress || member.svmAddress || member.nickname || '';
    if (!id) return;
    setBusyKey(`${id}:${field}`);
    try {
      const updated = await adminApi.updateRole(id, { [field]: !member[field] });
      setMembers((prev) =>
        prev.map((m) =>
          (m.evmAddress && m.evmAddress === updated.evmAddress) ||
          (m.svmAddress && m.svmAddress === updated.svmAddress)
            ? updated
            : m,
        ),
      );
      onNotify(
        'ok',
        `${updated.nickname || shortAddress(id)} ${field === 'isAdmin' ? 'admin' : 'writer'} access updated.`,
      );
    } catch (err: any) {
      onNotify('err', err.message || 'Could not update role.');
    } finally {
      setBusyKey(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(members.length / PAGE_SIZE));
  useEffect(() => {
    setPage((prev) => Math.min(prev, totalPages - 1));
  }, [totalPages]);

  const visible = members.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const adminCount = members.filter((m) => m.isAdmin).length;

  return (
    <section className="editorial-page" aria-label="Team access">
      <div className="editorial-head">
        <div className="editorial-head-top">
          <div className="editorial-title-cluster">
            <h1 className="editorial-title">Team</h1>
            {!loading && (
              <span className="editorial-count-whisper">
                {members.length} {members.length === 1 ? 'account' : 'accounts'}
              </span>
            )}
          </div>
        </div>

        <form
          className="editorial-toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            void load(query);
          }}
        >
          <div className="editorial-controls is-team">
            <div className="editorial-search is-wide">
              <Search size={13} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search creator handle or wallet"
                className="editorial-search-input"
                value={query}
                placeholder="Handle or wallet..."
                onChange={(e) => setQuery(e.target.value)}
                onCompositionEnd={imeGuard.onCompositionEnd}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && imeGuard.isComposing(e)) {
                    e.preventDefault();
                  }
                }}
              />
              {query && (
                <button
                  type="button"
                  className="editorial-search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery('');
                    if (activeQuery) void load('');
                  }}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <Button type="submit" variant="primary" size="sm">
              Search
            </Button>

            {activeQuery && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQuery('');
                  void load('');
                }}
              >
                Team only
              </Button>
            )}
          </div>
        </form>
      </div>

      <div className="team-list">
        {loading ? (
          <div className="studio-empty-state">
            <span className="studio-empty-desc">Loading accounts…</span>
          </div>
        ) : members.length === 0 ? (
          <div className="studio-empty-state">
            <span className="studio-empty-title">No accounts found</span>
            <p className="studio-empty-desc">Try searching by creator nickname or wallet address.</p>
          </div>
        ) : (
          visible.map((m) => {
            const key = m.evmAddress || m.svmAddress;
            const isSelf =
              (currentUser.evmAddress && currentUser.evmAddress === m.evmAddress) ||
              (currentUser.svmAddress && currentUser.svmAddress === m.svmAddress);
            return (
              <div key={key} className="team-row">
                <div className="team-identity">
                  {m.avatar ? (
                    <img src={m.avatar} alt="" className="team-avatar" />
                  ) : (
                    <span className="team-avatar-fallback" aria-hidden="true">
                      {(m.nickname || 'C').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div className="team-copy">
                    <span className="team-name">{m.nickname || shortAddress(key)}</span>
                    <span className="team-wallet">{shortAddress(key)}</span>
                  </div>
                </div>

                <div className="team-role-controls">
                  <button
                    type="button"
                    className={`role-toggle-btn ${m.isWriter ? 'is-writer' : ''}`}
                    disabled={busyKey === `${key}:isWriter`}
                    aria-pressed={Boolean(m.isWriter)}
                    onClick={() => void toggleRole(m, 'isWriter')}
                  >
                    Writer
                  </button>
                  <button
                    type="button"
                    className={`role-toggle-btn ${m.isAdmin ? 'is-admin' : ''}`}
                    disabled={
                      busyKey === `${key}:isAdmin` ||
                      (Boolean(isSelf) && adminCount <= 1)
                    }
                    aria-pressed={Boolean(m.isAdmin)}
                    onClick={() => void toggleRole(m, 'isAdmin')}
                  >
                    <Shield size={11} aria-hidden="true" />
                    <span>Admin</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {members.length > PAGE_SIZE && (
        <div className="editorial-pager">
          <span className="editorial-pager-meta">
            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, members.length)} of {members.length}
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
    </section>
  );
};
