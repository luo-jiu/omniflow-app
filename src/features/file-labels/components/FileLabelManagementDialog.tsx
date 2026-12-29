import { useId, useRef, useState } from 'react';
import styled from 'styled-components';
import { ColorButton, FileLabelColorEditor } from './FileLabelColorEditor';
import { CompactModal } from '@/components/ui/compact-modal';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { ThemeInput } from '@/components/ui/theme-foundation';
import type { FileLabelPresetKey } from '@/shared/file-label-presets';
import { getDateTimeFormatter, type MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';

export const FILE_LABEL_NAME_LIMIT = 64;

type FileLabelManagementError = { key: MessageKey; requestId?: string };

export type FileLabelManagementView =
  | { mode: 'rename'; name: string; color: string; draft?: string; draftColor?: string; error?: FileLabelManagementError }
  | { mode: 'delete'; name: string; error?: FileLabelManagementError }
  | {
    mode: 'properties';
    name: string;
    color: string;
    presetKey?: FileLabelPresetKey | null;
    library?: string;
    createdAt?: string | null;
    updatedAt?: string | null;
  };

export type FileLabelManagementResult =
  | { type: 'cancel' }
  | { type: 'rename'; name: string; color?: string }
  | { type: 'delete' };

const RenameForm = styled.form`
  display: grid;
  gap: 6px;
  font-size: 13px;

  .edit-row { display: flex; align-items: center; gap: 8px; }
  .edit-row input { width: 100%; min-width: 0; }
`;

const Properties = styled.dl`
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 9px 16px;
  margin: 0;
  font-size: 13px;
  line-height: 1.5;

  dt { color: var(--app-text-secondary); }

  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .color-value {
    display: flex;
    align-items: center;
    gap: 6px;
  }
`;

const ErrorText = styled.div`
  color: var(--app-danger-text);
  font-size: 12px;
  overflow-wrap: anywhere;
`;

const RemoveText = styled.p`
  margin: 0;
  overflow-wrap: anywhere;
`;

function formatDate(formatter: Intl.DateTimeFormat, value?: string | null) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? formatter.format(date) : undefined;
}

export function FileLabelManagementDialog({ props, onResolve, onCancel }: {
  props: FileLabelManagementView;
  onResolve: (result: FileLabelManagementResult) => void;
  onCancel: () => void;
}) {
  const { locale, t } = useI18n();
  const [draft, setDraft] = useState(() => props.mode === 'rename' ? props.draft ?? props.name : '');
  const [color, setColor] = useState(() => props.mode === 'rename' ? props.draftColor ?? props.color : '');
  const [pickerOpen, setPickerOpen] = useState(false);
  const colorButton = useRef<HTMLButtonElement>(null);
  const colorId = useId();
  const [error, setError] = useState(() => props.mode === 'properties' ? undefined : props.error);
  const message = error ? t(error.key) : undefined;
  const errorText = message && error?.requestId
    ? t('request.error.reference', { message, requestId: error.requestId }) : message;
  const nameId = useId();
  const errorId = useId();
  const settled = useRef(false);
  const nameSelected = useRef(false);

  function finish(result: FileLabelManagementResult) {
    if (settled.current) return;
    settled.current = true;
    if (result.type === 'cancel') onCancel();
    else onResolve(result);
  }

  const cancel = () => finish({ type: 'cancel' });

  if (props.mode === 'properties') {
    const formatter = getDateTimeFormatter(locale, { dateStyle: 'medium', timeStyle: 'medium' });
    const createdAt = formatDate(formatter, props.createdAt);
    const updatedAt = formatDate(formatter, props.updatedAt);
    return <CompactModal visible centered title={t('tags.management.properties')} onCancel={cancel} onOk={cancel}
      hasCancel={false} okText={t('files.dialog.close')} okButtonProps={{ 'aria-label': t('files.dialog.close'), autoFocus: true }}>
      <Properties>
        <dt>{t('tags.management.name')}</dt><dd>{props.name}</dd>
        <dt>{t('tags.management.color')}</dt><dd className="color-value">
          <FileLabelSwatch color={props.color} presetKey={props.presetKey} />
          {props.color.toUpperCase()}
        </dd>
        <dt>{t('tags.management.type')}</dt><dd>{t(props.presetKey ? 'tags.management.preset' : 'tags.management.custom')}</dd>
        {props.library && <><dt>{t('tags.management.library')}</dt><dd>{props.library}</dd></>}
        {createdAt && <><dt>{t('files.properties.created')}</dt><dd>{createdAt}</dd></>}
        {updatedAt && <><dt>{t('tags.management.updated')}</dt><dd>{updatedAt}</dd></>}
      </Properties>
    </CompactModal>;
  }

  if (props.mode === 'delete') {
    return <CompactModal visible centered className="app-compact-confirm" title={t('tags.delete.title')} onCancel={cancel}
      onOk={() => finish({ type: 'delete' })} okType="danger" okText={t('tags.delete.button')} cancelText={t('common.cancel')}
      okButtonProps={{ 'aria-label': t('tags.delete.button') }} cancelButtonProps={{ 'aria-label': t('common.cancel') }}>
      <RemoveText>{t('tags.management.deleteBody', { name: props.name })}</RemoveText>
      {errorText && <ErrorText role="alert">{errorText}</ErrorText>}
    </CompactModal>;
  }

  const name = draft.trim();
  const canRename = name.length > 0 && (name !== props.name || color !== props.color) && Array.from(name).length <= FILE_LABEL_NAME_LIMIT;
  const submit = () => { if (canRename) finish({ type: 'rename', name, color }); };

  return <CompactModal visible centered title={t('tags.management.rename')} onCancel={cancel} onOk={submit}
    okText={t('tags.editor.save')} cancelText={t('common.cancel')}
    okButtonProps={{ disabled: !canRename, 'aria-label': t('tags.editor.save') }}
    cancelButtonProps={{ autoFocus: false, 'aria-label': t('common.cancel') }}>
    <RenameForm onSubmit={event => { event.preventDefault(); submit(); }} onKeyDown={event => {
      if (event.key !== 'Escape' || !pickerOpen || event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      setPickerOpen(false);
      colorButton.current?.focus({ preventScroll: true });
    }}>
      <label htmlFor={nameId}>{t('tags.editor.name')}</label>
      <div className="edit-row">
        <ThemeInput id={nameId} value={draft} autoFocus aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          onFocus={event => {
            if (!nameSelected.current) {
              nameSelected.current = true;
              event.currentTarget.select();
            }
          }}
          onChange={event => {
            setDraft(Array.from(event.target.value).slice(0, FILE_LABEL_NAME_LIMIT).join(''));
            setError(undefined);
          }} />
        <ColorButton type="button" ref={colorButton} aria-label={t('tags.management.color')} title={t('tags.management.color')}
          aria-expanded={pickerOpen} aria-controls={pickerOpen ? colorId : undefined}
          onClick={() => setPickerOpen(open => !open)}>
          <FileLabelSwatch color={color} />
        </ColorButton>
      </div>
      {pickerOpen && <FileLabelColorEditor id={colorId} color={color} onChange={hex => {
        setColor(hex);
        setError(undefined);
      }} />}
      {errorText && <ErrorText id={errorId} role="alert">{errorText}</ErrorText>}
    </RenameForm>
  </CompactModal>;
}
