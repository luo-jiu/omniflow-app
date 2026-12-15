import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { ViewerContributionContext } from './viewer-contribution.context';
import { ViewerParkingContext } from './viewer-parking';
import { useContext, useCallback, useEffect, useMemo, useRef } from 'react';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { createViewerResourceKey } from './viewer-session-identity';
import {
  viewerSessionRegistry,
  viewerSessionRuntime,
} from './viewer-session-runtime';
import { viewerSessionColdStore } from './viewer-session-cold-store';
import { viewerPolicyUsesDeviceCold } from './viewer-session-policies';
import {
  ViewerSessionRestoreGate,
  type ViewerInitialRestoreSource,
} from './viewer-session-restore-gate';
import type {
  ViewerLiveInstanceKey,
  ViewerSessionAdapter,
  ViewerSessionSnapshot,
} from './viewer-session.types';
import type { FileViewerFileType } from '@/shared/file-viewer-types';

interface UseViewerSessionOptions<TPayload> {
  accountScope: string | null;
  active: boolean;
  adapter: ViewerSessionAdapter<TPayload>;
  contentRevision: string | null;
  coldRestoreReady?: boolean;
  libraryId: number | null;
  nodeId: number | null;
  reloadToken: number;
  schemaVersion: number;
  stableResourceId?: string | null;
  tabId: string;
  viewerKind: FileViewerFileType;
}

export interface ViewerSessionHandle<TPayload> {
  capture: () => ViewerSessionSnapshot<TPayload> | null;
  enabled: boolean;
  markInteracted: () => boolean;
  notifyRetentionChanged: () => boolean;
  waitForInitialRestore: () => Promise<ViewerInitialRestoreSource>;
}

export function useViewerSession<TPayload>(
  options: UseViewerSessionOptions<TPayload>,
): ViewerSessionHandle<TPayload> {
  const viewerId = useContext(ViewerContributionContext);
  const parking = useContext(ViewerParkingContext);
  const { window: inputWindow } = useWorkspaceViewerInput();
  const activeRef = useRef(options.active);
  const hasRestorableSnapshotRef = useRef(false);
  const initialRestoreGateRef = useRef<ViewerSessionRestoreGate | null>(null);
  const liveKeyRef = useRef<ViewerLiveInstanceKey | null>(null);
  activeRef.current = options.active;

  const identity = useMemo(() => {
    if (!options.accountScope || options.libraryId == null) return null;
    return createViewerResourceKey({
      accountScope: options.accountScope,
      libraryId: options.libraryId,
      nodeId: options.nodeId,
      stableResourceId: options.stableResourceId,
      viewerKind: options.viewerKind,
      viewerId,
    });
  }, [
    options.accountScope,
    options.libraryId,
    options.nodeId,
    options.stableResourceId,
    options.viewerKind,
    viewerId,
  ]);

  const capture = useCallback(() => {
    const restoreGate = initialRestoreGateRef.current;
    if (restoreGate && restoreGate.getSettledSource() === null) return null;
    const liveKey = liveKeyRef.current;
    if (!liveKey) return null;
    try {
      return viewerSessionRegistry.captureLiveInstance<TPayload>(liveKey);
    } catch (error) {
      runtimeLogger.warn('capture viewer session failed', { error });
      return null;
    }
  }, []);

  const notifyRetentionChanged = useCallback(() => {
    const liveKey = liveKeyRef.current;
    return liveKey
      ? viewerSessionRegistry.notifyLiveRetentionChanged(liveKey)
      : false;
  }, []);

  const markInteracted = useCallback(() => {
    if (!activeRef.current) return false;
    const restoreGate = initialRestoreGateRef.current;
    if (!restoreGate) return false;
    restoreGate.markInteracted();
    return true;
  }, []);

  const waitForInitialRestore = useCallback(() => (
    initialRestoreGateRef.current?.wait() ?? Promise.resolve('none' as const)
  ), []);

  useEffect(() => {
    if (!identity) return;
    const restoreGate = new ViewerSessionRestoreGate();
    hasRestorableSnapshotRef.current = false;
    initialRestoreGateRef.current = restoreGate;
    viewerSessionRuntime.prepareResource(identity, options.reloadToken);
    const liveKey = viewerSessionRuntime.createLiveInstanceKey({
      libraryId: identity.libraryId,
      tabId: options.tabId,
    });
    if (!liveKey) return;

    liveKeyRef.current = liveKey;
    const binding = parking?.bind(identity.viewerKind, options.adapter);
    const adapter = binding?.adapter ?? options.adapter;
    const unregister = viewerSessionRegistry.registerLiveInstance({
      key: liveKey,
      identity,
      schemaVersion: options.schemaVersion,
      contentRevision: options.contentRevision,
      adapter: {
        ...adapter,
        getPinReasons: () => restoreGate.getSettledSource() === null ? ['busy'] : adapter.getPinReasons(),
      },
    });
    const snapshot = viewerSessionRegistry.readSnapshot<TPayload>(identity, {
      schemaVersion: options.schemaVersion,
      contentRevision: options.contentRevision,
    });
    if (snapshot) {
      try {
        adapter.restore(snapshot.payload);
        hasRestorableSnapshotRef.current = true;
        restoreGate.settle('warm');
      } catch (error) {
        viewerSessionRegistry.invalidateSnapshot(identity, 'warm-restore-failed');
        runtimeLogger.warn('restore viewer session failed', { error });
        restoreGate.settle('none');
      }
    } else if (
      options.coldRestoreReady === false
      || !viewerPolicyUsesDeviceCold(identity.viewerKind, identity.viewerId)
    ) {
      restoreGate.settle('none');
    } else {
      void viewerSessionColdStore.readSnapshot<TPayload>(identity, {
        schemaVersion: options.schemaVersion,
        contentRevision: options.contentRevision,
      }).then((coldSnapshot) => {
        if (liveKeyRef.current !== liveKey) return;
        const hasNewerWarmSnapshot = viewerSessionRegistry.hasMatchingSnapshot(identity, {
          schemaVersion: options.schemaVersion,
          contentRevision: options.contentRevision,
        });
        if (!restoreGate.canApplyCold({
          hasNewerWarmSnapshot,
        })) {
          if (hasNewerWarmSnapshot) restoreGate.settle('warm');
          return;
        }
        if (!coldSnapshot) {
          restoreGate.settle('none');
          if (capture()) hasRestorableSnapshotRef.current = true;
          return;
        }
        try {
          viewerSessionRegistry.writeSnapshot(coldSnapshot, {
            diagnosticType: 'restored',
          });
          adapter.restore(coldSnapshot.payload);
          hasRestorableSnapshotRef.current = true;
          restoreGate.settle('cold');
        } catch (error) {
          viewerSessionRegistry.invalidateSnapshot(identity, 'cold-restore-failed');
          runtimeLogger.warn('restore viewer session from Cold Store failed', { error });
          restoreGate.settle('none');
          if (capture()) hasRestorableSnapshotRef.current = true;
        }
      }).catch((error) => {
        if (liveKeyRef.current !== liveKey) return;
        runtimeLogger.warn('read viewer session from Cold Store failed', { error });
        restoreGate.settle('none');
        if (capture()) hasRestorableSnapshotRef.current = true;
      });
    }

    if (restoreGate.getSettledSource() === null) {
      void restoreGate.wait().then(() => {
        if (liveKeyRef.current === liveKey) viewerSessionRegistry.notifyLiveRetentionChanged(liveKey);
      });
    }
    return () => {
      const shouldCaptureOnCleanup = restoreGate.getSettledSource() !== null;
      restoreGate.dispose();
      try {
        if (shouldCaptureOnCleanup) {
          viewerSessionRegistry.captureLiveInstance(liveKey);
        }
      } catch (error) {
        runtimeLogger.warn('capture viewer session during cleanup failed', { error });
      } finally {
        binding?.release();
        unregister();
        if (liveKeyRef.current === liveKey) {
          liveKeyRef.current = null;
        }
        if (initialRestoreGateRef.current === restoreGate) {
          initialRestoreGateRef.current = null;
        }
      }
    };
  }, [
    capture,
    identity,
    parking,
    options.adapter,
    options.coldRestoreReady,
    options.contentRevision,
    options.reloadToken,
    options.schemaVersion,
    options.tabId,
  ]);

  // Moving an open viewer rebinds its input without reopening its restore gate.
  useEffect(() => {
    if (!inputWindow || !identity || !options.active) return;
    const interacted = (event: Event) => {
      const target = event.target as Element | null;
      const root = target?.closest?.('[data-viewer-interaction-root]');
      if (!root) return;
      const slot = root.closest<HTMLElement>('[data-workspace-content-slot]');
      if (!slot || slot.dataset.workspaceContentSlot === options.tabId) markInteracted();
    };
    const kinds = ['keydown', 'pointerdown', 'touchstart', 'wheel'] as const;
    for (const kind of kinds) inputWindow.addEventListener(kind, interacted, true);
    return () => {
      for (const kind of kinds) inputWindow.removeEventListener(kind, interacted, true);
    };
  }, [identity, inputWindow, markInteracted, options.active, options.tabId]);

  useEffect(() => {
    if (!identity || hasRestorableSnapshotRef.current) return;
    const restoreGate = initialRestoreGateRef.current;
    if (!restoreGate || restoreGate.getSettledSource() === null) return;
    if (viewerSessionRegistry.hasMatchingSnapshot(identity, {
      schemaVersion: options.schemaVersion,
      contentRevision: options.contentRevision,
    })) {
      hasRestorableSnapshotRef.current = true;
      return;
    }
    if (capture()) {
      hasRestorableSnapshotRef.current = true;
    }
  });

  useEffect(() => {
    if (!liveKeyRef.current) return;
    try {
      if (options.active) {
        options.adapter.resume();
      } else {
        capture();
        options.adapter.suspend();
      }
    } catch (error) {
      runtimeLogger.warn('change viewer session activity failed', { error });
    }
  }, [capture, options.active, options.adapter]);

  return {
    capture,
    enabled: identity != null,
    markInteracted,
    notifyRetentionChanged,
    waitForInitialRestore,
  };
}
