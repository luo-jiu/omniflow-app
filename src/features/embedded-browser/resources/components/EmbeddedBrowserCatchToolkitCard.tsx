import { useI18n } from '@/shared/i18n/react';
import { formatBufferedBytes, formatCaptureProcessingError } from '../model/embedded-browser-resource-display';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';
import { useEmbeddedBrowserCatchToolkit } from '../hooks/useEmbeddedBrowserCatchToolkit';

import type { EmbeddedBrowserCapturedResource } from '../types';
import { createEmbeddedBrowserResourceSections } from '../model/embedded-browser-resource.presentation';
import CapturedBufferTrackGroup from './CapturedBufferTrackGroup';
import type { BufferedSaveNotice } from '../hooks/useBufferedLibraryImport';
import OutlineIcon from '@/components/ui/outline-icon';

const exportOptions = [
  { setting: 'autoDownloadOnComplete', label: 'capture.toolkit.export', error: 'capture.toolkit.exportUpdateFailed' },
  { setting: 'saveEveryGigabyte', label: 'capture.toolkit.saveAndClear', error: 'capture.toolkit.sizeUpdateFailed' },
  { setting: 'trimExtraMediaHeaders', label: 'capture.toolkit.stripHeaders', error: 'capture.toolkit.headerUpdateFailed' },
  { setting: 'clearCacheOnComplete', label: 'capture.toolkit.clearOnComplete', error: 'capture.toolkit.clearUpdateFailed' },
] as const;

type EmbeddedBrowserCatchToolkitCardProps = {
  active: boolean;
  onSaveToLibrary?: (trackId: string, audioTrackId?: string) => void;
  librarySaveBusy?: boolean;
  librarySaveNotice?: BufferedSaveNotice | null;
  resources: EmbeddedBrowserCapturedResource[];
  disabled: boolean;
  tabId: string;
};

const EmbeddedBrowserCatchToolkitCard: React.FC<EmbeddedBrowserCatchToolkitCardProps> = ({ active, disabled, resources, tabId, onSaveToLibrary, librarySaveBusy, librarySaveNotice }) => {
  const {
    state, loading, clearCache: onClearCache, mergeCapturedMedia: onMergeCapturedMedia,
    saveCapturedMedia: onSaveCapturedMedia, restartCapture: onRestartCapture, pickPlayer, updateState: onUpdateState,
  } = useEmbeddedBrowserCatchToolkit(tabId, active, resources.length > 0);
  const { t, locale } = useI18n();
  const { toast: Toast } = useBrowserWindowFeedback();
  const [manualNameDraft, setManualNameDraft] = React.useState(state.manualFileName);
  const [selectorDraft, setSelectorDraft] = React.useState(state.selectorRule);
  const [regexDraft, setRegexDraft] = React.useState(state.regexRule);

  React.useEffect(() => {
    setManualNameDraft(state.manualFileName);
  }, [state.manualFileName]);

  React.useEffect(() => {
    setSelectorDraft(state.selectorRule);
  }, [state.selectorRule]);

  React.useEffect(() => {
    setRegexDraft(state.regexRule);
  }, [state.regexRule]);

  const [confirmClear, setConfirmClear] = React.useState(false);
  React.useEffect(() => { setConfirmClear(false); }, [tabId, active]);
  const sections = React.useMemo(() => createEmbeddedBrowserResourceSections(resources), [resources]);
  const hasWriteFailure = resources.some(track => track.mseWriteFailure);
  const complete = state.isCaptureComplete && !resources.some(track => track.mseComplete === false);
  const trackBytes = resources.reduce((sum, track) => sum + (track.contentLength || 0), 0);
  const capturedBytes = hasWriteFailure ? trackBytes : Math.max(state.capturedMediaSizeBytes, trackBytes);
  const hasBytes = capturedBytes > 0;
  const hasBuffer = hasBytes || hasWriteFailure;
  const hasSavableBytes = hasWriteFailure
    ? resources.some(track => !track.mseWriteFailure && track.contentLength)
    : hasBytes;
  const runAction = async (action: 'restart' | 'clear') => {
    setConfirmClear(false);
    const restart = action === 'restart';
    const ok = await (restart ? onRestartCapture() : onClearCache()).catch(() => false);
    if (ok) Toast.success(t(restart ? 'capture.toolkit.restarted' : 'capture.toolkit.cacheCleared'));
    else Toast.error(t(restart ? 'capture.toolkit.restartFailed' : 'capture.toolkit.cacheFailed'));
  };
  const targetStatus = state.playerTargetStatus;
  const preferencesReady = state.diagnostics.installedAt > 0;
  const targetMessage = {
    idle: undefined, waiting: 'capture.toolkit.playerWaiting', picking: 'capture.toolkit.playerPickHint',
    picked: 'capture.toolkit.playerConfirming', locked: 'capture.toolkit.playerLocked', released: 'capture.toolkit.playerReleased',
  } as const;
  const canReplay = targetStatus === 'locked' || ((targetStatus === 'idle' || targetStatus === 'waiting') && state.playerCandidateCount === 1 && !state.playerCandidatesPending);
  const picking = targetStatus === 'picking' || targetStatus === 'picked';
  const canChoose = targetStatus === 'released' || state.playerCandidateCount > 0;
  const choosePlayer = async () => {
    if (!await pickPlayer(!picking).catch(() => false)) Toast.error(t(picking ? 'capture.toolkit.cancelPickFailed' : 'capture.toolkit.playerPickFailed'));
  };
  const save = async (video: string, audio?: string) => {
    try {
      const result = await (audio ? onMergeCapturedMedia(video, audio) : onSaveCapturedMedia(video));
      if (result?.cancelled) return;
      if (result?.ok) Toast.success(t(audio ? 'capture.toolkit.merged' : 'capture.toolkit.saved'));
      else Toast.error(formatCaptureProcessingError(result?.error, locale, t(audio ? 'capture.toolkit.mergeFailed' : 'capture.toolkit.saveFailed')));
    } catch {
      Toast.error(t(audio ? 'capture.toolkit.mergeFailed' : 'capture.toolkit.saveFailed'));
    }
  };
  async function updateNaming(clear: boolean) {
    try {
      await onUpdateState({
        manualFileName: clear ? '' : manualNameDraft,
        selectorRule: clear ? '' : selectorDraft,
        regexRule: clear ? '' : regexDraft,
      });
      if (clear) {
        setManualNameDraft('');
        setSelectorDraft('');
        setRegexDraft('');
      }
      Toast.success(t(clear ? 'capture.toolkit.clearedRules' : 'capture.toolkit.updatedRules'));
    } catch (error) {
      Toast.error((locale === 'zh-CN' && error instanceof Error && error.message)
        || t(clear ? 'capture.toolkit.clearFailed' : 'capture.toolkit.applyFailed'));
    }
  }
  const status = hasWriteFailure ? 'capture.toolkit.captureWriteError'
    : complete ? 'capture.toolkit.complete'
    : !active && !resources.length && !hasBuffer ? 'capture.toolkit.noTracks'
    : !active ? 'capture.toolkit.stopped'
    : hasBytes ? 'capture.toolkit.capturing' : 'capture.toolkit.empty';

  return (
    <section className="resource-toolkit-card">
      <header className={`resource-toolkit-summary ${hasWriteFailure ? 'is-failed' : complete ? 'is-complete' : ''}`}>
        <div className="resource-toolkit-status">
          <span aria-hidden="true" className={`resource-toolkit-status-dot ${active && hasBytes && !hasWriteFailure ? 'is-recording' : ''}`} />
          {t(status)}
        </div>
        {hasBuffer && <div className="resource-toolkit-metrics">
          <strong>{formatBufferedBytes(capturedBytes, locale)}</strong>
          <span>{t('capture.toolkit.streamCount', { count: resources.length || state.streamCount })}</span>
        </div>}
        {state.currentFileName && <div className="resource-toolkit-meta-value" title={state.currentFileName}>{state.currentFileName}</div>}
      </header>

      {librarySaveNotice && <p className="resource-buffer-notice" role={librarySaveNotice.error ? 'alert' : 'status'}>{librarySaveNotice.message}</p>}
      {sections.map(section => <CapturedBufferTrackGroup key={section.items[0]?.mseGroupId || section.key} section={section}
        lastSegmentOnly={state.trimExtraMediaHeaders} disabled={disabled || loading || Boolean(librarySaveBusy)}
        onSave={(track, audio) => void save(track, audio)} onSaveToLibrary={onSaveToLibrary} />)}
      {hasSavableBytes && !librarySaveBusy && <p className="resource-buffer-lifetime">{t('capture.panel.saveBeforeLeaving')}</p>}

      <section className="resource-toolkit-player">
        <h4>{t('capture.toolkit.playback')}</h4>
        {active && !preferencesReady && <div className="resource-toolkit-player-status" role="status">{t('capture.panel.loading')}</div>}
        {active && preferencesReady && <>
          <label className="resource-toolkit-toggle">
            <input type="checkbox" checked={state.autoSeekToBufferedEnd} disabled={disabled || loading}
              onChange={event => void onUpdateState({ autoSeekToBufferedEnd: event.target.checked })
                .catch(() => Toast.error(t('capture.toolkit.seekFailed')))} />
            <span>{t('capture.toolkit.seek')}</span>
          </label>
          {state.autoSeekToBufferedEnd && <label className="resource-toolkit-toggle">
            <input type="checkbox" checked={state.muteWhileAutoSeeking} disabled={disabled || loading}
              onChange={event => void onUpdateState({ muteWhileAutoSeeking: event.target.checked })
                .catch(() => Toast.error(t('capture.toolkit.muteFailed')))} />
            <span>{t('capture.toolkit.muteDuringSeek')}</span>
          </label>}
        </>}
        <label className="resource-toolkit-toggle">
          <input type="checkbox" checked={state.restartAlwaysFromBeginning} disabled={disabled || loading || !preferencesReady}
            onChange={event => void onUpdateState({ restartAlwaysFromBeginning: event.target.checked })
              .catch(() => Toast.error(t('capture.toolkit.startUpdateFailed')))} />
          <span>{t('capture.toolkit.fromStart')}</span>
        </label>
        {active && preferencesReady && <>
          <div className="resource-toolkit-player-status" role="status">
            {targetMessage[targetStatus] && t(targetMessage[targetStatus])}
          </div>
          <div className="resource-toolkit-primary-actions">
            {(canChoose || picking) && <button type="button" className="resource-card-btn" disabled={disabled || loading}
              onClick={() => void choosePlayer()}>{t(picking ? 'capture.toolkit.cancelPick' : targetStatus === 'locked' ? 'capture.toolkit.changePlayer' : 'capture.toolkit.pickPlayer')}</button>}
            <button type="button" className="resource-card-btn" disabled={disabled || loading || !canReplay}
              onClick={() => void runAction('restart')}>{t('capture.toolkit.restart')}</button>
          </div>
        </>}
      </section>
      <details className="resource-toolkit-advanced">
        <summary><OutlineIcon name="chevron-right" inheritColor />{t('capture.toolkit.exportSettings')}</summary>
        <div className="resource-toolkit-settings">
          {exportOptions.map(({ setting, label, error }) => <label key={setting} className="resource-toolkit-toggle">
            <input type="checkbox" checked={state[setting]} disabled={disabled || loading}
              onChange={event => void onUpdateState({ [setting]: event.target.checked }).catch(() => Toast.error(t(error)))} />
            <span>{t(label)}</span>
          </label>)}
          {state.trimExtraMediaHeaders && <p className="resource-toolkit-export-hint">{t('capture.toolkit.lastSegmentHint')}</p>}
        </div>
      </details>
      <details className="resource-toolkit-advanced">
        <summary><OutlineIcon name="chevron-right" inheritColor />{t('capture.toolkit.fileNaming')}</summary>
        <div className="resource-toolkit-settings">
          <label className="resource-toolkit-input-group">
            {t('capture.toolkit.manualName')}
            <input className="resource-toolkit-input" value={manualNameDraft} disabled={disabled || loading}
              placeholder={t('capture.toolkit.manualPlaceholder')} onChange={event => setManualNameDraft(event.target.value)} />
          </label>
          <label className="resource-toolkit-input-group">
            {t('capture.toolkit.selector')}
            <input className="resource-toolkit-input" value={selectorDraft} disabled={disabled || loading}
              placeholder={t('capture.toolkit.selectorPlaceholder')} onChange={event => setSelectorDraft(event.target.value)} />
            {state.selectorWarning && <span className="resource-toolkit-warning">{state.selectorWarning}</span>}
          </label>
          <label className="resource-toolkit-input-group">
            {t('capture.toolkit.regex')}
            <input className="resource-toolkit-input" value={regexDraft} disabled={disabled || loading}
              placeholder={t('capture.toolkit.regexPlaceholder')} onChange={event => setRegexDraft(event.target.value)} />
            {state.regexWarning && <span className="resource-toolkit-warning">{state.regexWarning}</span>}
          </label>
          <div className="resource-toolkit-actions">
            <button type="button" className="resource-card-btn" disabled={disabled || loading}
              onClick={() => void updateNaming(false)}>{t('capture.toolkit.apply')}</button>
            <button type="button" className="resource-card-btn" disabled={disabled || loading}
              onClick={() => void updateNaming(true)}>{t('capture.toolkit.clear')}</button>
          </div>
        </div>
      </details>
      <details className="resource-toolkit-advanced">
        <summary><OutlineIcon name="chevron-right" inheritColor />{t('capture.toolkit.diagnostics')}</summary>
        <div className="resource-toolkit-track-summary">
          <span>{t('capture.toolkit.frameCount', { count: state.diagnostics.frameCount || 0 })}</span>
          <span>{t('capture.toolkit.buffers', { count: state.diagnostics.sourceBufferCount })}</span>
          <span>{t('capture.toolkit.appends', { count: state.diagnostics.appendBufferCount })}</span>
          <span>{t(state.diagnostics.mediaSourceAvailable ? 'capture.toolkit.mediaSeen' : 'capture.toolkit.mediaMissing')}</span>
          <span>{t(state.diagnostics.mediaSourceHooked ? 'capture.toolkit.hookTriggered' : 'capture.toolkit.hookIdle')}</span>
          {state.diagnostics.hookErrors ? <span>{t('capture.toolkit.hookErrors', { count: state.diagnostics.hookErrors })}</span> : null}
        </div>
        {state.diagnostics.lastError && <div className="resource-toolkit-warning">{state.diagnostics.lastError}</div>}
      </details>
      <div className="resource-toolkit-cleanup">
        <div className="resource-toolkit-primary-actions">
          <button type="button" className="resource-list-select" disabled={disabled || loading || librarySaveBusy || !hasBuffer}
            onClick={() => setConfirmClear(true)}>{t('capture.toolkit.clearCache')}</button>
        </div>
        {confirmClear && <div role="group" className="resource-toolkit-confirm">
          <p>{t('capture.toolkit.discardBuffered')}</p>
          <button type="button" className="resource-card-btn" onClick={() => setConfirmClear(false)}>{t('common.cancel')}</button>
          <button type="button" className="resource-card-btn" disabled={disabled || loading || librarySaveBusy || !hasBuffer}
            onClick={() => void runAction('clear')}>{t('capture.toolkit.clearCache')}</button>
        </div>}
      </div>
    </section>
  );
};

export default EmbeddedBrowserCatchToolkitCard;
