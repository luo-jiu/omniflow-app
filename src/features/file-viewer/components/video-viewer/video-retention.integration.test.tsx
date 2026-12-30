import type { ActivityMark, ActivitySummary } from '@/features/personal-activity';
import { notifyActivity } from '@/features/personal-activity/services/changes';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { viewerSessionRegistry, viewerSessionRuntime } from '../../session/viewer-session-runtime';
import { ReaderWakeContext } from '../../session/reader-wake';
import type { ViewerResourceKey, ViewerSessionSnapshot } from '../../session/viewer-session.types';
import { floatingVideoService } from '../../services/floating-video.service';
import { MediaPlaybackControls } from '../media-playback-controls';
import VideoViewer from './index';
import VideoSubtitlePanel from './VideoSubtitlePanel';
import { VIDEO_VIEWER_SESSION_SCHEMA_VERSION, type VideoViewerSessionSnapshot } from './video-viewer-session';

const mocks = vi.hoisted(() => ({
  getFileLink: vi.fn<() => Promise<string>>(),
  setFileUrl: vi.fn(),
  readActivity: vi.fn<() => Promise<ActivitySummary | undefined>>(),
  jump: vi.fn<() => ActivityMark | undefined>(),
  consume: vi.fn(),
  readVideoNode: vi.fn<() => Promise<{ type: 'file'; viewMeta: string | null }>>(),
  readSnapshot: vi.fn<(identity: ViewerResourceKey) => Promise<ViewerSessionSnapshot<VideoViewerSessionSnapshot> | null>>(),
  changeVideoNode: vi.fn<(owner: unknown, change: unknown) => Promise<void>>(),
  requestFullscreen: vi.fn(),
}));
vi.mock('@/features/personal-activity', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/personal-activity')>(),
  loadActivitySummary: mocks.readActivity,
  useActivityJump: mocks.jump,
  consumeActivityJump: mocks.consume,
}));
vi.mock('@/features/personal-activity/services/activity.api', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/personal-activity/services/activity.api')>(),
  activityScope: () => 'video-test',
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: mocks.getFileLink }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ setFileUrl: mocks.setFileUrl }) }));
vi.mock('../../services/video-subtitle-sources', () => ({ loadVideoPlaylistItemSubtitleSources: async () => [] }));
vi.mock('../../session/viewer-session-cold-store', () => ({ viewerSessionColdStore: { readSnapshot: mocks.readSnapshot } }));
vi.mock('./video-node-preferences', async importOriginal => ({
  ...await importOriginal<typeof import('./video-node-preferences')>(),
  readVideoNode: mocks.readVideoNode,
  changeVideoNode: mocks.changeVideoNode,
}));
vi.mock('@douyinfe/semi-ui', () => ({
  Button: () => null, Popover: () => null, Spin: () => null, Toast: { error: vi.fn() },
}));
vi.mock('./VideoSubtitlePanel', () => ({ default: () => null }));

const props = {
  accountScope: 'user:602', libraryId: 602, nodeId: 23, tabId: 'node:23', contentRevision: null,
  url: 'https://test.invalid/video?Expires=1&Signature=a&AWSAccessKeyId=b',
  playlist: { id: 'series', title: 'Series', items: [
    { libraryId: 602, nodeId: 23, title: 'One' }, { libraryId: 602, nodeId: 24, title: 'Two' },
  ] },
};
const pins = () => viewerSessionRegistry.getLiveRetentionProjections()[0].pinReasons;
function delayColdSnapshot(extra?: Partial<VideoViewerSessionSnapshot>) {
  let finish!: () => void;
  mocks.readSnapshot.mockImplementationOnce(identity => new Promise(resolve => {
    finish = () => resolve({
      identity, contentRevision: null, savedAt: Date.now(), schemaVersion: VIDEO_VIEWER_SESSION_SCHEMA_VERSION,
      payload: {
        currentTime: 30, duration: 120, updatedAt: '', playbackRate: 1, subtitleEnabled: true,
        subtitleSourceId: null, subtitleFontSize: 44, subtitleBottomOffset: 72,
        ...extra,
      },
    });
  }));
  return async () => { await act(async () => finish()); };
}
function loadMetadata() {
  act(() => {
    video.readyState = HTMLMediaElement.HAVE_METADATA;
    video.dispatchEvent(new Event('loadedmetadata'));
  });
}
function host() {
  return {
    style: {}, setAttribute: vi.fn(), isConnected: true,
    appendChild(child: { parentElement: unknown }) { child.parentElement = this; },
  };
}
function makeVideo() {
  return Object.assign(new EventTarget(), {
    src: props.url, style: {}, paused: true, ended: false, readyState: 0, networkState: 0, played: { length: 0 },
    currentTime: 12, duration: 120, playbackRate: 1, volume: 1, muted: false,
    getAttribute(name: string) { return name === 'src' ? this.src : null; },
    parentElement: null, isConnected: true,
    pause() { this.paused = true; },
    play: vi.fn(async function (this: { paused: boolean }) { this.paused = false; }),
    removeAttribute: vi.fn(), load: vi.fn(), remove: vi.fn(),
  });
}
let video: ReturnType<typeof makeVideo>;
let viewer: ReactTestRenderer;
let publishWindowState: (state: { currentTime: number; duration: number; isPlaying: boolean }) => void;
const bridge = {
  open: vi.fn(async () => true), close: vi.fn(), play: vi.fn(), seek: vi.fn(), onClosed: vi.fn(),
  onState: (listener: typeof publishWindowState) => { publishWindowState = listener; },
};
async function mount(autoPlay = false, collectionId?: number, openedFromCollection = false, mediaNodeId?: number, waking = false) {
  const playlist = collectionId ? { ...props.playlist, openedFromCollection, source: {
    kind: 'video_archive_collection' as const, libraryId: props.libraryId, nodeId: collectionId,
  } } : props.playlist;
  await act(async () => {
    const player = <VideoViewer {...props} mediaNodeId={mediaNodeId} playlist={playlist} active autoPlay={autoPlay} />;
    viewer = create(waking ? <ReaderWakeContext.Provider value>{player}</ReaderWakeContext.Provider> : player, {
      createNodeMock: node => {
        if (node.props.className?.startsWith('video-shell ')) return { requestFullscreen: mocks.requestFullscreen };
        return node.props.className?.startsWith('video-element-host') ? host() : null;
      },
    });
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.readSnapshot.mockResolvedValue(null);
  mocks.readActivity.mockResolvedValue(undefined);
  mocks.jump.mockReturnValue(undefined);
  mocks.readVideoNode.mockResolvedValue({ type: 'file', viewMeta: null });
  mocks.changeVideoNode.mockResolvedValue(undefined);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  video = makeVideo();
  vi.stubGlobal('HTMLMediaElement', { HAVE_METADATA: 1, HAVE_CURRENT_DATA: 2, NETWORK_LOADING: 2 });
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    location: { hash: '#/libraries/602' }, electronSystemVideo: bridge,
    setTimeout: vi.fn(setTimeout), clearTimeout, requestAnimationFrame: () => 1, cancelAnimationFrame: vi.fn(),
  }));
  vi.stubGlobal('document', {
    createElement: (name: string) => name === 'video' ? video : host(),
    body: { ...host(), contains: () => true },
  });
  viewerSessionRuntime.start();
});
afterEach(() => {
  act(() => viewer?.unmount());
  floatingVideoService.releaseForTab(props.tabId);
  floatingVideoService.releaseForTab('node:24');
  viewerSessionRuntime.dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mountForPictureClicks() {
  vi.useFakeTimers();
  Object.assign(window, { document: new EventTarget(), setTimeout, clearTimeout });
  await mount();
  const picture = viewer.root.find(node => node.type === 'div' && node.props.className?.trim() === 'video-element-host');
  return (detail = 1, button = 0) => act(() => {
    picture.props.onClick({ currentTarget: video.parentElement, detail, button });
  });
}

it('pauses and resumes from the picture without seeking or reacting to a secondary click', async () => {
  const click = await mountForPictureClicks();
  video.paused = false;
  click();
  act(() => { vi.advanceTimersByTime(300); });
  expect(video.paused).toBe(true);
  click(1, 2);
  act(() => { vi.advanceTimersByTime(300); });
  expect(video.play).not.toHaveBeenCalled();
  click(2);
  act(() => { vi.advanceTimersByTime(300); });
  expect(video.paused).toBe(false);
  expect(video.play).toHaveBeenCalledOnce();
  expect(mocks.requestFullscreen).not.toHaveBeenCalled();
  expect(video.currentTime).toBe(12);
});

it.each([true, false])('only toggles fullscreen on a picture double click (paused=%s)', async paused => {
  const click = await mountForPictureClicks();
  video.paused = paused;
  const pause = vi.spyOn(video, 'pause');
  click();
  act(() => { vi.advanceTimersByTime(100); });
  click(2);
  act(() => { vi.advanceTimersByTime(300); });
  expect(mocks.requestFullscreen).toHaveBeenCalledOnce();
  expect(pause).not.toHaveBeenCalled();
  expect(video.play).not.toHaveBeenCalled();
});

it('drops pending picture clicks on tab changes and lets the play button act immediately', async () => {
  const click = await mountForPictureClicks();
  click();
  act(() => viewer.update(<VideoViewer {...props} active={false} />));
  act(() => { vi.advanceTimersByTime(300); });
  expect(video.play).not.toHaveBeenCalled();
  act(() => viewer.update(<VideoViewer {...props} active />));
  click();
  act(() => viewer.root.findByType(MediaPlaybackControls).props.onToggle());
  expect(video.paused).toBe(false);
  act(() => { vi.advanceTimersByTime(300); });
  expect(video.paused).toBe(false);
});

it.each(['metadata', 'snapshot'])('restores a Cold position once when %s arrives first', async first => {
  const finish = delayColdSnapshot();
  await mount();
  if (first === 'metadata') {
    loadMetadata();
    act(() => { video.dispatchEvent(new Event('timeupdate')); });
    await finish();
  } else {
    await finish();
    expect(video.currentTime).toBe(12);
    loadMetadata();
  }
  expect(video.currentTime).toBe(30);
  expect(mocks.changeVideoNode).not.toHaveBeenCalled();
  video.currentTime = 45;
  loadMetadata();
  expect(video.currentTime).toBe(45);
});

it('keeps a manual seek when the Cold position arrives late', async () => {
  const finish = delayColdSnapshot();
  await mount();
  loadMetadata();
  act(() => viewer.root.findByType(MediaPlaybackControls).props.onForward());
  expect(video.currentTime).toBe(17);
  await finish();
  loadMetadata();
  expect(video.currentTime).toBe(17);
});

it('waits for a finite duration before applying the Cold position', async () => {
  const finish = delayColdSnapshot();
  video.duration = Number.NaN;
  await mount();
  loadMetadata();
  await finish();
  expect(video.currentTime).toBe(12);
  video.duration = 120;
  act(() => { video.dispatchEvent(new Event('durationchange')); });
  expect(video.currentTime).toBe(30);
});

function delayPosition(seconds = 77) {
  let finish!: () => void;
  mocks.readActivity.mockReturnValueOnce(new Promise(resolve => {
    finish = () => resolve({ workId: 23, itemId: 23, version: 'v1', clearVersion: 0, anchor: { kind: 'video', seconds } });
  }));
  return async () => { await act(async () => finish()); };
}

it.each([false, true])('positions before the first play, including a short viewing (automatic=%s)', async automatic => {
  const finish = delayPosition(7.25);
  const startedAt: number[] = [];
  video.play.mockImplementationOnce(async () => { startedAt.push(video.currentTime); });
  await mount(automatic);
  loadMetadata();
  if (!automatic) act(() => viewer.root.findByType(MediaPlaybackControls).props.onToggle());
  expect(video.play).not.toHaveBeenCalled();
  await finish();
  expect(startedAt).toEqual([7.25]);
  expect(mocks.changeVideoNode).not.toHaveBeenCalled();
});

it.each([false, true])('respects a seek while personal progress is loading (interacted=%s)', async interacted => {
  const finish = delayPosition();
  await mount();
  loadMetadata();
  if (interacted) act(() => viewer.root.findByType(MediaPlaybackControls).props.onForward());
  await finish();
  expect(video.currentTime).toBe(interacted ? 17 : 77);
  expect(video.play).not.toHaveBeenCalled();
});

it.each([false, true])('can cancel the pending play before progress arrives (automatic=%s)', async automatic => {
  const finish = delayPosition();
  await mount(automatic);
  loadMetadata();
  const toggle = () => act(() => viewer.root.findByType(MediaPlaybackControls).props.onToggle());
  if (!automatic) toggle();
  toggle();
  await finish();
  expect(video.play).not.toHaveBeenCalled();
  expect(video.currentTime).toBe(77);
  expect(pins()).not.toContain('busy');
});

it('starts once after a bounded wait and ignores the late personal playhead', async () => {
  vi.useFakeTimers();
  const finish = delayPosition();
  await mount(true);
  loadMetadata();
  await act(async () => { await vi.advanceTimersByTimeAsync(1201); });
  expect(video.play).toHaveBeenCalledOnce();
  video.currentTime = 19;
  await finish();
  expect(video.currentTime).toBe(19);
});

it('does not apply a stale position when the current work is cleared during the initial read', async () => {
  const finish = delayPosition();
  await mount();
  loadMetadata();
  act(() => notifyActivity('video-test', { type: 'control', action: 'clear', workId: 23 }));
  await finish();
  expect(video.currentTime).toBe(0);
  expect(video.play).not.toHaveBeenCalled();
});

it('keeps a compatible device timeline when no personal history exists', async () => {
  mocks.readActivity.mockResolvedValue({ workId: 23, version: 'v1', clearVersion: 0, generation: 0 });
  const finish = delayColdSnapshot({ mediaNodeId: 23, workId: 23 });
  const startedAt: number[] = [];
  video.play.mockImplementationOnce(async () => { startedAt.push(video.currentTime); });
  await mount(true);
  loadMetadata();
  expect(video.play).not.toHaveBeenCalled();
  await finish();
  expect(video.currentTime).toBe(30);
  expect(startedAt).toEqual([30]);
});

it('loads the real file behind a folder, ignoring an old device snapshot for a different file', async () => {
  const finish = delayColdSnapshot({ mediaNodeId: 111, workId: 111 });
  await mount(false, undefined, false, 123);
  loadMetadata();
  await finish();
  expect(mocks.readActivity).toHaveBeenCalledWith(602, 123, undefined, true);
  expect(video.currentTime).toBe(12);
});

it.each([true, false])('a late device snapshot cannot replace a verified rewatch (metadata first=%s)', async metadataFirst => {
  const finish = delayColdSnapshot();
  mocks.readActivity.mockResolvedValue({ workId: 23, itemId: 23, version: 'v1', clearVersion: 0, completed: true,
    anchor: { kind: 'video', seconds: 63.75 } });
  await mount();
  if (metadataFirst) loadMetadata();
  await finish();
  if (!metadataFirst) loadMetadata();
  expect(video.currentTime).toBe(63.75);
  expect(video.play).not.toHaveBeenCalled();
});

it.each([
  { completed: true }, { trialSeconds: 7 }, { anchor: { kind: 'video', seconds: 120 } },
  { anchor: { kind: 'video', seconds: Number.NaN } }, { anchor: { kind: 'video', seconds: -4 } },
  { anchor: { kind: 'audio', seconds: 11 } }, { itemId: 24, anchor: { kind: 'video', seconds: 9 } },
] satisfies Partial<ActivitySummary>[])('never resumes from stale device time or an invalid playhead (%j)', async row => {
  mocks.readActivity.mockResolvedValue({ workId: 23, itemId: 23, version: 'v1', clearVersion: 0, ...row });
  const finish = delayColdSnapshot();
  await mount();
  await finish();
  loadMetadata();
  expect(video.currentTime).toBe(0);
  expect(video.play).not.toHaveBeenCalled();
});

it('uses a manually completed collection instead of its stale first-episode playhead', async () => {
  mocks.readActivity.mockResolvedValue({ workId: 19, version: 'v1', clearVersion: 0, completed: true });
  await mount(true, 19, true);
  loadMetadata();
  expect(mocks.readActivity).toHaveBeenCalledWith(602, 19, undefined, false);
  expect(video.currentTime).toBe(0);
  expect(video.play).toHaveBeenCalledOnce();
});

it('restores the actual episode projection under its original collection, independent of playlist order', async () => {
  mocks.readActivity.mockResolvedValue({ workId: 23, itemId: 23, version: 'v1', clearVersion: 0,
    anchor: { kind: 'video', index: 5, seconds: 34.25 } });
  await mount(false, 19);
  loadMetadata();
  expect(mocks.readActivity).toHaveBeenCalledWith(602, 23, 19, true);
  expect(video.currentTime).toBe(34.25);
});

it('never imports shared video position, even when no personal record is available', async () => {
  mocks.readVideoNode.mockResolvedValue({ type: 'file', viewMeta: JSON.stringify({
    __omniflowViewerStateV1: { videoPlayer: { currentTime: 77, duration: 120 } },
  }) });
  await mount();
  loadMetadata();
  expect(video.currentTime).toBe(12);
});

it.each([{ clearVersion: 1 }, { generation: 2 }])('a cleared record overrides a device snapshot (%j)', async cleared => {
  mocks.readActivity.mockResolvedValue({ workId: 23, version: 'v1', clearVersion: 0, ...cleared });
  const finish = delayColdSnapshot();
  await mount();
  loadMetadata();
  await finish();
  expect(video.currentTime).toBe(0);
});

it('locates a mark in its original episode without autoplay, shared writes or resume seeks', async () => {
  const mark: ActivityMark = { id: 3, revision: 4, workId: 19, itemId: 23, version: 'v1', anchor: { kind: 'video', seconds: 9.125 } };
  mocks.jump.mockReturnValue(mark);
  mocks.consume.mockImplementation(() => mocks.jump.mockReturnValue(undefined));
  await mount(true);
  loadMetadata();
  expect(mocks.consume).toHaveBeenCalledWith(mark);
  expect(video.currentTime).toBe(9.125);
  expect(video.play).not.toHaveBeenCalled();
  expect(mocks.changeVideoNode).not.toHaveBeenCalled();
});

it('opens another marked episode by ID without autoplay and leaves its seek to the destination viewer', async () => {
  const mark: ActivityMark = { id: 3, revision: 4, workId: 19, itemId: 24, version: 'v1',
    anchor: { kind: 'video', index: 1, seconds: 9.125 } };
  mocks.jump.mockReturnValue(mark);
  mocks.getFileLink.mockResolvedValueOnce('https://test.invalid/episode-24');
  await mount(false, 19);
  expect(mocks.setFileUrl).toHaveBeenCalledTimes(1);
  expect(mocks.setFileUrl).toHaveBeenCalledWith('https://test.invalid/episode-24', 'Two', 'video', 24,
    expect.objectContaining({ videoAutoPlay: false, videoPlaylist: expect.objectContaining({ id: 'series' }) }));
  expect(mocks.consume).not.toHaveBeenCalled();
  expect(video.play).not.toHaveBeenCalled();
});

it('keeps the native window position when the Cold read finishes after returning', async () => {
  await mount();
  await act(async () => {
    video.paused = false;
    video.dispatchEvent(new Event('play'));
    await floatingVideoService.requestSystemFloating();
  });
  act(() => viewer.unmount());
  viewerSessionRegistry.invalidateSnapshot(mocks.readSnapshot.mock.calls[0][0], 'test-warm-eviction');
  publishWindowState({ currentTime: 72, duration: 120, isPlaying: false });
  const finish = delayColdSnapshot();
  await mount(true);
  loadMetadata();
  await finish();
  expect(video.currentTime).toBe(72);
  expect(video.play).not.toHaveBeenCalled();
});

it('hands the restored position to an early floating request without starting a paused file', async () => {
  const finish = delayPosition(48.125);
  await mount();
  loadMetadata();
  act(() => viewer.root.findByProps({ 'aria-label': '桌面小窗' }).props.onClick());
  expect(bridge.open).not.toHaveBeenCalled();
  await finish();
  expect(bridge.open).toHaveBeenCalledWith(expect.objectContaining({ currentTime: 48.125, isPlaying: false }));
  expect(video.play).not.toHaveBeenCalled();
});

it.each([false, true])('returns from a native window with its latest time and play intent (%s)', async isPlaying => {
  await mount();
  await act(async () => {
    video.paused = false;
    video.dispatchEvent(new Event('play'));
    await floatingVideoService.requestSystemFloating();
  });
  act(() => publishWindowState({ currentTime: 54, duration: 120, isPlaying }));
  act(() => viewer.unmount());
  expect(mocks.changeVideoNode).not.toHaveBeenCalled();
  publishWindowState({ currentTime: 72, duration: 120, isPlaying });
  await mount(true);
  act(() => {
    video.dispatchEvent(new Event('loadedmetadata'));
    video.dispatchEvent(new Event('canplay'));
  });
  expect(video.currentTime).toBe(72);
  expect(video.paused).toBe(!isPlaying);
  expect(video.play).toHaveBeenCalledTimes(isPlaying ? 1 : 0);
  expect(video.load).not.toHaveBeenCalled();
});

it.each([false, true])('preserves a retained inline player when the library remounts (%s)', async isPlaying => {
  await mount();
  act(() => {
    video.paused = false;
    video.dispatchEvent(new Event('play'));
    if (!isPlaying) {
      video.pause();
      video.dispatchEvent(new Event('pause'));
    }
  });
  act(() => viewer.unmount());
  video.currentTime = 43;
  await mount(true);
  act(() => {
    video.dispatchEvent(new Event('loadedmetadata'));
    video.dispatchEvent(new Event('canplay'));
  });
  expect(video.currentTime).toBe(43);
  expect(video.paused).toBe(!isPlaying);
  expect(video.play).not.toHaveBeenCalled();
  expect(video.load).not.toHaveBeenCalled();
});

async function reclaimPausedVideo(seconds: number) {
  await mount();
  loadMetadata();
  act(() => {
    video.paused = false;
    video.dispatchEvent(new Event('play'));
    video.currentTime = seconds;
    video.pause();
    video.dispatchEvent(new Event('pause'));
    viewer.update(<VideoViewer {...props} active={false} />);
  });
  const parked = video;
  video = makeVideo();
  act(() => {
    floatingVideoService.bindInline({ key: 'video:node:24', tabId: 'node:24', libraryId: props.libraryId,
      nodeId: 24, fileName: 'Second video', claim: true });
    video.paused = false;
    video.dispatchEvent(new Event('play'));
  });
  expect(viewerSessionRegistry.prepareLiveInstanceForHotEviction({
    libraryId: props.libraryId, tabId: props.tabId, viewerKind: 'video',
  }).status).toBe('captured');
  act(() => viewer.unmount());
  floatingVideoService.trimIdleDecoders(props.tabId);
  expect(parked.remove).toHaveBeenCalledOnce();
  video = makeVideo();
  mocks.readActivity.mockClear().mockResolvedValue({
    workId: 23, itemId: 23, version: 'v1', clearVersion: 0, anchor: { kind: 'video', seconds: 17.25 },
  });
}

it.each([0.625, 59.125, 119.75])('keeps the exact paused time %ss when waking after another player took over', async seconds => {
  await reclaimPausedVideo(seconds);
  await mount(false, undefined, false, undefined, true);
  loadMetadata();
  expect(video.currentTime).toBe(seconds);
  expect(video.play).not.toHaveBeenCalled();
  expect(mocks.readActivity).not.toHaveBeenCalled();
});

it('reads personal history on a fresh open even if a matching warm snapshot still exists', async () => {
  await reclaimPausedVideo(59.125);
  await mount();
  loadMetadata();
  expect(video.currentTime).toBe(17.25);
});

it('does not use another work’s paused timeline on a collection wake', async () => {
  await reclaimPausedVideo(59.125);
  await mount(false, 19, false, undefined, true);
  loadMetadata();
  expect(mocks.readActivity).toHaveBeenCalledWith(602, 23, 19, true);
  expect(video.currentTime).toBe(17.25);
});

it('still honors an explicit mark while waking an evicted player', async () => {
  await reclaimPausedVideo(59.125);
  mocks.jump.mockReturnValue({ id: 3, revision: 4, workId: 23, itemId: 23, version: 'v1',
    anchor: { kind: 'video', seconds: 7.75 } });
  mocks.consume.mockImplementationOnce(() => mocks.jump.mockReturnValue(undefined));
  await mount(false, undefined, false, undefined, true);
  loadMetadata();
  expect(video.currentTime).toBe(7.75);
  expect(video.play).not.toHaveBeenCalled();
});

it('holds an unplayed episode while its replacement is resolving and releases it on completion', async () => {
  let resolve!: (url: string) => void;
  mocks.getFileLink.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await mount();
  act(() => viewer.root.findByProps({ 'aria-label': '播放列表' }).props.onClick());
  act(() => viewer.root.findByProps({ title: 'Two' }).props.onClick());
  act(() => viewer.update(<VideoViewer {...props} active={false} />));
  expect(pins()).toEqual(['busy']);
  await act(async () => resolve('https://test.invalid/two'));
  expect(mocks.setFileUrl).toHaveBeenCalledWith('https://test.invalid/two', 'Two', 'video', 24,
    expect.objectContaining({ replaceTabId: props.tabId, videoAutoPlay: true, videoPlaylist: expect.objectContaining({
      openedFromCollection: false,
    }) }));
  expect(pins()).toEqual([]);
});

it.each(['loaded', 'cancelled', 'invalid'])('protects a local subtitle only while selected (%s)', async outcome => {
  let resolve!: (text: string) => void;
  const file = { name: 'local.srt', text: () => new Promise<string>(done => { resolve = done; }) };
  await mount();
  act(() => {
    void viewer.root.findByProps({ className: 'subtitle-file-input' }).props.onChange({ target: { files: [file] } });
    viewer.update(<VideoViewer {...props} active={false} />);
  });
  expect(pins()).toEqual(['busy']);
  const panel = () => viewer.root.findByType(VideoSubtitlePanel).props;
  if (outcome === 'cancelled') {
    act(() => panel().clearSubtitle());
    expect(pins()).toEqual([]);
  }
  await act(async () => resolve(outcome === 'invalid' ? '' : '1\n00:00:01,000 --> 00:00:02,000\nLocal'));
  if (outcome === 'loaded') {
    expect(panel().subtitleFileName).toBe(file.name);
    expect(pins()).toEqual(['busy']);
    act(() => panel().clearSubtitle());
  }
  expect(panel().subtitleFileName).toBe('');
  expect(pins()).toEqual([]);
});

it.each(['error', 'abort', 'pause'])('drops the pending autoplay pin on %s without a late replay', async event => {
  await mount(true);
  act(() => viewer.update(<VideoViewer {...props} active={false} autoPlay />));
  expect(pins()).toEqual(['busy']);
  act(() => { video.dispatchEvent(new Event(event)); });
  expect(pins()).toEqual([]);
  act(() => { video.dispatchEvent(new Event('canplay')); });
  expect(video.play).not.toHaveBeenCalled();
});

it('ignores a previous source abort and starts the new metadata-only preload once', async () => {
  video.src = 'https://test.invalid/old';
  await mount(true);
  expect(video.load).toHaveBeenCalledOnce();
  act(() => viewer.update(<VideoViewer {...props} active={false} autoPlay />));
  video.networkState = HTMLMediaElement.NETWORK_LOADING;
  act(() => { video.dispatchEvent(new Event('abort')); });
  expect(pins()).toEqual(['busy']);
  await act(async () => {
    video.readyState = HTMLMediaElement.HAVE_METADATA;
    video.dispatchEvent(new Event('loadedmetadata'));
    video.dispatchEvent(new Event('canplay'));
  });
  expect(video.play).toHaveBeenCalledOnce();
  expect(pins()).toEqual(['playing']);
});

it('releases the busy pin if the browser rejects play', async () => {
  video.play.mockRejectedValueOnce(new Error('blocked'));
  await mount(true);
  act(() => viewer.update(<VideoViewer {...props} active={false} autoPlay />));
  await act(async () => { video.dispatchEvent(new Event('loadedmetadata')); });
  expect(pins()).toEqual([]);
  act(() => { video.dispatchEvent(new Event('canplay')); });
  expect(video.play).toHaveBeenCalledOnce();
});

it('retains a pending window handoff after a concurrent autoplay has been cancelled', async () => {
  let finishOpen!: (result: boolean) => void;
  bridge.open.mockImplementationOnce(() => new Promise<boolean>(resolve => { finishOpen = resolve; }));
  await mount(true);
  act(() => viewer.root.findByProps({ 'aria-label': '桌面小窗' }).props.onClick());
  act(() => viewer.update(<VideoViewer {...props} active={false} autoPlay />));
  act(() => { video.dispatchEvent(new Event('pause')); });
  expect(pins()).toEqual(['busy']);
  await act(async () => finishOpen(true));
  expect(pins()).toEqual(['pip']);
});

it('pins pending autoplay until the browser has accepted playback, then follows the player', async () => {
  let finishPlay!: () => void;
  video.play.mockImplementationOnce(() => new Promise<void>(resolve => { finishPlay = resolve; }));
  await mount(true);
  act(() => viewer.update(<VideoViewer {...props} active={false} autoPlay />));
  act(() => { video.dispatchEvent(new Event('canplay')); });
  expect(pins()).toEqual(['busy']);
  await act(async () => {
    video.paused = false;
    video.dispatchEvent(new Event('play'));
    finishPlay();
  });
  expect(pins()).toEqual(['playing']);
  act(() => {
    video.pause();
    video.dispatchEvent(new Event('pause'));
  });
  expect(pins()).toEqual(['busy']);
});

it('never publishes seeks or pauses to shared metadata on exit', async () => {
  await mount();
  loadMetadata();
  video.currentTime = 37;
  act(() => { video.dispatchEvent(new Event('timeupdate')); });
  act(() => viewer.update(<VideoViewer {...props} active={false} />));
  act(() => viewer.unmount());
  expect(mocks.changeVideoNode).not.toHaveBeenCalled();
});

it('plays local streams outside a library without reading or saving node state and reports decode failures', async () => {
  const url = 'omniflow-local-file://preview/video.mp4';
  await act(async () => {
    viewer = create(<VideoViewer url={url} tabId={props.tabId} accountScope={null} libraryId={null}
      nodeId={null} contentRevision={null} />, {
      createNodeMock: node => node.props.className?.startsWith('video-element-host') ? host() : null,
    });
  });
  expect(video.src).toBe(url);
  loadMetadata();
  act(() => { video.dispatchEvent(new Event('play')); });
  expect(floatingVideoService.retainsPlaybackSource(props.tabId, null, url)).toBe(true);
  act(() => { video.dispatchEvent(new Event('error')); });
  expect(viewer.root.findByProps({ role: 'alert' })).toBeDefined();
  expect(mocks.readVideoNode).not.toHaveBeenCalled();
  expect(mocks.changeVideoNode).not.toHaveBeenCalled();
  expect(mocks.getFileLink).not.toHaveBeenCalled();
});
