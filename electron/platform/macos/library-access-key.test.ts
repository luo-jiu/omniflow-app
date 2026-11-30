import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ getOrCreatePublicKey: vi.fn(), signChallenge: vi.fn() }));
const loadNative = vi.hoisted(() => vi.fn(() => native));

vi.mock('node:module', async importOriginal => ({
  ...await importOriginal<typeof import('node:module')>(),
  createRequire: () => loadNative,
}));
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '/test/omniflow' } }));

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;

beforeEach(() => {
  Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'darwin' });
  vi.resetAllMocks();
  loadNative.mockReturnValue(native);
});

afterEach(() => {
  Object.defineProperty(process, 'platform', originalPlatform);
});

it('registers only a SEC1 public key and passes a hashed account scope to the addon', async () => {
  const { loadMacLibraryKey } = await import('./library-access-key');
  const rawPublicKey = Buffer.concat([Buffer.of(4), Buffer.alloc(64, 2)]);
  native.getOrCreatePublicKey.mockResolvedValue(rawPublicKey);

  await expect(loadMacLibraryKey('original-backend-account')).resolves.toEqual({ publicKey: rawPublicKey.toString('base64') });
  await loadMacLibraryKey('original-backend-account');
  await loadMacLibraryKey('different-backend-account');
  const [first, repeated, other] = native.getOrCreatePublicKey.mock.calls.map(call => call[0]);
  expect(first).toHaveLength(32);
  expect(repeated).toEqual(first);
  expect(other).not.toEqual(first);
});

it('invalidates native auth and discards a signature that arrives after relock', async () => {
  const { signMacLibraryChallenge } = await import('./library-access-key');
  const cancel = vi.fn();
  let settle!: (value: Buffer) => void;
  const result = new Promise<Buffer>(resolve => { settle = resolve; });
  native.signChallenge.mockReturnValue({ result, cancel });
  const screen = new AbortController();
  const challenge = Buffer.alloc(32, 5);

  const proof = signMacLibraryChallenge('test-account', challenge, screen.signal);
  screen.abort();
  expect(cancel).toHaveBeenCalledOnce();
  settle(Buffer.from([0x30, 6, 2, 1, 1, 2, 1, 1]));
  await expect(proof).rejects.toMatchObject({ code: 'authentication-cancelled' });
  expect(native.signChallenge).toHaveBeenCalledWith(expect.any(Buffer), challenge);
  expect(native.getOrCreatePublicKey).not.toHaveBeenCalled();
});

it('reports a missing signing key and never falls back to enrollment', async () => {
  const { signMacLibraryChallenge } = await import('./library-access-key');
  native.signChallenge.mockImplementation(() => ({ result: Promise.reject('device-key-missing'), cancel: vi.fn() }));

  await expect(signMacLibraryChallenge('account', Buffer.alloc(32))).rejects.toMatchObject({ code: 'device-key-missing' });
  expect(native.getOrCreatePublicKey).not.toHaveBeenCalled();
});
