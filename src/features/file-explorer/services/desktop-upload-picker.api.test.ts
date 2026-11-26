import { afterEach, describe, expect, it, vi } from 'vitest';
import { toDroppedUploadCandidate } from './desktop-upload-picker.api';

afterEach(() => vi.unstubAllGlobals());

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
