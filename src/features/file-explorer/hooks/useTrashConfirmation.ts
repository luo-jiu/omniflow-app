import { useEffect, useLayoutEffect, useRef } from 'react';
import { openCompactConfirm } from '@/components/ui/compact-confirm';
import type { Translate } from '@/shared/i18n';

type TrashAction = { kind: 'delete'; name: string } | { kind: 'clear'; count: number };

function confirmationText(t: Translate, action: TrashAction) {
  return {
    title: action.kind === 'delete' ? t('trash.deleteConfirm') : t('trash.clearConfirm'),
    content: action.kind === 'delete'
      ? t('trash.deleteDescription', { name: action.name })
      : t('trash.clearDescription', { count: action.count }),
    okText: action.kind === 'delete' ? t('trash.delete') : t('trash.clear'),
    cancelText: t('trash.cancel'),
  };
}

export function useTrashConfirmation(t: Translate) {
  const dialogs = useRef(new Map<ReturnType<typeof openCompactConfirm>, TrashAction>());
  useLayoutEffect(() => {
    for (const [modal, action] of dialogs.current) modal.update({ type: 'confirm', ...confirmationText(t, action) });
  }, [t]);
  useEffect(() => {
    const activeDialogs = dialogs.current;
    return () => {
      for (const modal of activeDialogs.keys()) modal.destroy();
      activeDialogs.clear();
    };
  }, []);
  return (action: TrashAction, onOk: () => Promise<void>) => {
    const modal = openCompactConfirm({
      ...confirmationText(t, action),
      bodyStyle: { overflowWrap: 'anywhere', maxHeight: '50vh', overflowY: 'auto' },
      okType: 'danger',
      onOk,
      afterClose: () => { dialogs.current.delete(modal); },
    });
    dialogs.current.set(modal, action);
  };
}
