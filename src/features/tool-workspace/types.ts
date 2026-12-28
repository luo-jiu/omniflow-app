import type { SelectedTreeNode } from '@/features/file-explorer';
import type { AIServiceReasoningEffort } from '@/features/ai-services/ai-service.types';
import type {
  EmbeddedBrowserHlsDownloadPlan,
  EmbeddedBrowserHlsManifest,
} from '../../../electron/service/embedded-browser/contracts/hls';
import type {
  EmbeddedBrowserMpdDownloadPlan,
  EmbeddedBrowserMpdManifest,
} from '@/features/embedded-browser/resources/model/embedded-browser-mpd-manifest';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';

export { TOOL_WORKSPACE_TOOL_IDS } from './tool-definitions';
export type { ToolWorkspaceToolId } from './tool-definitions';
import type { ToolWorkspaceToolId } from './tool-definitions';

export type ToolWorkspaceMediaMode = 'resources' | 'hls-download' | 'mpd-download' | 'subtitles';

export interface ToolWorkspaceMediaResourceRequest {
  id: number;
  kind: 'resources';
}

export interface ToolWorkspaceMediaHlsRequest {
  id: number;
  kind: 'hls-download';
  selection?: import('../../../electron/service/embedded-browser/processing/hls-media-selection').HlsMediaSelection;
  manifest: EmbeddedBrowserHlsManifest;
  plan: EmbeddedBrowserHlsDownloadPlan;
  resource: EmbeddedBrowserCapturedResource;
}

export type HlsWorkspaceSource = Omit<ToolWorkspaceMediaHlsRequest, 'kind' | 'id'>;

export function playlistWorkspaceKey(resource: Pick<EmbeddedBrowserCapturedResource, 'tabId' | 'id'>) {
  return JSON.stringify([resource.tabId, resource.id]);
}

export const hlsWorkspaceKey = playlistWorkspaceKey;

export interface HlsWorkspaceDestination {
  kind: 'local' | 'library';
  path: string;
  storageProvider?: string;
}

export interface HlsWorkspaceSelection {
  hlsRequests: readonly ToolWorkspaceMediaHlsRequest[];
  activeHlsKey: string | null;
  onSelectHls: (key: string | null) => void;
  onRemoveHls: (key: string) => void;
}

export interface ToolWorkspaceMediaMpdRequest {
  id: number;
  kind: 'mpd-download';
  manifest: EmbeddedBrowserMpdManifest;
  plan: EmbeddedBrowserMpdDownloadPlan;
  resource: EmbeddedBrowserCapturedResource;
}

export type MpdWorkspaceSource = Omit<ToolWorkspaceMediaMpdRequest, 'kind' | 'id'>;

export interface MpdWorkspaceSelection {
  mpdRequests: readonly ToolWorkspaceMediaMpdRequest[];
  activeMpdKey: string | null;
  onSelectMpd: (key: string | null) => void;
  onRemoveMpd: (key: string) => void;
}

export type ToolWorkspaceMediaRequest =
  | ToolWorkspaceMediaResourceRequest
  | Pick<ToolWorkspaceMediaHlsRequest, 'kind' | 'id'>
  | Pick<ToolWorkspaceMediaMpdRequest, 'kind' | 'id'>;

export type SubtitleFileFormat = 'srt' | 'vtt';

export type SubtitleSourceType = 'library' | 'local';

export type SubtitleTranslationRowStatus = 'error' | 'idle' | 'success' | 'translating';

export interface SubtitleTranslationRow {
  cueId?: string;
  endMs: number;
  endTimestamp: string;
  error?: string;
  id: string;
  index: number;
  settings?: string;
  sourceText: string;
  startMs: number;
  startTimestamp: string;
  status: SubtitleTranslationRowStatus;
  translatedText: string;
}

export interface SubtitleTranslationConfig {
  contextWindow: number;
  model: string;
  presetPrompt: string;
  reasoningEffort: AIServiceReasoningEffort;
  fastMode?: boolean;
}

export interface SubtitleTranslationDraft {
  fileFormat: SubtitleFileFormat | null;
  fileName: string;
  filePath?: string;
  rows: SubtitleTranslationRow[];
  sourceNode?: SelectedTreeNode | null;
  sourceType: SubtitleSourceType | null;
}

export interface ToolWorkspaceState {
  activeToolId: ToolWorkspaceToolId;
  subtitleTranslationDraft: SubtitleTranslationDraft;
}
