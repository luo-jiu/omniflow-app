import { onWorkspaceDocumentRelease, ownsWorkspaceLibrary } from '../workspaceLibraryRoute';
import type { PluginManager } from './plugin-manager';
import { app, ipcMain, type BrowserWindow } from 'electron';
import path from 'node:path';
import { PluginDevelopmentHost, type IsolatedPluginInstance } from './isolated-view';
import { PluginReadingStateMemory, PluginFault } from './resource-broker';
import { openLibraryResource } from './library-resource';
import { openLibraryDirectory } from './library-directory';
import type { PluginViewerOpen, PluginViewerEvent, PluginViewerSnapshot } from '../../../src/shared/plugin-viewer';
import type { ThemeSnapshot } from '../../../packages/plugin-sdk/index.js';
import { isWorkspaceChildId } from '../../../src/shared/workspace-tab-window';
import type { LibraryAccessRequest } from '../../../src/shared/library-access-lock';

declare const __OMNIFLOW_STORAGE_ORIGINS__: string[];
/** 第一方固定包入口；不接受 renderer 提供包路径或正文 URL。 */
export function registerFirstPartyViewer(getMainWindow: (sender: Electron.WebContents) => BrowserWindow | null, options: { apiBaseUrl?: string; storageOrigins?: readonly string[]; packageDirectory?: string; preloadPath?: string; manager?: PluginManager; getLayoutWindow?: (owner: BrowserWindow, id: string, libraryId: number) => BrowserWindow | null; libraryUnlockProof?: (owner: LibraryAccessRequest) => string | undefined } = {}) {
  const hosts = new WeakMap<BrowserWindow, PluginDevelopmentHost>();
  interface Entry {
    controller: AbortController; instance?: IsolatedPluginInstance; bounds: Electron.Rectangle | null;
    parent: BrowserWindow; pluginId: string; counted: boolean; libraryId: number; surface?: BrowserWindow;
  }
  const entries = new Map<string, Entry>();
  const stop = (id: string) => { const entry = entries.get(id); if (!entry) return; entries.delete(id); entry.controller.abort(); entry.instance?.stop('closed'); if (entry.counted) options.manager?.stopped(entry.pluginId,'closed'); };
  options.manager?.attachRuntime(id => { for (const [clientId, entry] of entries) if (!id || entry.pluginId === id) stop(clientId); });
  const release = (parent: BrowserWindow) => {
    for (const [id, entry] of entries) if (entry.parent === parent) stop(id);
  };
  const bind = (name: string, handler: (parent: BrowserWindow, ...args: any[]) => unknown) => ipcMain.handle(`plugin-viewer:${name}`, (event, ...args) => {
    const parent = getMainWindow(event.sender);
    if (!parent || parent.isDestroyed() || event.sender !== parent.webContents || event.senderFrame !== parent.webContents.mainFrame) throw new Error('Unbound host source');
    return handler(parent, ...args);
  });
  bind('open', async (parent, input: PluginViewerOpen) => {
    if (!input || !/^[a-zA-Z0-9-]{1,64}$/.test(input.clientId) || (!options.manager && input.viewerId !== 'example.csv.table') || entries.has(input.clientId) || entries.size >= 4) return { ok: false, code: 'BAD_REQUEST' };
    if (!ownsWorkspaceLibrary(parent.webContents, input.libraryId)) return { ok: false, code: 'FORBIDDEN' };
    let spec: ReturnType<PluginManager['resolve']> | undefined;
    try { spec = options.manager?.resolve(input.viewerId); } catch { return { ok:false, code:'FORBIDDEN' }; }
    const send = (event: PluginViewerEvent) => {
      if (!parent.isDestroyed() && !parent.webContents.isDestroyed()) parent.webContents.send('plugin-viewer:event', event);
    };
    let host = hosts.get(parent);
    if (!host) {
      host = new PluginDevelopmentHost(parent, options.preloadPath ?? path.join(process.env.APP_ROOT ?? app.getAppPath(), 'dist-plugins/plugin-preload.cjs'));
      hosts.set(parent, host);
      const releaseWindow = () => release(parent);
      onWorkspaceDocumentRelease(parent.webContents, releaseWindow);
      parent.once('closed', releaseWindow);
    }
    const entry: Entry = { parent, libraryId: input.libraryId, pluginId: spec?.plugin.id ?? 'example.csv', counted: false, controller: new AbortController(), instance: undefined as IsolatedPluginInstance | undefined, bounds: null as Electron.Rectangle | null };
    entries.set(input.clientId, entry);
    let stage = 'resource.open';
    try {
      const selectedViewer = spec?.plugin.viewers.find(viewer => viewer.id === input.viewerId);
      const openResource = selectedViewer?.directoryTypes ? openLibraryDirectory : openLibraryResource;
      const resource = await openResource({ apiBaseUrl: options.apiBaseUrl ?? __OMNIFLOW_API_BASE_URL__, storageOrigins: options.storageOrigins ?? __OMNIFLOW_STORAGE_ORIGINS__,
        token: input.token, username: input.username, libraryId: input.libraryId, nodeId: input.nodeId, signal: entry.controller.signal,
        unlockProof: () => options.libraryUnlockProof?.({ libraryId: input.libraryId, username: input.username, token: input.token }),
        onStage: next => { stage = next; } });
      if (entries.get(input.clientId) !== entry || (spec && !options.manager!.stillAllowed(input.viewerId,spec.plugin.fingerprint))) throw new PluginFault('CANCELLED', 'Closed');
      const state = new PluginReadingStateMemory();
      let seeded = false;
      const snapshot = input.snapshot;
      stage = 'package.load';
      const instance = await host.load(spec?.directory ?? options.packageDirectory ?? path.join(process.env.APP_ROOT ?? app.getAppPath(), 'dist-plugins/csv'), resource, input.theme, true, {
        signal: entry.controller.signal, viewerId: input.viewerId, externalLayout: true, onDiagnostic: event => options.manager?.requestFailed(entry.pluginId,event), expectedFingerprint: spec?.plugin.fingerprint, settings: spec ? options.manager!.settings.forPackage(spec.plugin.id,spec.plugin.fingerprint) : undefined,
        onStop: reason => { if (entries.get(input.clientId) === entry) { entries.delete(input.clientId); entry.controller.abort(); send({ clientId: input.clientId, type: 'stopped', reason }); options.manager?.stopped(entry.pluginId,reason,entry.counted); } },
        readingState: {
          get(scope) {
            if (!seeded) { seeded = true; if (snapshot?.resourceRevision === resource.revision && (!spec || snapshot.packageFingerprint === spec.plugin.fingerprint) && snapshot.state?.schemaVersion === 1) state.set(scope, snapshot.state.value, 0, 1); }
            return state.get(scope);
          },
          set(scope, value, expectedRevision, schemaVersion) {
            const next = state.set(scope, value, expectedRevision, schemaVersion);
            const nextSnapshot: PluginViewerSnapshot = { packageFingerprint: spec?.plugin.fingerprint, resourceRevision: resource.revision, state: next };
            send({ clientId: input.clientId, type: 'state', snapshot: nextSnapshot }); return next;
          },
        },
      });
      if (entries.get(input.clientId) !== entry || (spec && !options.manager!.stillAllowed(input.viewerId,spec.plugin.fingerprint))) { instance.stop(); throw new PluginFault('CANCELLED', 'Closed'); }
      entry.instance = instance; entry.counted = true; options.manager?.started(entry.pluginId); instance.setBounds(entry.surface?.isDestroyed() ? null : entry.bounds, entry.surface);
      return { ok: true };
    } catch (error) { if (entries.get(input.clientId) === entry) stop(input.clientId); return { ok: false, code: error instanceof PluginFault ? error.code : 'UNAVAILABLE', diagnostic: stage + ':' + (error instanceof Error && ["Invalid plugin manifest", "Unsupported plugin platform or entry", "Incompatible host version", "Invalid or duplicate viewer id", "Invalid activation conditions", "Plugin root must be a real directory", "Asset escaped package", "Oversized package asset", "Package changed during loading", "Plugin directory depth exceeded", "Package entry limit exceeded", "Invalid package asset path", "Package symlinks are not permitted", "Unsupported or oversized package asset", "Package byte limit exceeded", "Unsafe SVG asset", "Missing or oversized manifest", "Manifest changed during loading", "Plugin entry not found", "Development host instance limit reached", "Host unavailable", "Plugin id already bound to another source", "Stop previous package version before reload", "Unknown viewer contribution", "Selected viewer does not match resource", "Plugin stopped while loading", "Renderer process isolation unavailable", "Invalid plugin theme", "Invalid host resource scope"].includes(error.message) ? error.message : error instanceof Error && 'code' in error && ['ENOENT','EACCES'].includes(String(error.code)) ? String(error.code) : error instanceof TypeError ? 'TypeError' : error instanceof PluginFault ? error.code : 'Error') }; }
  });
  bind('close', (parent, id: string) => { if (entries.get(id)?.parent === parent) stop(id); });
  bind('release', release);
  bind('theme', (parent, id: string, theme: ThemeSnapshot) => {
    const entry = entries.get(id);
    if (entry?.parent === parent) entry.instance?.setTheme(theme);
  });
  bind('layout', (parent, id: string, input: Electron.Rectangle | null, workspaceWindowId?: unknown) => {
    const entry = entries.get(id);
    if (!entry || entry.parent !== parent) return;
    const surface = workspaceWindowId === undefined ? parent
      : isWorkspaceChildId(workspaceWindowId) ? options.getLayoutWindow?.(parent, workspaceWindowId, entry.libraryId) : null;
    if (input && (!['x','y','width','height'].every(key => Number.isFinite(input[key as keyof Electron.Rectangle])) || input.width < 0 || input.height < 0)) return;
    let bounds: Electron.Rectangle | null = null;
    if (surface && !surface.isDestroyed() && input) {
      const [width, height] = surface.getContentSize();
      const zoom = surface.webContents.getZoomFactor();
      const x = Math.max(0, Math.round(input.x * zoom));
      const y = Math.max(0, Math.round(input.y * zoom));
      const right = Math.min(width, Math.round((input.x + input.width) * zoom));
      const bottom = Math.min(height, Math.round((input.y + input.height) * zoom));
      if (right > x && bottom > y) bounds = { x, y, width: right - x, height: bottom - y };
    }
    const wasVisible = Boolean(entry.bounds);
    entry.surface = surface ?? undefined;
    entry.bounds = bounds;
    entry.instance?.setBounds(bounds, entry.surface);
    if (wasVisible !== Boolean(bounds)) entry.instance?.setActive(Boolean(bounds));
  });
}
