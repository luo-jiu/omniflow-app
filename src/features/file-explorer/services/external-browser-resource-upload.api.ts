import type { UploadCandidateFile } from './desktop-upload-picker.api';
import { normalizeUploadRelativePath } from './upload-path-resolver';
import {
  EMBEDDED_BROWSER_PAGE_DRAG_DATA_TYPE,
  type EmbeddedBrowserPageDragFallbackResource,
  type EmbeddedBrowserPageDragSourceKind,
  type EmbeddedBrowserStagePageDragRequest,
} from '@/features/file-transfer/model/browser-drag-transfer';
import { normalizeDownloadFileName } from '@/features/file-transfer/model/download-file-name';
import { CollectorFailure } from '@/shared/chrome-collector';

type FileWithPath = File & { path: string };

export type ExternalBrowserResourceDrop =
  | { publicImage: true; fallbackResources: [EmbeddedBrowserPageDragFallbackResource]; sessionId?: never; tabId?: never }
  | { publicImage?: false; fallbackResources: EmbeddedBrowserPageDragFallbackResource[]; sessionId?: string; tabId?: string };

const PUBLIC_IMAGE_EXTENSIONS = new Set(['gif', 'jpeg', 'jpg', 'png', 'webp']);

const RESOURCE_EXTENSIONS = new Set([
  '7z', 'apng', 'avif', 'avi', 'bmp', 'csv', 'doc', 'docx', 'epub', 'flac', 'gif', 'gz',
  'ico', 'jpeg', 'jpg', 'json', 'm4a', 'mkv', 'mov', 'mp3', 'mp4', 'ogg', 'opus', 'pdf',
  'png', 'ppt', 'pptx', 'rar', 'rtf', 'svg', 'tar', 'txt', 'wav', 'webm', 'webp', 'xls',
  'xlsx', 'xml', 'zip',
]);

const EXTERNAL_RESOURCE_DROP_TYPES = [
  EMBEDDED_BROWSER_PAGE_DRAG_DATA_TYPE,
  'text/html',
  'text/uri-list',
];

function normalizeDataTransferTypes(dataTransfer: DataTransfer | null | undefined): string[] {
  return Array.from(dataTransfer?.types || []).map((type) => String(type || '').toLowerCase());
}

export function hasExternalUploadData(dataTransfer: DataTransfer | null | undefined): boolean {
  const types = normalizeDataTransferTypes(dataTransfer);
  if (types.includes('files') || types.includes(EMBEDDED_BROWSER_PAGE_DRAG_DATA_TYPE)) {
    return true;
  }
  if (!dataTransfer) return false;
  const html = dataTransfer.getData('text/html');
  if (html) {
    return /<(?:img\b|video\b[^>]*\bsrc\s*=|audio\b[^>]*\bsrc\s*=|source\b[^>]*\bsrc\s*=|a\b[^>]*\bdownload(?:\s|=|>))/i.test(html);
  }
  const uriList = extractUrlsFromUriList(dataTransfer.getData('text/uri-list'));
  if (uriList.some(hasResourceExtension)) {
    return true;
  }
  const plainUrl = normalizeUrl(dataTransfer.getData('text/plain'));
  if (plainUrl) {
    return hasResourceExtension(plainUrl);
  }
  return EXTERNAL_RESOURCE_DROP_TYPES.some((type) => types.includes(type));
}

function normalizeUrl(rawUrl: string, baseUrl?: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed, baseUrl || undefined);
    return ['http:', 'https:', 'blob:', 'data:'].includes(parsed.protocol) ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function extensionFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const fileName = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || '');
    const match = fileName.match(/\.([a-z0-9]+)$/i);
    return match ? match[1].toLowerCase() : '';
  } catch {
    return '';
  }
}

function hasResourceExtension(url: string): boolean {
  const extension = extensionFromUrl(url);
  return Boolean(extension && RESOURCE_EXTENSIONS.has(extension));
}

function sanitizeFileName(input: string, fallback: string): string {
  const normalized = String(input || '').replace(/\s+/g, ' ').trim();
  const safeName = normalized ? normalizeDownloadFileName(normalized) : fallback;
  const extensionIndex = safeName.lastIndexOf('.');
  const rawExtension = extensionIndex > 0 ? safeName.slice(extensionIndex) : '';
  const extension = Array.from(rawExtension).length <= 20 ? rawExtension : '';
  const stem = extension ? safeName.slice(0, -extension.length) : safeName;
  return `${Array.from(stem).slice(0, Math.max(1, 180 - extension.length)).join('')}${extension}`;
}

function fileNameFromUrl(url: string, index: number): string {
  try {
    const parsed = new URL(url);
    const rawName = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || '');
    if (rawName) {
      return sanitizeFileName(rawName, `web-resource-${index + 1}`);
    }
  } catch {
    // Fall through to a stable generic name.
  }
  return `web-resource-${index + 1}`;
}

function parseCustomDragSource(rawValue: string) {
  if (!rawValue) return null;
  try {
    const parsed = JSON.parse(rawValue) as Record<string, unknown>;
    const sessionId = String(parsed.sessionId || '').trim();
    const tabId = String(parsed.tabId || '').trim();
    const sourceUrl = normalizeUrl(String(parsed.sourceUrl || ''));
    if (!sessionId) return null;
    return {
      sessionId,
      sourceUrl: sourceUrl || undefined,
      tabId: tabId || undefined,
    };
  } catch {
    return null;
  }
}

function extractSrcsetCandidate(value: string): string {
  const candidates = String(value || '')
    .split(',')
    .map((candidate) => candidate.trim().split(/\s+/)[0])
    .filter(Boolean);
  return candidates[candidates.length - 1] || '';
}

function extractUrlsFromUriList(uriList: string): string[] {
  return String(uriList || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

function pushResource(
  resources: EmbeddedBrowserPageDragFallbackResource[],
  seen: Set<string>,
  input: {
    allowNoKnownExtension?: boolean;
    mimeType?: string;
    pageUrl?: string;
    sourceKind?: EmbeddedBrowserPageDragSourceKind;
    suggestedFileName?: string;
    url: string;
  },
) {
  const sourceUrl = normalizeUrl(input.url, input.pageUrl);
  if (!sourceUrl || seen.has(sourceUrl)) return;
  if (!input.allowNoKnownExtension && !hasResourceExtension(sourceUrl)) return;
  seen.add(sourceUrl);
  resources.push({
    mimeType: String(input.mimeType || '').trim() || undefined,
    pageUrl: String(input.pageUrl || '').trim() || undefined,
    sourceKind: input.sourceKind,
    sourceUrl,
    suggestedFileName: sanitizeFileName(
      input.suggestedFileName || fileNameFromUrl(sourceUrl, resources.length),
      `web-resource-${resources.length + 1}`,
    ),
  });
}

function extractHtmlResources(
  html: string,
  resources: EmbeddedBrowserPageDragFallbackResource[],
  seen: Set<string>,
) {
  if (!html) return;
  // Keep untrusted image and frame elements inert while inspecting their attributes.
  const template = document.createElement('template');
  template.innerHTML = html;
  const doc = template.content;
  const baseUrl = normalizeUrl(doc.querySelector('base[href]')?.getAttribute('href') || '');

  const images = doc.querySelectorAll('img');
  images.forEach((element) => {
    const sourceUrl = extractSrcsetCandidate(element.getAttribute('srcset') || '')
      || element.getAttribute('data-src')
      || element.getAttribute('data-original')
      || element.getAttribute('data-lazy-src')
      || element.getAttribute('src')
      || '';
    pushResource(resources, seen, {
      allowNoKnownExtension: true,
      pageUrl: baseUrl,
      sourceKind: 'image',
      url: sourceUrl,
    });
  });

  const downloads = doc.querySelectorAll('a[href][download]');
  downloads.forEach((element) => {
    pushResource(resources, seen, {
      allowNoKnownExtension: true,
      mimeType: element.getAttribute('type') || undefined,
      pageUrl: baseUrl,
      sourceKind: 'link',
      suggestedFileName: element.getAttribute('download') || undefined,
      url: element.getAttribute('href') || '',
    });
  });

  const media = doc.querySelectorAll('video[src],audio[src],source[src]');
  media.forEach((element) => {
    pushResource(resources, seen, {
      allowNoKnownExtension: true,
      mimeType: element.getAttribute('type') || undefined,
      pageUrl: baseUrl,
      sourceKind: 'media',
      url: element.getAttribute('src') || '',
    });
  });
  if (images.length === 1 && !media.length && Array.from(downloads).every(link => link.contains(images[0]))) {
    const image = resources.find(resource => resource.sourceKind === 'image');
    const link = images[0].closest('a[href]');
    if (image) return { image, href: normalizeUrl(link?.getAttribute('href') || '', baseUrl) };
  }
}

function publicImageDrop(
  image: EmbeddedBrowserPageDragFallbackResource,
  explicitImage: boolean,
): ExternalBrowserResourceDrop | undefined {
  const url = new URL(image.sourceUrl);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
  const extension = extensionFromUrl(image.sourceUrl);
  if (!PUBLIC_IMAGE_EXTENSIONS.has(extension) && (!explicitImage || RESOURCE_EXTENSIONS.has(extension))) return;
  if (url.username || url.password) return { fallbackResources: [] };
  return { fallbackResources: [image], publicImage: true };
}

export function extractExternalBrowserResourceDrop(
  dataTransfer: DataTransfer,
): ExternalBrowserResourceDrop {
  const customData = dataTransfer.getData(EMBEDDED_BROWSER_PAGE_DRAG_DATA_TYPE);
  const embedded = Boolean(customData) || normalizeDataTransferTypes(dataTransfer).includes(EMBEDDED_BROWSER_PAGE_DRAG_DATA_TYPE);
  const customSource = parseCustomDragSource(customData);
  const resources: EmbeddedBrowserPageDragFallbackResource[] = [];
  const seen = new Set<string>();

  if (customSource?.sourceUrl) {
    pushResource(resources, seen, {
      allowNoKnownExtension: true,
      sourceKind: 'unknown',
      url: customSource.sourceUrl,
    });
  }

  const html = dataTransfer.getData('text/html');
  const singleImage = extractHtmlResources(html, resources, seen);
  const uris = extractUrlsFromUriList(dataTransfer.getData('text/uri-list'));
  if (!embedded && singleImage && (uris.length <= 1 || uris.every(uri => {
    const url = normalizeUrl(uri);
    return url && (url === singleImage.image.sourceUrl || url === singleImage.href);
  }))) {
    // A linked image can carry its enclosing page as both URI and plain text.
    return publicImageDrop(singleImage.image, true) ?? { fallbackResources: [singleImage.image] };
  }

  const allowUnknownUri = resources.some((resource) => resource.sourceKind === 'image');
  uris.forEach((url) => {
    pushResource(resources, seen, {
      allowNoKnownExtension: allowUnknownUri,
      sourceKind: allowUnknownUri ? 'image' : 'unknown',
      url,
    });
  });

  const plainUrl = normalizeUrl(dataTransfer.getData('text/plain'));
  if (plainUrl && (customSource || hasResourceExtension(plainUrl))) {
    pushResource(resources, seen, {
      allowNoKnownExtension: Boolean(customSource),
      sourceKind: 'unknown',
      url: plainUrl,
    });
  }

  if (!embedded && resources.length === 1 && resources[0].sourceKind !== 'media') {
    const [resource] = resources;
    const drop = publicImageDrop(resource, false);
    if (drop) {
      // Never send ambiguous image addresses to a possibly signed-in browser.
      const consistent = !/<img\b/i.test(html) && uris.every(uri => normalizeUrl(uri) === resource.sourceUrl)
        && (!plainUrl || plainUrl === resource.sourceUrl);
      return consistent ? drop : { fallbackResources: [] };
    }
  }

  return {
    fallbackResources: resources,
    sessionId: customSource?.sessionId,
    tabId: customSource?.tabId,
  };
}

function toUploadCandidate(input: {
  cleanupPath: string;
  fileName: string;
  filePath: string;
  mimeType?: string;
  size: number;
}): UploadCandidateFile {
  const fileName = sanitizeFileName(input.fileName, 'web-resource');
  const fileLike = {
    name: fileName,
    path: input.filePath,
    size: Number(input.size || 0),
    type: String(input.mimeType || ''),
  } as FileWithPath;
  return {
    cleanupPath: input.cleanupPath,
    file: fileLike,
    relativePath: normalizeUploadRelativePath(fileName) || fileName,
  };
}

export async function stageExternalBrowserResourceUploadCandidates(
  drop: ExternalBrowserResourceDrop,
  isCurrent: () => boolean = () => true,
): Promise<UploadCandidateFile[]> {
  const stagePageDrag = window.electronEmbeddedBrowser?.stagePageDrag;
  if (typeof stagePageDrag !== 'function') {
    throw new Error('当前环境不支持内置浏览器资源拖拽导入');
  }
  if (drop.publicImage) {
    // A WebContentsView boundary can strip the marker. Only an explicit miss
    // may continue anonymously. A denied or failed capture must not be retried.
    const source = drop.fallbackResources[0].sourceUrl;
    const captured = await stagePageDrag({ requireCapturedSourceUrl: source });
    if (!Array.isArray(captured)) throw new CollectorFailure('internalError');
    if (captured.length) return captured.map(toUploadCandidate);
    if (!isCurrent()) throw new CollectorFailure('sessionChanged');
    const staged = await window.electronChromeCollector?.stageDroppedImage(source);
    if (!staged?.ok) throw new CollectorFailure(staged?.error ?? 'unavailable');
    return [toUploadCandidate(staged)];
  }
  const request: EmbeddedBrowserStagePageDragRequest = {
    fallbackResources: drop.fallbackResources,
    sessionId: drop.sessionId,
    tabId: drop.tabId,
  };
  const stagedFiles = await stagePageDrag(request);
  return stagedFiles.map(toUploadCandidate);
}
