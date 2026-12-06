import { getTranslator } from '@/shared/i18n';
import { describe, expect, it, vi } from 'vitest';
import { DIRECTORY_MENU_COMMANDS, directoryCommands, getDirectoryMenuCommands, isDirectoryMediaFile } from './directory-commands';

const title = getTranslator('zh-CN');

describe('directory command compatibility', () => {
  it('keeps root/file order and media availability declarative', () => {
    expect(getDirectoryMenuCommands('root.create', { location: 'root', isMediaFile: false }).map(item => title(item.titleKey)))
      .toEqual(['新建文件', '新建文件夹', '新建标签']);
    expect(getDirectoryMenuCommands('file.basic', { location: 'file', isMediaFile: false }).map(item => title(item.titleKey))).toEqual(['重命名', '属性']);
    expect(getDirectoryMenuCommands('file.open', { location: 'file', isMediaFile: false }).map(item => title(item.titleKey))).toEqual(['在浏览器打开']);
    expect(getDirectoryMenuCommands('file.open', { location: 'file', isMediaFile: true }).map(item => title(item.titleKey)).at(-1)).toBe('在媒体处理中打开');
    expect(getDirectoryMenuCommands('file.organize', { location: 'file', isMediaFile: false }).map(item => title(item.titleKey)))
      .toEqual(['复制相对路径', '复制仓库路径', '复制到...', '移动到...']);
    expect(getDirectoryMenuCommands('folder.organize', { location: 'folder', isMediaFile: false }).map(item => title(item.titleKey)))
      .toEqual(['复制相对路径', '复制仓库路径', '复制到...', '移动到...']);
    expect(getDirectoryMenuCommands('folder.organize', { location: 'root', isMediaFile: false })).toEqual([]);
  });
  it('dispatches each stable identifier to the existing action exactly once', async () => {
    for (const item of Object.values(DIRECTORY_MENU_COMMANDS)) {
      const dispatch = vi.fn(async () => undefined);
      await directoryCommands.executeHost(item.id, undefined, { location: item.locations[0], isMediaFile: true, dispatch });
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledWith(item.key);
    }
  });
  it('rejects invalid location and parameters without running a destructive action', () => {
    const dispatch = vi.fn(async () => undefined);
    expect(() => directoryCommands.executeHost('omniflow.node.delete', undefined, { location: 'root', isMediaFile: false, dispatch })).toThrow('disabled');
    expect(() => directoryCommands.executeHost('omniflow.node.delete', { nodeId: 999 }, { location: 'file', isMediaFile: false, dispatch })).toThrow('arguments');
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('preserves existing MIME and extension based media-menu eligibility', () => {
    expect(isDirectoryMediaFile({ mimeType: 'video/mp4' })).toBe(true);
    expect(isDirectoryMediaFile({ data: { rawExt: '.MP3' } })).toBe(true);
    expect(isDirectoryMediaFile({ ext: 'txt' })).toBe(false);
    expect(isDirectoryMediaFile({ ext: 'm3u8', mimeType: 'audio/mpegurl' })).toBe(false);
    expect(isDirectoryMediaFile({ ext: 'ts' })).toBe(false);
    expect(isDirectoryMediaFile({ ext: 'ts', data: { parentBuiltInType: 'VIDEO' } })).toBe(true);
  });
});
