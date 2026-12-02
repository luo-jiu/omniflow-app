import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auth } from '@/utils/auth';
import type { User } from '@/contexts/auth.context';
import type { PreferenceSnapshot } from '@/shared/account-preference-bridge';
import { mergeUserPreferencesIntoExt } from './user-preferences';

const account: User = { id: 17, username: 'Test User' };
const nextAccount: User = { id: 18, username: 'Other User' };
const values = new Map<string, string>();

function setAccount(user: User) {
  auth.setToken(`test-session-${user.id}`);
  auth.setUserInfo(user);
}

beforeEach(() => {
  vi.resetModules();
  values.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});

afterEach(() => vi.unstubAllGlobals());

function desktop(initial: PreferenceSnapshot) {
  let listener!: (snapshot: PreferenceSnapshot) => void;
  vi.stubGlobal('window', { electronAccountPreferences: {
    bind: async () => initial,
    subscribe: (receive: typeof listener) => { listener = receive; return () => undefined; },
  } });
  return { emit: (snapshot: PreferenceSnapshot) => listener(snapshot), latestListener: () => listener };
}

describe('account display language', () => {
  it('migrates the legacy cache once and restores it for the original account on restart', async () => {
    localStorage.setItem('app-language', 'en-US');
    setAccount(account);
    const first = await import('./app-language');
    expect(first.getCurrentAppLanguage()).toBe('en-US');
    first.bindAppLanguage(account);
    expect(first.getCurrentAppLanguage()).toBe('en-US');

    vi.resetModules();
    const restarted = await import('./app-language');
    expect(restarted.getCurrentAppLanguage()).toBe('en-US');
    auth.clear();
    restarted.bindAppLanguage(null);
    expect(restarted.getCurrentAppLanguage()).toBe('zh-CN');
    setAccount(nextAccount);
    restarted.bindAppLanguage(nextAccount);
    expect(restarted.getCurrentAppLanguage()).toBe('zh-CN');
  });

  it('previews locally and settles from the published account result', async () => {
    const { bindAppLanguage, chooseAppLanguage, getCurrentAppLanguage } = await import('./app-language');
    setAccount(account);
    const { emit } = desktop({ revision: 0, pending: null });
    const failure = vi.fn();
    bindAppLanguage(account, user => auth.setUserInfo(user), failure);
    let finish!: (result: boolean) => void;
    let id = '';
    const action = (selectionId: string) => new Promise<boolean>(resolve => {
      id = selectionId;
      finish = resolve;
    });
    const save = chooseAppLanguage(account, 'en-US', action);
    expect(getCurrentAppLanguage()).toBe('en-US');
    emit({ revision: 1, pending: { id, locale: 'en-US' } });
    emit({ revision: 2, pending: null, failedSelection: id });
    finish(false);
    await save;
    expect(failure).toHaveBeenCalledOnce();
    expect(getCurrentAppLanguage()).toBe('zh-CN');
  });

  it('joins the desktop preview in a new renderer and ignores an older bind snapshot', async () => {
    const { bindAppLanguage, getCurrentAppLanguage } = await import('./app-language');
    setAccount(account);
    localStorage.setItem('app-language:selection:' + (await import('@/config/api')).API_CONFIG.BASE_URL + ':user:17', '{"id":"stale","locale":"zh-CN"}');
    const { emit } = desktop({ revision: 1, pending: { id: 'first', locale: 'en-US' } });
    bindAppLanguage(account, user => auth.setUserInfo(user));
    await Promise.resolve();
    expect(getCurrentAppLanguage()).toBe('en-US');
    expect([...values.keys()].some(key => key.includes(':selection:'))).toBe(false);
    emit({ revision: 3, pending: null, confirmation: { revision: 3, ext: '{"omniflowPreferencesV1":{"language":"en-US"}}' } });
    emit({ revision: 2, pending: { id: 'older', locale: 'zh-CN' } });
    expect(getCurrentAppLanguage()).toBe('en-US');
    expect(auth.getUserInfo().ext).toContain('en-US');
  });

  it('ignores a late save after the account changes', async () => {
    const { bindAppLanguage, chooseAppLanguage, getCurrentAppLanguage } = await import('./app-language');
    setAccount(account);
    const { latestListener } = desktop({ revision: 0, pending: null });
    bindAppLanguage(account);
    const stale = latestListener();
    let complete!: (saved: boolean) => void;
    const saving = chooseAppLanguage(account, 'en-US', () => new Promise(resolve => { complete = resolve; }));
    setAccount(nextAccount);
    bindAppLanguage(nextAccount);
    complete(true);
    await saving;
    stale({ revision: 2, pending: { id: 'stale', locale: 'en-US' } });
    expect(getCurrentAppLanguage()).toBe('zh-CN');
  });

  it.each([undefined, 'fr-FR', 'en-US'])('preserves the raw language %s and unrelated fields when changing theme', async language => {
    const raw = { language, futureOption: { enabled: true }, fileTreeShowSuffix: false };
    const ext = JSON.stringify({ omniflowPreferencesV1: raw, otherNamespace: [1] });
    const updated = mergeUserPreferencesIntoExt(ext, { theme: 'dark' });
    expect(JSON.parse(updated)).toStrictEqual({
      ...JSON.parse(ext),
      omniflowPreferencesV1: { ...JSON.parse(ext).omniflowPreferencesV1, theme: 'dark' },
    });
    if (language === 'fr-FR') {
      const { bindAppLanguage, getCurrentAppLanguage } = await import('./app-language');
      setAccount({ ...account, ext: updated });
      bindAppLanguage({ ...account, ext: updated });
      expect(getCurrentAppLanguage()).toBe('zh-CN');
    }
  });
});
