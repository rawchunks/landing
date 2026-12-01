import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ThirdwebProvider,
  useActiveAccount,
  useActiveWallet,
  useAutoConnect,
  useConnectModal,
} from 'thirdweb/react';
import type { ThirdwebClient } from 'thirdweb';
import { LogOut, Shield } from 'lucide-react';
import { adminApi, type AdminPost, type User } from '../../lib/admin';
import {
  BUILD_THIRDWEB_CLIENT_ID,
  createEditorialWallets,
  establishSession,
  getThirdwebClient,
  logoutSession,
  readIdentityCookie,
  thirdwebTheme,
} from '../../lib/auth';
import { rawchunksOAuthBridge } from '../../lib/oauth';
import { href, SITE } from '../../lib/site';
import { Button } from '../ui/button';
import { ToastStack, type Notice } from '../ui/toast';
import { Compose } from './compose';
import { shortAddress } from './profile';
import { Shell, type Tab } from './shell';
import { Stories } from './stories';
import { Team } from './team';

function AutoReconnect({
  client,
  wallets,
}: {
  client: ThirdwebClient;
  wallets: ReturnType<typeof createEditorialWallets>;
}) {
  useAutoConnect({ client, wallets, timeout: 15000 });
  return null;
}

function StudioInner({
  wallets,
  clientId,
  onClientId,
}: {
  wallets: ReturnType<typeof createEditorialWallets>;
  clientId: string;
  onClientId: (id: string) => void;
}) {
  const account = useActiveAccount();
  const wallet = useActiveWallet();
  const { connect, isConnecting } = useConnectModal();
  const client = useMemo(() => getThirdwebClient(clientId), [clientId]);

  const cached = useMemo(() => readIdentityCookie(), []);
  const [user, setUser] = useState<User | null>(() =>
    cached
      ? {
          evmAddress: cached.evmAddress || '',
          svmAddress: cached.svmAddress || '',
          nickname: cached.nickname,
          avatar: cached.avatar,
          isAdmin: cached.isAdmin,
          isWriter: cached.isWriter,
        }
      : null,
  );
  const [authState, setAuthState] = useState<'checking' | 'signed-out' | 'forbidden' | 'ready'>(() =>
    cached && (cached.isAdmin || cached.isWriter) ? 'ready' : 'checking',
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [tab, setTab] = useState<Tab>('write');
  const [posts, setPosts] = useState<AdminPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [editing, setEditing] = useState<AdminPost | null>(null);
  const [toasts, setToasts] = useState<Notice[]>([]);

  const syncedAccountRef = useRef<string | null>(null);
  const toastIdRef = useRef(0);

  const notify = useCallback((kind: 'ok' | 'err' | 'info', text: string) => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  useEffect(() => {
    rawchunksOAuthBridge();
  }, []);

  const loadPosts = useCallback(async () => {
    setLoadingPosts(true);
    try {
      const data = await adminApi.listPosts();
      setPosts(data.posts || []);
    } catch {
      // Session verification handles unauthenticated states
    } finally {
      setLoadingPosts(false);
    }
  }, []);

  const verifyCookieSession = useCallback(async () => {
    try {
      const me = await adminApi.me();
      if (me.thirdwebClientId) onClientId(me.thirdwebClientId);
      if (me.authenticated && me.user) {
        setUser(me.user);
        if (me.authorized) {
          setAuthState('ready');
          void loadPosts();
        } else {
          setAuthState('forbidden');
        }
      } else {
        setUser(null);
        setAuthState('signed-out');
      }
    } catch {
      setAuthState('signed-out');
    }
  }, [loadPosts, onClientId]);

  useEffect(() => {
    void verifyCookieSession();
  }, [verifyCookieSession]);

  const completeWalletSignIn = useCallback(
    async (w: ReturnType<typeof useActiveWallet>, acc: ReturnType<typeof useActiveAccount>) => {
      const addr = acc?.address?.trim();
      if (!addr || !w) return;
      const key = addr.toLowerCase();
      if (syncedAccountRef.current === key) return;
      syncedAccountRef.current = key;
      setSigningIn(true);
      setAuthError(null);
      try {
        const res = await establishSession(w, acc ?? null);
        if (res?.user) setUser(res.user);
        if (res?.authorized) {
          setAuthState('ready');
          void loadPosts();
        } else {
          setAuthState('forbidden');
        }
      } catch (err: any) {
        syncedAccountRef.current = null;
        setAuthError(err.message || 'Sign-in could not be verified.');
        setAuthState('signed-out');
      } finally {
        setSigningIn(false);
      }
    },
    [loadPosts],
  );

  useEffect(() => {
    if (!account?.address || !wallet || authState === 'ready' || authState === 'checking') return;
    void completeWalletSignIn(wallet, account);
  }, [account, wallet, authState, completeWalletSignIn]);

  const handleConnect = async () => {
    let activeClient = client;
    if (!activeClient) {
      const me = await adminApi.me().catch(() => null);
      if (me?.thirdwebClientId) {
        onClientId(me.thirdwebClientId);
        activeClient = getThirdwebClient(me.thirdwebClientId);
      }
    }
    if (!activeClient) {
      setAuthError('Could not reach authentication service.');
      return;
    }
    setAuthError(null);
    syncedAccountRef.current = null;
    try {
      if (wallet) await wallet.disconnect().catch(() => {});
      const connectedWallet = await connect({
        client: activeClient,
        wallets,
        theme: thirdwebTheme,
        size: 'compact',
        title: 'RAWCHUNKS',
        showThirdwebBranding: false,
      });
      const connectedAccount = connectedWallet?.getAccount?.();
      if (connectedWallet && connectedAccount) {
        await completeWalletSignIn(connectedWallet, connectedAccount);
      }
    } catch (err: any) {
      if (err?.message && !/closed|cancel/i.test(err.message)) {
        setAuthError(err.message);
      }
    }
  };

  const handleLogout = async () => {
    syncedAccountRef.current = null;
    try {
      await wallet?.disconnect();
    } catch {
      /* ignore */
    }
    await logoutSession();
    setUser(null);
    setPosts([]);
    setEditing(null);
    setAuthState('signed-out');
  };

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const p of posts) {
      for (const t of p.tags) set.add(t);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [posts]);

  const handleTogglePublish = async (post: AdminPost) => {
    const nextStatus = post.status === 'published' ? 'draft' : 'published';
    try {
      const updated = await adminApi.updatePost(post.id, { status: nextStatus });
      setPosts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      if (editing?.id === updated.id) setEditing(updated);
      notify('ok', nextStatus === 'published' ? 'Story published live.' : 'Moved to drafts.');
    } catch (err: any) {
      notify('err', err.message || 'Could not update story status.');
    }
  };

  const handleDelete = async (post: AdminPost) => {
    try {
      await adminApi.deletePost(post.id);
      setPosts((prev) => prev.filter((item) => item.id !== post.id));
      if (editing?.id === post.id) setEditing(null);
      notify('ok', 'Story deleted.');
    } catch (err: any) {
      notify('err', err.message || 'Could not delete story.');
    }
  };

  if (authState === 'checking' || signingIn) {
    return (
      <div className="app-viewport">
        <div className="auth-gate">
          <div className="auth-gate-card">
            <img src={href('brand/logo.webp')} alt="Rawchunks" width={1180} height={176} className="auth-gate-logo" />
            <p className="auth-gate-copy">
              {signingIn ? 'Verifying session…' : 'Checking session…'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (authState === 'signed-out') {
    return (
      <div className="app-viewport">
        <div className="auth-gate">
          <div className="auth-gate-card">
            <img src={href('brand/logo.webp')} alt="Rawchunks" width={1180} height={176} className="auth-gate-logo" />
            <h1 className="auth-gate-title">Sign in</h1>
            <p className="auth-gate-copy">
              Connect your Rawchunks account to write stories and manage your author profile.
            </p>
            {authError && <p className="auth-gate-error">{authError}</p>}
            <div className="auth-gate-actions">
              <Button variant="primary" size="md" disabled={isConnecting} onClick={() => void handleConnect()}>
                {isConnecting ? 'OPENING SIGN-IN…' : 'SIGN IN WITH RAWCHUNKS'}
              </Button>
            </div>
            <a className="auth-gate-back" href={SITE.base}>
              ← Return to blog
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (authState === 'forbidden' && user) {
    return (
      <div className="app-viewport">
        <div className="auth-gate">
          <div className="auth-gate-card">
            <img src={href('brand/logo.webp')} alt="Rawchunks" width={1180} height={176} className="auth-gate-logo" />
            <Shield size={22} color="#ffaa00" aria-hidden="true" />
            <h1 className="auth-gate-title">Access restricted</h1>
            <p className="auth-gate-copy">
              Signed in as{' '}
              <strong>{user.nickname || shortAddress(user.evmAddress || user.svmAddress)}</strong>.
              Writer or admin access is required.
            </p>
            <div className="auth-gate-actions">
              <Button variant="primary" size="sm" href={SITE.base}>
                RETURN TO BLOG
              </Button>
              <Button variant="danger" size="sm" onClick={() => void handleLogout()}>
                <LogOut size={13} /> SIGN OUT
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <>
      <Shell
        tab={tab}
        onTab={(next) => {
          if (next === 'team' && !user.isAdmin) return;
          setTab(next);
        }}
        user={user}
        onUserUpdated={setUser}
        onLogout={() => void handleLogout()}
        onNotify={notify}
      >
        <div className="editor-pane" hidden={tab !== 'write'}>
          <Compose
            post={editing}
            allTags={allTags}
            user={user}
            isActive={tab === 'write'}
            onBackToStories={() => setTab('stories')}
            onSaved={(saved) => {
              setEditing(saved);
              setPosts((prev) => {
                const exists = prev.some((p) => p.id === saved.id);
                return exists
                  ? prev.map((p) => (p.id === saved.id ? saved : p))
                  : [saved, ...prev];
              });
            }}
            onDeleted={(id) => {
              setPosts((prev) => prev.filter((p) => p.id !== id));
              setEditing(null);
              setTab('stories');
            }}
            onNewStory={() => setEditing(null)}
            onNotify={notify}
          />
        </div>

        {tab === 'stories' && (
          <Stories
            posts={posts}
            allTags={allTags}
            loading={loadingPosts}
            user={user}
            onEdit={(post) => {
              setEditing(post);
              setTab('write');
            }}
            onNew={() => {
              setEditing(null);
              setTab('write');
            }}
            onTogglePublish={handleTogglePublish}
            onDelete={handleDelete}
          />
        )}

        {tab === 'team' && user.isAdmin && <Team currentUser={user} onNotify={notify} />}
      </Shell>

      <ToastStack
        items={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
      />
    </>
  );
}

export function Studio() {
  const wallets = useMemo(() => createEditorialWallets(), []);
  const [clientId, setClientId] = useState(BUILD_THIRDWEB_CLIENT_ID);
  const client = useMemo(() => getThirdwebClient(clientId), [clientId]);
  return (
    <ThirdwebProvider>
      {client && <AutoReconnect client={client} wallets={wallets} />}
      <StudioInner wallets={wallets} clientId={clientId} onClientId={setClientId} />
    </ThirdwebProvider>
  );
}
