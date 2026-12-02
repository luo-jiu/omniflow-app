import { getNumberFormatter, getTranslator, type AppLocale, type MessageKey, type Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { localizeApiError } from '@/service/request/localize-api-error';
import { formatMonitorBytes, formatMonitorPercentage, formatMonitorTime } from './resource-monitor-format';
import React from 'react';
import { Button, Empty, Toast } from '@douyinfe/semi-ui';
import {
  IconSave,
  IconSetting,
} from '@douyinfe/semi-icons';
import OutlineIcon from '@/components/ui/outline-icon';
import styled from 'styled-components';
import type { SystemWorkspaceViewProps } from '@/features/system-workspace/types';
import {
  captureResourceMonitorSample,
  fetchResourceMonitorDashboard,
  fetchResourceMonitorDistribution,
  type ResourceMonitorDashboard,
  type ResourceMonitorSnapshot,
  type ResourceMonitorStorageItem,
} from '../services/resource-monitor.api';
import { resourceMonitorProbeRuntime } from '../services/resource-monitor-runtime';
import ResourceBreakdownDashboard from './ResourceBreakdownDashboard';
import ResourceProbeHistoryPanel from './ResourceProbeHistoryPanel';

function storageTitle(item: ResourceMonitorStorageItem, t: Translate): string {
  if (item.providerLabel && item.provider) {
    return t('monitor.workspace.providerTitle', { label: item.providerLabel, provider: item.provider });
  }
  return item.providerLabel || item.provider || t('monitor.workspace.unnamedStorage');
}

function storageBreakdown(item: ResourceMonitorStorageItem, locale: AppLocale, t: Translate): string {
  return [
    t('monitor.workspace.visibleCount', { size: formatMonitorBytes(item.visibleBytes, locale), count: item.visibleObjectCount }),
    t('monitor.workspace.recycleCount', { size: formatMonitorBytes(item.recycleBytes, locale), count: item.recycleObjectCount }),
    t('monitor.workspace.orphanCount', { size: formatMonitorBytes(item.orphanBytes, locale), count: item.orphanObjectCount }),
  ].join(' · ');
}

function showFailure(error: unknown, key: MessageKey) {
  const t = getTranslator(getCurrentAppLanguage());
  Toast.error(localizeApiError(error, t, t(key)));
}

const ResourceMonitorWorkspace: React.FC<SystemWorkspaceViewProps> = ({
  libraryId,
  onOpenView,
  onSettingsSectionChange,
}) => {
  const { locale, t } = useI18n();
  const count = getNumberFormatter(locale);
  const formatTime = (value: string) => formatMonitorTime(value, locale) ?? t('monitor.workspace.notRefreshed');
  const [distributionSnapshot, setDistributionSnapshot] = React.useState<ResourceMonitorSnapshot | null>(null);
  const [dashboardSnapshot, setDashboardSnapshot] = React.useState<ResourceMonitorDashboard | null>(null);
  const [distributionLoading, setDistributionLoading] = React.useState(false);
  const [dashboardLoading, setDashboardLoading] = React.useState(false);
  const [sampling, setSampling] = React.useState(false);
  const [distributionErrorState, setDistributionErrorState] = React.useState<{ cause: unknown } | null>(null);
  const [dashboardErrorState, setDashboardErrorState] = React.useState<{ cause: unknown } | null>(null);
  const mountedRef = React.useRef(true);
  const distributionRequestIdRef = React.useRef(0);
  const dashboardRequestIdRef = React.useRef(0);
  const probeRuntime = React.useSyncExternalStore(
    resourceMonitorProbeRuntime.subscribe,
    resourceMonitorProbeRuntime.getState,
    resourceMonitorProbeRuntime.getState,
  );

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  React.useEffect(() => {
    resourceMonitorProbeRuntime.start();
  }, []);

  const loadDistribution = React.useCallback(async () => {
    const requestId = distributionRequestIdRef.current + 1;
    distributionRequestIdRef.current = requestId;
    setDistributionLoading(true);
    setDistributionErrorState(null);
    try {
      const nextSnapshot = await fetchResourceMonitorDistribution({ libraryId });
      if (!mountedRef.current || distributionRequestIdRef.current !== requestId) return;
      setDistributionSnapshot(nextSnapshot);
    } catch (err: any) {
      if (!mountedRef.current || distributionRequestIdRef.current !== requestId) return;
      setDistributionErrorState({ cause: err });
      showFailure(err, 'monitor.workspace.distributionFailed');
    } finally {
      if (mountedRef.current && distributionRequestIdRef.current === requestId) {
        setDistributionLoading(false);
      }
    }
  }, [libraryId]);

  const loadDashboard = React.useCallback(async () => {
    const requestId = dashboardRequestIdRef.current + 1;
    dashboardRequestIdRef.current = requestId;
    setDashboardLoading(true);
    setDashboardErrorState(null);
    try {
      const nextDashboard = await fetchResourceMonitorDashboard({ libraryId });
      if (!mountedRef.current || dashboardRequestIdRef.current !== requestId) return;
      setDashboardSnapshot(nextDashboard);
    } catch (err: any) {
      if (!mountedRef.current || dashboardRequestIdRef.current !== requestId) return;
      setDashboardErrorState({ cause: err });
      showFailure(err, 'monitor.workspace.dashboardFailed');
    } finally {
      if (mountedRef.current && dashboardRequestIdRef.current === requestId) {
        setDashboardLoading(false);
      }
    }
  }, [libraryId]);

  const loadProbes = React.useCallback(async (options?: { silent?: boolean }) => {
    try {
      await resourceMonitorProbeRuntime.refresh(options);
    } catch (err: any) {
      if (mountedRef.current && !options?.silent) {
        showFailure(err, 'monitor.workspace.probeFailed');
      }
    }
  }, []);

  const loadSnapshot = React.useCallback(() => {
    void loadDistribution();
    void loadDashboard();
    void loadProbes();
  }, [loadDashboard, loadDistribution, loadProbes]);

  React.useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const summary = distributionSnapshot?.summary;
  const probes = probeRuntime.snapshot?.probes || [];
  const distributionError = distributionSnapshot?.distributionError ? t('monitor.workspace.distributionFailed') : '';
  const distributionRequestError = distributionErrorState
    ? localizeApiError(distributionErrorState.cause, t, t('monitor.workspace.distributionFailed')) : '';
  const dashboardError = dashboardErrorState
    ? localizeApiError(dashboardErrorState.cause, t, t('monitor.workspace.dashboardFailed')) : '';
  const storage = distributionSnapshot?.storage || [];
  const openStorageSettings = React.useCallback(() => {
    onSettingsSectionChange?.('storage');
    onOpenView('settings');
  }, [onOpenView, onSettingsSectionChange]);
  const captureSample = React.useCallback(async () => {
    setSampling(true);
    try {
      const sample = await captureResourceMonitorSample({ libraryId });
      if (!mountedRef.current) return;
      Toast.success(getTranslator(getCurrentAppLanguage())('monitor.workspace.sampleCaptured', { id: sample.id }));
      loadSnapshot();
    } catch (err: any) {
      if (!mountedRef.current) return;
      showFailure(err, 'monitor.workspace.sampleFailed');
    } finally {
      if (mountedRef.current) {
        setSampling(false);
      }
    }
  }, [libraryId, loadSnapshot]);

  return (
    <ResourceMonitorRoot>
      <div className="monitor-toolbar">
        <div>
          <div className="monitor-toolbar-title">{t('monitor.workspace.title')}</div>
          <div className="monitor-toolbar-meta">
            {[
              t('monitor.workspace.distributionTime', { time: formatTime(distributionSnapshot?.generatedAt || '') }),
              t('monitor.workspace.dashboardTime', { time: formatTime(dashboardSnapshot?.generatedAt || '') }),
              t('monitor.workspace.probeTime', { time: formatTime(probeRuntime.snapshot?.generatedAt || '') }),
            ].join(' · ')}
          </div>
        </div>
        <div className="monitor-toolbar-actions">
          <Button icon={<OutlineIcon name="settings" />} onClick={openStorageSettings} size="small" theme="borderless">
            {t('monitor.workspace.storageSettings')}
          </Button>
          <Button
            icon={<IconSave />}
            loading={sampling}
            onClick={() => void captureSample()}
            size="small"
            theme="borderless"
          >
            {t('monitor.workspace.captureSample')}
          </Button>
        </div>
      </div>

      <ResourceBreakdownDashboard
        dashboard={dashboardSnapshot}
        error={dashboardError}
        loading={dashboardLoading}
        onRetry={loadSnapshot}
        storageError={distributionRequestError || distributionError}
        storageLoading={distributionLoading}
        storage={storage}
      />

      {summary && summary.unmatchedCount > 0 ? (
        <div className="monitor-warning">
          <span>
            {t('monitor.workspace.unmatched', { count: summary.unmatchedCount })}
          </span>
          <Button
            icon={<IconSetting />}
            onClick={openStorageSettings}
            size="small"
            theme="borderless"
          >
            {t('monitor.workspace.storageSettings')}
          </Button>
        </div>
      ) : null}

      {summary && summary.legacyProviderCount > 0 ? (
        <div className="monitor-warning">
          <span>
            {t('monitor.workspace.legacy', { count: summary.legacyProviderCount })}
          </span>
          <Button
            icon={<IconSetting />}
            onClick={openStorageSettings}
            size="small"
            theme="borderless"
          >
            {t('monitor.workspace.storageSettings')}
          </Button>
        </div>
      ) : null}

      <ResourceProbeHistoryPanel
        error={probeRuntime.error}
        history={probeRuntime.history}
        loading={probeRuntime.loading}
        probes={probes}
      />

      <div className="distribution-panel">
        <div className="distribution-header">
          <span>{t('monitor.workspace.physicalStorage')}</span>
          <span>{t('monitor.workspace.locations', { count: storage.length })}</span>
        </div>

        {distributionLoading && !distributionSnapshot ? (
          <div className="state-block" aria-busy="true" />
        ) : distributionRequestError && !distributionSnapshot ? (
          <div className="state-block error">{distributionRequestError}</div>
        ) : distributionError ? (
          <div className="state-block error">{distributionError}</div>
        ) : storage.length === 0 ? (
          <div className="state-block">
            <Empty description={t('monitor.workspace.empty')} />
          </div>
        ) : (
          <div className="distribution-table">
            <div className="distribution-row distribution-row-head">
              <span>{t('monitor.workspace.location')}</span>
              <span>{t('monitor.workspace.objects')}</span>
              <span>{t('monitor.workspace.references')}</span>
              <span>{t('monitor.workspace.size')}</span>
              <span>{t('monitor.workspace.share')}</span>
            </div>
            {storage.map((item) => (
              <div className="distribution-row" key={`${item.provider}:${item.bucket}`}>
                <div className="location-cell">
                  <div className="location-title">
                    {storageTitle(item, t)}
                    {item.isDefault ? <span className="default-badge">{t('storage.status.default')}</span> : null}
                    {item.isLegacyProvider ? <span className="legacy-badge">{t('monitor.workspace.legacyBadge')}</span> : null}
                  </div>
                  <div className="location-meta">
                    {[item.providerType, item.bucket ? t('monitor.probe.bucket', { bucket: item.bucket }) : '', item.endpoint]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  {item.isLegacyProvider && item.sourceProvider ? (
                    <div className="location-legacy">{t('monitor.workspace.providersMapped', { source: item.sourceProvider, target: item.provider })}</div>
                  ) : null}
                  <div className="location-breakdown">{storageBreakdown(item, locale, t)}</div>
                </div>
                <span>{count.format(item.objectCount)}</span>
                <span>{count.format(item.fileRefCount)}</span>
                <span>{formatMonitorBytes(item.physicalBytes, locale)}</span>
                <div className="percent-cell">
                  <div className="percent-track">
                    <div className="percent-fill" style={{ width: `${Math.min(100, Math.max(0, item.percent))}%` }} />
                  </div>
                  <span>{formatMonitorPercentage(item.percent, locale)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ResourceMonitorRoot>
  );
};

const ResourceMonitorRoot = styled.div`
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--app-text);

  .monitor-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .monitor-toolbar-actions {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
  }

  .monitor-toolbar-title {
    font-size: 13px;
    line-height: 1.35;
    font-weight: 650;
  }

  .monitor-toolbar-meta {
    margin-top: 3px;
    color: var(--app-text-muted);
    font-size: 11px;
    line-height: 1.4;
  }

  .monitor-warning {
    border: 1px solid color-mix(in srgb, var(--semi-color-warning) 35%, var(--app-border));
    border-radius: 8px;
    background: color-mix(in srgb, var(--semi-color-warning-light-default) 45%, var(--app-bg-elevated));
    color: var(--app-text);
    padding: 9px 11px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 11px;
    line-height: 1.5;
  }

  .monitor-warning > span {
    min-width: 0;
  }

  .distribution-panel {
    border: 1px solid var(--app-border);
    border-radius: 8px;
    background: var(--app-bg-elevated);
    overflow: hidden;
  }

  .distribution-header {
    height: 36px;
    padding: 0 12px;
    border-bottom: 1px solid var(--app-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--app-text-secondary);
    font-size: 11px;
    line-height: 1.35;
  }

  .state-block {
    min-height: 150px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--app-text-muted);
    font-size: 12px;
  }

  .state-block.error {
    color: var(--semi-color-danger);
  }

  .distribution-table {
    width: 100%;
  }

  .distribution-row {
    display: grid;
    grid-template-columns: minmax(220px, 1fr) 72px 72px 92px 120px;
    gap: 10px;
    align-items: center;
    min-height: 44px;
    padding: 8px 12px;
    border-bottom: 1px solid color-mix(in srgb, var(--app-border) 70%, transparent);
    font-size: 11px;
    line-height: 1.35;
  }

  .distribution-row:last-child {
    border-bottom: none;
  }

  .distribution-row-head {
    min-height: 32px;
    color: var(--app-text-muted);
    background: color-mix(in srgb, var(--app-panel-muted) 70%, transparent);
    font-weight: 600;
  }

  .location-cell {
    min-width: 0;
  }

  .location-title {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--app-text);
    font-weight: 600;
  }

  .location-meta {
    margin-top: 3px;
    color: var(--app-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .location-breakdown {
    margin-top: 3px;
    color: var(--app-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 10px;
    line-height: 1.35;
  }

  .default-badge {
    flex-shrink: 0;
    border-radius: 999px;
    padding: 1px 6px;
    background: var(--semi-color-primary-light-default);
    color: var(--semi-color-primary);
    font-size: 10px;
    line-height: 1.4;
  }

  .legacy-badge {
    flex-shrink: 0;
    border-radius: 999px;
    padding: 1px 6px;
    background: var(--semi-color-warning-light-default);
    color: var(--semi-color-warning);
    font-size: 10px;
    line-height: 1.4;
  }

  .location-legacy {
    margin-top: 3px;
    color: var(--semi-color-warning);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 10px;
    line-height: 1.35;
  }

  .percent-cell {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .percent-track {
    flex: 1;
    min-width: 36px;
    height: 5px;
    border-radius: 999px;
    background: var(--semi-color-fill-1);
    overflow: hidden;
  }

  .percent-fill {
    height: 100%;
    border-radius: inherit;
    background: var(--semi-color-primary);
  }

  @container (max-width: 760px) {
    .monitor-toolbar {
      align-items: flex-start;
      flex-direction: column;
    }

    .monitor-toolbar-actions {
      width: 100%;
      justify-content: flex-start;
      flex-wrap: wrap;
    }

    .monitor-warning {
      align-items: flex-start;
      flex-direction: column;
    }

    .distribution-row {
      grid-template-columns: minmax(180px, 1fr) 56px 56px 80px 96px;
    }
  }
`;

export default ResourceMonitorWorkspace;
