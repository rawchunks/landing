import { SITE } from './site';

export type OAuthProvider = 'google' | 'github' | 'discord' | 'x' | 'telegram';

export interface VerifiedSocial {
  platform: OAuthProvider;
  providerId: string;
  providerUserId: string;
  handle: string;
  url: string;
  email?: string | null;
  name?: string | null;
  avatar?: string | null;
}

const THIRDWEB_LOGIN_REGEX =
  /^https:\/\/embedded-wallet\.thirdweb\.com\/api\/[^/]+\/login\/(google|github|discord|x|telegram)(?:\?|$)/i;

let bridgeInstalled = false;

export function rawchunksOAuthBridge(): void {
  if (bridgeInstalled || typeof window === 'undefined') return;
  bridgeInstalled = true;

  const originalOpen = window.open.bind(window);
  window.open = function (url?: string | URL, target?: string, features?: string): WindowProxy | null {
    if (!url) return originalOpen(url, target, features);
    const str = typeof url === 'string' ? url : url.toString();
    const match = str.match(THIRDWEB_LOGIN_REGEX);
    if (!match) return originalOpen(url, target, features);

    const provider = match[1].toLowerCase();
    try {
      const parsed = new URL(str);
      const clientId = parsed.searchParams.get('clientId') || '';
      const next = new URL(`${SITE.api}/api/oauth/${provider}/start`);
      if (clientId) next.searchParams.set('clientId', clientId);
      if (window.location?.origin) next.searchParams.set('origin', window.location.origin);
      return originalOpen(next.toString(), target, features);
    } catch {
      return originalOpen(url, target, features);
    }
  };

  let expectedApiOrigin: string | null = null;
  try {
    expectedApiOrigin = new URL(SITE.api).origin;
  } catch {
    expectedApiOrigin = null;
  }

  window.addEventListener('message', (event: MessageEvent) => {
    if (!expectedApiOrigin || event.origin !== expectedApiOrigin) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.source !== 'rawchunks-oauth') return;
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://embedded-wallet.thirdweb.com',
        data: {
          eventType: data.eventType,
          authResult: data.authResult,
          errorString: data.errorString,
        },
      }),
    );
  });
}
