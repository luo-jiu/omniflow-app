import { useCallback, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { Button, Modal, Toast } from '@douyinfe/semi-ui';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { useViewerTranslator } from '../useViewerTranslator';
import { saveLocalEditorText } from '../../services/local-preview';
import { trackLocalEdit, type LocalEditDecision } from '../../services/local-text-edits';
import type { LocalTextSaveResult } from '@/shared/local-file-preview';

interface LocalEditor {
  tabId: string;
  url: string;
  fileName?: string | null;
  active: boolean;
  editable: boolean;
  changed: boolean;
  content: MutableRefObject<string>;
  baseline: MutableRefObject<string>;
  dirty: MutableRefObject<boolean>;
  revision: MutableRefObject<number>;
  setDirty(value: boolean): void;
  reset(value: string, dirty: boolean): void;
}

// CodeMirror uses LF offsets. Restore the source separators only when writing to disk.
export function localFileBody(original: string, edited: string) {
  if (!original.includes('\r')) return edited;
  const endings = original.match(/\r\n?|\n/g) ?? [];
  const ending = endings[0] ?? '\n';
  if (endings.every(value => value === ending)) return edited.replace(/\n/g, ending);
  const before = original.split(/\r\n?|\n/);
  const after = edited.split('\n');
  let suffix = 0;
  while (suffix < Math.min(before.length, after.length) && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  return after.map((line, i) => {
    if (i === after.length - 1) return line;
    const index = i >= after.length - suffix - 1 ? i + before.length - after.length : i;
    return line + (endings[index] ?? ending);
  }).join('');
}

export function useLocalTextEdit({ tabId, url, fileName, active, editable, changed, content, baseline, dirty,
  revision, setDirty, reset }: LocalEditor) {
  const { translate, t } = useViewerTranslator();
  const { window: host } = useWorkspaceViewerInput();
  const original = useRef('');
  const visible = useRef(active);
  visible.current = active;
  const [error, setError] = useState<Exclude<LocalTextSaveResult, 'saved'>>();
  const [writing, setWriting] = useState(false);
  const [asking, setAsking] = useState(false);
  const answer = useRef<(result: LocalEditDecision) => void>();
  const saving = useRef<Promise<boolean>>();
  const mounted = useRef(true);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      answer.current?.('cancel');
    };
  }, []);

  const save = useCallback((copy = false): Promise<boolean> => {
    if (saving.current) return saving.current;
    if (!copy && (!editable || !dirty.current)) return Promise.resolve(!dirty.current);
    const snapshot = content.current;
    const body = localFileBody(original.current, snapshot);
    setWriting(true);
    const write = async () => {
      try {
        const result = await saveLocalEditorText(url, original.current, body, copy);
        if (!mounted.current || result === 'cancelled') return false;
        if (result !== 'saved') {
          if (!copy) setError(result);
          if (copy || !visible.current) Toast.error(translate(copy ? 'viewer.text.saveCopyFailed' : errors[result]));
          return false;
        }
        if (copy) {
          Toast.success(translate('viewer.text.savedCopy'));
          return !dirty.current;
        }
        original.current = body;
        baseline.current = snapshot;
        setError(undefined);
        setDirty(content.current !== snapshot);
        return !dirty.current;
      } catch {
        if (mounted.current) Toast.error(translate(copy ? 'viewer.text.saveCopyFailed' : 'viewer.text.saveFailed'));
        return false;
      } finally {
        saving.current = undefined;
        if (mounted.current) setWriting(false);
      }
    };
    saving.current = write();
    return saving.current;
  }, [url, editable, content, baseline, dirty, setDirty, translate]);

  const pending = editable && (changed || writing);
  useLayoutEffect(() => {
    if (!pending) return;
    return trackLocalEdit(tabId, {
      revision: () => revision.current,
      pending: () => mounted.current && (dirty.current || !!saving.current),
      async decide() {
        if (saving.current) await saving.current;
        if (!mounted.current) return 'cancel';
        if (!dirty.current) return 'save';
        return new Promise<LocalEditDecision>(resolve => {
          answer.current = resolve;
          setAsking(true);
        });
      },
      save,
      discard: () => {
        reset(baseline.current, false);
        setError(undefined);
      },
    });
  }, [pending, tabId, save, dirty, revision, baseline, reset]);

  function finish(result: LocalEditDecision) {
    setAsking(false);
    answer.current?.(result);
    answer.current = undefined;
  }

  const dialog = asking && <Modal centered className="text-viewer-save-as-modal"
    getPopupContainer={() => host && !host.closed ? host.document.body : document.body}
    visible title={t('viewer.text.localPrompt', { name: fileName || t('viewer.text.untitled') })}
    maskClosable={false} onCancel={() => finish('cancel')}
    footer={<>
      <Button theme="borderless" type="danger" onClick={() => finish('discard')}>{t('viewer.text.dontSave')}</Button>
      <Button onClick={() => finish('cancel')}>{t('common.cancel')}</Button>
      <Button theme="solid" onClick={() => finish('save')}>{t('viewer.action.save')}</Button>
    </>}>
    {t('viewer.text.localPromptDetail')}
  </Modal>;

  return { original, save, writing, dialog, error: error && t(errors[error]) };
}

const errors = {
  conflict: 'viewer.text.localConflict',
  readonly: 'viewer.text.localLocked',
  large: 'viewer.text.localTooLarge',
  failed: 'viewer.text.localSaveFailed',
} as const;
