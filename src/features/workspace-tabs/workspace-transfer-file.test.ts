import { beforeAll, expect, it, vi } from 'vitest';
import type { FileViewerContextType, FileViewerTab } from '@/contexts/file-viewer.context';
import { viewerRegistry } from '@/features/file-viewer/contributions/viewer-registry';
import { viewerSessionRegistry } from '@/features/file-viewer/session/viewer-session-runtime';
import type { ViewerSessionSnapshot } from '@/features/file-viewer/session/viewer-session.types';
import { builtInViewerId } from '@/shared/viewer-contribution-id';
import { canReceiveTransferFile, describeTransferFile, receiveTransferFile } from './workspace-transfer-file';

vi.mock('@/features/file-viewer/services/global-audio-player', () => ({ globalAudioPlayer: { getState: () => ({}) } }));
vi.mock('@/features/file-viewer/services/floating-video.service', () => ({ floatingVideoService: { getState: () => ({}) } }));
vi.mock('@/features/file-viewer/session/viewer-session-runtime', () => ({
  viewerSessionRuntime: { prepareResource: vi.fn() },
  viewerSessionRegistry: { getTabTransferSession: vi.fn(), writeSnapshot: vi.fn() },
}));

const tab: FileViewerTab = {
  id: 'node:9', nodeId: 9, libraryId: 2, fileName: 'sample.CSV', fileType: 'text',
  fileUrl: 'https://fixture.invalid/sample.csv', loading: false, contentRevision: null,
};
const target = {
  account: 'user:7', libraryId: 2,
  files: { tabs: [], setFileUrl: vi.fn() } as unknown as FileViewerContextType,
};
function snapshot(viewerKind: 'text' | 'spreadsheet' | 'audio_archive', viewerId?: string): ViewerSessionSnapshot {
  return {
    identity: { accountScope: target.account, libraryId: 2, resourceIdentity: tab.id, viewerKind, viewerId },
    schemaVersion: 1, contentRevision: null, savedAt: 1, payload: { row: 4 },
  };
}

beforeAll(() => viewerRegistry.installBuiltIns(() => null));
beforeAll(() => viewerRegistry.registerBatch('example', [
  { id: 'example.csv', title: 'CSV', fileTypes: ['text'], extensions: ['csv'], View: () => null },
]));

it.each([
  { viewerId: undefined, kind: 'spreadsheet' },
  { viewerId: builtInViewerId('spreadsheet'), kind: 'spreadsheet' },
  { viewerId: builtInViewerId('text'), kind: 'text' },
] as const)('transfers a CSV with viewer $viewerId and restores its $kind snapshot', ({ viewerId, kind }) => {
  const state = snapshot(kind);
  vi.mocked(viewerSessionRegistry.getTabTransferSession).mockReturnValueOnce({
    identity: state.identity, blocked: null, capture: () => state,
  });
  const file = describeTransferFile({ ...tab, viewerId }).capture()!;
  expect(canReceiveTransferFile(file, target)).toBe(true);
  receiveTransferFile(file, target);
  expect(viewerSessionRegistry.writeSnapshot).toHaveBeenLastCalledWith(state);
  expect(target.files.setFileUrl).toHaveBeenLastCalledWith(tab.fileUrl, tab.fileName, 'text', 9,
    expect.objectContaining({ viewerId: builtInViewerId(kind), recordRecent: false }));
});

it('blocks a stale editor when switching to the spreadsheet and rejects mismatched or plugin snapshots', () => {
  const text = snapshot('text');
  vi.mocked(viewerSessionRegistry.getTabTransferSession).mockReturnValueOnce({
    identity: text.identity, blocked: null, capture: () => text,
  });
  expect(describeTransferFile(tab).capture()).toBeNull();
  expect(canReceiveTransferFile({ tab, snapshot: text }, target)).toBe(false);
  expect(canReceiveTransferFile({ tab: { ...tab, fileName: 'note.txt' }, snapshot: snapshot('spreadsheet') }, target)).toBe(false);
  expect(canReceiveTransferFile({ tab, snapshot: snapshot('spreadsheet', 'example.csv') }, target)).toBe(false);
});

it.each(['example.csv', 'example.missing', builtInViewerId('image')])('rejects viewer %s on either side', viewerId => {
  const source = { ...tab, viewerId };
  expect(describeTransferFile(source).reason).toBeTruthy();
  expect(canReceiveTransferFile({ tab: source, snapshot: snapshot('spreadsheet') }, target)).toBe(false);
});

it('retains the shared audio viewer exception', () => {
  const audio = { ...tab, fileName: 'track.wav', fileType: 'audio' as const };
  expect(canReceiveTransferFile({ tab: audio, snapshot: snapshot('audio_archive') }, target)).toBe(true);
});
