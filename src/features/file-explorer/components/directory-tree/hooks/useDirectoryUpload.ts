import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { API_CONFIG } from '@/config/api';
import { requestDesktopWindowActivation } from '@/utils/windowActivation';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { uploadManager, type UploadResult, type UploadTask } from '@/utils/uploadManager.ts';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { UPLOAD_TASK_STATUS } from '@/modules/upload-center/model/upload-task.types';
import { UploadCommitUnknownError } from '@/modules/upload-center/services/upload-direct';
import { captureUploadOwner } from '@/modules/upload-center/services/upload-owner';
import { ApiResponseError } from '@/service/request/api-error';
import { localizeApiError } from '@/service/request/localize-api-error';
import { CollectorFailure } from '@/shared/chrome-collector';
import { getListFormatter, getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import {
  collectDroppedUploadCandidates,
  isSinglePathlessImageDrop,
  pickUploadFilesFromDesktop,
  pickUploadFoldersFromDesktop,
} from '@/features/file-explorer/services/desktop-upload-picker.api';
import type { UploadCandidateFile } from '@/features/file-explorer/services/desktop-upload-picker.api';
import {
  type ExternalBrowserResourceDrop,
  extractExternalBrowserResourceDrop,
  stageExternalBrowserResourceUploadCandidates,
} from '@/features/file-explorer/services/external-browser-resource-upload.api';
import { normalizeUploadRelativePath, UploadPathResolver } from '@/features/file-explorer/services/upload-path-resolver';
import { fetchProviders } from '@/features/storage-config/services/storage-config.api';
import { openUploadConfirmOverlaySession } from '@/service/overlay/overlay.api';
import type {
  OverlayStorageProvider,
  OverlayTargetNode,
  UploadConfirmResult,
} from '@/service/overlay/types';
import { resourceMonitorProbeRuntime } from '@/features/resource-monitor/services/resource-monitor-runtime';
import {
  ensureStorageProviderAvailable,
  getStorageProviderProbeStatus,
} from '@/features/resource-monitor/services/storage-provider-health';

type UploadModalTargetNode = OverlayTargetNode;

type UseDirectoryUploadArgs = {
  accountScope: string | null;
  libraryId: number;
  onUploadSuccess?: (parentNode: any, newNode: any) => void;
  resolveParentNodeForAppend: (parentId: number) => any | null;
  resolveRootParentId: () => number | null;
  resolveTargetPath: (node: any) => string;
  rootNodeId: number | null;
};

const hashString = (input: string): string => {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) - hash) + input.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
};

const buildUploadGroupId = (
  relativePath: string,
  fallbackFileName: string,
  localPath: string,
  batchSeed: string,
): string => {
  const segments = String(relativePath || fallbackFileName || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean);
  const rootSegment = segments[0] || fallbackFileName || 'file';
  const normalizedLocalPath = String(localPath || '').replace(/\\/g, '/');
  const suffix = segments.slice(1).join('/');
  const rootLocalPath = suffix && normalizedLocalPath.endsWith(`/${suffix}`)
    ? normalizedLocalPath.slice(0, normalizedLocalPath.length - suffix.length - 1)
    : normalizedLocalPath;
  return `${batchSeed}:${rootSegment}:${hashString(rootLocalPath || normalizedLocalPath || relativePath)}`;
};

const nextMicroTask = () =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });

function getRenamedUploadName({ fileName, value }: UploadResult): string | undefined {
  const node = value as { name?: unknown; ext?: unknown } | null;
  if (typeof node?.name !== 'string' || !node.name) return;
  const savedName = buildFileFullName(node.name, typeof node.ext === 'string' ? node.ext : undefined);
  return savedName !== fileName ? savedName : undefined;
}

function describePublicImageError(error: unknown): string {
  const t = getTranslator(getCurrentAppLanguage());
  if (error instanceof CollectorFailure) {
    switch (error.code) {
      case 'tooLarge': return t('upload.feedback.publicImageTooLarge');
      case 'notImage': return t('upload.feedback.publicImageFormat');
      case 'blockedSource':
      case 'invalidSource':
      case 'unavailable': return t('upload.feedback.publicImageUnavailable');
    }
  }
  return t('upload.feedback.resourcesFailed');
}

function describeUploadError(reason: unknown): string {
  const t = getTranslator(getCurrentAppLanguage());
  if (reason instanceof ApiResponseError && reason.apiDetails) {
    return localizeApiError(reason, t, t('request.error.uploadFailed'));
  }
  const message = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : '';
  const detail = message
    .replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
    .replace(/^upload session HTTP \d{3}:\s*/, '')
    .trim();
  const storageStatus = detail.match(/^分片上传失败:\s*(HTTP \d{3})/);
  if (storageStatus) return t('upload.feedback.storageFailed', { status: storageStatus[1] });
  if (detail.startsWith('读取上传文件失败:')) return t('upload.feedback.readFailed');
  return detail || t('request.error.uploadFailed');
}

async function cleanupUploadCandidateTempPaths(files: UploadCandidateFile[]) {
  const cleanupTargets = Array.from(new Set(
    files
      .map((candidate) => String(candidate.cleanupPath || '').trim())
      .filter(Boolean),
  ));
  if (!cleanupTargets.length || !window.electronAPI?.cleanupTempImportPath) {
    return;
  }
  await Promise.all(cleanupTargets.map((targetPath) => (
    window.electronAPI.cleanupTempImportPath(targetPath).catch(() => false)
  )));
}

export function useDirectoryUpload({
  accountScope,
  libraryId,
  onUploadSuccess,
  resolveParentNodeForAppend,
  resolveRootParentId,
  resolveTargetPath,
  rootNodeId,
}: UseDirectoryUploadArgs) {
  const backendScope = API_CONFIG.BASE_URL;
  const uploadScope = useMemo(
    () => ({ accountScope, backendScope, libraryId, activeSessions: new Set<() => void>() }),
    [accountScope, backendScope, libraryId],
  );
  const currentUploadScope = useRef<typeof uploadScope | null>(null);
  useLayoutEffect(() => {
    currentUploadScope.current = uploadScope;
    return () => {
      currentUploadScope.current = null;
      for (const cancel of uploadScope.activeSessions) cancel();
      uploadScope.activeSessions.clear();
    };
  }, [uploadScope]);

  const toUploadModalTargetNode = useCallback((node: any | null): UploadModalTargetNode | null => {
    if (!node) {
      const rootParentId = resolveRootParentId();
      if (rootParentId === null) return null;
      return {
        id: rootParentId,
        key: 'root',
        label: '根目录',
        libraryId,
        path: '/',
      };
    }
    const fallbackId = rootNodeId !== null ? rootNodeId : Number(node.id);
    return {
      id: Number(node.id || fallbackId),
      key: String(node.key || 'root'),
      label: String(node.label || node.data?.rawName || '根目录'),
      libraryId: Number(node.libraryId || libraryId),
      path: resolveTargetPath(node),
    };
  }, [libraryId, resolveRootParentId, resolveTargetPath, rootNodeId]);

  const startUploadInBackground = useCallback(async (
    files: UploadCandidateFile[],
    targetNode: UploadModalTargetNode,
    storageProvider: string,
    conflictPolicy: UploadTask['conflictPolicy'],
    owner: ReturnType<typeof captureUploadOwner>,
    onQueuePrepared?: () => void,
  ) => {
    const pathResolver = new UploadPathResolver({
      assertOwner: owner.assert,
      libraryId: targetNode.libraryId,
      rootParentId: targetNode.id,
      onDirectoryCreated: ({ parentId, newDirectoryNode }) => {
        if (!onUploadSuccess || !owner.current()) return;
        const parentNode = resolveParentNodeForAppend(parentId);
        if (!parentNode) return;
        onUploadSuccess(parentNode, newDirectoryNode);
      },
    });

    const CHUNK_SIZE = 120;
    const batchSeed = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const donePromises: Array<Promise<UploadResult[]>> = [];

    for (let start = 0; start < files.length; start += CHUNK_SIZE) {
      const chunk = files.slice(start, start + CHUNK_SIZE);
      const chunkTasks = await Promise.all(
        chunk.map(async (candidate) => {
          const relativePath = normalizeUploadRelativePath(candidate.relativePath || candidate.file.name);
          const parentId = await pathResolver.resolveParentId(relativePath);
          return {
            file: candidate.file,
            beforeStart: owner.assert,
            parentId,
            libraryId: targetNode.libraryId,
            relativePath,
            storageProvider,
            conflictPolicy,
            folderGroupId: buildUploadGroupId(
              relativePath,
              candidate.file.name,
              String((candidate.file as any)?.path || ''),
              batchSeed,
            ),
          };
        }),
      );

      const batch = uploadManager.createBatch(chunkTasks, {
        onSingleSuccess: (newNode) => {
          if (!owner.current()) return;
          const parentId = Number((newNode as any)?.parentId || targetNode.id);
          const parentNode = resolveParentNodeForAppend(parentId);
          if (onUploadSuccess && parentNode) {
            onUploadSuccess(parentNode, newNode);
          }
        },
      });
      donePromises.push(batch.done);
      await nextMicroTask();
    }

    onQueuePrepared?.();

    const results = (await Promise.all(donePromises)).flat();
    const succeeded = results.filter(r => r.taskStatus === UPLOAD_TASK_STATUS.SUCCESS);
    const rejected = results.filter(r => r.taskStatus === UPLOAD_TASK_STATUS.FAILED);
    const failures = rejected.filter(r => !(r.reason instanceof UploadCommitUnknownError));
    const canceledCount = results.filter(r => r.taskStatus === UPLOAD_TASK_STATUS.CANCELED).length;
    const unknownCount = rejected.length - failures.length;
    const renamedFiles = conflictPolicy === 'auto_rename'
      ? succeeded.map(getRenamedUploadName).filter((name): name is string => name !== undefined)
      : [];
    const locale = getCurrentAppLanguage();
    const t = getTranslator(locale);
    const renameNotice = renamedFiles.length ? t('upload.feedback.renamed', { count: renamedFiles.length, name: renamedFiles[0] }) : '';
    const withRenameNotice = (detail: string) => renameNotice ? t('upload.feedback.appendNotice', { detail, notice: renameNotice }) : detail;

    if (!rejected.length && !canceledCount) {
      void cleanupUploadCandidateTempPaths(files);
      Toast.success(withRenameNotice(t('upload.feedback.success', { count: succeeded.length })));
      return;
    }
    const summary = getListFormatter(locale).format([
      t('upload.feedback.succeededCount', { count: succeeded.length }),
      failures.length ? t('upload.feedback.failedCount', { count: failures.length }) : '',
      unknownCount ? t('upload.feedback.unknownCount', { count: unknownCount }) : '',
      canceledCount ? t('upload.feedback.canceledCount', { count: canceledCount }) : '',
    ].filter(Boolean));
    if (!rejected.length) {
      Toast.info(withRenameNotice(t('upload.feedback.canceledSummary', { summary })));
      return;
    }
    const firstIssue = failures[0] ?? rejected[0];
    const issue = firstIssue.reason instanceof UploadCommitUnknownError
      ? t('upload.feedback.unconfirmed', { fileName: firstIssue.fileName })
      : t('request.error.uploadItemFailed', { fileName: firstIssue.fileName, detail: describeUploadError(firstIssue.reason) });
    const feedback = {
      content: withRenameNotice(results.length > 1 ? t('upload.feedback.details', { summary, detail: issue }) : issue),
      duration: 8,
      showClose: true,
    };
    if (failures.length === results.length) {
      Toast.error(feedback);
    } else {
      Toast.warning(feedback);
    }
  }, [onUploadSuccess, resolveParentNodeForAppend]);

  const openUploadModal = useCallback(async (
    targetNode: UploadModalTargetNode,
    files: UploadCandidateFile[],
    conflictPolicy?: UploadTask['conflictPolicy'],
    owner = captureUploadOwner(),
  ) => {
    // Keep this guard across all chunks and retries. Changing the visible library
    // after confirmation is fine, but the account and backend must still match.
    const isCurrent = () => currentUploadScope.current === uploadScope
      && uploadScope.backendScope === API_CONFIG.BASE_URL && owner.current();
    if (!isCurrent()) {
      void cleanupUploadCandidateTempPaths(files);
      return;
    }
    if (!files.length) {
      Toast.warning(getTranslator(getCurrentAppLanguage())('upload.feedback.noFiles'));
      return;
    }
    const fileSummaries = files.map((candidate) => ({
      name: candidate.file.name,
      size: Number(candidate.file.size || 0),
      relativePath: candidate.relativePath || candidate.file.name,
    }));

    let providers: OverlayStorageProvider[] = [];
    let defaultProvider = '';
    try {
      const providerData = await fetchProviders();
      defaultProvider = providerData.defaultProvider || '';
      providers = (providerData.providers || []).map((provider) => ({
        alias: provider.alias,
        type: provider.type,
        endpoint: provider.endpoint,
        bucket: provider.bucket,
        label: provider.label,
        useSSL: provider.useSSL,
        healthStatus: getStorageProviderProbeStatus(
          resourceMonitorProbeRuntime.getState().snapshot,
          provider.alias,
        ),
      }));
    } catch (error) {
      runtimeLogger.warn('加载上传存储桶列表失败:', error);
    }
    if (!isCurrent()) {
      void cleanupUploadCandidateTempPaths(files);
      return;
    }

    const buildOverlayProps = () => ({
      defaultProvider,
      fileSummaries,
      providers: providers.map((provider) => ({
        ...provider,
        healthStatus: getStorageProviderProbeStatus(
          resourceMonitorProbeRuntime.getState().snapshot,
          provider.alias,
        ),
      })),
      targetNode,
    });

    let result: UploadConfirmResult;
    let stopHealthUpdates: (() => void) | null = null;
    let cancelSession: (() => void) | undefined;
    try {
      const initialProps = buildOverlayProps();
      const session = openUploadConfirmOverlaySession(initialProps, async (storageProvider) => {
        if (!isCurrent() || !providers.some(provider => provider.alias === storageProvider)) {
          return { available: false, message: '请选择可用的存储桶', reason: 'select-provider' };
        }
        const availability = await ensureStorageProviderAvailable(storageProvider, { forceRefresh: true });
        if (!isCurrent()) return { available: false, message: '上传目标已切换，请重新选择', reason: 'target-changed' };
        return availability.available
          ? { available: true }
          : { available: false, message: availability.message, reason: 'unavailable' };
      });
      cancelSession = () => {
        void session.cancel().catch(error => runtimeLogger.warn('关闭上传确认弹框失败:', error));
      };
      uploadScope.activeSessions.add(cancelSession);
      let displayedProviders = initialProps.providers;
      stopHealthUpdates = resourceMonitorProbeRuntime.subscribe(() => {
        if (!isCurrent()) return;
        const nextProps = buildOverlayProps();
        if (nextProps.providers.every((provider, index) => provider.healthStatus === displayedProviders[index].healthStatus)) return;
        displayedProviders = nextProps.providers;
        void session.updateProps(nextProps).catch((error) => {
          runtimeLogger.warn('上传确认弹框未能同步存储探活状态:', error);
        });
      });
      resourceMonitorProbeRuntime.start();
      void resourceMonitorProbeRuntime.refresh({ silent: true });
      result = await session.result;
    } catch (error) {
      runtimeLogger.error('上传确认弹框无法打开:', error);
      if (isCurrent()) Toast.error(getTranslator(getCurrentAppLanguage())('upload.feedback.dialogFailed'));
      void cleanupUploadCandidateTempPaths(files);
      return;
    } finally {
      stopHealthUpdates?.();
      if (cancelSession) uploadScope.activeSessions.delete(cancelSession);
    }

    if (!isCurrent() || result.type !== 'confirm') {
      void cleanupUploadCandidateTempPaths(files);
      return;
    }

    const preparingToastId = Toast.info({
      content: getTranslator(getCurrentAppLanguage())('upload.feedback.preparing', { count: files.length }),
      duration: 8,
      showClose: true,
    });
    let preparingToastClosed = false;
    const closePreparingToast = () => {
      if (preparingToastClosed) return;
      preparingToastClosed = true;
      Toast.close(preparingToastId);
    };

    void startUploadInBackground(files, targetNode, result.storageProvider, conflictPolicy, owner, closePreparingToast)
      .catch((error) => {
        runtimeLogger.error('上传执行失败:', error);
        Toast.error(describeUploadError(error));
        void cleanupUploadCandidateTempPaths(files);
      })
      .finally(closePreparingToast);
  }, [startUploadInBackground, uploadScope]);

  const handleExternalDropOnFolder = useCallback(async (treeNode: any, e: React.DragEvent) => {
    const files = Array.from(e.dataTransfer.files || []);
    let browserResourceDrop: ExternalBrowserResourceDrop | undefined;
    try {
      // DataTransfer strings are only readable synchronously during drop.
      if (!files.length || isSinglePathlessImageDrop(files)) {
        browserResourceDrop = extractExternalBrowserResourceDrop(e.dataTransfer);
      }
    } catch {
      Toast.error(getTranslator(getCurrentAppLanguage())('upload.feedback.dropReadFailed'));
      return;
    }
    if (browserResourceDrop && (files.length
      ? !browserResourceDrop.publicImage
      : !browserResourceDrop.sessionId && !browserResourceDrop.fallbackResources.length)) {
      Toast.warning(getTranslator(getCurrentAppLanguage())('upload.feedback.dropUnsupported'));
      return;
    }

    requestDesktopWindowActivation(true);
    const targetNode = toUploadModalTargetNode(treeNode);
    if (!targetNode) {
      return;
    }

    if (!browserResourceDrop) {
      const t = getTranslator(getCurrentAppLanguage());
      let candidates: UploadCandidateFile[];
      try {
        candidates = await collectDroppedUploadCandidates(files);
      } catch (error) {
        if (currentUploadScope.current === uploadScope) {
          runtimeLogger.warn('Failed to read dropped upload items:', error);
          Toast.error(t('upload.feedback.dropReadFailed'));
        }
        return;
      }
      if (currentUploadScope.current !== uploadScope) return;
      if (!candidates.length) {
        Toast.warning(t('upload.feedback.emptyDrop'));
        return;
      }
      void openUploadModal(targetNode, candidates);
      return;
    }

    // Cached images often finish before the toast would mount. Slower reads
    // may continue after the user dismisses this notice.
    const owner = captureUploadOwner();
    const isCurrent = () => currentUploadScope.current === uploadScope && owner.current();
    let notice: string | undefined;
    const delay = setTimeout(() => {
      notice = Toast.info({
        content: getTranslator(getCurrentAppLanguage())('upload.feedback.readingResources'),
        duration: 6,
        onClose: () => { notice = undefined; },
        showClose: true,
      });
    }, 300);
    const closeNotice = () => {
      clearTimeout(delay);
      if (notice !== undefined) Toast.close(notice);
      notice = undefined;
    };
    uploadScope.activeSessions.add(closeNotice);
    let candidates: UploadCandidateFile[];
    try {
      candidates = await stageExternalBrowserResourceUploadCandidates(browserResourceDrop, isCurrent);
    } catch (error) {
      if (isCurrent()) {
        if (browserResourceDrop.publicImage) {
          Toast.error(describePublicImageError(error));
        } else {
          const t = getTranslator(getCurrentAppLanguage());
          runtimeLogger.warn('网页资源拖拽导入失败:', error);
          Toast.error(localizeApiError(error, t, t('upload.feedback.resourcesFailed')));
        }
      }
      return;
    } finally {
      uploadScope.activeSessions.delete(closeNotice);
      closeNotice();
    }
    if (!candidates.length) {
      if (isCurrent()) {
        Toast.warning(getTranslator(getCurrentAppLanguage())('upload.feedback.noResources'));
      }
      return;
    }
    void openUploadModal(targetNode, candidates, 'auto_rename', owner);
  }, [openUploadModal, toUploadModalTargetNode, uploadScope]);

  const handlePickUploadFromDesktop = useCallback(async (mode: 'file' | 'folder', node: any | null) => {
    try {
      requestDesktopWindowActivation(true);
      const targetNode = toUploadModalTargetNode(node);
      if (!targetNode) {
        return;
      }
      const files = mode === 'file'
        ? await pickUploadFilesFromDesktop()
        : await pickUploadFoldersFromDesktop();
      if (!files.length) {
        return;
      }
      await openUploadModal(targetNode, files);
    } catch (error) {
      runtimeLogger.error(`选择${mode === 'file' ? '文件' : '文件夹'}失败:`, error);
      const t = getTranslator(getCurrentAppLanguage());
      Toast.error(localizeApiError(error, t, mode === 'file' ? t('upload.feedback.pickFileFailed') : t('upload.feedback.pickFolderFailed')));
    }
  }, [openUploadModal, toUploadModalTargetNode]);

  return {
    handleExternalDropOnFolder,
    handlePickUploadFromDesktop,
  };
}
