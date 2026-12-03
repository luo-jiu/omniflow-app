import { useI18n } from '@/shared/i18n/react';
import { formatBytes, formatCaptureProcessingError } from '../model/embedded-browser-resource-display';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';
import { useEmbeddedBrowserCatchToolkit } from '../hooks/useEmbeddedBrowserCatchToolkit';

import { previewResource } from '../services/embedded-browser-resource-download-actions';
import type { EmbeddedBrowserCapturedResource } from '../types';
import { createEmbeddedBrowserResourceSections, findMergeableResourcePair, type EmbeddedBrowserResourceSection } from '../model/embedded-browser-resource.presentation';
import { getCapturedTrackRole } from '../../../../../electron/service/embedded-browser/contracts/captured-resource';

type TrackGroupProps = {
  section: EmbeddedBrowserResourceSection;
  lastSegmentOnly: boolean;
  disabled: boolean;
  onSave: (id: string) => void;
  onMerge: (video: string, audio: string) => void;
};

function TrackGroup({ section, disabled, lastSegmentOnly, onSave, onMerge }: TrackGroupProps) {
  const { t, locale } = useI18n();
  const feedback = useBrowserWindowFeedback();
  const [previewing, setPreviewing] = React.useState(false);
  const [choice, setChoice] = React.useState<{ video?: string; audio?: string }>({});
  const fieldId = React.useId();
  const available = section.items.filter(item => Number(item.contentLength) > 0);
  const audio = available.filter(item => getCapturedTrackRole(item) === 'audio');
  const video = available.filter(item => getCapturedTrackRole(item) === 'video');
  const preview = async (track: EmbeddedBrowserCapturedResource) => {
    setPreviewing(true);
    try {
      await previewResource(track, feedback);
    } catch {
      feedback.toast.error(t('capture.card.previewFailed'));
    } finally {
      setPreviewing(false);
    }
  };
  const selected = (items: EmbeddedBrowserCapturedResource[], id?: string) => items.length === 1 ? items[0] : items.find(item => item.id === id);
  const selectedVideo = selected(video, choice.video);
  const selectedAudio = selected(audio, choice.audio);
  const pair = selectedVideo && selectedAudio && findMergeableResourcePair([selectedVideo, selectedAudio]);
  return (
    <div className="resource-toolkit-track-group">
      <strong>{section.player ? t('capture.section.playerTracks', { player: section.player }) : t(section.title)}</strong>
      {section.items.map(track => {
        const role = getCapturedTrackRole(track);
        const title = role === 'audio' ? t('capture.card.audioTrack') : role === 'video' ? t('capture.card.videoTrack') : t('capture.card.bufferedTrack');
        const selectable = track.mseGroupId && audio.length && video.length && (role === 'video' ? video.length > 1 : role === 'audio' && audio.length > 1);
        return <div className="resource-toolkit-track" key={track.id}>
          <label>
            {Boolean(selectable) && role && <input type="radio" name={fieldId + role} checked={choice[role] === track.id}
              aria-label={t('capture.toolkit.trackChoice', { role: title })} disabled={disabled || !track.contentLength}
              onChange={() => setChoice(current => ({ ...current, [role]: track.id }))} />}
            <span>{title} · {formatBytes(track.contentLength || 0, locale)}</span>
            {track.mimeType && <small title={track.mimeType}>{track.mimeType}</small>}
          </label>
          <button type="button" className="resource-card-btn" disabled={disabled || previewing || !track.contentLength}
            onClick={() => void preview(track)}>{t('capture.card.preview')}</button>
          <button type="button" className="resource-card-btn" disabled={disabled || !track.contentLength}
            onClick={() => onSave(track.id)}>{t(lastSegmentOnly ? 'capture.toolkit.saveLastSegment' : 'capture.toolkit.saveTrack')}</button>
        </div>;
      })}
      {Boolean(audio.length && video.length && section.items[0]?.mseGroupId) && <button type="button" className="resource-card-btn primary"
        disabled={disabled || !pair} onClick={() => pair && onMerge(pair.video.id, pair.audio.id)}>{t(lastSegmentOnly ? 'capture.toolkit.mergeLastSegments' : 'capture.toolkit.merge')}</button>}
    </div>
  );
}

type EmbeddedBrowserCatchToolkitCardProps = {
  active: boolean;
  resources: EmbeddedBrowserCapturedResource[];
  disabled: boolean;
  tabId: string;
};

const EmbeddedBrowserCatchToolkitCard: React.FC<EmbeddedBrowserCatchToolkitCardProps> = ({ active, disabled, resources, tabId }) => {
  const {
    state, loading, clearCache: onClearCache, mergeCapturedMedia: onMergeCapturedMedia,
    saveCapturedMedia: onSaveCapturedMedia, restartCapture: onRestartCapture, pickPlayer, updateState: onUpdateState,
  } = useEmbeddedBrowserCatchToolkit(tabId);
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

  const formatCaptureBytes = (value: number) => value > 0 ? formatBytes(value, locale) : '0 KB';
  const [confirmClear, setConfirmClear] = React.useState(false);
  React.useEffect(() => { setConfirmClear(false); }, [tabId, active]);
  const sections = React.useMemo(() => createEmbeddedBrowserResourceSections(resources), [resources]);
  const capturedBytes = Math.max(state.capturedMediaSizeBytes, resources.reduce((sum, track) => sum + (track.contentLength || 0), 0));
  const hasBytes = capturedBytes > 0;
  const runAction = async (action: 'restart' | 'clear') => {
    setConfirmClear(false);
    const restart = action === 'restart';
    const ok = await (restart ? onRestartCapture() : onClearCache()).catch(() => false);
    if (ok) Toast.success(t(restart ? 'capture.toolkit.restarted' : 'capture.toolkit.cacheCleared'));
    else Toast.error(t(restart ? 'capture.toolkit.restartFailed' : 'capture.toolkit.cacheFailed'));
  };
  const targetStatus = state.playerTargetStatus;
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
  const status = state.isCaptureComplete ? 'capture.toolkit.complete'
    : !active ? 'capture.toolkit.stopped'
    : hasBytes ? 'capture.toolkit.capturing' : 'capture.toolkit.empty';

  return (
  <section className="resource-toolkit-card">
    <div className="resource-toolkit-recorder">
      <div className="resource-toolkit-status">
        <span aria-hidden="true" className={`resource-toolkit-status-dot ${state.isCaptureComplete ? 'is-complete' : active && hasBytes ? 'is-recording' : ''}`} />
        <span>{t(status)}</span>
      </div>
      {hasBytes && <div className="resource-toolkit-metrics">
        <strong>{formatCaptureBytes(capturedBytes)}</strong>
        <span>{t('capture.toolkit.streamCount', { count: resources.length || state.streamCount })}</span>
      </div>}
      {active && <div className="resource-toolkit-settings resource-toolkit-player">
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
        <div className="resource-toolkit-player-status" role="status">
          {targetMessage[targetStatus] && t(targetMessage[targetStatus])}
        </div>
        <div className="resource-toolkit-primary-actions">
          {(canChoose || picking) && <button type="button" className="resource-card-btn" disabled={disabled || loading}
            onClick={() => void choosePlayer()}>{t(picking ? 'capture.toolkit.cancelPick' : targetStatus === 'locked' ? 'capture.toolkit.changePlayer' : 'capture.toolkit.pickPlayer')}</button>}
          <button type="button" className="resource-card-btn" disabled={disabled || loading || !canReplay}
            onClick={() => void runAction('restart')}>{t('capture.toolkit.restart')}</button>
        </div>
      </div>}
      {sections.map(section => <TrackGroup key={section.items[0]?.mseGroupId || section.key} section={section}
        lastSegmentOnly={state.trimExtraMediaHeaders} disabled={disabled || loading}
        onSave={id => void save(id)} onMerge={(video, audio) => void save(video, audio)} />)}
      <div className="resource-toolkit-primary-actions">
        <button type="button" className="resource-card-btn" disabled={disabled || loading || !hasBytes}
          onClick={() => setConfirmClear(true)}>{t('capture.toolkit.clearCache')}</button>
      </div>
      {confirmClear && <div role="group" className="resource-toolkit-confirm">
        <p>{t('capture.toolkit.discardBuffered')}</p>
        <button type="button" className="resource-card-btn" onClick={() => setConfirmClear(false)}>{t('common.cancel')}</button>
        <button type="button" className="resource-card-btn" disabled={disabled || loading || !hasBytes}
          onClick={() => void runAction('clear')}>{t('capture.toolkit.clearCache')}</button>
      </div>}
    </div>

    <details className="resource-toolkit-advanced">
      <summary>{t('capture.toolkit.settings')}</summary>
      {state.currentFileName && <div className="resource-toolkit-meta-value">{state.currentFileName}</div>}
      <div className="resource-toolkit-track-summary">
        <span>{t('capture.toolkit.frameCount', { count: state.diagnostics.frameCount || 0 })}</span>
        <span>SourceBuffer {state.diagnostics.sourceBufferCount}</span>
        <span>append {state.diagnostics.appendBufferCount}</span>
        <span>{t(state.diagnostics.mediaSourceAvailable ? 'capture.toolkit.mediaSeen' : 'capture.toolkit.mediaMissing')}</span>
        <span>{t(state.diagnostics.mediaSourceHooked ? 'capture.toolkit.hookTriggered' : 'capture.toolkit.hookIdle')}</span>
        {state.diagnostics.hookErrors ? <span>{t('capture.toolkit.hookErrors', { count: state.diagnostics.hookErrors })}</span> : null}
      </div>
      {state.diagnostics.lastError && <div className="resource-toolkit-warning">{state.diagnostics.lastError}</div>}
    <div className="resource-toolkit-settings">
      <label className="resource-toolkit-toggle">
        <input
          type="checkbox"
          checked={state.autoDownloadOnComplete}
          disabled={disabled || loading}
          onChange={(event) => {
            void onUpdateState({
              autoDownloadOnComplete: event.target.checked,
            }).catch((error: any) => {
              Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.exportUpdateFailed'));
            });
          }}
        />
        <span>{t('capture.toolkit.export')}</span>
      </label>
      <label className="resource-toolkit-toggle">
        <input
          type="checkbox"
          checked={state.saveEveryGigabyte}
          disabled={disabled || loading}
          onChange={(event) => {
            void onUpdateState({
              saveEveryGigabyte: event.target.checked,
            }).catch((error: any) => {
              Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.sizeUpdateFailed'));
            });
          }}
        />
        <span>{t('capture.toolkit.saveAndClear')}</span>
      </label>
      <label className="resource-toolkit-toggle">
        <input
          type="checkbox"
          checked={state.trimExtraMediaHeaders}
          disabled={disabled || loading}
          onChange={(event) => {
            void onUpdateState({
              trimExtraMediaHeaders: event.target.checked,
            }).catch((error: any) => {
              Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.headerUpdateFailed'));
            });
          }}
        />
        <span>{t('capture.toolkit.stripHeaders')}</span>
      </label>
      {state.trimExtraMediaHeaders && <p className="resource-toolkit-export-hint">{t('capture.toolkit.lastSegmentHint')}</p>}
      <label className="resource-toolkit-toggle">
        <input
          type="checkbox"
          checked={state.restartAlwaysFromBeginning}
          disabled={disabled || loading}
          onChange={(event) => {
            void onUpdateState({
              restartAlwaysFromBeginning: event.target.checked,
            }).catch((error: any) => {
              Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.startUpdateFailed'));
            });
          }}
        />
        <span>{t('capture.toolkit.fromStart')}</span>
      </label>
      <label className="resource-toolkit-toggle">
        <input
          type="checkbox"
          checked={state.clearCacheOnComplete}
          disabled={disabled || loading}
          onChange={(event) => {
            void onUpdateState({
              clearCacheOnComplete: event.target.checked,
            }).catch((error: any) => {
              Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.clearUpdateFailed'));
            });
          }}
        />
        <span>{t('capture.toolkit.clearOnComplete')}</span>
      </label>
    </div>

    <div className="resource-toolkit-settings">
      <label className="resource-toolkit-input-group">
        <span>{t('capture.toolkit.manualName')}</span>
        <input
          className="resource-toolkit-input"
          value={manualNameDraft}
          disabled={disabled || loading}
          placeholder={t('capture.toolkit.manualPlaceholder')}
          onChange={(event) => {
            setManualNameDraft(event.target.value);
          }}
        />
      </label>
      <label className="resource-toolkit-input-group">
        <span>{t('capture.toolkit.selector')}</span>
        <input
          className="resource-toolkit-input"
          value={selectorDraft}
          disabled={disabled || loading}
          placeholder={t('capture.toolkit.selectorPlaceholder')}
          onChange={(event) => {
            setSelectorDraft(event.target.value);
          }}
        />
        {state.selectorWarning ? (
          <span className="resource-toolkit-warning">{state.selectorWarning}</span>
        ) : null}
      </label>
      <label className="resource-toolkit-input-group">
        <span>{t('capture.toolkit.regex')}</span>
        <input
          className="resource-toolkit-input"
          value={regexDraft}
          disabled={disabled || loading}
          placeholder={t('capture.toolkit.regexPlaceholder')}
          onChange={(event) => {
            setRegexDraft(event.target.value);
          }}
        />
        {state.regexWarning ? (
          <span className="resource-toolkit-warning">{state.regexWarning}</span>
        ) : null}
      </label>
      <div className="resource-toolkit-actions">
        <button
          type="button"
          className="resource-card-btn"
          disabled={disabled || loading}
          onClick={() => {
            void onUpdateState({
              manualFileName: manualNameDraft,
              regexRule: regexDraft,
              selectorRule: selectorDraft,
            }).then(() => {
              Toast.success(t('capture.toolkit.updatedRules'));
            }).catch((error: any) => {
              Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.applyFailed'));
            });
          }}
        >
          {t('capture.toolkit.apply')}
        </button>
        <button
          type="button"
          className="resource-card-btn"
          disabled={disabled || loading}
          onClick={() => {
            setManualNameDraft('');
            setSelectorDraft('');
            setRegexDraft('');
            void onUpdateState({
              manualFileName: '',
              regexRule: '',
              selectorRule: '',
            }).then(() => {
              Toast.success(t('capture.toolkit.clearedRules'));
            }).catch((error: any) => {
              Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.clearFailed'));
            });
          }}
        >
          {t('capture.toolkit.clear')}
        </button>
      </div>
    </div>
    </details>
  </section>
  );
};

export default EmbeddedBrowserCatchToolkitCard;
