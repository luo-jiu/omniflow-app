import { useId, useRef, useState } from 'react';
import styled from 'styled-components';
import { CompactModal } from '@/components/ui/compact-modal';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { ThemeInput } from '@/components/ui/theme-foundation';
import type { FileLabelPresetKey } from '@/shared/file-label-presets';

export const FILE_LABEL_NAME_LIMIT = 64;

export type FileLabelManagementView =
  | { mode: 'rename'; name: string; draft?: string; error?: string }
  | { mode: 'delete'; name: string; error?: string }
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
  | { type: 'rename'; name: string }
  | { type: 'delete' };

const RenameForm = styled.form`
  display: grid;
  gap: 6px;
  font-size: 13px;

  input {
    width: 100%;
  }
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

function formatDate(value?: string | null) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN', { hour12: false }) : undefined;
}

export function FileLabelManagementDialog({ props, onResolve, onCancel }: {
  props: FileLabelManagementView;
  onResolve: (result: FileLabelManagementResult) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(() => props.mode === 'rename' ? props.draft ?? props.name : '');
  const [error, setError] = useState(() => props.mode === 'properties' ? undefined : props.error);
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
    const createdAt = formatDate(props.createdAt);
    const updatedAt = formatDate(props.updatedAt);
    return <CompactModal visible centered title="标签属性" onCancel={cancel} onOk={cancel}
      hasCancel={false} okText="关闭" okButtonProps={{ 'aria-label': '关闭', autoFocus: true }}>
      <Properties>
        <dt>名称</dt><dd>{props.name}</dd>
        <dt>颜色</dt><dd className="color-value">
          <FileLabelSwatch color={props.color} presetKey={props.presetKey} />
          {props.color.toUpperCase()}
        </dd>
        <dt>类型</dt><dd>{props.presetKey ? '预设标签' : '自建标签'}</dd>
        {props.library && <><dt>资料库</dt><dd>{props.library}</dd></>}
        {createdAt && <><dt>创建时间</dt><dd>{createdAt}</dd></>}
        {updatedAt && <><dt>更新时间</dt><dd>{updatedAt}</dd></>}
      </Properties>
    </CompactModal>;
  }

  if (props.mode === 'delete') {
    return <CompactModal visible centered className="app-compact-confirm" title="删除标签" onCancel={cancel}
      onOk={() => finish({ type: 'delete' })} okType="danger" okText="删除" cancelText="取消"
      okButtonProps={{ 'aria-label': '删除' }} cancelButtonProps={{ 'aria-label': '取消' }}>
      <RemoveText>删除「{props.name}」后，它会从标签列表和文件上消失。文件会保留。</RemoveText>
      {error && <ErrorText role="alert">{error}</ErrorText>}
    </CompactModal>;
  }

  const name = draft.trim();
  const canRename = name.length > 0 && name !== props.name && Array.from(name).length <= FILE_LABEL_NAME_LIMIT;
  const submit = () => { if (canRename) finish({ type: 'rename', name }); };

  return <CompactModal visible centered title="重命名标签" onCancel={cancel} onOk={submit} okText="保存" cancelText="取消"
    okButtonProps={{ disabled: !canRename, 'aria-label': '保存' }}
    cancelButtonProps={{ autoFocus: false, 'aria-label': '取消' }}>
    <RenameForm onSubmit={event => { event.preventDefault(); submit(); }}>
      <label htmlFor={nameId}>标签名称</label>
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
      {error && <ErrorText id={errorId} role="alert">{error}</ErrorText>}
    </RenameForm>
  </CompactModal>;
}
