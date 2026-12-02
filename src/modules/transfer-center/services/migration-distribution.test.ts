import { afterEach, expect, it, vi } from 'vitest';
import { getStorageDistribution } from './migration.api';

vi.mock('@/config/api', () => ({ API_CONFIG: { BASE_URL: 'http://test.invalid/api' } }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => '', getUsername: () => '' } }));

afterEach(() => { vi.unstubAllGlobals(); });

it.each([
  { provider: 'local', file_count: 2, total_bytes: 15 },
  { provider: 'local', fileCount: 2, totalBytes: 15 },
])('reads the object count and bytes for migration from %j', async row => {
  const fetch = vi.fn().mockResolvedValue({ status: 200, body: { code: '0', data: { byProvider: [row] } } });
  vi.stubGlobal('window', { electronAPI: { fetch } });
  expect(await getStorageDistribution(3, 71)).toEqual([{ provider: 'local', fileCount: 2, totalBytes: 15 }]);
});
