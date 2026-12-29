import type { BrowserDownloadDisplayItem } from '@/features/embedded-browser/downloads/components/browser-download-display';
import type { NodeBucketUsage } from '@/features/file-explorer/services/node-storage.api';
import type { FileLabelManagementResult, FileLabelManagementView } from '@/features/file-labels/components/FileLabelManagementDialog';
import type { FileLabelPickerResult, FileLabelPickerView } from '@/features/file-labels/components/FileLabelPickerDialog';
import type { FileLabelPaletteEntry } from '@/shared/directory-menu';
import type { FileLabelPresetKey } from '@/shared/file-label-presets';
import type { MessageKey, MessageValues } from '@/shared/i18n';

export type OverlayFileSummary = {
  name: string;
  size: number;
  relativePath: string;
};

export type OverlayTargetNode = {
  id: number;
  key: string;
  label: string;
  libraryId: number;
  path: string;
};

export type OverlayStorageProvider = {
  alias: string;
  type: string;
  endpoint: string;
  bucket: string;
  label: string;
  useSSL: boolean;
  healthStatus?: 'ok' | 'error' | 'unknown';
};

export type UploadConfirmOverlayProps = {
  defaultProvider: string;
  fileSummaries: OverlayFileSummary[];
  okText?: string;
  providers: OverlayStorageProvider[];
  taskLabel?: string;
  targetLabel?: string;
  targetNode: OverlayTargetNode;
  title?: string;
};

export type UploadConfirmResult =
  | { type: 'confirm'; storageProvider: string }
  | { type: 'cancel' };

export type CreateFileOverlayProps = {
  initialName: string;
  initialStorageProvider: string;
  canCheckResult?: boolean;
  defaultProvider: string;
  providers: OverlayStorageProvider[];
  providerLoading: boolean;
  error?: { key: MessageKey; values?: MessageValues; requestId?: string };
};

export type CreateFileResult =
  | { type: 'confirm'; name: string; storageProvider: string; checkOnly?: true }
  | { type: 'cancel' };

export type DeleteConfirmOverlayProps = {
  deleteCount: number;
  isFolder: boolean;
  nodeName: string;
};

export type DeleteConfirmResult =
  | { type: 'confirm' }
  | { type: 'cancel' };

export type NodePropertyText = string
  | { kind: 'message'; key: MessageKey; values?: Record<string, NodePropertyText | number> }
  | { kind: 'bytes'; value: number }
  | { kind: 'date'; value: string };

export type NodePropertiesOverlayField = {
  label: NodePropertyText;
  value: NodePropertyText;
};

export type NodePropertiesOverlaySection = {
  title: NodePropertyText;
  items: NodePropertiesOverlayField[];
  message?: NodePropertyText;
  buckets?: NodeBucketUsage[];
};

export type NodePropertiesOverlayIcon = {
  archiveMode: number;
  builtInType: string;
  ext: string;
  fileName: string;
  mimeType: string;
  nodeType: 'dir' | 'file';
  parentArchiveMode: number;
  parentBuiltInType: string;
};

export type NodePropertiesOverlayProps = {
  fullName: string;
  icon: NodePropertiesOverlayIcon;
  sections: NodePropertiesOverlaySection[];
  title: NodePropertyText;
};

export type NodePropertiesOverlayResult =
  | { type: 'close' }
  | { type: 'cancel' };

export type OverlayContextMenuPosition =
  | 'leftTop'
  | 'leftBottom'
  | 'rightTop'
  | 'rightBottom'
  | 'topLeft'
  | 'topRight'
  | 'bottomLeft'
  | 'bottomRight';

export type OverlayBoundaryRect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export type DirectoryContextMenuNodeSnapshot = {
  archiveMode: number;
  builtInType: string;
  data?: {
    audioArchiveAudio?: boolean;
    audioArchiveCanToggleSubtitles?: boolean;
    audioArchiveSubtitlesVisible?: boolean;
    parentArchiveMode?: number;
    parentBuiltInType?: string;
    rawExt?: string;
    rawName?: string;
  };
  ext?: string;
  id?: number;
  isLeaf?: boolean;
  key: string;
  label: string;
  mimeType?: string;
  parentId?: number | null;
  type: string;
};

export type WorkspaceTabMenuAction = 'open-local-files' | 'close-tab' | 'close-other-tabs' | 'close-all-tabs'
  | 'refresh-tab' | 'split-tab' | 'unsplit-tab' | 'swap-split';

export type WorkspaceTabMenu = {
  splitState?: 'single' | 'pending' | 'paired';
  canRefresh?: boolean;
  hasTarget: boolean;
  hasOtherTabs: boolean;
};

export type DirectoryMenuBulkSelection = {
  kind: 'folders' | 'files' | 'mixed';
  commonBuiltInType?: string;
  canSort?: boolean;
};

export type DirectoryContextMenuOverlayProps = {
  bulkSelection?: DirectoryMenuBulkSelection;
  canCreateFileLabel?: boolean;
  quickBuiltInTypes?: boolean;
  pluginCommands?: Array<{ id: string; title: string }>;
  fileLabelEntries?: readonly FileLabelPaletteEntry[];
  checkedFileLabelPresets?: readonly FileLabelPresetKey[];
  tabMenu?: WorkspaceTabMenu;
  boundaryRect: OverlayBoundaryRect | null;
  isFolder: boolean;
  node: DirectoryContextMenuNodeSnapshot | null;
  position: OverlayContextMenuPosition;
  submenuPreferredHorizontal: 'left' | 'right';
  x: number;
  y: number;
};

export type DirectoryContextMenuResult =
  | { type: 'action'; action: string }
  | { type: 'cancel' };

export type BrowserDownloadsOverlayProps = {
  anchor: { rightFraction: number; bottomFraction: number };
  items: BrowserDownloadDisplayItem[];
};

export type BrowserDownloadAction =
  | 'choose-directory' | 'clear-target' | 'save-local' | 'discard'
  | 'cancel-download' | 'retry-import' | 'retry-capture' | 'reveal';

export type BrowserDownloadsOverlayResult =
  | { type: 'action'; action: BrowserDownloadAction; downloadId: string }
  | { type: 'cancel' };

export interface BrowserSiteInfoOverlayProps {
  anchor: { leftFraction: number; bottomFraction: number };
  host: string;
  origin: string;
  title: string;
  security: import('@/shared/browser-site-security').BrowserSiteSecurity | null;
  cookieCount: number | null;
}

export type BrowserSiteInfoOverlayResult = { type: 'cancel' | 'open-cookies' | 'open-settings' };

export type BrowserBookmarkSavedProps = {
  anchor: { rightFraction: number; bottomFraction: number };
  folders: import('@/features/embedded-browser/services/browser-bookmark.api').BrowserBookmarkItem[];
  parentId: number | null;
};

export type BrowserBookmarkSavedResult = { type: 'cancel' } | { type: 'move'; parentId: number | null };

export type OverlayResultMap = {
  'media-hub': { type: 'cancel' };
  'browser-bookmark-saved': BrowserBookmarkSavedResult;
  'browser-library-picker': import('@/shared/browser-library-picker').BrowserLibraryPickerResult;
  'browser-site-info': BrowserSiteInfoOverlayResult;
  'browser-downloads': BrowserDownloadsOverlayResult;
  'create-file': CreateFileResult;
  'delete-confirm': DeleteConfirmResult;
  'directory-context-menu': DirectoryContextMenuResult;
  'directory-search': { type: 'cancel' } | { type: 'locate'; nodeId: number };
  'file-label-management': FileLabelManagementResult;
  'file-label-picker': FileLabelPickerResult | { type: 'cancel' };
  'node-properties': NodePropertiesOverlayResult;
  'upload-confirm': UploadConfirmResult;
};

export type OverlayPropsMap = {
  'media-hub': import('@/shared/media-hub-overlay').MediaHubOverlayProps;
  'browser-bookmark-saved': BrowserBookmarkSavedProps;
  'browser-library-picker': import('@/shared/browser-library-picker').BrowserLibraryPickerProps;
  'browser-site-info': BrowserSiteInfoOverlayProps;
  'browser-downloads': BrowserDownloadsOverlayProps;
  'create-file': CreateFileOverlayProps;
  'delete-confirm': DeleteConfirmOverlayProps;
  'directory-context-menu': DirectoryContextMenuOverlayProps;
  'directory-search': { libraryId: number };
  'file-label-management': FileLabelManagementView;
  'file-label-picker': FileLabelPickerView;
  'node-properties': NodePropertiesOverlayProps;
  'upload-confirm': UploadConfirmOverlayProps;
};

export type OverlayType = keyof OverlayResultMap;
