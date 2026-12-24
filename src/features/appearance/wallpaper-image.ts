export const WALLPAPER_ACCEPT = 'image/jpeg,image/png,image/webp,image/avif';

const MAX_BYTES = 32 * 1024 * 1024;
const MAX_EDGE = 2560;
const STORE = 'images';

// Extensions and File.type alone cannot distinguish a renamed SVG from a raster.
async function checkSource(file: File) {
  if (!file.size || file.size > MAX_BYTES) throw new Error('Invalid wallpaper size');
  const header = String.fromCharCode(...new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (header.startsWith('\xff\xd8\xff') || header.startsWith('\x89PNG\r\n\x1a\n')
    || (header.startsWith('RIFF') && header.startsWith('WEBP', 8))
    || header.startsWith('ftypavif', 4) || header.startsWith('ftypavis', 4)) return;
  throw new Error('Unsupported wallpaper format');
}

async function prepareWallpaper(file: File) {
  await checkSource(file);
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    // Inspect intrinsic dimensions before requesting a decoded bitmap.
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Invalid wallpaper'));
      image.src = url;
    });
    const { naturalWidth: width, naturalHeight: height } = image;
    const edge = Math.max(width, height);
    if (!width || !height || edge > 16384 || width * height > 48_000_000) {
      throw new Error('Invalid wallpaper dimensions');
    }
    const scale = Math.min(1, MAX_EDGE / edge);
    const bitmap = await createImageBitmap(file, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: 'high',
    });
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Wallpaper canvas unavailable');
      context.drawImage(bitmap, 0, 0);
      // Store a static, metadata-free copy. The original never enters the appearance snapshot.
      return canvas.convertToBlob({ type: 'image/webp', quality: .88 });
    } finally {
      bitmap.close();
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function withImages<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('omniflow-wallpapers', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      tx.onabort = () => reject(tx.error ?? new Error('Wallpaper storage failed'));
      const request = run(tx.objectStore(STORE));
      // A successful request can still be rolled back, e.g. on quota failure.
      tx.oncomplete = () => resolve(request.result);
    });
  } finally {
    db.close();
  }
}

function validImage(value: unknown): value is Blob {
  return value instanceof Blob && value.type === 'image/webp' && value.size > 0 && value.size <= MAX_BYTES;
}

export async function importWallpaper(file: File): Promise<string> {
  const image = await prepareWallpaper(file);
  if (!validImage(image)) throw new Error('Wallpaper encoding failed');
  const id = crypto.randomUUID();
  await withImages('readwrite', store => store.add(image, id));
  return id;
}

export async function readWallpaper(id: string): Promise<Blob | undefined> {
  const image: unknown = await withImages('readonly', store => store.get(id));
  return validImage(image) ? image : undefined;
}

export async function discardWallpaper(id: string): Promise<void> {
  await withImages('readwrite', store => store.delete(id));
}
