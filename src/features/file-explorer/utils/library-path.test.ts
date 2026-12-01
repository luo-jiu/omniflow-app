import { expect, it } from 'vitest';
import { formatLibraryPath, parseLibraryDirectoryPath } from './library-path';

const libraries = [{ id: 1, name: 'win' }, { id: 6, name: '演示仓库' }];

it('reads library-relative and qualified directory paths', () => {
  for (const path of ['/视频/收藏', '视频/收藏', 'WIN:///视频/收藏/']) {
    expect(parseLibraryDirectoryPath(path, 1, libraries)).toEqual({ libraryId: 1, segments: ['视频', '收藏'] });
  }
  expect(parseLibraryDirectoryPath('win:///', 6, libraries)).toEqual({ libraryId: 1, segments: [] });
  expect(parseLibraryDirectoryPath('演示仓库:///音乐', 1, libraries)).toEqual({ libraryId: 6, segments: ['音乐'] });
});

it('round trips non-ASCII names and escapes namespace delimiters', () => {
  const name = '影像:藏品/合集 100%';
  const path = formatLibraryPath(name, '/视频/ 100% 原片 ');
  expect(path).toBe('影像%3A藏品%2F合集 100%25:///视频/ 100% 原片 ');
  expect(parseLibraryDirectoryPath(path, 1, [{ id: 8, name }])).toEqual({ libraryId: 8, segments: ['视频', ' 100% 原片 '] });
});

it('rejects unknown or ambiguous library names and invalid paths', () => {
  expect(() => parseLibraryDirectoryPath('其他仓库:///视频', 1, libraries)).toThrow('找不到仓库');
  expect(() => parseLibraryDirectoryPath('win:///视频', 1, [...libraries, { id: 9, name: 'win' }])).toThrow('同名仓库');
  expect(() => parseLibraryDirectoryPath('win://视频', 1, libraries)).toThrow('路径格式');
  expect(() => parseLibraryDirectoryPath('/视频/../收藏', 1, libraries)).toThrow('根目录');
});
