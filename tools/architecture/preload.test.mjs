import { expect, it, vi } from 'vitest';
import windowBridges from './window-bridges.cjs';

const { expose, invoke } = vi.hoisted(() => ({ expose: vi.fn(), invoke: vi.fn() }));
vi.mock('electron', () => ({ contextBridge: { exposeInMainWorld: expose }, ipcRenderer: { invoke } }));
import '../../electron/preload';

it('registers each declared Window bridge once, accounting for the native macOS menu', () => {
  const declared = windowBridges.filter(name => process.platform === 'darwin' || name !== 'electronDirectoryMenu');
  expect(declared).toContain('electronAPI');
  expect(new Set(declared).size).toBe(declared.length);
  expect(expose.mock.calls.map(([name]) => name).sort()).toEqual(declared.sort());
});

it('forwards recording identity through the named bridge and exposes only the declared legacy methods', async () => {
  const exposed = Object.fromEntries(expose.mock.calls);
  expect(Object.keys(exposed.ipcRenderer).sort()).toEqual(['invoke', 'off', 'on', 'send']);
  const payload = { resourceId: 'resource', requestId: 'request', manifestUrl: 'https://example.test/a.m3u8' };
  invoke.mockResolvedValueOnce({ ok: true, requestId: 'request' });
  await expect(exposed.electronEmbeddedBrowser.startHlsRecording('tab', payload))
    .resolves.toEqual({ ok: true, requestId: 'request' });
  expect(invoke.mock.calls).toEqual([['embedded-browser:resource:start-hls-recording', 'tab', payload]]);
});
