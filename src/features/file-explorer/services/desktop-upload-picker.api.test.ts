import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectDroppedUploadCandidates, isSinglePathlessImageDrop, toDroppedUploadCandidate } from './desktop-upload-picker.api';

afterEach(() => vi.unstubAllGlobals());

it('requires an explicit empty native path for a single browser image or blank placeholder', () => {
  const empty = new File([], '');
  const image = new File(['bytes'], 'virtual.jpg', { type: 'image/jpeg' });
  vi.stubGlobal('window', {});
  expect(isSinglePathlessImageDrop([empty])).toBe(false);
  const getDroppedFilePath = vi.fn().mockReturnValue('');
  vi.stubGlobal('window', { electronAPI: { getDroppedFilePath } });
  expect(isSinglePathlessImageDrop([empty])).toBe(true);
  expect(isSinglePathlessImageDrop([image])).toBe(true);
  expect(isSinglePathlessImageDrop([empty, image])).toBe(false);
  expect(isSinglePathlessImageDrop([new File([], 'notes.txt', { type: 'text/plain' })])).toBe(false);
  expect(getDroppedFilePath).toHaveBeenCalledTimes(2);
  getDroppedFilePath.mockReturnValueOnce('/fixture/empty.jpg').mockReturnValueOnce(undefined);
  expect(isSinglePathlessImageDrop([empty])).toBe(false);
  expect(isSinglePathlessImageDrop([empty])).toBe(false);
});

it('preserves nested destinations and leaf file names for mixed folder and file drops', async () => {
  const roots = [new File([], 'Album'), new File(['notes'], 'notes.txt')];
  const collectDroppedUploadFiles = vi.fn().mockResolvedValue([
    { name: 'cover.jpg', size: 123, relativePath: 'Album/art/cover.jpg', localPath: '/tmp/Album/art/cover.jpg' },
    { name: 'notes.txt', size: 5, type: 'text/plain', relativePath: 'notes.txt', localPath: '/tmp/notes.txt' },
  ]);
  vi.stubGlobal('window', { electronAPI: { collectDroppedUploadFiles } });

  await expect(collectDroppedUploadCandidates(roots)).resolves.toEqual([
    { relativePath: 'Album/art/cover.jpg', file: { name: 'cover.jpg', path: '/tmp/Album/art/cover.jpg', size: 123, type: '' } },
    { relativePath: 'notes.txt', file: { name: 'notes.txt', path: '/tmp/notes.txt', size: 5, type: 'text/plain' } },
  ]);
  expect(collectDroppedUploadFiles).toHaveBeenCalledWith(roots);
});

describe('toDroppedUploadCandidate', () => {
  it('carries the native path and preserves upload metadata for a dropped file', () => {
    const file = new File(['test'], 'file.txt', { type: 'text/plain' });
    Object.defineProperty(file, 'webkitRelativePath', { value: 'folder\\file.txt' });
    const getDroppedFilePath = vi.fn(() => '/local/folder/file.txt');
    vi.stubGlobal('window', { electronAPI: { getDroppedFilePath } });

    expect(toDroppedUploadCandidate(file)).toEqual({
      file: { name: 'file.txt', size: 4, type: 'text/plain', path: '/local/folder/file.txt' },
      relativePath: 'folder/file.txt',
    });
    expect(getDroppedFilePath).toHaveBeenCalledWith(file);
  });

  it('uses the original File in a browser or older preload', () => {
    const file = new File(['test'], 'file.txt');
    vi.stubGlobal('window', {});

    const candidate = toDroppedUploadCandidate(file);
    expect(candidate.file).toBe(file);
    expect(candidate.relativePath).toBe('file.txt');
  });

  it('preserves the bridge result for a File with no disk backing', () => {
    const file = new File(['test'], 'file.txt');
    vi.stubGlobal('window', { electronAPI: { getDroppedFilePath: () => '' } });

    expect(toDroppedUploadCandidate(file).file).toMatchObject({ path: '' });
  });
});
