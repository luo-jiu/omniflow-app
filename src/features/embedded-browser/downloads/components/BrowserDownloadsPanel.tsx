import { useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import { Ellipsis } from 'lucide-react';
import OutlineIcon from '@/components/ui/outline-icon';
import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { formatSize } from '@/utils/formatSize';
import type { BrowserDownloadItem } from '../types';
import type { BrowserDownloadDisplayItem } from './browser-download-display';
import { DownloadsCard, DownloadsToggle } from './BrowserDownloadsPanel.styles';

const labels = {
  downloading: '正在下载',
  pending: '已下载 · 待保存',
  importing: '正在存入资料库',
  saving: '正在保存到本机',
  imported: '已存入资料库',
  saved: '已保存到本机',
  'import-failed': '存入失败',
  unknown: '存入结果待核实',
  failed: '下载失败',
  cancelled: '下载已取消',
  expired: '暂存文件已过期',
  unavailable: '暂存文件不可用',
} satisfies Record<BrowserDownloadItem['status'], string>;

const expiryTime = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
});

type ItemAction = (downloadId: string) => void;
type DownloadActions = {
  onChooseDirectory: ItemAction;
  onClearTarget: ItemAction;
  onSaveLocal: ItemAction;
  onDiscard: ItemAction;
  onCancel: ItemAction;
  onRetryImport: ItemAction;
  onReveal: ItemAction;
};

function downloadingPercent({ receivedBytes, totalBytes }: Pick<BrowserDownloadDisplayItem, 'receivedBytes' | 'totalBytes'>) {
  return totalBytes > 0 ? Math.min(100, 100 * receivedBytes / totalBytes) : undefined;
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
  const active = items.filter(item => ['downloading', 'importing', 'saving'].includes(item.status));
  const activeItem = active[0];
  const progress = active.length === 1
    ? (activeItem.status === 'downloading' ? downloadingPercent(activeItem.download) : activeItem.uploadPercent)
    : undefined;
  const waiting = items.filter(item => needsDestination(item) || item.status === 'failed').length;
  const label = active.length ? `下载列表，${active.length} 项进行中` : waiting ? `下载列表，${waiting} 项待处理` : '下载列表';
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
  const { id: downloadId, status, destination, sourceHost: source, fileName, mimeType, receivedBytes, totalBytes } = item;
  const fileIcon = useMemo(() => getFileNodeIcon(fileName.match(/\.([^.]+)$/)?.[1], fileName, { mimeType }), [fileName, mimeType]);
  const retained = needsDestination(item);
  const downloading = status === 'downloading';
  const importing = status === 'importing';
  const settled = ['imported', 'saved', 'failed', 'cancelled', 'expired', 'unavailable'].includes(status);
  const hasMore = retained || downloading || settled;
  const progress = downloading ? downloadingPercent(item) : item.uploadPercent;
  const statusParts = [labels[status]];
  if (downloading) {
    statusParts.push(totalBytes > 0 ? `${formatSize(receivedBytes)} / ${formatSize(totalBytes)}` : formatSize(receivedBytes));
  } else if (importing && progress !== undefined) {
    statusParts.push(`${Math.round(progress)}%`);
  } else if ((retained || status === 'saved' || status === 'imported') && (totalBytes || receivedBytes)) {
    statusParts.push(formatSize(totalBytes || receivedBytes));
  }
  let primaryAction: { label: string; run: ItemAction } | undefined;
  if (status === 'import-failed' && destination) {
    primaryAction = { label: '重试存入', run: actions.onRetryImport };
  } else if (downloading || status === 'pending' || status === 'import-failed') {
    primaryAction = { label: destination ? '更改目录…' : '存入资料库…', run: actions.onChooseDirectory };
  } else if (status === 'imported' && item.canReveal) {
    primaryAction = { label: '在目录树中显示', run: actions.onReveal };
  }

  function runMore(action: ItemAction) {
    onMore();
    action(downloadId);
  }

  return (
    <li className="download-item">
      <span className="file-icon" aria-hidden="true">{fileIcon}</span>
      <span className="file-name" title={source ? `${fileName}\n来源：${source}` : fileName}>{fileName}</span>
      {hasMore && (
        <button className="icon-action more" type="button" aria-expanded={expanded} title="更多操作"
          aria-label={`${fileName} 的更多操作`} onClick={onMore}>
          <Ellipsis size={16} aria-hidden="true" />
        </button>
      )}
      <div className="item-body">
        <div className="status-actions">
          <div className="item-status">{statusParts.join(' · ')}</div>
          {primaryAction && (
            <button className="text-action primary-action" type="button" onClick={() => primaryAction.run(downloadId)}>
              {primaryAction.label}
            </button>
          )}
        </div>
        {(downloading || importing) && (
          <progress className="progress" aria-label={`${fileName} ${labels[status]}`} value={progress} max={100} />
        )}
        {destination && <div className="destination" title={destination}>
          {downloading ? '下载后存入 ' : ''}{destination}
        </div>}
        {retained && item.expiresAt && <div className="destination">
          暂存至 <time dateTime={new Date(item.expiresAt).toISOString()}>{expiryTime.format(item.expiresAt)}</time>
        </div>}
        {item.error && item.error !== labels[status] && <div className="error">{item.error}</div>}
      </div>
      {hasMore && expanded && (
        <div className="more-actions" role="group" aria-label="更多操作">
          {source && <div className="source-host" title={source}>来源：{source}</div>}
          {status === 'import-failed' && destination && <button type="button" className="text-action"
            onClick={() => runMore(actions.onChooseDirectory)}>更改目录…</button>}
          {retained && <button type="button" className="text-action"
            onClick={() => runMore(actions.onSaveLocal)}>另存到本机…</button>}
          {downloading && destination && <button type="button" className="text-action"
            onClick={() => runMore(actions.onClearTarget)}>取消自动存入</button>}
          {downloading && <button type="button" className="text-action"
            onClick={() => runMore(actions.onCancel)}>取消下载</button>}
          {(retained || settled) && <button type="button" className={`text-action${retained ? ' destructive' : ''}`}
            onClick={() => runMore(actions.onDiscard)}>{retained ? '丢弃暂存文件' : '移除记录'}</button>}
        </div>
      )}
    </li>
  );
}

export function BrowserDownloadsPanel({ items, onClose, ...actions }: DownloadActions & {
  items: BrowserDownloadDisplayItem[];
  onClose: () => void;
}) {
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
        <h2 id="browser-downloads-title">下载</h2>
        <button ref={closeRef} type="button" className="icon-action" aria-label="收起下载列表" title="收起下载列表" onClick={onClose}>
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
        <div className="empty-state"><OutlineIcon name="download" variant="rounded" />暂无下载</div>
      )}
      {items.some(item => needsDestination(item) && !item.expiresAt) && <footer>待保存的文件在本机暂存 24 小时</footer>}
    </DownloadsCard>
  );
}
