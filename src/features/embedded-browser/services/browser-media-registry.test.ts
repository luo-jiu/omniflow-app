import { expect, it, vi } from 'vitest';
import { createMediaRegistry } from '@/contexts/media-registry.singleton';
import type { BrowserMediaTab } from '@/shared/browser-media';
import { connectBrowserMedia } from './browser-media-registry';

it('keeps the newest snapshot and routes commands to the exact document that owns the row', async () => {
  const registry = createMediaRegistry();
  let receive!: (tabs: BrowserMediaTab[]) => void;
  let resolveList!: (tabs: BrowserMediaTab[]) => void;
  const unsubscribe = vi.fn();
  const command = vi.fn().mockResolvedValue(true);
  const disconnect = connectBrowserMedia(registry, {
    list: () => new Promise(resolve => { resolveList = resolve; }),
    onChange: cb => { receive = cb; return unsubscribe; }, command,
  });
  const target = { tabId: 'tab', documentId: 'page', playerId: '1', libraryId: 3 };
  const tab: BrowserMediaTab = { ...target, kind: 'video', title: 'Video', isPlaying: true, currentTime: 3,
    duration: 90, seekStart: 0, seekEnd: 90, playbackRate: 1, hasNextTrack: true, hasPreviousTrack: false };
  receive([tab]);
  resolveList([]);
  await Promise.resolve();
  const [entry] = registry.getEntries();
  expect(entry).toMatchObject({ source: 'browser', title: tab.title, hasNextTrack: true, hasPreviousTrack: false });
  const listener = vi.fn();
  registry.subscribe(listener);
  receive([{ ...tab }]);
  expect(listener).not.toHaveBeenCalled();
  registry.nextTrack(entry.entryId);
  registry.seek(entry.entryId, 22);
  expect(command.mock.calls).toEqual([[target, { type: 'next' }], [target, { type: 'seek', time: 22 }]]);

  receive([{ ...tab, documentId: 'next-page', hasNextTrack: false }]);
  registry.play(entry.entryId);
  expect(command).toHaveBeenCalledTimes(2);
  const [replacement] = registry.getEntries();
  expect(replacement.hasNextTrack).toBe(false);
  registry.pause(replacement.entryId);
  expect(command).toHaveBeenLastCalledWith({ ...target, documentId: 'next-page' }, { type: 'pause' });

  command.mockResolvedValueOnce(false);
  registry.dismiss(replacement.entryId);
  receive([{ ...tab, documentId: 'next-page', currentTime: 4 }]);
  expect(registry.getEntries()[0]).toMatchObject({ entryId: replacement.entryId, currentTime: 4 });
  registry.dismiss(replacement.entryId);
  receive([]);
  expect(registry.getEntries()).toEqual([]);

  disconnect();
  receive([tab]);
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(registry.getEntries()).toEqual([]);
});
