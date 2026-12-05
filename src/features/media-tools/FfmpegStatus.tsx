import React from 'react';
import styled from 'styled-components';
import { Button } from '@douyinfe/semi-ui';
import OutlineIcon, { type OutlineIconName } from '@/components/ui/outline-icon';
import { useI18n } from '@/shared/i18n/react';
import type { FfmpegRuntimeStatus } from '@/shared/media-ffmpeg';

const Controls = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  min-width: 0;
  color: var(--app-text-muted);
  font-size: 12px;
  .runtime-label { display: inline-flex; gap: 6px; align-items: center; overflow-wrap: anywhere; }
  .runtime-label[data-icon="check"] { color: var(--app-text); }
  .runtime-label[data-icon="check"] > .app-outline-icon { color: var(--app-success-text); }
  .runtime-label[data-icon="circle-x"] > .app-outline-icon { color: var(--app-danger-text); }
  .runtime-action.semi-button { border-radius: var(--app-radius-medium); }
  [role="alert"] { flex-basis: 100%; color: var(--app-danger-text); }
`;

export default function FfmpegStatus({ onAvailabilityChange }: { onAvailabilityChange?: (available: boolean) => void }) {
  const { t } = useI18n();
  const [status, setStatus] = React.useState<FfmpegRuntimeStatus>();
  const [busy, setBusy] = React.useState<'check' | 'install' | null>('check');
  const [error, setError] = React.useState<'check' | 'install' | 'download' | null>(null);
  const revision = React.useRef(0);
  const run = React.useCallback(async (action: 'check' | 'install') => {
    const request = ++revision.current;
    setBusy(action);
    setError(null);
    try {
      const bridge = window.electronAPI;
      const result = await (action === 'install' ? bridge.installFfmpeg() : bridge.getFfmpegStatus());
      if (request !== revision.current) return;
      setStatus(result);
      onAvailabilityChange?.(Boolean(result.executable));
    } catch {
      if (request !== revision.current) return;
      setError(action);
      if (action === 'check') {
        setStatus(undefined);
        onAvailabilityChange?.(false);
      }
    } finally {
      if (request === revision.current) setBusy(null);
    }
  }, [onAvailabilityChange]);

  React.useEffect(() => {
    void run('check');
    return () => { revision.current += 1; };
  }, [run]);
  React.useEffect(() => {
    if (!status?.installing || busy) return;
    const timer = window.setTimeout(() => void run('check'), 1500);
    return () => window.clearTimeout(timer);
  }, [busy, status, run]);

  const installing = busy === 'install' || status?.installing;
  const probeMissing = Boolean(status?.executable && !status.ffprobe);
  let icon: OutlineIconName = 'alert';
  let label = 'FFmpeg';
  if (installing || busy) {
    icon = 'loading';
    label = t(installing ? 'media.ffmpeg.installing' : 'media.ffmpeg.checking');
  } else if (status) {
    icon = status.executable ? 'check' : 'circle-x';
    label = status.executable ? `FFmpeg ${status.executable.version}` : t('media.ffmpeg.missing');
  }
  const openDownloads = () => void window.electronAPI.openFfmpegDownloadPage().catch(() => setError('download'));

  return <Controls>
    <span role="status" className="runtime-label" data-icon={icon}
      title={[status?.executable?.path, status?.ffprobe && `FFprobe ${status.ffprobe.version} · ${status.ffprobe.path}`].filter(Boolean).join('\n') || undefined}>
      <OutlineIcon name={icon} />{label}
    </span>
    <Button theme="borderless" size="small" disabled={Boolean(busy || installing)}
      icon={<OutlineIcon name="refresh" />} title={t('media.ffmpeg.check')} aria-label={t('media.ffmpeg.check')}
      onClick={() => void run('check')} />
    {probeMissing && !installing && <span>{t('media.ffmpeg.probeMissing')}</span>}
    {status && (!status.executable || probeMissing) && !installing && (
      status.installer === 'homebrew'
        ? <Button className="runtime-action" size="small" disabled={Boolean(busy)} onClick={() => void run('install')}>{t('media.ffmpeg.install')}</Button>
        : <Button className="runtime-action" size="small" onClick={openDownloads}>{t('media.ffmpeg.download')}</Button>
    )}
    {error && <span role="alert">{t(error === 'install' ? 'media.ffmpeg.installError' : error === 'download' ? 'media.ffmpeg.downloadError' : 'media.ffmpeg.checkError')}
      {error === 'install' && <Button className="runtime-action" size="small" theme="borderless" onClick={openDownloads}>{t('media.ffmpeg.download')}</Button>}
    </span>}
  </Controls>;
}
