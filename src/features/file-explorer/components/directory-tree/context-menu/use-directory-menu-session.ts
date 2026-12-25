import { pluginManagementApi } from '@/service/plugins/plugin-management.api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { API_CONFIG } from '@/config/api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { Translate } from '@/shared/i18n';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { AudioArchiveSubtitleMenuState } from '@/features/file-explorer/hooks/use-repository-tree/types';
import type { openDirectoryContextMenu } from './directory-menu-presenter';
import type { DirectoryContextMenuResult } from '@/service/overlay/types';
import type { MigrationDialogNode } from '@/features/file-explorer/components/migration-dialog';
import type { TabContextMenuRequest } from '../types';

export type DirectoryMenuSession = ReturnType<typeof useDirectoryMenuSession>;

export function useDirectoryMenuSession(
  libraryId: number, viewerAccountScope: string | null, rootNodeId: number | null, t: Translate,
) {
  const menuScopeRef = useRef(0);
  const menuRequestRef = useRef(0);
  const menuSessionRef = useRef<ReturnType<typeof openDirectoryContextMenu> | null>(null);
  const dismissDirectoryMenu = useCallback(() => {
    menuRequestRef.current += 1;
    const session = menuSessionRef.current;
    menuSessionRef.current = null;
    if (session) {
      void session.cancel().catch(error => runtimeLogger.warn('关闭目录右键菜单失败:', error));
    }
  }, []);
  const [migrationDialog, setMigrationDialog] = useState<{
    scope: number;
    libraryId: number;
    nodes: MigrationDialogNode[];
  } | null>(null);
  useEffect(() => {
    pluginManagementApi.start();
    menuScopeRef.current += 1;
    setMigrationDialog(null);
    return () => {
      menuScopeRef.current += 1;
      dismissDirectoryMenu();
    };
  }, [libraryId, viewerAccountScope, rootNodeId, dismissDirectoryMenu]);

  function trackOpening() {
    const opening = menuRequestRef.current;
    return () => menuRequestRef.current === opening;
  }

  function request() {
    const menuScope = menuScopeRef.current;
    const isOpening = trackOpening();
    const backendScope = API_CONFIG.BASE_URL;
    const isCurrent = () => menuScopeRef.current === menuScope && API_CONFIG.BASE_URL === backendScope;

    async function present(
      tabRequest: TabContextMenuRequest | undefined,
      getSubtitleState: () => Promise<AudioArchiveSubtitleMenuState> | undefined,
      open: (subtitleMenu?: AudioArchiveSubtitleMenuState) => ReturnType<typeof openDirectoryContextMenu>,
      execute: (action: string, isCurrent: () => boolean) => Promise<unknown> | void,
    ) {
      let result: DirectoryContextMenuResult;
      let session: ReturnType<typeof openDirectoryContextMenu> | null = null;

      try {
        const subtitleState = getSubtitleState();
        const subtitleMenu = subtitleState ? await subtitleState : undefined;
        if (!isOpening() || API_CONFIG.BASE_URL !== backendScope) return;
        session = open(subtitleMenu);
        menuSessionRef.current = session;
        result = await session.result;
      } catch (error) {
        if (!isOpening() || menuSessionRef.current !== session) return;
        menuSessionRef.current = null;
        runtimeLogger.error('打开目录右键菜单失败:', error);
        Toast.error(localizeApiError(error, t, t('files.feedback.menuOpenFailed')));
        return;
      }

      if (menuSessionRef.current !== session) return;
      menuSessionRef.current = null;
      if (result.type !== 'action' || !isCurrent() || (tabRequest && !tabRequest.isCurrent())) return;
      try {
        await execute(result.action, isCurrent);
      } catch (error) {
        runtimeLogger.error('执行目录菜单失败:', error);
        Toast.error(localizeApiError(error, t, t('files.feedback.menuActionFailed')));
      }
    }
    return present;
  }

  return {
    dismissDirectoryMenu, getMenuScope: () => menuScopeRef.current, request, trackOpening,
    migrationDialog, showMigration: (nodes: MigrationDialogNode[], scope: number) => setMigrationDialog({ scope, libraryId: Number(libraryId), nodes }),
    cancelMigration: () => setMigrationDialog(null),
    completeMigration: () => {
      if (migrationDialog?.scope === menuScopeRef.current) setMigrationDialog(null);
    },
  };
}
