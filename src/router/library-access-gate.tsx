import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { useAuth } from '@/hooks/useAuth';
import { libraryAccessApi } from '@/service/library-access.api';
import { suspendLibraryWorkspaceAccess } from '@/features/workspace-resource-release';
import { LIBRARY_ACCESS_RECHECK_EVENT, type LibraryAccessState } from '@/shared/library-access-lock';

type GateState = { access?: LibraryAccessState; error?: string };

const Gate = styled.main`
  flex: 1;
  display: grid;
  place-items: center;
  min-height: 100vh;
  color: var(--app-text);
  background: var(--app-bg);
  -webkit-app-region: drag;

  .lock-content {
    max-width: min(400px, 90vw);
    text-align: center;
    -webkit-app-region: no-drag;
  }

  h1 { margin: 12px 0 8px; font-size: 18px; }
  p { margin: 0 0 16px; font-size: 13px; color: var(--app-text-secondary); }
  .lock-actions { display: flex; justify-content: center; gap: 8px; }
`;

export function LibraryAccessGate({ children }: { children: ReactNode }) {
  const { id } = useParams();
  const { user } = useAuth();
  return <LibraryGate key={`${user?.id}:${id}`} libraryId={Number(id)}>{children}</LibraryGate>;
}

function LibraryGate({ children, libraryId }: { children: ReactNode; libraryId: number }) {
  const navigate = useNavigate();
  const [view, setView] = useState<GateState>({});
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const verifying = useRef(false);
  const authorized = useRef(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!Number.isSafeInteger(libraryId) || libraryId <= 0) {
      setView({ error: '仓库不存在' });
      return;
    }
    const refresh = () => {
      if (verifying.current) return;
      const request = ++generation.current;
      void libraryAccessApi.status(libraryId).then(access => {
        if (request !== generation.current) return;
        if (!access.unlocked && authorized.current) void suspendLibraryWorkspaceAccess(libraryId);
        authorized.current = access.unlocked;
        setView({ access });
      }).catch(() => {
        if (request === generation.current) setView(current => current.access ? current : { error: '无法确认仓库访问状态' });
      });
    };
    refresh();
    const unsubscribe = libraryAccessApi.onRelock(ids => {
      if (!ids.includes(libraryId)) return;
      generation.current += 1;
      verifying.current = false;
      authorized.current = false;
      setBusy(false);
      setView({ access: { supported: libraryAccessApi.canVerify(), accessLocked: true, unlocked: false } });
    });
    window.addEventListener('focus', refresh);
    window.addEventListener(LIBRARY_ACCESS_RECHECK_EVENT, refresh);
    return () => {
      generation.current += 1;
      unsubscribe?.();
      window.removeEventListener('focus', refresh);
      window.removeEventListener(LIBRARY_ACCESS_RECHECK_EVENT, refresh);
    };
  }, [attempt, libraryId]);

  async function unlock() {
    if (verifying.current) return;
    verifying.current = true;
    setBusy(true);
    setView(previous => ({ ...previous, error: undefined }));
    const request = ++generation.current;
    try {
      const access = await libraryAccessApi.verify(libraryId, 'unlock');
      if (access && request === generation.current) {
        authorized.current = access.unlocked;
        setView({ access });
      }
    } catch (error) {
      if (request === generation.current) {
        setView(previous => ({ ...previous, error: error instanceof Error ? error.message : '解锁失败' }));
      }
    } finally {
      if (request === generation.current) {
        setBusy(false);
        verifying.current = false;
      }
    }
  }

  if (view.access?.unlocked) return <>{children}</>;
  if (!view.access && !view.error) return null;

  const locked = view.access?.accessLocked === true;
  const canUnlock = locked && view.access?.supported;
  return <Gate aria-busy={busy}>
    <div className="lock-content">
      {locked && <OutlineIcon name="lock" variant="rounded" />}
      <h1>{locked ? '仓库已锁定' : '暂时无法打开仓库'}</h1>
      {view.error ? <p role="alert">{view.error}</p> : locked && <p>{canUnlock ? '使用 macOS 系统验证后进入。' : '请在设置此仓库锁的 Mac 上解锁。'}</p>}
      <div className="lock-actions">
        <ThemeButton onClick={() => navigate('/libraries')}>返回仓库</ThemeButton>
        {canUnlock && <ThemeButton $variant="primary" onClick={() => void unlock()} disabled={busy}>{busy ? '验证中…' : '解锁仓库'}</ThemeButton>}
        {!locked && view.error && <ThemeButton $variant="primary" onClick={() => {
          setView({});
          setAttempt(value => value + 1);
        }}>重试</ThemeButton>}
      </div>
    </div>
  </Gate>;
}
