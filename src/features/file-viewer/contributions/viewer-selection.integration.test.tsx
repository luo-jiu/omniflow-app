import React, { useContext, useMemo, useRef, useState } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
const loadVideoModule = vi.hoisted(() => vi.fn<() => Promise<void>>());
const loadPdfModule = vi.hoisted(() => vi.fn<() => Promise<void>>());
vi.mock('@douyinfe/semi-icons', () => ({ IconCrossStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Spin: () => <div>Loading</div>,
  Modal: ({ visible, children, onCancel }: React.PropsWithChildren<{ visible: boolean; onCancel: () => void }>) => visible
    ? <div role="dialog"><button aria-label="关闭查看器设置" onClick={onCancel} />{children}</div> : null,
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: vi.fn() }));
vi.mock('@/features/file-viewer/services/global-audio-player', () => ({ globalAudioPlayer: { releaseForTab: vi.fn() } }));
vi.mock('@/features/file-viewer/services/floating-video.service', () => ({ floatingVideoService: { releaseForTab: vi.fn() } }));
vi.mock('@/features/workspace-resource-release', () => ({ isDisposingLibraryWorkspace: () => false }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerAccountScope: () => 'user:900001', disposeViewerSessionOnClose: vi.fn() }));
vi.mock('@/features/file-viewer/session/viewer-session-cold-store', () => ({ viewerSessionColdStore: { readSnapshot: async () => null, writeSnapshot: async (value: unknown) => value, deleteResources: async () => undefined, deleteLibrary: async () => undefined, deleteNodes: async () => undefined } }));
vi.mock('@/features/file-viewer/components/text-viewer', () => ({ default: () => <><div data-testid="core-view">Core text</div><CsvViewModes /></> }));
vi.mock('@/features/file-viewer/components/spreadsheet-viewer', () => ({
  default: ({ format }: { format: string }) => <div data-testid="sheet-view" data-format={format}><CsvViewModes /></div>,
}));
vi.mock('@/features/file-viewer/components/image-viewer', () => ({ default: () => null }));
vi.mock('@/features/file-viewer/components/video-viewer', async () => {
  await loadVideoModule();
  return { default: () => <article>Fixture video</article> };
});
vi.mock('@/features/file-viewer/components/comic-viewer', () => ({ default: (props: { active: boolean }) => <div data-testid="comic-view" data-active={props.active}><ViewerOptionsButton /></div> }));
vi.mock('@/features/file-viewer/components/gallery-viewer', () => ({ default: () => null }));
vi.mock('@/features/file-viewer/components/pdf-viewer', async () => {
  await loadPdfModule();
  return { default: () => <article>Fixture PDF</article> };
});
vi.mock('@/features/file-viewer/components/asmr-viewer', () => ({ default: () => null }));
vi.mock('@/features/archive-viewer/components/asmr-archive-viewer', () => ({ default: () => null }));
vi.mock('@/features/archive-viewer/components/comic-archive-viewer', () => ({ default: () => null }));
vi.mock('@/features/archive-viewer/components/gallery-archive-viewer', () => ({ default: () => null }));
vi.mock('@/features/archive-viewer/components/video-archive-viewer', () => ({ default: () => null }));
vi.mock('@/features/audio-viewer/components/unified-audio-viewer', () => ({ default: () => null }));
import FileDispatcher from '../components/file-dispatcher';
import { FileViewerProvider } from '@/contexts/FileViewerContext';
import { FileViewerContext } from '@/contexts/file-viewer.context';
import { viewerRegistry } from './viewer-registry';
import { useViewerSession } from '../session/useViewerSession';
import { viewerSessionRuntime } from '../session/viewer-session-runtime';
import type { FileDispatcherProps } from './viewer.types';
import { disposeViewerSessionOnClose } from '../session';
import ViewerOptionsButton from '../components/ViewerOptionsButton';
import { CsvViewModes } from '../components/CsvViewModes';

let owner: NonNullable<React.ContextType<typeof FileViewerContext>>;
let renderer: TestRenderer.ReactTestRenderer | undefined;
const disposers: Array<() => void> = [];
function Probe() {
  owner = useContext(FileViewerContext)!;
  const tab = owner.tabs[0];
  return tab ? <FileDispatcher key={`${tab.id}:${tab.viewerGeneration ?? 0}`} {...tab} tabId={tab.id} accountScope="user:900001" onSelectViewer={(id, remember) => owner.selectViewer(tab.id, id, remember)} /> : null;
}
function ReadingViewer(props: FileDispatcherProps) {
  const [position, setPosition] = useState(0);
  const current = useRef(position); current.current = position;
  const adapter = useMemo(() => ({ capture: () => ({ position: current.current }), restore: (value: { position: number }) => setPosition(value.position), suspend: () => undefined, resume: () => undefined, estimateSnapshotBytes: () => 64, getPinReasons: () => [] }), []);
  useViewerSession({ accountScope: props.accountScope, libraryId: props.libraryId, nodeId: props.nodeId, viewerKind: 'text', tabId: props.tabId, active: true, adapter, schemaVersion: 1, contentRevision: 'fixture:v1', reloadToken: props.reloadToken ?? 0 });
  return <button data-testid="position" onClick={() => setPosition(5)}>{position}</button>;
}
function select(id: string) { renderer!.root.findByType('select').props.onChange({ target: { value: id } }); }
afterEach(() => { act(() => renderer?.unmount()); disposers.splice(0).forEach(dispose => dispose()); viewerSessionRuntime.dispose(); renderer = undefined; });

it('keeps the editor surface and header fade while a Markdown tab and its module load', async () => {
  // Use a fresh React.lazy boundary even if another test has already opened text.
  vi.resetModules();
  const { default: ColdDispatcher } = await import('../components/file-dispatcher');
  const tab: FileDispatcherProps = {
    accountScope: 'user:900001', libraryId: 900007, nodeId: 900105, tabId: 'node:900105',
    fileUrl: 'https://fixture.invalid/notes.md', fileName: 'notes.md', fileType: 'text',
    contentRevision: null, loading: true,
  };
  const surface = { 'data-text-viewer': true, 'data-scroll-under-tabs': 'viewer' };
  act(() => { renderer = TestRenderer.create(<ColdDispatcher {...tab} fileUrl={null} loading={false} />); });
  expect(renderer!.root.findAllByProps(surface)).toHaveLength(0);
  act(() => renderer!.update(<ColdDispatcher {...tab} />));
  expect(renderer!.root.findByProps(surface).props['aria-busy']).toBe('true');
  act(() => renderer!.update(<ColdDispatcher {...tab} loading={false} />));
  expect(renderer!.root.findByProps({ role: 'status' }).props).toMatchObject(surface);
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(renderer!.root.findByProps({ 'data-testid': 'core-view' }).children).toEqual(['Core text']);
  expect(renderer!.root.findAllByProps({ role: 'status' })).toHaveLength(0);
});

it.each([
  { type: 'pdf', name: 'reader.pdf', load: loadPdfModule, content: 'Fixture PDF' },
  { type: 'video', name: 'sample.mp4', load: loadVideoModule, content: 'Fixture video' },
] as const)('loads the $type viewer on selection and keeps the workspace visible while its module arrives', async ({ type, name, load, content }) => {
  let finishDownload!: () => void;
  load.mockReturnValueOnce(new Promise<void>(resolve => { finishDownload = resolve; }));
  await act(async () => {
    renderer = TestRenderer.create(
      <React.Suspense fallback={<div>Loading workspace</div>}>
        <nav>Fixture directory</nav>
        <FileViewerProvider libraryId={900007}><Probe /></FileViewerProvider>
      </React.Suspense>,
    );
  });
  const directory = renderer!.root.findByType('nav');
  expect(load).not.toHaveBeenCalled();
  try {
    await act(async () => owner.setFileUrl(`https://fixture.invalid/${name}`, name, type, 900102));
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    const pending = JSON.stringify(renderer!.toJSON());
    expect(pending).toContain('Fixture directory');
    expect(pending).not.toContain('Loading workspace');
    expect(renderer!.root.findByProps({ 'aria-busy': 'true' }).children).toEqual([]);
    expect(renderer!.root.findAllByProps({ 'data-text-viewer': true })).toHaveLength(0);
  } finally {
    await act(async () => { finishDownload(); await vi.dynamicImportSettled(); });
  }
  expect(renderer!.root.findByType('article').children).toEqual([content]);
  expect(renderer!.root.findByType('nav')).toBe(directory);
});

it('closes a missing contribution through the actual built-in fallback policy', async () => {
  vi.mocked(disposeViewerSessionOnClose).mockClear();
  await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={900007}><Probe /></FileViewerProvider>); });
  await act(async () => owner.setFileUrl('https://fixture.invalid/image.png', 'image.png', 'image', 900100, { viewerId: 'missing.image' }));
  act(() => owner.closeTab('node:900100'));
  expect(disposeViewerSessionOnClose).toHaveBeenCalledWith(expect.objectContaining({ viewerKind: 'image', viewerId: 'omniflow.viewer.image', nodeId: 900100 }));
});

it('falls back after a contributed view throws without erasing the requested id', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    disposers.push(viewerRegistry.registerBatch('example', [{ id: 'example.broken', title: 'Broken', fileTypes: ['text'], View: () => { throw new Error('Synthetic viewer failure'); } }]));
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={900007}><Probe /></FileViewerProvider>); });
    await act(async () => owner.setFileUrl('https://fixture.invalid/sample.txt', 'sample.txt', 'text', 900099, { viewerId: 'example.broken' }));
    expect(renderer!.root.findAllByProps({ 'data-testid': 'core-view' })).toHaveLength(1);
    expect(owner.tabs[0].viewerId).toBe('example.broken');
    expect(JSON.stringify(renderer!.toJSON())).toContain('已回退到内置查看器');
  } finally { consoleError.mockRestore(); }
});

it('opens CSV as a table, switches to source and back, and keeps plugins in viewer settings', async () => {
  disposers.push(viewerRegistry.registerBatch('example', [
    { id: 'example.csv', title: 'CSV plugin', fileTypes: ['text'], extensions: ['csv'], View: () => <div>CSV plugin</div> },
  ]));
  await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={900007}><Probe /></FileViewerProvider>); });
  await act(async () => owner.setFileUrl('https://fixture.invalid/source', 'sample.CSV', 'text', 900099));
  await act(async () => { await vi.dynamicImportSettled(); });
  const root = renderer!.root;
  const click = (text: string) => act(async () => {
    root.findAllByType('button').find(button => button.children.includes(text))!.props.onClick();
  });
  expect(root.findByProps({ 'data-testid': 'sheet-view' }).props['data-format']).toBe('csv');
  expect(root.findAllByProps({ className: 'viewer-selector' })).toHaveLength(0);
  await click('文本');
  expect(root.findByProps({ 'data-testid': 'core-view' })).toBeDefined();
  await click('表格');
  expect(owner.tabs[0]).toMatchObject({ fileType: 'text', viewerId: 'omniflow.viewer.spreadsheet', viewerGeneration: 2 });
  act(() => root.findByProps({ 'aria-label': '查看器设置' }).props.onClick());
  act(() => select('example.csv'));
  await click('应用');
  expect(owner.tabs[0].viewerId).toBe('example.csv');
  act(() => disposers[0]());
  expect(owner.tabs[0].viewerId).toBe('example.csv');
  expect(root.findByProps({ 'data-testid': 'sheet-view' }).props['data-format']).toBe('csv');
  expect(root.findByProps({ 'aria-label': '查看器设置（已回退到内置查看器）' })).toBeDefined();
  act(() => owner.closeTab('node:900099'));
  expect(disposeViewerSessionOnClose).toHaveBeenCalledWith(expect.objectContaining({ viewerKind: 'spreadsheet', nodeId: 900099 }));
});

it('honors an existing CSV text default without changing it when switching once to the grid', async () => {
  const store = new Map([['omniflow:viewer-associations:v1:user:900001:900007', '{"text:csv":"omniflow.viewer.text"}']]);
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null });
  try {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={900007}><Probe /></FileViewerProvider>); });
    await act(async () => owner.setFileUrl('https://fixture.invalid/one', 'one.csv', 'text', 900100));
    expect(owner.tabs[0].viewerId).toBe('omniflow.viewer.text');
    await act(async () => owner.selectViewer('node:900100', 'omniflow.viewer.spreadsheet'));
    expect(owner.tabs[0].viewerId).toBe('omniflow.viewer.spreadsheet');
    await act(async () => owner.setFileUrl('https://fixture.invalid/two', 'two.CSV', 'text', 900101));
    expect(owner.tabs.find(tab => tab.id === 'node:900101')?.viewerId).toBe('omniflow.viewer.text');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('switches two matching viewers in one tab, isolates reading state and falls back without losing intent', async () => {
  disposers.push(viewerRegistry.registerBatch('example', [
    { id: 'example.a', title: 'A', fileTypes: ['text'], View: ReadingViewer },
    { id: 'example.b', title: 'B', fileTypes: ['text'], View: ReadingViewer },
  ]));
  viewerSessionRuntime.start();
  await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={900007}><Probe /></FileViewerProvider>); });
  await act(async () => owner.setFileUrl('https://fixture.invalid/sample.txt', 'sample.txt', 'text', 900099));
  expect(renderer!.root.findAllByProps({ 'data-testid': 'core-view' })).toHaveLength(1);
  await act(async () => select('example.a'));
  expect(renderer!.root.findAllByProps({ 'data-text-viewer': true })).toHaveLength(0);
  expect(renderer!.root.findByProps({ 'data-viewer-header': true }).findByType('select')).toBeTruthy();
  act(() => renderer!.root.findByProps({ 'data-testid': 'position' }).props.onClick());
  await act(async () => select('example.b'));
  expect(renderer!.root.findByProps({ 'data-testid': 'position' }).children).toEqual(['0']);
  await act(async () => select('example.a'));
  expect(renderer!.root.findByProps({ 'data-testid': 'position' }).children).toEqual(['5']);
  expect(owner.tabs).toHaveLength(1);
  expect(owner.tabs[0].id).toBe('node:900099');
  expect(owner.tabs[0].fileType).toBe('text');
  expect(owner.tabs[0].viewerGeneration).toBe(3);
  act(() => disposers[0]());
  expect(renderer!.root.findAllByProps({ 'data-testid': 'core-view' })).toHaveLength(1);
  expect(owner.tabs[0].viewerId).toBe('example.a');
  expect(JSON.stringify(renderer!.toJSON())).toContain('已回退到内置查看器');
  await act(async () => { disposers.push(viewerRegistry.registerBatch('example', [{ id: 'example.a', title: 'A', fileTypes: ['text'], View: ReadingViewer }])); });
  expect(renderer!.root.findByProps({ 'data-testid': 'position' }).children).toEqual(['5']);
});

it('keeps comic fallback details in the settings dialog and preserves the requested viewer on cancel', async () => {
  await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={900007}><Probe /></FileViewerProvider>); });
  await act(async () => owner.setFileUrl('comic://library/900007/node/900199', '漫画', 'comic', 900199, { viewerId: 'missing.comic' }));
  expect(renderer!.root.findAllByProps({ className: 'viewer-selector' })).toHaveLength(0);
  expect(renderer!.root.findAllByProps({ role: 'dialog' })).toHaveLength(0);
  expect(JSON.stringify(renderer!.toJSON())).not.toContain('原选择与恢复状态保留');
  act(() => renderer!.root.findByProps({ 'aria-label': '查看器设置（已回退到内置查看器）' }).props.onClick());
  expect(renderer!.root.findAllByProps({ role: 'dialog' })).toHaveLength(1);
  expect(JSON.stringify(renderer!.toJSON())).toContain('已回退到内置查看器');
  act(() => renderer!.root.findByProps({ 'aria-label': '关闭查看器设置' }).props.onClick());
  expect(owner.tabs[0].viewerId).toBe('missing.comic');
});

it('applies a comic viewer only after confirmation and suspends the external view while settings are open', async () => {
  disposers.push(viewerRegistry.registerBatch('example', [{ id: 'example.comic', title: '外部漫画', fileTypes: ['comic'],
    View: props => <div data-testid="external-comic" data-active={props.active} /> }]));
  await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={900007}><Probe /></FileViewerProvider>); });
  await act(async () => owner.setFileUrl('comic://library/900007/node/900198', '漫画', 'comic', 900198));
  act(() => renderer!.root.findByProps({ 'aria-label': '查看器设置' }).props.onClick());
  expect(renderer!.root.findByProps({ 'data-testid': 'comic-view' }).props['data-active']).toBe(false);
  act(() => select('example.comic'));
  expect(owner.tabs[0].viewerId).toBeUndefined();
  const apply = renderer!.root.findAllByType('button').find(button => button.children.includes('应用'))!;
  await act(async () => apply.props.onClick());
  expect(owner.tabs).toHaveLength(1);
  expect(owner.tabs[0].viewerId).toBe('example.comic');
  expect(renderer!.root.findByProps({ 'data-testid': 'external-comic' }).props['data-active']).toBe(true);
  act(() => renderer!.root.findByProps({ 'aria-label': '查看器设置' }).props.onClick());
  expect(renderer!.root.findByProps({ 'data-testid': 'external-comic' }).props['data-active']).toBe(false);
  act(() => renderer!.root.findByProps({ 'aria-label': '关闭查看器设置' }).props.onClick());
  expect(renderer!.root.findByProps({ 'data-testid': 'external-comic' }).props['data-active']).toBe(true);
});

it('isolates local grants from plugins, revokes stale opens and reloads, and pages a large text file', async () => {
  const { localPreviewUrl, LOCAL_TEXT_PAGE_BYTES } = await import('../services/local-preview');
  const plugin = vi.fn(() => <div>Unexpected plugin</div>);
  disposers.push(viewerRegistry.registerBatch('example', [
    { id: 'example.local', title: 'Fixture', fileTypes: ['text'], View: plugin },
  ]));
  const path = '/fixture/本机 #1.csv';
  const fileUrl = localPreviewUrl(path);
  const props: FileDispatcherProps = {
    fileUrl, tabId: 'url:' + fileUrl, accountScope: 'test', nodeId: null, libraryId: null,
    contentRevision: null, fileType: 'text', fileName: '本机 #1.csv', loading: true, viewerId: 'example.local',
  };
  const file = { name: props.fileName!, type: 'text', url: 'omniflow-local-file://preview/fresh.txt', size: 2 ** 33 };
  const stale = { ...file, url: 'omniflow-local-file://preview/stale.txt' };
  let resolveFirst!: (preview: typeof file) => void;
  const readLocalPreview = vi.fn().mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve; }))
    .mockResolvedValueOnce(file).mockResolvedValueOnce({ ...file, size: 2, url: 'omniflow-local-file://preview/small.txt' });
  const releaseLocalPreview = vi.fn(async () => {});
  const fetchRange = vi.fn(async (_source: string, request: RequestInit) => {
    const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec(new Headers(request.headers).get('Range')!)!;
    const length = Number(last) - Number(first) + 1;
    expect(length).toBeLessThanOrEqual(LOCAL_TEXT_PAGE_BYTES + 4);
    return new Response('x'.repeat(length), { status: 206, headers: { 'Content-Length': String(length) } });
  });
  vi.stubGlobal('window', { electronAPI: { readLocalPreview, releaseLocalPreview } });
  vi.stubGlobal('fetch', fetchRange);
  try {
    await act(async () => { renderer = TestRenderer.create(<FileDispatcher {...props} />); });
    expect(readLocalPreview).toHaveBeenCalledWith(path);
    await act(async () => renderer!.update(<FileDispatcher {...props} reloadToken={1} />));
    await act(async () => resolveFirst(stale));
    expect(releaseLocalPreview.mock.calls).toEqual([[stale.url]]);
    expect(renderer!.root.findByType('pre').children.join('')).toHaveLength(LOCAL_TEXT_PAGE_BYTES);
    const next = renderer!.root.findAllByType('button').find(button => button.children.includes('下一页'))!;
    await act(async () => next.props.onClick());
    expect(fetchRange).toHaveBeenCalledTimes(2);
    expect(fetchRange.mock.calls[0][1].signal?.aborted).toBe(true);
    await act(async () => renderer!.update(<FileDispatcher {...props} reloadToken={2} />));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(renderer!.root.findByProps({ 'data-testid': 'sheet-view' }).props['data-format']).toBe('csv');
    expect(fetchRange.mock.calls[1][1].signal?.aborted).toBe(true);
    expect(plugin).not.toHaveBeenCalled();
    expect(renderer!.root.findAllByType('a')).toHaveLength(0);
    expect(renderer!.root.findAllByType('select')).toHaveLength(0);
    act(() => renderer!.unmount());
    expect(releaseLocalPreview.mock.calls).toEqual([[stale.url], [file.url], ['omniflow-local-file://preview/small.txt']]);
  } finally {
    act(() => renderer?.unmount());
    renderer = undefined;
    vi.unstubAllGlobals();
  }
});
