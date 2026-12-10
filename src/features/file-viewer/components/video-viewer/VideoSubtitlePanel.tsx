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

interface VideoSubtitlePanelProps {
  activeSubtitleCue: TimedTextCue | null;
  clearSubtitle: () => void;
  commitSubtitleAppearance: () => void;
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
  const hasCues = subtitleCues.length > 0;
  const localFileSelected = Boolean(subtitleFileName && !loadedSubtitleSourceId);
  const options = React.useMemo(() => {
    const tracks = librarySubtitleSources.map(source => ({ value: source.id, label: source.fileName }));
    if (localFileSelected) tracks.unshift({ value: 'local', label: subtitleFileName });
    return tracks;
  }, [librarySubtitleSources, localFileSelected, subtitleFileName]);

  return (
    <section className="subtitle-settings" aria-label={t('viewer.video.subtitles')}>
      <div className="subtitle-heading">
        <h2>{t('viewer.video.subtitles')}</h2>
        <Switch size="small" aria-label={t('viewer.video.showSubtitles')}
          checked={subtitleEnabled} disabled={!hasCues} onChange={setSubtitleEnabled} />
      </div>
      <div className="subtitle-actions">
        <Button icon={<OutlineIcon variant="rounded" name="upload" inheritColor />} onClick={openSubtitlePicker}>
          {t('viewer.video.loadSubtitles')}
        </Button>
        <Button icon={<OutlineIcon variant="rounded" name="broom" inheritColor />}
          disabled={!hasCues && !subtitleError} onClick={clearSubtitle}>
          {t('viewer.video.clearSubtitles')}
        </Button>
      </div>
      <CompactSelect
        aria-label={t('viewer.video.subtitleTrack')}
        placeholder={t('viewer.video.noSubtitle')}
        disabled={!options.length}
        optionList={options}
        value={localFileSelected ? 'local' : loadedSubtitleSourceId ?? ''}
        onChange={value => {
          const source = librarySubtitleSources.find(item => item.id === value);
          if (source) loadLibrarySubtitle(source);
        }}
      />
      {subtitleError && <div role="alert" className="subtitle-error">{subtitleError}</div>}
      {hasCues && (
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
            <span className="subtitle-cue-count" title={t('viewer.video.cueCount', { count: subtitleCues.length })}
              aria-label={t('viewer.video.cueCount', { count: subtitleCues.length })}>
              {subtitleCues.length}
            </span>
            <div className="subtitle-preview-lines">{activeSubtitleCue?.lines.join('\n')}</div>
          </div>
        </>
      )}
    </section>
  );
};

export default VideoSubtitlePanel;
