import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { useAuth } from '@/hooks/useAuth';
import { libraryAccessApi } from '@/service/library-access.api';
import { suspendLibraryWorkspaceAccess } from '@/features/workspace-resource-release';
import { LIBRARY_ACCESS_RECHECK_EVENT, type LibraryAccessState } from '@/shared/library-access-lock';
import { useI18n } from '@/shared/i18n/react';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { takeLibraryCardAccess } from './library-card-entry';

type GateError = 'invalid' | 'access-check-failed' | 'unlock-failed';
type GateState = { access?: LibraryAccessState; error?: GateError };

const errorMessages = {
  invalid: 'request.library.invalid',
  'access-check-failed': 'request.library.accessCheckFailed',
  'unlock-failed': 'request.library.unlockFailed',
} as const;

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

type GateProps = { children: ReactNode; fallback?: ReactNode };

export function LibraryAccessGate(props: GateProps) {
  const { id } = useParams();
  const { pathname } = useLocation();
  const { user } = useAuth();
  return <LibraryGate key={`${user?.id}:${pathname}`} userId={user?.id} libraryId={Number(id)} {...props} />;
}

function LibraryGate({ children, fallback = null, libraryId, userId }: GateProps & { libraryId: number; userId?: number }) {
  const navigate = useNavigate();
  const { key } = useLocation();
  const navigationType = useNavigationType();
  const entryRoute = useRef({ key, isPush: navigationType === 'PUSH' });
  const { t } = useI18n();
  const [view, setView] = useState<GateState>({});
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const verifying = useRef(false);
  const authorized = useRef(false);
  const [attempt, setAttempt] = useState(0);

  // Consume a checked card before paint so a warm return never flashes a placeholder.
  useLayoutEffect(() => {
    if (!Number.isSafeInteger(libraryId) || libraryId <= 0) {
      setView({ error: 'invalid' });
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
        if (request === generation.current) setView(current => current.access ? current : { error: 'access-check-failed' });
      });
    };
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
    const checked = takeLibraryCardAccess(libraryId, userId, entryRoute.current.key, entryRoute.current.isPush);
    if (checked) {
      authorized.current = true;
      setView({ access: checked });
    } else if (!authorized.current) refresh();
    return () => {
      generation.current += 1;
      unsubscribe?.();
      window.removeEventListener('focus', refresh);
      window.removeEventListener(LIBRARY_ACCESS_RECHECK_EVENT, refresh);
    };
  }, [attempt, libraryId, userId]);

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
        runtimeLogger.warn('Library unlock failed', error);
        setView(previous => ({ ...previous, error: 'unlock-failed' }));
      }
    } finally {
      if (request === generation.current) {
        setBusy(false);
        verifying.current = false;
      }
    }
  }

  if (view.access?.unlocked) return <>{children}</>;
  if (!view.access && !view.error) return fallback;

  const locked = view.access?.accessLocked === true;
  const canUnlock = locked && view.access?.supported;
  return <Gate aria-busy={busy}>
    <div className="lock-content">
      {locked && <OutlineIcon name="lock" variant="rounded" />}
      <h1>{locked ? t('request.error.libraryLocked') : t('request.library.unavailable')}</h1>
      {view.error ? <p role="alert">{t(errorMessages[view.error])}</p> : locked && <p>{canUnlock ? t('request.library.verifyMac') : t('request.library.useOriginalMac')}</p>}
      <div className="lock-actions">
        <ThemeButton onClick={() => navigate('/libraries')}>{t('request.library.back')}</ThemeButton>
        {canUnlock && <ThemeButton $variant="primary" onClick={() => void unlock()} disabled={busy}>{busy ? t('request.library.verifying') : t('request.library.unlock')}</ThemeButton>}
        {!locked && view.error && <ThemeButton $variant="primary" onClick={() => {
          setView({});
          setAttempt(value => value + 1);
        }}>{t('request.library.retry')}</ThemeButton>}
      </div>
    </div>
  </Gate>;
}
