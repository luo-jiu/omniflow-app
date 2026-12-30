import { describe, expect, it } from 'vitest';
import {
  resolveFileIcon, resolveTreeFileIcon, resolveTreeFileIconName,
  resolveTreeFolderIcon, resolveTreeFolderIconName,
} from './file-node-icon-name';

describe('tree icon asset names', () => {
  it.each([
    ['json', 'DEF', 'package', undefined, 'npm'],
    ['.MD', 'DEF', 'Readme.md', undefined, 'readme'],
    [undefined, 'DEF', 'Dockerfile', undefined, 'docker'],
    ['ts', 'DEF', 'clip', undefined, 'typescript'],
    ['ts', 'VIDEO', 'clip', undefined, 'video'],
    ['ts', 'VIDEO', 'code', 'text/typescript', 'warning'],
    ['ts', 'DEF', 'clip', 'video/mp2t', 'video'],
    ['pdf', 'DEF', 'cover', 'image/jpeg', 'image'],
    ['heic', 'COMIC', 'cover', undefined, 'image'],
    ['txt', 'COMIC', 'notes', undefined, 'warning'],
    ['srt', 'VIDEO', 'clip', undefined, 'subtitles'],
    ['txt', 'ASMR', 'notes', undefined, 'file-text'],
    ['txt', 'AUDIO', 'notes', undefined, 'file-text'],
    ['hs', 'DEF', 'notes', undefined, 'document'],
    ['unknown', 'GALLERY', 'other', undefined, 'file-blank'],
  ] as const)('resolves %s in %s for %s with MIME %s', (ext, parent, name, mimeType, expected) => {
    expect(resolveTreeFileIconName(ext, parent, 0, name, { mimeType })).toBe(expected);
  });

  it('keeps the desktop minimal text asset and archive-only decorations', () => {
    expect(resolveFileIcon('txt')).toEqual({ name: 'document', minimalAsset: 'file-text' });
    expect(resolveFileIcon('mp4', undefined, { previewKind: 'audio' })).toMatchObject({ name: 'audio' });
    expect(resolveTreeFileIcon('wav', 'AUDIO', 1, 'track', { hasAudioSubtitle: true }))
      .toEqual({ name: 'audio', withSubtitles: true });
    expect(resolveTreeFileIcon('txt', 'AUDIO', 1, 'track', { audioArchiveSubtitle: true }))
      .toEqual({ name: 'subtitles' });
    expect(resolveTreeFileIcon('txt', 'VIDEO', 1)).toEqual({ name: 'warning', mismatch: 'videoArchive' });
    expect(resolveTreeFileIcon('txt', 'ASMR', 1)).toEqual({ name: 'warning', mismatch: 'asmr' });
  });

  it('allows only known closed folder assets and preserves desktop diagnostics', () => {
    expect(resolveTreeFolderIconName()).toBe('folder-base');
    expect(resolveTreeFolderIconName('DEF')).toBe('folder-base');
    for (const type of ['comic', 'asmr', 'video', 'audio', 'gallery']) {
      expect(resolveTreeFolderIconName(type)).toBe('folder-' + type);
      expect(resolveTreeFolderIcon(type.toUpperCase(), 1).name).toBe('folder-' + type);
    }
    expect(resolveTreeFolderIcon('DEF', 1).warning).toBe('invalid-default-archive');
    for (const raw of ['../image', 'constructor', '__proto__', 'folder-base-open', 'unknown']) {
      expect(resolveTreeFolderIconName(raw)).toBe('folder-base');
      expect(resolveTreeFolderIcon(raw).warning).toBe('unknown-type');
      expect(resolveTreeFileIconName(raw, 'DEF', 0, raw)).toBe('file-blank');
    }
  });
});
