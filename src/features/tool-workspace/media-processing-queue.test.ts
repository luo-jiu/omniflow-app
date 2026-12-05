import { expect, it } from 'vitest';
import type { DraggedLibraryNode } from '@/features/file-transfer/model/library-tree-drag';
import { libraryInputs, mediaQueueReducer } from './media-processing-queue';

const audio: DraggedLibraryNode = { id: 1, name: 'music', ext: 'm4a', type: 'file', libraryId: 7, fileSize: 10 };
const video: DraggedLibraryNode = { id: 2, name: 'clip.mp4', ext: 'mp4', type: 'file', libraryId: 7 };

it('keeps filenames intact and excludes folders, manifests and TypeScript when dropping a mixed selection', () => {
  const inputs = libraryInputs([video, audio, { ...audio, type: 'dir' }, { ...video, name: 'list', ext: 'm3u8', mimeType: 'audio/mpegurl' },
    { ...video, name: 'code', ext: 'ts' }, { ...video, name: 'opaque', ext: '', mimeType: 'video/webm' }]);
  expect(inputs.map(input => [input.name, input.role])).toEqual([['clip.mp4', 'video'], ['music.m4a', 'audio'], ['opaque', 'video']]);
  expect(inputs[1].fileSize).toBe(10);
});

it('checks new inputs, preserves other checks, and restores a removed record only when added again', () => {
  const [a, v] = libraryInputs([audio, video]);
  let rows = mediaQueueReducer([], { type: 'add', inputs: [a] });
  const id = rows[0].id;
  rows = mediaQueueReducer(rows, { type: 'toggle', id });
  rows = mediaQueueReducer(rows, { type: 'add', inputs: [v, v] });
  expect(rows.map(row => row.checked)).toEqual([false, true]);
  rows = mediaQueueReducer(rows, { type: 'toggle-all' });
  expect(rows.map(row => row.checked)).toEqual([true, true]);
  rows = mediaQueueReducer(rows, { type: 'toggle-all' });
  expect(rows.map(row => row.checked)).toEqual([false, false]);
  rows = mediaQueueReducer(rows, { type: 'add', inputs: [a] });
  expect(rows.map(row => row.checked)).toEqual([true, false]);
  rows = mediaQueueReducer(rows, { type: 'remove', id });
  rows = mediaQueueReducer(rows, { type: 'add', inputs: [v] });
  expect(rows.map(row => row.input)).toEqual([v]);
  rows = mediaQueueReducer(rows, { type: 'add', inputs: [a] });
  expect(rows.map(row => row.input)).toEqual([v, a]);
});

it('clears only inputs from a successful operation and keeps new or re-added inputs', () => {
  const [a, v] = libraryInputs([audio, video]);
  let rows = mediaQueueReducer([], { type: 'add', inputs: [a, v] });
  rows = mediaQueueReducer(rows, { type: 'mark-completed', completed: true, inputs: [a] });
  rows = mediaQueueReducer(rows, { type: 'clear-completed' });
  expect(rows.map(row => row.input)).toEqual([v]);
  const [addedAgain] = libraryInputs([video]);
  rows = mediaQueueReducer(rows, { type: 'add', inputs: [addedAgain] });
  rows = mediaQueueReducer(rows, { type: 'mark-completed', completed: true, inputs: [v] });
  expect(mediaQueueReducer(rows, { type: 'clear-completed' }).map(row => row.input)).toEqual([addedAgain]);
});
