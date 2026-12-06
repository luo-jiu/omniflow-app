import { useReducer, type Dispatch } from 'react';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import type { DraggedLibraryNode } from '@/features/file-transfer/model/library-tree-drag';
import { libraryMediaFormat } from '@/features/media-tools/library-media-format';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import type { MediaProcessingInput } from './media-processing-input';

type LibraryInput = Extract<MediaProcessingInput, { source: 'library' }> & {
  ext: string;
  fileSize?: number;
  mimeType?: string;
  parentBuiltInType?: string;
};
export type QueueInput = Extract<MediaProcessingInput, { source: 'capture' }> | LibraryInput;
export type QueueEntry = { id: string; input: QueueInput; checked: boolean; completed?: boolean };

type QueueAction =
  | { type: 'add'; inputs: QueueInput[]; selectOnly?: boolean }
  | { type: 'remove' | 'toggle'; id: string }
  | { type: 'toggle-all' | 'clear-completed' }
  | { type: 'mark-completed'; inputs: QueueInput[]; completed: boolean };

export type MediaProcessingQueue = { entries: QueueEntry[]; dispatch: Dispatch<QueueAction> };

export function capturedInputs(resources: readonly EmbeddedBrowserCapturedResource[]): QueueInput[] {
  return resources.map(resource => ({ source: 'capture', resource }));
}

export function libraryInputs(nodes: readonly DraggedLibraryNode[]): LibraryInput[] {
  return nodes.flatMap(node => {
    if (node.type !== 'file') return [];
    const name = buildFileFullName(node.name, node.ext);
    const format = libraryMediaFormat(node);
    if (!format) return [];
    return [{ source: 'library', nodeId: node.id, libraryId: node.libraryId, name, ...format,
      fileSize: node.fileSize, mimeType: node.mimeType, parentBuiltInType: node.parentBuiltInType }];
  });
}

export function mediaQueueReducer(entries: QueueEntry[], action: QueueAction): QueueEntry[] {
  switch (action.type) {
    case 'add': {
      const next = new Map(entries.map(entry => [entry.id, action.selectOnly && entry.checked ? { ...entry, checked: false } : entry]));
      for (const input of action.inputs) {
        const id = JSON.stringify(input.source === 'capture'
          ? [input.source, input.resource.tabId, input.resource.id]
          : [input.source, input.libraryId, input.nodeId]);
        next.set(id, { id, input, checked: true });
      }
      return [...next.values()];
    }
    case 'mark-completed': {
      const inputs = new Set(action.inputs);
      return entries.map(entry => inputs.has(entry.input) ? { ...entry, completed: action.completed } : entry);
    }
    case 'clear-completed': return entries.filter(entry => !entry.completed);
    case 'remove': return entries.filter(entry => entry.id !== action.id);
    case 'toggle': return entries.map(entry => entry.id === action.id ? { ...entry, checked: !entry.checked } : entry);
    case 'toggle-all': {
      const checked = entries.some(entry => !entry.checked);
      return entries.map(entry => ({ ...entry, checked }));
    }
  }
}

export function useMediaProcessingQueue(): MediaProcessingQueue {
  const [entries, dispatch] = useReducer(mediaQueueReducer, []);
  return { entries, dispatch };
}
