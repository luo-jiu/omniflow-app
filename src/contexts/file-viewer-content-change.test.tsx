import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ link: vi.fn(), recordRecent: vi.fn(), children: vi.fn() }));
vi.mock('@/features/file-viewer/services/recent-files', () => ({
  recordRecentFileOpen: async (...args: unknown[]) => { mocks.recordRecent(...args); },
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: mocks.link, getChildrenByNodeId: mocks.children }));
vi.mock('@/features/file-viewer/services/global-audio-player', () => ({ globalAudioPlayer: { releaseForTab: vi.fn() } }));
vi.mock('@/features/file-viewer/services/floating-video.service', () => ({ floatingVideoService: { releaseForTab: vi.fn() } }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerAccountScope: () => 'user:7', disposeViewerSessionOnClose: vi.fn() }));
vi.mock('@/features/workspace-resource-release', () => ({ isDisposingLibraryWorkspace: () => false }));
import { FileViewerProvider } from './FileViewerContext';
import { FileViewerContext } from './file-viewer.context';
import { notifyLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';
import { notifyLibraryFilesDeleted } from '@/features/file-viewer/services/file-deletion-events';
import { globalAudioPlayer } from '@/features/file-viewer/services/global-audio-player';
import { floatingVideoService } from '@/features/file-viewer/services/floating-video.service';
import { API_CONFIG } from '@/config/api';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { trackLocalEdit } from '@/features/file-viewer/services/local-text-edits';

let renderer: TestRenderer.ReactTestRenderer | undefined;
let viewer: NonNullable<React.ContextType<typeof FileViewerContext>>;
function Probe() { viewer = React.useContext(FileViewerContext)!; return null; }
afterEach(() => { act(() => renderer?.unmount()); renderer = undefined; vi.resetAllMocks(); });

describe('file viewer external content changes', () => {
  it('only switches to a retained comic and starts a fresh reader after a real close', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    const open = () => viewer.setFileUrl('comic://library/3/node/9', '夜行', 'comic', 9, {
      tabTypeLabel: 'COMIC',
    });
    act(() => open());
    const reader = viewer.tabs[0];
    act(() => open());
    expect(viewer.tabs[0]).toBe(reader);
    act(() => viewer.setFileUrl('comic-archive://library/3/node/8', '分卷', 'comic_archive', 8));
    act(() => open());
    expect(viewer.activeTabId).toBe('node:9');
    expect(viewer.tabs[0]).toBe(reader);
    expect(reader).toMatchObject({ id: 'node:9', viewerGeneration: 0, reloadToken: 0 });
    expect(viewer.tabs).toHaveLength(2);
    expect(mocks.recordRecent).toHaveBeenCalledTimes(2);
    await act(async () => { await viewer.closeTab('node:9'); });
    act(() => open());
    expect(viewer.tabs[1]).not.toBe(reader);
    expect(viewer.tabs[1].id).toBe('node:9');
    expect(mocks.recordRecent).toHaveBeenCalledTimes(3);
  });

  it.each(['asmr', 'gallery', 'pdf', 'text', 'spreadsheet', 'image', 'audio', 'video'] as const)(
    'keeps the live %s tab, its source and its return path on an ordinary repeat open', async type => {
      await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
      const target = { fileUrl: 'gallery-archive://library/3/node/8', fileName: '原目录', fileType: 'gallery_archive' as const, nodeId: 8 };
      const url = type === 'asmr' || type === 'gallery' ? type + '://library/3/node/9' : 'https://storage.test/9?signature=one';
      act(() => viewer.setFileUrl(url, 'item', type, 9, { returnTarget: target }));
      const live = viewer.tabs[0];
      act(() => viewer.setFileUrl(target.fileUrl, target.fileName, target.fileType, target.nodeId));
      act(() => viewer.setFileUrl(url.replace('signature=one', 'signature=two'), 'item', type, 9));
      expect(viewer.activeTabId).toBe('node:9');
      expect(viewer.tabs[0]).toBe(live);
      expect(viewer.tabs[0].returnTarget?.nodeId).toBe(8);
      expect(viewer.fileState.fileUrl).toBe(url);
      expect(mocks.recordRecent).toHaveBeenCalledTimes(2);
    },
  );

  it('still accepts a revision change, a folder mode change and an explicit replacement', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('old', 'file.md', 'text', 9, { contentRevision: 'v1' }));
    act(() => viewer.setFileUrl('new', 'file.md', 'text', 9, { contentRevision: 'v2' }));
    expect(viewer.tabs[0]).toMatchObject({ fileUrl: 'new', contentRevision: 'v2' });
    act(() => viewer.setFileUrl('audio-folder://library/3/node/7', 'music', 'audio_archive', 7));
    act(() => viewer.setFileUrl('audio-archive://library/3/node/7', 'music', 'audio_archive', 7));
    expect(viewer.tabs[1].fileUrl).toBe('audio-archive://library/3/node/7');
    act(() => viewer.setFileUrl('replacement', 'file.md', 'text', 9, { replaceTabId: 'node:7' }));
    expect(viewer.tabs).toHaveLength(1);
    expect(viewer.tabs[0].fileUrl).toBe('replacement');
  });

  it('rebinds a video when switching between standalone and a collection even at the same URL', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    const videoPlaylist = {
      id: 'series', title: 'series', items: [{ nodeId: 9, libraryId: 3, title: 'ep1' }],
      source: { kind: 'video_archive_collection' as const, libraryId: 3, nodeId: 15 },
    };
    act(() => viewer.setFileUrl('unit', 'ep1.mp4', 'video', 9));
    act(() => viewer.setFileUrl('unit', 'ep1.mp4', 'video', 9, { videoPlaylist }));
    expect(floatingVideoService.releaseForTab).toHaveBeenCalledWith('node:9');
    expect(viewer.tabs[0].viewerGeneration).toBe(1);
    const player = viewer.tabs[0];
    act(() => viewer.setFileUrl('renewed', 'ep1.mp4', 'video', 9, { videoPlaylist }));
    expect(viewer.tabs[0]).toBe(player);
    act(() => viewer.setFileUrl('unit', 'ep1.mp4', 'video', 9));
    expect(viewer.tabs[0]).toMatchObject({ viewerGeneration: 2, videoPlaylist: null });
  });

  it('protects unsaved edits and refreshes a background local tab without activating it', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('local', 'local.txt', 'text', null));
    const local = viewer.tabs[0];
    act(() => viewer.setFileUrl('notes', 'notes.md', 'text', 9));
    const decide = vi.fn(async () => 'cancel' as const);
    const stop = trackLocalEdit(local.id, { pending: () => true, revision: () => 1, decide, save: vi.fn(), discard: vi.fn() });
    try {
      await act(async () => viewer.reloadActiveTab(local.id));
      expect(decide).toHaveBeenCalledOnce();
      expect(viewer.tabs[0]).toBe(local);
    } finally {
      stop();
    }
    act(() => viewer.reloadActiveTab(local.id));
    expect(viewer.tabs[0]).toMatchObject({ id: local.id, reloadToken: 1 });
    expect(viewer.activeTabId).toBe('node:9');
    expect(viewer.fileState.fileUrl).toBe('notes');
    expect(mocks.recordRecent).toHaveBeenCalledOnce();
  });

  it('records library resource opens, including built-in folders, without counting tab activation or window handoff', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('url', 'notes.md', 'text', 9));
    act(() => viewer.setFileUrl('gallery://library/3/node/11', '照片', 'gallery', 11));
    act(() => viewer.activateTab('node:9'));
    act(() => viewer.setFileUrl('url', 'notes.md', 'text', 9, { recordRecent: false }));
    act(() => viewer.setFileUrl('local', 'local.txt', 'text', null));
    const scope = JSON.stringify(['user:7', API_CONFIG.BASE_URL, 3]);
    expect(mocks.recordRecent.mock.calls).toEqual([[scope, 9], [scope, 11]]);
  });
  const config = {
    accountScope: 'user:7', backendScope: API_CONFIG.BASE_URL, libraryId: 3, nodeId: 9,
    affectedParentIds: [], configChanged: true, type: 'dir' as const, archiveMode: 0 as const,
  };

  it('updates a folder in place across type and archive changes without stealing focus or counting opens', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('gallery://library/3/node/9', 'photos', 'gallery', 9));
    act(() => viewer.setFileUrl('draft', 'file.md', 'text', 10));
    const draft = viewer.tabs[1];
    act(() => notifyLibraryNodesMutated({ ...config, builtInType: 'AUDIO', archiveMode: 1 }));
    expect(viewer.tabs[0]).toMatchObject({ id: 'node:9', fileType: 'audio_archive', fileUrl: 'audio-archive://library/3/node/9' });
    expect(viewer.activeTabId).toBe('node:10');
    act(() => notifyLibraryNodesMutated({ ...config, type: 'file', nodeId: 10, builtInType: 'COMIC' }));
    expect(viewer.tabs[1]).toBe(draft);
    act(() => viewer.activateTab('node:9'));
    act(() => notifyLibraryNodesMutated({ ...config, builtInType: 'AUDIO' }));
    expect(viewer.fileState).toMatchObject({ tabTypeLabel: 'AUDIO', fileUrl: 'audio-folder://library/3/node/9' });
    expect(viewer.tabs[0].viewerGeneration).toBe(2);
    expect(mocks.recordRecent).toHaveBeenCalledTimes(2);
    expect(globalAudioPlayer.releaseForTab).toHaveBeenCalledTimes(2);
    expect(floatingVideoService.releaseForTab).toHaveBeenCalledTimes(2);
  });

  it('ignores late video reads after another configuration wins or the tab is closed', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('gallery://library/3/node/9', 'photos', 'gallery', 9));
    const reads: Array<() => void> = [];
    mocks.children.mockImplementation(() => new Promise(resolve => reads.push(() => resolve([
      { id: 101, name: 'clip', type: 'file', ext: 'mp4', mimeType: 'video/mp4' },
    ]))));
    act(() => notifyLibraryNodesMutated({ ...config, builtInType: 'VIDEO' }));
    act(() => notifyLibraryNodesMutated({ ...config, builtInType: 'COMIC', archiveMode: 1 }));
    await act(async () => reads[0]());
    expect(viewer.fileState.fileType).toBe('comic_archive');
    act(() => notifyLibraryNodesMutated({ ...config, builtInType: 'VIDEO' }));
    act(() => viewer.closeTabByNodeId(9));
    await act(async () => reads[1]());
    expect(viewer.tabs).toHaveLength(0);
    expect(mocks.link).not.toHaveBeenCalled();
  });

  it('rechecks open children of a batch-configured folder even when its tree is collapsed', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('gallery://library/3/node/9', 'photos', 'gallery', 9));
    act(() => viewer.setFileUrl('comic://library/3/node/10', 'book', 'comic', 10));
    const batch = { ...config, childrenChange: { kind: 'children-configured' as const, parentId: 8 } };
    mocks.children.mockResolvedValue([
      { libraryId: 3, parentId: 8, type: 'dir', id: 9, builtInType: 'AUDIO', archiveMode: 0 },
      { libraryId: 4, parentId: 8, type: 'dir', id: 10, builtInType: 'AUDIO', archiveMode: 0 },
    ]);
    await act(async () => notifyLibraryNodesMutated(batch));
    expect(viewer.tabs.map(tab => tab.fileType)).toEqual(['audio_archive', 'comic']);
    expect(viewer.activeTabId).toEqual('node:10');

    let finish!: (value: unknown[]) => void;
    mocks.children.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    act(() => notifyLibraryNodesMutated(batch));
    act(() => notifyLibraryNodesMutated({ ...config, builtInType: 'GALLERY' }));
    await act(async () => finish([{ libraryId: 3, parentId: 8, type: 'dir', id: 9, builtInType: 'COMIC', archiveMode: 1 }]));
    expect(viewer.tabs[0].fileType).toBe('gallery');
  });

  it('reloads only the sorted folder, keeping its identity and foreground tab', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('comic://library/3/node/9', 'book', 'comic', 9));
    act(() => viewer.setFileUrl('draft', 'file.md', 'text', 10));
    const draft = viewer.tabs[1];
    act(() => notifyLibraryNodesMutated({ ...config, configChanged: false, childrenChange: { kind: 'sorted', parentId: 9 } }));
    expect(viewer.tabs[0]).toMatchObject({ id: 'node:9', reloadToken: 1 });
    expect(viewer.tabs[1]).toBe(draft);
    expect(viewer.activeTabId).toBe('node:10');
  });

  it('closes stale configured directory viewers and refreshes only affected archive tabs in scope', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('audio-archive://library/3/node/8', 'songs', 'audio_archive', 8));
    act(() => viewer.setFileUrl('audio-folder://library/3/node/9', 'song', 'audio_archive', 9));
    act(() => viewer.setFileUrl('comic-archive://library/3/node/10', 'other', 'comic_archive', 10));
    const active = viewer.activeTabId;
    const event = {
      accountScope: 'user:7', backendScope: API_CONFIG.BASE_URL, libraryId: 3,
      affectedParentIds: [8, 9], nodeId: 9, configChanged: true,
      builtInType: 'DEF' as const, archiveMode: 0 as const,
    };
    act(() => notifyLibraryNodesMutated({ ...event, accountScope: 'user:8' }));
    act(() => notifyLibraryNodesMutated({ ...event, backendScope: 'https://other.invalid' }));
    act(() => notifyLibraryNodesMutated({ ...event, libraryId: 4 }));
    expect(viewer.tabs).toHaveLength(3);
    expect(globalAudioPlayer.releaseForTab).not.toHaveBeenCalled();
    act(() => notifyLibraryNodesMutated(event));
    expect(viewer.tabs.map(tab => tab.nodeId)).toEqual([8, 10]);
    expect(viewer.tabs[0].reloadToken).toBe(1);
    expect(viewer.tabs[1].reloadToken).toBe(0);
    expect(viewer.activeTabId).toBe(active);
    expect(globalAudioPlayer.releaseForTab).toHaveBeenCalledWith('node:9');
    expect(floatingVideoService.releaseForTab).toHaveBeenCalledWith('node:9');
    expect(mocks.link).not.toHaveBeenCalled();
  });
  it('renames matching tabs without reloading content, activating tabs or releasing media owners', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('audio-bytes', 'old.mp3', 'audio', 9));
    act(() => viewer.setFileUrl('other', 'other.txt', 'text', 10));
    const before = viewer.tabs[0];
    const active = viewer.activeTabId;
    const event = { accountScope: 'user:7', backendScope: API_CONFIG.BASE_URL, libraryId: 3, affectedParentIds: [1], nodeId: 9, name: 'renamed', ext: 'mp3', type: 'file' as const };
    act(() => notifyLibraryNodesMutated({ ...event, backendScope: 'https://other.invalid/api' }));
    act(() => notifyLibraryNodesMutated({ ...event, accountScope: 'user:8' }));
    act(() => notifyLibraryNodesMutated({ ...event, libraryId: 4 }));
    expect(viewer.tabs[0]).toEqual(before);
    act(() => notifyLibraryNodesMutated(event));
    expect(viewer.tabs[0]).toEqual({ ...before, fileName: 'renamed.mp3' });
    expect(viewer.activeTabId).toBe(active);
    expect(mocks.link).not.toHaveBeenCalled();
    expect(globalAudioPlayer.releaseForTab).not.toHaveBeenCalled();
    expect(floatingVideoService.releaseForTab).not.toHaveBeenCalled();
    act(() => notifyLibraryNodesMutated({ ...event, nodeId: 10, name: 'current', ext: 'md' }));
    expect(viewer.fileState.fileName).toBe('current.md');
  });
  it('closes deleted tabs through the media release path only in their owner and library scope', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('audio', 'first.mp3', 'audio', 9));
    act(() => viewer.setFileUrl('video', 'second.mp4', 'video', 10));
    act(() => viewer.setFileUrl('text', 'keep.txt', 'text', 11));
    const event = { nodeIds: [9, 10], libraryId: 3, accountScope: 'user:7', backendScope: API_CONFIG.BASE_URL };
    act(() => notifyLibraryFilesDeleted({ ...event, libraryId: 4 }));
    act(() => notifyLibraryFilesDeleted({ ...event, accountScope: 'user:8' }));
    expect(viewer.tabs).toHaveLength(3);
    act(() => notifyLibraryFilesDeleted(event));
    expect(viewer.tabs.map(tab => tab.nodeId)).toEqual([11]);
    expect(globalAudioPlayer.releaseForTab).toHaveBeenCalledWith('node:9');
    expect(floatingVideoService.releaseForTab).toHaveBeenCalledWith('node:10');
  });
  it('updates only the matching existing tab without activating it or crossing account boundaries', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('old', 'first.txt', 'text', 9));
    act(() => viewer.setFileUrl('other', 'other.txt', 'text', 10));
    const active = viewer.activeTabId;
    mocks.link.mockResolvedValue('fresh');
    const event = { nodeId: 9, libraryId: 3, accountScope: 'user:7', backendScope: API_CONFIG.BASE_URL };
    await act(async () => { notifyLibraryFileContentChanged({ ...event, accountScope: 'user:8' }); });
    expect(mocks.link).not.toHaveBeenCalled();
    await act(async () => { notifyLibraryFileContentChanged(event); });
    expect(viewer.activeTabId).toBe(active);
    expect(viewer.tabs.find(tab => tab.nodeId === 9)).toMatchObject({ fileUrl: 'fresh', reloadToken: 1, contentRevision: null });
    expect(viewer.tabs.find(tab => tab.nodeId === 10)?.fileUrl).toBe('other');
  });
  it('ignores stale link responses and never recreates a closed tab', async () => {
    await act(async () => { renderer = TestRenderer.create(<FileViewerProvider libraryId={3}><Probe /></FileViewerProvider>); });
    act(() => viewer.setFileUrl('old', 'first.txt', 'text', 9));
    let finish!: (url: string) => void;
    mocks.link.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce('latest');
    const event = { nodeId: 9, libraryId: 3, accountScope: 'user:7', backendScope: API_CONFIG.BASE_URL };
    act(() => notifyLibraryFileContentChanged(event));
    await act(async () => { notifyLibraryFileContentChanged(event); });
    await act(async () => { finish('stale'); });
    expect(viewer.tabs[0].fileUrl).toBe('latest');
    mocks.link.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    act(() => notifyLibraryFileContentChanged(event));
    act(() => viewer.closeTab(viewer.tabs[0].id));
    await act(async () => { finish('after-close'); });
    expect(viewer.tabs).toHaveLength(0);
  });
});
