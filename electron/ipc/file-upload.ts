import type { IpcMain, WebContents } from 'electron';
import type { PresignedFilePart } from '../../src/shared/upload-parts';
import { putFilePart } from '../service/presigned-file-upload';
import { onWorkspaceDocumentRelease } from '../service/workspaceLibraryRoute';
import { type IpcWorkspace, trustedWorkspaceFrame } from './workspace-frame';

type Active = {
  uploadId: string;
  partNumber: number;
  controller: AbortController;
  transfer: ReturnType<typeof putFilePart>;
};

export function registerFileUploads(ipcMain: IpcMain, workspace?: IpcWorkspace) {
  const owners = new WeakMap<WebContents, { pending: Set<Active>; detach: () => void }>();

  ipcMain.handle('http:upload:abort', async (event, uploadId: string) => {
    if (!trustedWorkspaceFrame(workspace, event)) return false;
    const owner = owners.get(event.sender);
    if (!owner) return false;
    const draining = [];
    for (const part of owner.pending) {
      if (part.uploadId !== uploadId) continue;
      draining.push(part.transfer);
      part.controller.abort();
    }
    await Promise.allSettled(draining);
    return draining.length > 0;
  });

  ipcMain.handle('http:upload:presigned-put', async (event, input: PresignedFilePart) => {
    if (!trustedWorkspaceFrame(workspace, event)) throw new Error('Invalid file upload context');
    const { sender } = event;
    const { byteLength: totalBytes, uploadId, partNumber } = input;
    let owner = owners.get(sender);
    if (!owner) {
      const pending = new Set<Active>();
      const detach = onWorkspaceDocumentRelease(sender, () => {
        for (const part of pending) part.controller.abort();
      }, true);
      owner = { pending, detach };
      owners.set(sender, owner);
    }
    for (const part of owner.pending) {
      if (part.uploadId === uploadId && part.partNumber === partNumber) throw new Error('Duplicate file upload part');
    }

    const controller = new AbortController();
    const { signal } = controller;
    const start = Date.now();
    let lastAt = 0;
    let reported = 0;
    const progress = (uploadedBytes: number) => {
      const now = Date.now();
      if (signal.aborted || sender.isDestroyed() || uploadedBytes <= reported
        || (now - lastAt < 80 && uploadedBytes < totalBytes)) return;
      lastAt = now;
      reported = uploadedBytes;
      try {
        sender.send('http:upload:progress', {
          uploadId, partNumber, uploadedBytes, totalBytes,
          percentage: uploadedBytes * 100 / totalBytes,
          speedBps: Math.floor(uploadedBytes * 1000 / Math.max(now - start, 1)),
        });
      } catch { controller.abort(); }
    };
    // Register before yielding. A cancel arriving during stat or retry must stop the same operation.
    const transfer = putFilePart(input, signal, progress);
    const runtime = { uploadId, partNumber, controller, transfer };
    owner.pending.add(runtime);
    try {
      return await transfer;
    } finally {
      owner.pending.delete(runtime);
      if (owner.pending.size === 0) {
        owners.delete(sender);
        owner.detach();
      }
    }
  });
}
