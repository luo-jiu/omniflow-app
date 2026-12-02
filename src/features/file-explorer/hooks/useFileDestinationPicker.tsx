import type { MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LibraryAccessRequest } from '@/shared/library-access-lock';
import { libraryAccessApi } from '@/service/library-access.api';
import LibraryNodePickerModal, { type LibraryNodePickerSelection } from '../components/library-node-picker-modal';
import { fetchRepositories, type Library } from '../services/file.api';
import { PickerDirectoryNotFoundError, readPickerRoot, readPickerBranch, resolvePickerDirectory, type PickerDirectoryAddress } from '../components/library-node-picker-modal/model';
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

class OriginalMacUnlockRequired extends Error {}

async function ensureLibraryAccess(id: number, isCurrent: () => boolean, context?: LibraryAccessRequest['context']): Promise<boolean> {
  const access = await libraryAccessApi.status(id, context);
  if (!isCurrent()) return false;
  if (access.unlocked) return true;
  if (!access.supported || !libraryAccessApi.canVerify()) throw new OriginalMacUnlockRequired();
  const verified = await libraryAccessApi.verify(id, 'unlock', context);
  return isCurrent() && verified?.unlocked === true;
}

export function useFileDestinationPicker(libraryId: number, ownerKey: string | null, libraryTitle = '') {
  const { t } = useI18n();
  const scope = useMemo(() => ({ libraryId, ownerKey }), [libraryId, ownerKey]);
  const liveScope = useRef<typeof scope | null>(null);
  const pending = useRef<PendingPicker | null>(null);
  const serial = useRef(0);
  const [shown, setShown] = useState<PendingPicker | null>(null);
  const [target, setTarget] = useState<{ key: number; id: number } | null>(null);
  const [targetAccess, setTargetAccess] = useState<{ target: NonNullable<typeof target>; unlocked: boolean } | null>(null);
  const [catalog, setCatalog] = useState<{ key: number; libraries: Library[] } | null>(null);
  const [confirmation, setConfirmation] = useState<{ key: number; pending: boolean; messageKey?: MessageKey; segment?: string } | null>(null);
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

  const protectedTarget = !isSameLibrary && targetLibrary?.locked ? target : null;
  const observedAccess = protectedTarget && targetAccess?.target === protectedTarget ? targetAccess : null;

  useEffect(() => {
    if (!protectedTarget) return;
    let current = true;
    let relocked = false;
    const publish = (unlocked: boolean) => {
      if (current) setTargetAccess({ target: protectedTarget, unlocked });
    };
    const unsubscribe = libraryAccessApi.onRelock(ids => {
      if (ids.includes(protectedTarget.id)) {
        relocked = true;
        publish(false);
      }
    });
    void libraryAccessApi.status(protectedTarget.id, 'picker-target').then(
      access => publish(!relocked && access.unlocked),
      () => publish(false),
    );
    return () => {
      current = false;
      unsubscribe?.();
    };
  }, [protectedTarget]);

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

  async function confirmDestination(
    choice: LibraryNodePickerSelection | (PickerDirectoryAddress & { pathLabel: string }),
  ) {
    if (!ticket || pending.current !== ticket || checking.current === ticket) return;
    if ('node' in choice) {
      if (destinationDisabledReason(choice)) return;
    } else if (choice.libraryId !== targetLibraryId || isSameLibrary || (protectedTarget && !observedAccess)) return;
    const isCurrent = () => pending.current === ticket;
    checking.current = ticket;
    try {
      if (!isSameLibrary || targetLibrary?.locked) {
        setConfirmation({ key: ticket.key, pending: true });
        if (!isSameLibrary && !await ensureLibraryAccess(libraryId, isCurrent)) return;
        if (!await ensureLibraryAccess(targetLibraryId, isCurrent, isSameLibrary ? undefined : 'picker-target')) return;
      }
      let id: number;
      if ('node' in choice) {
        id = choice.node.id;
      } else {
        const root = await readPickerRoot(targetLibraryId);
        if (!isCurrent()) return;
        const resolved = await resolvePickerDirectory(root, choice.segments,
          directoryId => readPickerBranch(directoryId, targetLibraryId, 'folders', true), isCurrent);
        if (!isCurrent() || !resolved) return;
        id = resolved.target.id;
      }
      finish({ id, libraryId: targetLibraryId, pathLabel: !isSameLibrary && targetLibrary
        ? formatLibraryPath(targetLibrary.name, choice.pathLabel) : choice.pathLabel });
    } catch (error) {
      if (pending.current === ticket) {
        if (error instanceof PickerDirectoryNotFoundError) {
          setConfirmation({ key: ticket.key, pending: false, messageKey: 'files.picker.folderMissing', segment: error.segment });
        } else {
          const messageKey = error instanceof OriginalMacUnlockRequired ? 'files.picker.unlockOnOriginalMac' : 'files.picker.accessFailed';
          setConfirmation({ key: ticket.key, pending: false, messageKey });
        }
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
      title={t(isCopy ? 'files.picker.copyTitle' : 'files.picker.moveTitle', { name: ticket.request.sourceName })}
      confirmText={t(isCopy ? 'files.picker.copy' : 'files.picker.move')}
      displayMode="folders"
      pathNavigation={{
        libraries,
        onLibrarySelect: id => {
          if (checking.current === ticket || !libraries.some(item => item.id === id)) return;
          setConfirmation(null);
          setTarget({ key: ticket.key, id });
        },
        parsePath: input => parseLibraryDirectoryPath(input, targetLibraryId, libraries),
        deferTree: !isSameLibrary && targetLibrary?.locked === true && !observedAccess?.unlocked,
        checkingAccess: Boolean(protectedTarget && !observedAccess),
        confirming: currentConfirmation?.pending,
        confirmationError: currentConfirmation?.messageKey && t(currentConfirmation.messageKey, { name: currentConfirmation.segment }),
        onConfirmDeferred: address => void confirmDestination(address),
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
