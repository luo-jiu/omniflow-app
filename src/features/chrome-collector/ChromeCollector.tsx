import { useLayoutEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { captureUploadOwner } from '@/modules/upload-center/services/upload-owner';
import { registerAuthSessionRuntime } from '@/service/auth-session-release';
import { auth } from '@/utils/auth';
import type { CollectorReply } from '@/shared/chrome-collector';
import type { createCollection } from './collection';

export default function ChromeCollector() {
  const { user, loading } = useAuth();
  const accountId = Number(user?.id);
  const username = user?.username;
  const navigate = useNavigate();
  const route = useRef(navigate);
  useLayoutEffect(() => { route.current = navigate; }, [navigate]);

  useLayoutEffect(() => {
    const bridge = window.electronChromeCollector;
    if (!bridge || loading || !username || !Number.isSafeInteger(accountId) || accountId <= 0 || !auth.getToken()) return;
    const sessionId = crypto.randomUUID();
    const owner = captureUploadOwner();
    let active = true;
    let queue: ReturnType<typeof createCollection> | undefined;
    const current = () => active && owner.current() && username === auth.getUsername()
      && accountId === Number(auth.getUserInfo()?.id);

    const unlisten = bridge.onRequest(({ callId, sessionId: requested, accountScope, command }) => {
      const handle = async (): Promise<CollectorReply> => {
        if (!current() || sessionId !== requested) return { ok: false, error: 'sessionChanged' };
        if (!queue) {
          const { createCollection } = await import('./collection');
          if (!current()) return { ok: false, error: 'sessionChanged' };
          queue ??= createCollection(bridge, current, () => route.current);
        }
        return queue.handle(accountScope, command);
      };
      void handle()
        .catch(() => ({ ok: false, error: 'internalError' } as const))
        .then(result => bridge.reply(callId, result)).catch(() => false);
    });
    void bridge.bind({ accountId, username, sessionId }).catch(() => false);
    const stop = () => {
      if (!active) return;
      active = false;
      unlisten();
      queue?.dispose();
      void bridge.bind(null).catch(() => false);
    };
    const unregister = registerAuthSessionRuntime({ dispose: stop });
    return () => { unregister(); stop(); };
  }, [accountId, loading, username]);
  return null;
}
