import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { AI_SERVICE_STORE_UNAVAILABLE } from '@/shared/ai-service-errors';
import { getTranslator } from '@/shared/i18n';
import { fetchAIServiceProfiles, saveAIServiceProfile } from './ai-service.api';

vi.mock('@/features/user/preferences/app-language', () => ({ getCurrentAppLanguage: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

describe('AI service store errors', () => {
  it.each(['zh-CN', 'en-US'] as const)('localizes read and save failures in %s', async locale => {
    vi.mocked(getCurrentAppLanguage).mockReturnValue(locale);
    const message = getTranslator(locale)('ai-service.loadFailed');
    const list = vi.fn().mockRejectedValue(new Error(AI_SERVICE_STORE_UNAVAILABLE));
    const save = vi.fn().mockRejectedValue(new Error(
      `Error invoking remote method 'ai-service:save': Error: ${AI_SERVICE_STORE_UNAVAILABLE}`,
    ));
    vi.stubGlobal('window', { electronAIService: { list, save } });
    await expect(fetchAIServiceProfiles()).rejects.toEqual(new Error(message));
    await expect(saveAIServiceProfile({ name: 'Sample', providerType: 'local', baseUrl: 'http://localhost' }))
      .rejects.toEqual(new Error(message));
  });

  it('preserves unrelated errors', async () => {
    const denied = new Error('forbidden');
    vi.stubGlobal('window', { electronAIService: { list: vi.fn().mockRejectedValue(denied) } });
    await expect(fetchAIServiceProfiles()).rejects.toBe(denied);
  });
});
