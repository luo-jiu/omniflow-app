import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
vi.mock('@douyinfe/semi-ui', () => ({ Tooltip: ({ children }: React.PropsWithChildren) => <>{children}</>, Toast: { warning: vi.fn() } }));
vi.mock('./hooks/useToolWorkspaceLayout', () => ({ useToolWorkspaceLayout: () => ({ layout: { navWidth: 208, toolOrder: ['subtitle-translation'] }, saveNavWidth: vi.fn(), saveToolOrder: vi.fn() }) }));
vi.mock('./hooks/useSubtitleTranslation', () => ({ useSubtitleTranslation: () => ({ handlers: {}, resetState: vi.fn() }) }));
vi.mock('@/features/workspace-resource-release', () => ({ isDisposingLibraryWorkspace: () => false }));
vi.mock('./ToolWorkspaceSubtitle', () => ({ default: () => <div>Built-in subtitle view</div> }));
vi.mock('./ToolWorkspaceMedia', () => ({ default: () => null }));
vi.mock('./ToolWorkspaceQQMusicLyrics', () => ({
  default: ({ rootNodeId }: { rootNodeId: number }) => <div data-testid="lyrics-root">{rootNodeId}</div>,
}));
vi.mock('@/features/ai-services/AIServiceWorkspace', () => ({ default: () => null }));
vi.mock('@/features/plugin-workspaces/PluginWorkspace', () => ({ default: () => null }));
vi.mock('@/features/plugin-commands/PluginCommandWorkspace', () => ({ default: ({ request, selectedNodeIds }: { request?: { commandId: string }; selectedNodeIds?: number[] }) => (
  <div data-testid="manual-command-view" data-command={request?.commandId} data-selection={selectedNodeIds?.join(',')} />
) }));
import ToolWorkspace from './index';
import ToolWorkspaceMedia from './ToolWorkspaceMedia';
import { hlsWorkspaceKey, type ToolWorkspaceMediaHlsRequest } from './types';
import { parseHlsManifest } from '../../../electron/service/embedded-browser/cat-catch-port/hls/parser';
import { createHlsDownloadPlan } from '../../../electron/service/embedded-browser/cat-catch-port/hls/plan';
import { toolRegistry } from './tool-registry';
import { toolCommands } from './tool-commands';
import { I18nProvider } from '@/shared/i18n/react';
import { clearAllToolWorkspaceStates, createDefaultToolWorkspaceState, loadToolWorkspaceState, saveToolWorkspaceState } from './tool-workspace.state';
import { ROUNDED_OUTLINE_PATHS } from '@/shared/rounded-outline-icons';

let renderer: TestRenderer.ReactTestRenderer | undefined;
let dispose: (() => void) | undefined;
afterEach(() => { act(() => { renderer?.unmount(); dispose?.(); }); renderer = undefined; dispose = undefined; clearAllToolWorkspaceStates(); vi.unstubAllGlobals(); });

it('renders each built-in tool and collapse action with its shared outline', () => {
  act(() => { renderer = TestRenderer.create(<ToolWorkspace mediaQueue={{ entries: [], dispatch: vi.fn() }} libraryId={900007} rootNodeId={null} selectedTreeNode={null} />); });

  const outlines = [
    ['AI 服务配置', 'settings'],
    ['QQ 音乐歌词', 'media-hub'],
    ['AI 字幕翻译', 'captions'],
    ['媒体处理', 'film'],
    ['插件工具', 'puzzle'],
    ['收起工具区导航', 'chevrons-left'],
  ] as const;

  for (const [label, outline] of outlines) {
    const button = renderer!.root.find(node => node.type === 'button' && node.props['aria-label'] === label);
    const slot = button.find(node => node.type === 'span' && node.props.className?.split(' ').includes('app-outline-icon'));
    expect(slot.props['aria-hidden']).toBe('true');
    expect(slot.props['data-inherit-color']).toBe(true);
    const svg = slot.findByType('svg');
    expect(svg.props).toMatchObject({
      width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
      strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round',
    });
    expect(svg.findAllByType('path').map(path => path.props.d)).toEqual(ROUNDED_OUTLINE_PATHS[outline]);
  }
});

it('opens the plugin launcher from a captured request while preserving the tree selection', () => {
  act(() => { renderer = TestRenderer.create(<ToolWorkspace mediaQueue={{ entries: [], dispatch: vi.fn() }} libraryId={900009} rootNodeId={null} selectedTreeNode={null}
    selectedNodeIds={[10, 11]} pluginCommandRequest={{ id: 'request-a', commandId: 'example.rename.manual', nodeIds: [10, 11] }} />); });
  expect(renderer!.root.findByProps({ 'data-testid': 'manual-command-view' }).props).toMatchObject({
    'data-command': 'example.rename.manual', 'data-selection': '10,11',
  });
  expect(loadToolWorkspaceState(900009).activeToolId).toBe('omniflow.plugin-commands');
});

it('restores the built-in lyrics tool by id while loading its view on demand', async () => {
  const libraryId = 900009;
  saveToolWorkspaceState(libraryId, { ...createDefaultToolWorkspaceState(), activeToolId: 'qqmusic-lyrics' });
  expect(toolRegistry.get('qqmusic-lyrics')).toBeDefined();
  await act(async () => {
    renderer = TestRenderer.create(<ToolWorkspace mediaQueue={{ entries: [], dispatch: vi.fn() }} libraryId={libraryId} rootNodeId={921} selectedTreeNode={null} />);
    await vi.dynamicImportSettled();
  });
  expect(renderer!.root.findByProps({ 'data-testid': 'lyrics-root' }).children).toEqual(['921']);
  expect(loadToolWorkspaceState(libraryId).activeToolId).toBe('qqmusic-lyrics');
});

it('decodes an unavailable tool id from persisted state without discarding the subtitle draft', () => {
  const state = createDefaultToolWorkspaceState();
  state.activeToolId = 'example.unavailable';
  state.subtitleTranslationDraft.fileName = 'retained-fixture.srt';
  const values = new Map([['tool-workspace-state:v1:900008', JSON.stringify(state)]]);
  vi.stubGlobal('window', { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => { values.delete(key); },
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  } });
  const restored = loadToolWorkspaceState(900008);
  expect(restored.activeToolId).toBe('example.unavailable');
  expect(restored.subtitleTranslationDraft.fileName).toBe('retained-fixture.srt');
});

it('restores the former file tool and resolves its open command to the shared media tool', () => {
  const stored = { ...createDefaultToolWorkspaceState(), activeToolId: 'media-file-processing' };
  const values = new Map([['tool-workspace-state:v1:900010', JSON.stringify(stored)]]);
  vi.stubGlobal('window', { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => { values.delete(key); },
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  } });
  expect(loadToolWorkspaceState(900010).activeToolId).toBe('media-processing');
  expect(toolRegistry.get('media-file-processing')).toBeUndefined();
  const open = vi.fn();
  toolCommands.executeHost('omniflow.tools.open', 'media-file-processing', { open });
  expect(open).toHaveBeenCalledWith('media-processing');
});

it('uses the current language for the merged media tool without remounting its work', () => {
  const view = (locale: 'zh-CN' | 'en-US') => <I18nProvider locale={locale}>
    <ToolWorkspace mediaQueue={{ entries: [], dispatch: vi.fn() }} libraryId={900008} rootNodeId={null} selectedTreeNode={null} />
  </I18nProvider>;
  act(() => { renderer = TestRenderer.create(view('zh-CN')); });
  const root = renderer!.root;
  act(() => root.findByProps({ 'aria-label': '媒体处理' }).props.onClick());
  const controller = root.findByType(ToolWorkspaceMedia);
  act(() => renderer!.update(view('en-US')));
  expect(root.findByProps({ 'aria-label': 'Media processing' }).props['aria-current']).toBe('page');
  expect(root.findByProps({ title: 'Drag to reorder Media processing' })).toBeTruthy();
  expect(root.findByType(ToolWorkspaceMedia)).toBe(controller);
});

it('adds, opens, removes and restores a namespaced tool using the unchanged workspace shell', () => {
  const contribution = { id: 'example.inspector' as const, title: 'Example inspector', icon: <span>i</span>, View: ({ libraryId }: { libraryId: number }) => <div data-testid="example-view">{libraryId}</div> };
  act(() => { renderer = TestRenderer.create(<ToolWorkspace mediaQueue={{ entries: [], dispatch: vi.fn() }} libraryId={900007} rootNodeId={null} selectedTreeNode={null} />); });
  act(() => { dispose = toolRegistry.registerBatch('example', [contribution]); });
  act(() => { renderer!.root.findByProps({ 'aria-label': 'Example inspector' }).props.onClick(); });
  expect(renderer!.root.findByProps({ 'data-testid': 'example-view' }).children).toEqual(['900007']);
  expect(loadToolWorkspaceState(900007).activeToolId).toBe('example.inspector');
  act(() => dispose!());
  expect(renderer!.root.findAllByProps({ 'data-testid': 'example-view' })).toHaveLength(0);
  expect(JSON.stringify(renderer!.toJSON())).toContain('此工具当前不可用');
  expect(loadToolWorkspaceState(900007).activeToolId).toBe('example.inspector');
  act(() => { dispose = toolRegistry.registerBatch('example', [contribution]); });
  expect(renderer!.root.findByProps({ 'data-testid': 'example-view' }).children).toEqual(['900007']);
});

it('retains the HLS controller while navigating between tools or hiding the workspace', () => {
  const url = 'https://example.test/video.m3u8';
  const manifest = parseHlsManifest({ baseUrl: url, text: '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nvideo.ts\n#EXT-X-ENDLIST' });
  const source: ToolWorkspaceMediaHlsRequest = {
    id: 1, kind: 'hls-download', manifest, plan: createHlsDownloadPlan({ manifest, manifestUrl: url }),
    resource: { id: 'first', tabId: 'captured-tab', source: 'network', kind: 'manifest', url, capturedAt: 1 },
  };
  const hlsWorkspace = { hlsRequests: [source], activeHlsKey: hlsWorkspaceKey(source.resource), onSelectHls: vi.fn(), onRemoveHls: vi.fn() };
  const request = { id: 1, kind: 'hls-download' } as const;
  const view = (visible: boolean) => (
    <ToolWorkspace libraryId={900007} rootNodeId={null} selectedTreeNode={null} mediaQueue={{ entries: [], dispatch: vi.fn() }}
      hlsWorkspace={hlsWorkspace} mediaProcessingRequest={request} visible={visible} />
  );
  act(() => { renderer = TestRenderer.create(view(true)); });
  const root = renderer!.root;
  const controller = root.findByType(ToolWorkspaceMedia);
  expect(controller.props).toMatchObject(hlsWorkspace);
  act(() => root.findByProps({ 'aria-label': 'AI 字幕翻译' }).props.onClick());
  expect(JSON.stringify(renderer!.toJSON())).toContain('Built-in subtitle view');
  expect(root.findByType(ToolWorkspaceMedia)).toBe(controller);
  act(() => renderer!.update(view(false)));
  expect(JSON.stringify(renderer!.toJSON())).not.toContain('Built-in subtitle view');
  expect(root.findByType(ToolWorkspaceMedia)).toBe(controller);
  act(() => renderer!.update(view(true)));
  act(() => root.findByProps({ 'aria-label': '媒体处理' }).props.onClick());
  expect(root.findByType(ToolWorkspaceMedia)).toBe(controller);
});
