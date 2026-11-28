import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchGalleryThumbnail } from './gallery-thumbnail.api';

const { ipcRequestBinary } = vi.hoisted(() => ({ ipcRequestBinary: vi.fn() }));

vi.mock('@/service/request/ipcRequest', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/service/request/ipcRequest')>(),
  ipcRequestBinary,
}));

beforeEach(() => ipcRequestBinary.mockReset());

describe('gallery thumbnail request', () => {
  it('decodes the authorized binary response with a fixed size limit', async () => {
    ipcRequestBinary.mockResolvedValue({ status: 200, headers: { 'content-type': 'image/jpeg' }, base64: 'AQID' });
    const thumbnail = await fetchGalleryThumbnail(3, 42);
    expect(ipcRequestBinary).toHaveBeenCalledWith('/v1/nodes/42/library/3/thumbnail', 1024 * 1024);
    expect(thumbnail?.type).toBe('image/jpeg');
    expect(new Uint8Array(await thumbnail!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('requests and accepts the larger cover response only when the server supports the variant', async () => {
    const response = { status: 200, headers: { 'content-type': 'image/png' }, base64: 'AQID' };
    ipcRequestBinary.mockResolvedValueOnce(response).mockResolvedValueOnce({
      ...response,
      headers: { ...response.headers, 'x-thumbnail-variant': 'cover' },
    });

    await expect(fetchGalleryThumbnail(3, 42, 'cover')).resolves.toBeNull();
    await expect(fetchGalleryThumbnail(3, 42, 'cover')).resolves.toMatchObject({ size: 3, type: 'image/png' });
    expect(ipcRequestBinary).toHaveBeenLastCalledWith('/v1/nodes/42/library/3/thumbnail?variant=cover', 2 * 1024 * 1024);
  });

  it.each([ [413, 'application/json'], [415, 'application/json'], [404, 'text/plain; charset=utf-8'] ])(
    'allows the existing preview path on %s %s', async (status, contentType) => {
      ipcRequestBinary.mockResolvedValue({ status, headers: { 'content-type': contentType } });
      await expect(fetchGalleryThumbnail(3, 42)).resolves.toBeNull();
    },
  );

  it('keeps errors for missing nodes and invalid image bodies retryable', async () => {
    ipcRequestBinary.mockResolvedValueOnce({ status: 404, headers: { 'content-type': 'application/json' } });
    await expect(fetchGalleryThumbnail(3, 42)).rejects.toMatchObject({ status: 404 });
    ipcRequestBinary.mockResolvedValueOnce({ status: 200, headers: { 'content-type': 'image/png' }, base64: 'AQID', truncated: true });
    await expect(fetchGalleryThumbnail(3, 42)).rejects.toThrow('缩略图响应无效');
  });
});
