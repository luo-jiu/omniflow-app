import type { RefObject } from 'react';
import type { WorkspaceWindows } from './WorkspaceWindowView';
import type { LocalFileDropTarget } from './local-file-drop';
import { LocalFileDropSurface } from './LocalFileDropSurface';

export type { LocalFileDropTarget } from './local-file-drop';

interface Options {
  workspace: { primaryContentRef: RefObject<HTMLElement> } & Partial<Pick<WorkspaceWindows, 'windowIds' | 'auxiliary'>>;
  receiving: boolean;
  blocked?: boolean;
  onOpen(paths: string[], windowId: string, target: LocalFileDropTarget): void;
}

export function useLocalFileDrop({ workspace, receiving, blocked, onOpen }: Options) {
  if (blocked || typeof window === 'undefined' || !window.electronAPI?.getDroppedFilePath) return null;
  return <>
    {receiving && <LocalFileDropSurface host={window} windowId="main" rootRef={workspace.primaryContentRef} onOpen={onOpen} />}
    {workspace.windowIds?.map(id => {
      const host = workspace.auxiliary?.current.get(id)?.window;
      return host && !host.closed && <LocalFileDropSurface key={id} host={host} windowId={id} onOpen={onOpen} />;
    })}
  </>;
}
