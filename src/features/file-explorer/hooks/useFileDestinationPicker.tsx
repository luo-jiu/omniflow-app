import type { MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LibraryAccessRequest } from '@/shared/library-access-lock';
import { libraryAccessApi } from '@/service/library-access.api';
import LibraryNodePickerModal, { type LibraryNodePickerSelection } from '../components/library-node-picker-modal';
import { fetchRepositories, type Library } from '../services/file.api';
import { formatLibraryPath, parseLibraryDirectoryPath } from '../utils/library-path';

interface DestinationRequest {
  operation: 'copy' | 'move';
  currentParentId: number | null;
  sourceFolderId?: number;
  sourceName: string;
}

type Destination = { id: number; libraryId: number; pathLabel: string };
export type PickFileDestination = (request: DestinationRequest) => Promise<Destination | null>;

interface PendingPicker {
  key: number;
  scope: object;
  request: DestinationRequest;
  resolve: (result: Destination | null) => void;
}

interface PickerState {
  ticket: PendingPicker;
  targetId: number;
  phase: 'checking' | 'locked' | 'unlocking' | 'ready' | 'confirming';
  error?: MessageKey;
}

class OriginalMacUnlockRequired extends Error {}

function accessError(error: unknown): MessageKey {
  return error instanceof OriginalMacUnlockRequired ? 'files.picker.unlockOnOriginalMac' : 'files.picker.accessFailed';
}

async function ensureLibraryAccess(id: number, isCurrent: () => boolean, context?: LibraryAccessRequest['context']): Promise<boolean> {
  const access = await libraryAccessApi.status(id, context);
  if (!isCurrent()) return false;
  if (access.unlocked) return true;
  if (!access.supported || !libraryAccessApi.canVerify()) throw new OriginalMacUnlockRequired();
  const verified = await libraryAccessApi.verify(id, 'unlock', context);
  return isCurrent() && verified?.unlocked === true;
}

export function useFileDestinationPicker(
  libraryId: number, ownerKey: string | null, libraryTitle = '',
  createFolder?: (libraryId: number, parentId: number, name: string) => Promise<number>,
) {
  const { t } = useI18n();
  const scope = useMemo(() => ({ libraryId, ownerKey }), [libraryId, ownerKey]);
  const liveScope = useRef<typeof scope | null>(null);
  const pending = useRef<PickerState | null>(null);
  const serial = useRef(0);
  const [shown, setShown] = useState<PickerState | null>(null);
  const [catalog, setCatalog] = useState<{ key: number; libraries: Library[] } | null>(null);

  // 每次切库、重锁或开始验证都立即废弃旧回调，不能等下一次渲染才拦截重复提交。
  const show = useCallback((next: PickerState | null) => {
    pending.current = next;
    setShown(next);
  }, []);

  useLayoutEffect(() => {
    liveScope.current = scope;
    return () => {
      liveScope.current = null;
      pending.current?.ticket.resolve(null);
      pending.current = null;
    };
  }, [scope]);

  const pickFileDestination = useCallback<PickFileDestination>(request => {
    if (!scope.ownerKey || !Number.isSafeInteger(scope.libraryId) || scope.libraryId <= 0 || liveScope.current !== scope) {
      return Promise.resolve(null);
    }
    return new Promise(resolve => {
      pending.current?.ticket.resolve(null);
      const ticket = { key: ++serial.current, scope, request, resolve };
      show({ ticket, targetId: libraryId, phase: 'ready' });
    });
  }, [scope, libraryId, show]);

  const picker = shown?.ticket.scope === scope ? shown : null;
  const ticket = picker?.ticket;
  const targetLibraryId = picker?.targetId ?? libraryId;
  const listedLibraries = catalog && catalog.key === ticket?.key ? catalog.libraries : [];
  const libraries = listedLibraries.map(item => ({ id: item.id, name: item.name, locked: item.accessLocked }));
  if (!libraries.some(item => item.id === libraryId)) {
    libraries.unshift({ id: libraryId, name: libraryTitle, locked: undefined });
  }
  const targetLibrary = libraries.find(item => item.id === targetLibraryId);
  const isSameLibrary = targetLibraryId === libraryId;

  const deferTree = picker?.phase === 'checking' || picker?.phase === 'locked' || picker?.phase === 'unlocking';
  const confirming = picker?.phase === 'unlocking' || picker?.phase === 'confirming';

  // 打开选择器后仓库也可能刚加锁。切走再切回时不能沿用列表里的旧标记。
  const markLocked = useCallback((ids: readonly number[]) => {
    setCatalog(previous => {
      if (!previous || previous.key !== ticket?.key) return previous;
      const libraries = previous.libraries.map(item => ids.includes(item.id) ? { ...item, accessLocked: true } : item);
      return { ...previous, libraries };
    });
  }, [ticket]);

  useLayoutEffect(() => {
    if (!ticket) return;
    return libraryAccessApi.onRelock(ids => {
      const current = pending.current;
      if (current?.ticket !== ticket) return;
      if (ids.includes(libraryId)) {
        show(null);
        ticket.resolve(null);
      } else {
        markLocked(ids);
        if (ids.includes(current.targetId)) show({ ticket, targetId: current.targetId, phase: 'locked' });
      }
    });
  }, [ticket, libraryId, show, markLocked]);

  useEffect(() => {
    if (picker?.phase !== 'checking') return;
    void libraryAccessApi.status(picker.targetId, 'picker-target').then(
      access => {
        if (pending.current === picker) show({ ...picker, phase: access?.unlocked === true ? 'ready' : 'locked' });
      },
      () => {
        if (pending.current === picker) show({ ...picker, phase: 'locked', error: 'files.picker.accessFailed' });
      },
    );
  }, [picker, show]);

  useEffect(() => {
    if (!ticket) return;
    let current = true;
    void (async () => {
      let cursor: number | undefined;
      try {
        while (current) {
          const items = await fetchRepositories(cursor, 50);
          if (!current) return;
          setCatalog(previous => {
            const existing = previous?.key === ticket.key ? previous.libraries : [];
            const loaded = new Map(existing.map(item => [item.id, item]));
            for (const item of items) {
              if (Number.isSafeInteger(item.id) && item.id > 0 && !loaded.has(item.id)) loaded.set(item.id, item);
            }
            return { key: ticket.key, libraries: [...loaded.values()] };
          });
          const next = items.at(-1)?.id;
          if (items.length < 50 || !next || next === cursor) return;
          cursor = next;
        }
      } catch {
        // The active library can still be used if the list request is unavailable.
      }
    })();
    return () => { current = false; };
  }, [ticket]);

  function finish(result: Destination | null) {
    if (!ticket || pending.current?.ticket !== ticket) return;
    show(null);
    ticket.resolve(result);
  }

  function destinationDisabledReason({ node, breadcrumb }: LibraryNodePickerSelection): MessageKey | undefined {
    if (!ticket || node.libraryId !== targetLibraryId || node.type !== 'dir') return 'files.picker.destinationRequired';
    if (!isSameLibrary) return;
    const { operation, currentParentId, sourceFolderId } = ticket.request;
    if (sourceFolderId !== undefined && breadcrumb.some(crumb => crumb.id === sourceFolderId)) {
      return 'files.picker.sourceFolder';
    }
    const isCurrentParent = currentParentId ? node.id === currentParentId : breadcrumb.length === 1;
    return operation === 'move' && isCurrentParent ? 'files.picker.alreadyAtDestination' : undefined;
  }

  const isCopy = ticket?.request.operation === 'copy';

  async function unlockTarget() {
    if (picker?.phase !== 'locked' || pending.current !== picker || isSameLibrary) return;
    const attempt: PickerState = { ...picker, phase: 'unlocking', error: undefined };
    show(attempt);
    const isCurrent = () => pending.current === attempt;
    try {
      const unlocked = await ensureLibraryAccess(targetLibraryId, isCurrent, 'picker-target');
      if (isCurrent()) show({ ...attempt, phase: unlocked ? 'ready' : 'locked' });
    } catch (error) {
      if (isCurrent()) show({ ...attempt, phase: 'locked', error: accessError(error) });
    }
  }

  async function confirmDestination(choice: LibraryNodePickerSelection) {
    if (picker?.phase !== 'ready' || pending.current !== picker || destinationDisabledReason(choice)) return;
    if (!isSameLibrary || targetLibrary?.locked) {
      const attempt: PickerState = { ...picker, phase: 'confirming', error: undefined };
      show(attempt);
      const isCurrent = () => pending.current === attempt;
      let checkingTarget = false;
      try {
        const sourceReady = await ensureLibraryAccess(libraryId, isCurrent);
        if (!isCurrent()) return;
        if (!sourceReady) {
          show({ ...attempt, phase: 'ready' });
          return;
        }
        if (!isSameLibrary) {
          checkingTarget = true;
          const access = await libraryAccessApi.status(targetLibraryId, 'picker-target');
          if (!isCurrent()) return;
          // 目标重新上锁后必须重新选定并确认，不能把一次解锁当作提交。
          if (!access.unlocked) {
            markLocked([targetLibraryId]);
            show({ ...attempt, phase: 'locked' });
            return;
          }
        }
      } catch (error) {
        if (isCurrent()) show({ ...attempt, phase: checkingTarget ? 'locked' : 'ready', error: accessError(error) });
        return;
      }
    }
    finish({ id: choice.node.id, libraryId: targetLibraryId, pathLabel: !isSameLibrary && targetLibrary
      ? formatLibraryPath(targetLibrary.name, choice.pathLabel) : choice.pathLabel });
  }

  const destinationPicker = picker && ticket && (
    <LibraryNodePickerModal
      key={ticket.key}
      libraryId={targetLibraryId}
      visible
      title={t(isCopy ? 'files.picker.copyTitle' : 'files.picker.moveTitle', { name: ticket.request.sourceName })}
      confirmText={t(isCopy ? 'files.picker.copy' : 'files.picker.move')}
      displayMode="folders"
      pathNavigation={{
        libraries,
        onLibrarySelect: id => {
          const selected = libraries.find(item => item.id === id);
          if (pending.current !== picker || confirming || !selected || id === targetLibraryId) return;
          show({ ticket, targetId: id, phase: id !== libraryId && selected.locked ? 'checking' : 'ready' });
        },
        parsePath: input => parseLibraryDirectoryPath(input, targetLibraryId, libraries),
        deferTree,
        checkingAccess: picker.phase === 'checking',
        confirming,
        confirmationError: picker.error && t(picker.error),
        onUnlock: () => void unlockTarget(),
        onCreateFolder: createFolder && (async (parentId, name) => {
          if (picker.phase !== 'ready' || pending.current !== picker) throw new Error(t('files.picker.accessFailed'));
          const id = await createFolder(targetLibraryId, parentId, name);
          if (pending.current !== picker) throw new Error(t('files.picker.accessFailed'));
          return id;
        }),
      }}
      initialNodeId={isSameLibrary ? ticket.request.currentParentId : null}
      unavailableSubtreeId={isSameLibrary ? ticket.request.sourceFolderId : undefined}
      selectionDisabledReason={destinationDisabledReason}
      onCancel={() => finish(null)}
      onConfirm={selection => void confirmDestination(selection)}
    />
  );
  return { destinationPicker, pickFileDestination };
}
