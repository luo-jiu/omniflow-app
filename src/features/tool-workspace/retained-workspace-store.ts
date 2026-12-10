import { createContext, useContext, useLayoutEffect, useMemo } from 'react';
import type { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import type { BrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import type { ToolWorkspaceProps } from './index';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import type { DraggedLibraryNode } from '@/features/file-transfer/model/library-tree-drag';
import type { HlsWorkspaceSource, MpdWorkspaceSource } from './types';

export type ToolWorkspaceCommand =
  | { kind: 'resources'; resources: EmbeddedBrowserCapturedResource[] }
  | { kind: 'hls-download'; sources: HlsWorkspaceSource[] }
  | { kind: 'mpd-download'; sources: MpdWorkspaceSource[] }
  | { kind: 'library-file'; node: DraggedLibraryNode };

export type ToolWorkspaceBinding = {
  host: HTMLDivElement;
  controls: React.ContextType<typeof LibraryWorkspaceControlsContext>;
  feedback: BrowserWindowFeedback;
  props: Pick<ToolWorkspaceProps, 'rootNodeId' | 'selectedTreeNode' | 'selectedNodeIds' | 'pluginCommandRequest'>;
};

const sessions = new Map<string, ToolSession>();
const listeners = new Set<() => void>();
let snapshot: ToolSession[] = [];
let nextInstanceId = 0;
function publish() {
  snapshot = [...sessions.values()];
  listeners.forEach(listener => listener());
}
export const getRetainedToolWorkspaces = () => snapshot;
export const subscribeToolWorkspaces = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

// A session owns its mounted task components. A route merely attaches their DOM
// to a slot while visible. Explicit release invalidates late route callbacks.
export class ToolSession {
  readonly instanceId = ++nextInstanceId;
  binding: ToolWorkspaceBinding | null = null;
  commands: ToolWorkspaceCommand[] = [];
  private refreshDirectory?: (id: number) => void | Promise<void>;
  private pendingDirectories = new Set<number>();
  private processingTab: string | null = null;
  readonly getProcessingTab = () => this.processingTab;
  private readonly activities = new Set<symbol>();
  private routes = 0;
  private disposed = false;
  private revision = 0;
  readonly getRevision = () => this.revision;

  constructor(readonly key: string, readonly libraryId: number) {}

  private changed() {
    if (this.disposed) return;
    this.revision++;
    if (this.binding || this.commands.length || this.activities.size) sessions.set(this.key, this);
    else if (sessions.get(this.key) === this) sessions.delete(this.key);
    publish();
  }

  bind(binding: ToolWorkspaceBinding) {
    if (this.disposed) return;
    this.binding = binding;
    this.changed();
  }

  unbind(host: HTMLDivElement) {
    if (this.binding?.host !== host) return;
    this.binding = null;
    this.changed();
  }

  setProcessingTab(tabId: string | null) {
    if (this.processingTab === tabId || this.disposed) return;
    this.processingTab = tabId;
    this.changed();
  }

  connectDirectory(refresh?: (id: number) => void | Promise<void>) {
    this.refreshDirectory = refresh;
    if (refresh && !this.disposed) {
      for (const id of this.pendingDirectories) {
        this.pendingDirectories.delete(id);
        void Promise.resolve().then(() => this.refreshOutputDirectory(id)).catch(() => undefined);
      }
    }
    return () => { if (this.refreshDirectory === refresh) this.refreshDirectory = undefined; };
  }

  readonly refreshOutputDirectory = (id: number) => {
    if (this.disposed) return;
    if (this.refreshDirectory) return this.refreshDirectory(id);
    this.pendingDirectories.add(id);
  };

  connectRoute() {
    this.routes++;
    return () => { this.routes--; };
  }

  send(command: ToolWorkspaceCommand) {
    // A late capture/parse callback from a closed route cannot create a new workspace.
    if (this.disposed || !this.routes) return;
    this.commands = [...this.commands, command];
    this.changed();
  }

  retainActivity() {
    if (this.disposed) return;
    const id = Symbol('tool activity');
    this.activities.add(id);
    this.changed();
    return () => {
      this.activities.delete(id);
      this.changed();
    };
  }

  dispose() {
    this.disposed = true;
    this.processingTab = null;
    this.refreshDirectory = undefined;
    this.pendingDirectories.clear();
    this.binding = null;
    this.activities.clear();
    this.commands.length = 0;
    sessions.delete(this.key);
  }
}

export function useToolSession(owner: string, libraryId: number, windowId = 'main') {
  const session = useMemo(() => {
    const key = JSON.stringify([owner, windowId]);
    return sessions.get(key) ?? new ToolSession(key, libraryId);
  }, [libraryId, owner, windowId]);
  useLayoutEffect(() => session.connectRoute(), [session]);
  return session;
}

export function releaseRetainedToolWorkspaces(libraryId?: number) {
  for (const session of sessions.values()) {
    if (libraryId === undefined || session.libraryId === libraryId) session.dispose();
  }
  publish();
}

export const ToolSessionContext = createContext<ToolSession | null>(null);

export function useToolActivity(present: boolean) {
  const session = useContext(ToolSessionContext);
  useLayoutEffect(() => {
    if (present) return session?.retainActivity();
  }, [session, present]);
}
