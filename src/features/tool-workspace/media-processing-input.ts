import type { WorkspaceMediaFile, WorkspaceMediaSelectionRequest, WorkspaceMediaTrack } from '../../../electron/service/embedded-browser/contracts/media-selection';
import { getCapturedTrackRole, isNetworkM4sResource } from '../../../electron/service/embedded-browser/contracts/captured-resource';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { resolveNodeFileIdentity } from '@/features/file-identity';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import { createManualMergePair } from '@/features/embedded-browser/resources/model/embedded-browser-resource-display';
import { mergeCapturedResources, transcodeCapturedResource } from '@/features/embedded-browser/resources/services/embedded-browser-resource-download-actions';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';

export type MediaProcessingInput =
  | { source: 'capture'; resource: EmbeddedBrowserCapturedResource }
  | { source: 'library'; libraryId: number; nodeId: number; name: string; role: 'audio' | 'video' };

function mergeSelection(inputs: readonly MediaProcessingInput[]) {
  if (inputs.length !== 2) return null;
  const [first, second] = inputs;
  if (first.source === 'capture' && second.source === 'capture') {
    const pair = createManualMergePair([first.resource, second.resource]);
    return pair && { capturedPair: pair };
  }
  if (first.source === 'library' && second.source === 'library'
    && (first.libraryId !== second.libraryId || first.nodeId === second.nodeId)) return null;

  const role = (input: MediaProcessingInput) => input.source === 'library' ? input.role : getCapturedTrackRole(input.resource);
  const isEligible = (input: MediaProcessingInput) => input.source === 'library' || (input.resource.kind === 'media'
    && (input.resource.source === 'network' || input.resource.resourceType === 'mse-stream'));
  if (!inputs.every(isEligible)) return null;
  // An M4S can have a generic or incorrect MIME type; map it against the chosen library track. A missing
  // complementary stream fails the operation without publishing an output.
  const canSupply = (input: MediaProcessingInput, expected: 'audio' | 'video') => role(input) === expected
    || (input.source === 'capture' && isNetworkM4sResource(input.resource));
  if (canSupply(first, 'video') && canSupply(second, 'audio')) return { video: first, audio: second };
  if (canSupply(second, 'video') && canSupply(first, 'audio')) return { video: second, audio: first };
  return null;
}

export function canMergeProcessingInputs(inputs: readonly MediaProcessingInput[]) {
  return Boolean(mergeSelection(inputs));
}

export function canCompressProcessingInput(input: MediaProcessingInput) {
  if (input.source === 'library') return input.role === 'video';
  const role = getCapturedTrackRole(input.resource) ?? resolveNodeFileIdentity(input.resource).previewKind;
  return input.resource.kind === 'media' && role !== 'audio';
}

async function resolveInput(input: MediaProcessingInput): Promise<WorkspaceMediaFile> {
  if (input.source === 'capture') return { source: 'capture', tabId: input.resource.tabId, resourceId: input.resource.id };
  const url = await getFileLink(input.nodeId, input.libraryId, 120);
  return { source: 'library', libraryId: input.libraryId, name: input.name, url };
}

async function processSelection(request: WorkspaceMediaSelectionRequest) {
  const result = await window.electronEmbeddedBrowser?.processMediaSelection?.(request);
  if (!result || (!result.ok && !result.cancelled)) {
    const t = getTranslator(getCurrentAppLanguage());
    const fallback = request.operation === 'extract' || request.operation === 'compress' ? 'media.tool.failed'
      : request.operation === 'merge' ? 'capture.panel.mergeFailed' : 'capture.feedback.convertFailed';
    throw new Error(result?.error || t(fallback));
  }
  return result;
}

export async function mergeProcessingInputs(inputs: readonly MediaProcessingInput[], outputDirectoryPath?: string, startId?: string) {
  const pair = mergeSelection(inputs);
  if (!pair) throw new Error(getTranslator(getCurrentAppLanguage())('capture.panel.mergeNeedsPair'));
  if (pair.capturedPair) return mergeCapturedResources(pair.capturedPair, { startId, outputDirectoryPath, suppressSuccessToast: true, useSystemSaveDialog: false });
  const [video, audio] = await Promise.all([resolveInput(pair.video), resolveInput(pair.audio)]);
  return processSelection({ operation: 'merge', video, audio, outputDirectoryPath, startId });
}

export async function transcodeProcessingInput(input: MediaProcessingInput, format: string, outputDirectoryPath?: string, startId?: string) {
  if (input.source === 'capture') {
    return transcodeCapturedResource(input.resource, format, { startId, outputDirectoryPath, suppressSuccessToast: true, useSystemSaveDialog: false });
  }
  return processSelection({ operation: 'transcode', file: await resolveInput(input), outputFormat: format, outputDirectoryPath, startId });
}

export async function extractProcessingInput(input: MediaProcessingInput, track: WorkspaceMediaTrack, outputDirectoryPath?: string, startId?: string) {
  return processSelection({ operation: 'extract', file: await resolveInput(input), track, outputDirectoryPath, startId });
}

export async function compressProcessingInput(input: MediaProcessingInput, outputDirectoryPath?: string, startId?: string) {
  return processSelection({ operation: 'compress', file: await resolveInput(input), outputDirectoryPath, startId });
}
