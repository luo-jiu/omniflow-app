import React from 'react';
import styled from 'styled-components';
import { HLS_TASK_SNAPSHOT_LIMIT } from '../../../../../electron/service/embedded-browser/contracts/hls';
import OutlineIcon from '@/components/ui/outline-icon';
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import { useI18n } from '@/shared/i18n/react';
import { hlsTransferLabel } from '../../downloads/components/browser-download-display';
import type { BrowserDownloadItem } from '../../downloads/types';
import { capturedOutputWorkflowCoordinator as downloads } from '../../workflows/captured-output-workflow-coordinator';
import { hlsFragmentStateLabel } from '../model/hls-fragment-state';
import {
  formatHlsDownloadError,
  listEmbeddedBrowserHlsTaskSnapshots,
  retryEmbeddedBrowserHlsPlanFailed,
  subscribeEmbeddedBrowserHlsTask,
  subscribeEmbeddedBrowserHlsRetryReleased,
  type EmbeddedBrowserHlsTaskProjection,
} from '../services/embedded-browser-resource.api';

const PAGE_SIZE = 24;
const stages = {
  preparing: 'capture.downloads.preparing', 'downloading-fragments': 'capture.downloads.downloading',
  'rewriting-playlist': 'capture.downloads.finalizing', ffmpeg: 'capture.downloads.finalizing',
  completed: 'capture.downloads.done', error: 'capture.downloads.failed',
} as const;

const List = styled.div`
  display: grid;
  align-content: start;
  gap: 2px;
  .hls-task { min-width: 0; border-radius: 6px; }
  .hls-task:nth-child(even) { background: var(--app-bg); }
  .hls-task-summary {
    display: grid;
    width: 100%;
    grid-template-columns: 16px minmax(0, 1fr) auto;
    grid-template-rows: auto;
    align-items: center;
    gap: 3px 5px;
    text-align: start;
    background: transparent;
    border: 0;
    color: var(--app-text);
    font: inherit;
    padding: 7px 6px;
    cursor: pointer;
  }
  .hls-task-summary > strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 13px; }
  .hls-task-summary > small, .hls-fragment { font-size: 12px; color: var(--app-text-secondary); }
  .hls-task-progress { grid-column: 2 / -1; font-variant-numeric: tabular-nums; }
  [data-failed='true'] { color: var(--app-danger-text); }
  .hls-task-details { padding: 0 7px 8px 21px; min-width: 0; }
  .hls-task-details p { margin: 5px 0; overflow-wrap: anywhere; font-size: 12px; }
  .hls-task-details p[role='alert'] { color: var(--app-danger-text); }
  .hls-task-controls, .hls-task-paging { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; margin: 5px 0; }
  .hls-fragment { display: flex; gap: 6px; justify-content: space-between; padding: 4px 5px; font-variant-numeric: tabular-nums; }
  .hls-fragment:nth-child(even) { background: var(--app-bg-elevated); }
  .hls-task-paging { justify-content: flex-end; color: var(--app-text-muted); font-size: 12px; }
`;

const DownloadRow = React.memo(function DownloadRow({ task, delivery }: {
  task: EmbeddedBrowserHlsTaskProjection; delivery?: BrowserDownloadItem;
}) {
  const { t } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const [expanded, setExpanded] = React.useState(false);
  const [failedOnly, setFailedOnly] = React.useState(false);
  const [requestedPage, setPage] = React.useState(0);
  const [retryPending, setRetryPending] = React.useState(false);
  const segmentStates = task.fragmentStates || '';
  const failedIndexes = React.useMemo(() => {
    const indexes: number[] = [];
    if (expanded) {
      for (let index = 0; index < segmentStates.length; index++) {
        if (segmentStates[index] === '3') indexes.push(index);
      }
    }
    return indexes;
  }, [expanded, segmentStates]);
  const total = failedOnly ? failedIndexes.length : segmentStates.length;
  const page = Math.min(requestedPage, Math.max(0, Math.ceil(total / PAGE_SIZE) - 1));
  const start = page * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, total);
  const title = task.displayName || t('capture.downloads.untitled');
  // FFmpeg finishing only confirms the source. A library save needs its own receipt.
  const status = delivery?.unavailableFrom === 'unknown' ? 'unknown'
    : delivery?.status === 'failed' && delivery.download.streamReady ? 'import-failed' : delivery?.status;
  const sourceFailed = task.status === 'error' && (!status || status === 'failed' || status === 'downloading');
  const transferLabel = delivery && hlsTransferLabel(delivery, task.stage);
  const label = transferLabel ?? (status && status !== 'downloading' ? `browser.download.status.${status}` as const : stages[task.stage]);

  async function retry() {
    if (retryPending || !task.canRetry || !task.requestId) return;
    setRetryPending(true);
    try {
      const result = await retryEmbeddedBrowserHlsPlanFailed(task.tabId, { requestId: task.requestId });
      if (!result.ok && !result.cancelled) toast.error(formatHlsDownloadError(result.error, t));
    } catch (error) {
      toast.error(formatHlsDownloadError(error instanceof Error ? error.message : undefined, t));
    } finally {
      setRetryPending(false);
    }
  }

  return (
    <article className="hls-task">
      <button className="hls-task-summary" aria-expanded={expanded} type="button" onClick={() => setExpanded(!expanded)}>
        <OutlineIcon name={expanded ? 'chevron-down' : 'chevron-right'} inheritColor />
        <strong title={title}>{title}</strong>
        <small data-failed={sourceFailed || status === 'import-failed' || status === 'failed'}>{t(label)}</small>
        {task.totalFragments != null && task.totalFragments > 0 && <small className="hls-task-progress">{t('capture.downloads.progress', {
          done: task.completedFragments ?? 0, total: task.totalFragments,
        })}</small>}
      </button>
      {expanded && <div className="hls-task-details">
        {sourceFailed && <p role="alert">{formatHlsDownloadError(task.error, t)}</p>}
        {status === 'unknown' && <p role="alert">{t('browser.download.error.unknown')}</p>}
        {task.status === 'success' && task.outputPath && status === 'saved' && <p>{task.outputPath}</p>}
        {(segmentStates || task.canRetry) && <div className="hls-task-controls">
          {!!segmentStates && <SegmentedControl role="group" aria-label={t('capture.downloads.segmentTitle')}>
            <TextSegmentButton aria-pressed={!failedOnly}
              onClick={() => { setFailedOnly(false); setPage(0); }}>{t('capture.downloads.all')}</TextSegmentButton>
            <TextSegmentButton aria-pressed={failedOnly}
              onClick={() => { setFailedOnly(true); setPage(0); }}>{t('capture.downloads.failedOnly', { count: failedIndexes.length })}</TextSegmentButton>
          </SegmentedControl>}
          {sourceFailed && task.canRetry && <button className="resource-card-btn" type="button" disabled={retryPending}
            onClick={() => void retry()}>{t('capture.downloads.retry')}</button>}
        </div>}
        {failedOnly && !total && <p>{t('capture.downloads.noFailed')}</p>}
        <div>{Array.from({ length: end - start }, (_, offset) => {
          const index = failedOnly ? failedIndexes[start + offset] : start + offset;
          const state = segmentStates[index];
          const label = hlsFragmentStateLabel(state, sourceFailed);
          return <div className="hls-fragment" key={index}><span>{t('capture.downloads.segment', { number: index + 1 })}</span>
            <span data-failed={state === '3'}>{label && t(label)}</span></div>;
        })}</div>
        {total > PAGE_SIZE && <div className="hls-task-paging">
          <span>{t('capture.section.range', { start: start + 1, end, total })}</span>
          <button type="button" className="resource-card-btn" disabled={page === 0}
            aria-label={t('capture.section.previous', { section: t('capture.downloads.segmentTitle') })}
            onClick={() => setPage(page - 1)}><OutlineIcon name="chevron-left" inheritColor /></button>
          <button type="button" className="resource-card-btn" disabled={end === total}
            aria-label={t('capture.section.next', { section: t('capture.downloads.segmentTitle') })}
            onClick={() => setPage(page + 1)}><OutlineIcon name="chevron-right" inheritColor /></button>
        </div>}
      </div>}
    </article>
  );
});

const noSubscription = () => () => {};

function DownloadList({ tasks, tabId }: { tasks: Map<string, EmbeddedBrowserHlsTaskProjection>; tabId: string }) {
  // Subscribing to a new coordinator starts a delivery session. Independent
  // panels only observe jobs already owned by this workspace.
  const matches = (row: BrowserDownloadItem) => row.capture?.kind === 'hls' && row.download.tabId === tabId
    && tasks.has(row.download.downloadId);
  const observe = downloads.getSnapshot().some(matches);
  const rows = React.useSyncExternalStore(observe ? downloads.subscribe : noSubscription, downloads.getSnapshot);
  const deliveries = new Map(rows.filter(matches).map(row => [row.download.downloadId, row]));
  return <List>{Array.from(tasks, ([id, task]) => (
    <DownloadRow key={id} task={task} delivery={deliveries.get(id)} />
  )).reverse()}</List>;
}

export default function EmbeddedBrowserHlsDownloads({ tabId, onCountChange, onActivity, visible }: {
  tabId: string; visible: boolean; onCountChange: (count: number) => void; onActivity: (tabId: string) => void;
}) {
  const { t } = useI18n();
  const [tasks, setTasks] = React.useState(() => new Map<string, EmbeddedBrowserHlsTaskProjection>());
  React.useEffect(() => {
    if (!window.electronEmbeddedBrowser?.onHlsTask) return;
    let current = true;
    const records = new Map<string, EmbeddedBrowserHlsTaskProjection>();
    const released = new Set<string>();
    function apply(events: EmbeddedBrowserHlsTaskProjection[], live = false) {
      if (!current) return;
      let changed = false;
      let started = false;
      for (const task of events) {
        const id = task.requestId;
        if (task.tabId !== tabId || !id?.startsWith('hls-save-')) continue;
        const previous = records.get(id);
        if (previous && previous.revision >= task.revision) continue;
        if (live) {
          released.delete(id);
          if (!previous || previous.status !== 'running') started = true;
        }
        records.set(id, released.has(id) ? { ...task, canRetry: false } : task);
        changed = true;
      }
      if (!changed) return;
      if (records.size > HLS_TASK_SNAPSHOT_LIMIT) {
        const oldest = [...records.entries()].sort((a, b) => a[1].revision - b[1].revision);
        for (const [id] of oldest.slice(0, records.size - HLS_TASK_SNAPSHOT_LIMIT)) {
          records.delete(id);
          released.delete(id);
        }
      }
      setTasks(new Map(records));
      if (started) onActivity(tabId);
    }
    const unsubscribe = subscribeEmbeddedBrowserHlsTask(event => apply([event], true));
    const unsubscribeRelease = subscribeEmbeddedBrowserHlsRetryReleased(event => {
      if (event.tabId !== tabId || !event.requestId.startsWith('hls-save-')) return;
      const previous = records.get(event.requestId);
      if (previous?.canRetry) {
        released.add(event.requestId);
        records.set(event.requestId, { ...previous, canRetry: false });
        setTasks(new Map(records));
      }
    });
    void listEmbeddedBrowserHlsTaskSnapshots(tabId).then(events => apply(events)).catch(() => {});
    return () => { current = false; unsubscribeRelease(); unsubscribe(); };
  }, [tabId, onActivity]);
  React.useEffect(() => { onCountChange(tasks.size); }, [tasks.size, onCountChange]);

  if (!visible) return null;
  if (!tasks.size) return <div className="resource-panel-empty">{t('capture.downloads.empty')}</div>;
  return <DownloadList tasks={tasks} tabId={tabId} />;
}
