/* global BEFORE */
import '@douyinfe/semi-ui/dist/css/semi.min.css';
import DirectorySearchDialog from '@/features/file-explorer/components/directory-tree/modals/DirectorySearchDialog';
import { createRoot } from 'react-dom/client';
import { resolveAppearanceTheme } from '@/features/appearance/appearance-theme';
import { toSemiThemeVariables } from '@/features/appearance/theme-adapters';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import { I18nProvider } from '@/shared/i18n/react';
import Archive from '@/features/archive-viewer/components/asmr-archive-viewer';
import Comic from '@/features/archive-viewer/components/comic-archive-viewer';
import Gallery from '@/features/archive-viewer/components/gallery-archive-viewer';
import Video from '@/features/archive-viewer/components/video-archive-viewer';
import { counts, prepareCovers } from './dependencies';
import { controls } from './fixtures';
import { inspectCard } from './visibility';

const root = document.querySelector('#root');
const app = createRoot(root);
const toolbar = document.querySelector('#toolbar');
const frame = () => new Promise(requestAnimationFrame);
const cards = () => [...document.querySelectorAll('.archive-card,.gallery-album-card')];
const viewport = () => document.querySelector('.table-surface,.gallery-archive-surface');
function render(mode, locale, Viewer = Archive, folder = 1700) {
  const theme = resolveAppearanceTheme({ mode });
  for (const [key, value] of Object.entries({ ...theme.cssVariables, ...toSemiThemeVariables(theme) })) {
    document.documentElement.style.setProperty(key, value);
  }
  app.render(<I18nProvider locale={locale}>
    <LibraryWorkspaceControlsContext.Provider value={{ archiveViewToolbarHost: toolbar }}>
      <Viewer key={folder} accountScope="user:1001" contentRevision={null} folderNodeId={folder}
        fileName={folder === 1700 ? 'Archive' : '漫画合集'} returnTarget={folder === 1700 ? null : window.collection?.returnTarget} libraryId={602}
        fileUrl="fixture://archive" tabId="activity-fixture" />
    </LibraryWorkspaceControlsContext.Provider>
  </I18nProvider>);
}
function inspect() {
  const rows = cards().slice(0, 12);
  const first = rows[0];
  const status = first.querySelector('.card-activity');
  const title = first.querySelector('.card-title,.file-label-card-title');
  const labels = first.querySelector('[data-file-label-dots]');
  const box = node => node.getBoundingClientRect();
  const visible = rows.filter(card => box(card).bottom <= innerHeight);
  return {
    facts: rows.map(card => card.querySelector('.card-facts')?.innerText),
    details: rows.map(card => card.querySelector('.card-detail')?.textContent),
    header: document.querySelector('.archive-position-head')?.textContent,
    titles: [...new Set(visible.map(card => Math.round(box(card.querySelector('.card-title,.file-label-card-title')).y - box(card).y)))],
    visible: visible.length, states: rows.slice(0, 4).map(card => card.querySelector('.card-activity')?.textContent),
    containsLabels: !!labels && box(labels).right <= box(first).right,
    positionBelow: !!status && box(status).top >= box(title).bottom - 1,
    positionCentered: !!status && getComputedStyle(status).justifyContent === 'center',
    width: Math.round(box(first).width),
    tinted: !!first.style.getPropertyValue('--archive-cover-color'),
  };
}
window.measure = async () => {
  await prepareCovers();
  const start = performance.now();
  render('light', 'zh-CN');
  for (;;) {
    await frame();
    const first = cards().slice(0, 12);
    if (first.length === 12 && first.every(card => card.querySelector('.card-cover img')?.naturalWidth)
      && (BEFORE || first[0].querySelector('.card-activity')?.textContent)) break;
    if (performance.now() - start > 5000) throw new Error('Archive did not paint: ' + root.textContent.slice(0, 150));
  }
  return { firstMs: Math.round(performance.now() - start), ...inspect(), requests: counts };
};
window.scrollTest = async () => {
  const intervals = [];
  let previous = await frame();
  for (let i = 0; i < 150; i++) {
    viewport().scrollTop += 74;
    const now = await frame();
    intervals.push(now - previous);
    previous = now;
  }
  const p95 = intervals.sort((a, b) => a - b)[Math.floor(intervals.length * 0.95)];
  return { frames: intervals.length, over33ms: intervals.filter(x => x > 33.4).length,
    p95: Math.round(p95 * 10) / 10, rendered: cards().length, scrollTop: viewport().scrollTop, requests: counts };
};
window.nextGalleryPage = async () => {
  const stage = viewport();
  stage.scrollTop = stage.scrollHeight;
  await new Promise(resolve => setTimeout(resolve, 270));
  const ids = cards().map(row => Number(row.dataset.fileLabelNodeId));
  return { pageRequests: counts.galleryPages, count: ids.length, unique: new Set(ids).size };
};
window.controls = controls;
window.layout = async ({ mode, viewer, locale, theme, minimum }) => {
  if (viewport()) viewport().scrollTop = 0;
  render(theme, locale, { audio: Archive, comic: Comic, chapters: Comic, video: Video, gallery: Gallery }[viewer],
    viewer === 'chapters' ? 18001 : 1700);
  await frame();
  await frame();
  if (viewer !== 'gallery') toolbar.querySelectorAll('button')[mode].click();
  await frame();
  const zoom = key => window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, cancelable: true }));
  zoom('0');
  if (minimum) {
    zoom('-');
    zoom('-');
  }
  await new Promise(resolve => setTimeout(resolve, 190));
  if (!cards().length) throw new Error('Empty ' + viewer + ': ' + root.innerText.slice(0, 140));
  viewport().scrollTop = 0;
  await frame();
  return { ...inspect(), zoom: getComputedStyle(cards()[0]).getPropertyValue('--archive-card-zoom').trim() };
};

window.inspectCards = async (limit = 6) => {
  const scroller = viewport();
  const rows = cards().slice(0, limit);
  const results = [];
  for (const card of rows) {
    const rect = card.getBoundingClientRect();
    if (rect.bottom > scroller.getBoundingClientRect().bottom) {
      card.scrollIntoView({ block: 'center', behavior: 'instant' });
      await new Promise(resolve => setTimeout(resolve, 70));
    }
    results.push(inspectCard(card));
  }
  scroller.scrollTop = 0;
  await frame();
  return results;
};

window.showSearch = async () => {
  app.render(<I18nProvider locale="zh-CN">
    <DirectorySearchDialog libraryId={602} onClose={() => {}} onLocate={id => { window.located = id; }} />
  </I18nProvider>);
  await frame();
  await frame();
};
