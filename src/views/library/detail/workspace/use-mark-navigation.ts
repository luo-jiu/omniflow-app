import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { resolveFileTabId, type FileViewerTab } from '@/contexts/file-viewer.context';
import type { DirectorySidebarHandle } from '@/features/file-explorer';
import { defaultViewerId, isCsvFile } from '@/features/file-viewer/contributions/viewer-registry';
import { localEditPending } from '@/features/file-viewer/services/local-text-edits';
import { builtInViewerId } from '@/shared/viewer-contribution-id';
import type { FileViewerFileType } from '@/shared/file-viewer-types';
import { marksId } from '@/features/library-workspace/panel-tabs';
import type { ActivityMark } from '@/features/personal-activity';
import type { useFileNavigation } from './use-file-navigation';
import type { RouteOpen } from './use-library-tab-windows';

type Jump = { tabId: string; cancel: () => void };

function viewerFor(mark: ActivityMark, fileType: FileViewerFileType, fileName: string) {
  switch (mark.anchor.kind) {
    case 'sheet': return (fileType === 'spreadsheet' || isCsvFile({ fileName, fileType })) && builtInViewerId('spreadsheet');
    case 'audio': return ['audio', 'audio_archive', 'asmr'].includes(fileType) && builtInViewerId(fileType);
    case 'image': return (fileType === 'image' || fileType === 'gallery') && builtInViewerId(fileType);
    case 'video': return (fileType === 'video' || fileType === 'gallery') && builtInViewerId(fileType);
    default: return fileType === mark.anchor.kind && builtInViewerId(fileType);
  }
}

export function useMarkNavigation(
  windowId: string, scope: string, workspaceIds: string[], files: FileViewerTab[],
  directory: RefObject<Pick<DirectorySidebarHandle, 'openNodePreviewById'>>,
  routeOpen: RouteOpen, openMarks: (windowId: string) => void,
  openFile: ReturnType<typeof useFileNavigation>['handleFileOpen'],
  activate: ReturnType<typeof useFileNavigation>['activateWorkspaceFileTab'],
) {
  const currentFiles = useRef(files);
  currentFiles.current = files;
  const [jump, setJump] = useState<Jump | null>(null);
  useLayoutEffect(() => () => jump?.cancel(), [jump]);
  useLayoutEffect(() => { setJump(null); }, [scope]);
  useLayoutEffect(() => {
    if (jump && (!workspaceIds.includes(marksId) || !workspaceIds.includes(jump.tabId))) setJump(null);
  }, [workspaceIds, jump]);

  const open = async (mark: ActivityMark, isCurrent: () => boolean, prepare: (tabId: string) => () => void, builtInType?: string) => {
    // A video folder defaults to its first episode. A gallery can seek both images and videos itself.
    const target = mark.anchor.kind === 'video' && builtInType !== 'GALLERY' ? mark.itemId : mark.workId;
    let opened = false;
    await directory.current?.openNodePreviewById(target, isCurrent, (url, name, type, id, options) => {
      const viewerId = viewerFor(mark, type, name);
      if (!isCurrent() || id !== target || !viewerId) return;
      const tabId = resolveFileTabId(url, id);
      const existing = currentFiles.current.find(tab => tab.id === tabId);
      const canActivate = existing && existing.fileType === type && (existing.viewerId ?? defaultViewerId(existing)) === viewerId;
      if (!canActivate && localEditPending(tabId)) return;
      // Only publish the seek after the current node and its access link have been checked.
      const cancel = prepare(tabId);
      if (canActivate) {
        activate(tabId, routeOpen(tabId, windowId));
      } else {
        void openFile(url, name, type, id, { ...options, viewerId, videoAutoPlay: false, recordRecent: false }, windowId);
      }
      setJump({ tabId, cancel });
      opened = true;
    }, 'recent');
    return opened;
  };

  function back(tabId: string | null | undefined, origin: string) {
    if (!jump || tabId !== jump.tabId || !workspaceIds.includes(marksId)) return undefined;
    return () => {
      setJump(null);
      openMarks(origin);
    };
  }
  return { open, back };
}
