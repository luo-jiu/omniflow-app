import React from 'react';
import styled from 'styled-components';
import { Button } from '@douyinfe/semi-ui';
import { CompactSelect } from '@/components/ui/compact-select';
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import LibraryNodePickerModal from '@/features/file-explorer/components/library-node-picker-modal';
import { isLibraryTreeDrag, takeLibraryTreeDrag } from '@/features/file-transfer/model/library-tree-drag';
import { releaseLocalPreview } from '@/features/file-viewer/services/local-preview';
import {
  acceptsSubtitleVideo, exportVideoSubtitles, openSubtitleVideo, probeSubtitleVideo, subtitleExtensions,
  videoExtensions, type SubtitleVideo,
} from '@/features/media-tools/services/subtitle-tool.api';
import type { MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { preferredSubtitleTrack, subtitleTrackLabel, type EmbeddedSubtitleTrack } from '@/shared/video-tracks';
import type { MediaProcessingInput } from './media-processing-input';
import { libraryInputs } from './media-processing-queue';
import { useToolActivity } from './retained-workspace-store';
import { MediaActionBar, MediaFieldLabel } from './styles';

const Form = styled.div`
  flex: 1 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-top: 6px;
  font-size: 13px;
  > div { max-width: 650px; }
  ${MediaFieldLabel}:lang(en) { min-inline-size: 9em; }
  .field { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
  .choice { flex: 1 1 220px; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .choice .semi-button { height: 28px; font-size: 13px; border-radius: var(--app-radius-medium); }
  .choice .semi-select { flex: 1; min-width: 0; }
  .filename { user-select: none; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hint { color: var(--app-text-muted); line-height: 1.5; }
  [role="alert"] { color: var(--app-danger-text); }
  [role="status"] { overflow-wrap: anywhere; }
`;

type LibraryVideo = Extract<MediaProcessingInput, { source: 'library' }>;
type Props = { libraryId: number; active: boolean; selected?: LibraryVideo };
type Feedback = { message: MessageKey; name?: string };
const acceptVideos = videoExtensions.map(ext => '.' + ext).join(',');
const acceptSubtitles = subtitleExtensions.map(ext => '.' + ext).join(',');
const languages = ['zho', 'eng', 'jpn', 'kor', 'fra', 'deu', 'spa', 'ita', 'por', 'rus', 'ara', 'hin'];

export default function VideoSubtitleTool({ active, libraryId, selected }: Props) {
  const { t, locale } = useI18n();
  const visible = React.useContext(WorkspaceVisibilityContext);
  const [adding, setAdding] = React.useState(false);
  const [video, setVideo] = React.useState<SubtitleVideo>();
  const [file, setFile] = React.useState<File>();
  const [language, setLanguage] = React.useState('und');
  const [tracks, setTracks] = React.useState<EmbeddedSubtitleTrack[] | 'failed'>();
  const [trackIndex, setTrackIndex] = React.useState<number>();
  const [picking, setPicking] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [feedback, setFeedback] = React.useState<Feedback>();
  const videoInput = React.useRef<HTMLInputElement>(null);
  const subtitleInput = React.useRef<HTMLInputElement>(null);
  const [opening, setOpening] = React.useState<File>();
  const task = React.useRef<AbortController>();
  useToolActivity(Boolean(opening || video || file || saving));

  React.useLayoutEffect(() => () => task.current?.abort(), []);
  React.useEffect(() => {
    if (!opening) return;
    let cancelled = false;
    void openSubtitleVideo(opening).then(preview => {
      if (cancelled) releaseLocalPreview(preview.url);
      else setVideo(preview);
    }, () => {
      if (!cancelled) setFeedback({ message: 'media.subtitles.needVideo' });
    }).finally(() => { if (!cancelled) setOpening(undefined); });
    return () => { cancelled = true; };
  }, [opening]);
  React.useEffect(() => () => {
    if (video && 'url' in video) releaseLocalPreview(video.url);
  }, [video]);

  React.useEffect(() => {
    if (!video || adding || tracks) return;
    const controller = new AbortController();
    void probeSubtitleVideo(video, libraryId, controller.signal).then(
      result => { if (!controller.signal.aborted) setTracks(result); },
      () => { if (!controller.signal.aborted) setTracks('failed'); },
    );
    return () => controller.abort();
  }, [video, libraryId, adding, tracks]);

  const choose = (next?: SubtitleVideo) => {
    setOpening(undefined);
    setVideo(next);
    setTracks(undefined);
    setTrackIndex(undefined);
    setFeedback(undefined);
  };
  const eligible = (input?: LibraryVideo) => input?.libraryId === libraryId && input.role === 'video' && acceptsSubtitleVideo(input.name);
  const chooseLibrary = (input?: LibraryVideo) => {
    if (input && eligible(input)) choose({ nodeId: input.nodeId, name: input.name });
    else setFeedback({ message: 'media.subtitles.needVideo' });
  };

  const list = Array.isArray(tracks) ? tracks : [];
  const track = list.find(item => item.index === trackIndex && item.supported) ?? preferredSubtitleTrack(list, locale);
  const save = async () => {
    const action = adding ? file && { operation: 'add' as const, file, language }
      : track?.supported ? { operation: 'extract' as const, streamIndex: track.index } : undefined;
    if (!video || !action || task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setSaving(true);
    setFeedback(undefined);
    try {
      const result = await exportVideoSubtitles(video, libraryId, action, controller.signal);
      if (result.status === 'saved') setFeedback({ message: 'media.subtitles.saved', name: result.fileName });
      else if (result.status !== 'cancelled') setFeedback({ message: `media.subtitles.${result.status}` });
    } catch {
      if (!controller.signal.aborted) setFeedback({ message: 'media.subtitles.failed' });
    } finally {
      task.current = undefined;
      setSaving(false);
    }
  };

  const languageOptions = React.useMemo(() => {
    const names = new Intl.DisplayNames(locale, { type: 'language' });
    return [{ value: 'und', label: t('media.subtitles.unknown') },
      ...languages.map(value => ({ value, label: names.of(value) || value }))];
  }, [locale, t]);
  if (!active) return null;
  const needVideo = !video || (adding ? !file : !track?.supported);
  const fileChange = (accept: (file: File) => void) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const next = input.files?.[0];
    input.value = '';
    if (next && !task.current) accept(next);
  };
  return <Form onDragOver={event => {
    if (saving || !isLibraryTreeDrag(event.dataTransfer, libraryId)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }} onDrop={event => {
    if (saving) return;
    const nodes = takeLibraryTreeDrag(event.dataTransfer, libraryId);
    if (!nodes) return;
    event.preventDefault();
    event.stopPropagation();
    chooseLibrary(nodes.length === 1 ? libraryInputs(nodes)[0] : undefined);
  }}>
    <div className="field">
      <MediaFieldLabel>{t('media.subtitles.tab')}</MediaFieldLabel>
      <SegmentedControl role="group" aria-label={t('media.subtitles.tab')}>
        {[false, true].map(add => <TextSegmentButton key={String(add)} disabled={saving} aria-pressed={adding === add}
          onClick={() => { setAdding(add); setFeedback(undefined); }}>
          {t(add ? 'media.subtitles.add' : 'media.subtitles.extract')}
        </TextSegmentButton>)}
      </SegmentedControl>
    </div>
    <div className="field">
      <MediaFieldLabel>{t('media.video.title')}</MediaFieldLabel>
      <div className="choice">
        {(opening || video) && <span className="filename" title={opening?.name ?? video?.name}>{opening?.name ?? video?.name}</span>}
        <input hidden ref={videoInput} type="file" accept={acceptVideos}
          onChange={fileChange(next => { choose(); setOpening(next); })} />
        <Button loading={!!opening} disabled={saving} onClick={() => videoInput.current?.click()}>{t('media.subtitles.localVideo')}</Button>
        <Button disabled={saving} onClick={() => setPicking(true)}>{t('media.subtitles.libraryVideo')}</Button>
        {!opening && !video && eligible(selected) && <Button title={selected?.name} onClick={() => chooseLibrary(selected)}>
          {t('media.subtitles.useSelected')}
        </Button>}
      </div>
    </div>
    {adding ? <>
      <div className="field">
        <MediaFieldLabel>{t('media.subtitles.file')}</MediaFieldLabel>
        <div className="choice">
          {file && <span className="filename" title={file.name}>{file.name}</span>}
          <input hidden type="file" ref={subtitleInput} accept={acceptSubtitles}
            onChange={fileChange(next => { setFile(next); setFeedback(undefined); })} />
          <Button disabled={saving} onClick={() => subtitleInput.current?.click()}>{t('media.subtitles.pickFile')}</Button>
        </div>
      </div>
      <div className="field">
        <MediaFieldLabel>{t('media.subtitles.language')}</MediaFieldLabel>
        <div className="choice">
          <CompactSelect aria-label={t('media.subtitles.language')} value={language} disabled={saving}
            optionList={languageOptions}
            onChange={value => { setLanguage(String(value)); setFeedback(undefined); }} />
        </div>
      </div>
    </> : <div className="field">
      <MediaFieldLabel>{t('media.subtitles.track')}</MediaFieldLabel>
      <div className="choice">
        <CompactSelect aria-label={t('media.subtitles.track')} value={track?.index ?? ''}
          placeholder={t(!opening && !video ? 'media.subtitles.chooseFirst' : !tracks ? 'media.subtitles.loading'
            : tracks === 'failed' ? 'media.subtitles.probeFailed' : !list.length ? 'media.subtitles.empty' : 'media.subtitles.unsupported')}
          disabled={saving || !list.length} filter={list.length > 8}
          optionList={list.map(item => ({ value: item.index, label: subtitleTrackLabel(item, locale), disabled: !item.supported }))}
          onChange={value => { setTrackIndex(Number(value)); setFeedback(undefined); }} />
        {tracks === 'failed' && <Button onClick={() => setTracks(undefined)}>{t('common.retry')}</Button>}
      </div>
    </div>}
    <div className="hint">{t(adding ? 'media.subtitles.addHint' : 'media.subtitles.extractHint')}</div>
    {feedback && <div role={feedback.name ? 'status' : 'alert'}>{t(feedback.message, { name: feedback.name })}</div>}
    <MediaActionBar>
      {saving ? <Button onClick={() => task.current?.abort()}>{t('common.cancel')}</Button>
        : (opening || file || video) && <Button onClick={() => { choose(); setFile(undefined); setLanguage('und'); }}>
          {t('media.subtitles.clear')}
        </Button>}
      <Button theme="solid" type="primary" loading={saving} disabled={saving || needVideo} onClick={save}>
        {t(adding ? 'media.subtitles.saveVideo' : 'media.subtitles.saveTrack')}
      </Button>
    </MediaActionBar>
    {visible && picking && <LibraryNodePickerModal visible displayMode="files" libraryId={libraryId}
      title={t('media.subtitles.libraryVideo')}
      selectionDisabledReason={({ node }) => eligible(libraryInputs([node])[0]) ? undefined : 'media.subtitles.needVideo'}
      onCancel={() => setPicking(false)}
      onConfirm={({ node }) => { setPicking(false); chooseLibrary(libraryInputs([node])[0]); }} />}
  </Form>;
}
