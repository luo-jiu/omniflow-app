import { afterEach, describe, expect, it, vi } from 'vitest';
import { discardWallpaper, importWallpaper, readWallpaper } from './wallpaper-image';

const photo = new File([Uint8Array.of(0xff, 0xd8, 0xff)], 'photo.jpg', { type: 'image/jpeg' });

function setup(width = 5120, height = 2880) {
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  vi.stubGlobal('Image', class {
    naturalWidth = width;
    naturalHeight = height;
    onload!: () => void;
    set src(_value: string) { queueMicrotask(this.onload); }
  });
  const closeBitmap = vi.fn();
  const decode = vi.fn(async (_source: File, options: ImageBitmapOptions) =>
    ({ width: options.resizeWidth, height: options.resizeHeight, close: closeBitmap }));
  vi.stubGlobal('createImageBitmap', decode);
  const encoded = new Blob(['static pixels'], { type: 'image/webp' });
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() { return { drawImage: vi.fn() }; }
    async convertToBlob() { return encoded; }
  });
  const records = new Map<string, Blob>();
  const store = {
    add(value: Blob, id: string) { records.set(id, value); return { result: id }; },
    get(id: string) { return { result: records.get(id) }; },
    delete(id: string) { records.delete(id); return { result: undefined }; },
  };
  const db = {
    close: vi.fn(),
    error: null as Error | null,
    transaction() {
      const tx = { objectStore: () => store, oncomplete: vi.fn(), onabort: vi.fn(), error: this.error };
      queueMicrotask(() => tx.error ? tx.onabort() : tx.oncomplete());
      return tx;
    },
  };
  vi.stubGlobal('indexedDB', { open() {
    const req = { result: db, onsuccess: vi.fn() };
    queueMicrotask(() => req.onsuccess());
    return req;
  } });
  return { db, records, decode, encoded, closeBitmap, revoke };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('local wallpaper storage', () => {
  it('stores only the resized static copy under a random key and can discard it', async () => {
    const { db, records, decode, encoded, closeBitmap, revoke } = setup();
    const id = await importWallpaper(photo);
    expect(id).toMatch(/^[a-f0-9-]{36}$/);
    expect(records.size).toBe(1);
    expect(await readWallpaper(id)).toBe(encoded);
    expect(decode).toHaveBeenCalledWith(photo, { resizeWidth: 2560, resizeHeight: 1440, resizeQuality: 'high' });
    expect(closeBitmap).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledOnce();
    await discardWallpaper(id);
    expect(await readWallpaper(id)).toBeUndefined();
    expect(db.close).toHaveBeenCalledTimes(4);
  });

  it('does not accept a renamed SVG, an empty source or invalid cached content', async () => {
    const { records, decode, revoke } = setup();
    const renamed = new File(['<svg/>'], 'renamed.png', { type: 'image/png' });
    await expect(importWallpaper(renamed)).rejects.toThrow('format');
    await expect(importWallpaper(new File([], 'empty.png'))).rejects.toThrow('size');
    expect(revoke).not.toHaveBeenCalled();
    expect(decode).not.toHaveBeenCalled();
    records.set('bad', renamed);
    expect(await readWallpaper('bad')).toBeUndefined();
  });

  it.each([[17_000, 1], [8000, 6100]])('checks dimensions before decoding %i × %i', async (w, h) => {
    const { decode, revoke } = setup(w, h);
    await expect(importWallpaper(photo)).rejects.toThrow('dimensions');
    expect(decode).not.toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledOnce();
  });

  it('releases temporary resources and skips storage when encoding fails', async () => {
    const { closeBitmap, revoke, records } = setup();
    vi.spyOn(OffscreenCanvas.prototype, 'convertToBlob').mockResolvedValue(new Blob());
    await expect(importWallpaper(photo)).rejects.toThrow('encoding');
    expect(closeBitmap).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledOnce();
    expect(records.size).toBe(0);
  });

  it('does not upscale a small image or report success after a transaction abort', async () => {
    const { db, decode } = setup(123, 321);
    db.error = new Error('Quota exceeded');
    await expect(importWallpaper(photo)).rejects.toThrow('Quota exceeded');
    expect(decode).toHaveBeenCalledWith(photo, expect.objectContaining({ resizeWidth: 123, resizeHeight: 321 }));
    expect(db.close).toHaveBeenCalledOnce();
  });
});
