import { cloneElement, createElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useState } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { getDocumentPopupContainer } from '@/utils/popup-container';

function DetachedDialog({ owner, editorId, content }: { owner: Document; editorId: string; content: ReactNode }) {
  // Capture the opener before the dialog's children and Semi's autofocus have mounted.
  const [opener] = useState(() => owner.activeElement as HTMLElement | null);
  useLayoutEffect(() => {
    const dialog = owner.querySelector<HTMLElement>(`[data-workspace-editor="${editorId}"] [role="dialog"]`);
    if (!dialog) return;
    if (!dialog.contains(owner.activeElement)) dialog.focus({ preventScroll: true });
    return () => {
      // Semi restores the renderer document's focus during unmount. Finish in the owning document.
      queueMicrotask(() => {
        if (!dialog.isConnected && opener?.isConnected &&
            (owner.activeElement === owner.body || !owner.activeElement)) {
          opener.focus({ preventScroll: true });
        }
      });
    };
  }, [owner, editorId, opener]);

  if (!isValidElement<HTMLAttributes<HTMLElement>>(content)) return content;
  return cloneElement(content, {
    tabIndex: -1,
    onKeyDown(event) {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const dialog = event.currentTarget;
      if (dialog.querySelector('[aria-haspopup][aria-expanded="true"]')) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button, input, textarea, select, a[href], [tabindex], [contenteditable="true"]',
      )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length);
      const first = items[0], last = items[items.length - 1];
      const active = owner.activeElement;
      if (active !== dialog && active !== (event.shiftKey ? first : last)) return;
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus({ preventScroll: true });
    },
  });
}

export function useWorkspaceModalHost(visible: boolean, onCancel: () => void, closeOnEsc = true, ownerDocument?: Document) {
  const { window: host } = useWorkspaceViewerInput();
  const owner = ownerDocument ?? host?.document;
  const detached = Boolean(owner && owner !== globalThis.window?.document);
  const editorId = useId();
  const getPopupContainer = useCallback(() => getDocumentPopupContainer(owner ?? document), [owner]);
  const renderDetachedDialog = useCallback((content: ReactNode) => owner &&
    createElement(DetachedDialog, { owner, editorId, content }), [owner, editorId]);

  useEffect(() => {
    if (!owner || !visible || !closeOnEsc) return;
    // Semi registers modal Escape on the global document. Its popup triggers also swallow Escape.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      const editor = owner.querySelector(`[data-workspace-editor="${editorId}"]`);
      if (!editor || !event.composedPath().includes(editor)) return;
      const target = event.target as Element | null;
      if (!detached && !target?.closest?.('[aria-haspopup][aria-expanded="false"]')) return;
      // A nested select or color picker handles the first Escape itself.
      if (editor.querySelector('[aria-haspopup][aria-expanded="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    };
    owner.addEventListener('keydown', onKeyDown, { capture: true });
    return () => owner.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [owner, detached, editorId, visible, closeOnEsc, onCancel]);

  return {
    'data-workspace-editor': editorId,
    onCancel,
    closeOnEsc: !detached && closeOnEsc,
    getPopupContainer: detached ? getPopupContainer : undefined,
    modalRender: detached ? renderDetachedDialog : undefined,
  };
}
