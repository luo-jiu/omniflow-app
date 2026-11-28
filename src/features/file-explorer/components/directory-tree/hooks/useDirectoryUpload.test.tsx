import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { UploadCandidateFile } from '@/features/file-explorer/services/desktop-upload-picker.api';
import { UploadCommitUnknownError } from '@/modules/upload-center/services/upload-direct';
import { UploadSessionRequestError } from '@/modules/upload-center/services/upload-session.api';
import { uploadManager } from '@/utils/uploadManager.ts';
import { useDirectoryUpload } from './useDirectoryUpload';

const mocks = vi.hoisted(() => ({
  runDirectUpload: vi.fn(),
  stageResources: vi.fn(),
  toDroppedCandidate: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}));

vi.mock('@douyinfe/semi-ui', () => ({
  Toast: {
    close: vi.fn(),
    error: mocks.error,
    info: vi.fn(() => 'upload-progress'),
    success: mocks.success,
    warning: mocks.warning,
  },
}));

vi.mock('@/features/file-explorer/services/desktop-upload-picker.api', () => ({
  isIgnoredSystemFilePath: () => false,
  pickUploadFilesFromDesktop: vi.fn(),
  pickUploadFoldersFromDesktop: vi.fn(),
  toDroppedUploadCandidate: mocks.toDroppedCandidate,
}));

vi.mock('@/features/file-explorer/services/external-browser-resource-upload.api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/features/file-explorer/services/external-browser-resource-upload.api')>(),
  stageExternalBrowserResourceUploadCandidates: mocks.stageResources,
}));

vi.mock('@/features/storage-config/services/storage-config.api', () => ({
  fetchProviders: async () => ({ defaultProvider: 'fixture-provider', providers: [] }),
}));

vi.mock('@/features/resource-monitor/services/resource-monitor-runtime', () => ({
  resourceMonitorProbeRuntime: {
    start: vi.fn(),
    subscribe: () => () => undefined,
    refresh: async () => undefined,
  },
}));

vi.mock('@/features/resource-monitor/services/storage-provider-health', () => ({
  ensureStorageProviderAvailable: async () => ({ available: true }),
  getStorageProviderProbeStatus: vi.fn(),
}));

vi.mock('@/service/overlay/overlay.api', () => ({
  openOverlaySession: () => ({
    result: Promise.resolve({ type: 'confirm', storageProvider: 'fixture-provider' }),
    updateProps: async () => true,
  }),
}));

vi.mock('@/modules/upload-center/services/upload-direct', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/upload-center/services/upload-direct')>(),
  runDirectUpload: mocks.runDirectUpload,
}));

const target = { id: 31, key: '31', label: '样例目录', libraryId: 3 };
const imageUrl = 'https://example.test/photo.jpg';
let renderer: TestRenderer.ReactTestRenderer | undefined;

function makeFile(path: string): File {
  return Object.assign(new File(['fixture image'], 'photo.jpg', { type: 'image/jpeg' }), { path });
}

function dropEvent(files: File[], uriList = ''): React.DragEvent {
  return {
    dataTransfer: {
      files,
      getData: (type: string) => (type === 'text/uri-list' ? uriList : ''),
    },
  } as unknown as React.DragEvent;
}

function mountUpload() {
  let actions!: ReturnType<typeof useDirectoryUpload>;
  const onUploadSuccess = vi.fn();
  function Probe() {
    actions = useDirectoryUpload({
      libraryId: target.libraryId,
      onUploadSuccess,
      resolveParentNodeForAppend: () => target,
      resolveRootParentId: () => 30,
      resolveTargetPath: () => '/样例目录',
      rootNodeId: 30,
    });
    return null;
  }
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return { actions, onUploadSuccess };
}

function readToastText(toast: unknown): string {
  if (typeof toast === 'string') return toast;
  if (toast && typeof toast === 'object' && 'content' in toast && typeof toast.content === 'string') {
    return toast.content;
  }
  return '';
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('window', { setTimeout });
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  uploadManager.clearTaskRecords();
  vi.unstubAllGlobals();
});

describe('directory drop upload', () => {
  it('keeps both same-named web images and reports the server-assigned name', async () => {
    const staged: UploadCandidateFile = {
      cleanupPath: '/tmp/fixture-web-drag',
      relativePath: 'photo.jpg',
      file: makeFile('/tmp/fixture-web-drag/photo.jpg'),
    };
    const savedNode = { id: 32, parentId: target.id, name: 'photo (1)', ext: 'jpg' };
    mocks.stageResources.mockResolvedValueOnce([staged]);
    mocks.runDirectUpload.mockResolvedValueOnce(savedNode);
    const { actions, onUploadSuccess } = mountUpload();

    act(() => actions.handleExternalDropOnFolder(target, dropEvent([], imageUrl)));

    await vi.waitFor(() => expect(mocks.success).toHaveBeenCalledOnce());
    expect(mocks.stageResources).toHaveBeenCalledWith(expect.objectContaining({
      fallbackResources: [expect.objectContaining({ sourceUrl: imageUrl })],
    }));
    expect(mocks.runDirectUpload).toHaveBeenCalledWith(expect.objectContaining({
      conflictPolicy: 'auto_rename',
      fileName: 'photo.jpg',
      libraryId: target.libraryId,
      parentId: target.id,
    }));
    expect(onUploadSuccess).toHaveBeenCalledWith(target, savedNode);
    const message = readToastText(mocks.success.mock.calls[0][0]);
    expect(message).toContain('photo (1).jpg');
    expect(message).toContain('重名');
  });

  it('keeps the default local-file conflict policy and names a failed file and reason', async () => {
    const localFile = makeFile('/tmp/fixture-local/photo.jpg');
    mocks.toDroppedCandidate.mockReturnValueOnce({ file: localFile, relativePath: localFile.name });
    mocks.runDirectUpload.mockRejectedValueOnce(
      new UploadSessionRequestError(409, 'upload session HTTP 409: 同一目录下已存在同名节点'),
    );
    const { actions, onUploadSuccess } = mountUpload();

    act(() => actions.handleExternalDropOnFolder(target, dropEvent([localFile])));

    await vi.waitFor(() => expect(mocks.error).toHaveBeenCalledOnce());
    expect(mocks.stageResources).not.toHaveBeenCalled();
    expect(mocks.runDirectUpload).toHaveBeenCalledOnce();
    expect(mocks.runDirectUpload.mock.calls[0][0].conflictPolicy).toBeUndefined();
    expect(onUploadSuccess).not.toHaveBeenCalled();
    const message = readToastText(mocks.error.mock.calls[0][0]);
    expect(message).toContain('photo.jpg');
    expect(message).toMatch(/同名|重名|名称已存在/);
  });

  it('reports an unconfirmed commit without calling it a failed upload', async () => {
    const localFile = makeFile('/tmp/fixture-local/photo.jpg');
    mocks.toDroppedCandidate.mockReturnValueOnce({ file: localFile, relativePath: localFile.name });
    mocks.runDirectUpload.mockRejectedValueOnce(
      new UploadCommitUnknownError('fixture-upload', 'fixture-operation', new Error('network error')),
    );
    const { actions, onUploadSuccess } = mountUpload();

    act(() => actions.handleExternalDropOnFolder(target, dropEvent([localFile])));

    await vi.waitFor(() => expect(mocks.warning).toHaveBeenCalledOnce());
    expect(mocks.error).not.toHaveBeenCalled();
    expect(onUploadSuccess).not.toHaveBeenCalled();
    const message = readToastText(mocks.warning.mock.calls[0][0]);
    expect(message).toContain('photo.jpg');
    expect(message).toContain('无法确认');
  });
});
