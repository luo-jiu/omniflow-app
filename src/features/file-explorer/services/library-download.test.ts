import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadUrlToDesktopPath, ensureDesktopDirectory, pickDownloadDirectoryFromDesktop } from './desktop-download.api';
import { fetchNodeDetailById, getAllDescendantsByNodeId, getFileLink, type NodeDetailDTO } from './file.api';
import { setDownloadConcurrency } from '../hooks/useDownloadConcurrency';
import { ArchiveDownloadBlocked, downloadLibraryNodes, MissingDownloadLink } from './library-download';

vi.mock('./desktop-download.api', () => ({
  downloadUrlToDesktopPath: vi.fn(), ensureDesktopDirectory: vi.fn(), pickDownloadDirectoryFromDesktop: vi.fn(),
}));
vi.mock('./file.api', () => ({
  fetchNodeDetailById: vi.fn(), getAllDescendantsByNodeId: vi.fn(), getFileLink: vi.fn(),
}));

const book: NodeDetailDTO = {
  libraryId: 3, id: 11, type: 'dir', parentId: 10, name: '卷一', builtInType: 'COMIC', archiveMode: 0,
};
const chapter: NodeDetailDTO = { ...book, parentId: book.id, id: 12, name: '第一话', builtInType: 'DEF' };
const page: NodeDetailDTO = { ...chapter, parentId: chapter.id, id: 13, type: 'file', name: '01', ext: 'png' };
const current = () => true;
const destinations = () => vi.mocked(downloadUrlToDesktopPath).mock.calls.map(call => call[2]);

beforeEach(() => {
  vi.resetAllMocks();
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key), setItem: (key: string, value: string) => store.set(key, value) });
  vi.mocked(pickDownloadDirectoryFromDesktop).mockResolvedValue({ canceled: false, directoryPath: '/out' });
  vi.mocked(getFileLink).mockImplementation(async id => 'https://test.invalid/' + id);
});

afterEach(() => vi.unstubAllGlobals());

describe('library downloads', () => {
  it('preserves nested original files, sidecars and empty folders for a single book', async () => {
    vi.mocked(fetchNodeDetailById).mockResolvedValue(book);
    vi.mocked(getAllDescendantsByNodeId).mockResolvedValue([
      page, book, chapter, { ...chapter, id: 14, name: '空' }, { ...page, parentId: book.id, id: 15, name: '说明', ext: '.txt' },
    ]);
    await expect(downloadLibraryNodes(3, [{ id: book.id }], current)).resolves.toEqual(['卷一']);
    expect(getAllDescendantsByNodeId).toHaveBeenCalledWith(book.id, 3);
    expect(vi.mocked(ensureDesktopDirectory).mock.calls).toEqual([['/out', '卷一'], ['/out', '卷一/第一话'], ['/out', '卷一/空']]);
    expect(destinations()).toEqual(['卷一/第一话/01.png', '卷一/说明.txt']);
    expect(vi.mocked(getFileLink).mock.calls).toEqual([[13, 3], [15, 3]]);
  });

  it.each(['parent first', 'child first'])('saves overlapping selections once under the outermost folder (%s)', async order => {
    vi.mocked(getAllDescendantsByNodeId).mockImplementation(async id => id === book.id ? [book, chapter, page] : [chapter, page]);
    const song = { id: 16, type: 'file' as const, name: 'song.flac' };
    const nested = [book, chapter, { ...page, name: '01.png' }];
    const selection = [...(order === 'parent first' ? nested : nested.reverse()), song, song];
    await expect(downloadLibraryNodes(3, selection, current)).resolves.toEqual(['卷一', 'song.flac']);
    expect(pickDownloadDirectoryFromDesktop).toHaveBeenCalledOnce();
    expect(vi.mocked(ensureDesktopDirectory).mock.calls).toEqual([['/out', '卷一'], ['/out', '卷一/第一话']]);
    expect(destinations()).toEqual(['卷一/第一话/01.png', 'song.flac']);
    expect(vi.mocked(getFileLink).mock.calls).toEqual([[13, 3], [16, 3]]);
  });

  it('checks archive policy for each source before merging duplicate selections', async () => {
    vi.mocked(getAllDescendantsByNodeId).mockResolvedValue([{ ...book, archiveMode: 1 }]);
    await expect(downloadLibraryNodes(3, [{ ...book, source: 'directory-tree' }, book], current))
      .rejects.toThrow(ArchiveDownloadBlocked);
    expect(ensureDesktopDirectory).not.toHaveBeenCalled();
  });

  it.each(['AUDIO', 'VIDEO', 'COMIC', 'ASMR', 'GALLERY'])('preflights a nested %s archive before any write', async builtInType => {
    vi.mocked(getAllDescendantsByNodeId).mockResolvedValue([book, { ...chapter, builtInType, archiveMode: 1 }, page]);
    await expect(downloadLibraryNodes(3, [{ id: 16, type: 'file', name: 'song.flac' }, book], current))
      .rejects.toThrow(ArchiveDownloadBlocked);
    expect(getFileLink).not.toHaveBeenCalled();
    expect(ensureDesktopDirectory).not.toHaveBeenCalled();
    expect(downloadUrlToDesktopPath).not.toHaveBeenCalled();
  });

  it('includes nested archives when a parent directory and a file are selected in the tree', async () => {
    const parent = { ...book, builtInType: 'DEF', name: '资料' };
    const archive = { ...chapter, builtInType: 'VIDEO', archiveMode: 1, name: '视频合集' };
    vi.mocked(getAllDescendantsByNodeId).mockResolvedValue([parent, archive, { ...page, ext: 'mp4' }]);
    await downloadLibraryNodes(3, [
      { ...parent, source: 'directory-tree' },
      { id: 15, type: 'file', name: '音乐.flac', source: 'directory-tree' },
    ], current);
    expect(destinations()).toEqual(['资料/视频合集/01.mp4', '音乐.flac']);
    expect(pickDownloadDirectoryFromDesktop).toHaveBeenCalledOnce();
  });

  it('rejects a book that became an archive after its menu opened', async () => {
    vi.mocked(getAllDescendantsByNodeId).mockResolvedValue([{ ...book, archiveMode: 1 }]);
    await expect(downloadLibraryNodes(3, [book], current)).rejects.toThrow(ArchiveDownloadBlocked);
    expect(ensureDesktopDirectory).not.toHaveBeenCalled();
  });

  it('never resolves a link for a foreign item, or a folder masquerading as one video', async () => {
    const saveFile = () => downloadLibraryNodes(3, [{ id: book.id, type: 'file' }], current);
    vi.mocked(fetchNodeDetailById).mockResolvedValueOnce(book).mockResolvedValueOnce({ ...page, id: book.id, libraryId: 5 });
    await expect(saveFile()).rejects.toThrow();
    await expect(saveFile()).rejects.toThrow();
    expect(getAllDescendantsByNodeId).not.toHaveBeenCalled();
    expect(getFileLink).not.toHaveBeenCalled();
  });

  it('does not write an empty directory for a missing or mismatched tree', async () => {
    vi.mocked(getAllDescendantsByNodeId).mockResolvedValueOnce([]).mockResolvedValueOnce([book, { ...chapter, libraryId: 4 }]);
    await expect(downloadLibraryNodes(3, [book], current)).rejects.toThrow();
    await expect(downloadLibraryNodes(3, [book], current)).rejects.toThrow();
    expect(ensureDesktopDirectory).not.toHaveBeenCalled();
  });

  it('uses one chooser and disambiguates duplicate and unsafe file names', async () => {
    await downloadLibraryNodes(3, [
      { id: 11, type: 'file', name: 'live.mp4' }, { id: 12, type: 'file', name: 'Live.mp4' },
      { id: 13, type: 'file', name: '../a.flac' },
    ], current);
    expect(pickDownloadDirectoryFromDesktop).toHaveBeenCalledOnce();
    expect(destinations()).toEqual(['live.mp4', 'Live (1).mp4', '.._a.flac']);
  });

  it('reports the actual published name after a desktop collision', async () => {
    vi.mocked(downloadUrlToDesktopPath).mockResolvedValue('C:\\out\\01 (1).png');
    await expect(downloadLibraryNodes(3, [{ id: 13, type: 'file', name: '01.png' }], current)).resolves.toEqual(['01 (1).png']);
  });

  it('does not read or write when the destination is cancelled or the view has changed', async () => {
    vi.mocked(pickDownloadDirectoryFromDesktop).mockResolvedValueOnce({ canceled: true, directoryPath: '' });
    await downloadLibraryNodes(3, [book], current);
    await downloadLibraryNodes(3, [book], vi.fn().mockReturnValueOnce(true).mockReturnValue(false));
    expect(getAllDescendantsByNodeId).not.toHaveBeenCalled();
    expect(ensureDesktopDirectory).not.toHaveBeenCalled();
  });

  it('allows an in-progress book to finish after navigation but stops when the account changes', async () => {
    setDownloadConcurrency(1);
    vi.mocked(getAllDescendantsByNodeId).mockResolvedValue([book, chapter, page, { ...page, id: 14, name: '02' }]);
    let active = true, sameAccount = true;
    vi.mocked(ensureDesktopDirectory).mockImplementation(async () => { active = false; return ''; });
    vi.mocked(downloadUrlToDesktopPath).mockImplementation(async () => { sameAccount = false; return ''; });
    await downloadLibraryNodes(3, [book], () => active, () => sameAccount);
    expect(destinations()).toEqual(['卷一/第一话/01.png']);
    expect(getFileLink).toHaveBeenCalledOnce();
  });

  it('shares the live preference across a book and other files and signs only admitted files', async () => {
    const publish = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('window', Object.assign(new EventTarget(), { electronAPI: { setDownloadConcurrency: publish } }));
    const rows = Array.from({ length: 5 }, (_, i) => ({ ...page, id: 20 + i, name: String(i) }));
    vi.mocked(getAllDescendantsByNodeId).mockResolvedValue([book, chapter, ...rows]);
    let finish!: (path: string) => void;
    const blocked = new Promise<string>(resolve => { finish = resolve; });
    vi.mocked(downloadUrlToDesktopPath).mockReturnValue(blocked);
    const first = downloadLibraryNodes(3, [book], current);
    await vi.waitFor(() => expect(downloadUrlToDesktopPath).toHaveBeenCalledTimes(3));
    const second = downloadLibraryNodes(5, [{ id: 40, type: 'file', name: 'other.mp4' }], current);
    try {
      // Let the second batch finish preparing while the first three transfers stay blocked.
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(getFileLink).toHaveBeenCalledTimes(3);
      setDownloadConcurrency(5);
      await vi.waitFor(() => expect(downloadUrlToDesktopPath).toHaveBeenCalledTimes(5));
      expect(getFileLink).toHaveBeenCalledWith(40, 5);
      expect(publish.mock.calls).toEqual([[3], [5]]);
    } finally {
      finish('');
      await Promise.all([first, second]);
    }
    expect(downloadUrlToDesktopPath).toHaveBeenCalledTimes(6);
    setDownloadConcurrency(2);
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it('fails without writing when no original file link can be obtained', async () => {
    vi.mocked(getFileLink).mockResolvedValue('');
    await expect(downloadLibraryNodes(3, [{ id: 14, type: 'file', name: 'a.mp4' }], current)).rejects.toThrow(MissingDownloadLink);
    expect(downloadUrlToDesktopPath).not.toHaveBeenCalled();
  });
});
