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
import { getDocumentPopupContainer } from '@/utils/popup-container';
import { VideoSubtitlePicker } from './VideoSubtitlePicker';
import type { useVideoSubtitles } from './use-video-subtitles';

// Semi applies the measured trigger width as min-width only. Let that set the
// menu width even for long unbroken filenames, and scroll within short windows.
const subtitleMenu = {
  position: 'bottomRight',
  dropdownStyle: { width: 'min-content', maxHeight: 'min(280px, 36dvh)' },
} as const;

interface VideoSubtitlePanelProps {
  open: boolean;
  onClose: () => void;
  libraryId: number | null;
  initialNodeId?: number | null;
  loadTemporarySubtitle: (source: FileViewerSubtitleSource) => void;
  children?: React.ReactNode;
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

function VideoSubtitlePanel(props: VideoSubtitlePanelProps) {
  return props.open ? <SubtitleDialog {...props} /> : null;
}

const SubtitleDialog: React.FC<VideoSubtitlePanelProps> = ({
  onClose,
  libraryId,
  initialNodeId,
  loadTemporarySubtitle,
  children,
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
  const dialog = React.useRef<HTMLDivElement>(null);
  const [picking, setPicking] = React.useState(false);
  const getPopupContainer = React.useCallback(() => {
    const doc = dialog.current?.ownerDocument ?? document;
    return (doc.fullscreenElement as HTMLElement | null) ?? getDocumentPopupContainer(doc);
  }, []);
  // React capture includes the Select menus, even when Semi portals them outside the player.
  const insidePress = React.useRef<Event | null>(null);
  React.useEffect(() => {
    const panel = dialog.current;
    if (!panel || picking) return;
    const doc = panel.ownerDocument;
    const shell = panel.closest('.video-shell');
    const toggle = shell?.querySelector<HTMLElement>('.subtitle-toggle');
    const outside = (event: MouseEvent) => {
      if (insidePress.current === event || (toggle && event.composedPath().includes(toggle))) return;
      onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || panel.querySelector('.semi-select-open')) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      toggle?.focus({ preventScroll: true });
    };
    panel.focus({ preventScroll: true });
    doc.addEventListener('mousedown', outside);
    doc.addEventListener('keydown', escape, true);
    return () => {
      doc.removeEventListener('mousedown', outside);
      doc.removeEventListener('keydown', escape, true);
    };
  }, [onClose, picking]);

  const { options: embeddedOptions, loading, pending, selectEmbedded, selectExternal } = embeddedPanel;
  const hasTrack = subtitleCues.length > 0 || !!loadedSubtitleSourceId;
  const temporaryFileSelected = Boolean(subtitleFileName && !loadedSubtitleSourceId);
  const externalOptions = React.useMemo(() => {
    const tracks = librarySubtitleSources.map(source => ({ value: source.id, label: source.fileName }));
    if (temporaryFileSelected) tracks.unshift({ value: 'local', label: subtitleFileName });
    return tracks;
  }, [librarySubtitleSources, temporaryFileSelected, subtitleFileName]);
  const selected = pending ?? (temporaryFileSelected ? 'local' : loadedSubtitleSourceId);
  const hasEmbedded = embeddedOptions.some(track => !track.disabled);
  const embedded = selected ? selected.startsWith('embedded:') : hasEmbedded && !externalOptions.length;
  const options = embedded ? embeddedOptions : externalOptions;
  const status = pending ? t('viewer.video.loadingSubtitle') : loading ? t('viewer.video.scanningSubtitles')
    : embeddedPanel.error ? t('viewer.video.subtitleProbeFailed')
    : embeddedOptions.length && !hasEmbedded ? t('viewer.video.unsupportedSubtitles') : null;
  const cueCount = t(embedded ? 'viewer.video.windowCueCount' : 'viewer.video.cueCount', { count: subtitleCues.length });

  return (
    <div className="subtitle-popover" role="dialog" tabIndex={-1} aria-label={t('viewer.video.panel')}
      ref={dialog} onMouseDownCapture={event => { insidePress.current = event.nativeEvent; }}>
      <section className="subtitle-settings" aria-label={t('viewer.video.subtitles')}>
        <div className="subtitle-heading">
          <h2>{t('viewer.video.subtitles')}</h2>
          <Switch size="small" aria-label={t('viewer.video.showSubtitles')}
            checked={subtitleEnabled} disabled={!hasTrack || !!pending} onChange={setSubtitleEnabled} />
          <Button className="subtitle-close" theme="borderless" type="tertiary"
            icon={<OutlineIcon name="close" variant="rounded" inheritColor />}
            aria-label={t('viewer.video.hideSubtitlePanel')} onClick={onClose} />
        </div>
        {!!embeddedOptions.length && (
          <CompactSelect
            {...subtitleMenu} getPopupContainer={getPopupContainer}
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
          {...subtitleMenu} getPopupContainer={getPopupContainer}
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
          {libraryId != null && libraryId > 0 && (
            <Button className="subtitle-library-button" icon={<OutlineIcon name="folder-open" inheritColor />}
              onClick={() => setPicking(true)} title={t('viewer.video.pickLibrarySubtitle')}>
              {t('viewer.video.fromLibrary')}
            </Button>
          )}
          <Button icon={<OutlineIcon name="hard-drive" inheritColor />} onClick={openSubtitlePicker}>
            {t('viewer.video.fromDevice')}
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
      {children}
      {picking && libraryId != null && (
        <VideoSubtitlePicker libraryId={libraryId} initialNodeId={initialNodeId} getPopupContainer={getPopupContainer}
          onCancel={() => setPicking(false)} onPick={source => {
            setPicking(false);
            loadTemporarySubtitle(source);
          }} />
      )}
    </div>
  );
};

export default VideoSubtitlePanel;
