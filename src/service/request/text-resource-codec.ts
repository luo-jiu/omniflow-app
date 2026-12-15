export function decodeBase64(body: string): Uint8Array<ArrayBuffer> {
  const native = (Uint8Array as typeof Uint8Array & { fromBase64?: (input: string) => Uint8Array<ArrayBuffer> }).fromBase64;
  if (native) return native(body);
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function textRevision(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return 'sha256:' + Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

export interface DecodedTextResource {
  content: string;
  revision: string | null;
}

export async function decodeTextResource(body: string, hash: boolean): Promise<DecodedTextResource> {
  const bytes = decodeBase64(body);
  const content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  // Valid UTF-8 including the original BOM and line endings round-trips byte for byte.
  const revision = hash ? await textRevision(bytes).catch(() => null) : null;
  return { content, revision };
}
