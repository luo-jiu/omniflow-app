import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { API_CONFIG } from '@/config/api';
import { subscribeLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';
import {
  isFileLabelDocumentPreviewSupported, loadFileLabelDocumentPreview, type FileLabelDocumentPreview,
} from '../services/file-label-document-preview';
import type { FileLabelResult } from '../services/file-label-results.api';

const MAX_REQUESTS = 3;
const MAX_VISIBLE = 48;
const MAX_CACHE = 80;
const EMPTY = new Map<number, FileLabelDocumentPreview>();

type PreviewEntry = { modified?: string; preview: FileLabelDocumentPreview | null };

function createPreviewQueue() {
  let scope: string | undefined;
  let generation = 0;
  let targets = new Map<number, FileLabelResult>();
  let snapshot = { scope, previews: EMPTY };
  const entries = new Map<number, PreviewEntry>();
  const inFlight = new Map<number, { controller: AbortController; modified?: string }>();
  const subscribers = new Set<() => void>();

  function publish() {
    const previews = new Map<number, FileLabelDocumentPreview>();
    for (const [id, entry] of entries) if (entry.preview) previews.set(id, entry.preview);
    snapshot = { scope, previews };
    subscribers.forEach(listener => listener());
  }

  function pump() {
    for (const node of targets.values()) {
      if (inFlight.size >= MAX_REQUESTS) return;
      if (inFlight.has(node.id) || entries.has(node.id)) continue;
      const job = { controller: new AbortController(), modified: node.updatedAt };
      const requestGeneration = generation;
      inFlight.set(node.id, job);
      const current = () => {
        const target = targets.get(node.id);
        return !job.controller.signal.aborted && generation === requestGeneration && !!target && target.updatedAt === node.updatedAt;
      };
      void loadFileLabelDocumentPreview(node, node.libraryId, current, job.controller.signal).catch(() => null).then(preview => {
        if (!current()) return;
        entries.set(node.id, { modified: node.updatedAt, preview });
        const removable = entries.keys();
        for (const id of removable) {
          if (entries.size <= MAX_CACHE) break;
          if (!targets.has(id)) entries.delete(id);
        }
        publish();
      }).finally(() => {
        inFlight.delete(node.id);
        pump();
      });
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      subscribers.add(listener);
      return () => { subscribers.delete(listener); };
    },
    update(nextScope: string | undefined, libraryId: number | null, nodes: readonly FileLabelResult[]) {
      const scopeChanged = scope !== nextScope;
      let changed = scopeChanged;
      if (scopeChanged) {
        generation += 1;
        scope = nextScope;
        entries.clear();
      }
      targets = new Map();
      for (const node of nodes) {
        if (targets.size >= MAX_VISIBLE) break;
        if (node.libraryId !== libraryId || !isFileLabelDocumentPreviewSupported(node)) continue;
        targets.set(node.id, node);
        const cached = entries.get(node.id);
        if (cached && cached.modified !== node.updatedAt) {
          entries.delete(node.id);
          changed = true;
        }
      }
      for (const [id, job] of inFlight) {
        const target = targets.get(id);
        if (scopeChanged || !target || target.updatedAt !== job.modified) job.controller.abort();
      }
      if (changed) publish();
      pump();
    },
    invalidate(nodeId: number) {
      inFlight.get(nodeId)?.controller.abort();
      if (entries.delete(nodeId)) publish();
      pump();
    },
  };
}

export function useFileLabelDocumentPreviews({ scopeKey, libraryId, accountScope, nodes, active, retainPreviews = false }: {
  scopeKey: string;
  libraryId: number;
  accountScope?: string | null;
  nodes: readonly FileLabelResult[];
  active: boolean;
  retainPreviews?: boolean;
}): ReadonlyMap<number, FileLabelDocumentPreview> {
  const scope = active || retainPreviews ? JSON.stringify([API_CONFIG.BASE_URL, accountScope, libraryId, scopeKey]) : undefined;
  const [queue] = useState(createPreviewQueue);
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot);
  useLayoutEffect(() => () => queue.update(undefined, null, []), [queue]);
  useLayoutEffect(() => {
    queue.update(scope, libraryId, active ? nodes : []);
  }, [active, libraryId, nodes, queue, scope]);
  useEffect(() => subscribeLibraryFileContentChanged(change => {
    if (change.accountScope === accountScope && change.libraryId === libraryId
      && change.backendScope === API_CONFIG.BASE_URL) queue.invalidate(change.nodeId);
  }), [accountScope, libraryId, queue]);
  return scope !== undefined && snapshot.scope === scope ? snapshot.previews : EMPTY;
}
