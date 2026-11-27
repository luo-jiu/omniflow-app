import { getMinimalNodeIconSvg, resolveMinimalFolderStyle } from '@/shared/minimal-node-icons';
import type { DirectoryMenuIconTheme } from '@/shared/directory-menu';
import type { ThemeView } from './theme-view';

const minimalIconUrls = new Map<string, string>();

export function getMinimalNodeIconUrl(view: ThemeView | null, assetName: string): string | undefined {
  if (!view) return undefined;
  const style = resolveMinimalFolderStyle(view.iconThemeId);
  if (!style) return undefined;
  const key = `${style}:${view.mode}:${assetName}`;
  const cached = minimalIconUrls.get(key);
  if (cached !== undefined) return cached;

  const svg = getMinimalNodeIconSvg(assetName, view.mode, style);
  if (!svg) return undefined;
  const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  minimalIconUrls.set(key, url);
  return url;
}

export function resolveDirectoryMenuIconTheme(view: ThemeView | null): DirectoryMenuIconTheme {
  if (view) {
    const style = resolveMinimalFolderStyle(view.iconThemeId);
    if (style === 'original') return `minimal-${view.mode}`;
    if (style) return `minimal-${style}-${view.mode}`;
  }
  return view?.iconThemeId === 'omniflow.outline' ? 'outline' : 'material';
}
