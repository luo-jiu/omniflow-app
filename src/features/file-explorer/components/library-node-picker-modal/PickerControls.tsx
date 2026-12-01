import { useId } from 'react';
import { Select } from '@douyinfe/semi-ui';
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
  return (
    <PickerHeaderRow>
      <PickerTitle title={title}>{title}</PickerTitle>
      <ListGridSwitch label="路径选择器显示方式" mode={mode} onChange={onModeChange} disabled={disabled} />
    </PickerHeaderRow>
  );
}

export interface PickerLibrary {
  id: number;
  name: string;
  locked?: boolean;
}

function LibraryLabel({ library, option = false }: { library: PickerLibrary; option?: boolean }) {
  return (
    <PickerLibraryLabel title={library.name}>
      {(library.locked || option) && (
        <span className="picker-library-lock" role={library.locked ? 'img' : undefined}
          aria-label={library.locked ? '已上锁' : undefined} aria-hidden={!library.locked}>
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
  const labelId = useId();
  const selected = libraries.find(library => library.id === value);
  return (
    <>
      <span id={labelId} hidden>目标仓库</span>
      <CompactSelect
        aria-labelledby={labelId}
        className="picker-library"
        value={value}
        disabled={disabled}
        dropdownMatchSelectWidth={false}
        renderSelectedItem={() => selected && <LibraryLabel library={selected} />}
        onChange={next => {
          if (typeof next === 'number' && next !== value && libraries.some(library => library.id === next)) {
            onChange(next);
          }
        }}
      >
        {libraries.map(library => (
          // Semi refreshes JSX options when their keys change, including renamed or relocked libraries.
          <Select.Option key={`${library.id}/${library.locked ? 'locked' : 'open'}/${library.name}`}
            value={library.id} showTick={false}>
            <LibraryLabel library={library} option />
          </Select.Option>
        ))}
      </CompactSelect>
    </>
  );
}
