import type { AIServiceProviderType } from '../ai-service-provider-types';

export function usesNonThinkingDeepSeekTools(
  connection: { baseUrl: string; providerType: AIServiceProviderType },
  model: string,
): boolean {
  if (connection.providerType !== 'deepseek' || (model !== 'deepseek-flash' && model !== 'deepseek-v4-pro')) {
    return false;
  }
  try {
    const url = new URL(connection.baseUrl);
    const pathname = url.pathname.replace(/\/+$/, '');
    return url.origin === 'https://api.deepseek.com'
      && !url.username && !url.password && !url.search && !url.hash
      && (pathname === '' || pathname === '/v1');
  } catch {
    return false;
  }
}
