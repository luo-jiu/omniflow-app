import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { useWorkspaceModalHost } from '@/components/ui/use-workspace-modal-host';
import { useI18n } from '@/shared/i18n/react';
import { loadActivitySummary } from './services/activity-store';
import { activityScope } from './services/activity.api';
import { saveActivityMark } from './controls';
import type { ActivityAnchor, ActivityTarget } from './types';

const MarksPage = lazy(() => import('./marks/MarksPage'));
const CompactModal = lazy(() => import('@/components/ui/compact-modal').then(module => ({ default: module.CompactModal })));

const MarkButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  flex: none;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  -webkit-app-region: no-drag;
  &:hover, &:focus-visible { background: var(--app-hover-bg); }
  ${focusVisibleStyles}
`;

export function ActivityMarkButton({ target, anchor, mode, className, style }: {
  target: ActivityTarget;
  anchor: ActivityAnchor | (() => ActivityAnchor | undefined);
  mode?: 'text' | 'sheet';
  className?: string;
  style?: CSSProperties;
}) {
  const { t } = useI18n();
  const { tabId } = useWorkspaceViewerInput();
  const [pending, setPending] = useState(false);
  const { libraryId, workId, itemId } = target;
  const scope = activityScope(libraryId);
  const [viewing, setViewing] = useState<{ scope: string; workId: number }>();
  const visible = !!scope && viewing?.scope === scope && viewing.workId === workId;
  const close = () => setViewing(undefined);
  const modal = useWorkspaceModalHost(visible, close);
  useEffect(() => { setViewing(undefined); }, [scope, workId]);
  const [source, setSource] = useState<{ scope: string; itemId: number; version: string }>();
  useEffect(() => {
    let disposed = false;
    if (scope) void loadActivitySummary(libraryId, itemId).then(row => {
      if (!disposed && row) setSource({ scope, itemId, version: row.version });
    });
    return () => { disposed = true; };
  }, [scope, libraryId, itemId]);
  return <>
    <MarkButton type="button" className={className} style={style} aria-label={t('activity.addMark')}
      title={t('activity.addMark')} disabled={pending} onMouseDown={event => event.preventDefault()}
      onClick={event => {
        event.stopPropagation();
        const current = typeof anchor === 'function' ? anchor() : anchor;
        if (scope !== activityScope(libraryId)) return;
        const version = source?.scope === scope && source.itemId === itemId ? source.version : undefined;
        setPending(true);
        void saveActivityMark(target, current, t, version).finally(() => setPending(false));
      }}>
      <OutlineIcon name="bookmark" inheritColor />
    </MarkButton>
    <MarkButton type="button" className={className} style={{ width: 24, minWidth: 24 }}
      aria-label={t('marks.inWork')} title={t('marks.inWork')} aria-haspopup="dialog" aria-expanded={visible}
      onClick={event => {
        event.stopPropagation();
        if (scope && scope === activityScope(libraryId)) setViewing({ scope, workId });
      }}>
      <OutlineIcon name="chevron-down" inheritColor />
    </MarkButton>
    {visible && <Suspense fallback={null}>
      <CompactModal {...modal} centered visible title={t('marks.inWork')}
        width="min(520px, calc(100vw - 24px))" footer={null}>
        <MarksPage libraryId={libraryId} workId={workId} mode={mode} active revision={0}
          onOpen={async (mark, isCurrent, prepare) => {
            if (!isCurrent() || scope !== activityScope(libraryId) || mark.workId !== workId) return false;
            prepare(tabId);
            close();
            return true;
          }} />
      </CompactModal>
    </Suspense>}
  </>;
}
