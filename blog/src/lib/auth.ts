import { createThirdwebClient, type ThirdwebClient } from 'thirdweb';
import { darkTheme } from 'thirdweb/react';
import { createWallet, inAppWallet } from 'thirdweb/wallets';
import type { Account, Wallet } from 'thirdweb/wallets';
import { SITE } from './site';

const SESSION_STORAGE_KEY = 'rc_blog_session';

export const BUILD_THIRDWEB_CLIENT_ID =
  ((import.meta as any).env?.VITE_THIRDWEB_CLIENT_ID || '').trim();

const clientCache = new Map<string, ThirdwebClient>();

export function getThirdwebClient(clientId?: string | null): ThirdwebClient | null {
  const id = (clientId || BUILD_THIRDWEB_CLIENT_ID || '').trim();
  if (!id) return null;
  let existing = clientCache.get(id);
  if (!existing) {
    existing = createThirdwebClient({ clientId: id });
    clientCache.set(id, existing);
  }
  return existing;
}

export const thirdwebTheme = darkTheme({
  colors: {
    primaryButtonBg: '#00ff41',
    primaryButtonText: '#050505',
    accentButtonBg: '#00ff41',
    accentButtonText: '#050505',
    accentText: '#00ff41',
    borderColor: 'rgba(0, 255, 65, 0.25)',
    separatorLine: 'rgba(255, 255, 255, 0.08)',
    modalBg: '#09090e',
    modalOverlayBg: 'rgba(0, 0, 0, 0.88)',
    inputAutofillBg: '#101016',
    secondaryButtonBg: '#101016',
    secondaryButtonHoverBg: '#181824',
    secondaryButtonText: '#ffffff',
    connectedButtonBg: '#09090e',
    connectedButtonBgHover: '#101016',
    secondaryText: '#888899',
    primaryText: '#ffffff',
    danger: '#ff0055',
    success: '#00ff41',
    selectedTextBg: 'rgba(0, 255, 65, 0.15)',
    selectedTextColor: '#00ff41',
    skeletonBg: '#15151b',
    tertiaryBg: '#09090e',
    tooltipBg: '#101016',
    tooltipText: '#ffffff',
    scrollbarBg: '#101016',
    secondaryIconColor: '#888899',
    secondaryIconHoverBg: '#181824',
    secondaryIconHoverColor: '#00ff41',
  },
  fontFamily: "var(--font-family, 'Courier New', Courier, monospace)",
});

export function createEditorialWallets() {
  return [
    inAppWallet({
      auth: {
        options: ['google', 'github', 'discord', 'x', 'farcaster', 'email', 'passkey'],
      },
    }),
    createWallet('io.metamask'),
    createWallet('com.coinbase.wallet'),
    createWallet('walletConnect'),
    createWallet('io.rabby'),
    createWallet('me.rainbow'),
  ];
}

export interface CachedIdentity {
  address: string;
  evmAddress: string | null;
  svmAddress: string | null;
  nickname: string | null;
  avatar: string | null;
  isAdmin: boolean;
  isWriter: boolean;
}

export function readIdentityCookie(): CachedIdentity | null {
  if (typeof document === 'undefined') return null;
  try {
    const match = document.cookie
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith('rc_identity='));
    if (!match) return null;
    const raw = decodeURIComponent(match.slice('rc_identity='.length));
    const parsed = JSON.parse(raw) as Partial<CachedIdentity>;
    if (!parsed?.address) return null;
    return {
      address: parsed.address,
      evmAddress: parsed.evmAddress ?? null,
      svmAddress: parsed.svmAddress ?? null,
      nickname: parsed.nickname ?? null,
      avatar: parsed.avatar ?? null,
      isAdmin: Boolean(parsed.isAdmin),
      isWriter: Boolean(parsed.isWriter),
    };
  } catch {
    return null;
  }
}

export function readStoredSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const token = window.localStorage.getItem(SESSION_STORAGE_KEY);
    return token && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

export function writeStoredSessionToken(token?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token && token.trim()) window.localStorage.setItem(SESSION_STORAGE_KEY, token.trim());
    else window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch { /* ignore */ }
}

function extractEmbeddedWalletToken(wallet: Wallet | null): string | null {
  const direct = (wallet as any)?.getAuthToken?.();
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const isInApp = Boolean(wallet && (wallet.id === 'inApp' || wallet.id === 'embedded' || wallet.id === 'smart'));
  if (isInApp && typeof window !== 'undefined') {
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith('walletToken-')) {
          const val = window.localStorage.getItem(key);
          if (val && val.trim()) return val.trim();
        }
      }
    } catch { /* ignore */ }
  }
  return null;
}

export async function establishSession(wallet: Wallet | null, account: Account | null) {
  const address = account?.address?.trim();
  if (!address) throw new Error('No connected wallet account');

  const authToken = extractEmbeddedWalletToken(wallet);
  if (authToken) {
    const res = await fetch(`${SITE.api}/api/auth/session`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'content-type': 'application/json',
        'x-session-user-address': address,
        'x-wallet-auth-token': authToken,
      },
      body: '{}',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to verify account session');
    if (typeof data.token === 'string') writeStoredSessionToken(data.token);
    return data;
  }

  const challengeRes = await fetch(`${SITE.api}/api/auth/challenge`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ address }),
  });
  const challenge = await challengeRes.json().catch(() => ({}));
  if (!challengeRes.ok || !challenge.message || !challenge.challengeToken) {
    throw new Error(challenge.error || 'Failed to start sign-in challenge');
  }

  const signature = await account!.signMessage({ message: challenge.message });
  const res = await fetch(`${SITE.api}/api/auth/session`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      address,
      message: challenge.message,
      signature,
      challengeToken: challenge.challengeToken,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to verify wallet signature');
  if (typeof data.token === 'string') writeStoredSessionToken(data.token);
  return data;
}

export async function logoutSession(): Promise<void> {
  writeStoredSessionToken(null);
  await fetch(`${SITE.api}/api/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  }).catch(() => {});
}
