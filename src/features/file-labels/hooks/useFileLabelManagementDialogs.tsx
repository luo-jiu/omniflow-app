import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Toast } from '@douyinfe/semi-ui';
import { API_CONFIG } from '@/config/api';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { openOverlaySession } from '@/service/overlay/overlay.api';
import { ApiResponseError } from '@/service/request/api-error';
import { getApiFailureMessageKey, localizeApiError } from '@/service/request/localize-api-error';
import { getTranslator, type MessageKey } from '@/shared/i18n';
import { auth } from '@/utils/auth';
import {
  FILE_LABEL_NAME_LIMIT,
  FileLabelManagementDialog,
  type FileLabelManagementResult,
  type FileLabelManagementView,
} from '../components/FileLabelManagementDialog';

type Options = {
  scopeKey: string;
  libraryTitle?: string;
  onRename: (tag: TagItem, name: string, color?: string) => Promise<void>;
  onDelete: (tag: TagItem) => Promise<void>;
};

type Operation = { cancelPresentation?: () => void };
type Fallback = {
  key: number;
  scopeKey: string;
  view: FileLabelManagementView;
  resolve: (result: FileLabelManagementResult) => void;
};

function summarizeError(error: unknown, fallback: MessageKey) {
  return error instanceof ApiResponseError
    ? { key: getApiFailureMessageKey(error) ?? fallback, requestId: error.apiDetails?.requestId }
    : { key: fallback };
}

export function useFileLabelManagementDialogs({ scopeKey, libraryTitle, onRename, onDelete }: Options) {
  const [fallback, setFallback] = useState<Fallback | null>(null);
  const active = useRef<Operation | null>(null);
  const nextFallbackKey = useRef(0);
  const callbacks = useRef({ onRename, onDelete });
  useLayoutEffect(() => { callbacks.current = { onRename, onDelete }; }, [onRename, onDelete]);

  useLayoutEffect(() => () => {
    const operation = active.current;
    active.current = null;
    operation?.cancelPresentation?.();
  }, [scopeKey]);

  const present = useCallback((operation: Operation, view: FileLabelManagementView): Promise<FileLabelManagementResult> => {
    if (window.electronOverlay) {
      const session = openOverlaySession('file-label-management', view);
      operation.cancelPresentation = () => { void session.cancel().catch(() => false); };
      return session.result.finally(() => { operation.cancelPresentation = undefined; });
    }

    return new Promise(resolve => {
      const key = nextFallbackKey.current++;
      const finish = (result: FileLabelManagementResult) => {
        operation.cancelPresentation = undefined;
        setFallback(previous => previous?.key === key ? null : previous);
        resolve(result);
      };
      operation.cancelPresentation = () => finish({ type: 'cancel' });
      setFallback({ key, scopeKey, view, resolve: finish });
    });
  }, [scopeKey]);

  const open = useCallback(async (mode: FileLabelManagementView['mode'], tag: TagItem) => {
    if (active.current || tag.usage !== 'file_label' || (mode !== 'properties' && (tag.presetKey || tag.id <= 0 || tag.legacy || tag.deleted))) return;
    const operation: Operation = {};
    active.current = operation;
    const token = auth.getToken();
    const username = auth.getUsername();
    const backend = API_CONFIG.BASE_URL;
    const isCurrent = () => active.current === operation && backend === API_CONFIG.BASE_URL
      && token === auth.getToken() && username === auth.getUsername();
    let view: FileLabelManagementView = mode === 'properties' ? {
      mode,
      name: tag.name,
      color: tag.color,
      presetKey: tag.presetKey,
      library: libraryTitle ?? (tag.libraryId == null ? undefined : String(tag.libraryId)),
      createdAt: tag.createdAt,
      updatedAt: tag.updatedAt,
    } : mode === 'rename' ? { mode, name: tag.name, color: tag.color } : { mode, name: tag.name };

    try {
      while (isCurrent()) {
        const result = await present(operation, view);
        if (!isCurrent() || result?.type !== view.mode) return;
        if (view.mode === 'rename' && result.type === 'rename') {
          if (typeof result.name !== 'string') return;
          const name = result.name.trim();
          const color = result.color ?? tag.color;
          if (!name || (name === tag.name && color === tag.color) || Array.from(name).length > FILE_LABEL_NAME_LIMIT
            || (color !== tag.color && (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)))) return;
          try {
            await callbacks.current.onRename(tag, name, color);
          } catch (error) {
            view = { ...view, draft: name, draftColor: color, error: summarizeError(error, 'tags.management.renameFailed') };
            continue;
          }
          if (isCurrent()) Toast.success(getTranslator(getCurrentAppLanguage())('tags.management.renamed'));
          return;
        }

        if (view.mode === 'delete' && result.type === 'delete') {
          try {
            await callbacks.current.onDelete(tag);
          } catch (error) {
            view = { ...view, error: summarizeError(error, 'tags.management.deleteFailed') };
            continue;
          }
          if (isCurrent()) Toast.success(getTranslator(getCurrentAppLanguage())('tags.management.deleted'));
          return;
        }
      }
    } catch (error) {
      if (isCurrent()) {
        const t = getTranslator(getCurrentAppLanguage());
        Toast.error(localizeApiError(error, t, t('tags.management.openFailed')));
      }
    } finally {
      if (active.current === operation) active.current = null;
    }
  }, [libraryTitle, present]);

  const renameLabel = useCallback((tag: TagItem) => open('rename', tag), [open]);
  const showLabelProperties = useCallback((tag: TagItem) => open('properties', tag), [open]);
  const confirmDeleteLabel = useCallback((tag: TagItem) => open('delete', tag), [open]);

  return {
    renameLabel,
    showLabelProperties,
    confirmDeleteLabel,
    fileLabelManagementFallback: fallback?.scopeKey === scopeKey && createPortal(<FileLabelManagementDialog
      key={fallback.key}
      props={fallback.view}
      onResolve={fallback.resolve}
      onCancel={() => fallback.resolve({ type: 'cancel' })}
    />, document.body),
  };
}
