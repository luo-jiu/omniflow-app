import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Toast } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import type { FileTransferPayload, TransferPointer, TransferRail } from '@/shared/workspace-file-transfer';
import { keepTransferReceipt } from './workspace-transfer-receipt';
import type { WorkspaceWindows } from './WorkspaceWindowView';

export interface TransferContent {
  label: string;
  blocked: string | null;
  capture(): FileTransferPayload | null;
  release(): boolean;
}
interface TransferOptions {
  workspace: WorkspaceWindows;
  account: string | null;
  backend: string;
  libraryId: number;
  receiving: boolean;
  describe(id: string): TransferContent;
  receive(payload: FileTransferPayload, windowId: string, before: string | null): boolean;
}

function measure(root: HTMLElement, x = 0) {
  const rail = root.querySelector<HTMLElement>('[data-workspace-tab-rail=""]');
  const toolbar = root.querySelector<HTMLElement>('.primary-content-toolbar');
  const box = (rail ?? toolbar)?.getBoundingClientRect();
  if (!box) return null;
  const y = rail ? box.top : box.bottom;
  const tabs = rail?.querySelectorAll<HTMLElement>('[data-workspace-tab-id]') ?? [];
  for (const tab of tabs) {
    const rect = tab.getBoundingClientRect();
    if (x < rect.left + rect.width / 2)
      return { x: box.left, y, width: box.width, height: rail ? box.height : 34,
        insertX: Math.max(box.left, rect.left), before: tab.dataset.workspaceTabId ?? null };
  }
  return { x: box.left, y, width: box.width, height: rail ? box.height : 34,
    insertX: tabs.length ? Math.min(box.right - 2, tabs[tabs.length - 1].getBoundingClientRect().right) : box.left + 3, before: null };
}

export function useWorkspaceFileTransfer(options: TransferOptions) {
  const { workspace, account, backend, libraryId, receiving } = options;
  const live = useRef(options);
  live.current = options;
  const [preview, setPreview] = useState<{ root: HTMLElement; x: number; y: number; text: string; blocked: boolean } | null>(null);
  const scope = JSON.stringify([backend, account, libraryId]);
  const primary = workspace.primaryContentRef;
  const aux = workspace.auxiliary;
  const peer = workspace.peer;
  const geometryChanged = useRef<() => void>();
  useLayoutEffect(() => { geometryChanged.current?.(); }, [receiving, workspace.layout, workspace.windowIds]);
  useLayoutEffect(() => {
    const main = primary.current;
    const bridge = window.electronWorkspaceFileTransfer;
    if (!main || !bridge || !account) return;
    let disposed = false;
    const receipts = new Map<string, (keep: boolean) => void>();
    const rootFor = (id: string) => id === 'main' ? main : aux.current.get(id)?.window.document.body;
    let stamp = '';
    const publish = () => {
      const rails: TransferRail[] = [];
      for (const id of ['main', ...aux.current.keys()]) {
        const root = rootFor(id);
        const rect = root && (id !== 'main' || live.current.receiving) ? measure(root) : null;
        rails.push({ windowId: id, scope, libraryId, x: rect?.x ?? 0, y: rect?.y ?? 0,
          width: rect?.width ?? 0, height: rect?.height ?? 0 });
      }
      const next = JSON.stringify(rails);
      if (stamp !== next) { stamp = next; bridge.rail(rails); }
    };
    const observer = new ResizeObserver(publish);
    const observed = new Set<Element>();
    const sync = () => {
      const next = new Set<Element>();
      for (const id of ['main', ...aux.current.keys()]) {
        const root = rootFor(id);
        if (!root) continue;
        next.add(root);
        const rail = root.querySelector('[data-workspace-tab-rail=""]');
        if (rail) next.add(rail);
      }
      for (const node of observed) if (!next.has(node)) { observer.unobserve(node); observed.delete(node); }
      for (const node of next) if (!observed.has(node)) { observed.add(node); observer.observe(node); }
      publish();
    };
    geometryChanged.current = sync;
    sync();
    peer.current = {
      preview(id, point, carrier) {
        const { label, blocked } = live.current.describe(id);
        return bridge.preview({ point, carrier, label, blocked });
      },
      clear() { void bridge.preview(null).catch(() => {}); },
      async drop(id, point, carrier) {
        const offer = live.current.describe(id);
        const pointer: TransferPointer = { point, carrier, label: offer.label, blocked: offer.blocked };
        const hit = await bridge.preview(pointer);
        if (hit !== 'peer') return hit;
        if (disposed) return 'rejected';
        const payload = offer.blocked ? null : offer.capture();
        if (!payload) pointer.blocked ??= '预览状态尚未准备好';
        const result = await bridge.drop(pointer, payload);
        if (result === 'local' || result === 'outside') return result;
        if (typeof result === 'object') {
          let released = false;
          try { released = !disposed && !!payload && offer.release(); }
          finally { bridge.complete(result.received, released); }
          if (released) return 'accepted';
        }
        Toast.warning(pointer.blocked ?? '交接未完成，原页签已保留');
        return 'rejected';
      },
    };
    const unlisten = bridge.onEvent(event => {
      if (event.type === 'settled') {
        const settle = receipts.get(event.ticket);
        receipts.delete(event.ticket);
        settle?.(event.keep);
        return;
      }
      if (event.type === 'clear') { setPreview(null); return; }
      const root = rootFor(event.windowId);
      const slot = root && (event.windowId !== 'main' || live.current.receiving) && measure(root, event.x);
      if (event.type === 'preview') {
        setPreview(slot && root ? { root, x: slot.insertX, y: slot.y + 2, text: event.blocked || event.label, blocked: !!event.blocked } : null);
        return;
      }
      setPreview(null);
      let accepted = false;
      try {
        if (root && slot && event.scope === scope && Date.now() < event.until) {
          accepted = live.current.receive(event.payload, event.windowId, slot.before);
          if (accepted) {
            const imported = live.current.describe(event.payload.group.id);
            receipts.set(event.ticket, keepTransferReceipt(root.ownerDocument, imported.release));
          }
        }
      } finally { bridge.respond(event.ticket, accepted); }
    });
    return () => {
      disposed = true;
      for (const settle of receipts.values()) settle(true);
      receipts.clear();
      observer.disconnect();
      unlisten();
      peer.current = undefined;
      geometryChanged.current = undefined;
      bridge.rail(null);
      void bridge.preview(null).catch(() => {});
      setPreview(null);
    };
  }, [account, libraryId, peer, primary, aux, scope]);
  if (!preview) return null;
  const width = preview.root.ownerDocument.defaultView?.innerWidth ?? window.innerWidth;
  return createPortal(<Preview $blocked={preview.blocked}
    style={{ left: Math.max(4, Math.min(preview.x, width - 150)), top: preview.y }}
    role="status" data-workspace-transfer-preview>{preview.text}</Preview>, preview.root);
}
const Preview = styled.div<{ $blocked: boolean }>`
  position: fixed; z-index: 12; pointer-events: none; max-width: 180px;
  height: 29px; line-height: 27px; padding: 0 10px; box-sizing: border-box;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  border: 1px solid currentColor; border-radius: var(--app-radius-small);
  background: var(--app-bg-elevated); color: ${p => p.$blocked ? 'var(--app-text)' : 'var(--app-accent)'};
  font-size: 12px;
`;
