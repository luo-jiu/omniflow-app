import { useCallback, useLayoutEffect, useRef } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { API_CONFIG } from '@/config/api';
import { createUserViewerAccountScope } from '@/features/file-viewer/session/viewer-session-identity';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { captureUploadOwner } from '@/modules/upload-center/services/upload-owner';
import { getTranslator } from '@/shared/i18n';
import { openOverlaySession } from '@/service/overlay/overlay.api';
import type { CreateFileOverlayProps, CreateFileResult, OverlayStorageProvider } from '@/service/overlay/types';
import { ApiResponseError } from '@/service/request/api-error';
import { getApiFailureMessageKey } from '@/service/request/localize-api-error';
import { fetchProviders } from '@/features/storage-config/services/storage-config.api';
import { resourceMonitorProbeRuntime } from '@/features/resource-monitor/services/resource-monitor-runtime';
import {
  ensureStorageProviderAvailable,
  findStorageProviderProbe,
  getStorageProviderProbeStatus,
  isStorageProviderProbeFresh,
} from '@/features/resource-monitor/services/storage-provider-health';
import { auth } from '@/utils/auth';
import { splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import {
  createEmptyFile,
  EmptyFileChangedError,
  type EmptyFileRequest,
  EmptyFileResultUnknownError,
  lookupEmptyFile,
  newEmptyFileOperationId,
} from '../services/empty-file.api';

type CreateFileScope = { libraryId: number; busy: boolean; cancel?: () => void };
type SubmittedFile = { request: EmptyFileRequest; state?: 'unknown' | 'committed' };

export function useCreateFileOverlay({ libraryId, accountScope }: {
  libraryId: number;
  accountScope: string | null;
}) {
  const backend = API_CONFIG.BASE_URL;
  const scopeRef = useRef<CreateFileScope | null>(null);

  useLayoutEffect(() => {
    const scope: CreateFileScope = { libraryId, busy: false };
    scopeRef.current = scope;
    return () => {
      scopeRef.current = null;
      scope.cancel?.();
    };
  }, [accountScope, backend, libraryId]);

  return useCallback(async (parentId: number) => {
    const scope = scopeRef.current;
    if (!scope || scope.busy || scope.libraryId !== libraryId || backend !== API_CONFIG.BASE_URL) return null;
    if (!Number.isSafeInteger(parentId) || parentId <= 0) {
      Toast.warning(getTranslator(getCurrentAppLanguage())('files.feedback.rootPending'));
      return null;
    }
    const owner = captureUploadOwner();
    const isCurrent = () => scopeRef.current === scope && owner.current()
      && accountScope === createUserViewerAccountScope(Number(auth.getUserInfo()?.id));
    if (!accountScope || !auth.getToken() || !isCurrent()) return null;
    scope.busy = true;
    // One invocation owns the account, server, library and parent. Retain earlier submissions
    // if the user edits the draft and then restores its original name and bucket.
    const submissions = new Map<string, SubmittedFile>();
    let submission: SubmittedFile | undefined;
    let initialName = '';
    let initialStorageProvider = '';
    let attemptError: CreateFileOverlayProps['error'];

    try {
      while (isCurrent()) {
        let providers: OverlayStorageProvider[] = [];
        let defaultProvider = '';
        let providerLoading = true;
        let loadError: CreateFileOverlayProps['error'];
        let active = true;
        const buildProps = (): CreateFileOverlayProps => ({
          initialName,
          initialStorageProvider,
          canCheckResult: Boolean(submission?.state),
          defaultProvider,
          providerLoading,
          error: attemptError?.key === 'files.create.resultUnknown' || attemptError?.key === 'files.create.changed'
            ? attemptError : loadError ?? attemptError,
          providers: providers.map(provider => ({
            ...provider,
            healthStatus: getStorageProviderProbeStatus(resourceMonitorProbeRuntime.getState().snapshot, provider.alias),
          })),
        });
        const session = openOverlaySession('create-file', buildProps());
        const updateProps = () => {
          if (!active || !isCurrent()) return;
          void session.updateProps(buildProps()).catch(error => {
            runtimeLogger.warn('新建文件弹框未能同步存储状态:', error);
          });
        };
        const unsubscribe = resourceMonitorProbeRuntime.subscribe(updateProps);
        const stopUpdates = () => {
          if (!active) return;
          active = false;
          unsubscribe();
        };
        const cancelSession = () => {
          stopUpdates();
          void session.cancel().catch(error => {
            runtimeLogger.warn('新建文件弹框未能随资料库退出关闭:', error);
          });
        };
        scope.cancel = cancelSession;
        let result: CreateFileResult;
        try {
          resourceMonitorProbeRuntime.start();
          void fetchProviders().then(data => {
            if (!active || !isCurrent()) return;
            defaultProvider = data.defaultProvider || '';
            providers = (data.providers || []).map(provider => ({
              alias: provider.alias,
              type: provider.type,
              endpoint: provider.endpoint,
              bucket: provider.bucket,
              label: provider.label,
              useSSL: provider.useSSL,
            }));
            providerLoading = false;
            if (!providers.length) loadError = { key: 'files.create.noBuckets' };
            updateProps();
            const snapshot = resourceMonitorProbeRuntime.getState().snapshot;
            if (providers.some(provider => !isStorageProviderProbeFresh(findStorageProviderProbe(snapshot, provider.alias)))) {
              void resourceMonitorProbeRuntime.refresh({ silent: true }).catch(error => {
                runtimeLogger.warn('新建文件存储探活失败:', error);
              });
            }
          }, error => {
            if (!active || !isCurrent()) return;
            runtimeLogger.warn('加载新建文件的存储桶失败:', error);
            providerLoading = false;
            loadError = { key: 'files.create.loadBucketsFailed' };
            updateProps();
          });
          result = await session.result;
        } finally {
          stopUpdates();
          scope.cancel = undefined;
        }
        if (!isCurrent() || result.type !== 'confirm') return null;
        // A confirmation from an unavailable bucket can only inspect the submitted request.
        if (result.checkOnly) {
          if (!submission?.state) return null;
        } else {
          initialName = result.name;
          initialStorageProvider = result.storageProvider;
        }

        submission = undefined;
        try {
          const nextName = splitFileBaseNameAndExt(initialName.trim());
          if (!nextName.name) {
            attemptError = { key: 'files.feedback.nameRequired' };
            continue;
          }
          const key = JSON.stringify([nextName.name, nextName.ext, initialStorageProvider]);
          submission = submissions.get(key);
          let newNode = submission ? await lookupEmptyFile(submission.request, isCurrent) : null;
          if (!isCurrent()) return null;
          if (newNode === null) {
            if (submission?.state === 'committed') throw new EmptyFileChangedError();
            if (result.checkOnly) continue;
            if (providerLoading || !providers.some(provider => provider.alias === initialStorageProvider)) {
              attemptError = { key: 'files.create.chooseAvailableBucket' };
              continue;
            }
            const availability = await ensureStorageProviderAvailable(initialStorageProvider);
            if (!isCurrent()) return null;
            if (!availability.available) {
              attemptError = {
                key: availability.status === 'error' ? 'files.create.bucketConnectionFailed' : 'files.create.bucketUnverified',
                values: { bucket: initialStorageProvider },
              };
              continue;
            }
            if (!submission) {
              submission = {
                request: { clientOperationId: newEmptyFileOperationId(), ...nextName, parentId, libraryId, storageProvider: initialStorageProvider },
              };
              submissions.set(key, submission);
            }
            submission.state = undefined;
            newNode = await createEmptyFile(submission.request, isCurrent);
            if (!isCurrent()) return null;
          }
          Toast.success(getTranslator(getCurrentAppLanguage())('files.create.succeeded'));
          return newNode;
        } catch (error) {
          if (!isCurrent()) return null;
          runtimeLogger.error('创建文件失败:', error);
          if (error instanceof EmptyFileChangedError || error instanceof EmptyFileResultUnknownError) {
            const committed = error instanceof EmptyFileChangedError || submission?.state === 'committed';
            if (submission) submission.state = committed ? 'committed' : 'unknown';
            attemptError = {
              key: committed ? 'files.create.changed' : 'files.create.resultUnknown',
              requestId: error.requestId,
            };
            continue;
          }
          attemptError = error instanceof ApiResponseError
            ? { key: getApiFailureMessageKey(error) ?? 'files.create.failed', requestId: error.apiDetails?.requestId }
            : { key: 'files.create.failed' };
        }
      }
    } catch (error) {
      runtimeLogger.error('新建文件弹框无法打开:', error);
      if (isCurrent()) Toast.error(getTranslator(getCurrentAppLanguage())('files.create.dialogFailed'));
    } finally {
      scope.busy = false;
    }
    return null;
  }, [accountScope, backend, libraryId]);
}
