import { useEffect, useState } from 'react';
import styled from 'styled-components';
import { ThemeButton, ThemeInput } from '@/components/ui/theme-foundation';
import { viewerScrollUnderTabs } from '@/components/ui/workspace-scroll-fade';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { useI18n } from '@/shared/i18n/react';
import { LOCAL_TEXT_PAGE_BYTES, readLocalTextPage } from '../../services/local-preview';
import { CsvViewModes } from '../CsvViewModes';

const Pages = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  color: var(--app-text);

  pre {
    flex: 1;
    overflow: auto;
    margin: 0;
    padding: 16px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
    font: 14px/1.65 'JetBrains Mono', monospace;
    ${workspaceScrollbarStyles}
    ${viewerScrollUnderTabs(16)}
  }

  form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    border-top: 1px solid var(--app-border);
    padding: 8px 14px;
    font-size: 12px;
  }

  span { margin-inline-end: auto; }
  input { width: 10ch; font-variant-numeric: tabular-nums; }
`;

export function LocalTextPages({ url, size }: { url: string; size: number }) {
  const { t } = useI18n();
  const total = Math.ceil(size / LOCAL_TEXT_PAGE_BYTES);
  const [page, setPage] = useState(1);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setText(null);
    void readLocalTextPage(url, size, page - 1, controller.signal).then(value => {
      if (!controller.signal.aborted) setText(value);
    }, () => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [url, size, page]);

  return <Pages data-text-viewer data-scroll-under-tabs="viewer">
    <pre key={page} tabIndex={0} aria-busy={!failed && text === null}>
      {failed ? <span role="alert">{t('viewer.text.loadFailed')}</span> : text}
    </pre>
    <form onSubmit={event => {
      event.preventDefault();
      const input = event.currentTarget.elements.namedItem('page') as HTMLInputElement;
      setPage(input.valueAsNumber);
    }}>
      <CsvViewModes />
      <span role="status">{t('viewer.text.localPages', { page, total })}</span>
      <ThemeButton disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('viewer.text.previousPage')}</ThemeButton>
      <ThemeButton disabled={page >= total} onClick={() => setPage(page + 1)}>{t('viewer.text.nextPage')}</ThemeButton>
      <ThemeInput key={page} name="page" type="number" min={1} max={total} required defaultValue={page}
        aria-label={t('viewer.text.pageNumber')} />
      <ThemeButton type="submit">{t('viewer.text.jump')}</ThemeButton>
    </form>
  </Pages>;
}
