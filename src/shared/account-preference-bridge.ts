import type { AppLocale } from './i18n/locale';
import type { UserPreferences } from './user-preferences';

export interface PreferenceSession {
  id: number;
  username: string;
  token: string;
}

export interface LanguageSelection {
  id: string;
  locale: AppLocale;
}

export interface PreferenceSnapshot {
  revision: number;
  pending: LanguageSelection | null;
  confirmation?: { revision: number; ext: string | null };
  failedSelection?: string;
}

export interface PreferenceSaveResult {
  saved: boolean;
  expired?: boolean;
}

export interface AccountPreferenceBridge {
  bind(session: PreferenceSession | null): Promise<PreferenceSnapshot | null>;
  subscribe(listener: (snapshot: PreferenceSnapshot) => void): () => void;
  save(session: PreferenceSession, patch: UserPreferences, selectionId?: string): Promise<PreferenceSaveResult>;
}
