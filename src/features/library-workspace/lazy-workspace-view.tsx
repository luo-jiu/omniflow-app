import { lazy, Suspense, useState, type ComponentType, type MouseEvent } from 'react';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { flushWindowTextDrafts } from '@/features/file-viewer/services/text-edit-lease';
import { confirmLocalEdits } from '@/features/file-viewer/services/local-text-edits';
import { useI18n } from '@/shared/i18n/react';

export function lazyWorkspaceView<Props extends object>(
  load: () => Promise<{ default: ComponentType<Props> }>,
  loadingAttributes?: Record<`data-${string}`, string | boolean>,
) {
  function LoadingView() {
    const { t } = useI18n();
    return <div {...loadingAttributes} role="status" aria-busy="true" aria-label={t('common.loadingView')} />;
  }
  function FailedView() {
    const { t } = useI18n();
    const [drafts, setDrafts] = useState<'idle' | 'saving' | 'failed'>('idle');
    async function reload(event: MouseEvent<HTMLButtonElement>) {
      const button = event.currentTarget;
      setDrafts('saving');
      const saved = await flushWindowTextDrafts().catch(() => false);
      if (!button.isConnected) return;
      // Detached file panes are portals. Reload the renderer that imported the module.
      if (!saved) setDrafts('failed');
      else if (await confirmLocalEdits()) window.location.reload();
      else setDrafts('idle');
    }
    return <div>
      <p role="alert">{t('common.viewLoadFailed')}</p>
      {drafts === 'failed' && <p role="alert">{t('viewer.text.draftPersistFailed')}</p>}
      <ThemeButton disabled={drafts === 'saving'} onClick={reload}>{t('common.reloadWorkspace')}</ThemeButton>
    </div>;
  }
  const View = lazy(async () => {
    try {
      const { default: Loaded } = await load();
      return { default: ({ viewProps }: { viewProps: Props }) => <Loaded {...viewProps} /> };
    } catch {
      // Chromium caches failed module URLs for the life of this document.
      // Keep other panes usable until the user chooses to reload the window.
      return { default: FailedView };
    }
  });
  return function WorkspaceView(props: Props) {
    return <Suspense fallback={<LoadingView />}><View viewProps={props} /></Suspense>;
  };
}
