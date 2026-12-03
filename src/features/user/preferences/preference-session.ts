import type { User } from '@/contexts/auth.context';
import type { PreferenceSession } from '@/shared/account-preference-bridge';
import { auth } from '@/utils/auth';

export function currentPreferenceSession(user: User | null): PreferenceSession | null {
  const token = auth.getToken();
  if (!user?.id || !token || auth.getUserInfo()?.id !== user.id || auth.getUsername() !== user.username) return null;
  return { id: user.id, username: user.username, token };
}

export function samePreferenceSession(session: PreferenceSession): boolean {
  return auth.getToken() === session.token && auth.getUserInfo()?.id === session.id && auth.getUsername() === session.username;
}
