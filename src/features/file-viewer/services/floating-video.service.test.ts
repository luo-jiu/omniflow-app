import { afterEach, expect, it, vi } from 'vitest';

const meta = { key: 'video:tab-3', libraryId: 3, tabId: 'tab-3', nodeId: 42, fileName: 'clip.mp4' };

function host() {
  return {
    style: {}, setAttribute: vi.fn(), isConnected: true,
    appendChild(child: { parentElement: unknown }) { child.parentElement = this; },
  };
}

async function fixture(playing = false) {
  vi.resetModules();
  const video = Object.assign(new EventTarget(), {
    src: 'https://test.invalid/clip.mp4', style: {}, paused: !playing, ended: false,
    currentTime: 12.5, duration: 61, playbackRate: 1.5, volume: 0.4, muted: false,
    parentElement: null, isConnected: true,
    pause() { this.paused = true; },
    async play() { this.paused = false; },
    getAttribute(name: string) { return name === 'src' ? this.src : null; },
    removeAttribute: vi.fn(), load: vi.fn(), remove: vi.fn(),
  });
  const bridge = {
    open: vi.fn(async () => true), close: vi.fn(async () => {}),
    onState: vi.fn(), onClosed: vi.fn(), onTrack: vi.fn(), setPresentation: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(),
  };
  const requestWindow = vi.fn().mockRejectedValue(new Error('PiP unavailable'));
  vi.stubGlobal('window', {
    location: { pathname: '/' }, electronSystemVideo: bridge, documentPictureInPicture: { requestWindow },
    setTimeout, clearTimeout,
  });
  vi.stubGlobal('document', {
    createElement: (name: string) => name === 'video' ? video : host(),
    body: { ...host(), contains: () => true },
  });
  const { mountGlobalVideoElement } = await import('./global-video-elements');
  const { floatingVideoService: service } = await import('./floating-video.service');
  const inline = host() as unknown as HTMLDivElement;
  const floating = host() as unknown as HTMLDivElement;
  service.attachFloatingHost(floating);
  const mountInline = () => {
    const { mountToken } = mountGlobalVideoElement(meta.key, inline);
    service.bindInline({ ...meta, forceInline: true });
    return mountToken;
  };
  const token = mountInline();
  const handoff = () => service.handoffToFloating(meta.key, token);
  return { service, video, bridge, requestWindow, handoff, mountInline, floating };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it('only reuses the exact player source for its owning library and tab', async () => {
  const { service, video } = await fixture();
  const retained = () => service.retainsPlaybackSource(meta.tabId, meta.libraryId, video.src);
  expect(retained()).toBe(false);
  await service.requestSystemFloating();
  expect(retained()).toBe(true);
  expect(service.retainsPlaybackSource(meta.tabId, 602, video.src)).toBe(false);
  expect(service.retainsPlaybackSource('other', meta.libraryId, video.src)).toBe(false);
  expect(service.retainsPlaybackSource(meta.tabId, meta.libraryId, video.src + '?changed')).toBe(false);
  service.releaseForTab(meta.tabId);
  expect(retained()).toBe(false);
});

it('trims an unused decoder only after the confirmed viewer has parked its element', async () => {
  const { service, video, mountInline } = await fixture();
  const { parkGlobalVideoElement } = await import('./global-video-elements');
  service.trimIdleDecoders(meta.tabId);
  expect(video.remove).not.toHaveBeenCalled();
  parkGlobalVideoElement(meta.key);
  mountInline();
  service.trimIdleDecoders(meta.tabId);
  expect(video.remove).not.toHaveBeenCalled();
  parkGlobalVideoElement(meta.key);
  service.trimIdleDecoders(meta.tabId);
  expect(video.removeAttribute).toHaveBeenCalledWith('src');
  expect(video.load).toHaveBeenCalledOnce();
  expect(video.remove).toHaveBeenCalledOnce();
  expect(service.getState().key).toBeNull();
});

it('preserves a paused media session even if a stale idle decision reaches the service', async () => {
  const { service, video } = await fixture(true);
  const { parkGlobalVideoElement } = await import('./global-video-elements');
  video.pause();
  video.dispatchEvent(new Event('pause'));
  parkGlobalVideoElement(meta.key);
  service.trimIdleDecoders(meta.tabId);
  expect(service.getState()).toMatchObject({ key: meta.key, hasStarted: true, isPlaying: false });
  expect(video.remove).not.toHaveBeenCalled();
  service.releaseForTab(meta.tabId);
  expect(video.remove).toHaveBeenCalledOnce();
});

it.each([
  { entry: 'button', playing: false }, { entry: 'handoff', playing: true },
])('opens the same desktop window from $entry with playing=$playing', async ({ entry, playing }) => {
  const { service, video, bridge, requestWindow, handoff } = await fixture(playing);
  if (entry === 'button') await service.requestSystemFloating();
  else handoff();
  await vi.waitFor(() => expect(service.getState().hostMode).toBe('system-window'));
  expect(bridge.open).toHaveBeenCalledOnce();
  expect(bridge.open).toHaveBeenCalledWith(expect.objectContaining({
    src: video.src, title: meta.fileName, currentTime: 12.5, isPlaying: playing, playbackRate: 1.5, volume: 0.4,
  }));
  expect(requestWindow).not.toHaveBeenCalled();
  expect(video.paused).toBe(true);
});

it.each(['return', 'release'] as const)('discards a pending desktop window after %s', async action => {
  const { bridge, service, handoff, mountInline } = await fixture(true);
  let finishOpen!: (opened: boolean) => void;
  bridge.open.mockImplementation(() => new Promise(resolve => { finishOpen = resolve; }));
  const opening = service.requestSystemFloating();
  handoff();
  await vi.waitFor(() => expect(bridge.open).toHaveBeenCalledOnce());
  expect(service.getState().visible).toBe(false);
  if (action === 'return') mountInline();
  else service.releaseForTab(meta.tabId);
  finishOpen(true);
  await opening;
  expect(service.getState()).toMatchObject({
    hostMode: 'inline', visible: false, key: action === 'return' ? meta.key : null,
  });
  expect(bridge.open).toHaveBeenCalledOnce();
  expect(bridge.close).toHaveBeenCalled();
});

it('keeps the current video in the app when desktop windows are unavailable', async () => {
  const { service, video, handoff, floating } = await fixture();
  delete window.electronSystemVideo;
  handoff();
  await vi.waitFor(() => expect(service.getState()).toMatchObject({ hostMode: 'app-floating', visible: true }));
  expect(video.parentElement).toBe(floating);
  expect(video.currentTime).toBe(12.5);
  expect(video.paused).toBe(true);
});

it.each([true, false])('uses the latest playback intent and position when the native window becomes ready (initial play=%s)', async playing => {
  const { bridge, service, video } = await fixture(playing);
  let ready!: (opened: boolean) => void;
  bridge.open.mockImplementationOnce(() => new Promise(resolve => { ready = resolve; }));
  const opening = service.requestSystemFloating();
  service.seek(30);
  if (playing) service.pause();
  else service.play();
  ready(true);
  await opening;

  expect(bridge.seek).toHaveBeenCalledWith(30);
  expect(bridge.play).toHaveBeenCalledTimes(playing ? 0 : 1);
  expect(service.getState()).toMatchObject({ hostMode: 'system-window', isPlaying: !playing, currentTime: 30 });
  expect(video.paused).toBe(true);
});

it('ignores cleanup from the previous mount after the same video is back inline', async () => {
  const { service, handoff, mountInline, bridge } = await fixture();
  mountInline();
  handoff();
  expect(service.getState().hostMode).toBe('inline');
  expect(bridge.open).not.toHaveBeenCalled();
});

it('keeps a soft-closed video registered until its tab closes, then unregisters before removing the source', async () => {
  const { service, video } = await fixture(true);
  const { mediaRegistry } = await import('@/contexts/media-registry.singleton');
  service.softClose();
  service.releaseForTab('other');
  expect(mediaRegistry.getEntries()[0]?.tabId).toBe(meta.tabId);
  video.removeAttribute.mockImplementation(() => expect(mediaRegistry.getEntries()).toEqual([]));
  service.releaseForTab(meta.tabId);
  expect(video.removeAttribute).toHaveBeenCalledWith('src');
  expect(video.remove).toHaveBeenCalledOnce();
  video.dispatchEvent(new Event('play'));
  expect(mediaRegistry.getEntries()).toEqual([]);
});

it('publishes a first play in the independent window, routes its controls and updates late covers', async () => {
  const { service, bridge } = await fixture();
  const { mediaRegistry } = await import('@/contexts/media-registry.singleton');
  const next = vi.fn();
  await service.requestSystemFloating();
  const state = bridge.onState.mock.calls[0][0] as (payload: unknown) => void;
  state({ currentTime: 14.75, duration: 62.5, playbackRate: 1.25, isPlaying: true });
  service.updatePresentation(meta.key, { fileName: 'Episode', album: 'Collection', thumbnailUrl: 'data:image/png;base64,AA==', nextTrack: next });
  expect(mediaRegistry.getEntries()).toEqual([expect.objectContaining({
    title: 'Episode', album: 'Collection', thumbnailUrl: 'data:image/png;base64,AA==',
    externalMediaSession: true, hasNextTrack: true, playbackRate: 1.25, currentTime: 14.75,
  })]);
  expect(bridge.setPresentation).toHaveBeenLastCalledWith(expect.objectContaining({ artwork: 'data:image/png;base64,AA==', hasNextTrack: true }));
  const changeTrack = bridge.onTrack.mock.calls[0][0] as (direction: string) => void;
  changeTrack('next');
  mediaRegistry.nextTrack('video:active');
  expect(next).toHaveBeenCalledTimes(2);
  service.releaseForLibrary(meta.libraryId);
  expect(mediaRegistry.getEntries()).toEqual([]);
});

it('restores an unmounted collection before dispatching a remote skip to the new viewer', async () => {
  const { service, bridge } = await fixture(true);
  const oldTrack = vi.fn();
  const restoredTrack = vi.fn();
  service.updatePresentation(meta.key, { fileName: meta.fileName, nextTrack: oldTrack });
  service.detachTrackActions(meta.key);
  await service.requestSystemFloating();
  const changeTrack = bridge.onTrack.mock.calls[0][0] as (direction: string) => void;
  changeTrack('next');
  expect(window.location.hash).toBe('/libraries/3');
  expect(oldTrack).not.toHaveBeenCalled();
  service.updatePresentation('other', { fileName: 'other', nextTrack: oldTrack });
  expect(oldTrack).not.toHaveBeenCalled();
  service.updatePresentation(meta.key, { fileName: meta.fileName, nextTrack: restoredTrack });
  expect(restoredTrack).toHaveBeenCalledOnce();
});

it('reopens the independent player after switching an episode from system controls', async () => {
  const { service, video, bridge } = await fixture(true);
  await service.requestSystemFloating();
  const nextKey = 'video:next';
  service.continueFloatingForTrack(meta.key, nextKey);
  service.releaseForTab(meta.tabId);
  service.bindInline({ ...meta, key: nextKey, tabId: 'next', fileName: 'Episode 2' });
  video.paused = false;
  video.dispatchEvent(new Event('play'));
  await vi.waitFor(() => expect(service.getState().hostMode).toBe('system-window'));
  expect(bridge.close).not.toHaveBeenCalled();
  expect(bridge.open).toHaveBeenCalledTimes(2);
  expect(bridge.open).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Episode 2' }));
  expect(video.paused).toBe(true);
});

it('honors an explicit window close while the next episode is buffering', async () => {
  const { service, video, bridge } = await fixture(true);
  await service.requestSystemFloating();
  service.continueFloatingForTrack(meta.key, 'video:next');
  service.releaseForTab(meta.tabId);
  service.bindInline({ ...meta, key: 'video:next', tabId: 'next' });
  const closed = bridge.onClosed.mock.calls[0][0] as (payload: null) => void;
  closed(null);
  video.paused = false;
  video.dispatchEvent(new Event('play'));
  expect(bridge.open).toHaveBeenCalledTimes(1);
  expect(service.getState().hostMode).toBe('inline');
});

it('keeps the pending native handoff when the already-playing target is mounted twice', async () => {
  const { service, video, bridge } = await fixture(true);
  await service.requestSystemFloating();
  service.continueFloatingForTrack(meta.key, 'video:next');
  service.releaseForTab(meta.tabId);
  let ready!: (value: boolean) => void;
  bridge.open.mockImplementationOnce(() => new Promise(resolve => { ready = resolve; }));
  video.paused = false;
  const target = { ...meta, key: 'video:next', tabId: 'next', forceInline: true };
  service.bindInline(target);
  service.bindInline(target);
  ready(true);
  await vi.waitFor(() => expect(service.getState().hostMode).toBe('system-window'));
  expect(bridge.close).not.toHaveBeenCalled();
  expect(bridge.open).toHaveBeenCalledTimes(2);
});

it('never hands an unplayed local preview to a separate window as its file grant expires', async () => {
  const { video, bridge, handoff } = await fixture();
  video.src = 'omniflow-local-file://preview/idle.mp4';
  handoff();
  await Promise.resolve();
  expect(bridge.open).not.toHaveBeenCalled();
  expect(video.remove).toHaveBeenCalledOnce();
});
