import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { User } from '../../lib/admin';
import { href, SITE } from '../../lib/site';
import { AccountChip } from './account';

export type Tab = 'write' | 'stories' | 'team';

export interface Props {
  tab: Tab;
  onTab: (tab: Tab) => void;
  user: User;
  onUserUpdated: (user: User) => void;
  onLogout: () => void;
  onNotify: (kind: 'ok' | 'err' | 'info', text: string) => void;
  children: React.ReactNode;
}

export const Shell: React.FC<Props> = ({
  tab,
  onTab,
  user,
  onUserUpdated,
  onLogout,
  onNotify,
  children,
}) => {
  const navItems: { id: Tab; label: string }[] = [
    { id: 'write', label: 'Write' },
    { id: 'stories', label: 'Stories' },
    ...(user.isAdmin ? [{ id: 'team' as Tab, label: 'Team' }] : []),
  ];

  return (
    <div className="app-viewport">
      {tab !== 'write' && (
        <header className="app-header">
          <button
            type="button"
            className="header-brand"
            onClick={() => onTab('write')}
            aria-label="Rawchunks Studio"
          >
            <img
              src={href('brand/logo.webp')}
              alt="Rawchunks"
              width={1180}
              height={176}
              decoding="async"
              className="header-brand-logo"
            />
            <span className="header-brand-compact">
              <img
                src={href('brand/icon.webp')}
                alt=""
                width={26}
                height={26}
                decoding="async"
                className="header-brand-icon"
              />
              <span className="header-brand-word">STUDIO</span>
            </span>
          </button>

          <nav className="studio-nav" aria-label="Workspace sections">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`studio-nav-link ${active ? 'active' : ''}`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="header-actions">
            <a
              href={SITE.base}
              target="_blank"
              rel="noopener noreferrer"
              className="header-blog-link"
              aria-label="Open public blog"
            >
              <span className="header-blog-link-label">Blog</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>

            <AccountChip
              user={user}
              onUpdated={onUserUpdated}
              onLogout={onLogout}
              onNotify={onNotify}
            />
          </div>
        </header>
      )}

      <main className="main-viewport">{children}</main>
    </div>
  );
};
