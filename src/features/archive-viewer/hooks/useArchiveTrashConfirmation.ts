import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { openCompactConfirm } from '@/components/ui/compact-confirm';
import type { MessageKey, Translate } from '@/shared/i18n';

type TrashTarget = { name: string; emptyName: MessageKey };

function confirmationText(t: Translate, { name, emptyName }: TrashTarget) {
  return {
    title: t('files.delete.title'),
    content: t('archive.delete.confirm', { name: name || t(emptyName) }),
    okText: t('files.menu.delete'),
    cancelText: t('common.cancel'),
    okButtonProps: { theme: 'solid' as const, type: 'danger' as const, 'aria-label': t('files.menu.delete') },
    cancelButtonProps: { 'aria-label': t('common.cancel') },
  };
}

export function useArchiveTrashConfirmation(t: Translate, scope: string) {
  const dialogs = useRef(new Map<ReturnType<typeof openCompactConfirm>, TrashTarget>());
  useLayoutEffect(() => {
    for (const [dialog, target] of dialogs.current) {
      dialog.update({ type: 'confirm', ...confirmationText(t, target) });
    }
  }, [t]);
  useEffect(() => {
    const activeDialogs = dialogs.current;
    return () => {
      for (const dialog of activeDialogs.keys()) dialog.destroy();
      activeDialogs.clear();
    };
  }, [scope]);
  return useCallback((target: TrashTarget, onOk: () => Promise<void>) => {
    const dialog = openCompactConfirm({
      ...confirmationText(t, target),
      centered: true,
      onOk,
      afterClose: () => { dialogs.current.delete(dialog); },
    });
    dialogs.current.set(dialog, target);
  }, [t]);
}
