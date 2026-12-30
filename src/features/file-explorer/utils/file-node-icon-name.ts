import { resolveDirectoryIconSemantic } from '@/features/appearance/icon-theme';
import { resolveNodeFileIdentity, type FileIdentityPreviewKind } from '@/features/file-identity';
import { isSubtitleExtension } from '@/utils/preview-file-type';

export type FileNodeIconOptions = {
  mimeType?: string | null;
  parentBuiltInType?: string | null;
  parentArchiveMode?: number | null;
  previewKind?: FileIdentityPreviewKind | null;
};

export type TreeFileIconOptions = {
  hasAudioSubtitle?: boolean;
  audioArchiveSubtitle?: boolean;
  mimeType?: string | null;
};

export type FileIconChoice =
  | { name: string; minimalAsset?: string }
  | { name: 'warning'; mismatch: 'comic' | 'asmr' | 'video' | 'videoArchive' | 'audio' }
  | { name: 'audio'; withSubtitles: true };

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

function mappedFileIcon(ext: string, fileName?: string): string | undefined {
  const fullName = buildNormalizedFullName(fileName, ext);
  if (Object.prototype.hasOwnProperty.call(FILE_ICON_BY_NAME, fullName)) return FILE_ICON_BY_NAME[fullName];
  const key = normalizeExt(ext);
  return Object.prototype.hasOwnProperty.call(FILE_ICON_BY_EXTENSION, key) ? FILE_ICON_BY_EXTENSION[key] : undefined;
}

export function resolveFileIcon(ext?: string, fileName?: string, options?: FileNodeIconOptions): FileIconChoice {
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
      || identity.previewKind === 'spreadsheet'
    )
  ) {
    return { name: identity.iconKind };
  }

  const mapped = mappedFileIcon(normalized, fileName);
  if (mapped) return { name: mapped, minimalAsset: normalized === 'txt' ? 'file-text' : undefined };
  if (!ext) return { name: 'file-blank' };
  if (isImageExtension(normalized)) return { name: 'image' };
  if (identity.previewKind === 'video' || isVideoExtension(normalized, fileName, options)) return { name: 'video' };
  return { name: 'file-blank' };
}

export function resolveTreeFileIcon(
  ext?: string,
  parentBuiltInType?: string,
  parentArchiveMode?: number,
  fileName?: string,
  options?: TreeFileIconOptions,
): FileIconChoice {
  const type = String(parentBuiltInType || 'DEF').toUpperCase();
  const archived = Number(parentArchiveMode ?? 0) === 1;
  const context = { parentBuiltInType, parentArchiveMode, mimeType: options?.mimeType };
  if (type === 'COMIC' && !isImageExtension(ext)) return { name: 'warning', mismatch: 'comic' };
  if (type === 'ASMR' && archived && !isAudioExtension(ext)) return { name: 'warning', mismatch: 'asmr' };
  if (type === 'VIDEO' && !isVideoExtension(ext, fileName, context) && !isImageExtension(ext) && !isSubtitleExtension(ext)) {
    return { name: 'warning', mismatch: archived ? 'videoArchive' : 'video' };
  }
  if (type === 'AUDIO' && archived) {
    if (options?.audioArchiveSubtitle || isSubtitleExtension(ext)) return { name: 'subtitles' };
    if (!isAudioExtension(ext)) return { name: 'warning', mismatch: 'audio' };
    if (options?.hasAudioSubtitle) return { name: 'audio', withSubtitles: true };
  }
  return resolveFileIcon(ext, fileName, context);
}

// Preserve the text variant even if the desktop hides extensions in display names.
export function resolveTreeFileIconName(
  ext?: string,
  parentBuiltInType?: string,
  parentArchiveMode?: number,
  fileName?: string,
  options?: { mimeType?: string | null },
): string {
  const choice = resolveTreeFileIcon(ext, parentBuiltInType, parentArchiveMode, fileName, options);
  return 'minimalAsset' in choice && choice.minimalAsset ? choice.minimalAsset : choice.name;
}

export function resolveTreeFolderIcon(builtInType?: string, archiveMode?: number) {
  const type = String(builtInType || 'DEF').toUpperCase();
  const { warnings } = resolveDirectoryIconSemantic({ builtInType: type, archiveMode });
  const kind = warnings.length || type === 'DEF' ? 'base' : type.toLowerCase();
  return { name: `folder-${kind}`, kind, type, warning: warnings[0] };
}

export function resolveTreeFolderIconName(builtInType?: string): string {
  return resolveTreeFolderIcon(builtInType).name;
}
