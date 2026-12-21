import { afterEach, expect, it, vi } from 'vitest';
import { detachLocalPreview, openLocalPreview } from './local-preview-media';
import { localPreviewUrl } from './local-preview';

const media = vi.hoisted(() => ({
  held: false,
  listeners: new Set<() => void>(),
  subscribe(listener: () => void) {
    media.listeners.add(listener);
    return () => media.listeners.delete(listener);
  },
  releaseForTab: vi.fn(() => {
    media.held = false;
    for (const listener of media.listeners) listener();
  }),
}));
vi.mock('./floating-video.service', () => ({
  floatingVideoService: { ...media, retainsPlaybackSource: () => media.held },
}));
vi.mock('./global-audio-player', () => ({
  globalAudioPlayer: { ...media, getState: () => media.held ? { tabId: 'tab', libraryId: null, src: 'grant' } : {} },
}));

const owner = { tabId: 'tab', source: localPreviewUrl('/fixture'), libraryId: null, reloadToken: 0 };
afterEach(() => {
  media.releaseForTab();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each(['audio', 'video'] as const)('keeps detached %s alive until its last owner releases it', async type => {
  const preview = { type, url: 'grant', name: 'fixture', size: 1e10 };
  const releaseLocalPreview = vi.fn(async () => {});
  const readLocalPreview = vi.fn(async () => preview);
  vi.stubGlobal('window', { electronAPI: { readLocalPreview, releaseLocalPreview } });
  media.held = true;
  detachLocalPreview(owner, preview);
  expect(releaseLocalPreview).not.toHaveBeenCalled();
  expect(await openLocalPreview(owner)).toBe(preview);
  expect(readLocalPreview).not.toHaveBeenCalled();
  expect(media.listeners.size).toBe(0);
  detachLocalPreview(owner, preview);
  media.releaseForTab();
  expect(releaseLocalPreview.mock.calls).toEqual([['grant']]);
  expect(media.listeners.size).toBe(0);
});

it('replaces the playing source on explicit reload, including a failed re-open', async () => {
  const releaseLocalPreview = vi.fn(async () => {});
  const readLocalPreview = vi.fn().mockRejectedValue(new Error('gone'));
  vi.stubGlobal('window', { electronAPI: { readLocalPreview, releaseLocalPreview } });
  media.held = true;
  detachLocalPreview(owner, { type: 'video', url: 'grant', name: 'fixture', size: 1e10 });
  await expect(openLocalPreview({ ...owner, reloadToken: 1 })).rejects.toThrow('gone');
  expect(media.releaseForTab).toHaveBeenCalledWith('tab');
  expect(releaseLocalPreview.mock.calls).toEqual([['grant']]);
  expect(media.listeners.size).toBe(0);
});
