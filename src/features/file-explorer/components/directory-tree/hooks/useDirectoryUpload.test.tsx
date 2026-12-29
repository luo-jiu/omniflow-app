import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { UploadCandidateFile } from '@/features/file-explorer/services/desktop-upload-picker.api';
import type { UploadConfirmResult } from '@/service/overlay/types';
import { UploadCommitUnknownError } from '@/modules/upload-center/services/upload-direct';
import { UploadSessionRequestError } from '@/modules/upload-center/services/upload-session.api';
import { API_CONFIG } from '@/config/api';
import { auth } from '@/utils/auth';
import { uploadManager } from '@/utils/uploadManager.ts';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { CollectorFailure } from '@/shared/chrome-collector';
import { getTranslator } from '@/shared/i18n';
import { useDirectoryUpload } from './useDirectoryUpload';

const mocks = vi.hoisted(() => ({
  runDirectUpload: vi.fn(),
  stageResources: vi.fn(),
  collectDropped: vi.fn(),
  info: vi.fn<(options: { onClose?: () => void }) => string>(() => 'upload-progress'),
  close: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  ensureAvailable: vi.fn(),
  openUploadConfirm: vi.fn(),
  cleanup: vi.fn(),
}));

vi.mock('@douyinfe/semi-ui', () => ({
  Toast: {
    close: mocks.close,
    error: mocks.error,
    info: mocks.info,
    success: mocks.success,
    warning: mocks.warning,
  },
}));

vi.mock('@/features/file-explorer/services/desktop-upload-picker.api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/features/file-explorer/services/desktop-upload-picker.api')>(),
  collectDroppedUploadCandidates: mocks.collectDropped,
  pickUploadFilesFromDesktop: vi.fn(),
  pickUploadFoldersFromDesktop: vi.fn(),
}));

vi.mock('@/features/file-explorer/services/external-browser-resource-upload.api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/features/file-explorer/services/external-browser-resource-upload.api')>(),
  stageExternalBrowserResourceUploadCandidates: mocks.stageResources,
}));

vi.mock('@/features/storage-config/services/storage-config.api', () => ({
  fetchProviders: async () => ({
    defaultProvider: 'fixture-provider',
    providers: [{ alias: 'fixture-provider' }, { alias: 'fallback-provider' }],
  }),
}));

vi.mock('@/features/resource-monitor/services/resource-monitor-runtime', () => ({
  resourceMonitorProbeRuntime: {
    start: vi.fn(),
    getState: () => ({ snapshot: null }),
    subscribe: () => () => undefined,
    refresh: async () => undefined,
  },
}));

vi.mock('@/features/resource-monitor/services/storage-provider-health', () => ({
  ensureStorageProviderAvailable: mocks.ensureAvailable,
  getStorageProviderProbeStatus: vi.fn(),
}));

vi.mock('@/service/overlay/overlay.api', () => ({
  openUploadConfirmOverlaySession: mocks.openUploadConfirm,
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
      accountScope: 'viewer:1',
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
  mocks.ensureAvailable.mockResolvedValue({ available: true });
  mocks.cleanup.mockResolvedValue(true);
  mocks.openUploadConfirm.mockImplementation((_props, check) => ({
    result: check('fixture-provider').then(() => ({ type: 'confirm', storageProvider: 'fixture-provider' })),
    updateProps: async () => true,
    cancel: async () => true,
  }));
  vi.stubGlobal('window', { setTimeout, electronAPI: { cleanupTempImportPath: mocks.cleanup } });
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  uploadManager.clearTaskRecords();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('directory drop upload', () => {
  it('reads a pathless browser File during drop, then cleans its staged image on cancel without retry', async () => {
    const service = await vi.importActual<typeof import('@/features/file-explorer/services/external-browser-resource-upload.api')>(
      '@/features/file-explorer/services/external-browser-resource-upload.api',
    );
    mocks.stageResources.mockImplementationOnce(service.stageExternalBrowserResourceUploadCandidates);
    const stageDroppedImage = vi.fn().mockResolvedValue({
      ok: true, fileName: 'photo.jpg', filePath: '/fixture/drag/photo.jpg', size: 9, mimeType: 'image/jpeg', cleanupPath: '/fixture/drag',
    });
    const stagePageDrag = vi.fn().mockResolvedValue([]);
    Object.assign(window, { electronChromeCollector: { stageDroppedImage }, electronEmbeddedBrowser: { stagePageDrag } });
    Object.assign(window.electronAPI, { getDroppedFilePath: () => '' });
    mocks.openUploadConfirm.mockReturnValueOnce({ result: Promise.resolve({ type: 'cancel' }) });
    const event = dropEvent([new File([], '')], imageUrl);
    const { actions } = mountUpload();
    const pending = actions.handleExternalDropOnFolder(target, event);
    event.dataTransfer.getData = () => { throw new Error('drop event expired'); };
    await pending;
    await vi.waitFor(() => expect(mocks.cleanup).toHaveBeenCalledWith('/fixture/drag'));
    expect(stagePageDrag.mock.calls).toEqual([[{ requireCapturedSourceUrl: imageUrl }]]);
    expect(stageDroppedImage.mock.calls).toEqual([[imageUrl]]);
    expect(mocks.openUploadConfirm).toHaveBeenCalledOnce();
    expect(mocks.collectDropped).not.toHaveBeenCalled();
    expect(mocks.runDirectUpload).not.toHaveBeenCalled();
  });

  it('never uses a browser URL after an unreadable path, disk rejection, empty scan, partial scan or cancellation', async () => {
    vi.spyOn(runtimeLogger, 'warn').mockImplementation(() => undefined);
    const file = new File([], 'empty.jpg', { type: 'image/jpeg' });
    const denied = new Error('denied');
    const getDroppedFilePath = vi.fn().mockImplementationOnce(() => { throw denied; }).mockReturnValue('/fixture/empty.jpg');
    Object.assign(window.electronAPI, { getDroppedFilePath });
    mocks.collectDropped.mockRejectedValueOnce(denied).mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ file, relativePath: file.name }]);
    mocks.openUploadConfirm.mockReturnValueOnce({ result: Promise.resolve({ type: 'cancel' }) });
    const { actions } = mountUpload();
    for (let i = 0; i < 3; i++) await actions.handleExternalDropOnFolder(target, dropEvent([file], imageUrl));
    const mixed = [file, new File([], 'virtual.jpg')];
    await actions.handleExternalDropOnFolder(target, dropEvent(mixed, imageUrl));
    expect(mocks.collectDropped.mock.calls).toEqual([[[file]], [[file]], [mixed]]);
    expect(mocks.error).toHaveBeenCalledTimes(2);
    expect(mocks.warning).toHaveBeenCalledOnce();
    expect(mocks.openUploadConfirm).toHaveBeenCalledOnce();
    expect(mocks.stageResources).not.toHaveBeenCalled();
    expect(mocks.runDirectUpload).not.toHaveBeenCalled();
  });

  it('does not fetch a pathless image from MIME alone, an ordinary link or a non-image resource', async () => {
    Object.assign(window.electronAPI, { getDroppedFilePath: () => '' });
    const { actions } = mountUpload();
    const file = new File([], 'photo.jpg', { type: 'image/jpeg' });
    for (const uri of ['', 'https://example.test/page', 'https://example.test/notes.pdf']) {
      await actions.handleExternalDropOnFolder(target, dropEvent([file], uri));
    }
    expect(mocks.warning).toHaveBeenCalledTimes(3);
    expect(mocks.stageResources).not.toHaveBeenCalled();
    expect(mocks.collectDropped).not.toHaveBeenCalled();
    expect(mocks.openUploadConfirm).not.toHaveBeenCalled();
  });

  it('does not expose a rejected public image URL or reopen the drop locally', async () => {
    const warn = vi.spyOn(runtimeLogger, 'warn').mockImplementation(() => undefined);
    const uri = imageUrl + '?fixture=private';
    mocks.stageResources.mockRejectedValueOnce(new Error(uri));
    const { actions } = mountUpload();
    await actions.handleExternalDropOnFolder(target, dropEvent([], uri));
    expect(mocks.error).toHaveBeenCalledWith('网页资源读取失败');
    expect(warn).not.toHaveBeenCalled();
    expect(mocks.stageResources).toHaveBeenCalledOnce();
    expect(mocks.collectDropped).not.toHaveBeenCalled();
    expect(mocks.openUploadConfirm).not.toHaveBeenCalled();
  });

  it.each([
    ['tooLarge', 'upload.feedback.publicImageTooLarge'],
    ['notImage', 'upload.feedback.publicImageFormat'],
    ['blockedSource', 'upload.feedback.publicImageUnavailable'],
    ['invalidSource', 'upload.feedback.publicImageUnavailable'],
    ['unavailable', 'upload.feedback.publicImageUnavailable'],
    ['timeout', 'upload.feedback.resourcesFailed'],
  ] as const)('explains a public image failure without logging its source (%s)', async (code, key) => {
    const warn = vi.spyOn(runtimeLogger, 'warn').mockImplementation(() => undefined);
    mocks.stageResources.mockRejectedValueOnce(new CollectorFailure(code));
    const { actions } = mountUpload();
    await actions.handleExternalDropOnFolder(target, dropEvent([], imageUrl));
    expect(mocks.error).toHaveBeenCalledWith(getTranslator('zh-CN')(key));
    expect(warn).not.toHaveBeenCalled();
    expect(mocks.openUploadConfirm).not.toHaveBeenCalled();
  });

  it('discards a staged image if the login changes while the public image is being read', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    const token = vi.spyOn(auth, 'getToken').mockReturnValue('fixture-first');
    let finish!: (files: UploadCandidateFile[]) => void;
    mocks.stageResources.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const { actions } = mountUpload();
    const pending = actions.handleExternalDropOnFolder(target, dropEvent([], imageUrl));
    token.mockReturnValue('fixture-second');
    finish([{ cleanupPath: '/fixture/late', file: makeFile('/fixture/late/photo.jpg'), relativePath: 'photo.jpg' }]);
    await pending;
    expect(mocks.cleanup).toHaveBeenCalledWith('/fixture/late');
    expect(mocks.openUploadConfirm).not.toHaveBeenCalled();
    expect(mocks.runDirectUpload).not.toHaveBeenCalled();
  });

  it('never starts a queued file or appends a late receipt under a replacement session', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    const token = vi.spyOn(auth, 'getToken').mockReturnValue('fixture-first');
    const files = ['a', 'b'].map(id => makeFile('/tmp/' + id + '/photo.jpg'));
    mocks.collectDropped.mockResolvedValueOnce(files.map(file => ({ file, relativePath: file.name })));
    let finish!: (node: unknown) => void;
    mocks.runDirectUpload.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    uploadManager.setMaxConcurrent(1);
    try {
      const { actions, onUploadSuccess } = mountUpload();
      await act(() => actions.handleExternalDropOnFolder(target, dropEvent(files)));
      await vi.waitFor(() => expect(uploadManager.getSummary().queued).toBe(1));
      token.mockReturnValue('fixture-replacement');
      finish({ id: 41, parentId: target.id });
      await vi.waitFor(() => expect(uploadManager.getSummary().failed).toBe(1));
      expect(mocks.runDirectUpload).toHaveBeenCalledOnce();
      expect(onUploadSuccess).not.toHaveBeenCalled();
      const failed = uploadManager.getTasks().find(task => task.status === 'failed')!;
      expect(uploadManager.retryTask(failed.id)).toBeNull();
      expect(JSON.stringify(uploadManager.getState())).not.toContain('fixture-first');
    } finally {
      uploadManager.setMaxConcurrent(10);
    }
  });

  it('rejects retry against a different backend before opening a replacement upload session', async () => {
    const file = makeFile('/tmp/fixture/photo.jpg');
    mocks.collectDropped.mockResolvedValueOnce([{ file, relativePath: file.name }]);
    mocks.runDirectUpload.mockRejectedValueOnce(new Error('offline'));
    const { actions } = mountUpload();
    await act(() => actions.handleExternalDropOnFolder(target, dropEvent([file])));
    await vi.waitFor(() => expect(mocks.error).toHaveBeenCalledOnce());
    const [failed] = uploadManager.getTasks();
    const backend = API_CONFIG.BASE_URL;
    try {
      API_CONFIG.BASE_URL = 'https://another.example.test/api';
      expect(await uploadManager.retryTask(failed.id)?.terminal).toBe('failed');
      expect(mocks.runDirectUpload).toHaveBeenCalledOnce();
      expect(uploadManager.retryTask(failed.id)).toBeNull();
    } finally {
      API_CONFIG.BASE_URL = backend;
    }
  });

  it('skips the reading notice when a web drop finishes immediately', async () => {
    vi.useFakeTimers();
    mocks.stageResources.mockResolvedValueOnce([]);
    const { actions } = mountUpload();
    await actions.handleExternalDropOnFolder(target, dropEvent([], imageUrl));
    await vi.advanceTimersByTimeAsync(500);
    expect(mocks.info).not.toHaveBeenCalled();
    expect(mocks.warning).toHaveBeenCalledOnce();
  });

  it('uses separate temporary, dismissible notices for concurrent web drops, including failures', async () => {
    vi.useFakeTimers();
    vi.spyOn(runtimeLogger, 'warn').mockImplementation(() => undefined);
    let finish!: (files: UploadCandidateFile[]) => void;
    let fail!: (error: Error) => void;
    mocks.stageResources
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    mocks.info.mockReturnValueOnce('first').mockReturnValueOnce('second');
    const { actions } = mountUpload();
    const first = actions.handleExternalDropOnFolder(target, dropEvent([], imageUrl));
    const second = actions.handleExternalDropOnFolder(target, dropEvent([], imageUrl));
    expect(mocks.info).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(mocks.info).toHaveBeenCalledTimes(2);
    expect(mocks.info).toHaveBeenCalledWith(expect.objectContaining({ duration: 6, showClose: true }));
    fail(new Error('failed to stage'));
    await second;
    expect(mocks.close.mock.calls).toEqual([['second']]);
    expect(mocks.error).toHaveBeenCalledOnce();
    finish([]);
    await first;
    expect(mocks.close.mock.calls).toEqual([['second'], ['first']]);
    expect(mocks.openUploadConfirm).not.toHaveBeenCalled();
  });

  it('continues a delayed drop after its reading notice is dismissed', async () => {
    vi.useFakeTimers();
    let finish!: (files: UploadCandidateFile[]) => void;
    mocks.stageResources.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    mocks.openUploadConfirm.mockReturnValueOnce({ result: Promise.resolve({ type: 'cancel' }) });
    const { actions } = mountUpload();
    const pending = actions.handleExternalDropOnFolder(target, dropEvent([], imageUrl));
    await vi.advanceTimersByTimeAsync(300);
    mocks.info.mock.calls[0][0].onClose?.();
    finish([{ file: makeFile('/tmp/fixture-late/photo.jpg'), relativePath: 'photo.jpg' }]);
    await pending;
    expect(mocks.openUploadConfirm).toHaveBeenCalledOnce();
    expect(mocks.close).not.toHaveBeenCalled();
  });

  it('closes a pending web notice on unmount and cleans up any result arriving late', async () => {
    vi.useFakeTimers();
    let finish!: (files: UploadCandidateFile[]) => void;
    mocks.stageResources.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const { actions } = mountUpload();
    const pending = actions.handleExternalDropOnFolder(target, dropEvent([], imageUrl));
    await vi.advanceTimersByTimeAsync(300);
    act(() => {
      renderer?.unmount();
      renderer = undefined;
    });
    expect(mocks.close).toHaveBeenCalledWith('upload-progress');
    const cleanupPath = '/tmp/fixture-late';
    finish([{ cleanupPath, file: makeFile(`${cleanupPath}/photo.jpg`), relativePath: 'photo.jpg' }]);
    await pending;
    expect(mocks.cleanup).toHaveBeenCalledWith(cleanupPath);
    expect(mocks.openUploadConfirm).not.toHaveBeenCalled();
    expect(mocks.close).toHaveBeenCalledOnce();
  });

  it('does not present an upload confirmation in another workspace if folder enumeration finishes late', async () => {
    let finish!: (files: UploadCandidateFile[]) => void;
    mocks.collectDropped.mockReturnValueOnce(new Promise<UploadCandidateFile[]>(resolve => { finish = resolve; }));
    const localFile = makeFile('/tmp/Album/photo.jpg');
    const { actions } = mountUpload();
    const pending = actions.handleExternalDropOnFolder(target, dropEvent([new File([], 'Album')]));
    act(() => {
      renderer?.unmount();
      renderer = undefined;
    });
    finish([{ file: localFile, relativePath: 'Album/photo.jpg' }]);
    await pending;
    expect(mocks.openUploadConfirm).not.toHaveBeenCalled();
    expect(mocks.runDirectUpload).not.toHaveBeenCalled();
  });

  it('leaves an empty folder drop out of the upload queue', async () => {
    mocks.collectDropped.mockResolvedValueOnce([]);
    const { actions } = mountUpload();
    await act(() => actions.handleExternalDropOnFolder(target, dropEvent([new File([], 'Empty')])));
    expect(mocks.warning).toHaveBeenCalledOnce();
    expect(mocks.openUploadConfirm).not.toHaveBeenCalled();
    expect(mocks.runDirectUpload).not.toHaveBeenCalled();
  });

  it('retains a staged file on failed confirmation and uploads it once after switching storage', async () => {
    const staged: UploadCandidateFile = {
      cleanupPath: '/tmp/fixture-retry',
      relativePath: 'photo.jpg',
      file: makeFile('/tmp/fixture-retry/photo.jpg'),
    };
    let finish: (result: UploadConfirmResult) => void = () => {};
    mocks.openUploadConfirm.mockReturnValueOnce({
      result: new Promise<UploadConfirmResult>(resolve => { finish = resolve; }),
      updateProps: async () => true,
      cancel: async () => true,
    });
    mocks.ensureAvailable.mockResolvedValueOnce({ available: false, message: '存储桶不可用' });
    mocks.stageResources.mockResolvedValueOnce([staged]);
    mocks.runDirectUpload.mockResolvedValueOnce({ id: 36, parentId: target.id, name: 'photo', ext: 'jpg' });
    const { actions } = mountUpload();
    await act(() => actions.handleExternalDropOnFolder(target, dropEvent([], imageUrl)));

    await vi.waitFor(() => expect(mocks.openUploadConfirm).toHaveBeenCalledOnce());
    const [props, check] = mocks.openUploadConfirm.mock.calls[0];
    expect(props.fileSummaries).toEqual([{ name: 'photo.jpg', size: staged.file.size, relativePath: 'photo.jpg' }]);
    await expect(check('fixture-provider')).resolves.toEqual({ available: false, message: '存储桶不可用', reason: 'unavailable' });
    expect(mocks.runDirectUpload).not.toHaveBeenCalled();
    expect(mocks.cleanup).not.toHaveBeenCalled();
    await expect(check('fallback-provider')).resolves.toEqual({ available: true });
    expect(mocks.ensureAvailable.mock.calls).toEqual([
      ['fixture-provider', { forceRefresh: true }],
      ['fallback-provider', { forceRefresh: true }],
    ]);
    finish({ type: 'confirm', storageProvider: 'fallback-provider' });

    await vi.waitFor(() => expect(mocks.success).toHaveBeenCalledOnce());
    expect(mocks.runDirectUpload).toHaveBeenCalledOnce();
    expect(mocks.runDirectUpload).toHaveBeenCalledWith(expect.objectContaining({ storageProvider: 'fallback-provider' }));
    expect(mocks.cleanup).toHaveBeenCalledWith(staged.cleanupPath);
  });

  it('cancels the confirmation and ignores a successful probe after the directory workspace unmounts', async () => {
    const staged: UploadCandidateFile = {
      cleanupPath: '/tmp/fixture-canceled',
      relativePath: 'photo.jpg',
      file: makeFile('/tmp/fixture-canceled/photo.jpg'),
    };
    let finish: (result: UploadConfirmResult) => void = () => {};
    let finishProbe: (result: { available: boolean }) => void = () => {};
    const cancel = vi.fn(async () => {
      finish({ type: 'cancel' });
      return true;
    });
    mocks.openUploadConfirm.mockReturnValueOnce({
      result: new Promise<UploadConfirmResult>(resolve => { finish = resolve; }),
      updateProps: async () => true,
      cancel,
    });
    mocks.ensureAvailable.mockReturnValueOnce(new Promise(resolve => { finishProbe = resolve; }));
    mocks.stageResources.mockResolvedValueOnce([staged]);
    const { actions } = mountUpload();
    await act(() => actions.handleExternalDropOnFolder(target, dropEvent([], imageUrl)));
    await vi.waitFor(() => expect(mocks.openUploadConfirm).toHaveBeenCalledOnce());
    const check = mocks.openUploadConfirm.mock.calls[0][1];
    const pending = check('fixture-provider');
    act(() => {
      renderer?.unmount();
      renderer = undefined;
    });
    finishProbe({ available: true });

    await expect(pending).resolves.toMatchObject({ available: false });
    expect(cancel).toHaveBeenCalledOnce();
    expect(mocks.runDirectUpload).not.toHaveBeenCalled();
    expect(mocks.cleanup).toHaveBeenCalledOnce();
  });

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

    await act(() => actions.handleExternalDropOnFolder(target, dropEvent([], imageUrl)));

    await vi.waitFor(() => expect(mocks.success).toHaveBeenCalledOnce());
    expect(mocks.stageResources).toHaveBeenCalledWith(expect.objectContaining({
      fallbackResources: [expect.objectContaining({ sourceUrl: imageUrl })],
    }), expect.any(Function));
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
    mocks.collectDropped.mockResolvedValueOnce([{ file: localFile, relativePath: localFile.name }]);
    mocks.runDirectUpload.mockRejectedValueOnce(
      new UploadSessionRequestError(409, 'upload session HTTP 409: 同一目录下已存在同名节点'),
    );
    const { actions, onUploadSuccess } = mountUpload();

    await act(() => actions.handleExternalDropOnFolder(target, dropEvent([localFile])));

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
    mocks.collectDropped.mockResolvedValueOnce([{ file: localFile, relativePath: localFile.name }]);
    mocks.runDirectUpload.mockRejectedValueOnce(
      new UploadCommitUnknownError('fixture-upload', 'fixture-operation', new Error('network error')),
    );
    const { actions, onUploadSuccess } = mountUpload();

    await act(() => actions.handleExternalDropOnFolder(target, dropEvent([localFile])));

    await vi.waitFor(() => expect(mocks.warning).toHaveBeenCalledOnce());
    expect(mocks.error).not.toHaveBeenCalled();
    expect(onUploadSuccess).not.toHaveBeenCalled();
    const message = readToastText(mocks.warning.mock.calls[0][0]);
    expect(message).toContain('photo.jpg');
    expect(message).toContain('无法确认');
  });
});
