import { describe, expect, it, vi } from 'vitest';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { UploadManager, type UploadBatchHandle, type UploadTaskExecutorPayload } from './upload-manager';

const input = (name: string) => ({ file: { name, size: 12 } as File, libraryId: 1, parentId: 2 });

function gate() {
  let open!: () => void;
  const ready = new Promise<void>(resolve => { open = resolve; });
  return { open, ready };
}

describe('upload attempt ownership', () => {
  it('stops an initializing upload after cancellation and record removal, before reusing its slot', async () => {
    const initialized = gate();
    const abort = vi.fn();
    const execute = vi.fn(async ({ input, setAbort }: UploadTaskExecutorPayload) => {
      if (input.file.name === 'a') {
        await initialized.ready;
        setAbort(abort);
      }
    });
    const manager = new UploadManager(execute);
    manager.setMaxConcurrent(1);
    const first = manager.createBatch([input('a')]);
    const next = manager.createBatch([input('b')]);
    first.cancelAll();
    expect(manager.clearTaskRecords()).toBe(1);
    expect(await first.terminal).toBe('cancelled');
    expect(execute).toHaveBeenCalledTimes(1);
    initialized.open();
    expect(await next.terminal).toBe('completed');
    expect(abort).toHaveBeenCalledOnce();
    expect(manager.getSummary()).toMatchObject({ total: 1, success: 1 });
  });

  it('settles both batches when a FAIL observer retries before the other original file finishes', async () => {
    const secondFile = gate();
    const retryStarted = gate();
    const finishRetry = gate();
    let initial: UploadTaskExecutorPayload | undefined;
    const abortRetry = vi.fn();
    const manager = new UploadManager(async payload => {
      if (payload.input.file.name === 'b') return secondFile.ready;
      if (!initial) {
        initial = payload;
        throw new Error('offline');
      }
      payload.setAbort(abortRetry);
      retryStarted.open();
      await finishRetry.ready;
      return 'retried';
    });
    manager.setMaxConcurrent(2);
    const originalEvents: string[] = [];
    const retryEvents: string[] = [];
    let retry!: UploadBatchHandle;
    manager.subscribe(event => {
      if (event.type === 'task' && event.reason === 'FAIL') {
        retry = manager.retryTask(event.task.id, { onEvent: item => retryEvents.push(item.reason) })!;
      }
    });
    const original = manager.createBatch([input('a'), input('b')], {
      onEvent: item => originalEvents.push(item.reason),
    });
    await retryStarted.ready;
    secondFile.open();
    expect((await original.done).map(result => result.taskStatus)).toEqual(['failed', 'success']);
    expect(originalEvents).toContain('FAIL');
    expect(retryEvents).not.toContain('FAIL');
    original.cancelAll();
    expect(abortRetry).not.toHaveBeenCalled();
    initial!.onProgress(10);
    expect(manager.getTask(original.taskIds[0])?.progress.uploadedBytes).toBe(0);
    await expect(initial!.input.beforeCommit!()).rejects.toThrow('upload canceled');
    finishRetry.open();
    expect(await retry.done).toMatchObject([{ taskStatus: 'success', value: 'retried' }]);
    expect(manager.getSummary()).toMatchObject({ total: 2, success: 2, failed: 0 });
  });

  it('counts a reentrant retry separately and keeps its own abort hook when the previous slot drains', async () => {
    const running = gate();
    const third = gate();
    const retryAbort = vi.fn(running.open);
    let attempts = 0;
    const manager = new UploadManager(async ({ input, setAbort }) => {
      if (input.file.name === 'a') {
        if (++attempts === 1) throw new Error('retry');
        setAbort(retryAbort);
        return running.ready;
      }
      return third.ready;
    });
    manager.setMaxConcurrent(2);
    let retry!: UploadBatchHandle;
    const first = manager.createBatch([input('a')], {
      onEvent(event) {
        if (event.type === 'task' && event.reason === 'FAIL') retry = manager.retryTask(event.task.id)!;
      },
    });
    expect(await first.terminal).toBe('failed');
    const more = manager.createBatch([input('b'), input('c')]);
    expect(manager.getSummary()).toMatchObject({ uploading: 2, queued: 1 });
    retry.cancelAll();
    expect(retryAbort).toHaveBeenCalledOnce();
    expect(await retry.terminal).toBe('cancelled');
    third.open();
    expect(await more.terminal).toBe('completed');
  });

  it('settles even when listeners cancel on START and remove records during terminal notifications', async () => {
    const execute = vi.fn(async () => 'ok');
    const manager = new UploadManager(execute);
    manager.setMaxConcurrent(1);
    manager.subscribe(event => {
      if (event.type !== 'task') return;
      if (event.reason === 'START' && event.task.meta.fileName === 'a') manager.cancelTask(event.task.id);
      if (event.reason === 'CANCEL' || event.reason === 'SUCCESS') manager.removeTaskRecord(event.task.id);
    });
    const batch = manager.createBatch([input('a'), input('b')]);
    expect((await batch.done).map(result => result.taskStatus)).toEqual(['canceled', 'success']);
    expect(execute).toHaveBeenCalledOnce();
    expect(manager.getTasks()).toEqual([]);
  });

  it('isolates throwing and rejecting observers from dispatch, receipts and batch completion', async () => {
    const warning = vi.spyOn(runtimeLogger, 'warn').mockImplementation(() => {});
    try {
      const broken = () => { throw new Error('observer failed'); };
      const delivered: string[] = [];
      const manager = new UploadManager(async ({ onProgress }) => { onProgress(6); return 'ok'; });
      manager.subscribe(broken);
      manager.subscribe(event => delivered.push(event.reason));
      const batch = manager.createBatch([input('a')], {
        onSingleSuccess: async () => broken(),
        onEvent: broken,
      });
      expect(await batch.terminal).toBe('completed');
      expect(await batch.done).toMatchObject([{ value: 'ok' }]);
      expect(manager.clearTaskRecords()).toBe(1);
      expect(delivered).toEqual(['ENQUEUE', 'START', 'PROGRESS', 'PROGRESS', 'SUCCESS', 'COMPLETE', 'CLEAR']);
      expect(warning).toHaveBeenCalled();
    } finally {
      warning.mockRestore();
    }
  });
});
