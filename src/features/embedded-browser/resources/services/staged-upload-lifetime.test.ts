import { expect, it, vi } from 'vitest';
import { UploadManager } from '@/modules/upload-center/engine/upload-manager';
import { releaseAfterStagedUpload } from './staged-upload-lifetime';

it.each(['retry', 'remove', 'clear'] as const)('keeps staged media after failure until %s', async action => {
  const executor = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const manager = new UploadManager(executor);
  const batch = manager.createBatch([{ file: { name: 'sample.mp4', size: 10 } as File, libraryId: 3, parentId: 10 }]);
  const [id] = batch.taskIds;
  const release = vi.fn();
  releaseAfterStagedUpload(manager, id, release);
  expect(await batch.terminal).toBe('failed');
  expect(release).not.toHaveBeenCalled();
  if (action === 'retry') expect(await manager.retryTask(id)?.terminal).toBe('completed');
  if (action === 'remove') manager.removeTaskRecord(id);
  if (action === 'clear') manager.clearTaskRecords();
  expect(release).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledWith(action === 'retry');
});
