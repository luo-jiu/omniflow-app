import { net, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import type { PreferenceSession, PreferenceSnapshot, PreferenceSaveResult } from '../../src/shared/account-preference-bridge';
import { isAppLocale } from '../../src/shared/i18n/locale';
import { workspaceLibraryId } from './workspaceLibraryRoute';
import { mergeUserPreferencesIntoExt, readRawUserLanguage, type UserPreferences } from '../../src/shared/user-preferences';

type Listener = (snapshot: PreferenceSnapshot) => void;
type Profile = { id: number; ext: string | null };
type ProfileResponse = { profile?: Profile; expired?: boolean };
type ProfileRequest = (session: PreferenceSession, ext?: string) => Promise<ProfileResponse>;
type AccountQueue = {
  snapshot: PreferenceSnapshot;
  listeners: Set<Listener>;
  queue: Promise<unknown>;
  jobs: number;
};

function sessionKey({ id, token, username }: PreferenceSession) {
  return JSON.stringify([id, token, username]);
}

export function createAccountPreferenceCoordinator(request: ProfileRequest) {
  const accounts = new Map<string, AccountQueue>();
  let revision = 0;

  function get(session: PreferenceSession) {
    const key = sessionKey(session);
    let account = accounts.get(key);
    if (!account) {
      account = { snapshot: { revision: 0, pending: null }, listeners: new Set(), queue: Promise.resolve(), jobs: 0 };
      accounts.set(key, account);
    }
    return account;
  }

  function release(session: PreferenceSession, account: AccountQueue) {
    if (!account.jobs && !account.listeners.size) accounts.delete(sessionKey(session));
  }

  function publish(account: AccountQueue, fields: Omit<PreferenceSnapshot, 'revision'>) {
    account.snapshot = { ...fields, revision: ++revision };
    for (const listener of account.listeners) listener(account.snapshot);
  }

  async function read(session: PreferenceSession, ext?: string) {
    try {
      const result = await request(session, ext);
      if (result.profile?.id === session.id) return result;
      return { expired: result.expired };
    } catch {
      return {};
    }
  }

  return {
    bind(session: PreferenceSession, listener: Listener) {
      const account = get(session);
      account.listeners.add(listener);
      return {
        snapshot: account.snapshot,
        dispose: () => {
          account.listeners.delete(listener);
          release(session, account);
        },
      };
    },
    save(session: PreferenceSession, patch: UserPreferences, selectionId?: string): Promise<PreferenceSaveResult> {
      const account = get(session);
      account.jobs += 1;
      if (patch.language && selectionId) {
        publish(account, {
          pending: { id: selectionId, locale: patch.language },
          confirmation: account.snapshot.confirmation,
        });
      }
      const latest = () => !selectionId || account.snapshot.pending?.id === selectionId;
      const run = account.queue.then(async () => {
        if (!latest()) return { saved: true };
        const before = await read(session);
        if (!latest()) return { saved: true };
        let response: ProfileResponse = before;
        let confirmed = before.profile;
        let saved = false;
        if (before.profile) {
          const ext = mergeUserPreferencesIntoExt(before.profile.ext, patch);
          response = await read(session, ext);
          saved = Boolean(response.profile);
          if (response.profile) {
            confirmed = response.profile;
          } else if (!response.expired && selectionId) {
            // A lost HTTP acknowledgement can leave the PUT committed. Read the
            // profile after the attempted write ends, before allowing the next write.
            const after = await read(session);
            confirmed = after.profile ?? confirmed;
            saved = Boolean(after.profile && readRawUserLanguage(after.profile.ext) === patch.language);
          }
        }
        const finishesSelection = Boolean(selectionId && latest());
        if (confirmed || finishesSelection) {
          publish(account, {
            pending: finishesSelection ? null : account.snapshot.pending,
            ...(confirmed
              ? { confirmation: { revision: revision + 1, ext: confirmed.ext } }
              : { confirmation: account.snapshot.confirmation }),
            ...(finishesSelection && !saved ? { failedSelection: selectionId } : {}),
          });
        }
        return { saved: saved || Boolean(selectionId && !finishesSelection), expired: response.expired };
      }).finally(() => {
        account.jobs -= 1;
        release(session, account);
      });
      account.queue = run.catch(() => undefined);
      return run;
    },
  };
}

export function createDesktopAccountPreferences(baseUrl: string) {
  const url = baseUrl.replace(/\/+$/, '') + '/v1/user/me';
  return createAccountPreferenceCoordinator(async (session, ext) => {
    const response = await net.fetch(url, {
      method: ext === undefined ? 'GET' : 'PUT',
      headers: { Authorization: `Bearer ${session.token}`, username: session.username, 'Content-Type': 'application/json' },
      body: ext === undefined ? undefined : JSON.stringify({ ext }),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    const body = await response.json().catch(() => undefined);
    if (response.status === 401 || body?.code === 'A00200') return { expired: true };
    if (!response.ok || (body?.code !== '0' && body?.code !== 0 && body?.success !== true)) return {};
    const profile = body.data;
    if (!profile || profile.id !== session.id || (profile.ext != null && typeof profile.ext !== 'string')) return {};
    return { profile: { id: profile.id, ext: profile.ext ?? null } };
  });
}

function validSession(value: unknown): value is PreferenceSession {
  const session = value as Partial<PreferenceSession> | null;
  return Boolean(session && typeof session.id === 'number' && Number.isSafeInteger(session.id) && session.id > 0
    && typeof session.username === 'string' && session.username.length > 0 && session.username.length <= 512
    && typeof session.token === 'string' && session.token.length > 0 && session.token.length <= 16_384);
}

const preferenceFields = {
  language: isAppLocale,
  theme: (value: unknown) => value === 'light' || value === 'dark' || value === 'system',
  fileTreeShowSuffix: (value: unknown) => typeof value === 'boolean',
  autoImportEnabled: (value: unknown) => typeof value === 'boolean',
  autoImportWatchDirectory: (value: unknown) => typeof value === 'string' && value.length <= 16_384,
};

function validPatch(value: unknown): value is UserPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const fields = Object.entries(value);
  return fields.length > 0 && fields.every(([key, field]) =>
    Object.prototype.hasOwnProperty.call(preferenceFields, key) && preferenceFields[key as keyof UserPreferences](field));
}

export function bindAccountPreferences(
  window: BrowserWindow,
  trusted: (event: IpcMainInvokeEvent) => boolean,
  preferences: ReturnType<typeof createAccountPreferenceCoordinator>,
  history?: {
    bind: (owner: Electron.WebContents, session: PreferenceSession | null) => void;
    setLibrary: (owner: Electron.WebContents, libraryId: number | null) => void;
    release: (owner: Electron.WebContents) => void;
  },
) {
  const contents = window.webContents;
  let boundSession: PreferenceSession | undefined;
  let dispose: (() => void) | undefined;
  const detach = () => {
    dispose?.();
    dispose = undefined;
    boundSession = undefined;
  };
  const releaseDocument = () => { detach(); history?.release(contents); };
  window.once('closed', releaseDocument);
  contents.on('render-process-gone', releaseDocument);
  contents.on('did-start-navigation', event => {
    if (!event.isMainFrame) return;
    if (!event.isSameDocument) releaseDocument();
    else if (boundSession && workspaceLibraryId(event.url) !== workspaceLibraryId(contents.mainFrame.url)) {
      history?.setLibrary(contents, null);
    }
  });
  contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (isMainFrame && boundSession) history?.setLibrary(contents, workspaceLibraryId(url));
  });
  contents.ipc.handle('account-preferences:bind', (event, session: unknown) => {
    if (!trusted(event)) return null;
    detach();
    if (!validSession(session)) {
      history?.bind(contents, null);
      return null;
    }
    history?.bind(contents, session);
    boundSession = session;
    const frame = event.senderFrame;
    const binding = preferences.bind(session, snapshot => {
      if (!contents.isDestroyed() && frame && !frame.detached && frame === contents.mainFrame) {
        try { frame.send('account-preferences:changed', snapshot); }
        catch { detach(); }
      }
    });
    dispose = binding.dispose;
    return binding.snapshot;
  });
  contents.ipc.handle('account-preferences:save', (event, session: unknown, patch: unknown, selectionId: unknown) => {
    if (!trusted(event) || !validSession(session) || !boundSession || sessionKey(session) !== sessionKey(boundSession)
      || !validPatch(patch)) return { saved: false };
    if (patch.language) {
      if (typeof selectionId !== 'string' || !/^[\da-f-]{36}$/i.test(selectionId) || Object.keys(patch).length !== 1) return { saved: false };
      return preferences.save(session, patch, selectionId);
    }
    if (selectionId !== undefined) return { saved: false };
    return preferences.save(session, patch);
  });
}
