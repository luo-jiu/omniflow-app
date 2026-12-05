import { randomUUID } from 'node:crypto';
import type { WebContents } from 'electron';
import type { BrowserHistoryQuery, BrowserHistoryRange } from '../../src/shared/browser-history';
import type { PreferenceSession } from '../../src/shared/account-preference-bridge';
import { BrowserHistoryStore, type BrowserHistoryCutoff } from './embeddedBrowserHistoryStore';
import { browserHistoryUrl } from '../../src/shared/browser-history-url';
import { runtimeLogger } from '../runtimeLogger';
import { workspaceLibraryId } from './workspaceLibraryRoute';

interface Binding {
  libraryId: number | null;
  scope: string | null;
  generation: number;
  session: PreferenceSession;
  frame: Electron.WebFrameMain;
  suggestionTokenPrefix: string;
  previews: Map<string, BrowserHistoryCutoff>;
}

type LibraryBinding = Binding & { scope: string };

function sameSession(a: PreferenceSession, b: PreferenceSession) {
  return a.id === b.id && a.token === b.token && a.username === b.username;
}

export class EmbeddedBrowserHistory {
  private readonly bindings = new Map<WebContents, Binding>();
  private readonly generations = new WeakMap<WebContents, number>();
  private tail: Promise<unknown> = Promise.resolve();
  private closing?: Promise<void>;
  private readonly dirty = new Set<string>();
  private timer?: ReturnType<typeof setTimeout>;
  private maintenance?: ReturnType<typeof setInterval>;

  constructor(private readonly store: BrowserHistoryStore, private readonly backend: string,
    private readonly onRelease?: (owner: WebContents, sessionEnded: boolean) => void) {}

  accountScope(owner: WebContents) {
    const binding = this.bindings.get(owner);
    if (!binding || owner.isDestroyed() || binding.frame.detached || binding.frame !== owner.mainFrame) return undefined;
    return JSON.stringify([this.backend, binding.session.id]);
  }

  hasSession(owner: WebContents) {
    return this.current(owner, this.bindings.get(owner));
  }

  // All operations enter the queue synchronously at the Electron event boundary.
  // Thus a confirmed deletion also orders against unfinished inserts and title/icon work.
  private enqueue<T>(operation: () => Promise<T>) {
    if (this.closing) return Promise.reject(new Error('History closed'));
    const job = this.tail.then(operation);
    this.tail = job.catch(() => undefined);
    return job;
  }

  start() {
    if (this.maintenance || this.closing) return;
    const prune = () => void this.enqueue(() => this.store.prune()).catch(() => runtimeLogger.warn('Browser history retention failed'));
    prune();
    this.maintenance = setInterval(prune, 3_600_000);
    this.maintenance.unref();
  }

  private current(owner: WebContents, binding: Binding | undefined): binding is LibraryBinding {
    return Boolean(binding?.scope && this.bindings.get(owner) === binding && !owner.isDestroyed()
      && !binding.frame.detached && owner.mainFrame === binding.frame && workspaceLibraryId(binding.frame.url) === binding.libraryId);
  }

  private notify(owner: WebContents, reason: 'session' | 'visits') {
    // The renderer may disappear while a notification is in transit.
    try {
      if (!owner.isDestroyed() && !owner.mainFrame.detached) owner.mainFrame.send('embedded-browser:history:changed', reason);
    } catch { this.release(owner); }
  }

  private changed(scope: string) {
    this.dirty.add(scope);
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      for (const [owner, binding] of this.bindings) {
        if (this.current(owner, binding) && this.dirty.has(binding.scope)) this.notify(owner, 'visits');
      }
      this.dirty.clear();
    }, 20);
  }

  release(owner: WebContents) {
    this.generations.set(owner, (this.generations.get(owner) ?? 0) + 1);
    this.bindings.delete(owner);
    this.onRelease?.(owner, true);
  }

  private bindLibrary(owner: WebContents, session: PreferenceSession, libraryId: number | null) {
    const generation = (this.generations.get(owner) ?? 0) + 1;
    this.generations.set(owner, generation);
    this.bindings.set(owner, {
      frame: owner.mainFrame, generation, libraryId,
      scope: libraryId === null ? null : JSON.stringify([this.backend, session.id, libraryId]),
      session, suggestionTokenPrefix: randomUUID() + ':', previews: new Map(),
    });
  }

  setLibrary(owner: WebContents, libraryId: number | null) {
    const previous = this.bindings.get(owner);
    if (this.closing || !previous || owner.isDestroyed() || previous.frame.detached || previous.frame !== owner.mainFrame) return;
    const next = libraryId !== null && Number.isSafeInteger(libraryId) && libraryId > 0 ? libraryId : null;
    if (previous.libraryId === next) return;
    this.bindLibrary(owner, previous.session, next);
    if (previous.libraryId !== null) this.onRelease?.(owner, false);
    this.notify(owner, 'session');
  }

  bind(owner: WebContents, session: PreferenceSession | null) {
    if (this.closing || owner.isDestroyed()) return;
    const previous = this.bindings.get(owner);
    const libraryId = workspaceLibraryId(owner.mainFrame.url);
    if (previous && session && sameSession(previous.session, session)) {
      // The route listener can already have invalidated the library before the
      // new URL commits. A repeated account bind must not restore the old route.
      if (owner.mainFrame === previous.frame && !previous.frame.detached) return;
      this.release(owner);
    } else if (previous) {
      for (const [peer, binding] of this.bindings) {
        if (sameSession(binding.session, previous.session)) {
          this.release(peer);
          if (peer !== owner) this.notify(peer, 'session');
        }
      }
    }
    if (session) this.bindLibrary(owner, session, libraryId);
    this.notify(owner, 'session');
  }

  private request<T>(owner: WebContents, operation: (binding: LibraryBinding) => Promise<T>) {
    const binding = this.bindings.get(owner);
    return this.enqueue(async () => {
      if (!this.current(owner, binding)) throw new Error('History session expired');
      const result = await operation(binding);
      if (!this.current(owner, binding)) throw new Error('History session expired');
      return result;
    });
  }

  list(owner: WebContents, input: BrowserHistoryQuery = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || (input.query !== undefined && (typeof input.query !== 'string' || input.query.length > 16384))
      || (input.cursor != null && (!Number.isSafeInteger(input.cursor.id) || !Number.isSafeInteger(input.cursor.visitedAt)))) throw new Error('Invalid history query');
    return this.request(owner, binding => this.store.list(binding.scope, input));
  }

  suggest(owner: WebContents, query: string) {
    if (typeof query !== 'string') throw new Error('Invalid history query');
    return this.request(owner, async binding => {
      if (query.length > 2048) return [];
      const visits = await this.store.suggest(binding.scope, query);
      return visits.map(({ id, ...row }) => ({ ...row, removeToken: binding.suggestionTokenPrefix + id }));
    });
  }

  removeSuggestion(owner: WebContents, token: string) {
    return this.request(owner, async binding => {
      if (typeof token !== 'string' || token.length > 64 || !token.startsWith(binding.suggestionTokenPrefix)) {
        throw new Error('History selection expired');
      }
      const selected = token.slice(binding.suggestionTokenPrefix.length);
      const id = Number(selected);
      if (!Number.isSafeInteger(id) || id <= 0 || String(id) !== selected) throw new Error('Invalid visit');
      const count = await this.store.removeSuggestion(binding.scope, id);
      if (count) this.changed(binding.scope);
      return count;
    });
  }

  remove(owner: WebContents, id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid visit');
    return this.request(owner, async binding => {
      const count = await this.store.remove(binding.scope, id);
      if (count) this.changed(binding.scope);
      return count;
    });
  }

  previewClear(owner: WebContents, range: BrowserHistoryRange) {
    if (!['hour', 'today', 'all'].includes(range)) throw new Error('Invalid history range');
    return this.request(owner, async binding => {
      const cutoff = await this.store.preview(binding.scope, range);
      const token = randomUUID();
      if (binding.previews.size >= 64) binding.previews.delete(binding.previews.keys().next().value!);
      binding.previews.set(token, cutoff);
      return { token, count: cutoff.count };
    });
  }

  clear(owner: WebContents, token: string) {
    return this.request(owner, async binding => {
      const cutoff = binding.previews.get(token);
      if (!cutoff) throw new Error('History selection expired');
      binding.previews.delete(token);
      const count = await this.store.clear(binding.scope, cutoff);
      if (count) this.changed(binding.scope);
      return count;
    });
  }

  createRecorder(owner: WebContents) {
    // Keep the tab's original library across navigation, including an A-B-A switch.
    const frame = owner.mainFrame;
    const libraryId = workspaceLibraryId(frame.url);
    const initial = this.bindings.get(owner);
    let binding = this.current(owner, initial) ? initial : undefined;
    const initialGeneration = this.generations.get(owner) ?? 0;
    let visit: { url: string; id: number; iconUrl: string } | null = null;
    const write = (operation: (scope: string) => Promise<number>) => {
      if (this.closing || !this.current(owner, binding)) return;
      void this.enqueue(async () => {
        if (this.current(owner, binding) && await operation(binding.scope)) this.changed(binding.scope);
      }).catch(() => runtimeLogger.warn('Browser history write failed'));
    };
    const update = (target: typeof visit, field: 'title' | 'iconUrl', value: string) => {
      if (target && value) write(scope => target.id ? this.store.update(scope, target.id, field, value) : Promise.resolve(0));
    };
    return {
      hasSession: () => !this.closing && this.current(owner, binding),
      start: () => {
        // A restored tab can be created before the trusted workspace finishes its first
        // account bind. Only a navigation started after that bind can acquire it.
        const next = this.bindings.get(owner);
        if (!binding && this.current(owner, next) && next.generation === initialGeneration + 1
          && next.frame === frame && next.libraryId === libraryId) {
          binding = next;
          visit = null;
        }
      },
      commit: (raw: string, eligible: boolean, title = '', sameDocument = false) => {
        const page = eligible && browserHistoryUrl(raw);
        if (!page) { visit = null; return; }
        if (visit?.url === page.url) return;
        const iconUrl = sameDocument ? visit?.iconUrl ?? '' : '';
        const current = { url: page.url, id: 0, iconUrl };
        visit = current;
        const at = Date.now();
        write(async scope => {
          try {
            current.id = await this.store.insert(scope, page.url, page.domain, at, title.slice(0, 2048), iconUrl);
            return current.id;
          } catch (error) {
            if (visit === current) visit = null;
            throw error;
          }
        });
      },
      title: (raw: string, title: string) => {
        if (visit && browserHistoryUrl(raw)?.url === visit.url) update(visit, 'title', title.slice(0, 2048));
      },
      favicon: (raw: string) => {
        const target = visit;
        if (!target || browserHistoryUrl(raw)?.url !== target.url) return undefined;
        return (pixels: string) => {
          target.iconUrl = pixels;
          update(target, 'iconUrl', pixels);
        };
      },
    };
  }

  close() {
    if (!this.closing) {
      clearTimeout(this.timer);
      clearInterval(this.maintenance);
      this.closing = this.tail.then(async () => {
        clearTimeout(this.timer);
        this.bindings.clear();
        await this.store.close();
      });
    }
    return this.closing;
  }
}
