import { useState, type FormEvent } from 'react';
import { ThemeButton, ThemeInput } from '@/components/ui/theme-foundation';
import { updateActivityMark, type ActivityMark } from '@/features/personal-activity';
import { useI18n } from '@/shared/i18n/react';
import { markTime, parseMarkTime } from './mark-time';
import { Editor } from './marks.styles';

export function MarkEditor({ libraryId, mark, onClose, onRefresh }: {
  libraryId: number;
  mark: ActivityMark;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const { t } = useI18n();
  // Preserve drafts during a live refresh, but never write them on top of a newer revision.
  const [original] = useState(mark);
  const [note, setNote] = useState(original.note ?? '');
  const [start, setStart] = useState(markTime(original.anchor.seconds));
  const [end, setEnd] = useState(markTime(original.anchor.endSeconds));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const timed = !mark.invalid && original.anchor.seconds !== undefined;
  const seconds = parseMarkTime(start, original.anchor.seconds);
  const endSeconds = parseMarkTime(end, original.anchor.endSeconds);
  const invalidTime = timed && (seconds === undefined || (!!end.trim() && (endSeconds === undefined || endSeconds <= seconds)));
  const changed = mark.revision !== original.revision || mark.invalid !== original.invalid;
  const tooLong = [...note].length > 4000;
  const canSave = !saving && !invalidTime && !changed && !tooLong;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setFailed(false);
    try {
      const edited = timed && (seconds !== original.anchor.seconds || endSeconds !== original.anchor.endSeconds);
      await updateActivityMark(libraryId, original, {
        note,
        ...(edited && { anchor: { ...original.anchor, seconds, endSeconds } }),
      });
      onClose();
    } catch {
      setFailed(true);
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  return <Editor onSubmit={submit} aria-label={t('marks.edit')}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || saving) return;
      event.stopPropagation();
      onClose();
    }}>
    <label className="mark-note">{t('marks.note')}
      <textarea autoFocus value={note} rows={2} disabled={saving} aria-invalid={tooLong}
        onChange={event => setNote(event.target.value)} />
    </label>
    {timed && <>
      <label>{t('marks.start')}
        <ThemeInput value={start} disabled={saving} aria-invalid={invalidTime}
          onChange={event => setStart(event.target.value)} />
      </label>
      <label>{t('marks.end')}
        <ThemeInput value={end} disabled={saving} aria-invalid={invalidTime}
          onChange={event => setEnd(event.target.value)} />
      </label>
      <small>{t('marks.timeHint')}</small>
    </>}
    {changed ? <span role="alert">{t('marks.changed')}</span>
      : failed && <span role="alert">{t('marks.updateFailed')}</span>}
    {tooLong && <span role="alert">{t('marks.longNote')}</span>}
    {invalidTime && <span role="alert">{t('marks.invalidTime')}</span>}
    <ThemeButton type="submit" $variant="primary" disabled={!canSave}>{t('common.save')}</ThemeButton>
    <ThemeButton onClick={onClose} disabled={saving}>{t('common.cancel')}</ThemeButton>
  </Editor>;
}
