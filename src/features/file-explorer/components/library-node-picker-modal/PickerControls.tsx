import { useI18n } from '@/shared/i18n/react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { CompactSelect } from '@/components/ui/compact-select';
import { ListGridSwitch, type ListGridMode } from '@/components/ui/list-grid-switch';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton, ThemeInput } from '@/components/ui/theme-foundation';
import { localizeApiError } from '@/service/request/localize-api-error';
import { validateWindowsLikeFileName } from '@/utils/windowsFileName';
import { PickerHeaderRow, PickerLibraryLabel, PickerTitle } from './style';

export function PickerFolderForm({ onCreate, onCancel }: {
  onCreate: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const name = draft.trim();
  async function submit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (submitting.current) return;
    if (!validateWindowsLikeFileName(name).valid || name === '.' || name === '..' || name.includes('/')) {
      setError(t(!name ? 'files.feedback.nameRequired' : 'files.picker.invalidFolderName'));
      input.current?.focus();
      return;
    }
    submitting.current = true;
    setPending(true);
    setError('');
    try {
      await onCreate(name);
    } catch (error) {
      submitting.current = false;
      setPending(false);
      setError(localizeApiError(error, t, t('files.feedback.createFolderFailed')));
      input.current?.select();
    }
  }
  return <>
    <form className="picker-folder-form" onSubmit={event => void submit(event)}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === 'Escape') event.stopPropagation();
        if (event.key === 'Escape' && !event.nativeEvent?.isComposing && !pending) {
          event.preventDefault();
          onCancel();
        }
      }}>
      <OutlineIcon name="folder" inheritColor />
      <ThemeInput autoFocus ref={input} aria-label={t('files.picker.folderName')} placeholder={t('files.picker.folderName')}
        aria-invalid={Boolean(error)} autoComplete="off" value={draft} readOnly={pending}
        onChange={event => { setDraft(event.currentTarget.value); setError(''); }} />
      <ThemeButton type="button" $variant="quiet" disabled={pending} onClick={onCancel}>{t('common.cancel')}</ThemeButton>
      <ThemeButton type="submit" $variant="primary" disabled={pending || !name} aria-busy={pending}>
        {pending ? <OutlineIcon name="loading" inheritColor /> : t('files.picker.create')}
      </ThemeButton>
    </form>
    {error && <div className="picker-path-error" role="alert">{error}</div>}
  </>;
}

interface PickerHeaderProps {
  title: string;
  mode: ListGridMode;
  onModeChange: (mode: ListGridMode) => void;
  disabled?: boolean;
}

export function PickerHeader({ title, mode, onModeChange, disabled }: PickerHeaderProps) {
  const { t } = useI18n();
  return (
    <PickerHeaderRow>
      <PickerTitle title={title}>{title}</PickerTitle>
      <ListGridSwitch label={t('files.picker.displayMode')} mode={mode} onChange={onModeChange} disabled={disabled} />
    </PickerHeaderRow>
  );
}

export interface PickerLibrary {
  id: number;
  name: string;
  locked?: boolean;
}

function LibraryLabel({ library, option = false }: { library: PickerLibrary; option?: boolean }) {
  const { t } = useI18n();
  return (
    <PickerLibraryLabel title={library.name}>
      {(library.locked || option) && (
        <span className="picker-library-lock" role={library.locked ? 'img' : undefined}
          aria-label={library.locked ? t('files.picker.locked') : undefined} aria-hidden={!library.locked}>
          {library.locked && <OutlineIcon name="lock" variant="rounded" inheritColor />}
        </span>
      )}
      <span className="picker-library-name">{library.name}</span>
      {option && (
        <span className="picker-library-check" aria-hidden="true">
          <OutlineIcon name="confirm" variant="rounded" inheritColor />
        </span>
      )}
    </PickerLibraryLabel>
  );
}

interface PickerLibrarySelectProps {
  libraries: readonly PickerLibrary[];
  value: number;
  onChange: (id: number) => void;
  disabled?: boolean;
}

export function PickerLibrarySelect({ libraries, value, onChange, disabled }: PickerLibrarySelectProps) {
  const { t } = useI18n();
  const labelId = useId();
  const selected = libraries.find(library => library.id === value);
  return (
    <>
      <span id={labelId} hidden>{t('files.picker.targetLibrary')}</span>
      <CompactSelect
        aria-labelledby={labelId}
        className="picker-library"
        value={value}
        disabled={disabled}
        dropdownMatchSelectWidth={false}
        optionList={libraries.map(library => ({
          key: library.id,
          value: library.id,
          label: <LibraryLabel library={library} option />,
          showTick: false,
        }))}
        renderSelectedItem={() => selected && <LibraryLabel library={selected} />}
        onChange={next => {
          if (typeof next === 'number' && next !== value && libraries.some(library => library.id === next)) {
            onChange(next);
          }
        }}
      />
    </>
  );
}
