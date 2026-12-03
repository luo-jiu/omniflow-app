import React from 'react';
import styled from 'styled-components';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, ColorPicker, Input, InputNumber, Switch, TextArea, Toast } from '@douyinfe/semi-ui';
import { IconChevronLeft, IconDelete, IconEdit } from '@douyinfe/semi-icons';
import OpaquePageContainer from '@/components/OpaquePageContainer';
import { CompactModal } from '@/components/ui/compact-modal';
import { CompactSelect } from '@/components/ui/compact-select';
import { useWorkspaceModalHost } from '@/components/ui/use-workspace-modal-host';
import { ThemeButton, ThemeSurface, ThemeText } from '@/components/ui/theme-foundation';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { fetchRepositories, type Library } from '@/features/file-explorer/services/file.api';
import { createLibraryTag, deleteLibraryTag, updateLibraryTag, type LibraryTagPayload, type TagItem } from '@/features/tag-management/services/tag.api';
import { useDebouncedTagKeyword, useLibraryTagPage } from '@/features/tag-management/hooks/useLibraryTagPage';
import { tagDimensionLabel, tagDimensionOptions } from '@/features/tag-management/constants/tag-dimensions';
import {
  TAG_COLOR_TONE_OPTIONS, DEFAULT_TAG_COLOR_TONE, getTagPrimaryColorPresets,
  normalizeTagColorTone, TAG_TEXT_COLOR_PRESETS, type TagColorTone,
} from '@/features/tag-management/constants/tag-color-presets';

import { localizeApiError } from '@/service/request/localize-api-error';
import { getNumberFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';

const HEX_COLOR = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const COLOR_TONE_KEY = 'tag-management:primary-color-tone:v1';
const DEFAULT_FORM: LibraryTagPayload = { name: '', dimension: 'custom', color: '#4F8CFF', textColor: '', description: '', sortOrder: 0, enabled: 1 };

const Wrapper = styled.div<{ $embedded: boolean }>`
  display: flex; flex-direction: column; gap: 12px; height: 100%; min-height: 0;
  padding: ${({ $embedded }) => $embedded ? '0' : '28px 32px 24px'};
  color: var(--app-text); font-size: 12px; -webkit-app-region: no-drag;
  .heading { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
  h1 { margin: 0; font-size: 22px; line-height: 1.3; }
  .library-row { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
  .library-select { max-width: 240px; }
  .back { width: 28px; height: 28px; padding: 0; }
  .empty { display: grid; place-content: center; flex: 1; color: var(--app-text-secondary); }
  [role=alert] { color: var(--app-danger-text); }
`;
const Catalog = styled(ThemeSurface)`
  display: flex; flex-direction: column; flex: 1; min-height: 0;
  border: 1px solid var(--app-border); border-radius: 8px; overflow: hidden;
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px; border-bottom: 1px solid var(--app-border); }
  .search { flex: 1; min-width: 160px; max-width: 360px; }
  .category { max-width: 150px; }
  .table-scroll { flex: 1; min-height: 180px; overflow: auto; }
  table { width: 100%; min-width: 610px; border-collapse: collapse; table-layout: fixed; }
  th { text-align: left; color: var(--app-text-secondary); font-weight: 500; background: var(--app-bg-raised); }
  th, td { height: 42px; padding: 7px 10px; border-bottom: 1px solid var(--app-border); vertical-align: middle; }
  td .truncate { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .label { display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 3px 9px; border-radius: 999px; vertical-align: middle; }
  .actions { display: flex; gap: 4px; }
  .actions button { min-width: 28px; padding: 3px; }
  .state { display: flex; align-items: center; justify-content: center; gap: 8px; height: 160px; color: var(--app-text-secondary); }
  .pager { flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-top: 1px solid var(--app-border); }
  .pager-actions { display: flex; align-items: center; gap: 8px; }
`;
const Editor = styled.div`
  display: grid; gap: 12px; font-size: 12px; border: 0; margin: 0; padding: 0; min-width: 0;
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .field { display: grid; gap: 6px; min-width: 0; }
  .field-label { color: var(--app-text-secondary); }
  .color-card { display: grid; gap: 9px; padding: 10px; border: 1px solid var(--app-border); border-radius: 8px; background: var(--app-bg-raised); align-content: start; }
  .color-row { display: grid; grid-template-columns: minmax(0,1fr) 28px; align-items: center; gap: 8px; }
  .color-picker { width: 28px !important; height: 28px !important; border-radius: 6px; overflow: hidden; border: 1px solid var(--app-border); }
  .palette { display: flex; flex-wrap: wrap; gap: 7px; }
  .swatch { width: 22px; height: 22px; padding: 0; border-radius: 999px; border: 1px solid var(--app-border); cursor: pointer; ${focusVisibleStyles} }
  .swatch[aria-pressed=true] { box-shadow: 0 0 0 2px var(--app-focus-border); }
  .tone { display: flex; align-items: center; gap: 8px; padding-top: 8px; border-top: 1px solid var(--app-border); }
  .preview { display: inline-block; padding: 4px 10px; border-radius: 999px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .enabled { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  @media (max-width: 620px) { .grid { grid-template-columns: 1fr; } }
`;
const AccessibleLabel = styled.span`
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
`;

function storedTone(): TagColorTone {
  try { return normalizeTagColorTone(window.localStorage.getItem(COLOR_TONE_KEY)); }
  catch { return DEFAULT_TAG_COLOR_TONE; }
}
function safeColor(value: string | null | undefined, fallback: string): string {
  return value && HEX_COLOR.test(value.trim()) ? value.trim().toUpperCase() : fallback;
}
function normalizeForm(form: LibraryTagPayload): LibraryTagPayload {
  return { ...form, name: form.name.trim(), dimension: form.dimension?.trim().toLowerCase() || 'custom',
    color: form.color.trim().toUpperCase(), textColor: form.textColor?.trim().toUpperCase() || '',
    description: form.description?.trim() || '', sortOrder: form.sortOrder ?? 0, enabled: form.enabled ?? 1 };
}

function LibraryTagCatalog({ libraryId }: { libraryId: number }) {
  const { locale, t } = useI18n();
  const number = getNumberFormatter(locale);
  const dimensionOptions = tagDimensionOptions(t);
  const categoryFilterLabel = React.useId();
  const categoryEditorLabel = React.useId();
  const [search, setSearch] = React.useState('');
  const keyword = useDebouncedTagKeyword(search);
  const [dimension, setDimension] = React.useState('');
  const page = useLibraryTagPage({ libraryId, keyword, dimension });
  const [editor, setEditor] = React.useState<{ id?: number; form: LibraryTagPayload; baseline?: LibraryTagPayload } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const editorHost = useWorkspaceModalHost(Boolean(editor), () => { if (!saving) setEditor(null); }, !saving);
  const [deleteTarget, setDeleteTarget] = React.useState<TagItem | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [pending, setPending] = React.useState<Set<number>>(new Set());
  const [tone, setTone] = React.useState(storedTone);
  const active = React.useRef(true);
  React.useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const form = editor?.form || DEFAULT_FORM;
  const searching = search.trim() !== keyword;
  const formDimension = form.dimension || 'custom';
  const formDimensionOptions = dimensionOptions.some(option => option.value === formDimension)
    ? dimensionOptions : [...dimensionOptions, { value: formDimension, label: formDimension }];
  const edit = (patch: Partial<LibraryTagPayload>) => setEditor(value => value ? { ...value, form: { ...value.form, ...patch } } : value);
  const changeTone = (value: TagColorTone) => {
    setTone(value);
    try { window.localStorage.setItem(COLOR_TONE_KEY, value); } catch { /* Editor preference is optional. */ }
  };
  const save = async () => {
    if (!editor || saving) return;
    if (!form.name.trim()) { Toast.warning(t('tags.editor.nameRequired')); return; }
    if (Array.from(form.description || '').length > 255) { Toast.warning(t('tags.editor.descriptionLimit', { limit: 255 })); return; }
    if (!HEX_COLOR.test(form.color.trim()) || (form.textColor && !HEX_COLOR.test(form.textColor.trim()))) {
      Toast.warning(t('tags.editor.colorFormat')); return;
    }
    setSaving(true);
    const payload = normalizeForm(form);
    try {
      if (editor.id && editor.baseline) {
        const baseline = normalizeForm(editor.baseline);
        const patch = Object.fromEntries(Object.entries(payload).filter(([key, value]) => value !== baseline[key as keyof LibraryTagPayload]));
        if (Object.keys(patch).length) await updateLibraryTag(libraryId, editor.id, patch);
      }
      else await createLibraryTag(libraryId, payload);
      if (active.current) { setEditor(null); page.reload(); Toast.success(t(editor.id ? 'tags.editor.saved' : 'tags.editor.created')); }
    } catch (error) { if (active.current) Toast.error(localizeApiError(error, t, t('tags.editor.saveFailed'))); }
    finally { if (active.current) setSaving(false); }
  };
  const toggleEnabled = async (tag: TagItem, checked: boolean) => {
    if (pending.has(tag.id) || tag.legacy || tag.deleted) return;
    setPending(value => new Set(value).add(tag.id));
    try {
      await updateLibraryTag(libraryId, tag.id, { enabled: checked ? 1 : 0 });
      if (active.current) page.reload();
    } catch (error) { if (active.current) Toast.error(localizeApiError(error, t, t('tags.catalog.updateFailed'))); }
    finally { if (active.current) setPending(value => { const next = new Set(value); next.delete(tag.id); return next; }); }
  };
  const openEdit = (tag: TagItem) => {
    if (tag.legacy || tag.deleted) return;
    const baseline = normalizeForm({ name: tag.name, dimension: tag.dimension, color: tag.color,
      textColor: tag.textColor, description: tag.description, sortOrder: tag.sortOrder, enabled: tag.enabled });
    setEditor({ id: tag.id, form: { ...baseline }, baseline });
  };
  const openDelete = (tag: TagItem) => {
    if (!tag.legacy && !tag.deleted) setDeleteTarget(tag);
  };
  const remove = async () => {
    if (!deleteTarget || deleting || deleteTarget.legacy || deleteTarget.deleted) return;
    setDeleting(true);
    try {
      await deleteLibraryTag(libraryId, deleteTarget.id);
      if (active.current) page.reload();
    } catch (error) {
      if (active.current) Toast.error(localizeApiError(error, t, t('tags.delete.failed')));
    } finally {
      if (active.current) {
        setDeleteTarget(null);
        setDeleting(false);
      }
    }
  };

  return <>
    <Catalog $surface="panel">
      <div className="toolbar">
        <Input className="search" aria-label={t('tags.catalog.search')} placeholder={t('tags.catalog.search')} value={search} onChange={setSearch} showClear />
        <AccessibleLabel id={categoryFilterLabel}>{t('tags.catalog.filter')}</AccessibleLabel>
        <CompactSelect className="category" aria-labelledby={categoryFilterLabel} inputProps={{ 'aria-labelledby': categoryFilterLabel }}
          value={dimension || undefined} placeholder={t('tags.catalog.allCategories')} showClear filter allowCreate
          optionList={dimensionOptions} onChange={value => setDimension(value ? String(value) : '')} />
        <ThemeButton $variant="outline" onClick={() => setEditor({ form: { ...DEFAULT_FORM, dimension: dimension || 'custom' } })}>{t('tags.catalog.create')}</ThemeButton>
        <ThemeButton $variant="quiet" disabled={page.loading} onClick={page.reload}>{t('tags.catalog.refresh')}</ThemeButton>
      </div>
      <div className="table-scroll" aria-busy={page.loading || searching}>
        <table>
          <thead><tr><th style={{ width: '24%' }}>{t('tags.catalog.name')}</th><th style={{ width: '16%' }}>{t('tags.catalog.category')}</th><th>{t('tags.catalog.description')}</th><th style={{ width: 56 }}>{t('tags.catalog.sort')}</th><th style={{ width: 60 }}>{t('tags.catalog.enabled')}</th><th style={{ width: 78 }}>{t('tags.catalog.actions')}</th></tr></thead>
          <tbody>{!searching && page.entries.map(tag => <tr key={tag.id}>
            <td><span className="label" title={tag.name} style={{ backgroundColor: tag.color, color: tag.textColor || '#FFFFFF' }}>{tag.legacy ? t('tags.state.legacy', { name: tag.name }) : tag.name}</span></td>
            <td><span className="truncate" title={tagDimensionLabel(t, tag.dimension)}>{tagDimensionLabel(t, tag.dimension)}</span></td>
            <td><span className="truncate" title={tag.description || ''}>{tag.description || '—'}</span></td>
            <td>{number.format(tag.sortOrder)}</td>
            <td><Switch aria-label={t('tags.catalog.enableTag', { name: tag.name })} size="small" checked={tag.enabled === 1} loading={pending.has(tag.id)} disabled={pending.has(tag.id) || tag.legacy || tag.deleted} onChange={checked => void toggleEnabled(tag, checked)} /></td>
            <td><div className="actions">
              <ThemeButton $variant="quiet" aria-label={t('tags.catalog.editTag', { name: tag.name })} disabled={pending.has(tag.id) || tag.legacy || tag.deleted} onClick={() => openEdit(tag)}><IconEdit /></ThemeButton>
              <ThemeButton $variant="quiet" aria-label={t('tags.catalog.deleteTag', { name: tag.name })} disabled={pending.has(tag.id) || tag.legacy || tag.deleted} onClick={() => openDelete(tag)}><IconDelete /></ThemeButton>
            </div></td>
          </tr>)}</tbody>
        </table>
        {page.failure ? <div className="state" role="alert">{localizeApiError(page.failure.cause, t, t('tags.catalog.loadFailed'))}
          <Button size="small" onClick={page.reload}>{t('common.retry')}</Button></div>
          : !page.loading && !searching && !page.entries.length
            ? <div className="state">{t(keyword || dimension ? 'tags.catalog.noMatches' : 'tags.catalog.empty')}</div> : null}
      </div>
      <div className="pager">
        <ThemeText $tone="secondary">{t('tags.catalog.count', { count: page.entries.length })}</ThemeText>
        <div className="pager-actions">
          <ThemeButton $variant="quiet" disabled={page.loading || searching || page.pageIndex === 0} onClick={page.previous}>{t('tags.catalog.previous')}</ThemeButton>
          <span>{t('tags.catalog.page', { page: page.pageIndex + 1 })}</span>
          <ThemeButton $variant="quiet" disabled={page.loading || searching || !page.hasMore} onClick={page.next}>{t('tags.catalog.next')}</ThemeButton>
        </div>
      </div>
    </Catalog>
    <CompactModal {...editorHost} width={560} title={t(editor?.id ? 'tags.editor.title' : 'tags.catalog.create')} visible={Boolean(editor)}
      onOk={() => void save()} confirmLoading={saving}
      okText={t(editor?.id ? 'tags.editor.save' : 'tags.editor.create')} cancelText={t('common.cancel')} maskClosable={!saving}>
      <Editor as="fieldset" disabled={saving}>
        <div className="grid">
          <label className="field"><span className="field-label">{t('tags.editor.name')}</span><Input aria-label={t('tags.editor.name')} value={form.name} maxLength={64} onChange={name => edit({ name })} placeholder={t('tags.editor.nameExample')} /></label>
          <div className="field"><span className="field-label" id={categoryEditorLabel}>{t('tags.editor.category')}</span>
            <CompactSelect aria-labelledby={categoryEditorLabel} inputProps={{ 'aria-labelledby': categoryEditorLabel }} value={formDimension} filter allowCreate showClear disabled={saving}
            optionList={formDimensionOptions}
            onChange={value => edit({ dimension: value ? String(value) : 'custom' })} placeholder={t('tags.editor.categoryPlaceholder')} /></div>
        </div>
        <div className="grid">
          {(['color', 'textColor'] as const).map(field => {
            const primary = field === 'color';
            const presets = primary ? getTagPrimaryColorPresets(tone) : TAG_TEXT_COLOR_PRESETS;
            const value = form[field] || '';
            const fallback = primary ? '#4F8CFF' : '#FFFFFF';
            return <section className="color-card" key={field}>
              <span>{t(primary ? 'tags.editor.primaryColor' : 'tags.editor.textColor')}</span>
              <div className="color-row">
                <Input aria-label={t(primary ? 'tags.editor.primaryColorInput' : 'tags.editor.textColorInput')} value={value} maxLength={9} placeholder={primary ? fallback : t('tags.editor.defaultTextColor')} onChange={color => edit({ [field]: color })} />
                <ColorPicker usePopover popoverProps={{ trigger: 'click', getPopupContainer: editorHost.getPopupContainer }} alpha value={ColorPicker.colorStringToValue(safeColor(value, fallback))}
                  onChange={color => edit({ [field]: color.hex.toUpperCase() })} width={320} height={200}>
                  <button type="button" className="color-picker" style={{ backgroundColor: safeColor(value, fallback) }}
                    aria-label={t(primary ? 'tags.editor.pickPrimaryColor' : 'tags.editor.pickTextColor')} />
                </ColorPicker>
              </div>
              <div className="palette">{presets.map(color => <button type="button" key={color} className="swatch"
                aria-label={t('tags.editor.swatch', { type: t(primary ? 'tags.editor.primaryColor' : 'tags.editor.textColor'), color })} aria-pressed={value.toUpperCase() === color.toUpperCase()}
                style={{ backgroundColor: color }} onClick={() => edit({ [field]: color })} />)}</div>
              {primary && <div className="tone"><ThemeText $tone="secondary">{t('tags.editor.tone')}</ThemeText>{TAG_COLOR_TONE_OPTIONS.map(option => <button type="button" key={option.value}
                className="swatch" style={{ backgroundColor: option.color }} aria-label={t('tags.editor.toneOption', { tone: Number(option.value) })} aria-pressed={tone === option.value} onClick={() => changeTone(option.value)} />)}</div>}
            </section>;
          })}
        </div>
        <div><span className="preview" style={{ backgroundColor: safeColor(form.color, '#4F8CFF'), color: safeColor(form.textColor, '#FFFFFF') }}>{form.name.trim() || t('tags.editor.preview')}</span></div>
        <label className="field"><span className="field-label">{t('tags.editor.description')}</span><TextArea aria-label={t('tags.editor.descriptionInput')} value={form.description || ''} maxLength={255} getValueLength={value => Array.from(value).length} rows={2} onChange={description => edit({ description: Array.from(description).slice(0, 255).join('') })} /></label>
        <div className="grid">
          <label className="field"><span className="field-label">{t('tags.catalog.sort')}</span><InputNumber aria-label={t('tags.editor.sortInput')} value={form.sortOrder} min={-99999} max={99999} precision={0} onNumberChange={value => edit({ sortOrder: Number(value) || 0 })} /></label>
          <label className="enabled">{t('tags.catalog.enabled')}<Switch aria-label={t('tags.catalog.enabled')} checked={form.enabled !== 0} onChange={checked => edit({ enabled: checked ? 1 : 0 })} /></label>
        </div>
      </Editor>
    </CompactModal>
    <CompactModal title={t('tags.delete.title')} visible={Boolean(deleteTarget)}
      onCancel={() => { if (!deleting) setDeleteTarget(null); }} onOk={() => void remove()} confirmLoading={deleting}
      okText={t('tags.delete.button')} cancelText={t('common.cancel')} okType="danger" closeOnEsc={!deleting} maskClosable={!deleting}>
      {deleteTarget && t('tags.delete.confirm', { name: deleteTarget.name })}
    </CompactModal>
  </>;
}

type TagManagementProps = { embedded?: boolean; onBack?: () => void };
export default function TagManagement({ embedded = false, onBack }: TagManagementProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const libraryLabel = React.useId();
  const params = useParams();
  const routeLibraryId = Number(params.id);
  const initialLibraryId = Number.isSafeInteger(routeLibraryId) && routeLibraryId > 0 ? routeLibraryId : undefined;
  const [libraryId, setLibraryId] = React.useState<number | undefined>(initialLibraryId);
  const [libraries, setLibraries] = React.useState<Library[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [failure, setFailure] = React.useState<{ cause: unknown } | null>(null);
  const [moreLibraries, setMoreLibraries] = React.useState(false);
  const libraryRequest = React.useRef(0);
  React.useEffect(() => setLibraryId(initialLibraryId), [initialLibraryId]);
  React.useEffect(() => {
    const sequence = ++libraryRequest.current;
    fetchRepositories(undefined, 50).then(items => {
      if (sequence !== libraryRequest.current) return;
      setLibraries(items); setMoreLibraries(items.length === 50);
    }).catch((reason: unknown) => { if (sequence === libraryRequest.current) setFailure({ cause: reason }); })
      .finally(() => { if (sequence === libraryRequest.current) setLoading(false); });
    return () => { libraryRequest.current += 1; };
  }, []);
  const loadMoreLibraries = async () => {
    if (loading) return;
    const sequence = ++libraryRequest.current;
    setLoading(true); setFailure(null);
    try {
      const items = await fetchRepositories(libraries[libraries.length - 1]?.id, 50);
      if (sequence !== libraryRequest.current) return;
      setLibraries(existing => [...new Map([...existing, ...items].map(library => [library.id, library])).values()]);
      setMoreLibraries(items.length === 50);
    } catch (reason) { if (sequence === libraryRequest.current) setFailure({ cause: reason }); }
    finally { if (sequence === libraryRequest.current) setLoading(false); }
  };
  const libraryOptions = libraries.map(library => ({ value: library.id, label: library.name }));
  if (libraryId && !libraryOptions.some(option => option.value === libraryId)) {
    libraryOptions.unshift({ value: libraryId, label: t('tags.library.current', { id: libraryId }) });
  }
  const content = <Wrapper $embedded={embedded}>
    <div className="heading"><ThemeButton className="back" $variant="quiet" aria-label={t('tags.library.back')} onClick={() => onBack ? onBack() : navigate('/settings')}><IconChevronLeft /></ThemeButton><h1>{t('shell.settings.tagManagement')}</h1></div>
    <div className="library-row">
      <AccessibleLabel id={libraryLabel}>{t('tags.library.choose')}</AccessibleLabel>
      <CompactSelect className="library-select" aria-labelledby={libraryLabel} inputProps={{ 'aria-labelledby': libraryLabel }} value={libraryId}
        loading={loading} placeholder={t('tags.library.choose')} filter
        optionList={libraryOptions} onChange={value => setLibraryId(Number(value) || undefined)} />
      {(moreLibraries || failure) && <ThemeButton $variant="quiet" disabled={loading} onClick={() => void loadMoreLibraries()}>{t(failure ? 'common.retry' : 'tags.library.more')}</ThemeButton>}
      <ThemeText $tone="secondary">{t('tags.library.scope')}</ThemeText>
    </div>
    {failure && <div role="alert">{localizeApiError(failure.cause, t, t('tags.library.loadFailed'))}</div>}
    {libraryId ? <LibraryTagCatalog key={libraryId} libraryId={libraryId} /> : <div className="empty">{t('tags.library.empty')}</div>}
  </Wrapper>;
  return embedded ? content : <OpaquePageContainer>{content}</OpaquePageContainer>;
}
