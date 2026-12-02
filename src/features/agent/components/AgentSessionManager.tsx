import { getDateTimeFormatter, type AppLocale, type MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import React from 'react';
import { Spin } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import type { AgentSessionGroup } from '@/shared/agent/agent-session-management';

import type { AgentRunStatus, AgentSessionSummary } from '@/shared/agent/agent.types';

const Manager = styled.section`
  width: min(1120px, 100%);
  min-width: 0;
  min-height: 100%;
  margin-inline: auto;
  display: flex;
  flex-direction: column;
  padding: 10px 0 28px;

  .agent-session-header {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 42px;
    margin-bottom: 14px;
  }

  .agent-session-heading {
    min-width: 0;
    flex: 1;
  }

  .agent-session-title {
    margin: 0;
    color: var(--app-text);
    font-size: 18px;
    line-height: 1.25;
  }

  .agent-session-count {
    margin-top: 3px;
    color: var(--app-text-muted);
    font-size: 12px;
  }

  .agent-session-icon-button {
    width: 32px;
    height: 32px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: var(--app-text-muted);
    cursor: pointer;
  }

  .agent-session-icon-button:hover,
  .agent-session-icon-button:focus-visible {
    background: var(--semi-color-fill-1);
    color: var(--app-text);
  }

  .agent-session-icon-button:focus-visible {
    outline: 1px solid var(--semi-color-primary);
  }

  .agent-session-search {
    width: 100%;
    min-width: 0;
    height: 36px;
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
    padding: 0 11px;
    border: 1px solid var(--app-border);
    border-radius: 8px;
    background: var(--app-bg-elevated);
    color: var(--app-text-muted);
  }

  .agent-session-search:focus-within {
    border-color: var(--semi-color-primary);
  }

  .agent-session-search input {
    min-width: 0;
    flex: 1;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--app-text);
    font: inherit;
    font-size: 13px;
  }

  .agent-session-search input::placeholder {
    color: var(--app-text-muted);
  }
  .agent-session-search select { max-width:180px; min-width:90px; height:28px; border:0; background:var(--app-bg-elevated); color:var(--app-text); font-size:12px; }

  .agent-session-list {
    width: 100%;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .agent-session-row {
    width: 100%;
    min-width: 0;
    min-height: 64px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 10px 9px 13px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: color-mix(in srgb, var(--app-bg-elevated) 68%, transparent);
    color: var(--app-text);
    overflow: hidden;
    text-align: left;
  }

  .agent-session-row:hover,
  .agent-session-row.is-active {
    border-color: var(--app-border);
    background: var(--app-bg-elevated);
  }

  .agent-session-open {
    width: 100%;
    min-width: 0;
    max-width: 100%;
    flex: 1;
    align-self: stretch;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 5px;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    overflow: hidden;
    text-align: left;
    cursor: pointer;
  }

  .agent-session-row-title {
    display: block;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.4;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .agent-session-preview {
    width: 100%;
    min-width: 0;
    max-width: 100%;
    display: -webkit-box;
    overflow: hidden;
    color: var(--app-text-muted);
    font-size: 12px;
    line-height: 1.45;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    white-space: normal;
  }

  .agent-session-meta {
    width: 100%;
    min-width: 0;
    max-width: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    color: var(--app-text-muted);
    font-size: 11px;
  }

  .agent-session-meta > span {
    white-space: nowrap;
  }

  .agent-session-status {
    color: var(--semi-color-warning);
  }

  .agent-session-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
    opacity: 0;
    transition: opacity 120ms ease;
  }

  .agent-session-row:hover .agent-session-actions,
  .agent-session-row:focus-within .agent-session-actions {
    opacity: 1;
  }

  .agent-session-rename {
    min-width: 0;
    flex: 1;
    height: 34px;
    padding: 0 9px;
    border: 1px solid var(--semi-color-primary);
    border-radius: 7px;
    outline: 0;
    background: var(--app-bg);
    color: var(--app-text);
    font: inherit;
    font-size: 14px;
  }

  .agent-session-empty,
  .agent-session-loading {
    flex: 1;
    min-height: 220px;
    display: grid;
    place-items: center;
    color: var(--app-text-muted);
    font-size: 13px;
  }

  .agent-session-load-more {
    align-self: center;
    min-width: 108px;
    min-height: 32px;
    margin-top: 8px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: var(--semi-color-primary);
    cursor: pointer;
    font: inherit;
    font-size: 13px;
  }

  .agent-session-load-more:hover,
  .agent-session-load-more:focus-visible {
    background: var(--semi-color-fill-1);
  }

  .agent-session-load-more:disabled {
    cursor: default;
    opacity: 0.55;
  }
`;

const RUN_STATUS_LABELS: Partial<Record<AgentRunStatus, MessageKey>> = {
  awaiting_approval: 'agent.sessions.approval',
  awaiting_interaction: 'agent.sessions.input',
  failed: 'agent.sessions.failed',
  interrupted: 'agent.sessions.interrupted',
  running: 'agent.sessions.running',
};

function formatSessionTime(locale: AppLocale, value: string): string {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) return '';
  const now = new Date();
  const sameDay = timestamp.toDateString() === now.toDateString();
  return getDateTimeFormatter(locale, sameDay
    ? { hour: '2-digit', minute: '2-digit' }
    : { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .format(timestamp);
}

export interface AgentSessionManagerProps {
  groupFilter?: string;
  onGroupFilterChange?: (value: string) => void;
  archived?: boolean;
  groups?: AgentSessionGroup[];
  onArchive?: (session: AgentSessionSummary) => void;
  onRestore?: (session: AgentSessionSummary) => void;
  onMove?: (session: AgentSessionSummary) => void;
  activeSessionId: string | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  onBack: () => void;
  onDelete: (session: AgentSessionSummary) => void;
  onLoadMore: () => void;
  onNew: () => void;
  onOpen: (session: AgentSessionSummary) => void;
  onQueryChange: (query: string) => void;
  onRename: (session: AgentSessionSummary, title: string) => Promise<boolean>;
  query: string;
  sessions: AgentSessionSummary[];
  total: number;
}

export default function AgentSessionManager({
  groupFilter = 'all',
  onGroupFilterChange,
  archived = false,
  groups = [],
  onArchive,
  onRestore,
  onMove,
  activeSessionId,
  hasMore,
  loading,
  loadingMore,
  onBack,
  onDelete,
  onLoadMore,
  onNew,
  onOpen,
  onQueryChange,
  onRename,
  query,
  sessions,
  total,
}: AgentSessionManagerProps) {
  const { locale, t } = useI18n();
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editingTitle, setEditingTitle] = React.useState('');

  const beginRename = (session: AgentSessionSummary) => {
    setEditingId(session.id);
    setEditingTitle(session.title);
  };

  const finishRename = async (session: AgentSessionSummary) => {
    const title = editingTitle.trim();
    if (!title || title === session.title) {
      setEditingId(null);
      return;
    }
    if (await onRename(session, title)) setEditingId(null);
  };

  return (
    <Manager>
      <header className="agent-session-header">
        <button
          aria-label={t('agent.sessions.back')}
          className="agent-session-icon-button"
          onClick={onBack}
          title={t('agent.sessions.back')}
          type="button"
        >
          <OutlineIcon name="back" />
        </button>
        <div className="agent-session-heading">
          <h2 className="agent-session-title">{archived ? t('agent.sessions.archived') : t('agent.sessions.manage')}</h2>
          <div className="agent-session-count">
            {query ? t('agent.sessions.matching', { count: total }) : t('agent.sessions.local', { count: total })}
          </div>
        </div>
        {!archived ? <button
          aria-label={t('agent.sessions.newAria')}
          className="agent-session-icon-button"
          onClick={onNew}
          title={t('agent.workspace.newChat')}
          type="button"
        >
          <OutlineIcon name="plus" />
        </button> : null}
      </header>

      <label className="agent-session-search">
        <OutlineIcon name="search" />
        <input
          aria-label={t('agent.sessions.searchAria')}
          onChange={event => onQueryChange(event.target.value)}
          placeholder={t('agent.sessions.search')}
          value={query}
        />
        {onGroupFilterChange ? <select aria-label={t('agent.sessions.filter')} value={groupFilter} onChange={event => onGroupFilterChange(event.target.value)}>
          <option value="all">{t('agent.sessions.allGroups')}</option><option value="__ungrouped">{t('agent.sessions.ungrouped')}</option>
          {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select> : null}
      </label>

      {loading ? (
        <div className="agent-session-loading"><Spin size="middle" /></div>
      ) : sessions.length === 0 ? (
        <div className="agent-session-empty">{query ? t('agent.sessions.noneMatching') : t('agent.sessions.none')}</div>
      ) : (
        <div className="agent-session-list">
          {sessions.map((session) => {
            const statusLabel = session.lastRunStatus
              ? RUN_STATUS_LABELS[session.lastRunStatus]
              : null;
            return (
              <article
                className={`agent-session-row ${session.id === activeSessionId ? 'is-active' : ''}`}
                key={session.id}
              >
                {editingId === session.id ? (
                  <input
                    aria-label={t('agent.sessions.title')}
                    autoFocus
                    className="agent-session-rename"
                    maxLength={80}
                    onBlur={() => { void finishRename(session); }}
                    onChange={event => setEditingTitle(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void finishRename(session);
                      }
                      if (event.key === 'Escape') setEditingId(null);
                    }}
                    value={editingTitle}
                  />
                ) : (
                  <button className="agent-session-open" onClick={() => onOpen(session)} type="button">
                    <span className="agent-session-row-title" title={session.title}>{session.title}</span>
                    <span
                      className="agent-session-preview"
                      title={session.lastMessagePreview || t('agent.sessions.noMessages')}
                    >
                      {session.lastMessagePreview || t('agent.sessions.noMessages')}
                    </span>
                    <span className="agent-session-meta">
                      <span>{groups.find(group => group.id === session.groupId)?.name || t('agent.sessions.ungrouped')}</span>
                      <span>{formatSessionTime(locale, session.updatedAt)}</span>
                      <span>{t('agent.sessions.messages', { count: session.messageCount })}</span>
                      {statusLabel ? <span className="agent-session-status">{t(statusLabel)}</span> : null}
                    </span>
                  </button>
                )}
                {editingId !== session.id ? (
                  <div className="agent-session-actions">
                    {!archived ? <button
                      aria-label={t('agent.sessions.renameName', { title: session.title })}
                      className="agent-session-icon-button"
                      onClick={() => beginRename(session)}
                      title={t('agent.sessions.rename')}
                      type="button"
                    >
                      <OutlineIcon name="edit" />
                    </button> : null}
                    {!archived && onMove ? <button className="agent-session-icon-button" type="button" title={t('agent.sessions.move')} aria-label={t('agent.sessions.moveName', { title: session.title })} onClick={() => onMove(session)}><OutlineIcon name="folder" /></button> : null}
                    {archived ? <button className="agent-session-icon-button" type="button" title={t('agent.workspace.restoreChat')} aria-label={t('agent.sessions.restoreName', { title: session.title })} onClick={() => onRestore?.(session)}><OutlineIcon name="archive-restore" /></button> : null}
                    <button
                      aria-label={t(archived ? 'agent.sessions.permanentDeleteName' : 'agent.sessions.archiveName', { title: session.title })}
                      className="agent-session-icon-button"
                      onClick={() => archived ? onDelete(session) : onArchive?.(session)}
                      disabled={['running', 'preparing', 'awaiting_approval', 'awaiting_interaction'].includes(session.lastRunStatus || '')}
                      title={archived ? t('agent.sessions.permanentDelete') : t('agent.sessions.archive')}
                      type="button"
                    >
                      <OutlineIcon name={archived ? 'trash' : 'archive'} />
                    </button>
                  </div>
                ) : null}
              </article>
            );
          })}
          {hasMore ? (
            <button
              className="agent-session-load-more"
              disabled={loadingMore}
              onClick={onLoadMore}
              type="button"
            >
              {loadingMore ? <Spin size="small" /> : t('agent.sessions.loadMore')}
            </button>
          ) : null}
        </div>
      )}
    </Manager>
  );
}
