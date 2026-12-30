import React from 'react';
import { resolveFileTabId, type FileViewerContextType, type FileViewerOpenOptions, type FileViewerReturnTarget } from '@/contexts/file-viewer.context';
import { resolveFileViewerReturnOptions } from '@/contexts/file-viewer-return-target';
import type { GalleryGridReturnAction } from '@/contexts/library-workspace-controls.context';
import type { FileViewerFileType } from '@/shared/file-viewer-types';
import type { RouteOpen } from './use-library-tab-windows';

export function useFileNavigation(
  { tabs, setFileUrl, activateTab }: Pick<FileViewerContextType, 'tabs' | 'setFileUrl' | 'activateTab'>,
  mainContentId: string | null, routeOpen: RouteOpen, openFileWorkspace: () => void,
) {
  const [galleryReturns, setGalleryReturns] = React.useState<Record<string, GalleryGridReturnAction>>({});
  const registerGalleryGridReturn = React.useCallback((action: GalleryGridReturnAction) => {
    setGalleryReturns(current => ({ ...current, [action.tabId]: action }));
    return () => setGalleryReturns(current => {
      if (current[action.tabId] !== action) return current;
      const next = { ...current };
      delete next[action.tabId];
      return next;
    });
  }, []);

  const activateWorkspaceFileTab = React.useCallback((tabId: string, windowId = 'main') => {
    activateTab(tabId);
    if (windowId === 'main') openFileWorkspace();
  }, [activateTab, openFileWorkspace]);

  const handleFileOpen = async (
    fileUrl: string,
    fileName: string,
    fileType: FileViewerFileType,
    nodeId: number,
    options?: FileViewerOpenOptions,
    origin = 'main',
  ) => {
    const windowId = routeOpen(resolveFileTabId(fileUrl, nodeId), origin);
    if (windowId === 'main') openFileWorkspace();
    setFileUrl(fileUrl, fileName, fileType, nodeId, options);
  };

  const activeTab = React.useMemo(() => {
    return tabs.find(tab => tab.id === mainContentId) ?? null;
  }, [mainContentId, tabs]);

  const archiveReturnTarget = activeTab?.returnTarget ?? null;
  const activeGalleryGridReturn = mainContentId ? galleryReturns[mainContentId] : null;
  const showBackToArchive = (
    (activeTab?.fileType === 'asmr' && archiveReturnTarget?.fileType === 'asmr_archive')
    || (activeTab?.fileType === 'comic' && archiveReturnTarget?.fileType === 'comic_archive')
    || (activeTab?.fileType === 'comic_archive' && archiveReturnTarget?.fileType === 'comic_archive')
    || (activeTab?.fileType === 'video' && archiveReturnTarget?.fileType === 'video_archive')
    || (activeTab?.fileType === 'video_archive' && archiveReturnTarget?.fileType === 'video_archive')
    || ((activeTab?.fileType === 'gallery' || activeTab?.fileType === 'gallery_archive')
      && archiveReturnTarget?.fileType === 'gallery_archive')
  );

  const returnToArchive = React.useCallback((target: FileViewerReturnTarget, windowId: string) => {
    const options = resolveFileViewerReturnOptions(target, tabs);
    routeOpen(resolveFileTabId(target.fileUrl, target.nodeId), windowId, undefined, 'focus-existing');
    setFileUrl(target.fileUrl, target.fileName, target.fileType, target.nodeId, options);
  }, [routeOpen, setFileUrl, tabs]);

  const handleArchiveReturn = React.useCallback(() => {
    if (archiveReturnTarget) returnToArchive(archiveReturnTarget, 'main');
  }, [archiveReturnTarget, returnToArchive]);

  return { activateWorkspaceFileTab, activeTab, handleFileOpen, handleArchiveReturn, returnToArchive,
    showBackToArchive, activeGalleryGridReturn, registerGalleryGridReturn, galleryReturns };
}
