import {
  dispatchUploadTaskEvent,
  enqueueUploadTasks,
  getUploadTaskSummary,
  getUploadTasks,
  removeUploadTasks,
  UploadTaskStoreState,
  createUploadTaskStoreState,
} from '../model/upload-task.store';
import { UploadTask, UploadTaskEvent, UploadTaskStatus, UPLOAD_TASK_STATUS } from '../model/upload-task.types';
import type { DirectUploadInput } from '../services/upload-direct';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { getNumberFormatter, type AppLocale } from '@/shared/i18n';

export interface UploadTaskInput {
  file: File;
  parentId: number;
  libraryId: number;
  localPath?: string;
  /** Browser downloads own retry while their staged file awaits delivery. */
  retryInUploadCenter?: boolean;
  clientOperationId?: DirectUploadInput['clientOperationId'];
  verifyDestination?: DirectUploadInput['verifyDestination'];
  beforeCommit?: DirectUploadInput['beforeCommit'];
  /** Task-owned cleanup follows retries, independent of each attempt's batch observers. */
  afterCommit?: (node: unknown) => void | Promise<void>;
  sendPartBatch?: DirectUploadInput['sendPartBatch'];
  sendStreamPart?: DirectUploadInput['sendStreamPart'];
  beforeStart?: () => void;
  relativePath?: string;
  storageProvider?: string;
  strictParent?: boolean;
  conflictPolicy?: DirectUploadInput['conflictPolicy'];
  folderGroupId?: string;
}

export interface UploadResult {
  status: 'fulfilled' | 'rejected';
  value?: unknown;
  reason?: unknown;
  fileName: string;
  taskStatus: UploadTaskStatus;
}

export type UploadBatchTerminal = 'completed' | 'failed' | 'cancelled' | 'unknown';

/**
 * Converts per-task terminal states into the delivery vocabulary used by
 * application-scoped workflows. A partial batch is never reported as success.
 */
export function classifyUploadBatchResults(
  results: ReadonlyArray<{ taskStatus?: string }>,
): UploadBatchTerminal {
  if (results.length === 0) {
    return 'unknown';
  }
  const statuses = results.map((result) => result.taskStatus);
  if (statuses.every((status) => status === UPLOAD_TASK_STATUS.SUCCESS)) {
    return 'completed';
  }
  if (statuses.every((status) => status === UPLOAD_TASK_STATUS.CANCELED)) {
    return 'cancelled';
  }
  if (statuses.some((status) => (
    status === UPLOAD_TASK_STATUS.FAILED || status === UPLOAD_TASK_STATUS.CANCELED
  ))) {
    return 'failed';
  }
  return 'unknown';
}

export interface UploadTaskExecutorPayload {
  taskId: string;
  input: UploadTaskInput;
  onProgress: (uploadedBytes: number, speedBps?: number, totalBytes?: number) => void;
  setAbort: (aborter: () => void | Promise<void | boolean>) => void;
}

export type UploadTaskExecutor = (payload: UploadTaskExecutorPayload) => Promise<unknown>;

export type UploadManagerEvent =
  | {
    type: 'task';
    reason: UploadTaskEvent['type'] | 'ENQUEUE';
    task: UploadTask;
    prevStatus?: UploadTaskStatus;
    summary: ReturnType<typeof getUploadTaskSummary>;
  }
  | {
    type: 'batch';
    reason: 'COMPLETE';
    batchId: string;
    summary: ReturnType<typeof getUploadTaskSummary>;
    results: UploadResult[];
  }
  | {
    type: 'records';
    reason: 'REMOVE' | 'CLEAR';
    removedTaskIds: string[];
    summary: ReturnType<typeof getUploadTaskSummary>;
  };

export interface UploadBatchOptions {
  onSingleSuccess?: (newNode: unknown) => void;
  onEvent?: (event: UploadManagerEvent) => void;
}

export interface UploadBatchHandle {
  batchId: string;
  taskIds: string[];
  done: Promise<UploadResult[]>;
  terminal: Promise<UploadBatchTerminal>;
  cancelAll: () => void;
}

interface BatchRuntime {
  id: string;
  taskIds: string[];
  results: Map<string, UploadResult>;
  resolve: (results: UploadResult[]) => void;
  onEvent?: (event: UploadManagerEvent) => void;
}

interface TaskRuntime {
  readonly taskId: string;
  readonly input: UploadTaskInput;
  readonly batchId: string;
  onSingleSuccess?: (newNode: unknown) => void;
  committing?: boolean;
  aborter?: () => void | Promise<void | boolean>;
}

const DEFAULT_MAX_CONCURRENT = 10;

const now = () => Date.now();

const buildTaskId = () => `upload-task-${now()}-${Math.random().toString(36).slice(2, 8)}`;

const buildBatchId = () => `upload-batch-${now()}-${Math.random().toString(36).slice(2, 8)}`;

const toError = (reason: unknown) => {
  if (reason instanceof Error) {
    return reason;
  }
  return new Error(String(reason ?? 'unknown upload error'));
};

// Observers and abort hooks can throw or return a rejecting promise. Neither
// should interrupt delivery to the other observers or prevent batch settlement.
function invokeSafely<T extends unknown[]>(callback: (...args: T) => unknown, ...args: T) {
  const warn = (error: unknown) => runtimeLogger.warn('upload callback failed', error);
  try {
    const result = callback(...args);
    if (result) void Promise.resolve(result).catch(warn);
  } catch (error) {
    warn(error);
  }
}

export class UploadManager {
  private state: UploadTaskStoreState = createUploadTaskStoreState();
  private summary = getUploadTaskSummary(this.state);
  private queue: string[] = [];
  // A synchronous FAIL observer can retry a task while its previous attempt unwinds.
  private runningAttempts = new Set<TaskRuntime>();
  private taskRuntimeMap = new Map<string, TaskRuntime>();
  private batchRuntimeMap = new Map<string, BatchRuntime>();
  private listeners = new Set<(event: UploadManagerEvent) => void>();
  private maxConcurrent = DEFAULT_MAX_CONCURRENT;
  private executor: UploadTaskExecutor = async () => {
    throw new Error('Upload executor is not configured');
  };

  constructor(executor?: UploadTaskExecutor) {
    if (executor) {
      this.executor = executor;
    }
  }

  setMaxConcurrent(maxConcurrent: number) {
    this.maxConcurrent = Math.max(1, Math.floor(maxConcurrent));
    this.drainQueue();
  }

  setExecutor(executor: UploadTaskExecutor) {
    this.executor = executor;
  }

  subscribe(listener: (event: UploadManagerEvent) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getTasks() {
    return getUploadTasks(this.state);
  }

  getTask(taskId: string) {
    return this.state.tasks[taskId] ?? null;
  }

  getSummary() {
    return this.summary;
  }

  getState() {
    return this.state;
  }

  canRemoveTaskRecord(taskId: string): boolean {
    const task = this.getTask(taskId);
    return Boolean(task && this.isRemovableTaskRecord(task));
  }

  removeTaskRecord(taskId: string): boolean {
    const task = this.getTask(taskId);
    if (!task || !this.isRemovableTaskRecord(task)) {
      return false;
    }

    this.removeTaskRecords([taskId], 'REMOVE');
    return true;
  }

  clearTaskRecords(taskIds?: string[]): number {
    const allowedTaskIds = new Set(taskIds);
    const removedTaskIds = this.getTasks()
      .filter((task) => (taskIds ? allowedTaskIds.has(task.id) : true))
      .filter((task) => this.isRemovableTaskRecord(task))
      .map((task) => task.id);

    this.removeTaskRecords(removedTaskIds, 'CLEAR');
    return removedTaskIds.length;
  }

  createBatch(tasks: UploadTaskInput[], options?: UploadBatchOptions): UploadBatchHandle {
    if (tasks.length === 0) {
      return {
        batchId: buildBatchId(),
        taskIds: [],
        done: Promise.resolve([]),
        terminal: Promise.resolve('unknown'),
        cancelAll: () => { /* no-op */ },
      };
    }

    const batchId = buildBatchId();
    const taskIds: string[] = [];
    const done = this.createBatchRuntime(batchId, options?.onEvent);

    const createInputs = tasks.map((input) => {
      const taskId = buildTaskId();
      taskIds.push(taskId);
      return {
        id: taskId,
        meta: {
          fileName: input.file.name,
          fileSize: input.file.size,
          ...(input.sendStreamPart && { streaming: true }),
          mimeType: input.file.type || undefined,
          localPath: (input.file as unknown as { path?: string }).path,
          relativePath: input.relativePath,
          libraryId: input.libraryId,
          parentId: input.parentId,
          folderGroupId: input.folderGroupId,
        },
      };
    });

    this.state = enqueueUploadTasks(this.state, createInputs);
    this.summary = {
      ...this.summary,
      total: this.summary.total + createInputs.length,
      queued: this.summary.queued + createInputs.length,
    };

    tasks.forEach((input, index) => {
      const taskId = taskIds[index];

      this.taskRuntimeMap.set(taskId, {
        taskId,
        input,
        batchId,
        onSingleSuccess: options?.onSingleSuccess,
      });
      this.queue.push(taskId);
      this.batchRuntimeMap.get(batchId)?.taskIds.push(taskId);
    });

    const firstQueuedTaskId = taskIds[0];
    const firstQueuedTask = this.state.tasks[firstQueuedTaskId];
    if (firstQueuedTask) {
      this.emitTaskEvent('ENQUEUE', firstQueuedTask);
    }

    this.drainQueue();

    return {
      batchId,
      taskIds,
      done,
      terminal: done.then(classifyUploadBatchResults),
      cancelAll: () => this.cancelBatch(batchId, taskIds),
    };
  }

  async uploadFiles(
    tasks: UploadTaskInput[],
    onSingleSuccess?: (newNode: unknown) => void,
    options?: Omit<UploadBatchOptions, 'onSingleSuccess'>,
  ): Promise<UploadResult[]> {
    const batch = this.createBatch(tasks, { onSingleSuccess, onEvent: options?.onEvent });
    return batch.done;
  }

  private cancelBatch(batchId: string, taskIds: string[]) {
    for (const id of taskIds) {
      if (this.taskRuntimeMap.get(id)?.batchId === batchId) this.cancelTask(id);
    }
  }

  cancelTask(taskId: string): boolean {
    const task = this.getTask(taskId);
    if (!task) return false;
    if (task.status === UPLOAD_TASK_STATUS.SUCCESS || task.status === UPLOAD_TASK_STATUS.CANCELED) return false;

    const runtime = this.taskRuntimeMap.get(taskId);
    if (runtime?.committing && task.status === UPLOAD_TASK_STATUS.UPLOADING) return false;
    if (task.status === UPLOAD_TASK_STATUS.QUEUED) {
      this.queue = this.queue.filter((id) => id !== taskId);
    }

    const updated = this.applyTaskEvent(taskId, { type: 'CANCEL' });
    if (!updated) return false;

    // A failed attempt already has a result, even if its batch is still active.
    if (task.status === UPLOAD_TASK_STATUS.FAILED) {
      this.taskRuntimeMap.delete(taskId);
      return true;
    }
    if (!runtime) return true;
    if (runtime.aborter) invokeSafely(runtime.aborter);
    this.finishTask(runtime, {
      status: 'rejected',
      reason: new Error('upload canceled'),
      fileName: updated.meta.fileName,
      taskStatus: UPLOAD_TASK_STATUS.CANCELED,
    });
    return true;
  }

  retryTask(taskId: string, options?: UploadBatchOptions): UploadBatchHandle | null {
    const task = this.getTask(taskId);
    if (!task || task.status !== UPLOAD_TASK_STATUS.FAILED || task.error?.retriable === false) return null;

    const input = this.taskRuntimeMap.get(taskId)?.input;
    if (!input) return null;

    const batchId = buildBatchId();
    const done = this.createBatchRuntime(batchId, options?.onEvent);
    this.taskRuntimeMap.set(taskId, { taskId, input, batchId, onSingleSuccess: options?.onSingleSuccess });
    this.batchRuntimeMap.get(batchId)?.taskIds.push(taskId);
    this.queue.push(taskId);
    this.applyTaskEvent(taskId, { type: 'RETRY' });
    this.drainQueue();
    return {
      batchId,
      taskIds: [taskId],
      done,
      terminal: done.then(classifyUploadBatchResults),
      cancelAll: () => this.cancelBatch(batchId, [taskId]),
    };
  }

  private drainQueue() {
    while (this.runningAttempts.size < this.maxConcurrent && this.queue.length > 0) {
      const nextTaskId = this.queue.shift();
      if (!nextTaskId) return;

      const task = this.getTask(nextTaskId);
      const runtime = this.taskRuntimeMap.get(nextTaskId);
      if (!task || !runtime) continue;
      if (task.status !== UPLOAD_TASK_STATUS.QUEUED) continue;

      this.runningAttempts.add(runtime);
      void this.startTask(runtime).finally(() => {
        this.runningAttempts.delete(runtime);
        this.drainQueue();
      });
    }
  }

  private isUploading(runtime: TaskRuntime) {
    return this.taskRuntimeMap.get(runtime.taskId) === runtime
      && this.getTask(runtime.taskId)?.status === UPLOAD_TASK_STATUS.UPLOADING;
  }

  private async startTask(runtime: TaskRuntime) {
    const { taskId } = runtime;
    this.applyTaskEvent(taskId, { type: 'START' });
    if (!this.isUploading(runtime)) return;
    this.applyTaskEvent(taskId, { type: 'PROGRESS', uploadedBytes: 0, speedBps: 0 });
    if (!this.isUploading(runtime)) return;

    let value: unknown;
    try {
      value = await this.execute(runtime);
    } catch (reason) {
      if (!this.isUploading(runtime)) return;
      const failure = toError(reason);
      const failed = this.applyTaskEvent(taskId, {
        type: 'FAIL',
        error: {
          message: failure.message,
          code: 'uploadErrorCode' in failure && typeof failure.uploadErrorCode === 'string' ? failure.uploadErrorCode : undefined,
          retriable: !runtime.input.sendStreamPart && runtime.input.retryInUploadCenter !== false
            && !(reason instanceof Error && 'retryable' in reason && reason.retryable === false),
        },
      });
      if (failed) this.finishTask(runtime, {
        status: 'rejected',
        reason,
        fileName: failed.meta.fileName,
        taskStatus: UPLOAD_TASK_STATUS.FAILED,
      });
      return;
    }

    if (!this.isUploading(runtime)) return;
    const succeeded = this.applyTaskEvent(taskId, { type: 'SUCCESS' });
    if (!succeeded) return;
    if (runtime.input.afterCommit) invokeSafely(runtime.input.afterCommit, value);
    if (runtime.onSingleSuccess) invokeSafely(runtime.onSingleSuccess, value);
    this.finishTask(runtime, {
      status: 'fulfilled',
      value,
      fileName: succeeded.meta.fileName,
      taskStatus: UPLOAD_TASK_STATUS.SUCCESS,
    });
  }

  private execute(runtime: TaskRuntime) {
    const { taskId } = runtime;
    // 滑动窗口速率估算：多分片并发时单个 progress 事件之间的 deltaTimeMs 可能 < 1ms，
    // 直接用单点除法会得到 GB/s 级别的伪峰值。改成 ≥ 1.5s 跨度的窗口取均值，并丢弃不足 250ms 的样本。
    const SPEED_WINDOW_MIN_MS = 1500;
    const SPEED_SAMPLE_MIN_MS = 250;
    const SPEED_WINDOW_MAX_MS = 4000;
    const startedAt = now();
    const samples: { at: number; bytes: number }[] = [{ at: startedAt, bytes: 0 }];
    let lastSampleAt = startedAt;

    return this.executor({
      taskId,
      input: {
        ...runtime.input,
        beforeCommit: async () => {
          if (!this.isUploading(runtime)) throw new Error('upload canceled');
          await runtime.input.beforeCommit?.();
          if (!this.isUploading(runtime)) throw new Error('upload canceled');
          // Once the commit request is in flight only its receipt can decide the terminal state.
          runtime.committing = true;
        },
      },
      setAbort: (aborter) => {
        // Cancellation can arrive while the executor is still initializing its upload session.
        if (!this.isUploading(runtime)) {
          invokeSafely(aborter);
        } else {
          runtime.aborter = aborter;
        }
      },
      onProgress: (uploadedBytes, speedBps, totalBytes) => {
        const current = this.getTask(taskId);
        if (!current || !this.isUploading(runtime)) return;

        const currentAt = now();
        let computedSpeed = speedBps;
        if (computedSpeed === undefined) {
          if (currentAt - lastSampleAt >= SPEED_SAMPLE_MIN_MS) {
            samples.push({ at: currentAt, bytes: uploadedBytes });
            lastSampleAt = currentAt;
            while (samples.length > 1 && currentAt - samples[0].at > SPEED_WINDOW_MAX_MS) {
              samples.shift();
            }
          }
          // 取窗口内最早 ≥ 1.5s 跨度的样本计算均速；不够则不更新本次 speed。
          const head = samples[0];
          const span = currentAt - head.at;
          if (span >= SPEED_WINDOW_MIN_MS) {
            computedSpeed = Math.floor(((uploadedBytes - head.bytes) * 1000) / span);
          } else {
            computedSpeed = current.progress.speedBps;
          }
        }
        this.applyTaskEvent(taskId, { type: 'PROGRESS', uploadedBytes, speedBps: computedSpeed, totalBytes });
      },
    });
  }

  private finishTask(runtime: TaskRuntime, result: UploadResult) {
    const { taskId } = runtime;
    runtime.aborter = undefined;
    runtime.onSingleSuccess = undefined;
    // Earlier listeners may have cleared this record or queued a new attempt.
    // Only a retryable failure keeps the input alive after settlement.
    if (this.taskRuntimeMap.get(taskId) === runtime
        && (result.taskStatus !== UPLOAD_TASK_STATUS.FAILED || this.getTask(taskId)?.error?.retriable === false)) {
      this.taskRuntimeMap.delete(taskId);
    }

    const batch = this.batchRuntimeMap.get(runtime.batchId);
    if (!batch) return;

    batch.results.set(taskId, result);
    if (batch.results.size < batch.taskIds.length) return;

    const orderedResults = batch.taskIds
      .map((id) => batch.results.get(id))
      .filter((item): item is UploadResult => Boolean(item));

    const event: UploadManagerEvent = {
      type: 'batch',
      reason: 'COMPLETE',
      batchId: batch.id,
      summary: this.getSummary(),
      results: orderedResults,
    };
    this.batchRuntimeMap.delete(batch.id);
    this.emit(event);
    if (batch.onEvent) invokeSafely(batch.onEvent, event);
    batch.resolve(orderedResults);
  }

  private createBatchRuntime(batchId: string, onEvent?: (event: UploadManagerEvent) => void): Promise<UploadResult[]> {
    return new Promise<UploadResult[]>((resolve) => {
      const batchRuntime: BatchRuntime = {
        id: batchId,
        taskIds: [],
        results: new Map<string, UploadResult>(),
        resolve,
        onEvent,
      };
      this.batchRuntimeMap.set(batchId, batchRuntime);
    });
  }

  private applyTaskEvent(taskId: string, event: UploadTaskEvent): UploadTask | null {
    const current = this.getTask(taskId);
    if (!current) return null;

    try {
      this.state = dispatchUploadTaskEvent(this.state, taskId, event);
      const updated = this.getTask(taskId);
      if (!updated) return null;
      this.applySummaryStatusTransition(current.status, updated.status);
      this.emitTaskEvent(event.type, updated, current.status);
      return updated;
    } catch (error) {
      runtimeLogger.warn(`upload task event ignored: ${taskId} ${event.type}`, error);
      return null;
    }
  }

  private emitTaskEvent(
    reason: UploadTaskEvent['type'] | 'ENQUEUE',
    task: UploadTask,
    prevStatus?: UploadTaskStatus,
  ) {
    const event: UploadManagerEvent = {
      type: 'task',
      reason,
      task,
      prevStatus,
      summary: this.getSummary(),
    };
    const runtime = this.taskRuntimeMap.get(task.id);
    const listener = runtime && this.batchRuntimeMap.get(runtime.batchId)?.onEvent;
    this.emit(event);
    if (listener) invokeSafely(listener, event);
  }

  private emit(event: UploadManagerEvent) {
    for (const listener of this.listeners) invokeSafely(listener, event);
  }

  private isRemovableTaskRecord(task: UploadTask): boolean {
    return task.status === UPLOAD_TASK_STATUS.SUCCESS
      || task.status === UPLOAD_TASK_STATUS.FAILED
      || task.status === UPLOAD_TASK_STATUS.CANCELED;
  }

  private removeTaskRecords(taskIds: string[], reason: 'REMOVE' | 'CLEAR') {
    if (taskIds.length === 0) {
      return;
    }

    this.state = removeUploadTasks(this.state, taskIds);
    taskIds.forEach((taskId) => {
      this.taskRuntimeMap.delete(taskId);
    });
    this.summary = getUploadTaskSummary(this.state);
    this.emit({
      type: 'records',
      reason,
      removedTaskIds: taskIds,
      summary: this.getSummary(),
    });
  }

  formatSize(bytes: number, locale?: AppLocale): string {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    const value = parseFloat((bytes / Math.pow(k, i)).toFixed(2));
    return `${locale ? getNumberFormatter(locale, { maximumFractionDigits: 2 }).format(value) : value} ${sizes[i]}`;
  }

  private applySummaryStatusTransition(from: UploadTaskStatus, to: UploadTaskStatus) {
    if (from === to) {
      return;
    }
    this.summary = { ...this.summary };
    this.bumpStatusCount(from, -1);
    this.bumpStatusCount(to, 1);
  }

  private bumpStatusCount(status: UploadTaskStatus, delta: number) {
    switch (status) {
      case UPLOAD_TASK_STATUS.QUEUED:
        this.summary.queued += delta;
        return;
      case UPLOAD_TASK_STATUS.UPLOADING:
        this.summary.uploading += delta;
        return;
      case UPLOAD_TASK_STATUS.PAUSED:
        this.summary.paused += delta;
        return;
      case UPLOAD_TASK_STATUS.FAILED:
        this.summary.failed += delta;
        return;
      case UPLOAD_TASK_STATUS.SUCCESS:
        this.summary.success += delta;
        return;
      case UPLOAD_TASK_STATUS.CANCELED:
        this.summary.canceled += delta;
        return;
      default:
        return;
    }
  }
}
