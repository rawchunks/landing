import React, { useState } from 'react';
import { Check, Copy, ExternalLink, LogOut, Pencil, User as UserIcon, Wallet } from 'lucide-react';
import type { User } from '../../lib/admin';
import { SITE } from '../../lib/site';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Modal } from '../ui/modal';
import { Tooltip } from '../ui/tooltip';
import { ProfileModal, shortAddress } from './profile';

export const AccountChip: React.FC<{
  user: User;
  onUpdated: (next: User) => void;
  onLogout: () => void;
  onNotify: (kind: 'ok' | 'err' | 'info', text: string) => void;
}> = ({ user, onUpdated, onLogout, onNotify }) => {
  const [accountOpen, setAccountOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const primaryAddress = user.evmAddress || user.svmAddress || '';
  const displayName = user.nickname?.trim() || shortAddress(primaryAddress);
  const authorSlug = (user.nickname?.trim() || primaryAddress)
    .toLowerCase()
    .replace(/[\s-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const handleCopy = async () => {
    if (!primaryAddress) return;
    await navigator.clipboard.writeText(primaryAddress).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <>
      <Tooltip title={displayName} description="Account & author profile" position="bottom">
        <button
          type="button"
          className="btn btn-ghost connect"
          aria-label={`Account ${displayName}`}
          onClick={() => setAccountOpen(true)}
        >
          {user.avatar ? (
            <img src={user.avatar} alt="" className="connect-avatar" />
          ) : (
            <UserIcon size={15} aria-hidden="true" />
          )}
          <span className="connect-address">{displayName}</span>
        </button>
      </Tooltip>

      <Modal isOpen={accountOpen} onClose={() => setAccountOpen(false)} title="ACCOUNT" size="md">
        <div className="account-sheet-content">
          <div
            className="account-sheet-account"
            style={
              user.banner
                ? {
                    backgroundImage: `linear-gradient(90deg, rgba(6, 6, 10, 0.9) 0%, rgba(6, 6, 10, 0.62) 55%, rgba(6, 6, 10, 0.88) 100%), url(${user.banner})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }
                : undefined
            }
          >
            {user.avatar ? (
              <img src={user.avatar} alt={displayName} className="account-sheet-avatar" />
            ) : (
              <UserIcon className="account-sheet-avatar-icon" aria-hidden="true" />
            )}
            <div className="account-sheet-identity">
              <div className="account-sheet-name-row">
                <span className="account-sheet-name">{displayName}</span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {user.isAdmin && <Badge variant="primary">ADMIN</Badge>}
                  {user.isWriter && !user.isAdmin && <Badge variant="accent">WRITER</Badge>}
                  <Tooltip title="Edit Profile" position="top">
                    <button
                      type="button"
                      className="account-edit-trigger"
                      aria-label="Edit author profile"
                      onClick={() => {
                        setAccountOpen(false);
                        setProfileOpen(true);
                      }}
                    >
                      <Pencil size={12} />
                    </button>
                  </Tooltip>
                </div>
              </div>
              {user.bio?.trim() ? (
                <p className="account-sheet-bio">{user.bio.trim()}</p>
              ) : (
                <button
                  type="button"
                  className="account-sheet-bio empty"
                  style={{ background: 'transparent', border: 0, textAlign: 'left', padding: 0 }}
                  onClick={() => {
                    setAccountOpen(false);
                    setProfileOpen(true);
                  }}
                >
                  Add an author bio…
                </button>
              )}
            </div>
          </div>

          <div className="account-sheet-row">
            <span className="account-row-label">
              <Wallet size={13} aria-hidden="true" />
              <span>WALLET</span>
            </span>
            <div className="account-wallet-controls">
              <span className="menu-address">{shortAddress(primaryAddress)}</span>
              <Tooltip title={copied ? 'Copied' : 'Copy address'} position="top">
                <button
                  type="button"
                  className="menu-icon-btn"
                  aria-label="Copy wallet address"
                  onClick={() => void handleCopy()}
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </Tooltip>
            </div>
          </div>

          {authorSlug && (
            <div className="account-sheet-row">
              <span className="account-row-label">
                <UserIcon size={13} aria-hidden="true" />
                <span>AUTHOR PAGE</span>
              </span>
              <Button
                variant="ghost"
                size="xs"
                href={`${SITE.base}/author/${encodeURIComponent(authorSlug)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                VIEW <ExternalLink size={12} />
              </Button>
            </div>
          )}

          <div className="account-sheet-footer">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setAccountOpen(false);
                setProfileOpen(true);
              }}
            >
              <Pencil size={13} /> EDIT PROFILE
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setAccountOpen(false);
                onLogout();
              }}
            >
              <LogOut size={13} /> DISCONNECT
            </Button>
          </div>
        </div>
      </Modal>

      <ProfileModal
        isOpen={profileOpen}
        onClose={() => setProfileOpen(false)}
        user={user}
        onUpdated={onUpdated}
        onNotify={onNotify}
      />
    </>
  );
};
