import { useI18n } from '@/shared/i18n/react';
import { useId } from 'react';
import { CompactSelect } from '@/components/ui/compact-select';
import { ListGridSwitch, type ListGridMode } from '@/components/ui/list-grid-switch';
import OutlineIcon from '@/components/ui/outline-icon';
import { PickerHeaderRow, PickerLibraryLabel, PickerTitle } from './style';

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
