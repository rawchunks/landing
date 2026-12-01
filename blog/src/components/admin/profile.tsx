import React, { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Link2, Plus, Trash2, User as UserIcon, X } from 'lucide-react';
import { adminApi, type SocialRecord, type User } from '../../lib/admin';
import { createImeGuard } from '../../hooks/dismissal';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Modal } from '../ui/modal';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../ui/select';
import { Tooltip } from '../ui/tooltip';

interface Platform {
  platform: SocialRecord['platform'];
  label: string;
  baseUrl: string;
  placeholder: string;
}

const PLATFORMS: Platform[] = [
  { platform: 'x', label: 'X', baseUrl: 'https://x.com/', placeholder: '@handle or URL' },
  { platform: 'github', label: 'GitHub', baseUrl: 'https://github.com/', placeholder: '@username or URL' },
  { platform: 'instagram', label: 'Instagram', baseUrl: 'https://instagram.com/', placeholder: '@handle or URL' },
  { platform: 'youtube', label: 'YouTube', baseUrl: 'https://youtube.com/@', placeholder: '@channel or URL' },
  { platform: 'spotify', label: 'Spotify', baseUrl: 'https://open.spotify.com/search/', placeholder: 'Artist URL or handle' },
  { platform: 'soundcloud', label: 'SoundCloud', baseUrl: 'https://soundcloud.com/', placeholder: '@handle or URL' },
  { platform: 'farcaster', label: 'Farcaster', baseUrl: 'https://warpcast.com/', placeholder: '@handle or URL' },
  { platform: 'discord', label: 'Discord', baseUrl: 'https://discord.com/users/', placeholder: 'Username or invite URL' },
  { platform: 'telegram', label: 'Telegram', baseUrl: 'https://t.me/', placeholder: '@handle or URL' },
  { platform: 'tiktok', label: 'TikTok', baseUrl: 'https://tiktok.com/@', placeholder: '@handle or URL' },
  { platform: 'twitch', label: 'Twitch', baseUrl: 'https://twitch.tv/', placeholder: '@channel or URL' },
];

export function shortAddress(address?: string | null): string {
  const clean = (address || '').trim();
  if (!clean) return 'CREATOR';
  if (clean.startsWith('0x') && clean.length >= 12) return `${clean.slice(0, 6)}…${clean.slice(-4)}`;
  if (clean.length >= 12) return `${clean.slice(0, 4)}…${clean.slice(-4)}`;
  return clean;
}

function buildSocial(platform: SocialRecord['platform'], raw: string): SocialRecord | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const meta = PLATFORMS.find((p) => p.platform === platform);
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const last = parsed.pathname.split('/').filter(Boolean).pop() || parsed.hostname;
      return {
        platform,
        handle: last.startsWith('@') ? last : `@${last}`,
        url: parsed.toString(),
      };
    } catch {
      return null;
    }
  }
  const clean = trimmed.replace(/^@+/, '').replace(/\/+$/, '');
  if (!clean) return null;
  return {
    platform,
    handle: `@${clean}`,
    url: `${meta?.baseUrl || 'https://'}${encodeURIComponent(clean)}`,
  };
}

export const CreatorProfileCard: React.FC<{
  address: string;
  nickname: string;
  avatar: string | null;
  bio: string;
  banner: string | null;
  socials: SocialRecord[];
  isAdmin?: boolean;
  isWriter?: boolean;
  uploading?: 'avatar' | 'banner' | null;
  onUploadBanner?: () => void;
  onRemoveBanner?: () => void;
  onUploadAvatar?: () => void;
  onRemoveAvatar?: () => void;
}> = ({
  address,
  nickname,
  avatar,
  bio,
  banner,
  socials,
  isAdmin,
  isWriter,
  uploading,
  onUploadBanner,
  onRemoveBanner,
  onUploadAvatar,
  onRemoveAvatar,
}) => {
  const displayName = nickname.trim() || shortAddress(address);
  const editable = Boolean(onUploadBanner || onUploadAvatar);

  return (
    <div
      className={`creator-card-group ${editable ? 'variant-editor-preview' : ''} ${banner ? 'has-banner' : ''}`.trim()}
    >
      <div
        className={`creator-card-banner ${onUploadBanner ? 'is-interactive' : ''}`}
        onClick={onUploadBanner}
        role={onUploadBanner ? 'button' : undefined}
        tabIndex={onUploadBanner ? 0 : undefined}
        aria-label={onUploadBanner ? 'Upload banner image' : undefined}
        onKeyDown={(e) => {
          if (onUploadBanner && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onUploadBanner();
          }
        }}
        style={
          banner
            ? {
                backgroundImage: `linear-gradient(90deg, rgba(0, 0, 0, 0.88) 0%, rgba(0, 0, 0, 0.46) 55%, rgba(0, 0, 0, 0.24) 100%), url(${banner})`,
              }
            : undefined
        }
      />

      {onUploadBanner && (
        <div className="creator-card-banner-edit-controls">
          <button
            type="button"
            className="creator-card-banner-upload-pill"
            onClick={(e) => {
              e.stopPropagation();
              onUploadBanner();
            }}
          >
            <Camera size={12} />
            {uploading === 'banner' ? 'UPLOADING…' : 'BANNER'}
          </button>
          {banner && onRemoveBanner && (
            <Tooltip title="Remove banner" position="top">
              <button
                type="button"
                className="creator-card-media-clear-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveBanner();
                }}
                aria-label="Remove banner"
              >
                <X size={11} />
              </button>
            </Tooltip>
          )}
        </div>
      )}

      <div className="creator-card-body">
        <div
          className={`creator-card-avatar-wrap ${onUploadAvatar ? 'is-interactive' : ''}`}
          onClick={onUploadAvatar}
          role={onUploadAvatar ? 'button' : undefined}
          tabIndex={onUploadAvatar ? 0 : undefined}
          aria-label={onUploadAvatar ? 'Upload avatar' : undefined}
          onKeyDown={(e) => {
            if (onUploadAvatar && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              onUploadAvatar();
            }
          }}
        >
          {avatar ? (
            <img src={avatar} alt={displayName} className="creator-card-avatar-img" />
          ) : (
            <div className="creator-card-avatar-fallback">
              <UserIcon size={18} />
            </div>
          )}
          {onUploadAvatar && (
            <span className="creator-card-avatar-camera" aria-hidden="true">
              <Camera size={13} />
            </span>
          )}
          {avatar && onRemoveAvatar && (
            <button
              type="button"
              className="creator-card-avatar-clear-btn"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveAvatar();
              }}
              aria-label="Remove avatar"
            >
              <X size={10} />
            </button>
          )}
        </div>

        <div className="creator-card-main">
          <div className="creator-card-title-cluster">
            <span className="creator-card-name">{displayName}</span>
            <span className="creator-card-wallet-pill">{shortAddress(address)}</span>
            {isAdmin && <Badge variant="primary">ADMIN</Badge>}
            {isWriter && !isAdmin && <Badge variant="accent">WRITER</Badge>}
          </div>
          {bio.trim() && <p className="creator-card-bio">{bio.trim()}</p>}
          {socials.length > 0 && (
            <div className="creator-social-badges">
              {socials.map((s) => (
                <span
                  key={s.platform}
                  className={`creator-social-badge-pill ${s.verified ? 'verified' : ''}`}
                >
                  {s.platform.toUpperCase()} {s.handle}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const ProfileModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  user: User;
  onUpdated: (next: User) => void;
  onNotify: (kind: 'ok' | 'err' | 'info', text: string) => void;
}> = ({ isOpen, onClose, user, onUpdated, onNotify }) => {
  const [nickname, setNickname] = useState(user.nickname || '');
  const [bio, setBio] = useState(user.bio || '');
  const [avatar, setAvatar] = useState<string | null>(user.avatar || null);
  const [banner, setBanner] = useState<string | null>(user.banner || null);
  const [socials, setSocials] = useState<SocialRecord[]>(Array.isArray(user.socials) ? user.socials : []);
  const [newPlatform, setNewPlatform] = useState<SocialRecord['platform']>('x');
  const [newHandle, setNewHandle] = useState('');
  const [uploading, setUploading] = useState<'avatar' | 'banner' | null>(null);
  const [saving, setSaving] = useState(false);

  const avatarRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLInputElement>(null);
  const imeGuard = useMemo(() => createImeGuard(), []);

  useEffect(() => {
    if (!isOpen) return;
    setNickname(user.nickname || '');
    setBio(user.bio || '');
    setAvatar(user.avatar || null);
    setBanner(user.banner || null);
    setSocials(Array.isArray(user.socials) ? user.socials : []);
    setNewHandle('');
  }, [isOpen, user]);

  const primaryAddress = user.evmAddress || user.svmAddress || '';

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>, kind: 'avatar' | 'banner') => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(kind);
    try {
      const url = await adminApi.uploadMedia(file);
      if (kind === 'avatar') setAvatar(url);
      else setBanner(url);
      onNotify('ok', `${kind === 'avatar' ? 'Avatar' : 'Banner'} uploaded.`);
    } catch (err: any) {
      onNotify('err', err.message || 'Image upload failed.');
    } finally {
      setUploading(null);
      e.target.value = '';
    }
  };

  const addSocial = () => {
    const entry = buildSocial(newPlatform, newHandle);
    if (!entry) return;
    setSocials((prev) => [...prev.filter((s) => s.platform !== entry.platform), entry]);
    setNewHandle('');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await adminApi.updateProfile({
        nickname: nickname.trim() || null,
        bio: bio.trim() || null,
        avatar,
        banner,
        socials,
      });
      onUpdated(updated);
      onNotify('ok', 'Author profile saved.');
      onClose();
    } catch (err: any) {
      onNotify('err', err.message || 'Could not save profile.');
    } finally {
      setSaving(false);
    }
  };

  const busy = saving || uploading !== null;
  const activePlatform = PLATFORMS.find((p) => p.platform === newPlatform) || PLATFORMS[0];

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="EDIT AUTHOR PROFILE" size="md">
      <div className="profile-modal-body">
        <input
          ref={avatarRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          className="hidden-file-input"
          onChange={(e) => void handleUpload(e, 'avatar')}
        />
        <input
          ref={bannerRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          className="hidden-file-input"
          onChange={(e) => void handleUpload(e, 'banner')}
        />

        <CreatorProfileCard
          address={primaryAddress}
          nickname={nickname}
          avatar={avatar}
          bio={bio}
          banner={banner}
          socials={socials}
          isAdmin={user.isAdmin}
          isWriter={user.isWriter}
          uploading={uploading}
          onUploadBanner={() => bannerRef.current?.click()}
          onRemoveBanner={() => setBanner(null)}
          onUploadAvatar={() => avatarRef.current?.click()}
          onRemoveAvatar={() => setAvatar(null)}
        />

        <div className="cyber-input-wrap">
          <label className="cyber-input-label" htmlFor="profile-nickname">
            DISPLAY NAME
          </label>
          <input
            id="profile-nickname"
            type="text"
            autoFocus
            className="cyber-input-field"
            value={nickname}
            maxLength={50}
            placeholder="ENTER DISPLAY NAME..."
            onChange={(e) => setNickname(e.target.value)}
          />
        </div>

        <div className="cyber-input-wrap">
          <div className="profile-modal-label-row">
            <label className="cyber-input-label" htmlFor="profile-bio">
              BIO
            </label>
            <span className={`profile-modal-char-count ${bio.length >= 260 ? 'near-limit' : ''}`}>
              {bio.length} / 280
            </span>
          </div>
          <textarea
            id="profile-bio"
            className="cyber-input-field"
            rows={2}
            maxLength={280}
            value={bio}
            placeholder="Short author bio shown under your stories..."
            onChange={(e) => setBio(e.target.value.slice(0, 280))}
          />
        </div>

        <div className="cyber-input-wrap">
          <span className="cyber-input-label">SOCIAL LINKS</span>
          {socials.length > 0 && (
            <div className="social-editor-list">
              {socials.map((item) => (
                <div key={item.platform} className="social-editor-row">
                  <Link2 size={13} aria-hidden="true" />
                  <span className="social-editor-plat">{item.platform.toUpperCase()}</span>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="social-editor-val"
                  >
                    {item.handle}
                  </a>
                  <button
                    type="button"
                    className="menu-icon-btn"
                    onClick={() => setSocials((prev) => prev.filter((s) => s.platform !== item.platform))}
                    aria-label={`Remove ${item.platform}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="social-editor-add">
            <Select
              value={newPlatform}
              onValueChange={(val) => setNewPlatform(val as SocialRecord['platform'])}
            >
              <SelectTrigger aria-label="Social platform">{activePlatform.label}</SelectTrigger>
              <SelectContent sheetTitle="SOCIAL PLATFORM">
                {PLATFORMS.map((p) => (
                  <SelectItem key={p.platform} value={p.platform}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <input
              type="text"
              className="cyber-input-field"
              value={newHandle}
              placeholder={activePlatform.placeholder}
              onChange={(e) => setNewHandle(e.target.value)}
              onCompositionEnd={imeGuard.onCompositionEnd}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (imeGuard.isComposing(e)) return;
                  addSocial();
                }
              }}
            />
            <Button variant="ghost" size="sm" onClick={addSocial}>
              <Plus size={13} /> ADD
            </Button>
          </div>
        </div>

        <div className="profile-modal-actions">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            CANCEL
          </Button>
          <Button variant="primary" size="sm" onClick={() => void handleSave()} disabled={busy}>
            {saving ? 'SAVING…' : 'SAVE PROFILE'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
