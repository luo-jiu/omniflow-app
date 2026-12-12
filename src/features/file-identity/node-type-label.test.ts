import { describe, expect, it } from 'vitest';
import { getTranslator } from '@/shared/i18n';
import { getNodeTypeLabel } from './node-type-label';

type Row = Parameters<typeof getNodeTypeLabel>[0];

describe('library node types', () => {
  it.each<readonly [Row, string, string]>([
    [{ type: 'dir', builtInType: 'VIDEO', archiveMode: 1 }, '视频归档', 'Video archive'],
    [{ type: 'dir', builtInType: 'VIDEO', archiveMode: 1, parentBuiltInType: 'VIDEO', parentArchiveMode: 1 }, '视频合集', 'Video collection'],
    [{ type: 'dir', builtInType: 'VIDEO', archiveMode: 0, parentBuiltInType: 'VIDEO', parentArchiveMode: 1 }, '视频', 'Video'],
    [{ type: 'dir', builtInType: 'AUDIO', archiveMode: 1, parentBuiltInType: 'AUDIO', parentArchiveMode: 1 }, '音频归档', 'Audio archive'],
    [{ type: 'dir', builtInType: 'COMIC', archiveMode: 1, parentBuiltInType: 'COMIC', parentArchiveMode: 1 }, '漫画合集', 'Comic collection'],
    [{ type: 'dir', builtInType: 'GALLERY', archiveMode: 1, parentBuiltInType: 'GALLERY', parentArchiveMode: 1 }, '图集合集', 'Gallery collection'],
    [{ type: 'dir', builtInType: 'unknown' }, '文件夹', 'Folder'],
    [{ type: 'file', mimeType: 'video/mp4' }, '视频', 'Video'],
    [{ type: 'file', name: 'sample.MP3' }, '音频', 'Audio'],
    [{ type: 'file', ext: 'ts', parentBuiltInType: 'VIDEO' }, '视频', 'Video'],
    [{ type: 'file', name: 'index.ts' }, '文本', 'Text'],
    [{ type: 'file', name: 'captions.SRT', mimeType: 'text/plain' }, '字幕', 'Subtitle'],
    [{ type: 'file', ext: 'xml', name: 'track.qrc' }, '字幕', 'Subtitle'],
    [{ type: 'file', mimeType: 'text/vtt; charset=utf-8' }, '字幕', 'Subtitle'],
    [{ type: 'file', ext: 'zip' }, 'ZIP', 'ZIP'],
    [{ type: 'file', name: 'untitled' }, '文件', 'File'],
  ])('labels %j in both languages', (node, zh, en) => {
    expect(getNodeTypeLabel(node, getTranslator('zh-CN'))).toBe(zh);
    expect(getNodeTypeLabel(node, getTranslator('en-US'))).toBe(en);
  });
});
