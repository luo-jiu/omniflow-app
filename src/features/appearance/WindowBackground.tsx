import { useEffect, useLayoutEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { normalizeBackdrop, panelTransparency } from '@/shells/backdrop';
import type { ThemeSnapshot } from './theme-state';
import { readWallpaper } from './wallpaper-image';
import { WallpaperContext } from './wallpaper.context';

// A single filtered raster is shared by the full window, fixed scroll fades and
// detached windows. Blurring individual layers would also soften their edges.
async function prepareImage(id: string, blur: number) {
  const source = await readWallpaper(id);
  if (!source) throw new Error('Missing wallpaper');
  const bitmap = await createImageBitmap(source);
  try {
    if (!blur) return source;
    const scale = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) return source;
    const radius = blur * Math.max(width, height) / 1440;
    // Overscan both axes by the same factor to keep the source aspect ratio.
    const zoom = 1 + 6 * radius / Math.min(width, height);
    context.filter = `blur(${radius}px)`;
    context.drawImage(bitmap, width * (1 - zoom) / 2, height * (1 - zoom) / 2, width * zoom, height * zoom);
    return await canvas.convertToBlob({ type: 'image/webp', quality: .9 });
  } finally {
    bitmap.close();
  }
}

function useWallpaper(scope: string, id: string, blur: number) {
  const [result, setResult] = useState<{ scope: string; url: string; failed: boolean }>();
  useEffect(() => {
    if (!id) {
      setResult(undefined);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const image = await prepareImage(id, blur);
        if (!cancelled) setResult({ scope, url: URL.createObjectURL(image), failed: false });
      } catch {
        if (!cancelled) setResult({ scope, url: '', failed: true });
      }
    };
    // Coalesce slider changes and retain the previous raster until the new one is ready.
    const timer = setTimeout(load, blur ? 65 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [scope, id, blur]);
  useEffect(() => () => { if (result?.url) URL.revokeObjectURL(result.url); }, [result]);
  // A replacement can keep the old raster while decoding, but never across accounts.
  return id && result?.scope === scope ? result : { url: '', failed: false };
}

export function WindowBackground({ snapshot, children }: PropsWithChildren<{ snapshot: ThemeSnapshot }>) {
  const { requested, resolved: { mode } } = snapshot;
  const preference = requested.immersiveBackdrop ?? normalizeBackdrop(undefined);
  const { kind, imageId, imageIntensity, blur } = preference;
  const { url, failed } = useWallpaper(snapshot.accountScope, imageId, blur);
  const picture = kind === 'image' ? url : '';
  const custom = kind === 'image' ? Boolean(picture) : kind !== 'auto';
  const transparency = panelTransparency(preference, requested.shellId, mode);
  const value = useMemo(() => ({ url, failed, custom }), [url, failed, custom]);

  // Auxiliary documents mirror these local attributes and styles. Keep the
  // public cross-process snapshot restricted to its existing color contract.
  useLayoutEffect(() => {
    const body = document.body;
    body.setAttribute('data-window-background', picture ? 'image' : custom ? 'color' : 'default');
    body.style.setProperty('--shell-panel-opacity', `${100 - transparency}%`);
    body.style.setProperty('--window-image', picture ? `url("${picture}")` : 'none');
    body.style.setProperty('--window-image-shade', `${100 - imageIntensity * (mode === 'light' ? .41 : .31)}%`);
  }, [picture, custom, imageIntensity, mode, transparency]);

  return <WallpaperContext.Provider value={value}>{children}</WallpaperContext.Provider>;
}
