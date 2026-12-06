import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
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

type Activity = { clear: (() => void) | null; count: number };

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
  records = new Map<symbol, Activity>();
  private routes = 0;
  private disposed = false;
  private revision = 0;
  readonly getRevision = () => this.revision;

  constructor(readonly key: string, readonly libraryId: number, readonly owner: string) {}

  private changed() {
    if (this.disposed) return;
    this.revision++;
    if (this.binding || this.commands.length || this.records.size) sessions.set(this.key, this);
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

  report(id: symbol, present: boolean, clear: (() => void) | null, count = 1) {
    if (this.disposed) return;
    if (present) {
      const previous = this.records.get(id);
      if (previous?.clear === clear && previous.count === count) return;
      this.records.set(id, { clear, count });
    } else if (!this.records.delete(id)) return;
    this.changed();
  }

  dispose() {
    this.disposed = true;
    this.processingTab = null;
    this.refreshDirectory = undefined;
    this.pendingDirectories.clear();
    this.binding = null;
    this.records.clear();
    this.commands.length = 0;
    sessions.delete(this.key);
  }
}

export function useToolSession(owner: string, libraryId: number, windowId = 'main') {
  const session = useMemo(() => {
    const key = JSON.stringify([owner, windowId]);
    return sessions.get(key) ?? new ToolSession(key, libraryId, owner);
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

// Only a successful, fully delivered task supplies a clear action. Active tasks,
// drafts and failed/retryable work keep the instance alive without being cleared.
export function useToolActivity(present: boolean, clear?: () => void, count = 1) {
  const session = useContext(ToolSessionContext);
  const id = useMemo(() => Symbol('tool activity'), []);
  const latest = useRef(clear);
  const invoke = useCallback(() => latest.current?.(), []);
  const ready = Boolean(clear);
  useLayoutEffect(() => { latest.current = clear; });
  useLayoutEffect(() => {
    session?.report(id, present, ready ? invoke : null, count);
  }, [session, id, present, ready, invoke, count]);
  useLayoutEffect(() => () => { session?.report(id, false, null); }, [session, id]);
}

export function useToolCompletedTasks(owner: string) {
  const completed = () => [...sessions.values()].filter(item => item.owner === owner)
    .flatMap(item => [...item.records.values()].filter(record => record.clear));
  const doneTaskCount = useSyncExternalStore(subscribeToolWorkspaces, () => completed().reduce((total, record) => total + record.count, 0));
  return { doneTaskCount, clearCompleted: () => completed().forEach(record => record.clear?.()) };
}
