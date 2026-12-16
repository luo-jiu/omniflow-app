import { listenAuthSessionCleared } from '@/service/auth-session-release';
import { auth } from '@/utils/auth';
import { API_CONFIG } from '@/config/api';
import { captureUploadOwner } from '@/modules/upload-center/services/upload-owner';
import {
  acknowledgeEmbeddedBrowserDownloadHandoff, cancelEmbeddedBrowserDownload, stageEmbeddedBrowserStream,
  cleanupEmbeddedBrowserDownloadedFile, listActiveEmbeddedBrowserDownloads,
  listEmbeddedBrowserDownloadHandoff, saveEmbeddedBrowserDownloadToDesktop, subscribeEmbeddedBrowserDownloads,
} from '../downloads/services/embedded-browser-download.api';
import { startBrowserDownloadUpload } from '../downloads/services/browser-download-upload';
import {
  listEmbeddedBrowserHlsTaskSnapshots, retryEmbeddedBrowserHlsPlanFailed, subscribeEmbeddedBrowserHlsRetryReleased,
  subscribeEmbeddedBrowserHlsTask, type EmbeddedBrowserHlsTaskProjection,
} from '../resources/services/embedded-browser-resource.api';
import type { BrowserDownloadItem, BrowserDownloadTarget, EmbeddedBrowserDownloadEvent } from '../downloads/types';
import {
  DOWNLOAD_HISTORY_LIMIT, DOWNLOAD_RETENTION_MS, isHistory, missingDownloadMessage, readDownloadJournal, writeDownloadJournal,
  type CapturedOutputWorkflowStorage,
} from './download-workflow-journal';

export type { CapturedOutputWorkflowStorage } from './download-workflow-journal';

function defaultStorage() {
  try { return typeof window === 'undefined' ? undefined : window.localStorage; } catch { return undefined; }
}

export interface CapturedOutputWorkflowCoordinatorOptions {
  acknowledgeDownload?: typeof acknowledgeEmbeddedBrowserDownloadHandoff;
  cancelDownload?: typeof cancelEmbeddedBrowserDownload;
  cleanupDownload?: typeof cleanupEmbeddedBrowserDownloadedFile;
  listActiveDownloads?: typeof listActiveEmbeddedBrowserDownloads;
  getOwner?: () => string;
  listPendingDownloads?: typeof listEmbeddedBrowserDownloadHandoff;
  saveFile?: typeof saveEmbeddedBrowserDownloadToDesktop;
  startUpload?: typeof startBrowserDownloadUpload;
  stageStream?: typeof stageEmbeddedBrowserStream;
  now?: () => number;
  persistedOutputMaxAgeMs?: number;
  storage?: CapturedOutputWorkflowStorage;
  subscribeDownloads?: typeof subscribeEmbeddedBrowserDownloads;
  listHlsTasks?: typeof listEmbeddedBrowserHlsTaskSnapshots;
  retryHls?: typeof retryEmbeddedBrowserHlsPlanFailed;
  subscribeHls?: typeof subscribeEmbeddedBrowserHlsTask;
  subscribeHlsRelease?: typeof subscribeEmbeddedBrowserHlsRetryReleased;
}

/** App-scoped owner of download presentation and delivery decisions across workspace and tab changes. */
export class CapturedOutputWorkflowCoordinator {
  private readonly source;
  private readonly listeners = new Set<() => void>();
  private readonly importListeners = new Set<(row: BrowserDownloadItem) => void>();
  private readonly queuedAt = new Map<string, number>();
  private readonly pendingRecovery = new Map<string, BrowserDownloadItem>();
  private readonly uploadCancellations = new Map<string, () => void>();
  private readonly retiredIds = new Set<string>();
  private rows: BrowserDownloadItem[] = [];
  private unsubscribe: (() => void) | undefined;
  private hydratingSnapshot?: ReturnType<CapturedOutputWorkflowCoordinator['readHostSnapshots']>;
  private clearing?: Promise<void>;
  private expiryTimer?: ReturnType<typeof setTimeout>;
  private progressTimer?: ReturnType<typeof setTimeout>;
  private session?: ReturnType<typeof captureUploadOwner>;
  private sessionActive = false;
  private owner = '';

  constructor(options: CapturedOutputWorkflowCoordinatorOptions = {}) {
    this.source = {
      acknowledge: options.acknowledgeDownload ?? acknowledgeEmbeddedBrowserDownloadHandoff,
      cancel: options.cancelDownload ?? cancelEmbeddedBrowserDownload,
      stage: options.stageStream ?? stageEmbeddedBrowserStream,
      clean: options.cleanupDownload ?? cleanupEmbeddedBrowserDownloadedFile,
      active: options.listActiveDownloads ?? listActiveEmbeddedBrowserDownloads,
      owner: options.getOwner ?? (() => {
        const id = Number(auth.getUserInfo()?.id);
        const account = Number.isSafeInteger(id) && id > 0 ? ['id', id] : ['username', auth.getUsername() || ''];
        return JSON.stringify([API_CONFIG.BASE_URL, ...account]);
      }),
      pending: options.listPendingDownloads ?? listEmbeddedBrowserDownloadHandoff,
      save: options.saveFile ?? saveEmbeddedBrowserDownloadToDesktop,
      upload: options.startUpload ?? startBrowserDownloadUpload,
      now: options.now ?? Date.now,
      maxAge: options.persistedOutputMaxAgeMs ?? DOWNLOAD_RETENTION_MS,
      storage: options.storage ?? defaultStorage(),
      listHls: options.listHlsTasks ?? listEmbeddedBrowserHlsTaskSnapshots,
      retryHls: options.retryHls ?? retryEmbeddedBrowserHlsPlanFailed,
      subscribeHls: options.subscribeHls ?? (listener => typeof window !== 'undefined' && typeof window.electronEmbeddedBrowser?.onHlsTask === 'function'
        ? subscribeEmbeddedBrowserHlsTask(listener) : () => undefined),
      subscribeHlsRelease: options.subscribeHlsRelease ?? (listener => typeof window !== 'undefined' && typeof window.electronEmbeddedBrowser?.onHlsRetryReleased === 'function'
        ? subscribeEmbeddedBrowserHlsRetryReleased(listener) : () => undefined),
      subscribe: options.subscribeDownloads ?? ((listener: (event: EmbeddedBrowserDownloadEvent) => void) => (
        typeof window !== 'undefined' && window.electronEmbeddedBrowser
          ? subscribeEmbeddedBrowserDownloads(listener) : () => undefined
      )),
    };
    listenAuthSessionCleared(() => { void this.clearForAuthSession(); });
  }

  getSnapshot = () => this.rows;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    if (!this.sessionActive) this.startSession();
    return () => { this.listeners.delete(listener); };
  };

  subscribeImports = (listener: (row: BrowserDownloadItem) => void) => {
    this.importListeners.add(listener);
    return () => { this.importListeners.delete(listener); };
  };

  private startSession() {
    const session = this.captureSession();
    this.sessionActive = true;
    this.owner = this.source.owner();
    const restored = readDownloadJournal(
      this.source.storage, this.owner, this.source.now(), this.source.maxAge, id => this.retire(id),
    );
    for (const { row, queuedAt } of restored) {
      const id = row.download.downloadId;
      this.queuedAt.set(id, queuedAt);
      if (isHistory(row)) this.rows.push(row);
      else this.pendingRecovery.set(id, row);
    }
    this.rows = this.rows.slice().sort((a, b) => this.queuedAt.get(b.download.downloadId)! - this.queuedAt.get(a.download.downloadId)!);
    const live = new Map<string, EmbeddedBrowserDownloadEvent>();
    let hydrating = true;
    let waitingForSignOut = Boolean(this.clearing);
    this.unsubscribe?.();
    const stopDownloads = this.source.subscribe((payload) => {
      if (hydrating) live.set(payload.downloadId, payload);
      if (!waitingForSignOut) this.accept(payload);
    });
    const stopHls = this.source.subscribeHls(task => this.acceptHls(task));
    const stopRelease = this.source.subscribeHlsRelease(({ requestId, tabId }) => {
      const row = this.find(requestId);
      if (row?.download.tabId === tabId && row.capture?.canRetry) {
        this.put({ ...row, capture: { ...row.capture, canRetry: false } });
      }
    });
    this.unsubscribe = () => { stopDownloads(); stopHls(); stopRelease(); };
    const hydrate = () => {
      if (this.session !== session) return;
      if (waitingForSignOut) {
        waitingForSignOut = false;
        live.forEach(payload => this.accept(payload));
      }
      // Subscribe before reading both snapshots. A live update always beats an older snapshot for that ID.
      const snapshot = this.readHostSnapshots();
      this.hydratingSnapshot = snapshot;
      const hlsTabs = new Set(restored.flatMap(({ row }) =>
        row.capture?.kind === 'hls' && (row.status === 'downloading' || row.status === 'failed') && row.download.tabId
          ? [row.download.tabId] : []));
      const hlsSnapshots = Promise.allSettled(Array.from(hlsTabs, tabId => this.source.listHls(tabId)));
      void Promise.all([snapshot, hlsSnapshots]).then(([[active, pending], playlists]) => {
        hydrating = false;
        if (this.session !== session) return;
        this.hydratingSnapshot = undefined;
        for (const result of playlists) {
          if (result.status === 'fulfilled') result.value.forEach(task => this.acceptHls(task, true));
        }
        for (const result of [active, pending]) {
          if (result.status === 'fulfilled') {
            for (const payload of result.value) {
              if (!live.has(payload.downloadId)) this.accept(payload);
            }
          }
        }
        live.clear();
        if (active.status === 'fulfilled' && pending.status === 'fulfilled') this.finishMissingRecovery();
        this.publish(true);
      });
    };
    if (this.clearing) void this.clearing.then(hydrate);
    else hydrate();
    this.publish(false);
  }

  // Freeze identity before async reservations. The coordinator can be constructed
  // before login, so capture only on first use and reset on explicit sign-out.
  captureSession = () => {
    if (!this.session || (!this.sessionActive && !this.session.current())) this.session = captureUploadOwner();
    return this.session;
  };

  beginCapture(
    metadata: Pick<EmbeddedBrowserDownloadEvent, 'downloadId' | 'url' | 'fileName' | 'mimeType' | 'libraryId'> & { tabId: string },
    target?: BrowserDownloadTarget, expectedSession = this.captureSession(),
  ) {
    if (this.clearing || expectedSession !== this.session || !expectedSession.current()
      || (target && metadata.libraryId !== undefined && metadata.libraryId !== target.libraryId)
      || this.retiredIds.has(metadata.downloadId) || this.find(metadata.downloadId)) return false;
    if (!this.sessionActive) this.startSession();
    this.queuedAt.set(metadata.downloadId, this.source.now());
    this.put({
      download: { ...metadata, libraryId: metadata.libraryId ?? target?.libraryId, state: 'started', receivedBytes: 0, totalBytes: 0 },
      capture: { kind: metadata.downloadId.startsWith('hls-save-') ? 'hls' : 'file' },
      status: 'downloading', target: target && { ...target },
    });
    return true;
  }

  finishLocalCapture = (id: string) => {
    const row = this.find(id);
    if (row?.capture && !row.target && row.status === 'downloading') {
      this.put({ ...row, download: { ...row.download, state: 'completed' }, status: 'saved' });
    }
  };

  failCapture = (id: string, error?: string) => {
    const row = this.find(id);
    if (row?.capture && row.status === 'downloading') this.put({ ...row, status: 'failed', error });
  };

  cancelledCapture = (id: string) => {
    const row = this.find(id);
    // The host also reports cancellation when releasing a failed stream.
    // Only an HLS retry can still be cancelled after a recorded failure.
    if (row?.capture && (row.status === 'downloading' || (row.status === 'failed' && row.capture.kind === 'hls' && !row.download.streamReady))) {
      this.put({ ...row, capture: { ...row.capture, canRetry: false }, status: 'cancelled', error: undefined });
    }
  };

  private acceptHls(task: EmbeddedBrowserHlsTaskProjection, recovering = false) {
    const id = task.requestId;
    if (!id) return;
    const row = this.find(id) ?? this.pendingRecovery.get(id);
    if (row?.status === 'failed' && row.download.streamReady) return;
    if (row?.capture?.kind === 'hls' && row.status === 'importing' && row.download.streamReady
        && row.download.tabId === task.tabId && (row.capture.revision ?? -1) < task.revision) {
      if (!recovering && task.status !== 'error') this.put({
        ...row, capture: { ...row.capture, stage: task.stage, completedFragments: task.completedFragments,
          totalFragments: task.totalFragments, revision: task.revision },
      }, false);
      return;
    }
    if (row?.capture?.kind !== 'hls' || row.download.tabId !== task.tabId
      || (row.status !== 'downloading' && row.status !== 'failed') || (row.capture.revision ?? -1) >= task.revision) return;
    // A finished remux for a library target still needs the host's staged file and an actual import receipt.
    if (recovering && task.status === 'success' && row.target) return;
    this.pendingRecovery.delete(id);
    const status = task.status === 'error' ? 'failed' : recovering && task.status === 'success' ? 'saved' : 'downloading';
    this.put({
      ...row, status, unavailableFrom: undefined, error: task.error,
      capture: { kind: 'hls', fallback: row.capture.fallback, completedFragments: task.completedFragments, totalFragments: task.totalFragments,
        stage: task.stage, revision: task.revision, canRetry: task.status === 'error' && task.canRetry === true },
      download: { ...row.download, receivedBytes: task.bytesReceived ?? row.download.receivedBytes,
        totalBytes: task.bytesTotal ?? row.download.totalBytes },
    }, status !== 'downloading' || row.status !== status || row.capture.stage !== task.stage);
  }

  retryCapture = async (id: string) => {
    const row = this.find(id);
    if (row?.status !== 'failed' || !row.capture?.canRetry || !row.download.tabId) return false;
    this.put({ ...row, capture: { ...row.capture, canRetry: false, stage: 'preparing' }, error: undefined, status: 'downloading' });
    try {
      const result = await this.source.retryHls(row.download.tabId, { requestId: id });
      if (result.ok) this.finishLocalCapture(id);
      else if (result.cancelled) this.cancelledCapture(id);
      else this.failCapture(id, result.error);
      return result.ok;
    } catch (error) {
      this.failCapture(id, error instanceof Error ? error.message : undefined);
      return false;
    }
  };

  private finishMissingRecovery() {
    const now = this.source.now();
    const missing: BrowserDownloadItem[] = [];
    for (const row of this.pendingRecovery.values()) {
      const from = row.status;
      if (from !== 'downloading' && from !== 'pending' && from !== 'unknown' && from !== 'import-failed') continue;
      const id = row.download.downloadId;
      const deadline = row.download.expiresAt ?? (this.queuedAt.get(id) ?? now) + this.source.maxAge;
      const status = from === 'downloading' ? 'failed' : deadline <= now ? 'expired' : 'unavailable';
      missing.push({ ...row, status, unavailableFrom: from, error: missingDownloadMessage(from) });
      this.queuedAt.set(id, now);
    }
    this.pendingRecovery.clear();
    if (missing.length) {
      this.rows = [...missing, ...this.rows];
      this.trimHistory();
    }
  }

  clearTarget = (id: string) => {
    const row = this.find(id);
    if (row?.status !== 'downloading' || !row.target || row.capture) return false;
    this.put({ ...row, target: undefined });
    return true;
  };

  chooseTarget = (id: string, target: BrowserDownloadTarget) => {
    const row = this.find(id);
    const sourceLibrary = row?.download.libraryId ?? row?.target?.libraryId;
    if (sourceLibrary && sourceLibrary !== target.libraryId) return false;
    if (!row || this.expireIfNeeded(row) || !['downloading', 'pending', 'import-failed'].includes(row.status)
      || (row.capture && row.status === 'downloading')
      || !Number.isSafeInteger(target.id) || target.id <= 0
      || !Number.isSafeInteger(target.libraryId) || target.libraryId <= 0) return false;
    const next = { ...row, target: { ...target }, error: undefined };
    this.put(next);
    if (next.status !== 'downloading') void this.importToTarget(next);
    return true;
  };

  retryImport = (id: string) => {
    const row = this.find(id);
    return row?.status === 'import-failed' && row.target ? this.importToTarget(row) : Promise.resolve(false);
  };

  private async importToTarget(row: BrowserDownloadItem) {
    const streaming = row.download.streamReady === true;
    if (!row.target || (!streaming && !row.download.tempPath) || this.expireIfNeeded(row)) return false;
    const { downloadId: id } = row.download;
    const session = this.captureSession();
    this.put({ ...row, status: 'importing', uploadPercent: 0, error: undefined, errorReason: undefined });
    let cancel: (() => void) | undefined;
    let staging = false;
    try {
      session.assert();
      const batch = this.source.upload(row.download, row.target, (percent, committing) => {
        const active = this.find(id);
        if (session === this.session && active?.status === 'importing'
          && (active.uploadPercent !== percent || (committing && !active.committing))) {
          this.put({ ...active, uploadPercent: percent, committing: active.committing || committing }, false);
        }
      });
      cancel = batch.cancel;
      this.uploadCancellations.set(id, cancel);
      const outcome = await batch.result;
      const latest = this.find(id);
      if (session !== this.session || latest?.status !== 'importing') return false;
      if (streaming && outcome.stageInstead && row.capture?.kind === 'hls') {
        // Switch back before asking main to restart. Even a very small staged
        // file may be published before the invoke reply gets back to us.
        session.assert();
        this.put({ ...row, status: 'downloading', download: { ...row.download, streamReady: false },
          capture: { kind: 'hls', fallback: true, revision: latest.capture?.revision }, error: undefined, uploadPercent: undefined });
        staging = await this.source.stage(id).catch(() => false);
        if (!staging) this.failCapture(id);
        return false;
      }
      const result: BrowserDownloadItem = {
        ...row, download: latest.download, capture: latest.capture, status: outcome.status,
        nodeId: outcome.nodeId, error: outcome.error, errorReason: outcome.errorReason,
      };
      if (streaming) {
        // A consumed response cannot be re-opened as a local file. In particular
        // an ambiguous commit must never expose "retry" or "save as".
        if (outcome.status === 'unknown') {
          result.status = 'unavailable';
          result.unavailableFrom = 'unknown';
        } else if (outcome.status === 'import-failed') {
          result.status = outcome.errorReason === 'import-cancelled' ? 'cancelled' : 'failed';
        } else {
          const totalBytes = outcome.byteLength ?? row.download.totalBytes;
          result.download = { ...latest.download, state: 'completed', receivedBytes: totalBytes, totalBytes };
        }
      }
      this.put(result);
      if (result.status === 'imported') {
        if (!streaming) await this.releaseFile(row.download);
        if (session === this.session && session.current()) this.importListeners.forEach(fn => fn(result));
        return true;
      }
    } catch (error) {
      if (session === this.session && this.find(id)?.status === 'importing') {
        // A rejected transfer promise without a terminal receipt does not prove the commit failed.
        const status = streaming ? (cancel ? 'unavailable' : 'failed') : (cancel ? 'unknown' : 'import-failed');
        this.put({ ...row, status, unavailableFrom: streaming && cancel ? 'unknown' : undefined, errorReason: undefined, error: error instanceof Error ? error.message : '存入失败' });
      }
    } finally {
      if (this.uploadCancellations.get(id) === cancel) this.uploadCancellations.delete(id);
      if (streaming && !staging && this.find(id)?.status !== 'imported') await this.source.cancel(id).catch(() => false);
      if (!streaming && session !== this.session) await this.releaseFile(row.download);
    }
    return false;
  }

  saveToDesktop = async (id: string) => {
    const row = this.find(id);
    if (!row?.download.tempPath || this.expireIfNeeded(row) || !['pending', 'import-failed', 'unknown'].includes(row.status)) return false;
    const session = this.session;
    this.put({ ...row, status: 'saving', statusBeforeSave: row.status });
    try {
      const result = await this.source.save(row.download.tempPath, row.download.fileName);
      if (session !== this.session) return false;
      if (result.canceled) {
        this.put(row);
        return false;
      }
      this.put({ ...row, status: 'saved', error: undefined, errorReason: undefined });
      await this.releaseFile(row.download);
      return true;
    } catch (error) {
      if (session === this.session) {
        this.put({ ...row, errorReason: undefined, error: error instanceof Error ? error.message : '另存失败' });
      }
      return false;
    } finally {
      if (session !== this.session) await this.releaseFile(row.download);
    }
  };

  cancelDownload = async (id: string) => {
    const active = this.find(id);
    if (active?.status === 'importing' && active.download.streamReady) {
      if (active.committing) return false;
      this.uploadCancellations.get(id)?.();
      return true;
    }
    if (active?.status !== 'downloading') return false;
    try { return await this.source.cancel(id); }
    catch {
      const row = this.find(id);
      if (row?.status === 'downloading') this.put({ ...row, error: '取消失败，请重试' });
      return false;
    }
  };

  discard = async (id: string) => {
    const row = this.find(id);
    if (!row || ['saving', 'importing', 'downloading'].includes(row.status)) return false;
    this.retire(id);
    this.rows = this.rows.filter(item => item.download.downloadId !== id);
    this.queuedAt.delete(id);
    this.publish(true);
    if (row.capture?.canRetry) await this.source.cancel(id).catch(() => false);
    if (!isHistory(row)) await this.releaseFile(row.download);
    return true;
  };

  private readHostSnapshots() {
    return Promise.allSettled([this.source.active(), this.source.pending()]);
  }

  clearForAuthSession(): Promise<void> {
    if (this.clearing && !this.sessionActive) return this.clearing;
    this.session = undefined;
    this.sessionActive = false;
    const abandoned = [...this.rows, ...this.pendingRecovery.values()];
    const previous = this.hydratingSnapshot;
    this.hydratingSnapshot = undefined;
    // Capture host-owned transfers now, before allowing the next account to consume either snapshot.
    const snapshotAtSignOut = this.readHostSnapshots();
    const inDelivery = new Set(abandoned.filter(row => row.status === 'saving' || row.status === 'importing')
      .map(row => row.download.downloadId));
    for (const row of abandoned) this.retire(row.download.downloadId);
    this.rows = [];
    this.pendingRecovery.clear();
    this.queuedAt.clear();
    this.publish(true);
    for (const cancel of this.uploadCancellations.values()) cancel();
    const cleanKnown = abandoned.map(({ status, download, capture }) => {
      if (status === 'downloading' || capture?.canRetry) return this.source.cancel(download.downloadId);
      if (inDelivery.has(download.downloadId) || isHistory({ status, download })) return;
      return this.releaseFile(download);
    });
    const cleanUnseen = async () => {
      const snapshots = await Promise.all([previous, snapshotAtSignOut]);
      const staged = new Map<string, EmbeddedBrowserDownloadEvent>();
      for (const results of snapshots) {
        for (const result of results ?? []) {
          if (result.status !== 'fulfilled') continue;
          for (const download of result.value) {
            this.retire(download.downloadId);
            staged.set(download.downloadId, download);
          }
        }
      }
      // In-flight delivery owns its file until its terminal callback finishes.
      await Promise.allSettled([...staged.values()].map(download => {
        if (inDelivery.has(download.downloadId)) return;
        return download.state === 'completed' ? this.releaseFile(download) : this.source.cancel(download.downloadId);
      }));
    };
    const clearing = Promise.allSettled([...cleanKnown, cleanUnseen()]).then(() => {
      if (this.clearing === clearing) this.clearing = undefined;
    });
    this.clearing = clearing;
    return clearing;
  }

  private find(id: string) {
    return this.rows.find(row => row.download.downloadId === id);
  }

  private accept(download: EmbeddedBrowserDownloadEvent) {
    const id = download.downloadId;
    if (!id) return;
    if (!this.sessionActive || this.retiredIds.has(id)) {
      this.retire(id);
      if (download.state === 'completed') void this.releaseFile(download);
      if (download.state === 'started' || download.state === 'progress') void this.source.cancel(id).catch(() => undefined);
      return;
    }
    const current = this.find(id);
    if (download.streamReady) {
      const validSource = current?.capture?.kind === 'file' ? download.totalBytes > 0
        : current?.capture?.kind === 'hls' && download.totalBytes === 0;
      if (current?.status === 'downloading' && current.target && validSource
          && (download.libraryId === undefined || download.libraryId === current.target.libraryId)
          && download.tabId === current.download.tabId) {
        void this.importToTarget({ ...current, download });
      } else if (current?.status !== 'importing') {
        this.failCapture(id);
        void this.source.cancel(id).catch(() => false);
      }
      return;
    }
    if (current?.status === 'importing' && current.download.streamReady) {
      if (download.state === 'failed' || download.state === 'cancelled') {
        // A stalled or orphaned live offer may expire before the queue even starts init.
        this.put({ ...current, status: download.state, error: download.error, download });
        this.uploadCancellations.get(id)?.();
      } else if (download.state === 'progress') {
        this.put({ ...current, download: { ...current.download, receivedBytes: download.receivedBytes } }, false);
      }
      return;
    }
    const recovered = this.pendingRecovery.get(id);
    const known = current ?? recovered;
    // A quick local save has no staged handoff. The published file's name and size
    // supersede transfer statistics, even if the renderer already received the IPC reply.
    if (download.state === 'completed' && !download.tempPath && !known?.target
      && (known?.capture || id.startsWith('capture-save-') || id.startsWith('hls-save-'))) {
      this.pendingRecovery.delete(id);
      this.queuedAt.set(id, this.queuedAt.get(id) ?? this.source.now());
      this.put({ download, status: 'saved', capture: known?.capture ?? { kind: id.startsWith('hls-save-') ? 'hls' : 'file' } });
      return;
    }
    // A native completion can be published immediately after both host snapshots were taken.
    const missingStage = current?.status !== 'expired' ? current?.unavailableFrom : undefined;
    const completedCaptureRetry = current?.status === 'failed' && current.capture && current.target && download.state === 'completed';
    if (current?.status === 'failed' && current.capture && download.state === 'cancelled') {
      this.cancelledCapture(id);
      return;
    }
    if (current && current.status !== 'downloading' && !missingStage && !completedCaptureRetry) {
      if (download.state === 'completed' && isHistory(current)) void this.releaseFile(download);
      return;
    }
    this.pendingRecovery.delete(id);
    const previous = missingStage && current ? { ...current, status: missingStage, error: undefined } : current ?? recovered;
    this.queuedAt.set(id, this.queuedAt.get(id) ?? this.source.now());

    if (download.state === 'progress' || download.state === 'started') {
      if (current?.status === 'downloading' && (current.download.receivedBytes > download.receivedBytes
        || (current.download.receivedBytes === download.receivedBytes && current.download.totalBytes === download.totalBytes))) return;
      this.put({ download, status: 'downloading', target: previous?.target, capture: previous?.capture }, current?.status !== 'downloading');
      return;
    }
    if (download.state !== 'completed') {
      this.put({ download, status: download.state === 'cancelled' ? 'cancelled' : 'failed', target: previous?.target,
        capture: previous?.capture, error: download.error });
      return;
    }
    const status = previous?.status === 'unknown' || previous?.status === 'import-failed'
      ? previous.status : 'pending';
    const now = this.source.now();
    this.queuedAt.set(id, now);
    const completedDownload = { ...download, expiresAt: download.expiresAt ?? now + this.source.maxAge };
    const row: BrowserDownloadItem = { download: completedDownload, status, target: previous?.target, capture: previous?.capture,
      error: previous?.error, errorReason: previous?.errorReason };
    if (this.expireIfNeeded(row)) return;
    this.put(row);
    if ((previous?.status === 'downloading' || completedCaptureRetry) && row.target) void this.importToTarget(row);
  }

  private expireIfNeeded(row: BrowserDownloadItem) {
    const expiresAt = row.download.expiresAt;
    if (!expiresAt || expiresAt > this.source.now() || !['pending', 'import-failed', 'unknown'].includes(row.status)) {
      return false;
    }
    this.put({ ...row, status: 'expired', unavailableFrom: row.status === 'unknown' ? 'unknown' : 'pending',
      error: row.status === 'unknown' ? missingDownloadMessage('unknown') : undefined });
    void this.releaseFile(row.download);
    return true;
  }

  private scheduleExpiry() {
    clearTimeout(this.expiryTimer);
    const expiries = this.rows.filter(row => ['pending', 'import-failed', 'unknown'].includes(row.status))
      .map(row => row.download.expiresAt).filter((time): time is number => Boolean(time));
    if (expiries.length) {
      const delay = Math.max(0, Math.min(...expiries) - this.source.now());
      this.expiryTimer = setTimeout(() => {
        this.rows.forEach(row => this.expireIfNeeded(row));
        this.scheduleExpiry();
      }, delay);
    }
  }

  private async releaseFile(download: EmbeddedBrowserDownloadEvent) {
    await this.source.clean(download.tempPath).catch(() => false);
    await this.source.acknowledge(download.downloadId).catch(() => false);
  }

  private retire(id: string) {
    this.retiredIds.add(id);
    if (this.retiredIds.size > 2048) this.retiredIds.delete(this.retiredIds.values().next().value!);
  }

  private put(row: BrowserDownloadItem, persist = true) {
    const id = row.download.downloadId;
    const index = this.rows.findIndex(item => item.download.downloadId === id);
    if (index < 0) this.rows = [row, ...this.rows];
    else {
      this.rows = [...this.rows];
      this.rows[index] = row;
    }
    if (isHistory(row)) this.trimHistory();
    if (!persist) {
      // Upload parts and native progress can arrive faster than a person can read the counters.
      this.progressTimer ??= setTimeout(() => this.publish(false), 100);
      return;
    }
    this.publish(true);
  }

  private trimHistory() {
    const obsolete = new Set(this.rows.filter(isHistory).slice(DOWNLOAD_HISTORY_LIMIT).map(row => row.download.downloadId));
    if (!obsolete.size) return;
    this.rows = this.rows.filter(row => !obsolete.has(row.download.downloadId));
    obsolete.forEach(key => this.queuedAt.delete(key));
  }

  private publish(persist: boolean) {
    clearTimeout(this.progressTimer);
    this.progressTimer = undefined;
    if (persist) {
      this.scheduleExpiry();
      writeDownloadJournal(this.source.storage, this.owner, [...this.rows, ...this.pendingRecovery.values()], this.queuedAt);
    }
    this.listeners.forEach(fn => fn());
  }
}

export const capturedOutputWorkflowCoordinator = new CapturedOutputWorkflowCoordinator();
