import ThemedDirectoryIcon from '@/features/appearance/ThemedDirectoryIcon';
import ThemedFileIcon from '@/features/appearance/ThemedFileIcon';
import { resolveDirectoryIconSemantic } from '@/features/appearance/icon-theme';
import React from 'react';
import { resolveNodeFileIdentity, type FileIdentityPreviewKind } from '@/features/file-identity';

// 共享资源的默认尺寸，目录树使用侧栏自己的节点图标槽位。
const TREE_ICON_SIZE = 15;
const TREE_ICON_SUBTITLE_BADGE_SIZE = 9;

type FileNodeIconOptions = {
  mimeType?: string | null;
  parentBuiltInType?: string | null;
  parentArchiveMode?: number | null;
  previewKind?: FileIdentityPreviewKind | null;
};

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

function normalizeExt(ext?: string): string {
  return (ext || '').toLowerCase().replace('.', '');
}

function normalizeFileName(fileName?: string): string {
  return String(fileName || '').trim().toLowerCase();
}

function buildNormalizedFullName(fileName?: string, ext?: string): string {
  const normalizedName = normalizeFileName(fileName);
  const normalizedExt = normalizeExt(ext);
  if (!normalizedName || !normalizedExt || normalizedName.endsWith(`.${normalizedExt}`)) {
    return normalizedName;
  }
  return `${normalizedName}.${normalizedExt}`;
}

export function isImageExtension(ext?: string): boolean {
  const normalized = normalizeExt(ext);
  const imageExtensions = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'avif', 'heic', 'heif', 'heics', 'heifs'];
  return imageExtensions.includes(normalized);
}

export function isAudioExtension(ext?: string): boolean {
  const normalized = normalizeExt(ext);
  const audioExtensions = ['mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg', 'oga', 'opus'];
  return audioExtensions.includes(normalized);
}

function isVideoExtension(ext?: string, fileName?: string, options?: FileNodeIconOptions): boolean {
  return resolveNodeFileIdentity({
    ext,
    name: fileName,
    mimeType: options?.mimeType,
    parentBuiltInType: options?.parentBuiltInType,
    parentArchiveMode: options?.parentArchiveMode,
  }).previewKind === 'video';
}

export function isSubtitleExtension(ext?: string): boolean {
  const normalized = normalizeExt(ext);
  const subtitleExtensions = ['lrc', 'srt', 'vtt', 'ass', 'ssa'];
  return subtitleExtensions.includes(normalized);
}

const FILE_ICON_BY_NAME: Record<string, string> = {
  '.babelrc': 'babel',
  '.dockerignore': 'docker',
  '.editorconfig': 'editorconfig',
  '.env': 'settings',
  '.env.development': 'settings',
  '.env.local': 'settings',
  '.env.production': 'settings',
  '.env.test': 'settings',
  '.eslintignore': 'eslint',
  '.eslintrc': 'eslint',
  '.eslintrc.cjs': 'eslint',
  '.eslintrc.js': 'eslint',
  '.eslintrc.json': 'eslint',
  '.eslintrc.yaml': 'eslint',
  '.eslintrc.yml': 'eslint',
  '.gitattributes': 'git',
  '.gitignore': 'git',
  '.gitmodules': 'git',
  '.npmrc': 'npm',
  '.prettierrc': 'prettier',
  '.prettierrc.cjs': 'prettier',
  '.prettierrc.js': 'prettier',
  '.prettierrc.json': 'prettier',
  '.prettierrc.yaml': 'prettier',
  '.prettierrc.yml': 'prettier',
  'babel.config.cjs': 'babel',
  'babel.config.js': 'babel',
  'babel.config.json': 'babel',
  'bun.lockb': 'bun',
  'compose.yaml': 'docker',
  'compose.yml': 'docker',
  'deno.json': 'deno',
  'deno.lock': 'deno',
  'docker-compose.yaml': 'docker',
  'docker-compose.yml': 'docker',
  'dockerfile': 'docker',
  'eslint.config.js': 'eslint',
  'eslint.config.mjs': 'eslint',
  'eslint.config.ts': 'eslint',
  'go.mod': 'go',
  'go.sum': 'go',
  'jsconfig.json': 'jsconfig',
  'license': 'license',
  'makefile': 'makefile',
  'nginx.conf': 'nginx',
  'package-lock.json': 'npm',
  'package.json': 'npm',
  'pnpm-lock.yaml': 'pnpm',
  'pom.xml': 'maven',
  'postcss.config.cjs': 'postcss',
  'postcss.config.js': 'postcss',
  'postcss.config.mjs': 'postcss',
  'postcss.config.ts': 'postcss',
  'prettier.config.cjs': 'prettier',
  'prettier.config.js': 'prettier',
  'prettier.config.mjs': 'prettier',
  'prettier.config.ts': 'prettier',
  'readme': 'readme',
  'readme.md': 'readme',
  'schema.prisma': 'prisma',
  'stylelint.config.cjs': 'stylelint',
  'stylelint.config.js': 'stylelint',
  'stylelint.config.mjs': 'stylelint',
  'stylelint.config.ts': 'stylelint',
  'tsconfig.json': 'tsconfig',
  'vite.config.js': 'vite',
  'vite.config.mjs': 'vite',
  'vite.config.ts': 'vite',
  'webpack.config.cjs': 'webpack',
  'webpack.config.js': 'webpack',
  'webpack.config.ts': 'webpack',
  'yarn.lock': 'yarn',
};

const FILE_ICON_BY_EXTENSION: Record<string, string> = {
  '7z': 'zip',
  ass: 'subtitles',
  astro: 'astro',
  avif: 'image',
  bash: 'command',
  bat: 'command',
  bmp: 'image',
  bz2: 'zip',
  c: 'c',
  cc: 'cpp',
  cjs: 'javascript',
  conf: 'settings',
  cpp: 'cpp',
  cs: 'csharp',
  css: 'css',
  csv: 'table',
  cts: 'typescript',
  cxx: 'cpp',
  dart: 'dart',
  doc: 'word',
  docx: 'word',
  env: 'settings',
  fish: 'command',
  flac: 'audio',
  gif: 'image',
  go: 'go',
  gz: 'zip',
  h: 'h',
  htm: 'html',
  html: 'html',
  hpp: 'hpp',
  hs: 'document',
  ini: 'settings',
  java: 'java',
  jpeg: 'image',
  jpg: 'image',
  js: 'javascript',
  json: 'json',
  json5: 'json',
  jsonc: 'json',
  jsx: 'react',
  kt: 'kotlin',
  kts: 'kotlin',
  less: 'less',
  log: 'log',
  lrc: 'subtitles',
  lua: 'lua',
  m4a: 'audio',
  markdown: 'markdown',
  md: 'markdown',
  mdx: 'mdx',
  mkd: 'markdown',
  mjs: 'javascript',
  mp3: 'audio',
  mts: 'typescript',
  oga: 'audio',
  ogg: 'audio',
  opus: 'audio',
  otf: 'font',
  pdf: 'pdf',
  php: 'php',
  plist: 'settings',
  png: 'image',
  potx: 'powerpoint',
  pps: 'powerpoint',
  ppsx: 'powerpoint',
  ppt: 'powerpoint',
  pptx: 'powerpoint',
  prisma: 'prisma',
  properties: 'settings',
  proto: 'proto',
  ps1: 'powershell',
  psm1: 'powershell',
  py: 'python',
  rar: 'zip',
  rb: 'ruby',
  rs: 'rust',
  sass: 'sass',
  scss: 'sass',
  sh: 'command',
  sql: 'database',
  srt: 'subtitles',
  ssa: 'subtitles',
  svg: 'svg',
  swift: 'swift',
  tar: 'zip',
  tf: 'terraform',
  tfvars: 'terraform',
  toml: 'toml',
  ts: 'typescript',
  tsv: 'table',
  tsx: 'react_ts',
  ttf: 'font',
  txt: 'document',
  vtt: 'subtitles',
  vue: 'vue',
  wav: 'audio-wav',
  webp: 'image',
  woff: 'font',
  woff2: 'font',
  xhtml: 'html',
  xls: 'table',
  xlsx: 'table',
  xml: 'xml',
  xsd: 'xml',
  xsl: 'xml',
  xz: 'zip',
  yaml: 'yaml',
  yml: 'yaml',
  zip: 'zip',
  zsh: 'command',
};

function resolveFileIconName(ext?: string, fileName?: string): string | undefined {
  const fullName = buildNormalizedFullName(fileName, ext);
  if (fullName && FILE_ICON_BY_NAME[fullName]) {
    return FILE_ICON_BY_NAME[fullName];
  }

  const normalizedExt = normalizeExt(ext);
  return FILE_ICON_BY_EXTENSION[normalizedExt];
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

export function getFileNodeIcon(ext?: string, fileName?: string, options?: FileNodeIconOptions): React.ReactNode {
  const blankFileIcon = getMaterialIconUrl('file-blank') || '';
  const normalized = normalizeExt(ext);
  const identity = resolveNodeFileIdentity({
    ext,
    name: fileName,
    mimeType: options?.mimeType,
    parentBuiltInType: options?.parentBuiltInType,
    parentArchiveMode: options?.parentArchiveMode,
    contentKindOverride: options?.previewKind,
  });
  if (
    identity.confidence !== 'extension'
    && (
      identity.previewKind === 'image'
      || identity.previewKind === 'video'
      || identity.previewKind === 'audio'
      || identity.previewKind === 'pdf'
    )
  ) {
    return createIconNode(getMaterialIconUrl(identity.iconKind) || blankFileIcon, identity.iconKind);
  }

  const mappedIconName = resolveFileIconName(normalized, fileName);
  const mappedIconUrl = mappedIconName ? getMaterialIconUrl(mappedIconName) : undefined;
  if (mappedIconUrl) {
    return createIconNode(mappedIconUrl, mappedIconName || normalized, normalized === 'txt' ? 'file-text' : undefined);
  }

  if (!ext) {
    return createIconNode(blankFileIcon, 'file');
  }

  if (isImageExtension(normalized)) {
    return createIconNode(getMaterialIconUrl('image') || blankFileIcon, 'image');
  }

  if (normalized === 'mp3') {
    return createIconNode(getMaterialIconUrl('audio') || blankFileIcon, 'audio');
  }

  if (normalized === 'wav') {
    return createIconNode(getMaterialIconUrl('audio-wav') || blankFileIcon, 'audio-wav');
  }

  if (identity.previewKind === 'video' || isVideoExtension(normalized, fileName, options)) {
    return createIconNode(getMaterialIconUrl('video') || blankFileIcon, 'video');
  }

  if (normalized === 'pdf') {
    return createIconNode(getMaterialIconUrl('pdf') || blankFileIcon, 'pdf');
  }

  return createIconNode(blankFileIcon, 'file');
}

export function getFileNodeIconByParentBuiltInType(
  ext?: string,
  parentBuiltInType?: string,
  parentArchiveMode?: number,
  fileName?: string,
  options?: {
    hasAudioSubtitle?: boolean;
    audioArchiveSubtitle?: boolean;
    mimeType?: string | null;
  },
): React.ReactNode {
  const normalizedBuiltInType = String(parentBuiltInType || 'DEF').toUpperCase();
  const normalizedArchiveMode = Number(parentArchiveMode ?? 0) === 1 ? 1 : 0;
  if (normalizedBuiltInType === 'COMIC') {
    if (isImageExtension(ext)) {
      return getFileNodeIcon(ext, fileName, { mimeType: options?.mimeType });
    }
    return createWarningIconNode('与漫画模式不匹配的文件');
  }
  if (normalizedBuiltInType === 'ASMR' && normalizedArchiveMode === 1) {
    if (isAudioExtension(ext)) {
      return getFileNodeIcon(ext, fileName, { mimeType: options?.mimeType });
    }
    return createWarningIconNode('与 ASMR 归档模式不匹配的文件');
  }
  if (normalizedBuiltInType === 'VIDEO') {
    if (
      isVideoExtension(ext, fileName, {
        mimeType: options?.mimeType,
        parentBuiltInType,
        parentArchiveMode,
      })
      || isImageExtension(ext)
      || isSubtitleExtension(ext)
    ) {
      return getFileNodeIcon(ext, fileName, {
        mimeType: options?.mimeType,
        parentBuiltInType,
        parentArchiveMode,
      });
    }
    return createWarningIconNode(
      normalizedArchiveMode === 1
        ? '与视频归档模式不匹配的文件'
        : '与视频模式不匹配的文件',
    );
  }
  if (normalizedBuiltInType === 'AUDIO' && normalizedArchiveMode === 1) {
    if (options?.audioArchiveSubtitle || isSubtitleExtension(ext)) {
      const subtitleIcon = getMaterialIconUrl('subtitles') || getMaterialIconUrl('file-blank') || '';
      return createIconNode(subtitleIcon, 'subtitles');
    }
    if (isAudioExtension(ext)) {
      if (options?.hasAudioSubtitle) {
        return createAudioWithSubtitleIconNode();
      }
      return getFileNodeIcon(ext, fileName, { mimeType: options?.mimeType });
    }
    return createWarningIconNode('与音频归档模式不匹配的文件');
  }
  return getFileNodeIcon(ext, fileName, {
    mimeType: options?.mimeType,
    parentBuiltInType,
    parentArchiveMode,
  });
}

export function getDirectoryBuiltInIcon(
  builtInType?: string,
  archiveMode?: number,
  expanded?: boolean,
): React.ReactNode | undefined {
  const semantic = resolveDirectoryIconSemantic({ builtInType, archiveMode, expanded });
  if (semantic.warnings.includes('invalid-default-archive')) return undefined;
  const normalized = String(builtInType || 'DEF').toUpperCase();
  if (semantic.warnings.includes('unknown-type')) return createWarningIconNode(`未知内置类型: ${normalized}`);
  const kind = normalized === 'DEF' ? 'base' : normalized.toLowerCase();
  // 归档状态由名称文字表达；同类型目录共用图标，只随展开状态切换。
  const assetName = `folder-${kind}${expanded ? '-open' : ''}`;
  const fallback = normalized === 'VIDEO' ? 'video' : normalized === 'AUDIO' ? 'audio' : normalized === 'GALLERY' ? 'image' : `folder-${kind}`;
  return React.createElement(ThemedDirectoryIcon, {
    assetName,
    src: getMaterialIconUrl(assetName) || getMaterialIconUrl(fallback) || '',
    alt: normalized === 'DEF' ? 'default-folder' : `${kind}-folder`,
  });
}
