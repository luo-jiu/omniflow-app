import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { MAX_CANCELLABLE_BINARY_READS } from '@/shared/binary-fetch';
import { readTextDocument } from '@/service/request/read-text-resource';
import * as activityApi from '@/features/personal-activity/services/activity.api';
import * as activityControls from '@/features/personal-activity/controls';
import * as reading from '../../hooks/useReadingActivity';

const mocks = vi.hoisted(() => ({
  user: 7, sessionId: 1, backend: 'https://fixture.invalid', publish: vi.fn(), changed: vi.fn(),
  init: vi.fn(), complete: vi.fn(), status: vi.fn(), abort: vi.fn(), put: vi.fn(), info: vi.fn(),
  session: vi.fn(), getFileLink: vi.fn(), update: vi.fn(),
  detail: vi.fn(), upload: vi.fn(), stage: vi.fn(), cleanup: vi.fn(), capture: vi.fn(), notify: vi.fn(),
  editLease: vi.fn(), lockName: vi.fn((): string | null => null),
  dialog: vi.fn(), draftRead: vi.fn(), draftWrite: vi.fn<(key: unknown, content: string) => Promise<void>>(async () => undefined),
  draftDelete: vi.fn(async () => undefined), save: vi.fn(),
}));
vi.mock('@/utils/auth', () => ({ auth: {
  getUserInfo: () => ({ id: mocks.user }), getToken: () => String(mocks.sessionId), getUsername: () => String(mocks.user),
} }));
vi.mock('@/config/api', () => ({ API_CONFIG: { get BASE_URL() { return mocks.backend; } } }));
vi.mock('@/features/file-viewer/services/file-content-events', () => ({ notifyLibraryFileContentChanged: mocks.changed }));
vi.mock('@/service/auth-session-release', () => ({ clearAuthSessionAndDisposeWorkspaces: vi.fn() }));
vi.mock('@/service/library-window-changes', () => ({
  captureLibraryWindowScope: () => 'test', publishLibraryWindowChange: mocks.publish,
}));
vi.mock('@/modules/upload-center/services/upload-session.api', async importOriginal => ({
  ...await importOriginal<typeof import('@/modules/upload-center/services/upload-session.api')>(),
  initUploadSession: mocks.init, completeUploadSession: mocks.complete, reconcileUploadCompletion: mocks.status,
  abortUploadSession: mocks.abort, signUploadParts: async () => ({ parts: [{ partNumber: 1, url: 'https://fixture.invalid' }] }),
}));
vi.mock('@douyinfe/semi-ui', () => ({
  Button: (props: any) => <button {...props} />,
  Input: (props: any) => <input {...props} />,
  Modal: (props: any) => <div {...props} />,
  Toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() },
}));
vi.mock('@douyinfe/semi-icons', () => ({ IconCopyAdd: () => null, IconDownload: () => null, IconSave: () => null }));
vi.mock('@uiw/react-codemirror', () => ({ default: () => null }));
vi.mock('@/features/file-viewer/services/text-edit-lease', () => ({ textEditLockName: mocks.lockName, openTextEditLease: mocks.editLease }));
vi.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ resolvedTheme: 'dark' }) }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ updateFileTabResource: mocks.notify }) }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: mocks.detail, uploadLocalPathAndCreateNode: mocks.upload,
  getFileLink: mocks.getFileLink, updateNodeFileContent: mocks.update,
}));
vi.mock('@/features/file-explorer/services/tree-locate', () => ({ refreshDirectoryInTree: vi.fn() }));
vi.mock('@/features/file-viewer/session', () => ({
  createViewerResourceKey: (input: unknown) => input,
  createViewerDraftKey: (resource: object, revision: unknown) => ({ ...resource, contentRevision: revision }),
  useViewerSession: (options: unknown) => {
    mocks.session(options);
    return { capture: mocks.capture, notifyRetentionChanged: mocks.notify };
  },
  ViewerDraftStoreError: class extends Error {},
  viewerDraftStore: { getWriteGeneration: () => 0, readLatest: mocks.draftRead, writeDraft: mocks.draftWrite, deleteDraft: mocks.draftDelete },
}));
vi.mock('./text-viewer-save', async importOriginal => ({
  ...await importOriginal<typeof import('./text-viewer-save')>(),
  saveTextWithRevision: mocks.save,
}));

import TextViewer from './index';
import { localFileBody } from './use-local-text-edit';
import { localEditPending } from '../../services/local-text-edits';
import { Input, Modal, Toast } from '@douyinfe/semi-ui';
import CodeMirror from '@uiw/react-codemirror';

let renderer: TestRenderer.ReactTestRenderer | undefined;
const props = { accountScope: 'user:7', libraryId: 3, nodeId: 1, tabId: 'test-tab', url: 'old', fileName: 'old.txt', contentRevision: null };
function saveModal() {
  return renderer!.root.findAllByType(Modal).find(item => item.props.className === 'text-viewer-save-as-modal')!;
}
async function mount(loading = false, waitForContent = true, body?: string, fileName = props.fileName) {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  mocks.stage.mockResolvedValue({ filePath: '/tmp/synthetic-stage.txt' });
  mocks.upload.mockResolvedValue({ id: 3 });
  mocks.cleanup.mockResolvedValue(true);
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), electronAPI: {
    fetchBinary: loading ? () => new Promise(() => undefined) : async (url: string) => ({ status: 200, base64: Buffer.from(body ?? `${url} body`).toString('base64'), truncated: false }),
    createStagedTextFile: mocks.stage, cleanupStagedTextFile: mocks.cleanup,
    saveDownloadFile: mocks.dialog, getTempImportFileInfo: mocks.info, uploadPresignedPut: mocks.put, uploadAbort: vi.fn(),
  } });
  await act(async () => { renderer = TestRenderer.create(<TextViewer {...props} fileName={fileName} />); });
  if (!loading && waitForContent) await vi.waitFor(() => expect(renderer!.root.findByType(CodeMirror).props.value).toBe(body ?? 'old body'));
}
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  mocks.user = 7;
  mocks.sessionId = 1;
  mocks.backend = 'https://fixture.invalid';
  mocks.detail.mockReset();
  mocks.status.mockReset();
  mocks.complete.mockReset();
  mocks.lockName.mockReturnValue(null);
  mocks.editLease.mockReset();
  mocks.draftRead.mockReset();
  mocks.draftWrite.mockResolvedValue(undefined);
  mocks.draftDelete.mockResolvedValue(undefined);
  mocks.save.mockReset();
  mocks.getFileLink.mockReset();
});

it('keeps the same reading surface while Markdown and its draft are loading', async () => {
  let finish!: () => void;
  mocks.draftRead.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  await mount(false, false, '# Notes', 'notes.md');
  const surface = { 'data-text-viewer': true, 'data-scroll-under-tabs': 'viewer' };
  const pending = renderer!.root.findByProps(surface);
  expect(pending.props['aria-busy']).toBe(true);
  expect(pending.findAllByType(CodeMirror)).toHaveLength(0);
  await act(async () => finish());
  await vi.waitFor(() => expect(renderer!.root.findByType('h1').children).toEqual(['Notes']));
  expect(renderer!.root.findByProps(surface)).toBe(pending);
  expect(pending.props['aria-busy']).toBeUndefined();
});

describe('Text viewer save actions', () => {
  it('starts a new reading session and pins marks to each confirmed overwrite in the same tab', async () => {
    mocks.backend = 'https://text-activity.invalid';
    let version = 'old';
    const query = vi.spyOn(activityApi, 'queryActivity').mockImplementation(async () => ({
      generation: 0, enabled: true, summaries: [{ workId: 1, version, clearVersion: 0 }],
    }));
    const observe = vi.spyOn(reading, 'useReadingActivity');
    const mark = vi.spyOn(activityControls, 'saveActivityMark').mockResolvedValue(undefined);
    try {
      await mount();
      const generation = () => observe.mock.lastCall![0].generation;
      const generations = new Set([generation()]);
      mocks.save.mockResolvedValue({ detail: { parentId: 20, libraryId: 3 }, savedNode: { id: 1 } });
      mocks.getFileLink.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('old');
      for (version of ['updated', 'updated again']) {
        act(() => renderer!.root.findByType(CodeMirror).props.onChange(version));
        expect(observe.mock.lastCall![0].ready).toBe(false);
        await act(async () => { await renderer!.root.findByProps({ 'aria-label': '保存' }).props.onClick(); });
        expect(observe.mock.lastCall![0].ready).toBe(true);
        generations.add(generation());
        await act(async () => {
          renderer!.root.findByProps({ 'aria-label': '添加标记' }).props.onClick({ stopPropagation() {} });
        });
        expect(mark.mock.lastCall?.[3]).toBe(version);
      }
      expect(generations.size).toBe(3);
      expect(query).toHaveBeenCalledTimes(3);
    } finally {
      query.mockRestore();
      observe.mockRestore();
      mark.mockRestore();
    }
  });

  it.each(['queued', 'fetching', 'decoding', 'replaced'])('cancels obsolete save validation (%s) but keeps it in the background', async phase => {
    await mount();
    const actual = await vi.importActual<typeof import('./text-viewer-save')>('./text-viewer-save');
    mocks.save.mockImplementationOnce(actual.saveTextWithRevision);
    mocks.detail.mockResolvedValueOnce({ id: 1, libraryId: 3, type: 'file', storageKey: 'file' });
    mocks.getFileLink.mockResolvedValueOnce('validation');
    const worker = { postMessage: vi.fn(), terminate: vi.fn() };
    vi.stubGlobal('Worker', vi.fn(() => worker));
    const fetchBinaryAbort = vi.fn().mockResolvedValue(true);
    const initialFetch = window.electronAPI.fetchBinary;
    const fetchBinary = vi.fn((url: string, options: { requestId: string }) => {
      if (url === 'replacement') return initialFetch(url, options);
      if (phase === 'decoding') return Promise.resolve({ status: 200, base64: 'AAAA'.repeat(131072) });
      return new Promise<never>(() => {});
    });
    Object.assign(window.electronAPI, { fetchBinary, fetchBinaryAbort });
    const blockers = new AbortController();
    const occupied = Promise.allSettled(Array.from({ length: phase === 'queued' ? MAX_CANCELLABLE_BINARY_READS : 0 },
      (_, id) => readTextDocument('occupied/' + id, blockers.signal)));
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('new content'));
    let saving!: Promise<void>;
    act(() => { saving = renderer!.root.findByProps({ 'aria-label': '保存' }).props.onClick(); });
    await vi.waitFor(() => expect(mocks.getFileLink).toHaveBeenCalledOnce());
    await act(async () => renderer!.update(<TextViewer {...props} active={false} />));
    expect(mocks.save.mock.calls[0][0].validationSignal.aborted).toBe(false);
    expect(fetchBinaryAbort).not.toHaveBeenCalled();
    expect(worker.terminate).not.toHaveBeenCalled();
    if (phase === 'replaced') {
      act(() => renderer!.update(<TextViewer {...props} url="replacement" reloadToken={1} />));
    } else {
      act(() => renderer!.unmount());
      renderer = undefined;
    }
    blockers.abort();
    await occupied;
    if (phase === 'queued') expect(fetchBinary).toHaveBeenCalledTimes(MAX_CANCELLABLE_BINARY_READS);
    else if (phase === 'decoding') expect(worker.terminate).toHaveBeenCalledOnce();
    else expect(fetchBinaryAbort).toHaveBeenCalledWith(fetchBinary.mock.calls[0][1].requestId);
    await act(async () => saving);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it.each(['empty', 'rejected'])('keeps the saved buffer until the tab has a usable link after an %s response', async failure => {
    await mount();
    const pins = () => mocks.session.mock.lastCall![0].adapter.getPinReasons();
    mocks.save.mockResolvedValue({ detail: { parentId: 20, libraryId: 3 }, savedNode: { id: 1 } });
    if (failure === 'empty') mocks.getFileLink.mockResolvedValueOnce(' ');
    else mocks.getFileLink.mockRejectedValueOnce(new Error('offline'));
    const save = async (body: string) => {
      act(() => renderer!.root.findByType(CodeMirror).props.onChange(body));
      await act(async () => { await renderer!.root.findByProps({ 'aria-label': '保存' }).props.onClick(); });
      await vi.waitFor(() => expect(renderer!.root.findByProps({ 'aria-label': '保存' }).props.disabled).toBe(true));
    };
    await save('saved while the link service is unavailable');
    await vi.waitFor(() => expect(mocks.getFileLink).toHaveBeenCalledOnce());
    await act(async () => renderer!.update(<TextViewer {...props} active={false} />));
    expect(pins()).toEqual(['busy']);
    expect(renderer!.root.findByType(CodeMirror).props.value).toBe('saved while the link service is unavailable');
    act(() => renderer!.update(<TextViewer {...props} />));
    mocks.getFileLink.mockResolvedValueOnce('new');
    await save('saved again');
    await vi.waitFor(() => expect(pins()).toEqual([]));
    expect(mocks.notify).toHaveBeenCalledWith('test-tab', expect.objectContaining({ fileUrl: 'new' }));
  });

  it('protects the full editing session even after a successful background draft write', async () => {
    await mount();
    const pins = () => mocks.session.mock.lastCall![0].adapter.getPinReasons();
    expect(pins()).toEqual([]);
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('an unsaved change'));
    await act(async () => renderer!.update(<TextViewer {...props} active={false} />));
    expect(mocks.draftWrite).toHaveBeenCalledOnce();
    expect(pins()).toEqual(['dirty']);
    act(() => renderer!.update(<TextViewer {...props} />));
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('old body'));
    await vi.waitFor(() => expect(pins()).toEqual([]));
  });

  it('keeps a peer read-only and recovers the existing draft when editing is handed over', async () => {
    mocks.lockName.mockImplementation(() => 'resource');
    let becomeWriter = () => {};
    mocks.editLease.mockImplementation((_name, callbacks) => {
      callbacks.changed(false);
      becomeWriter = () => callbacks.changed(true);
      return { request: becomeWriter, close() {} };
    });
    mocks.draftRead.mockResolvedValue({ key: { contentRevision: 'older' }, content: 'unsaved elsewhere' });
    await mount();
    expect(renderer!.root.findByType(CodeMirror).props.readOnly).toBe(true);
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('accidental change'));
    await act(async () => renderer!.update(<TextViewer {...props} active={false} />));
    expect(mocks.draftRead).not.toHaveBeenCalled();
    expect(mocks.draftWrite).not.toHaveBeenCalled();
    expect(mocks.draftDelete).not.toHaveBeenCalled();
    await act(async () => { renderer!.update(<TextViewer {...props} />); becomeWriter(); });
    await vi.waitFor(() => expect(renderer!.root.findByProps({ 'aria-label': '草稿恢复' })).toBeDefined());
    expect(mocks.draftRead).toHaveBeenCalledOnce();
    expect(mocks.draftDelete).not.toHaveBeenCalled();
  });

  it('keeps recovery local to its document and previews both versions without replacing the stored draft', async () => {
    let finishRead!: (value: unknown) => void;
    mocks.draftRead.mockReturnValueOnce(new Promise(resolve => { finishRead = resolve; }));
    await mount(false, false);
    await vi.waitFor(() => expect(mocks.draftRead).toHaveBeenCalledOnce());
    expect(renderer!.root.findAllByType(CodeMirror)).toHaveLength(0);
    expect(renderer!.root.findByProps({ className: 'editor-stage' }).children).toHaveLength(0);
    await act(async () => { finishRead({ key: { contentRevision: 'sha256:earlier' }, content: 'retained draft' }); });
    const preview = () => renderer!.root.findAllByType('button').find(item =>
      item.children.includes('查看草稿') || item.children.includes('查看最新文件'))!;
    act(() => preview().props.onClick());
    expect(renderer!.root.findByType(CodeMirror).props.value).toBe('retained draft');
    expect(renderer!.root.findByType(CodeMirror).props.readOnly).toBe(true);
    act(() => renderer!.update(<TextViewer {...props} active={false} />));
    expect(renderer!.root.findAllByProps({ 'aria-label': '草稿恢复' })).toHaveLength(0);
    expect(renderer!.root.findAllByType(Modal).filter(item => item.props.visible)).toHaveLength(0);
    expect(mocks.draftWrite).not.toHaveBeenCalled();
    expect(mocks.draftDelete).not.toHaveBeenCalled();
    act(() => renderer!.update(<TextViewer {...props} />));
    act(() => preview().props.onClick());
    expect(renderer!.root.findByType(CodeMirror).props.value).toBe('old body');
    await act(async () => {
      renderer!.root.findAllByType('button').find(item => item.children.includes('使用最新文件'))!.props.onClick();
    });
    expect(mocks.draftDelete).toHaveBeenCalledTimes(1);
    expect(renderer!.root.findByType(CodeMirror).props.readOnly).toBe(false);
  });

  it('does not delete a persisted draft while its initial read is still pending', async () => {
    let finishRead!: (value: unknown) => void;
    mocks.draftRead.mockReturnValueOnce(new Promise(resolve => { finishRead = resolve; }));
    await mount(false, false);
    await vi.waitFor(() => expect(mocks.draftRead).toHaveBeenCalledOnce());
    act(() => renderer!.unmount());
    renderer = undefined;
    expect(mocks.draftDelete).not.toHaveBeenCalled();
    await act(async () => { finishRead({ key: { contentRevision: 'old' }, content: 'keep me' }); });
    expect(mocks.draftDelete).not.toHaveBeenCalled();
  });

  it('clears dirty and removes an older stored draft when Undo returns to the saved body', async () => {
    await mount();
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('edited'));
    await act(async () => renderer!.update(<TextViewer {...props} active={false} />));
    expect(mocks.draftWrite).toHaveBeenLastCalledWith(expect.anything(), 'edited', expect.anything());
    act(() => renderer!.update(<TextViewer {...props} />));
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('old body'));
    expect(renderer!.root.findByProps({ 'aria-label': '保存' }).props.disabled).toBe(true);
    await act(async () => renderer!.update(<TextViewer {...props} active={false} />));
    expect(mocks.draftDelete).toHaveBeenCalledWith(expect.objectContaining({ nodeId: 1 }));
    expect(mocks.draftWrite).toHaveBeenCalledTimes(1);
  });

  it.each(['\r\n', '\r'])('clears dirty after CodeMirror Undo normalizes %j line breaks', async (lineBreak) => {
    const original = `first${lineBreak}second`;
    const editorBody = EditorState.create({ doc: original }).doc.toString();
    await mount(false, true, original);
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('edited\nsecond'));
    await act(async () => renderer!.update(<TextViewer {...props} active={false} />));
    act(() => renderer!.update(<TextViewer {...props} />));
    act(() => renderer!.root.findByType(CodeMirror).props.onChange(editorBody));
    const save = renderer!.root.findByProps({ 'aria-label': '保存' });
    expect(save.props.disabled).toBe(true);
    await act(async () => { await save.props.onClick(); });
    expect(mocks.save).not.toHaveBeenCalled();
    await act(async () => renderer!.update(<TextViewer {...props} active={false} />));
    expect(mocks.draftDelete).toHaveBeenCalledWith(expect.objectContaining({ nodeId: 1 }));
    expect(mocks.draftWrite).toHaveBeenCalledTimes(1);
  });

  it.each(['\r\n', '\r'])('cleans a normalization-only draft without rewriting the original %j body', async (lineBreak) => {
    const original = `first${lineBreak}second`;
    mocks.draftRead.mockResolvedValueOnce({ key: { contentRevision: 'old' }, content: 'first\nsecond' });
    await mount(false, true, original);
    expect(renderer!.root.findAllByProps({ 'aria-label': '草稿恢复' })).toHaveLength(0);
    expect(mocks.draftDelete).toHaveBeenCalledOnce();
    await act(async () => { await renderer!.root.findByProps({ 'aria-label': '保存' }).props.onClick(); });
    expect(mocks.save).not.toHaveBeenCalled();
    expect(renderer!.root.findByType(CodeMirror).props.value).toBe(original);
  });

  it('finishes Undo cleanup before an immediate external reload reads persisted drafts', async () => {
    let stored: { key: unknown; content: string } | undefined;
    mocks.draftRead.mockImplementation(async () => stored);
    mocks.draftWrite.mockImplementation(async (key: unknown, content: string) => { stored = { key, content }; });
    mocks.draftDelete.mockImplementation(async () => { stored = undefined; });
    await mount();
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('older stored edit'));
    await act(async () => renderer!.update(<TextViewer {...props} active={false} />));
    act(() => renderer!.update(<TextViewer {...props} />));
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('old body'));
    await act(async () => renderer!.update(<TextViewer {...props} url="updated" reloadToken={1} />));
    await vi.waitFor(() => expect(renderer!.root.findByType(CodeMirror).props.value).toBe('updated body'));
    expect(renderer!.root.findAllByProps({ 'aria-label': '草稿恢复' })).toHaveLength(0);
    expect(stored).toBeUndefined();
  });

  it('flushes the latest input when it changes during an asynchronous draft write', async () => {
    await mount();
    let finishWrite!: () => void;
    mocks.draftWrite.mockReturnValueOnce(new Promise<void>(resolve => { finishWrite = resolve; }));
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('first edit'));
    act(() => renderer!.update(<TextViewer {...props} active={false} />));
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('later edit'));
    await act(async () => { finishWrite(); });
    expect(mocks.draftWrite).toHaveBeenLastCalledWith(expect.anything(), 'later edit', expect.anything());
  });

  it('flushes an outgoing buffer under its original resource identity', async () => {
    await mount();
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('node one draft'));
    await act(async () => renderer!.update(<TextViewer {...props} nodeId={2} url="new" />));
    expect(mocks.draftWrite).toHaveBeenCalledWith(expect.objectContaining({ nodeId: 1 }), 'node one draft', expect.anything());
    await vi.waitFor(() => expect(renderer!.root.findByType(CodeMirror).props.value).toBe('new body'));
  });

  it.each([
    ['later edit', true],
    ['old body', true],
    ['saved snapshot', false],
  ])('keeps the current buffer %s after the saved baseline changes', async (currentBody, dirty) => {
    await mount();
    let finishSave!: (value: unknown) => void;
    mocks.save.mockReturnValueOnce(new Promise(resolve => { finishSave = resolve; }));
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('saved snapshot'));
    act(() => { void renderer!.root.findByProps({ 'aria-label': '保存' }).props.onClick(); });
    await vi.waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('intermediate typing'));
    act(() => renderer!.root.findByType(CodeMirror).props.onChange(currentBody));
    await act(async () => { finishSave({ detail: { parentId: 20, libraryId: 3 }, savedNode: { id: 1 } }); });
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ content: 'saved snapshot' }));
    expect(renderer!.root.findByType(CodeMirror).props.value).toBe(currentBody);
    expect(renderer!.root.findByProps({ 'aria-label': '保存' }).props.disabled).toBe(!dirty);
    if (dirty) expect(mocks.draftWrite).toHaveBeenLastCalledWith(expect.anything(), currentBody, expect.anything());
  });

  it('keeps a restored CRLF draft clean when Undo returns to its submitted body during save', async () => {
    mocks.draftRead.mockResolvedValueOnce({ key: { contentRevision: 'old' }, content: 'draft\r\nbody' });
    await mount(false, true, 'old\r\nbody');
    act(() => renderer!.root.findAllByType('button').find(item => item.children.includes('恢复草稿'))!.props.onClick());
    let finishSave!: (value: unknown) => void;
    mocks.save.mockReturnValueOnce(new Promise(resolve => { finishSave = resolve; }));
    act(() => { void renderer!.root.findByProps({ 'aria-label': '保存' }).props.onClick(); });
    await vi.waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('later\nbody'));
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('draft\nbody'));
    await act(async () => { finishSave({ detail: { parentId: 20, libraryId: 3 }, savedNode: { id: 1 } }); });
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ content: 'draft\r\nbody' }));
    expect(renderer!.root.findByProps({ 'aria-label': '保存' }).props.disabled).toBe(true);
    expect(mocks.draftWrite).not.toHaveBeenCalled();
  });

  it('persists an unsaved buffer before external reload and shows a conflict without losing the draft', async () => {
    await mount();
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('my unsaved draft'));
    mocks.draftRead.mockResolvedValueOnce({ key: { contentRevision: 'sha256:old' }, content: 'my unsaved draft' });
    await act(async () => { renderer!.update(<TextViewer {...props} url="updated" reloadToken={1} />); });
    expect(mocks.draftWrite).toHaveBeenCalledWith(expect.anything(), 'my unsaved draft', expect.anything());
    await vi.waitFor(() => expect(renderer!.root.findByProps({ 'aria-label': '草稿恢复' })).toBeTruthy());
    expect(renderer!.root.findAllByType(Modal)).toHaveLength(1);
    expect(renderer!.root.findByType(CodeMirror).props.readOnly).toBe(true);
    expect(renderer!.root.findByProps({ 'aria-label': '下载' }).props.disabled).toBe(false);
    const restore = renderer!.root.findAllByType('button').find(item => item.children.includes('恢复草稿'))!;
    act(() => restore.props.onClick());
    expect(renderer!.root.findByType(CodeMirror).props.value).toBe('my unsaved draft');
    expect(renderer!.root.findByType(CodeMirror).props.readOnly).toBe(false);
  });
  it('loads external updates directly when the buffer has no local edits', async () => {
    await mount();
    await act(async () => { renderer!.update(<TextViewer {...props} url="updated" reloadToken={1} />); });
    await vi.waitFor(() => expect(renderer!.root.findByType(CodeMirror).props.value).toBe('updated body'));
    expect(mocks.draftWrite).not.toHaveBeenCalled();
  });
  it('keeps the current buffer accessible when draft persistence fails during refresh', async () => {
    await mount();
    act(() => renderer!.root.findByType(CodeMirror).props.onChange('only in memory'));
    mocks.draftWrite.mockRejectedValueOnce(new Error('disk full'));
    await act(async () => { renderer!.update(<TextViewer {...props} url="updated" reloadToken={1} />); });
    await vi.waitFor(() => expect(renderer!.root.findByType(CodeMirror).props.value).toBe('only in memory'));
    expect(renderer!.root.findByProps({ 'aria-label': '下载' }).props.disabled).toBe(false);
  });
  it('blocks save-as and download before document content is available', async () => {
    await mount(true);
    expect(renderer!.root.findAllByType(CodeMirror)).toHaveLength(0);
    expect(renderer!.root.findByProps({ className: 'editor-stage' }).children).toHaveLength(0);
    for (const label of ['另存为', '下载']) {
      const button = renderer!.root.findByProps({ 'aria-label': label });
      expect(button.props.disabled).toBe(true);
      act(() => button.props.onClick());
    }
    expect(saveModal().props.visible).toBe(false);
    expect(mocks.dialog).not.toHaveBeenCalled();
    expect(mocks.detail).not.toHaveBeenCalled();
  });
  it('takes a content snapshot before metadata awaits and rejects same-tick double submission', async () => {
    let resolve!: (value: unknown) => void;
    mocks.detail.mockReturnValue(new Promise(done => { resolve = done; }));
    await mount();
    act(() => renderer!.root.findByProps({ 'aria-label': '另存为' }).props.onClick());
    const submit = saveModal().props.onOk;
    act(() => { submit(); submit(); });
    expect(mocks.detail).toHaveBeenCalledTimes(1);
    await act(async () => { renderer!.update(<TextViewer {...props} nodeId={2} url="new" fileName="new.txt" />); });
    await vi.waitFor(() => expect(renderer!.root.findByType(CodeMirror).props.value).toBe('new body'));
    await act(async () => { resolve({ id: 1, type: 'file', parentId: 20, libraryId: 3 }); });
    expect(mocks.stage).toHaveBeenCalledWith('old.txt', 'old body');
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.cleanup).toHaveBeenCalledTimes(1);
  });
  it('closes the local modal when its viewer becomes inactive', async () => {
    await mount();
    act(() => renderer!.root.findByProps({ 'aria-label': '另存为' }).props.onClick());
    expect(saveModal().props.visible).toBe(true);
    act(() => renderer!.update(<TextViewer {...props} active={false} />));
    expect(saveModal().props.visible).toBe(false);
  });
});

it('shows local Markdown as read-only source without remote images, drafts, or binary IPC', async () => {
  const text = '![remote](https://example.invalid/image.png)\n<script>doNotRun()</script>';
  const url = 'omniflow-local-file://preview/only-source.txt';
  const fetchBinary = vi.fn();
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), electronAPI: { fetchBinary } });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(text, {
    status: 206, headers: { 'Content-Length': String(text.length) },
  })));
  await act(async () => {
    renderer = TestRenderer.create(<TextViewer {...props} accountScope={null} libraryId={null} nodeId={null}
      url={url} localFileSize={text.length} fileName="example.md" />);
  });
  expect(renderer!.root.findByType(CodeMirror).props).toMatchObject({ value: text, readOnly: true });
  expect(renderer!.root.findAllByType('img')).toHaveLength(0);
  expect(renderer!.root.findAllByProps({ 'aria-label': '保存' })).toHaveLength(0);
  expect(fetchBinary).not.toHaveBeenCalled();
  expect(mocks.draftRead).not.toHaveBeenCalled();
  expect(mocks.draftWrite).not.toHaveBeenCalled();
});

it('saves only the submitted version, preserves CRLF, and keeps subsequent input outside library drafts', async () => {
  const url = 'omniflow-local-file://preview/selected.txt';
  const original = 'a\r\nb';
  let finish!: (saved: string) => void;
  const saveLocalText = vi.fn().mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve; }))
    .mockResolvedValueOnce('conflict').mockResolvedValue('saved');
  const saveLocalTextCopy = vi.fn().mockResolvedValue('saved');
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), electronAPI: { saveLocalText, saveLocalTextCopy } });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(original, {
    status: 206, headers: { 'Content-Length': String(original.length) },
  })));
  const localProps = { ...props, url, localFileSize: original.length, localEditable: true, accountScope: null, libraryId: null, nodeId: null };
  await act(async () => { renderer = TestRenderer.create(<TextViewer {...localProps} />); });
  const change = (text: string) => act(() => { renderer!.root.findByType(CodeMirror).props.onChange(text); });
  const save = () => renderer!.root.findByProps({ 'aria-label': '保存' }).props.onClick();
  expect(renderer!.root.findByType(CodeMirror).props).toMatchObject({ value: 'a\nb', readOnly: false });
  change('a\nbb');
  change('a\nb');
  expect(localEditPending(props.tabId)).toBe(false);
  change('a\nbb');
  let writing!: Promise<void>;
  act(() => { writing = save(); });
  change('a\nbbb');
  await act(async () => { finish('saved'); await writing; });
  expect(saveLocalText).toHaveBeenCalledWith(url, original, 'a\r\nbb');
  expect(localEditPending(props.tabId)).toBe(true);
  await act(async () => save());
  expect(saveLocalText).toHaveBeenLastCalledWith(url, 'a\r\nbb', 'a\r\nbbb');
  expect(renderer!.root.findByProps({ role: 'alert' })).toBeTruthy();
  await act(async () => { renderer!.root.findByProps({ 'aria-label': '保存副本' }).props.onClick(); });
  expect(saveLocalTextCopy).toHaveBeenCalledWith(url, 'a\r\nbbb');
  expect(localEditPending(props.tabId)).toBe(true);
  await act(async () => { renderer!.update(<TextViewer {...localProps} active={false} />); });
  expect(mocks.draftWrite).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.stage).not.toHaveBeenCalled();
  await act(async () => { renderer!.update(<TextViewer {...localProps} />); });
  await act(async () => save());
  expect(localEditPending(props.tabId)).toBe(false);
});

it('preserves CR and mixed line breaks when editing individual lines', () => {
  expect(localFileBody('a\rb', 'a\nb\nc')).toBe('a\rb\rc');
  expect(localFileBody('a\r\nb\nc', 'a\nB\nc')).toBe('a\r\nB\nc');
  expect(localFileBody('a\r\nb\nc', 'intro\na\nb\nc')).toBe('intro\r\na\r\nb\nc');
});
describe('Library text write boundaries', () => {
  const source = { id: 1, libraryId: 3, type: 'file', parentId: 20, storageKey: 'old' };
  const copy = {
    ...source, id: 8, name: 'old (1)', ext: 'txt', storageKey: 'fresh', storageProvider: 'fixture',
    storageBucket: 'example', mimeType: 'text/plain', fileSize: 8,
  };
  const openCopy = () => act(() => renderer!.root.findByProps({ 'aria-label': '另存为' }).props.onClick());
  const edit = (content: string) => act(() => renderer!.root.findByType(CodeMirror).props.onChange(content));
  const submit = async () => {
    await act(async () => { saveModal().props.onOk(); });
    await vi.waitFor(() => expect(saveModal().props.confirmLoading).toBe(false));
  };
  const files = () => vi.importActual<typeof import('@/features/file-explorer/services/file.api')>('@/features/file-explorer/services/file.api');

  async function openDirectCopy() {
    await mount();
    mocks.detail.mockResolvedValue(source);
    mocks.upload.mockImplementation((await files()).uploadLocalPathAndCreateNode);
    mocks.info.mockImplementation(async () => ({ filePath: '/tmp/synthetic-stage.txt', name: mocks.stage.mock.lastCall![0], size: 8 }));
    mocks.init.mockResolvedValue({ uploadId: 'upload', storageKey: 'fresh', mode: 'single', totalParts: 1, partSize: 8 });
    mocks.put.mockResolvedValue({ etag: 'receipt', sourceSize: 8, sourceVersion: 'v1' });
    mocks.abort.mockResolvedValue(undefined);
    openCopy();
  }

  it('copies the selected recovery preview without resolving or clearing its draft', async () => {
    mocks.draftRead.mockResolvedValueOnce({ key: { contentRevision: 'sha256:earlier' }, content: 'my draft' });
    await mount();
    act(() => renderer!.root.findAllByType('button').find(button => button.children.includes('查看草稿'))!.props.onClick());
    mocks.detail.mockResolvedValueOnce(source);
    openCopy();
    await submit();
    expect(mocks.stage).toHaveBeenCalledWith('old.txt', 'my draft');
    expect(mocks.draftDelete).not.toHaveBeenCalled();
    expect(mocks.draftWrite).not.toHaveBeenCalled();
    expect(renderer!.root.findByType(CodeMirror).props.readOnly).toBe(true);
    expect(Toast.success).toHaveBeenCalledOnce();
  });

  it('only rechecks the original operation after a lost completion and an unavailable status', async () => {
    await openDirectCopy();
    mocks.complete.mockRejectedValueOnce(new Error('lost'));
    mocks.status.mockResolvedValueOnce({ state: 'unknown' }).mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({ state: 'committed', node: copy });
    for (let i = 0; i < 2; i++) {
      await submit();
      expect(saveModal().props.visible).toBe(true);
      expect(Toast.success).not.toHaveBeenCalled();
      expect(mocks.publish).not.toHaveBeenCalled();
    }
    await submit();
    expect(saveModal().props.visible).toBe(false);
    const { clientOperationId, conflictPolicy } = mocks.complete.mock.calls[0][0];
    expect(clientOperationId).toBeTruthy();
    expect(conflictPolicy).toBe('auto_rename');
    expect(mocks.init.mock.calls[0][0]).toMatchObject({ libraryId: 3, parentId: 20, strictParent: true });
    expect(mocks.status.mock.calls.map(([id]) => id)).toEqual([clientOperationId, clientOperationId, clientOperationId]);
    for (const action of [mocks.detail, mocks.stage, mocks.info, mocks.init, mocks.put, mocks.complete,
      mocks.cleanup, mocks.publish, Toast.success]) expect(action).toHaveBeenCalledOnce();
    expect(mocks.abort).not.toHaveBeenCalled();
    expect(mocks.draftDelete).not.toHaveBeenCalled();
  });

  it('distinguishes changed names and content but remembers pending requests until the dialog closes', async () => {
    await openDirectCopy();
    mocks.complete.mockRejectedValue(new Error('lost'));
    mocks.status.mockResolvedValue({ state: 'unknown' });
    const rename = (name: string) => act(() => saveModal().findByType(Input).props.onChange(name));
    await submit();
    rename('copy.txt');
    await submit();
    rename('old.txt');
    edit('new body');
    await submit();
    edit('old body');
    await submit();
    expect(mocks.status.mock.calls[3]).toEqual(mocks.status.mock.calls[0]);
    expect(mocks.complete).toHaveBeenCalledTimes(3);
    act(() => saveModal().props.onCancel());
    openCopy();
    await submit();
    expect(new Set(mocks.complete.mock.calls.map(([request]) => request.clientOperationId)).size).toBe(4);
    expect(mocks.cleanup).toHaveBeenCalledTimes(4);
  });

  it('can submit again after definitive rejection and does not repeat a committed upload on cleanup failure', async () => {
    await openDirectCopy();
    const { UploadSessionRequestError } = await import('@/modules/upload-center/services/upload-session.api');
    mocks.complete.mockRejectedValueOnce(new UploadSessionRequestError(400, 'rejected')).mockResolvedValueOnce(copy);
    await submit();
    expect(saveModal().props.visible).toBe(true);
    mocks.cleanup.mockRejectedValueOnce(new Error('cleanup'));
    await submit();
    expect(mocks.status).not.toHaveBeenCalled();
    expect(mocks.complete).toHaveBeenCalledTimes(2);
    expect(mocks.cleanup).toHaveBeenCalledTimes(2);
    expect(saveModal().props.visible).toBe(false);
    expect(Toast.success).toHaveBeenCalledOnce();
  });

  it.each(['user', 'session', 'backend', 'library', 'unmount'])('stops before staging on %s change while fetching details', async changed => {
    await openDirectCopy();
    let release!: (result: unknown) => void;
    mocks.detail.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    act(() => saveModal().props.onOk());
    if (changed === 'user') mocks.user++;
    if (changed === 'session') mocks.sessionId++;
    if (changed === 'backend') mocks.backend = 'https://changed.invalid';
    if (changed === 'library') await act(async () => renderer!.update(<TextViewer {...props} libraryId={4} url="next" />));
    if (changed === 'unmount') act(() => renderer!.unmount());
    await act(async () => { release(source); });
    expect(mocks.detail).toHaveBeenCalledOnce();
    for (const action of [mocks.stage, mocks.upload, mocks.init, Toast.success]) expect(action).not.toHaveBeenCalled();
  });

  it.each(['stage', 'info'])('always releases the temporary file if the account changes during %s', async phase => {
    await openDirectCopy();
    let release!: (result: unknown) => void;
    const wait = phase === 'stage' ? mocks.stage : mocks.info;
    wait.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    act(() => saveModal().props.onOk());
    await vi.waitFor(() => expect(wait).toHaveBeenCalledOnce());
    mocks.user++;
    await act(async () => { release({ filePath: '/tmp/synthetic-stage.txt', name: 'old.txt', size: 8 }); });
    expect(mocks.cleanup).toHaveBeenCalledWith('/tmp/synthetic-stage.txt');
    expect(mocks.init).not.toHaveBeenCalled();
    expect(Toast.success).not.toHaveBeenCalled();
  });

  it.each([{ id: 3 }, { libraryId: 8 }, { type: 'dir' }, { parentId: 0 }])('rejects an invalid source %j before staging', async patch => {
    await openDirectCopy();
    mocks.detail.mockResolvedValueOnce({ ...source, ...patch });
    await submit();
    expect(mocks.stage).not.toHaveBeenCalled();
    expect(saveModal().props.visible).toBe(true);
    expect(Toast.error).toHaveBeenCalledOnce();
  });

  async function editForSave(content = 'new body') {
    await mount();
    mocks.save.mockImplementationOnce((await vi.importActual<typeof import('./text-viewer-save')>('./text-viewer-save')).saveTextWithRevision);
    mocks.update.mockImplementationOnce((await files()).updateNodeFileContent);
    mocks.detail.mockResolvedValueOnce(source);
    mocks.getFileLink.mockResolvedValueOnce('old');
    edit(content);
    return renderer!.root.findByProps({ 'aria-label': '保存' }).props.onClick;
  }

  it.each([
    { status: 200, data: {} }, { status: 200, data: [] }, { status: 200, data: { ...copy, libraryId: 4, type: 'dir' } },
    { status: 500, data: null },
  ])('retains the draft for invalid save receipt %j', async ({ status, data }) => {
    const save = await editForSave();
    const fetch = vi.fn(async () => ({ status, body: { code: status === 200 ? '0' : 'error', data } }));
    Object.assign(window.electronAPI, { fetch });
    await act(async () => { await save(); });
    expect(fetch).toHaveBeenCalledOnce();
    expect(mocks.getFileLink).toHaveBeenCalledOnce();
    expect(renderer!.root.findByProps({ 'aria-label': '保存' }).props.disabled).toBe(false);
    for (const action of [mocks.draftDelete, mocks.publish, mocks.changed, Toast.success]) expect(action).not.toHaveBeenCalled();
    await act(async () => renderer!.update(<TextViewer {...props} active={false} />));
    expect(mocks.draftWrite).toHaveBeenCalledWith(expect.anything(), 'new body', expect.anything());
  });

  it('accepts a verified zero-byte save even when the size field was omitted', async () => {
    const save = await editForSave('');
    const fetch = vi.fn(async () => ({ status: 200, body: { code: '0', data: { ...copy, id: 1, fileSize: undefined } } }));
    Object.assign(window.electronAPI, { fetch });
    await act(async () => { await save(); });
    for (const action of [fetch, mocks.draftDelete, mocks.publish, Toast.success]) expect(action).toHaveBeenCalledOnce();
    expect(renderer!.root.findByProps({ 'aria-label': '保存' }).props.disabled).toBe(true);
  });

  it('keeps the editor dirty on a server conflict and requests a fresh view', async () => {
    const save = await editForSave();
    Object.assign(window.electronAPI, { fetch: async () => ({ status: 409, body: { code: 'conflict' } }) });
    await act(async () => { await save(); });
    expect(Toast.error).toHaveBeenCalledWith(expect.stringContaining('草稿已保留'));
    expect(mocks.changed).toHaveBeenCalledWith(expect.objectContaining({ accountScope: 'user:7', libraryId: 3, nodeId: 1 }));
    for (const action of [mocks.draftDelete, mocks.publish, Toast.success]) expect(action).not.toHaveBeenCalled();
    expect(renderer!.root.findByProps({ 'aria-label': '保存' }).props.disabled).toBe(false);
  });

  it.each(['read', 'user', 'backend'])('protects the draft on a delayed save after changing identity (%s)', async phase => {
    const save = await editForSave();
    let release!: (result: unknown) => void;
    const pending = vi.fn(() => new Promise(resolve => { release = resolve; }));
    Object.assign(window.electronAPI, phase === 'read' ? { fetchBinary: pending } : { fetch: pending });
    let saving!: Promise<void>;
    act(() => { saving = save(); });
    await vi.waitFor(() => expect(pending).toHaveBeenCalledOnce());
    if (phase === 'backend') mocks.backend = 'https://changed.invalid';
    else mocks.user++;
    await act(async () => {
      release(phase === 'read'
        ? { status: 200, base64: Buffer.from('old body').toString('base64'), truncated: false }
        : { status: 200, body: { code: '0', data: { ...copy, id: 1 } } });
      await saving;
    });
    expect(mocks.update).toHaveBeenCalledTimes(phase === 'read' ? 0 : 1);
    expect(mocks.getFileLink).toHaveBeenCalledOnce();
    expect(Toast.success).not.toHaveBeenCalled();
    expect(mocks.draftDelete).not.toHaveBeenCalled();
    expect(renderer!.root.findByProps({ 'aria-label': '保存' }).props.disabled).toBe(false);
  });
});
