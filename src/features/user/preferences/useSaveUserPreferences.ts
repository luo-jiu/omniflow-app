import { useAuth } from '@/hooks/useAuth';
import { clearAuthSessionAndDisposeWorkspaces } from '@/service/auth-session-release';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { UserPreferences } from './user-preferences';
import { currentPreferenceSession, samePreferenceSession } from './preference-session';

export function useSaveUserPreferences() {
  const { user } = useAuth();

  return async (patch: UserPreferences, selectionId?: string): Promise<boolean> => {
    const session = currentPreferenceSession(user);
    if (!session) return !user;
    try {
      const result = await window.electronAccountPreferences?.save(session, patch, selectionId);
      if (!samePreferenceSession(session)) return true;
      if (result?.expired) {
        await clearAuthSessionAndDisposeWorkspaces({ redirectToLogin: true, reason: 'account preference session expired', expectedSession: session });
      }
      return result?.saved === true;
    } catch (error) {
      runtimeLogger.warn('Failed to save user preferences', error);
      return false;
    }
  };
}
