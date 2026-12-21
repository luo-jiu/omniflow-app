import { useLayoutEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Toast } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import { useI18n } from '@/shared/i18n/react';
import {
  isLocalFileDrag, acceptsEditorFileDrop, localFileDropHit, readDroppedPaths,
  type LocalFileDropHit, type LocalFileDropTarget,
} from './local-file-drop';

// Listen in each owning document. Viewer portals move between documents and
// their React event ancestors need not include the visible workspace pane.
export function LocalFileDropSurface({ host, windowId, rootRef, onOpen }: {
  host: Window; windowId: string; rootRef?: RefObject<HTMLElement>; onOpen(paths: string[], windowId: string, target: LocalFileDropTarget): void;
}) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<LocalFileDropHit | null>(null);
  const [toast, holder] = Toast.useToast() as [{ warning(options: { content: string }): void }, ReactElement];
  const live = useRef({ onOpen, toast, t });
  useLayoutEffect(() => { live.current = { onOpen, toast, t }; });
  const doc = host.document;
  useLayoutEffect(() => {
    const root = () => rootRef ? rootRef.current : doc.body;
    const clear = () => setPreview(null);
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget || !root()?.contains(event.relatedTarget as Node)) clear();
    };
    const handle = (event: DragEvent) => {
      const container = root();
      const transfer = event.dataTransfer;
      if (!container || !transfer || !isLocalFileDrag(transfer)) return clear();
      const hit = localFileDropHit(container, event);
      if (!hit) return clear();
      event.preventDefault();
      if (acceptsEditorFileDrop(event.target)) event.stopPropagation();
      if (event.type !== 'drop') {
        transfer.dropEffect = 'copy';
        setPreview(previous => previous && previous.target.kind === hit.target.kind
          && previous.left === hit.left && previous.top === hit.top && previous.width === hit.width
          && previous.height === hit.height ? previous : hit);
        return;
      }
      const { paths, skipped } = readDroppedPaths(transfer, window.electronAPI.getLocalEditorPath ?? window.electronAPI.getDroppedFilePath);
      if (!paths.length || skipped) {
        const { t, toast } = live.current;
        toast.warning({ content: paths.length ? t('shell.localDrop.skipped', { count: skipped }) : t('shell.localDrop.noFiles') });
      }
      if (paths.length) live.current.onOpen(paths, windowId, hit.target);
    };
    // A file dropped over a local document opens a tab, never inserts file contents.
    const capture = (event: DragEvent) => {
      if (event.type === 'drop') clear();
      if (acceptsEditorFileDrop(event.target)) handle(event);
    };
    const bubble = (event: DragEvent) => {
      if (!acceptsEditorFileDrop(event.target)) handle(event);
    };
    doc.addEventListener('dragover', capture, true);
    doc.addEventListener('dragover', bubble);
    doc.addEventListener('dragleave', leave, true);
    doc.addEventListener('drop', capture, true);
    doc.addEventListener('drop', bubble);
    doc.addEventListener('dragend', clear);
    host.addEventListener('blur', clear);
    return () => {
      doc.removeEventListener('dragover', capture, true);
      doc.removeEventListener('dragover', bubble);
      doc.removeEventListener('dragleave', leave, true);
      doc.removeEventListener('drop', capture, true);
      doc.removeEventListener('drop', bubble);
      doc.removeEventListener('dragend', clear);
      host.removeEventListener('blur', clear);
    };
  }, [doc, host, rootRef, windowId]);

  const marker = preview && <Indicator data-local-file-drop={preview.target.kind} role="status"
    style={{ left: preview.left, top: preview.top, width: preview.width, height: preview.height }}>
    {preview.target.kind === 'body' && <span>{t('shell.localDrop.open')}</span>}
  </Indicator>;
  return createPortal(<>
    {marker}
    <div className="semi-toast-wrapper" role="status"><div className="semi-toast-innerWrapper">{holder}</div></div>
  </>, doc.body);
}

const Indicator = styled.div`
  position: fixed;
  z-index: 12;
  pointer-events: none;
  box-sizing: border-box;
  border-radius: var(--app-radius-small);
  background: var(--app-accent);
  &[data-local-file-drop='body'] {
    display: grid;
    grid-template-rows: 66%;
    place-items: center;
    overflow: hidden;
    background: color-mix(in srgb, var(--app-accent) 5%, transparent);
    border: 1px solid var(--app-accent);
  }
  span {
    padding: 7px 14px;
    border-radius: var(--app-radius-medium);
    color: var(--app-text);
    background: var(--app-bg-elevated);
    border: 1px solid var(--app-border);
    font-size: 13px;
  }
`;
