import { useI18n } from '@/shared/i18n/react';
import { formatBytes } from '../model/embedded-browser-resource-display';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';
import type { EmbeddedBrowserCatchToolkitState } from '../types';

type EmbeddedBrowserCatchToolkitCardProps = {
  disabled: boolean;
  loading: boolean;
  state: EmbeddedBrowserCatchToolkitState;
  onClearCache: () => Promise<boolean>;
  onMergeCapturedMedia: () => Promise<{
    cancelled?: boolean;
    error?: string;
    ok: boolean;
    outputPath?: string;
  } | null>;
  onSaveCapturedMedia: () => Promise<{
    cancelled?: boolean;
    error?: string;
    ok: boolean;
    outputPath?: string;
  } | null>;
  onRestartCapture: () => Promise<boolean>;
  onUpdateState: (payload: Partial<EmbeddedBrowserCatchToolkitState>) => Promise<EmbeddedBrowserCatchToolkitState>;
};

const EmbeddedBrowserCatchToolkitCard: React.FC<EmbeddedBrowserCatchToolkitCardProps> = ({
  disabled,
  loading,
  state,
  onClearCache,
  onMergeCapturedMedia,
  onSaveCapturedMedia,
  onRestartCapture,
  onUpdateState,
}) => {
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
  const canMergeCapturedMedia = Boolean(state.videoResourceKey && state.audioResourceKey);
  const canDownloadCapturedMedia = state.capturedMediaSizeBytes > 0;
  const primaryActionText = canMergeCapturedMedia
    ? t('capture.toolkit.merge')
    : t('capture.toolkit.download');
  const captureProgressText = state.capturedMediaSizeBytes > 0
    ? t('capture.toolkit.bufferedBytes', { size: formatCaptureBytes(state.capturedMediaSizeBytes) })
    : t('capture.toolkit.empty');

  return (
  <section className="resource-toolkit-card">
    <div className="resource-toolkit-recorder">
      <div className="resource-toolkit-recorder-main">
        <div className="resource-toolkit-status">
          <span className={`resource-toolkit-status-dot ${state.isCaptureComplete ? 'is-complete' : 'is-recording'}`} />
          <span>{state.isCaptureComplete ? t('capture.toolkit.complete') : t('capture.toolkit.capturing')}</span>
        </div>
        <div className="resource-toolkit-size">{formatCaptureBytes(state.capturedMediaSizeBytes)}</div>
        <div className="resource-toolkit-progress" aria-label={captureProgressText}>
          <div
            className="resource-toolkit-progress-bar"
            style={{
              width: state.capturedMediaSizeBytes > 0 ? '100%' : '0%',
            }}
          />
        </div>
        <div className="resource-toolkit-track-summary">
          <span>{t('capture.toolkit.video', { amount: state.videoSizeBytes ? formatCaptureBytes(state.videoSizeBytes) : t('capture.toolkit.waiting') })}</span>
          <span>{t('capture.toolkit.audio', { amount: state.audioSizeBytes ? formatCaptureBytes(state.audioSizeBytes) : t('capture.toolkit.waiting') })}</span>
          <span>{t('capture.toolkit.streamCount', { count: state.streamCount })}</span>
          <span>{t('capture.toolkit.frameCount', { count: state.diagnostics.frameCount || 0 })}</span>
          <span>SourceBuffer {state.diagnostics.sourceBufferCount}</span>
          <span>append {state.diagnostics.appendBufferCount}</span>
        </div>
        <div className="resource-toolkit-track-summary">
          <span>{t(state.diagnostics.mediaSourceAvailable ? 'capture.toolkit.mediaSeen' : 'capture.toolkit.mediaMissing')}</span>
          <span>{t(state.diagnostics.mediaSourceHooked ? 'capture.toolkit.hookTriggered' : 'capture.toolkit.hookIdle')}</span>
          {state.diagnostics.hookErrors ? <span>{t('capture.toolkit.hookErrors', { count: state.diagnostics.hookErrors })}</span> : null}
        </div>
        {state.diagnostics.lastError ? (
          <div className="resource-toolkit-warning">{state.diagnostics.lastError}</div>
        ) : null}
      </div>
      <div className="resource-toolkit-primary-actions">
        <button
          type="button"
          className="resource-card-btn primary"
          disabled={disabled || loading || !canDownloadCapturedMedia}
          onClick={() => {
            if (canMergeCapturedMedia) {
              void onMergeCapturedMedia().then((result) => {
                if (!result || result.cancelled) {
                  return;
                }
                if (!result.ok) {
                  Toast.error((locale === 'zh-CN' && result.error) || t('capture.toolkit.mergeFailed'));
                  return;
                }
                Toast.success(t('capture.toolkit.merged'));
              }).catch((error: any) => {
                Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.mergeFailed'));
              });
              return;
            }
            void onSaveCapturedMedia().then((result) => {
              if (!result || result.cancelled) {
                return;
              }
              if (!result.ok) {
                Toast.error((locale === 'zh-CN' && result.error) || t('capture.toolkit.saveFailed'));
                return;
              }
              Toast.success(t('capture.toolkit.saved'));
            }).catch((error: any) => {
              Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.saveFailed'));
            });
          }}
        >
          {primaryActionText}
        </button>
        <button
          type="button"
          className="resource-card-btn"
          disabled={disabled || loading}
          onClick={() => {
            void onRestartCapture().then((success) => {
              if (success) {
                Toast.success(t('capture.toolkit.restarted'));
              }
            }).catch((error: any) => {
              Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.restartFailed'));
            });
          }}
        >
          {t('capture.toolkit.restart')}
        </button>
      </div>
    </div>

    <div className="resource-toolkit-header">
      <div>
        <div className="resource-toolkit-title">{t('capture.toolkit.title')}</div>
        <div className="resource-toolkit-description">
          {t('capture.toolkit.help')}
        </div>
      </div>
      <div className="resource-toolkit-badges">
        <span className="resource-chip">{t('capture.toolkit.streamCount', { count: state.streamCount })}</span>
        <span className="resource-chip">{formatCaptureBytes(state.capturedMediaSizeBytes)}</span>
        <span className="resource-chip">{state.isCaptureComplete ? t('capture.toolkit.recorded') : t('capture.toolkit.recording')}</span>
      </div>
    </div>

    <div className="resource-toolkit-meta">
      <div className="resource-toolkit-meta-label">{t('capture.toolkit.fileName')}</div>
      <div className="resource-toolkit-meta-value">
        {state.currentFileName || t('capture.toolkit.titleFallback')}
      </div>
    </div>

    <details className="resource-toolkit-advanced">
      <summary>{t('capture.toolkit.settings')}</summary>
    <div className="resource-toolkit-settings">
      <label className="resource-toolkit-toggle">
        <input
          type="checkbox"
          checked={state.autoSeekToBufferedEnd}
          disabled={disabled || loading}
          onChange={(event) => {
            void onUpdateState({
              autoSeekToBufferedEnd: event.target.checked,
            }).catch((error: any) => {
              Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.seekFailed'));
            });
          }}
        />
        <span>{t('capture.toolkit.seek')}</span>
      </label>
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

    <div className="resource-toolkit-actions">
      <button
        type="button"
        className="resource-card-btn"
        disabled={disabled || loading}
        onClick={() => {
          void onClearCache().then((success) => {
            if (success) {
              Toast.success(t('capture.toolkit.cacheCleared'));
            }
          }).catch((error: any) => {
            Toast.error((locale === 'zh-CN' && error?.message) || t('capture.toolkit.cacheFailed'));
          });
        }}
      >
        {t('capture.toolkit.clearCache')}
      </button>
    </div>
  </section>
  );
};

export default EmbeddedBrowserCatchToolkitCard;
