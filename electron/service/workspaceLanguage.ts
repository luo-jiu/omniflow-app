import type { BrowserWindow, IpcMainInvokeEvent, WebContents } from 'electron';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { DEFAULT_LOCALE, isAppLocale } from '../../src/shared/i18n/locale';
import type { DesktopLanguageSnapshot } from '../../src/service/i18n/desktop-language.api';

type LanguageListener = (snapshot: DesktopLanguageSnapshot) => void;
const sources = new WeakMap<BrowserWindow, (listener: LanguageListener) => () => void>();

export function observeWorkspaceLanguage(owner: BrowserWindow, listener: LanguageListener): () => void {
  return sources.get(owner)?.(listener) ?? (() => undefined);
}

function documentIdentity(rawUrl: string) {
  const url = new URL(rawUrl);
  url.hash = '';
  return url.href;
}

export function bindWorkspaceLanguage(owner: BrowserWindow, paths: { rendererDist: string; devServerUrl?: string }, onChange?: () => void) {
  const mainDocument = documentIdentity(paths.devServerUrl ?? pathToFileURL(path.join(paths.rendererDist, 'index.html')).href);
  const childDocuments = new Map<BrowserWindow, string>();
  const listeners = new Set<LanguageListener>();
  let snapshot: DesktopLanguageSnapshot = { locale: DEFAULT_LOCALE, revision: 0 };
  sources.set(owner, listener => {
    listener(snapshot);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  });
  owner.once('closed', () => {
    sources.delete(owner);
    listeners.clear();
  });

  function isDocument(rawUrl: string, expected: string) {
    try {
      return documentIdentity(rawUrl) === expected;
    } catch {
      return false;
    }
  }

  function isTrustedFrame(event: IpcMainInvokeEvent, contents: WebContents, document: string) {
    const frame = event.senderFrame;
    return event.sender === contents && frame !== null && !frame.detached && frame === contents.mainFrame && isDocument(frame.url, document);
  }

  const trusted = (event: IpcMainInvokeEvent) => isTrustedFrame(event, owner.webContents, mainDocument);
  owner.webContents.ipc.handle('language:publish', (event, locale: unknown) => {
    if (!trusted(event) || !isAppLocale(locale)) return false;
    if (locale === snapshot.locale) return true;
    snapshot = { locale, revision: snapshot.revision + 1 };
    for (const [host, document] of childDocuments) {
      if (host.isDestroyed() || !isDocument(host.webContents.mainFrame.url, document)) continue;
      host.webContents.send('language:changed', snapshot);
    }
    for (const listener of listeners) listener(snapshot);
    onChange?.();
    return true;
  });

  return {
    getLocale: () => snapshot.locale,
    trusted,
    bindHost(host: BrowserWindow, documentName: 'overlay.html' | 'system-video.html') {
      const document = paths.devServerUrl
        ? new URL(documentName, paths.devServerUrl.replace(/\/?$/, '/')).href
        : pathToFileURL(path.join(paths.rendererDist, documentName)).href;
      childDocuments.set(host, document);
      host.webContents.ipc.handle('language:get', event => isTrustedFrame(event, host.webContents, document) ? snapshot : null);
      host.once('closed', () => childDocuments.delete(host));
    },
  };
}
