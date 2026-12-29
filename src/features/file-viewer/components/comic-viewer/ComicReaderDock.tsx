import { useEffect, useId, useRef, useState } from 'react';
import FloatingViewerDock, { FloatingViewerDockButton } from '@/components/ui/floating-viewer-dock';
import OutlineIcon from '@/components/ui/outline-icon';
import { WorkspaceViewModeButton } from '@/components/ui/workspace-view-mode-controls';
import { useI18n } from '@/shared/i18n/react';
import ViewerOptionsButton from '../ViewerOptionsButton';
import type { ComicReaderLayoutMode, ComicScrollColumnMode } from './comic-viewer-session';
import { ComicDockControls, ComicDockPanel } from './comic-reader-dock.styles';
import ComicScrollProgress from './ComicScrollProgress';

type Panel = 'reading' | 'pages';

export default function ComicReaderDock({ bookmark, active, title, page, total, progress, animateProgress = false, layoutMode, columns, onProgressChange, onBackToTop, onResetView, onLayoutChange, onColumnsChange }: {
  bookmark?: React.ReactNode;
  active: boolean;
  title: string;
  page: number;
  total: number;
  progress: number;
  animateProgress?: boolean;
  layoutMode: ComicReaderLayoutMode;
  columns: ComicScrollColumnMode;
  onProgressChange: (progress: number) => void;
  onBackToTop: () => void;
  onResetView?: () => void;
  onLayoutChange: (mode: ComicReaderLayoutMode) => void;
  onColumnsChange: (columns: ComicScrollColumnMode) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState<Panel | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggers = useRef<Partial<Record<Panel, HTMLButtonElement>>>({});
  const id = useId();
  const current = Math.min(Math.max(page, 1), Math.max(total, 1));
  const backToTopLabel = t('viewer.comic.backToTop');
  const readingModeLabel = t('viewer.comic.readingMode');
  const pageLayoutLabel = t('viewer.comic.pageLayout');
  const scrollMode = t('viewer.comic.scroll');
  const flipMode = t('viewer.comic.flip');
  const singlePage = t('viewer.comic.singlePage');
  const doublePage = t('viewer.comic.doublePage');
  const scrollModeLabel = t('viewer.comic.readingModeOption', { mode: scrollMode });
  const flipModeLabel = t('viewer.comic.readingModeOption', { mode: flipMode });

  useEffect(() => { if (!active) setOpen(null); }, [active]);
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    (panel?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? panel?.querySelector<HTMLElement>('input, button'))?.focus({ preventScroll: true });
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(null);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  const close = () => {
    if (open) triggers.current[open]?.focus({ preventScroll: true });
    setOpen(null);
  };
  const triggerProps = (panel: Panel) => ({
    ref: (node: HTMLButtonElement | null) => { if (node) triggers.current[panel] = node; },
    'aria-expanded': open === panel,
    'aria-controls': open === panel ? `${id}-${panel}` : undefined,
    onClick: () => setOpen(previous => previous === panel ? null : panel),
  });

  return <FloatingViewerDock label={t('viewer.kind.comic')} title={title} icon="book" placement="right" hideIdentity
    decoration={<ComicScrollProgress progress={progress} animate={animateProgress} onChange={onProgressChange} />}>
    <ComicDockControls ref={rootRef}
      onKeyDown={event => {
        // Keep range arrows and button Space activation away from reader shortcuts.
        event.stopPropagation();
        if (event.key === 'Escape') { event.preventDefault(); close(); }
      }}
      onKeyUp={event => event.stopPropagation()}
      onBlurCapture={event => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(null);
      }}>
      <div className="comic-dock-anchor">
        <FloatingViewerDockButton className="comic-page-counter" title={t('viewer.comic.currentPage')} aria-label={t('viewer.comic.currentPagePosition', { current, total })}>
          <span aria-hidden="true">{current}</span>
          <span className="comic-page-divider" aria-hidden="true" />
          <span aria-hidden="true">{total}</span>
        </FloatingViewerDockButton>
      </div>
      {bookmark}
      <FloatingViewerDockButton title={backToTopLabel} aria-label={backToTopLabel} onClick={() => { setOpen(null); onBackToTop(); }}>
        <OutlineIcon name="back-to-top" />
      </FloatingViewerDockButton>
      <div className="comic-dock-anchor">
        <FloatingViewerDockButton {...triggerProps('reading')} title={readingModeLabel} aria-label={t('viewer.comic.readingModeCurrent', { mode: layoutMode === 'flip' ? flipMode : scrollMode })}>
          <OutlineIcon name={layoutMode === 'flip' ? 'book' : 'scroll-pages'} />
        </FloatingViewerDockButton>
        {open === 'reading' && <ComicDockPanel ref={panelRef} id={`${id}-reading`} role="group" aria-label={readingModeLabel}>
          <WorkspaceViewModeButton title={scrollModeLabel} aria-label={scrollModeLabel} aria-pressed={layoutMode === 'scroll'}
            onClick={() => { if (layoutMode !== 'scroll') onLayoutChange('scroll'); close(); }}>
            <OutlineIcon name="scroll-pages" selected={layoutMode === 'scroll'} />
          </WorkspaceViewModeButton>
          <WorkspaceViewModeButton title={flipModeLabel} aria-label={flipModeLabel} aria-pressed={layoutMode === 'flip'}
            onClick={() => { if (layoutMode !== 'flip') onLayoutChange('flip'); close(); }}>
            <OutlineIcon name="book" selected={layoutMode === 'flip'} />
          </WorkspaceViewModeButton>
        </ComicDockPanel>}
      </div>
      <div className="comic-dock-anchor">
        <FloatingViewerDockButton {...triggerProps('pages')} title={pageLayoutLabel} aria-label={t('viewer.comic.pageLayoutCurrent', { layout: columns === 2 ? doublePage : singlePage })}>
          <OutlineIcon name={columns === 2 ? 'double-page' : 'single-page'} />
        </FloatingViewerDockButton>
        {open === 'pages' && <ComicDockPanel ref={panelRef} id={`${id}-pages`} role="group" aria-label={pageLayoutLabel}>
          <WorkspaceViewModeButton title={singlePage} aria-label={singlePage} aria-pressed={columns === 1}
            onClick={() => { if (columns !== 1) onColumnsChange(1); close(); }}>
            <OutlineIcon name="single-page" selected={columns === 1} />
          </WorkspaceViewModeButton>
          <WorkspaceViewModeButton title={doublePage} aria-label={doublePage} aria-pressed={columns === 2}
            onClick={() => { if (columns !== 2) onColumnsChange(2); close(); }}>
            <OutlineIcon name="double-page" selected={columns === 2} />
          </WorkspaceViewModeButton>
        </ComicDockPanel>}
      </div>
      {onResetView && (
        <FloatingViewerDockButton title={t('viewer.image.reset')} aria-label={t('viewer.image.reset')}
          onClick={() => { setOpen(null); onResetView(); }}>
          <OutlineIcon name="reset-view" variant="rounded" inheritColor />
        </FloatingViewerDockButton>
      )}
      <ViewerOptionsButton />
    </ComicDockControls>
  </FloatingViewerDock>;
}
