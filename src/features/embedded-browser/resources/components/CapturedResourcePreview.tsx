import React from 'react';
import { useI18n } from '@/shared/i18n/react';
import {
  cancelCapturedResourcePreview,
  closeCapturedMediaPreview,
  inspectEmbeddedBrowserCapturedResource,
  openCapturedMediaPreview,
} from '../services/embedded-browser-resource.api';
import { isHttpResource } from '../services/embedded-browser-resource-request';
import type { getCapturedPreviewKind } from '../model/embedded-browser-resource.presentation';
import type { EmbeddedBrowserCapturedResource } from '../types';

type PreviewKind = NonNullable<ReturnType<typeof getCapturedPreviewKind>>;
type PreviewProps = { resource: EmbeddedBrowserCapturedResource; kind: PreviewKind; title: string };

function MediaPreview({ src, kind, title, isSegment }: {
  src: string; kind: Exclude<PreviewKind, 'subtitle'>; title: string; isSegment: boolean;
}) {
  const { t } = useI18n();
  const [ready, setReady] = React.useState(false);
  const [audioOnly, setAudioOnly] = React.useState(false);
  const [error, setError] = React.useState<'decode' | 'read'>();
  const elementRef = React.useRef<HTMLMediaElement | HTMLImageElement | null>(null);
  const attach = (element: HTMLMediaElement | HTMLImageElement | null) => { elementRef.current = element; };
  React.useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    if (element.getAttribute('src') !== src) element.setAttribute('src', src);
    return () => {
      if ('pause' in element) element.pause();
      element.removeAttribute('src');
      if ('load' in element) element.load();
    };
  }, [src, error, audioOnly]);
  if (error) return <span role="status">{t(error === 'decode' && isSegment
    ? 'capture.preview.segmentUnavailable' : 'capture.preview.unavailable')}</span>;
  const mediaProps = {
    'aria-label': title, src, controls: true, hidden: !ready, preload: ready ? 'metadata' : 'auto',
    ref: attach,
    onLoadedData: (event: React.SyntheticEvent<HTMLMediaElement>) => {
      const media = event.currentTarget;
      // Some DASH audio tracks are captured as generic M4S files. Let the decoder identify them.
      if ('videoWidth' in media && media.videoWidth === 0) {
        setAudioOnly(true);
        return;
      }
      setReady(true);
    },
    onError: (event: React.SyntheticEvent<HTMLMediaElement>) => setError(event.currentTarget.error?.code === 3 ? 'decode' : 'read'),
  };
  let preview: React.ReactElement;
  if (kind === 'image') {
    preview = <img ref={attach} src={src} alt={title} hidden={!ready} onLoad={() => setReady(true)} onError={() => setError('read')} />;
  } else if (kind === 'audio' || audioOnly) {
    preview = <audio {...mediaProps} />;
  } else {
    preview = <video {...mediaProps} playsInline muted />;
  }
  return <>
    {!ready && <span role="status">{t('capture.preview.loading')}</span>}
    {preview}
  </>;
}

function PageMediaPreview({ resource, kind, title }: { resource: EmbeddedBrowserCapturedResource; kind: 'audio' | 'video'; title: string }) {
  const { t } = useI18n();
  const { id, tabId } = resource;
  const [source, setSource] = React.useState<string | null>();
  React.useEffect(() => {
    let closed = false;
    let sessionId: string | undefined;
    const release = (session: string) => { void closeCapturedMediaPreview(tabId, session).catch(() => {}); };
    void openCapturedMediaPreview(tabId, id).then(handle => {
      if (closed) {
        release(handle.sessionId);
        return;
      }
      sessionId = handle.sessionId;
      setSource(handle.url);
    }).catch(() => { if (!closed) setSource(null); });
    return () => {
      closed = true;
      if (sessionId) release(sessionId);
    };
  }, [tabId, id]);
  if (!source) return <span role="status">{t(source === null ? 'capture.preview.unavailable' : 'capture.preview.loading')}</span>;
  return <MediaPreview key={source} src={source} kind={kind} title={title} isSegment={resource.ext?.toLowerCase() === 'm4s'} />;
}

function DocumentResourcePreview({ resource, kind, title }: PreviewProps) {
  const { t } = useI18n();
  const { id, tabId, mimeType, ext } = resource;
  const [data, setData] = React.useState<{ src?: string; text?: string; failed?: boolean }>({});
  React.useEffect(() => {
    let disposed = false;
    let pending = true;
    let objectUrl: string | undefined;
    const requestId = crypto.randomUUID();
    async function load() {
      const result = await inspectEmbeddedBrowserCapturedResource(tabId, id, kind === 'subtitle' ? 'utf8' : 'base64', requestId);
      if (disposed) return;
      if (!result?.body || result.truncated || result.status < 200 || result.status >= 300) throw new Error('CAPTURE_PREVIEW_UNAVAILABLE');
      if (kind === 'subtitle') {
        setData({ text: result.body });
        return;
      }
      const binary = atob(result.body);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const type = [result.contentType, mimeType].find(value => value?.toLowerCase().startsWith(kind + '/'));
      objectUrl = URL.createObjectURL(new Blob([bytes], { type }));
      setData({ src: objectUrl });
    }
    setData({});
    void load().catch(() => { if (!disposed) setData({ failed: true }); }).finally(() => { pending = false; });
    return () => {
      disposed = true;
      if (pending) void cancelCapturedResourcePreview(tabId, requestId).catch(() => {});
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, tabId, kind, mimeType]);
  if (data.failed) return <span role="status">{t('capture.preview.unavailable')}</span>;
  if (data.text) return <pre aria-label={title}>{data.text}</pre>;
  if (data.src && kind !== 'subtitle') return <MediaPreview key={data.src} src={data.src} kind={kind} title={title} isSegment={ext?.toLowerCase() === 'm4s'} />;
  return <span role="status">{t('capture.preview.loading')}</span>;
}

export default function CapturedResourcePreview(props: PreviewProps) {
  const { resource, kind, title } = props;
  const { t } = useI18n();
  const hasPageContext = resource.source === 'network' && Boolean(resource.context?.headerNames.length);
  const [hadPageContext, setHadPageContext] = React.useState(hasPageContext);
  React.useEffect(() => {
    if (hasPageContext) setHadPageContext(true);
  }, [hasPageContext]);
  if (kind !== 'subtitle' && isHttpResource(resource)) {
    if (kind !== 'image' && (hasPageContext || hadPageContext)) {
      if (!hasPageContext) return <span role="status">{t('capture.preview.sourceExpired')}</span>;
      return <PageMediaPreview key={resource.url} resource={resource} kind={kind} title={title} />;
    }
    return <MediaPreview key={resource.url} src={resource.url} kind={kind} title={title} isSegment={resource.ext?.toLowerCase() === 'm4s'} />;
  }
  return <DocumentResourcePreview {...props} />;
}
