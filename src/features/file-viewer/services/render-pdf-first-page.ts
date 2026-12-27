import { AnnotationMode, getDocument, PDFWorker, type PDFDocumentLoadingTask, type RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const RENDER_TIMEOUT_MS = 3500;

export async function renderPdfFirstPage(
  bytes: Uint8Array, signal?: AbortSignal, size: 'thumbnail' | 'preview' = 'thumbnail',
): Promise<string | null> {
  if (signal?.aborted || typeof Worker === 'undefined') return null;

  const maxWidth = size === 'preview' ? 1152 : 288;
  const maxHeight = size === 'preview' ? 1536 : 384;
  const port = new Worker(workerUrl, { type: 'module' });
  let worker: PDFWorker | undefined;
  let loading: PDFDocumentLoadingTask | undefined;
  let render: RenderTask | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let stop: (() => void) | undefined;
  try {
    worker = PDFWorker.fromPort({ port });
    loading = getDocument({
      data: bytes,
      worker,
      enableXfa: false,
      isEvalSupported: false,
      maxImageSize: 8_000_000,
      canvasMaxAreaInBytes: 4_000_000,
    });
    const task = loading;
    const renderPage = async () => {
      const pdf = await task.promise;
      if (task.destroyed || signal?.aborted) return null;
      const page = await pdf.getPage(1);
      if (task.destroyed || signal?.aborted) return null;
      const pageSize = page.getViewport({ scale: 1 });
      const scale = Math.min(maxWidth / pageSize.width, maxHeight / pageSize.height);
      if (!Number.isFinite(scale) || scale <= 0) return null;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.min(maxWidth, Math.ceil(viewport.width)));
      canvas.height = Math.max(1, Math.min(maxHeight, Math.ceil(viewport.height)));
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) return null;
      render = page.render({ canvasContext: context, viewport, background: '#fff', annotationMode: AnnotationMode.DISABLE });
      await render.promise;
      render = undefined;
      return canvas.toDataURL('image/png');
    };
    const cancelled = new Promise<null>(resolve => {
      stop = () => resolve(null);
      deadline = setTimeout(stop, RENDER_TIMEOUT_MS);
      signal?.addEventListener('abort', stop, { once: true });
      port.addEventListener('error', stop, { once: true });
    });
    return await Promise.race([renderPage(), cancelled]);
  } finally {
    clearTimeout(deadline);
    if (stop) {
      signal?.removeEventListener('abort', stop);
      port.removeEventListener('error', stop);
    }
    render?.cancel();
    if (loading) {
      let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
      // A failed or unresponsive worker may not acknowledge graceful cleanup.
      await Promise.race([
        loading.destroy().catch(() => undefined),
        new Promise<void>(resolve => { cleanupTimer = setTimeout(resolve, 200); }),
      ]);
      clearTimeout(cleanupTimer);
    }
    worker?.destroy();
    port.terminate();
  }
}
