import React from 'react';
import { Button, Switch } from '@douyinfe/semi-ui';
import { AdjustmentSlider } from '@/components/ui/adjustment-slider';
import { CompactSelect } from '@/components/ui/compact-select';
import OutlineIcon from '@/components/ui/outline-icon';
import { useI18n } from '@/shared/i18n/react';
import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import type { TimedTextCue } from '@/features/file-viewer/timed-text/subtitle';
import {
  MAX_SUBTITLE_BOTTOM_OFFSET,
  MAX_SUBTITLE_FONT_SIZE,
  MIN_SUBTITLE_BOTTOM_OFFSET,
  MIN_SUBTITLE_FONT_SIZE,
} from '@/features/file-viewer/timed-text/useTimedText';
import type { useVideoSubtitles } from './use-video-subtitles';

// Semi applies the measured trigger width as min-width only. Let that set the
// menu width even for long unbroken filenames, and scroll within short windows.
const subtitleMenu = {
  position: 'bottomRight',
  dropdownStyle: { width: 'min-content', maxHeight: 'min(280px, 36dvh)' },
} as const;

interface VideoSubtitlePanelProps {
  activeSubtitleCue: TimedTextCue | null;
  clearSubtitle: () => void;
  commitSubtitleAppearance: () => void;
  embeddedPanel: ReturnType<typeof useVideoSubtitles>['embeddedPanel'];
  librarySubtitleSources: FileViewerSubtitleSource[];
  loadLibrarySubtitle: (source: FileViewerSubtitleSource) => void;
  loadedSubtitleSourceId: string | null;
  openSubtitlePicker: () => void;
  setSubtitleBottomOffset: (value: number) => void;
  setSubtitleEnabled: (value: boolean) => void;
  setSubtitleFontSize: (value: number) => void;
  subtitleBottomOffset: number;
  subtitleCues: TimedTextCue[];
  subtitleEnabled: boolean;
  subtitleError: string | null;
  subtitleFileName: string;
  subtitleFontSize: number;
}

const VideoSubtitlePanel: React.FC<VideoSubtitlePanelProps> = ({
  activeSubtitleCue,
  clearSubtitle,
  commitSubtitleAppearance,
  embeddedPanel,
  librarySubtitleSources,
  loadLibrarySubtitle,
  loadedSubtitleSourceId,
  openSubtitlePicker,
  setSubtitleBottomOffset,
  setSubtitleEnabled,
  setSubtitleFontSize,
  subtitleBottomOffset,
  subtitleCues,
  subtitleEnabled,
  subtitleError,
  subtitleFileName,
  subtitleFontSize,
}) => {
  const { t } = useI18n();
  const { options: embeddedOptions, loading, pending, selectEmbedded, selectExternal } = embeddedPanel;
  const hasTrack = subtitleCues.length > 0 || !!loadedSubtitleSourceId;
  const localFileSelected = Boolean(subtitleFileName && !loadedSubtitleSourceId);
  const externalOptions = React.useMemo(() => {
    const tracks = librarySubtitleSources.map(source => ({ value: source.id, label: source.fileName }));
    if (localFileSelected) tracks.unshift({ value: 'local', label: subtitleFileName });
    return tracks;
  }, [librarySubtitleSources, localFileSelected, subtitleFileName]);
  const selected = pending ?? (localFileSelected ? 'local' : loadedSubtitleSourceId);
  const hasEmbedded = embeddedOptions.some(track => !track.disabled);
  const embedded = selected ? selected.startsWith('embedded:') : hasEmbedded && !externalOptions.length;
  const options = embedded ? embeddedOptions : externalOptions;
  const status = pending ? t('viewer.video.loadingSubtitle') : loading ? t('viewer.video.scanningSubtitles')
    : embeddedPanel.error ? t('viewer.video.subtitleProbeFailed')
    : embeddedOptions.length && !hasEmbedded ? t('viewer.video.unsupportedSubtitles') : null;
  const cueCount = t(embedded ? 'viewer.video.windowCueCount' : 'viewer.video.cueCount', { count: subtitleCues.length });

  return (
    <section className="subtitle-settings" aria-label={t('viewer.video.subtitles')}>
      <div className="subtitle-heading">
        <h2>{t('viewer.video.subtitles')}</h2>
        <Switch size="small" aria-label={t('viewer.video.showSubtitles')}
          checked={subtitleEnabled} disabled={!hasTrack || !!pending} onChange={setSubtitleEnabled} />
      </div>
      {!!embeddedOptions.length && (
        <CompactSelect
          {...subtitleMenu}
          aria-label={t('viewer.video.subtitleSource')}
          value={embedded ? 'embedded' : 'external'}
          optionList={[
            { value: 'embedded', label: t('viewer.video.embeddedSubtitles'), disabled: !hasEmbedded },
            { value: 'external', label: t('viewer.video.externalSubtitles') },
          ]}
          onChange={value => {
            if (value === 'embedded') void selectEmbedded();
            else if (value === 'external') selectExternal();
          }}
        />
      )}
      <CompactSelect
        {...subtitleMenu}
        aria-label={t(embedded ? 'viewer.video.embeddedTrack' : 'viewer.video.subtitleTrack')}
        placeholder={t('viewer.video.noSubtitle')}
        disabled={!options.length}
        filter={options.length > 8}
        optionList={options}
        value={options.some(item => item.value === selected) ? selected ?? '' : ''}
        onChange={value => {
          if (embedded && typeof value === 'string') void selectEmbedded(value);
          else {
            const source = librarySubtitleSources.find(item => item.id === value);
            if (source) loadLibrarySubtitle(source);
          }
        }}
      />
      <div className="subtitle-actions">
        <Button icon={<OutlineIcon variant="rounded" name="upload" inheritColor />} onClick={openSubtitlePicker}>
          {t('viewer.video.loadSubtitles')}
        </Button>
        <Button icon={<OutlineIcon variant="rounded" name="broom" inheritColor />}
          disabled={!hasTrack && !subtitleError && !pending} onClick={clearSubtitle}>
          {t('viewer.video.clearSubtitles')}
        </Button>
      </div>
      {status && !subtitleError && <div role="status" className="subtitle-status">{status}</div>}
      {subtitleError && <div role="alert" className="subtitle-error">{subtitleError}</div>}
      {hasTrack && (
        <>
          <div className="subtitle-adjustments" onPointerUp={commitSubtitleAppearance}
            onKeyUp={commitSubtitleAppearance} onBlur={commitSubtitleAppearance}>
            <label>
              <span>{t('viewer.video.fontSize')}</span>
              <AdjustmentSlider min={MIN_SUBTITLE_FONT_SIZE} max={MAX_SUBTITLE_FONT_SIZE} step={1}
                aria-label={t('viewer.video.fontSize')} aria-valuetext={`${subtitleFontSize}px`}
                value={subtitleFontSize} onChange={event => setSubtitleFontSize(event.currentTarget.valueAsNumber)} />
              <span className="subtitle-value">{subtitleFontSize}px</span>
            </label>
            <label>
              <span>{t('viewer.video.bottomOffset')}</span>
              <AdjustmentSlider min={MIN_SUBTITLE_BOTTOM_OFFSET} max={MAX_SUBTITLE_BOTTOM_OFFSET} step={2}
                aria-label={t('viewer.video.bottomOffset')} aria-valuetext={`${subtitleBottomOffset}px`}
                value={subtitleBottomOffset} onChange={event => setSubtitleBottomOffset(event.currentTarget.valueAsNumber)} />
              <span className="subtitle-value">{subtitleBottomOffset}px</span>
            </label>
          </div>
          <div className="subtitle-preview">
            <span className="subtitle-cue-count">{cueCount}</span>
            <div className="subtitle-preview-lines">{activeSubtitleCue?.lines.join('\n')}</div>
          </div>
        </>
      )}
    </section>
  );
};

export default VideoSubtitlePanel;
