import { useId, useRef, useState } from 'react';
import { ColorPicker } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import { CompactModal } from '@/components/ui/compact-modal';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton, ThemeInput, ThemeSurface } from '@/components/ui/theme-foundation';
import { focusVisibleStyles, selectableItemStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { formatFileLabelPresetName, type FileLabelPresetKey } from '@/shared/file-label-presets';
import type { MessageKey, MessageValues } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';

export type FileLabelChoice = {
  id: number;
  name: string;
  color: string;
  presetKey?: FileLabelPresetKey | null;
  state: 'none' | 'some' | 'all';
  enabled: boolean;
};

export type FileLabelPickerDraft = {
  desired: Record<number, boolean>;
  customName: string;
  customColor: string;
  creating: boolean;
};

export type FileLabelPickerError = { key: MessageKey; values?: MessageValues; requestId?: string };

export type FileLabelPickerView = {
  createOnly?: boolean;
  targetName?: string;
  count: number;
  presets: FileLabelChoice[];
  entries: FileLabelChoice[];
  keyword: string;
  pageIndex: number;
  hasMore: boolean;
  draft: FileLabelPickerDraft;
  error?: FileLabelPickerError;
};

export type FileLabelPickerResult =
  | { type: 'cancel' }
  | { type: 'confirm'; draft: FileLabelPickerDraft }
  | { type: 'browse'; keyword: string; page: 'search' | 'next' | 'previous'; draft: FileLabelPickerDraft }
  | { type: 'select'; id: number };

type FileLabelPickerDialogProps = {
  props: FileLabelPickerView;
  onResolve: (result: FileLabelPickerResult) => void;
  onCancel: () => void;
};

const Heading = styled.span`
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Panel = styled.div`
  display: grid;
  gap: 6px;
  min-width: 0;
  color: var(--app-text);
  font-size: 12px;

  .search, .actions, .pager, .new-label {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .search-field {
    position: relative;
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
  }

  .search-icon {
    position: absolute;
    display: grid;
    place-items: center;
    inset-inline-start: 8px;
    pointer-events: none;
  }

  .search input,
  .new-label input[type='text'] {
    flex: 1;
    min-width: 0;
    font-size: 12px;
  }

  .search input {
    padding-inline-start: 29px;
    padding-inline-end: 29px;
  }

  .search input::-webkit-search-cancel-button {
    display: none;
  }

  .search-clear {
    position: absolute;
    inset-inline-end: 2px;
    width: 24px;
    min-height: 24px;
    padding: 0;
  }

  .actions {
    justify-content: space-between;
    min-height: 28px;
  }

  .new-label {
    flex: 1;
    min-width: 0;
  }

  .section-label {
    display: block;
    margin: 4px 8px 2px;
    color: var(--app-text-secondary);
    font-size: 11px;
    font-weight: 600;
  }

  .choices {
    max-height: min(280px, 49vh);
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    ${workspaceScrollbarStyles}
  }

  &[data-color-picker-open='true'] .choices {
    max-height: min(280px, max(72px, calc(100dvh - 434px)));
  }

  .empty {
    padding: 8px;
    color: var(--app-text-secondary);
  }

  .pager {
    justify-content: flex-end;
    color: var(--app-text-secondary);
  }

  .error {
    color: var(--semi-color-danger);
    overflow-wrap: anywhere;
  }
`;

const ColorEditor = styled(ThemeSurface)`
  justify-self: end;
  padding: 10px;
  border-radius: var(--app-radius-medium);

  .semi-colorPicker-colorChooseArea {
    border-radius: var(--app-radius-small);
  }

  .semi-colorPicker-colorSlider {
    margin-block-start: 10px;
  }

  .semi-colorPicker-formatSelect {
    display: none;
  }
`;

const ChoiceButton = styled.button`
  ${selectableItemStyles}
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  min-height: 28px;
  padding: 3px 8px;
  border: 1px solid transparent;
  border-radius: var(--app-radius-small);
  font: inherit;
  color: var(--app-text);
  cursor: pointer;
  text-align: left;

  &:disabled {
    color: var(--app-text-disabled);
    cursor: default;
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .indicator {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: 14px;
    height: 14px;
    flex: none;
    border: 1px solid var(--app-border-strong);
    border-radius: 4px;
  }

  .indicator[data-state='some'] {
    color: var(--app-accent);
    border-color: currentColor;
  }

  .indicator[data-state='some']::after {
    content: '';
    width: 6px;
    border-top: 1.5px solid currentColor;
    border-radius: 1px;
  }

  .indicator[data-state='all'] {
    color: var(--app-accent-foreground);
    background: var(--app-accent);
    border-color: var(--app-accent);
  }

  .indicator[data-state='all']::after {
    content: '';
    width: 3px;
    height: 6px;
    border: solid currentColor;
    border-width: 0 1.5px 1.5px 0;
    transform: translateY(-1px) rotate(45deg);
  }
`;

const ColorButton = styled.button`
  ${focusVisibleStyles}
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--app-radius-medium);
  background: transparent;
  cursor: pointer;
`;

function choiceState(choice: FileLabelChoice, draft: FileLabelPickerDraft) {
  const desired = draft.desired[choice.id];
  return desired === undefined ? choice.state : desired ? 'all' : 'none';
}

export function FileLabelPickerDialog({ props, onResolve, onCancel }: FileLabelPickerDialogProps) {
  const { locale, t } = useI18n();
  const [draft, setDraft] = useState(props.draft);
  const [keyword, setKeyword] = useState(props.keyword);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [showAll, setShowAll] = useState(
    props.count === 0 || props.pageIndex > 0 || Boolean(props.keyword || props.error) || props.draft.creating,
  );
  const choiceListId = useId();
  const colorEditorId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const colorButtonRef = useRef<HTMLButtonElement>(null);
  const settled = useRef(false);
  const assign = props.count > 0;
  const target = props.count === 1 ? props.targetName || t('tags.filePicker.selectedItem')
    : t('tags.filePicker.selectedCount', { count: props.count });
  const title = props.createOnly ? t('tags.catalog.create') : assign ? t('tags.filePicker.forTarget', { target }) : t('tags.filePicker.all');
  const errorMessage = props.error ? t(props.error.key, props.error.values) : '';
  const error = props.error?.requestId
    ? t('request.error.reference', { message: errorMessage, requestId: props.error.requestId })
    : errorMessage;
  const hasChanges = Object.keys(draft.desired).length > 0 || draft.customName.trim().length > 0;
  const activeKeyword = props.keyword.toLocaleLowerCase(locale);
  const presets = props.presets.flatMap(choice => {
    const name = choice.id < 0 && choice.presetKey ? formatFileLabelPresetName(choice.presetKey, locale) : choice.name;
    return !activeKeyword || [choice.name, name].some(value => value.toLocaleLowerCase(locale).includes(activeKeyword))
      ? [{ ...choice, name }] : [];
  });
  const entries = showAll ? props.entries : props.entries.filter(choice => choice.state !== 'none' || draft.desired[choice.id]);

  const finish = (result: FileLabelPickerResult) => {
    if (settled.current) return;
    settled.current = true;
    onResolve(result);
  };

  const browse = (nextKeyword: string, page: 'search' | 'next' | 'previous') => {
    finish({ type: 'browse', page, keyword: nextKeyword, draft });
  };

  const renderChoice = (choice: FileLabelChoice) => {
    const state = choiceState(choice, draft);
    return <ChoiceButton
      key={choice.id}
      type="button"
      role={assign ? 'checkbox' : undefined}
      aria-checked={assign ? state === 'some' ? 'mixed' : state === 'all' : undefined}
      data-selected={assign && state === 'all'}
      disabled={assign && !choice.enabled && state === 'none'}
      aria-label={choice.name}
      title={choice.name}
      onClick={() => {
        if (!assign) {
          finish({ type: 'select', id: choice.id });
          return;
        }
        setDraft(current => {
          const desired = { ...current.desired };
          const next = choice.enabled && choiceState(choice, current) !== 'all';
          if (choice.state === (next ? 'all' : 'none')) {
            delete desired[choice.id];
          } else {
            desired[choice.id] = next;
          }
          return { ...current, desired };
        });
      }}
    >
      <FileLabelSwatch color={choice.color} presetKey={choice.presetKey} />
      <span className="name">{choice.name}</span>
      {assign && <span className="indicator" data-state={state} aria-hidden />}
    </ChoiceButton>;
  };

  return <CompactModal
    width={340}
    visible
    centered
    title={<Heading title={title}>{title}</Heading>}
    okText={t(assign ? 'tags.filePicker.apply' : 'tags.filePicker.create')}
    cancelText={t(assign || props.createOnly ? 'common.cancel' : 'files.dialog.close')}
    cancelButtonProps={{ autoFocus: false }}
    okButtonProps={{ disabled: !hasChanges }}
    onOk={() => { if (hasChanges) finish({ type: 'confirm', draft }); }}
    onCancel={() => { if (!settled.current) { settled.current = true; onCancel(); } }}
  >
    <Panel data-color-picker-open={colorPickerOpen} onKeyDown={event => {
      if (event.key !== 'Escape' || !colorPickerOpen || event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      setColorPickerOpen(false);
      colorButtonRef.current?.focus({ preventScroll: true });
    }}>
      {!props.createOnly && <form className="search" onSubmit={event => {
        event.preventDefault();
        browse(keyword, 'search');
      }}>
        <div className="search-field">
          <span className="search-icon"><OutlineIcon name="search" variant="rounded" /></span>
          <ThemeInput ref={searchRef} type="search" aria-label={t('tags.picker.search')} placeholder={t('tags.picker.search')} value={keyword}
            autoFocus={!draft.creating}
            onChange={event => setKeyword(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault(); }} />
          {(keyword || props.keyword) && <ThemeButton $variant="quiet" className="search-clear"
            aria-label={t('tags.filePicker.clear')} title={t('tags.filePicker.clear')}
            onClick={() => {
              if (props.keyword) {
                browse('', 'search');
              } else {
                setKeyword('');
                searchRef.current?.focus();
              }
            }}>
            <OutlineIcon name="close" variant="rounded" />
          </ThemeButton>}
        </div>
        <ThemeButton $variant="quiet" type="submit">{t('tags.filePicker.searchButton')}</ThemeButton>
      </form>}
      {error && <div className="error" role="alert">{error}</div>}
      {!props.createOnly && <div className="choices" id={choiceListId}>
        {presets.length > 0 && <div role="group" aria-label={t('tags.filePicker.colorTags')}>{presets.map(renderChoice)}</div>}
        {entries.length > 0 && <div role="group" aria-label={t('tags.filePicker.customTags')}>
          {presets.length > 0 && <span className="section-label">{t('tags.filePicker.customTags')}</span>}
          {entries.map(renderChoice)}
        </div>}
        {showAll && entries.length === 0 && presets.length === 0 && (
          <div className="empty" role="status">{t(props.keyword ? 'tags.catalog.noMatches' : 'tags.filePicker.empty')}</div>
        )}
      </div>}
      {!props.createOnly && showAll && (props.hasMore || props.pageIndex > 0) && <div className="pager">
        <ThemeButton $variant="quiet" disabled={props.pageIndex === 0}
          onClick={() => browse(props.keyword, 'previous')}>{t('tags.catalog.previous')}</ThemeButton>
        <span>{t('tags.catalog.page', { page: props.pageIndex + 1 })}</span>
        <ThemeButton $variant="quiet" disabled={!props.hasMore}
          onClick={() => browse(props.keyword, 'next')}>{t('tags.catalog.next')}</ThemeButton>
      </div>}
      <div className="actions">
        {assign && !props.keyword && props.pageIndex === 0 && !draft.creating && <ThemeButton
          $variant="quiet" aria-controls={choiceListId} aria-expanded={showAll} onClick={() => setShowAll(current => !current)}
        >
          <OutlineIcon name="tags" />{t(showAll ? 'tags.filePicker.showLess' : 'tags.filePicker.showAll')}
        </ThemeButton>}
        {!draft.creating && <ThemeButton $variant="quiet" onClick={() => {
          setShowAll(true);
          setDraft(current => ({ ...current, creating: true }));
        }}><OutlineIcon name="plus" />{t('tags.catalog.create')}</ThemeButton>}
        {draft.creating && <div className="new-label">
          <ThemeInput type="text" aria-label={t('tags.filePicker.newName')} placeholder={t('tags.filePicker.newName')} value={draft.customName} autoFocus
            onKeyDown={event => {
              if (!props.createOnly || event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (hasChanges) finish({ type: 'confirm', draft });
            }}
            onChange={event => setDraft(current => ({ ...current, customName: Array.from(event.target.value).slice(0, 64).join('') }))} />
          <ColorButton ref={colorButtonRef} type="button" aria-label={t('tags.filePicker.newColor')} title={t('tags.filePicker.newColor')}
            aria-expanded={colorPickerOpen} aria-controls={colorPickerOpen ? colorEditorId : undefined}
            onClick={() => setColorPickerOpen(current => !current)}>
            <FileLabelSwatch color={draft.customColor} />
          </ColorButton>
        </div>}
      </div>
      {draft.creating && colorPickerOpen && <ColorEditor $surface="popover" id={colorEditorId} role="group" aria-label={t('tags.filePicker.customColor')}>
        <ColorPicker
          value={ColorPicker.colorStringToValue(draft.customColor)}
          onChange={({ hex }) => {
            if (/^#[\da-f]{6}$/i.test(hex)) {
              setDraft(current => ({ ...current, customColor: hex.toUpperCase() }));
            }
          }}
          width={220}
          height={108}
          alpha={false}
          eyeDropper={false}
          defaultFormat="hex"
        />
      </ColorEditor>}
    </Panel>
  </CompactModal>;
}
