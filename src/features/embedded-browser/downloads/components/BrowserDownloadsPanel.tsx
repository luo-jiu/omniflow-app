import { useI18n } from '@/shared/i18n/react';
import { getDateTimeFormatter, getNumberFormatter, type MessageKey } from '@/shared/i18n';
import { useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import MoreIcon from '@/components/ui/more-icon';
import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { formatSize } from '@/utils/formatSize';
import type { BrowserDownloadItem } from '../types';
import { type BrowserDownloadDisplayItem, toBrowserDownloadDisplayItem } from './browser-download-display';
import { DownloadsCard, DownloadsToggle } from './BrowserDownloadsPanel.styles';

const labels = {
  downloading: 'browser.download.status.downloading',
  pending: 'browser.download.status.pending',
  importing: 'browser.download.status.importing',
  saving: 'browser.download.status.saving',
  imported: 'browser.download.status.imported',
  saved: 'browser.download.status.saved',
  'import-failed': 'browser.download.status.import-failed',
  unknown: 'browser.download.status.unknown',
  failed: 'browser.download.status.failed',
  cancelled: 'browser.download.status.cancelled',
  expired: 'browser.download.status.expired',
  unavailable: 'browser.download.status.unavailable',
} satisfies Record<BrowserDownloadItem['status'], MessageKey>;

type ItemAction = (downloadId: string) => void;
type DownloadActions = {
  onChooseDirectory: ItemAction;
  onClearTarget: ItemAction;
  onSaveLocal: ItemAction;
  onDiscard: ItemAction;
  onCancel: ItemAction;
  onRetryImport: ItemAction;
  onRetryCapture: ItemAction;
  onReveal: ItemAction;
};

function downloadingPercent({ receivedBytes, totalBytes }: Pick<BrowserDownloadDisplayItem, 'receivedBytes' | 'totalBytes'>, capture?: BrowserDownloadItem['capture']) {
  if (capture?.kind === 'hls') {
    return capture.stage === 'downloading-fragments' && capture.totalFragments
      ? Math.min(100, (capture.completedFragments ?? 0) * 100 / capture.totalFragments) : undefined;
  }
  return totalBytes > 0 ? Math.min(100, 100 * receivedBytes / totalBytes) : undefined;
}

function itemProgress(item: BrowserDownloadDisplayItem) {
  return item.status === 'downloading' || (item.streamActive && item.capture?.kind === 'hls')
    ? downloadingPercent(item, item.capture) : item.uploadPercent;
}

function needsDestination(item: Pick<BrowserDownloadItem, 'status'>) {
  return ['pending', 'import-failed', 'unknown'].includes(item.status);
}

export function BrowserDownloadsButton({ items, open, onToggle, buttonRef }: {
  items: BrowserDownloadItem[];
  open: boolean;
  onToggle: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const { t } = useI18n();
  const active = items.filter(item => ['downloading', 'importing', 'saving'].includes(item.status));
  const activeItem = active[0];
  const progress = active.length === 1 ? itemProgress(toBrowserDownloadDisplayItem(activeItem)) : undefined;
  const waiting = items.filter(item => needsDestination(item) || item.status === 'failed').length;
  const label = active.length ? t('browser.download.activeCount', { count: active.length })
    : waiting ? t('browser.download.waitingCount', { count: waiting })
      : t('browser.download.button');
  return (
    <DownloadsToggle
      type="button"
      className={`toolbar-action-btn${open ? ' is-active' : ''}`}
      aria-label={label}
      aria-expanded={open}
      aria-haspopup="dialog"
      ref={buttonRef}
      title={label}
      onClick={onToggle}
    >
      <OutlineIcon name="download" variant="rounded" selected={open || !!activeItem} />
      {activeItem ? (
        <svg className="download-ring" viewBox="0 0 24 24" aria-hidden="true" data-indeterminate={progress === undefined}>
          <circle className="download-ring-track" cx="12" cy="12" r="10.75" fill="none" strokeWidth="1.25" />
          <circle className="download-ring-value" cx="12" cy="12" r="10.75" pathLength="100" fill="none" strokeWidth="1.5"
            transform="rotate(-90 12 12)" strokeLinecap="round" strokeDasharray={`${Math.max(2, progress ?? 32)} 100`}
          />
        </svg>
      ) : waiting > 0 && !open ? <span className="download-indicator" aria-hidden="true" /> : null}
    </DownloadsToggle>
  );
}

function DownloadRow({ item, expanded, onMore, actions }: {
  item: BrowserDownloadDisplayItem;
  expanded: boolean;
  onMore: () => void;
  actions: DownloadActions;
}) {
  const { locale, t } = useI18n();
  const { id: downloadId, status, destination, sourceHost: source, fileName, mimeType, receivedBytes, totalBytes } = item;
  const fileIcon = useMemo(() => getFileNodeIcon(fileName.match(/\.([^.]+)$/)?.[1], fileName, { mimeType }), [fileName, mimeType]);
  const retained = needsDestination(item);
  const downloading = status === 'downloading';
  const importing = status === 'importing';
  const settled = ['imported', 'saved', 'failed', 'cancelled', 'expired', 'unavailable'].includes(status);
  const canCancel = (downloading && item.capture?.stage !== 'completed') || item.streamActive;
  const hasMore = retained || downloading || settled || canCancel;
  const progress = itemProgress(item);
  const hls = item.capture?.kind === 'hls' ? item.capture : undefined;
  let statusLabel = t(item.errorKey === 'browser.download.error.unknown' ? labels.unknown : labels[status]);
  if (item.hlsTransferLabel) statusLabel = t(item.hlsTransferLabel);
  else if (downloading && hls) {
    if (!hls.stage || hls.stage === 'preparing') statusLabel = t('capture.downloads.preparing');
    else if (hls.stage === 'ffmpeg' || hls.stage === 'rewriting-playlist') statusLabel = t('capture.downloads.finalizing');
    else if (hls.stage === 'completed') statusLabel = t('browser.download.status.saving');
  }
  const expiryTime = getDateTimeFormatter(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  let statusDetail: string | undefined;
  if (hls?.totalFragments && (((downloading || item.streamActive) && hls.stage === 'downloading-fragments') || status === 'failed')) {
    statusDetail = t('capture.downloads.progress', { done: hls.completedFragments ?? 0, total: hls.totalFragments });
  } else if ((downloading && !hls || item.streamActive) && (totalBytes || receivedBytes)) {
    statusDetail = totalBytes > 0 ? t('browser.download.bytesProgress', {
      received: formatSize(receivedBytes, locale), total: formatSize(totalBytes, locale),
    }) : formatSize(receivedBytes, locale);
  } else if (importing && progress !== undefined) {
    statusDetail = getNumberFormatter(locale, { style: 'percent' }).format(progress / 100);
  } else if ((retained || status === 'saved' || status === 'imported') && (totalBytes || receivedBytes)) {
    statusDetail = formatSize(totalBytes || receivedBytes, locale);
  }
  let primaryAction: { label: string; run: ItemAction } | undefined;
  if (status === 'failed' && hls?.canRetry) {
    primaryAction = { label: t('capture.downloads.retry'), run: actions.onRetryCapture };
  } else if (status === 'import-failed' && destination) {
    primaryAction = { label: t('browser.download.retry'), run: actions.onRetryImport };
  } else if ((downloading && !item.capture) || status === 'pending' || status === 'import-failed') {
    primaryAction = { label: destination ? t('browser.download.change') : t('browser.download.import'), run: actions.onChooseDirectory };
  } else if (status === 'imported' && item.canReveal) {
    primaryAction = { label: t('browser.download.reveal'), run: actions.onReveal };
  }

  function runMore(action: ItemAction) {
    onMore();
    action(downloadId);
  }

  return (
    <li className="download-item">
      <span className="file-icon" aria-hidden="true">{fileIcon}</span>
      <span className="file-name" title={source ? t('browser.download.fileSource', { name: fileName, host: source }) : fileName}>{fileName}</span>
      {hasMore && (
        <button className="icon-action more" type="button" aria-expanded={expanded} title={t('browser.download.more')}
          aria-label={t('browser.download.fileMore', { name: fileName })} onClick={onMore}>
          <MoreIcon horizontal />
        </button>
      )}
      <div className="item-body">
        <div className="status-actions">
          <div className="item-status">{statusDetail ? t('browser.download.statusDetail', { status: statusLabel, detail: statusDetail }) : statusLabel}</div>
          {primaryAction && (
            <button className="text-action primary-action" type="button" onClick={() => primaryAction.run(downloadId)}>
              {primaryAction.label}
            </button>
          )}
        </div>
        {(downloading || importing) && (
          <progress className="progress" aria-label={t('browser.download.fileStatus', { name: fileName, status: statusLabel })} value={progress} max={100} />
        )}
        {destination && <div className="destination" title={destination}>
          {downloading ? t('browser.download.storeAfter', { path: destination }) : destination}
        </div>}
        {retained && item.expiresAt && <div className="destination">
          <time dateTime={new Date(item.expiresAt).toISOString()}>{t('browser.download.expiry', { date: expiryTime.format(item.expiresAt) })}</time>
        </div>}
        {item.errorKey && <div className="error">{t(item.errorKey)}</div>}
      </div>
      {hasMore && expanded && (
        <div className="more-actions" role="group" aria-label={t('browser.download.more')}>
          {source && <div className="source-host" title={source}>{t('browser.download.source', { host: source })}</div>}
          {status === 'import-failed' && destination && <button type="button" className="text-action"
            onClick={() => runMore(actions.onChooseDirectory)}>{t('browser.download.change')}</button>}
          {retained && <button type="button" className="text-action"
            onClick={() => runMore(actions.onSaveLocal)}>{t('browser.download.save')}</button>}
          {downloading && !item.capture && destination && <button type="button" className="text-action"
            onClick={() => runMore(actions.onClearTarget)}>{t('browser.download.clear')}</button>}
          {canCancel && <button type="button" className="text-action"
            onClick={() => runMore(actions.onCancel)}>{t('browser.download.cancel')}</button>}
          {(retained || settled) && <button type="button" className={`text-action${retained ? ' destructive' : ''}`}
            onClick={() => runMore(actions.onDiscard)}>{retained ? t('browser.download.discard') : t('browser.download.remove')}</button>}
        </div>
      )}
    </li>
  );
}

export function BrowserDownloadsPanel({ items, onClose, ...actions }: DownloadActions & {
  items: BrowserDownloadDisplayItem[];
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, []);
  return (
    <DownloadsCard role="dialog" className="browser-downloads-panel" id="browser-downloads-panel" aria-labelledby="browser-downloads-title"
      onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (expandedId) {
          const active = event.currentTarget.querySelector<HTMLButtonElement>('.more[aria-expanded="true"]');
          setExpandedId(null);
          active?.focus({ preventScroll: true });
        } else onClose();
      }}>
      <header>
        <h2 id="browser-downloads-title">{t('browser.download.title')}</h2>
        <button ref={closeRef} type="button" className="icon-action" aria-label={t('browser.download.close')} title={t('browser.download.close')} onClick={onClose}>
          <OutlineIcon name="close" variant="rounded" />
        </button>
      </header>
      {items.length > 0 ? (
        <ul className="download-list">
          {items.map(item => <DownloadRow key={item.id} item={item} actions={actions}
            expanded={expandedId === item.id}
            onMore={() => setExpandedId(id => id === item.id ? null : item.id)}
          />)}
        </ul>
      ) : (
        <div className="empty-state"><OutlineIcon name="download" variant="rounded" />{t('browser.download.empty')}</div>
      )}
      {items.some(item => needsDestination(item) && !item.expiresAt) && <footer>{t('browser.download.retention')}</footer>}
    </DownloadsCard>
  );
}
