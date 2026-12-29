import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { COLLECTOR_IPC, type ChromeCollectorBridge } from '../../../src/shared/chrome-collector';
import { isCollectorId } from './commands';
import { PublicImageError, stagePublicImage } from './public-image';

// Native Chrome and ordinary HTML drops both use this credential-free reader.
// Only the app's top-level document gets a temporary file, never the extension.
export function bindImageReader(win: BrowserWindow, trusted: (event: IpcMainInvokeEvent) => boolean) {
  const { webContents } = win;
  const reads = new Map<string, AbortController>();
  function stop() {
    for (const controller of reads.values()) controller.abort();
    reads.clear();
  }
  webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) stop();
  });
  webContents.on('render-process-gone', stop);
  win.once('closed', stop);
  webContents.ipc.handle(COLLECTOR_IPC.cancel, (event, readId: string) => {
    if (!trusted(event) || !isCollectorId(readId)) return false;
    const controller = reads.get(readId);
    controller?.abort();
    return !!controller;
  });
  webContents.ipc.handle(COLLECTOR_IPC.stage, async (
    event, source: string, readId: string = randomUUID(),
  ): ReturnType<ChromeCollectorBridge['stageDroppedImage']> => {
    if (!trusted(event) || !isCollectorId(readId) || typeof source !== 'string') return { ok: false, error: 'invalidRequest' };
    if (reads.has(readId) || reads.size >= 6) return { ok: false, error: 'busy' };
    const controller = new AbortController();
    reads.set(readId, controller);
    try {
      const staged = await stagePublicImage(source, controller.signal);
      if (controller.signal.aborted || win.isDestroyed() || !trusted(event)) {
        await rm(staged.cleanupPath, { recursive: true, force: true });
        return { ok: false, error: 'cancelled' };
      }
      return { ok: true, ...staged };
    } catch (error) {
      return { ok: false, error: error instanceof PublicImageError ? error.code : 'unavailable' };
    } finally {
      if (reads.get(readId) === controller) reads.delete(readId);
    }
  });
}
