import { API_CONFIG } from '@/config/api';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { getTranslator } from '@/shared/i18n';
import { auth } from '@/utils/auth';

// Return only guard functions. Credentials never go into task metadata, IPC events or errors.
export function captureUploadOwner() {
  const backend = API_CONFIG.BASE_URL;
  const token = typeof localStorage === 'undefined' ? null : auth.getToken();
  const username = typeof localStorage === 'undefined' ? null : auth.getUsername();
  const current = () => backend === API_CONFIG.BASE_URL
    && token === (typeof localStorage === 'undefined' ? null : auth.getToken())
    && username === (typeof localStorage === 'undefined' ? null : auth.getUsername());
  return {
    current,
    assert() {
      if (current()) return;
      const message = getTranslator(getCurrentAppLanguage())('upload.feedback.sessionChanged');
      throw Object.assign(new Error(message), { retryable: false });
    },
  };
}
