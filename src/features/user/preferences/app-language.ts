import { useSyncExternalStore } from 'react';
import { API_CONFIG } from '@/config/api';
import { DEFAULT_LOCALE, isAppLocale, type AppLocale } from '@/shared/i18n';
import { auth } from '@/utils/auth';
import type { User } from '@/contexts/auth.context';
import { readRawUserLanguage } from './user-preferences';
import type { LanguageSelection, PreferenceSession, PreferenceSnapshot } from '@/shared/account-preference-bridge';
import { currentPreferenceSession, samePreferenceSession } from './preference-session';

const legacyKey = 'app-language';
const migrationKey = 'app-language:migrated';
const anonymous = 'anonymous';
const accountScope = (user: User | null): string => user?.id
  ? `${API_CONFIG.BASE_URL}:user:${user.id}`
  : anonymous;
const cacheKey = (scope: string) => `${legacyKey}:confirmed:${scope}`;
const legacySelectionKey = (scope: string) => `${legacyKey}:selection:${scope}`;

type DesktopBinding = {
  session: PreferenceSession;
  revision: number;
  confirmation: number;
  pending: LanguageSelection | null;
  stop: () => void;
};
let boundScope: string | undefined;
let localSelection: LanguageSelection | undefined;
let desktopBinding: DesktopBinding | undefined;
let receiveProfile: ((user: User) => void) | undefined;
let notifyFailure: (() => void) | undefined;
let locale: AppLocale = DEFAULT_LOCALE;
const listeners = new Set<() => void>();

function fromCache(scope: string): AppLocale {
  const cached = localStorage.getItem(cacheKey(scope));
  return isAppLocale(cached) ? cached : DEFAULT_LOCALE;
}

function resolveLanguage(user: User | null, scope: string, bind = false): AppLocale {
  const explicit = readRawUserLanguage(user?.ext);
  const firstAccount = scope !== anonymous && localStorage.getItem(migrationKey) === null;
  if (bind && firstAccount) localStorage.setItem(migrationKey, scope);
  if (explicit !== undefined && scope !== anonymous) {
    const confirmed = isAppLocale(explicit) ? explicit : DEFAULT_LOCALE;
    if (bind) localStorage.setItem(cacheKey(scope), confirmed);
    return confirmed;
  }
  if (firstAccount && localStorage.getItem(cacheKey(scope)) === null) {
    const legacy = localStorage.getItem(legacyKey);
    if (isAppLocale(legacy)) {
      if (bind) localStorage.setItem(cacheKey(scope), legacy);
      return legacy;
    }
  }
  return fromCache(scope);
}

export function getCurrentAppLanguage(): AppLocale {
  if (typeof localStorage === 'undefined') return DEFAULT_LOCALE;
  if (boundScope !== undefined) return locale;
  const user = auth.getToken() ? auth.getUserInfo() as User | null : null;
  const scope = accountScope(user);
  if (scope === anonymous && localStorage.getItem(migrationKey) === null
    && localStorage.getItem(cacheKey(scope)) === null) {
    const legacy = localStorage.getItem(legacyKey);
    if (isAppLocale(legacy)) return legacy;
  }
  return resolveLanguage(user, scope);
}

function publish(next: AppLocale) {
  if (locale === next) return;
  locale = next;
  listeners.forEach(listener => listener());
}

function effectiveLanguage(scope: string) {
  return localSelection?.locale ?? desktopBinding?.pending?.locale ?? fromCache(scope);
}

function connectDesktop(session: PreferenceSession | null, scope: string) {
  const bridge = typeof window !== 'undefined' ? window.electronAccountPreferences : undefined;
  if (!bridge) return;
  if (session && desktopBinding?.session.id === session.id && desktopBinding.session.token === session.token
      && desktopBinding.session.username === session.username) return;
  if (!session && !desktopBinding) return;
  desktopBinding?.stop();
  desktopBinding = undefined;
  localSelection = undefined;
  if (!session) {
    void bridge.bind(null).catch(() => undefined);
    return;
  }

  const binding: DesktopBinding = { session, revision: -1, confirmation: -1, pending: null, stop: () => undefined };
  desktopBinding = binding;
  const receive = (snapshot: PreferenceSnapshot, notify = true) => {
    if (desktopBinding !== binding || boundScope !== scope || !samePreferenceSession(session) || snapshot.revision <= binding.revision) return;
    binding.revision = snapshot.revision;
    binding.pending = snapshot.pending;
    if (snapshot.pending?.id === localSelection?.id) localSelection = undefined;
    const confirmed = snapshot.confirmation;
    if (confirmed && confirmed.revision > binding.confirmation) {
      binding.confirmation = confirmed.revision;
      const cached = auth.getUserInfo() as User;
      const user = { ...cached, ext: confirmed.ext ?? undefined };
      resolveLanguage(user, scope, true);
      if (cached.ext !== user.ext) receiveProfile?.(user);
    }
    publish(effectiveLanguage(scope));
    if (notify && snapshot.failedSelection && !localSelection) notifyFailure?.();
  };
  binding.stop = bridge.subscribe(receive);
  void bridge.bind(session).then(snapshot => {
    if (snapshot) receive(snapshot, false);
  }).catch(() => undefined);
}

export function bindAppLanguage(user: User | null, onProfile?: (user: User) => void, onFailure?: () => void) {
  const scope = accountScope(user);
  if (boundScope !== scope) {
    boundScope = scope;
    localSelection = undefined;
  }
  receiveProfile = onProfile;
  notifyFailure = onFailure;
  const cached = auth.getToken() ? auth.getUserInfo() as User | null : null;
  resolveLanguage(cached && accountScope(cached) === scope ? cached : user, scope, true);
  // Discard preview state persisted by releases that tied the save to a renderer.
  localStorage.removeItem(legacySelectionKey(scope));
  connectDesktop(currentPreferenceSession(user), scope);
  publish(effectiveLanguage(scope));
}

function syncFromPeer(event: StorageEvent) {
  const scope = boundScope;
  if (!scope || event.key !== cacheKey(scope)) return;
  if (accountScope(auth.getToken() ? auth.getUserInfo() : null) !== scope) return;
  publish(effectiveLanguage(scope));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener('storage', syncFromPeer);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', syncFromPeer);
  };
}

export function useAppLanguage(): AppLocale {
  return useSyncExternalStore(subscribe, getCurrentAppLanguage, () => DEFAULT_LOCALE);
}

export async function chooseAppLanguage(
  user: User | null,
  next: AppLocale,
  save: (selectionId: string) => Promise<boolean>,
) {
  const scope = accountScope(user);
  if (boundScope !== scope) return;
  if (scope === anonymous) {
    if (auth.getToken()) return;
    localStorage.setItem(cacheKey(scope), next);
    publish(next);
    return;
  }
  const binding = desktopBinding;
  if (!binding) return;
  const selection = { id: crypto.randomUUID(), locale: next };
  localSelection = selection;
  publish(next);
  const saved = await save(selection.id);
  if (desktopBinding !== binding || localSelection?.id !== selection.id) return;
  localSelection = undefined;
  publish(effectiveLanguage(scope));
  if (!saved) notifyFailure?.();
}
