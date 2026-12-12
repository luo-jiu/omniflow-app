import React from 'react';
import { MediaHubOverlay } from '@/components/business/media-hub-popover/MediaHubOverlay';
import { BrowserBookmarkSavedPopover } from '@/views/library/detail/BrowserBookmarkSavedPopover';
import { BrowserSiteInfoPanel } from '@/features/embedded-browser/site-info/BrowserSiteInfoPanel';
import { BrowserDownloadsPopover } from '@/features/embedded-browser/downloads/components/BrowserDownloadsPopover';
import { FileLabelManagementDialog } from '@/features/file-labels/components/FileLabelManagementDialog';
import { FileLabelPickerDialog } from '@/features/file-labels/components/FileLabelPickerDialog';
import { BrowserLibraryPickerOverlayAdapter } from './components/BrowserLibraryPickerOverlayAdapter';
import { CreateFileOverlayAdapter } from './components/CreateFileOverlayAdapter';
import { DeleteConfirmOverlayAdapter } from './components/DeleteConfirmOverlayAdapter';
import { DirectoryContextMenuOverlayAdapter } from './components/DirectoryContextMenuOverlayAdapter';
import { DirectorySearchOverlayAdapter } from './components/DirectorySearchOverlayAdapter';
import { NodePropertiesOverlayAdapter } from './components/NodePropertiesOverlayAdapter';
import { UploadConfirmOverlayAdapter } from './components/UploadConfirmOverlayAdapter';
import type { UploadProviderCheckResult } from '@/shared/upload-confirm-overlay';

export type OverlayComponentProps<TProps = unknown, TResult = unknown> = {
  props: TProps;
  onResolve: (result: TResult) => void;
  onCancel: () => void;
  onCheckUploadProvider?: (storageProvider: string) => Promise<UploadProviderCheckResult>;
};

export type OverlayRegistryEntry = {
  component: React.FC<OverlayComponentProps<any, any> & { requestId: string }>;
};

export const overlayRegistry: Record<string, OverlayRegistryEntry> = {
  'media-hub': { component: MediaHubOverlay },
  'browser-library-picker': { component: BrowserLibraryPickerOverlayAdapter },
  'browser-bookmark-saved': { component: BrowserBookmarkSavedPopover },
  'browser-site-info': { component: BrowserSiteInfoPanel },
  'browser-downloads': { component: BrowserDownloadsPopover },
  'create-file': { component: CreateFileOverlayAdapter },
  'delete-confirm': { component: DeleteConfirmOverlayAdapter },
  'directory-context-menu': { component: DirectoryContextMenuOverlayAdapter },
  'directory-search': { component: DirectorySearchOverlayAdapter },
  'file-label-management': { component: FileLabelManagementDialog },
  'file-label-picker': { component: FileLabelPickerDialog },
  'node-properties': { component: NodePropertiesOverlayAdapter },
  'upload-confirm': { component: UploadConfirmOverlayAdapter },
};
