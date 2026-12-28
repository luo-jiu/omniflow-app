import type { ReactNode } from 'react';
import { Empty, Progress, Spin, Tag } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import OutlineIcon, { type OutlineIconName } from '@/components/ui/outline-icon';
import { RecordsPanel } from '@/components/ui/records-page';
import { stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { getNumberFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';

const Panel = styled(RecordsPanel)`
  ${stripedListStyles}
  --striped-list-surface: transparent;
  --striped-list-row-height: auto;
  container: transfers / inline-size;
  color: var(--app-text-secondary);
  font-size: 12px;
  line-height: 1.5;

  [data-tone="running"] { --tone: var(--app-accent); }
  [data-tone="completed"] { --tone: var(--app-success-text); }
  [data-tone="failed"] { --tone: var(--app-danger-text); }
  [data-tone="paused"] { --tone: var(--app-warning-text); }
  [data-tone="quiet"] { --tone: var(--app-text-muted); }

  .summary, .counts, .counts > span {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .summary {
    justify-content: space-between;
    gap: 12px;
    min-height: 28px;
    box-sizing: content-box;
    padding: 8px 18px;
    border-bottom: 1px solid var(--app-border);
    background: color-mix(in srgb, var(--app-panel) 14%, transparent);
  }
  .counts { flex-wrap: wrap; gap: 4px 18px; }
  .counts > span { white-space: nowrap; }
  .counts b { font-size: 13px; font-weight: 600; color: var(--app-text); }
  .counts > span::before {
    content: '';
    border-radius: 50%;
    width: 6px;
    height: 6px;
    background: var(--tone);
  }
  .entries { padding: 6px; }
  .entries > article {
    ${stripedListRowStyles}
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: 'icon info side' '. error error' 'tree tree tree';
    align-items: center;
    column-gap: 12px;
    padding: 14px;
  }
  .task-icon {
    grid-area: icon;
    width: 36px;
    height: 36px;
    border-radius: var(--app-radius-medium);
    background: color-mix(in srgb, var(--app-accent) 10%, transparent);
    color: var(--app-accent);
    display: grid;
    place-items: center;
  }
  .task-info { grid-area: info; min-width: 0; }
  .task-heading, .metrics, .row-timing, .side, .row-actions, .meter {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .task-heading strong, .object-key {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .task-heading strong { user-select: none; min-width: 0; color: var(--app-text); font-size: 14px; font-weight: 600; }
  .metrics, .row-timing { flex-wrap: wrap; gap: 2px 12px; }
  .metrics { margin-top: 4px; overflow-wrap: anywhere; }
  .row-timing { color: var(--app-text-muted); }
  .side { grid-area: side; justify-content: flex-end; gap: 14px; }
  .status-tag.semi-tag {
    background: color-mix(in srgb, var(--tone) 9%, transparent);
    color: var(--tone);
    font-size: 12px;
    font-weight: 500;
    border-radius: var(--app-radius-large);
    padding: 2px 9px;
    height: 22px;
    max-width: 48%;
    flex: none;
  }
  .meter { color: var(--tone); width: clamp(146px, 25cqi, 220px); }
  .meter .semi-progress { flex: 1; min-width: 0; }
  .meter > span { white-space: nowrap; text-align: end; min-width: 5.5ch; }
  .row-actions { gap: 4px; }
  .row-actions .semi-button { border-radius: var(--app-radius-medium); padding-inline: 8px; height: 28px; font-size: 12px; }
  .error, .error-count { color: var(--app-danger-text); }
  .error {
    grid-area: error;
    margin-top: 6px;
    overflow-wrap: anywhere;
    font-size: 12px;
  }
  .tree { grid-area: tree; }
  @container transfers (max-width: 620px) {
    .summary { padding: 8px 12px; }
    .counts { gap: 2px 10px; }
    .entries > article {
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-areas: 'icon info' '. error' '. side' 'tree tree';
      padding: 10px 7px;
      column-gap: 9px;
    }
    .task-icon { align-self: start; width: 32px; height: 32px; }
    .entries > article:has(.side):not(:has(.meter)) {
      grid-template-columns: auto minmax(0,1fr) auto;
      grid-template-areas: 'icon info side' '. error error' 'tree tree tree';
    }
    .side { margin-top: 6px; flex-wrap: wrap; gap: 6px; }
    .meter { flex: 1 0 min(132px, 100%); width: auto; }
  }
  @container transfers (max-width: 380px) {
    .entries > article:has(.side .semi-button):not(:has(.meter)) {
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-areas: 'icon info' '. error' '. side' 'tree tree';
    }
  }
`;

export type TaskTone = 'running' | 'completed' | 'failed' | 'paused' | 'quiet';

export function TransferList({ total, counts, actions, children }: {
  total: number;
  counts: [TaskTone, string, number][];
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { locale, t } = useI18n();
  const numbers = getNumberFormatter(locale);
  return <Panel>
    <div className="summary">
      <div className="counts">
        <b>{t('transfer.total', { count: total })}</b>
        {counts.map(([tone, label, count]) => count > 0 && (
          <span key={label} data-tone={tone}>{label} {numbers.format(count)}</span>
        ))}
      </div>
      {actions}
    </div>
    <div className="entries">{children}</div>
  </Panel>;
}

export function TransferRow({ icon, name, tone, label, metrics, progress, actions, error, children }: {
  icon: ReactNode; name: string; tone: TaskTone; label: string; metrics: ReactNode;
  progress?: { value: number; label: string; precision?: number };
  actions?: ReactNode; error?: string; children?: ReactNode;
}) {
  const { locale } = useI18n();
  const precision = progress?.precision ?? 0;
  return <article data-tone={tone}>
    <div className="task-icon">{icon}</div>
    <div className="task-info">
      <div className="task-heading">
        <strong title={name}>{name}</strong>
        <Tag className="status-tag" size="small">{label}</Tag>
      </div>
      <div className="metrics">{metrics}</div>
    </div>
    {(progress || actions) && <div className="side">
      {progress && <div className="meter">
        <Progress percent={progress.value} size="small" showInfo={false} stroke="var(--tone)"
          orbitStroke="var(--app-border-strong)" aria-label={progress.label} />
        <span>{getNumberFormatter(locale, { style: 'percent', minimumFractionDigits: precision,
          maximumFractionDigits: precision }).format(progress.value / 100)}</span>
      </div>}
      {actions && <div className="row-actions">{actions}</div>}
    </div>}
    {error && <div className="error">{error}</div>}
    {children}
  </article>;
}

const Placeholder = styled(RecordsPanel)`
  display: grid;
  place-items: center;
  min-height: 176px;
  padding: 16px;
  text-align: center;
  overflow-wrap: anywhere;
  .semi-empty-description { color: var(--app-text-secondary); font-size: 13px; }
  .placeholder-icon {
    color: var(--app-accent);
    background: var(--app-accent-soft);
    display: inline-grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
  }
`;

export function TransferPlaceholder({ text, icon }: { text: string; icon?: OutlineIconName }) {
  return <Placeholder role="status">{icon
    ? <Empty image={<span className="placeholder-icon"><OutlineIcon name={icon} inheritColor /></span>} description={text} />
    : <Spin aria-label={text} />}</Placeholder>;
}
