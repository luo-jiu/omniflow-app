import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { app } from 'electron';

const MESSAGES = {
  'platform-unsupported': '此设备不支持 macOS 资料库验证',
  'keychain-unavailable': '无法访问此设备的资料库密钥',
  'device-key-missing': '此设备没有已登记的资料库密钥，请使用原设备解锁',
  'authentication-unavailable': 'macOS 系统验证当前不可用',
  'authentication-cancelled': '已取消 macOS 系统验证',
  'authentication-failed': 'macOS 系统验证失败，请重试',
  'authentication-timeout': 'macOS 系统验证已超时，请重试',
  'invalid-input': '资料库验证请求无效',
} as const;

type KeyErrorCode = keyof typeof MESSAGES;

export class MacLibraryKeyError extends Error {
  constructor(readonly code: KeyErrorCode) {
    super(MESSAGES[code]);
    this.name = 'MacLibraryKeyError';
  }
}

type NativeKeyAddon = {
  getOrCreatePublicKey: (scope: Buffer) => Promise<Buffer>;
  signChallenge: (scope: Buffer, challenge: Buffer, reason?: string) => { result: Promise<Buffer>; cancel: () => void };
};

const require = createRequire(import.meta.url);
let addon: NativeKeyAddon | undefined;

function loadAddon() {
  if (process.platform !== 'darwin') throw new MacLibraryKeyError('platform-unsupported');
  if (addon) return addon;
  const resource = app.isPackaged
    ? path.join(process.resourcesPath, 'library-access-key')
    : path.join(app.getAppPath(), 'build/native/library-access-key', `darwin-${process.arch}`);
  try {
    const native: NativeKeyAddon = require(path.join(resource, 'library-access-key.node'));
    if (typeof native.getOrCreatePublicKey !== 'function' || typeof native.signChallenge !== 'function') {
      throw new MacLibraryKeyError('keychain-unavailable');
    }
    addon = native;
    return native;
  } catch {
    throw new MacLibraryKeyError('keychain-unavailable');
  }
}

function keyScope(scopeKey: string) {
  if (typeof scopeKey !== 'string' || !scopeKey || scopeKey.length > 4096) throw new MacLibraryKeyError('invalid-input');
  return createHash('sha256').update(app.isPackaged ? 'release\0' : 'development\0').update(scopeKey).digest();
}

function mappedError(cause: unknown) {
  if (cause instanceof MacLibraryKeyError) return cause;
  const code = typeof cause === 'string' ? cause : (cause as { code?: unknown } | null)?.code;
  return new MacLibraryKeyError(typeof code === 'string' && Object.prototype.hasOwnProperty.call(MESSAGES, code)
    ? code as KeyErrorCode : 'keychain-unavailable');
}

/** Enrollment alone can create a key. The private half stays in the Keychain. */
export async function loadMacLibraryKey(scopeKey: string): Promise<{ publicKey: string }> {
  try {
    const bytes = await loadAddon().getOrCreatePublicKey(keyScope(scopeKey));
    if (!Buffer.isBuffer(bytes) || bytes.length !== 65 || bytes[0] !== 4) throw new MacLibraryKeyError('keychain-unavailable');
    return { publicKey: bytes.toString('base64') };
  } catch (cause) {
    throw mappedError(cause);
  }
}

/** Signs only with an existing device key, after macOS affirms fresh local presence. */
export async function signMacLibraryChallenge(scopeKey: string, challenge: Buffer, signal?: AbortSignal, reason?: string): Promise<string> {
  if (!Buffer.isBuffer(challenge) || challenge.length < 32 || challenge.length > 2048) throw new MacLibraryKeyError('invalid-input');
  if (signal?.aborted) throw new MacLibraryKeyError('authentication-cancelled');
  try {
    const addon = loadAddon();
    const scope = keyScope(scopeKey);
    const operation = reason ? addon.signChallenge(scope, challenge, reason) : addon.signChallenge(scope, challenge);
    signal?.addEventListener('abort', operation.cancel, { once: true });
    try {
      const signature = await operation.result;
      if (signal?.aborted) throw new MacLibraryKeyError('authentication-cancelled');
      if (!Buffer.isBuffer(signature) || signature.length < 8 || signature.length > 72 || signature[0] !== 0x30) {
        throw new MacLibraryKeyError('keychain-unavailable');
      }
      return signature.toString('base64');
    } finally {
      signal?.removeEventListener('abort', operation.cancel);
    }
  } catch (cause) {
    if (signal?.aborted) throw new MacLibraryKeyError('authentication-cancelled');
    throw mappedError(cause);
  }
}
