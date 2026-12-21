import type { WorkspacePaneSide } from './layout';
import { measureFileRail } from './workspace-file-rail';

export type LocalFileDropTarget =
  | { kind: 'rail'; beforeId: string | null }
  | { kind: 'body'; side?: WorkspacePaneSide };

export interface LocalFileDropHit {
  target: LocalFileDropTarget;
  left: number;
  top: number;
  width: number;
  height: number;
}

export function hasBlockingDialog(doc: Document): boolean {
  if (doc.activeElement?.closest('[role="dialog"], [role="alertdialog"]')) return true;
  const modals = doc.querySelectorAll('dialog[open], [aria-modal="true"], .semi-modal-wrap, .semi-image-preview');
  return Array.from(modals).some(node => node.getClientRects().length > 0
    && doc.defaultView?.getComputedStyle(node).visibility !== 'hidden');
}

export function acceptsEditorFileDrop(target: EventTarget | null) {
  return Boolean((target as Element | null)?.closest?.('[data-local-text-editor] .cm-editor, .cm-content[aria-readonly="true"], .cm-content[contenteditable="false"]'));
}

// Finder may include a URI next to Files. Never turn text, URLs, or a library
// transfer into a path. Only preload can identify an actual disk-backed File.
export function isLocalFileDrag(transfer: Pick<DataTransfer, 'types'>) {
  const types = transfer.types;
  return types.includes('Files') && !types.some(type => type.startsWith('application/x-omniflow-')
    || type === 'text/html' || type.toLowerCase() === 'downloadurl');
}

export function readDroppedPaths(transfer: DataTransfer, getPath: (file: File) => string) {
  const paths = new Set<string>();
  const items = Array.from(transfer.items ?? []).filter(item => item.kind === 'file');
  let skipped = 0;
  for (const [index, file] of Array.from(transfer.files).entries()) {
    try {
      const path = items[index]?.webkitGetAsEntry?.()?.isDirectory ? '' : getPath(file);
      if (path) paths.add(path);
      else skipped++;
    } catch {
      // A single unreadable entry must not discard the rest of the selection.
      skipped++;
    }
  }
  return { paths: [...paths], skipped };
}

export function localFileDropHit(root: HTMLElement, event: DragEvent): LocalFileDropHit | null {
  // The portal may live in another Window, so instanceof against the opener's
  // Element constructor would incorrectly reject its contents.
  const node = event.target as HTMLElement | null;
  if (event.defaultPrevented || !node?.closest || !root.contains(node)
    || node.closest('input, textarea, select, [role="dialog"], [role="menu"], [inert], [data-system-workspace]')) return null;
  if ((node.isContentEditable || node.closest('[role="textbox"]')) && !acceptsEditorFileDrop(node)) return null;
  if (hasBlockingDialog(root.ownerDocument)) return null;

  if (node.closest('[data-workspace-tab-rail=""]')) {
    const rail = measureFileRail(root, event.clientX);
    if (!rail) return null;
    return { target: { kind: 'rail', beforeId: rail.before }, left: rail.insertX, top: rail.y + 2,
      width: 2, height: rail.height - 4 };
  }

  const body = node.closest<HTMLElement>('[data-local-file-body], .workspace-pane.active');
  if (!body || !root.contains(body)) return null;
  const pane = node.closest<HTMLElement>('[data-workspace-pane]');
  if (!pane && node.closest('[data-split="true"]')) return null;
  const side = pane?.dataset.workspacePane;
  const target: LocalFileDropTarget = side === 'left' || side === 'right' ? { kind: 'body', side } : { kind: 'body' };
  const box = (pane ?? body).getBoundingClientRect();
  const rail = root.querySelector('[data-workspace-tab-rail=""]');
  const top = Math.max(box.top, rail?.getBoundingClientRect().bottom ?? box.top);
  return { target, left: box.left, top, width: box.width, height: box.bottom - top };
}
