import React from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import ThemedDirectoryIcon from '@/features/appearance/ThemedDirectoryIcon';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { getMinimalNodeIconUrl } from '@/features/appearance/node-icon-assets';
import folderClosed from '@/assets/icons/material/folder-base.svg';
import folderOpen from '@/assets/icons/material/folder-base-open.svg';
import type { BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import {
  getCachedFaviconDataUrl,
} from '@/features/embedded-browser/services/favicon-cache';
import {
  getPersistableBookmarkIconUrl,
} from '@/features/embedded-browser/bookmarks/tree';
import type { BrowserTab } from './workspace-state';
import { isBrowserInternalTab } from './workspace-state';
import type { BookmarkIconDisplayEntry } from './bookmark-visual-helpers';
import { BOOKMARK_ICON_SIZE } from './layout-constants';

function canRenderImageUnderAppCsp(rawSrc: string) {
  if (!rawSrc) {
    return false;
  }
  if (rawSrc.startsWith('data:') || rawSrc.startsWith('blob:')) {
    return true;
  }
  if (rawSrc.startsWith('//')) {
    return false;
  }
  if (rawSrc.startsWith('/') || rawSrc.startsWith('./') || rawSrc.startsWith('../')) {
    return true;
  }
  try {
    const url = new URL(rawSrc);
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

const FaviconImage: React.FC<{
  alt?: string;
  className: string;
  src?: string | null;
}> = ({ alt = '', className, src }) => {
  const normalizedSrc = String(src || '').trim();
  const renderableSrc = canRenderImageUnderAppCsp(normalizedSrc) ? normalizedSrc : '';
  // Each source gets its own keyed component so a late image event belongs to that source.
  const [loaded, setLoaded] = React.useState(false);

  return (
    <>
      {!loaded ? (
        <span
          aria-hidden="true"
          className={`${className} favicon-fallback`}
        >
          <OutlineIcon name="browser" inheritColor />
        </span>
      ) : null}
      {renderableSrc ? (
        <img
          alt={alt}
          className={className}
          draggable={false}
          src={renderableSrc}
          style={{ display: loaded ? undefined : 'none' }}
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(false)}
        />
      ) : null}
    </>
  );
};

export function BookmarkFolderIcon({ expanded, overflow = false }: { expanded: boolean; overflow?: boolean }) {
  const theme = React.useContext(AppearanceViewContext);
  const asset = expanded ? 'folder-base-open' : 'folder-base';
  const mask = overflow && getMinimalNodeIconUrl(theme, asset);
  if (mask) return <span aria-hidden="true" className="bookmark-folder-icon" style={{
    display: 'block', width: BOOKMARK_ICON_SIZE, height: BOOKMARK_ICON_SIZE, flex: 'none',
    backgroundColor: theme?.mode === 'dark' ? '#f9a825' : '#b58932',
    mask: `url("${mask}") center / contain no-repeat`,
  }} />;
  return <ThemedDirectoryIcon alt="" className="bookmark-folder-icon" assetName={asset}
    src={expanded ? folderOpen : folderClosed} width={BOOKMARK_ICON_SIZE} height={BOOKMARK_ICON_SIZE} />;
}

export const BookmarkVisual: React.FC<{
  cacheOwnerKey?: string;
  displayIcon?: BookmarkIconDisplayEntry;
  item: BrowserBookmarkItem;
  expanded?: boolean;
}> = ({ cacheOwnerKey, displayIcon, item, expanded = false }) => {
  if (item.kind === 'folder') {
    return <BookmarkFolderIcon expanded={expanded} />;
  }
  const displayIconUrl = displayIcon?.dataUrl || '';
  const iconUrl = displayIconUrl
    || getCachedFaviconDataUrl({
      ownerKey: cacheOwnerKey,
      iconUrl: item.iconUrl,
      pageUrl: item.url,
    })
    || getPersistableBookmarkIconUrl(item.iconUrl);
  return (
    <FaviconImage
      key={iconUrl}
      className="bookmark-favicon"
      src={iconUrl}
    />
  );
};

export const BrowserTabVisual: React.FC<{ cacheOwnerKey?: string; tab: BrowserTab }> = ({ cacheOwnerKey, tab }) => {
  if (isBrowserInternalTab(tab)) {
    return (
      <span className="browser-tab-favicon favicon-fallback" aria-hidden="true">
        <OutlineIcon name={tab.kind === 'history' ? 'recent-files' : 'settings'} variant="rounded" inheritColor />
      </span>
    );
  }
  if (tab.isLoading) {
    return (
      <span className="browser-tab-favicon browser-tab-loading" aria-hidden="true">
        <OutlineIcon name="loading" inheritColor />
      </span>
    );
  }
  const iconUrl = tab.iconUrl ?? getCachedFaviconDataUrl({
    ownerKey: cacheOwnerKey,
    iconUrl: tab.iconSourceUrl,
    pageUrl: tab.url,
  });
  return (
    <FaviconImage
      key={iconUrl}
      className="browser-tab-favicon"
      src={iconUrl}
    />
  );
};
