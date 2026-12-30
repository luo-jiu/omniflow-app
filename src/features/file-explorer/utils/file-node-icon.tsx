import ThemedDirectoryIcon from '@/features/appearance/ThemedDirectoryIcon';
import ThemedFileIcon from '@/features/appearance/ThemedFileIcon';
import React from 'react';
import {
  resolveFileIcon, resolveTreeFileIcon, resolveTreeFolderIcon,
  type FileIconChoice, type FileNodeIconOptions, type TreeFileIconOptions,
} from './file-node-icon-name';

export { isSubtitleExtension } from '@/utils/preview-file-type';
export { isAudioExtension, isImageExtension } from './file-node-icon-name';

// 共享资源的默认尺寸，目录树使用侧栏自己的节点图标槽位。
const TREE_ICON_SIZE = 15;
const TREE_ICON_SUBTITLE_BADGE_SIZE = 9;

const materialIconUrls = import.meta.glob('../../../assets/icons/material/*.svg', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;

function getMaterialIconUrl(iconName: string): string | undefined {
  return materialIconUrls[`../../../assets/icons/material/${iconName}.svg`];
}

const minimalFileAssets = new Map([
  ['file', 'file-generic'],
  ['image', 'file-image'],
  ['audio', 'file-audio'],
  ['audio-wav', 'file-audio'],
  ['video', 'file-video'],
  ['pdf', 'file-pdf'],
]);

function createIconNode(src: string, alt: string, assetName = minimalFileAssets.get(alt)): React.ReactNode {
  const normalizedAltClass = String(alt || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-');
  const imageProps = {
    src,
    alt,
    className: `tree-file-type-icon tree-file-type-icon-${normalizedAltClass}`,
    width: TREE_ICON_SIZE,
    height: TREE_ICON_SIZE,
    draggable: false,
  };
  return assetName
    ? React.createElement(ThemedFileIcon, { ...imageProps, assetName })
    : React.createElement('img', imageProps);
}

function createAudioWithSubtitleIconNode(): React.ReactNode {
  const audioIcon = getMaterialIconUrl('audio') || getMaterialIconUrl('file-blank') || '';
  const subtitleIcon = getMaterialIconUrl('subtitles') || getMaterialIconUrl('file-blank') || '';
  return React.createElement(
    'span',
    {
      className: 'tree-file-type-icon tree-file-type-icon-audio-subtitles',
      title: '带字幕的音频',
      style: {
        position: 'relative',
        display: 'inline-flex',
        width: `var(--tree-node-icon-size, ${TREE_ICON_SIZE}px)`,
        height: `var(--tree-node-icon-size, ${TREE_ICON_SIZE}px)`,
        alignItems: 'center',
        justifyContent: 'center',
      },
    },
    React.createElement('img', {
      src: audioIcon,
      alt: 'audio',
      width: TREE_ICON_SIZE,
      height: TREE_ICON_SIZE,
      draggable: false,
      style: { display: 'block', width: '100%', height: '100%', objectFit: 'contain' },
    }),
    React.createElement('img', {
      src: subtitleIcon,
      alt: 'subtitles',
      width: TREE_ICON_SUBTITLE_BADGE_SIZE,
      height: TREE_ICON_SUBTITLE_BADGE_SIZE,
      draggable: false,
      style: {
        position: 'absolute',
        right: -1,
        bottom: -1,
        width: TREE_ICON_SUBTITLE_BADGE_SIZE,
        height: TREE_ICON_SUBTITLE_BADGE_SIZE,
        objectFit: 'contain',
        filter: 'drop-shadow(0 0 1px rgba(255, 255, 255, 0.9))',
      },
    }),
  );
}

function createWarningIconNode(title: string): React.ReactNode {
  return React.createElement(
    'span',
    {
      className: 'tree-built-in-type-icon tree-built-in-type-icon-unknown',
      title,
    },
    '⚠',
  );
}

const mismatchTitles = {
  comic: '与漫画模式不匹配的文件',
  asmr: '与 ASMR 归档模式不匹配的文件',
  video: '与视频模式不匹配的文件',
  videoArchive: '与视频归档模式不匹配的文件',
  audio: '与音频归档模式不匹配的文件',
};

function renderFileIcon(choice: FileIconChoice): React.ReactNode {
  if ('mismatch' in choice) return createWarningIconNode(mismatchTitles[choice.mismatch]);
  if ('withSubtitles' in choice) return createAudioWithSubtitleIconNode();
  const src = getMaterialIconUrl(choice.name) || getMaterialIconUrl('file-blank') || '';
  return createIconNode(src, choice.name === 'file-blank' ? 'file' : choice.name, choice.minimalAsset);
}

export function getFileNodeIcon(ext?: string, fileName?: string, options?: FileNodeIconOptions): React.ReactNode {
  return renderFileIcon(resolveFileIcon(ext, fileName, options));
}

export function getFileNodeIconByParentBuiltInType(
  ext?: string,
  parentBuiltInType?: string,
  parentArchiveMode?: number,
  fileName?: string,
  options?: TreeFileIconOptions,
): React.ReactNode {
  return renderFileIcon(resolveTreeFileIcon(ext, parentBuiltInType, parentArchiveMode, fileName, options));
}

export function getDirectoryBuiltInIcon(
  builtInType?: string,
  archiveMode?: number,
  expanded?: boolean,
): React.ReactNode | undefined {
  const { name, type, kind, warning } = resolveTreeFolderIcon(builtInType, archiveMode);
  if (warning === 'invalid-default-archive') return undefined;
  if (warning === 'unknown-type') return createWarningIconNode(`未知内置类型: ${type}`);
  // 归档状态由名称文字表达；同类型目录共用图标，只随展开状态切换。
  const assetName = expanded ? `${name}-open` : name;
  const fallback = type === 'VIDEO' ? 'video' : type === 'AUDIO' ? 'audio' : type === 'GALLERY' ? 'image' : name;
  return React.createElement(ThemedDirectoryIcon, {
    assetName,
    src: getMaterialIconUrl(assetName) || getMaterialIconUrl(fallback) || '',
    alt: type === 'DEF' ? 'default-folder' : `${kind}-folder`,
  });
}
