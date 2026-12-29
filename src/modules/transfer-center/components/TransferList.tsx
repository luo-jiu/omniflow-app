import type { ReactNode } from 'react';
import { Empty, Progress, Spin, Tag } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { RecordsArt } from '@/components/ui/records-page';
import { stripedListFillerStyles, stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { getNumberFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';

const Panel = styled.div`
  ${stripedListStyles}
  --striped-list-surface: transparent;
  --striped-list-row-height: 60px;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
  container: transfers / inline-size;
  color: var(--app-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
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
    flex: none;
    justify-content: space-between;
    gap: 12px;
    min-height: 28px;
    box-sizing: content-box;
    margin-inline: 10px;
    padding: 4px 8px;
    border-bottom: 1px solid var(--app-border);
    user-select: none;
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
  .entries {
    ${workspaceScrollbarStyles}
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding-inline: 10px;
  }
  .entries > article {
    ${stripedListRowStyles}
    flex: none;
    box-sizing: border-box;
    height: auto;
    min-height: var(--striped-list-row-height);
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: 'icon info side' '. error error' 'tree tree tree';
    align-items: center;
    column-gap: 10px;
    padding: 8px;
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
  .task-heading strong { user-select: none; min-width: 0; color: var(--app-text); font-size: 13px; font-weight: 600; }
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
  &[data-single-line] {
    --striped-list-row-height: 40px;
    .entries { --transfer-meter-width: clamp(122px, 20cqi, 238px); }
    .entries > article {
      grid-template-areas: 'icon info side' 'tree tree tree';
      grid-template-rows: 30px auto;
      padding: 5px 8px;
      column-gap: 8px;
    }
    .task-icon { width: 32px; height: 30px; }
    .task-info { display: flex; align-items: center; gap: 12px; }
    .task-heading { flex: 1; min-width: 0; }
    .status-tag.semi-tag { max-width: none; }
    .metrics, .row-timing { margin: 0; flex-wrap: nowrap; white-space: nowrap; }
    .metrics { flex: none; }
    .side { gap: 10px; }
    .meter { width: var(--transfer-meter-width); }
    .meter > span { width: 50px; }
  }
  @container transfers (max-width: 620px) {
    .summary { padding-inline: 4px; gap: 6px; }
    .counts { gap: 2px 10px; }
    &[data-single-line] {
      .entries > article { padding-inline: 4px; column-gap: 5px; }
      .task-heading, .side { gap: 4px; }
      .entries { --transfer-meter-width: 116px; }
    }
    &:not([data-single-line]) {
      .entries > article {
        grid-template-columns: auto minmax(0, 1fr);
        grid-template-areas: 'icon info' '. error' '. side' 'tree tree';
        padding-inline: 4px;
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
  }
  @container transfers (max-width: 450px) {
    &[data-single-line] {
      .entries { --transfer-meter-width: 50px; }
      .meter .semi-progress { display: none; }
    }
  }
  @container transfers (max-width: 380px) {
    &:not([data-single-line]) .entries > article:has(.side .semi-button):not(:has(.meter)) {
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-areas: 'icon info' '. error' '. side' 'tree tree';
    }
  }
`;

// A folder or error can make a row taller. Start the remaining stripes after the last task.
const Filler = styled.div`
  ${stripedListFillerStyles}
  &:nth-child(odd) { --striped-list-mask-offset: calc(-1 * var(--striped-list-row-height)); }
`;

export type TaskTone = 'running' | 'completed' | 'failed' | 'paused' | 'quiet';

export function TransferList({ total, counts, actions, children, singleLine }: {
  total: number;
  singleLine?: boolean;
  counts: [TaskTone, string, number][];
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { locale, t } = useI18n();
  const numbers = getNumberFormatter(locale);
  return <Panel data-single-line={singleLine || undefined}>
    <div className="summary">
      <div className="counts">
        <b>{t('transfer.total', { count: total })}</b>
        {counts.map(([tone, label, count]) => count > 0 && (
          <span key={label} data-tone={tone}>{label} {numbers.format(count)}</span>
        ))}
      </div>
      {actions}
    </div>
    <div className="entries" data-workspace-scroll>{children}<Filler aria-hidden="true" /></div>
  </Panel>;
}

export function TransferRow({ icon, name, tone, label, metrics, progress, actions, error, details, children }: {
  icon: ReactNode; name: string; tone: TaskTone; label: string; metrics: ReactNode;
  progress?: { value: number; label: string; precision?: number };
  actions?: ReactNode; error?: string; details?: string; children?: ReactNode;
}) {
  const { locale } = useI18n();
  const precision = progress?.precision ?? 0;
  return <article data-tone={tone} aria-description={details}>
    <div className="task-icon">{icon}</div>
    <div className="task-info" title={details}>
      <div className="task-heading">
        <strong title={details ? undefined : name}>{name}</strong>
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

const Placeholder = styled.div`
  ${workspaceScrollbarStyles}
  flex: 1;
  display: grid;
  place-items: center;
  min-height: 0;
  overflow: auto;
  padding: 16px;
  text-align: center;
  overflow-wrap: anywhere;
  .records-art { width: min(200px, 60cqi); color: var(--app-accent); }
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

export function TransferPlaceholder({ text, icon }: { text: string; icon?: 'empty' | 'alert' | 'loading' }) {
  const image = icon === 'empty' ? <RecordsArt kind="transfer" />
    : icon && <span className="placeholder-icon"><OutlineIcon name={icon} inheritColor /></span>;
  return <Placeholder role="status">{image
    ? <Empty image={image} description={text} />
    : <Spin aria-label={text} />}</Placeholder>;
}
