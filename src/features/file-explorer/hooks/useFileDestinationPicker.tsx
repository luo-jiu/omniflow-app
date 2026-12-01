import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { libraryAccessApi } from '@/service/library-access.api';
import LibraryNodePickerModal, { type LibraryNodePickerSelection } from '../components/library-node-picker-modal';
import { fetchRepositories, type Library } from '../services/file.api';
import { parseLibraryDirectoryPath } from '../utils/library-path';

interface DestinationRequest {
  operation: 'copy' | 'move';
  currentParentId: number | null;
  sourceFolderId?: number;
  sourceName: string;
}

type Destination = { id: number; pathLabel: string };
export type PickFileDestination = (request: DestinationRequest) => Promise<Destination | null>;

interface PendingPicker {
  key: number;
  scope: object;
  request: DestinationRequest;
  resolve: (result: Destination | null) => void;
}

export function useFileDestinationPicker(libraryId: number, ownerKey: string | null, libraryTitle = '') {
  const scope = useMemo(() => ({ libraryId, ownerKey }), [libraryId, ownerKey]);
  const liveScope = useRef<typeof scope | null>(null);
  const pending = useRef<PendingPicker | null>(null);
  const serial = useRef(0);
  const [shown, setShown] = useState<PendingPicker | null>(null);
  const [target, setTarget] = useState<{ key: number; id: number } | null>(null);
  const [catalog, setCatalog] = useState<{ key: number; libraries: Library[] } | null>(null);
  const [confirmation, setConfirmation] = useState<{ key: number; pending: boolean; message?: string } | null>(null);
  const checking = useRef<PendingPicker | null>(null);

  useLayoutEffect(() => {
    liveScope.current = scope;
    return () => {
      liveScope.current = null;
      pending.current?.resolve(null);
      pending.current = null;
    };
  }, [scope]);

  const pickFileDestination = useCallback<PickFileDestination>(request => {
    if (!scope.ownerKey || !Number.isSafeInteger(scope.libraryId) || scope.libraryId <= 0 || liveScope.current !== scope) {
      return Promise.resolve(null);
    }
    return new Promise(resolve => {
      pending.current?.resolve(null);
      const ticket = { key: ++serial.current, scope, request, resolve };
      pending.current = ticket;
      setShown(ticket);
    });
  }, [scope]);

  const ticket = shown?.scope === scope ? shown : null;
  const targetLibraryId = ticket && target?.key === ticket.key ? target.id : libraryId;
  const listedLibraries = catalog && catalog.key === ticket?.key ? catalog.libraries : [];
  const libraries = listedLibraries.map(item => ({ id: item.id, name: item.name, locked: item.accessLocked }));
  if (!libraries.some(item => item.id === libraryId)) {
    libraries.unshift({ id: libraryId, name: libraryTitle, locked: undefined });
  }
  const targetLibrary = libraries.find(item => item.id === targetLibraryId);
  const isSameLibrary = targetLibraryId === libraryId;

  useEffect(() => {
    if (!ticket) return;
    let current = true;
    void (async () => {
      const loaded = new Map<number, Library>();
      let cursor: number | undefined;
      try {
        while (current) {
          const items = await fetchRepositories(cursor, 50);
          if (!current) return;
          for (const item of items) {
            if (Number.isSafeInteger(item.id) && item.id > 0) loaded.set(item.id, item);
          }
          setCatalog({ key: ticket.key, libraries: [...loaded.values()] });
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
    if (!ticket || pending.current !== ticket) return;
    pending.current = null;
    setShown(null);
    ticket.resolve(result);
  }

  function destinationDisabledReason({ node, breadcrumb }: LibraryNodePickerSelection) {
    if (!ticket || node.libraryId !== targetLibraryId || node.type !== 'dir') return '请选择目标仓库中的目录';
    if (!isSameLibrary) return;
    const { operation, currentParentId, sourceFolderId } = ticket.request;
    if (sourceFolderId !== undefined && breadcrumb.some(crumb => crumb.id === sourceFolderId)) {
      return '请选择源文件夹以外的目录';
    }
    const isCurrentParent = currentParentId ? node.id === currentParentId : breadcrumb.length === 1;
    return operation === 'move' && isCurrentParent ? '已在该目录中' : undefined;
  }

  const verb = ticket?.request.operation === 'copy' ? '复制' : '移动';

  async function confirmDestination(selection?: LibraryNodePickerSelection) {
    if (!ticket || pending.current !== ticket || checking.current === ticket) return;
    if (selection && destinationDisabledReason(selection)) return;
    if (isSameLibrary && !selection) return;
    checking.current = ticket;
    try {
      if (!isSameLibrary || targetLibrary?.locked) {
        setConfirmation({ key: ticket.key, pending: true });
        const access = await libraryAccessApi.status(targetLibraryId);
        if (pending.current !== ticket) return;
        if (!isSameLibrary) {
          setConfirmation({
            key: ticket.key,
            pending: false,
            message: access.unlocked ? `跨仓库${verb}暂未开放` : `目标仓库需要解锁。跨仓库${verb}暂未开放`,
          });
          return;
        }
        if (!access.unlocked) {
          if (!access.supported || !libraryAccessApi.canVerify()) throw new Error('请在设置此仓库锁的 Mac 上解锁');
          const verified = await libraryAccessApi.verify(libraryId, 'unlock');
          if (pending.current !== ticket || !verified?.unlocked) return;
        }
      }
      if (selection) finish({ id: selection.node.id, pathLabel: selection.pathLabel });
    } catch (error) {
      if (pending.current === ticket) {
        setConfirmation({ key: ticket.key, pending: false, message: error instanceof Error ? error.message : '无法确认仓库访问状态' });
      }
    } finally {
      if (checking.current === ticket) checking.current = null;
      setConfirmation(current => current?.key === ticket.key && current.pending ? null : current);
    }
  }

  const currentConfirmation = confirmation?.key === ticket?.key ? confirmation : null;
  const destinationPicker = ticket && (
    <LibraryNodePickerModal
      key={ticket.key}
      libraryId={targetLibraryId}
      visible
      title={`将「${ticket.request.sourceName}」${verb}到…`}
      confirmText={verb}
      displayMode="folders"
      pathNavigation={{
        libraries,
        onLibrarySelect: id => {
          if (checking.current === ticket || !libraries.some(item => item.id === id)) return;
          setConfirmation(null);
          setTarget({ key: ticket.key, id });
        },
        parsePath: input => parseLibraryDirectoryPath(input, targetLibraryId, libraries),
        deferTree: !isSameLibrary && targetLibrary?.locked === true,
        confirming: currentConfirmation?.pending,
        confirmationError: currentConfirmation?.message,
        onConfirmDeferred: () => void confirmDestination(),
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
