import React from 'react';
import { Button, Input, Popover, Tag } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { localizeApiError } from '@/service/request/localize-api-error';
import { useI18n } from '@/shared/i18n/react';
import { queryLibraryTags, type LibraryTagUsage, type TagItem } from '../services/tag.api';
import { useDebouncedTagKeyword, useLibraryTagPage } from '../hooks/useLibraryTagPage';
import { tagDimensionLabel } from '../constants/tag-dimensions';

const Selection = styled.div`
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0;
  .semi-tag { max-width: 100%; }
  .semi-tag-content { overflow: hidden; text-overflow: ellipsis; }
`;
const Panel = styled.div`
  width: min(320px, calc(100vw - 40px)); padding: 10px; font-size: 12px;
  color: var(--app-text); background: var(--app-bg-popover); border-radius: 8px;
  .options { height: 190px; overflow: auto; margin: 8px 0; }
  .option { display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 4px 6px; border-radius: 5px; cursor: pointer; }
  .option:hover { background: var(--app-hover-bg); }
  .option input { flex-shrink: 0; ${focusVisibleStyles} }
  .name { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dimension { color: var(--app-text-secondary); font-size: 11px; }
  .pager { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .empty { padding: 24px 6px; color: var(--app-text-secondary); text-align: center; }
  .error { color: var(--semi-color-danger); }
`;

export interface LibraryTagPickerProps {
  libraryId: number;
  valueIds: number[];
  onChange: (ids: number[]) => void;
  disabled?: boolean;
  placeholder?: string;
  usage?: LibraryTagUsage;
}

function ScopedLibraryTagPicker({ libraryId, valueIds, onChange, disabled = false, placeholder, usage }: LibraryTagPickerProps) {
  const { t } = useI18n();
  const pickerLabel = placeholder ?? t('tags.picker.choose');
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const keyword = useDebouncedTagKeyword(search);
  const page = useLibraryTagPage({ libraryId, keyword, usage, enabled: true, active: open && !disabled });
  const [selectedTags, setSelectedTags] = React.useState<Map<number, TagItem>>(new Map());
  const [selectedFailure, setSelectedFailure] = React.useState<{ cause: unknown } | null>(null);
  const idsKey = [...new Set(valueIds)].sort((a, b) => a - b).join(',');

  React.useEffect(() => {
    let disposed = false;
    const ids = idsKey ? idsKey.split(',').map(Number) : [];
    if (!ids.length) { setSelectedTags(new Map()); setSelectedFailure(null); return; }
    // Explicit selected IDs are bounded independently of the searchable catalog.
    const chunks: number[][] = [];
    for (let index = 0; index < ids.length; index += 100) chunks.push(ids.slice(index, index + 100));
    Promise.all(chunks.map(chunk => queryLibraryTags({ libraryId, ids: chunk, limit: 100, ...(usage ? { usage } : {}) })))
      .then(pages => {
        if (!disposed) {
          setSelectedTags(new Map(pages.flatMap(result => result.entries).map(tag => [tag.id, tag])));
          setSelectedFailure(null);
        }
      })
      .catch((error: unknown) => {
        if (!disposed) setSelectedFailure({ cause: error });
      });
    return () => { disposed = true; };
  }, [libraryId, idsKey, usage]);

  const known = new Map([...selectedTags, ...page.entries.map(tag => [tag.id, tag] as const)]);
  const selected = new Set(valueIds);
  const candidates = page.entries.filter(tag => !tag.deleted && !tag.legacy);
  const toggle = (id: number) => onChange(selected.has(id) ? valueIds.filter(value => value !== id) : [...valueIds, id]);
  const searching = search.trim() !== keyword;

  return (
    <Selection>
      {valueIds.map(id => {
        const tag = known.get(id);
        const name = tag?.name || t('tags.picker.unknown', { id });
        const state = tag?.deleted ? 'tags.state.deleted' : tag?.legacy ? 'tags.state.legacy'
          : tag?.enabled === 0 ? 'tags.state.disabled' : null;
        return <Tag key={id} closable={!disabled} onClose={() => onChange(valueIds.filter(value => value !== id))}
          style={tag ? { backgroundColor: tag.color, color: tag.textColor || '#FFFFFF' } : undefined}>
          {state ? t(state, { name }) : name}
        </Tag>;
      })}
      <Popover trigger="click" position="bottomLeft" visible={open && !disabled}
        onVisibleChange={visible => setOpen(visible)} content={(
          <Panel>
            <Input aria-label={t('tags.picker.search')} placeholder={t('tags.catalog.search')} value={search} onChange={setSearch} showClear />
            <div className="options" aria-busy={page.loading || searching}>
              {page.failure ? <div className="empty error" role="alert">{localizeApiError(page.failure.cause, t, t('tags.catalog.loadFailed'))}
                <Button size="small" onClick={page.reload}>{t('common.retry')}</Button></div>
                : page.loading || searching ? <div className="empty">{t('tags.picker.searching')}</div>
                  : candidates.length === 0 ? <div className="empty">{t('tags.catalog.noMatches')}</div>
                    : candidates.map(tag => (
                      <label className="option" key={tag.id}>
                        <input type="checkbox" checked={selected.has(tag.id)} onChange={() => toggle(tag.id)} />
                        <span className="name" title={tag.name}>{tag.name}</span>
                        <span className="dimension">{tagDimensionLabel(t, tag.dimension)}</span>
                      </label>
                    ))}
            </div>
            <div className="pager">
              <Button size="small" disabled={page.loading || searching || page.pageIndex === 0} onClick={page.previous}>{t('tags.catalog.previous')}</Button>
              <span>{t('tags.catalog.page', { page: page.pageIndex + 1 })}</span>
              <Button size="small" disabled={page.loading || searching || !page.hasMore} onClick={page.next}>{t('tags.catalog.next')}</Button>
            </div>
          </Panel>
        )}>
        <ThemeButton $variant="outline" disabled={disabled} aria-label={pickerLabel}>{pickerLabel}</ThemeButton>
      </Popover>
      {selectedFailure && <span role="alert">{localizeApiError(selectedFailure.cause, t, t('tags.picker.selectedLoadFailed'))}</span>}
    </Selection>
  );
}

export function LibraryTagPicker(props: LibraryTagPickerProps) {
  return <ScopedLibraryTagPicker key={props.libraryId} {...props} />;
}

export default LibraryTagPicker;
