import { useCallback, useLayoutEffect, useRef } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { getDesktopPlatform } from '@/platform';
import { useI18n } from '@/shared/i18n/react';
import { hasBlockingDialog, type LocalFileDropTarget } from './local-file-drop';
import { describeLocalFiles, type LocalFiles } from './open-local-files';
import { useLocalFileDrop } from './use-local-file-drop';

interface Options {
  workspace: Parameters<typeof useLocalFileDrop>[0]['workspace'];
  receiving: boolean;
  blocked?: boolean;
  menuEnabled?: boolean;
  onOpen: (files: LocalFiles, windowId: string, target: LocalFileDropTarget) => void;
}

const noWindows: string[] = [];

export function useLocalFileCommands({ workspace, receiving, blocked, menuEnabled = receiving, onOpen }: Options) {
  const { t } = useI18n();
  const { auxiliary, windowIds = noWindows } = workspace;
  const openPaths = (paths: string[], windowId = 'main', target: LocalFileDropTarget = { kind: 'body' }) => {
    const { files, skipped } = describeLocalFiles(paths);
    if (skipped) Toast.warning(t('shell.workspace.unsupportedLocal', { count: skipped }));
    if (files.length) onOpen(files, windowId, target);
  };

  const current = useRef({ openPaths, t });
  useLayoutEffect(() => { current.current = { openPaths, t }; });
  const pending = useRef<symbol>();
  const available = useCallback((id: string) => {
    const host = id === 'main' ? menuEnabled && window : auxiliary?.current.get(id)?.window;
    return !blocked && host && !host.closed && !hasBlockingDialog(host.document);
  }, [auxiliary, blocked, menuEnabled]);
  const pick = useCallback(async (id = 'main') => {
    if (pending.current || !available(id)) return;
    const request = Symbol();
    pending.current = request;
    try {
      const paths = await window.electronAPI.pickLocalFiles(id);
      if (pending.current === request && paths.length && available(id)) current.current.openPaths(paths, id);
    } catch {
      if (pending.current === request) Toast.error(current.current.t('shell.workspace.localPickerFailed'));
    } finally {
      if (pending.current === request) pending.current = undefined;
    }
  }, [available]);

  useLayoutEffect(() => {
    const bridge = window.electronAPI;
    if (!bridge?.onOpenLocalFiles) return;
    const unsubscribe = bridge.onOpenLocalFiles(pick);
    return () => {
      pending.current = undefined;
      unsubscribe();
      bridge.setLocalFileWindows([]);
    };
  }, [pick]);
  useLayoutEffect(() => {
    const bridge = window.electronAPI;
    if (!bridge?.setLocalFileWindows) return;
    const ids = blocked ? [] : menuEnabled ? ['main', ...windowIds] : windowIds;
    bridge.setLocalFileWindows(ids);
    // Some focused controls deliver the key to the document instead of the app menu.
    const mac = getDesktopPlatform() === 'macos';
    const remove = ids.map(id => {
      const host = id === 'main' ? window : auxiliary?.current.get(id)?.window;
      const keydown = (event: KeyboardEvent) => {
        const primaryOnly = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
        if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.shiftKey
          || event.key.toLowerCase() !== 'o' || !primaryOnly || !available(id)) return;
        event.preventDefault();
        void pick(id);
      };
      host?.addEventListener('keydown', keydown);
      return () => host?.removeEventListener('keydown', keydown);
    });
    return () => remove.forEach(off => off());
  }, [auxiliary, available, blocked, menuEnabled, windowIds, pick]);
  const drop = useLocalFileDrop({ workspace, receiving, blocked, onOpen: openPaths });
  return { drop, pick, openPaths };
}
