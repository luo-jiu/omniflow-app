import { memo, useLayoutEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { fileTabEditorSurface, fileTabSurface } from '@/components/ui/file-tab-surface';
import OutlineIcon from '@/components/ui/outline-icon';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { WORKSPACE_HEADER_HEIGHT, WORKSPACE_TOOLBAR_HEIGHT, workspaceHeaderFade } from '@/components/ui/workspace-scroll-fade';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { getDirectoryBuiltInIcon, getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { fileNodeIconStyles } from '@/features/file-explorer/utils/file-node-icon-styles';
import { useI18n } from '@/shared/i18n/react';

const Scene = styled.div`
  --file-tabs-bg: var(--app-bg);
  &[data-page='notes'] { ${fileTabEditorSurface} }
  position: relative;
  isolation: isolate;
  height: 156px;
  overflow: hidden;
  border-radius: var(--app-radius-medium);
  background: var(--file-tabs-bg);
  box-shadow: 0 0 0 1px var(--app-border);
  margin: 6px 1px;

  .sample-content {
    height: 100%;
    box-sizing: border-box;
    overflow: auto;
    padding: ${WORKSPACE_HEADER_HEIGHT + 10}px 12px 12px;
    scroll-padding-top: ${WORKSPACE_HEADER_HEIGHT}px;
    ${workspaceScrollbarStyles}
    ${focusVisibleStyles}
  }
  .sample-head {
    position: absolute;
    inset: 0 0 auto;
    height: ${WORKSPACE_HEADER_HEIGHT}px;
    background: ${workspaceHeaderFade(WORKSPACE_HEADER_HEIGHT)};
    pointer-events: none;
  }
  .sample-tools, .sample-tabs { display: flex; align-items: center; }
  .sample-tools { gap: 15px; height: ${WORKSPACE_TOOLBAR_HEIGHT}px; padding: 0 14px; }
  .sample-tools > :last-child { margin-left: auto; }
  .sample-tabs { gap: 4px; padding: 3px; }
  .sample-covers { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .sample-cover {
    position: relative;
    height: 142px;
    overflow: hidden;
    border-radius: var(--app-radius-small);
  }
  .sample-cover svg { display: block; width: 100%; height: 100%; }
  /* Simulated cover art keeps its own palette in both themes. */
  .sample-cover span {
    position: absolute;
    inset: auto 0 0;
    padding: 22px 8px 6px;
    color: white;
    background: linear-gradient(transparent, rgb(0 0 0 / 55%));
  }
  .sample-notes { color: var(--app-editor-text, var(--app-text)); font-size: 14px; line-height: 1.8; }
  .sample-notes p { margin: 0 0 12px; }
  @container appearance-settings (max-width: 450px) {
    .sample-covers { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
`;

const SampleTab = styled.button<{ $active: boolean }>`
  ${fileNodeIconStyles}
  ${fileTabSurface}
  ${focusVisibleStyles}
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border: none;
  font-size: 12px;
  cursor: pointer;
  .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .close-slot { width: 20px; display: grid; place-items: center; color: var(--app-text-muted); }
  &[aria-pressed='false'] .close-slot { visibility: hidden; }
`;

// Local illustrations keep the sample independent of library access and network state.
const scenes = [
  ['shell.tabSample.sunrise', '#ca7b79', '#ffca77', '#ac6070', '#603658', '#352948'],
  ['shell.tabSample.hills', '#7599b0', '#fee7ae', '#749991', '#315567', '#173045'],
  ['shell.tabSample.bay', '#946481', '#ffb494', '#b05756', '#963669', '#4b294c'],
  ['shell.tabSample.forest', '#85959d', '#bedbc9', '#458b7d', '#285767', '#213740'],
  ['shell.tabSample.night', '#576699', '#eca38a', '#656899', '#384576', '#1f2e58'],
  ['shell.tabSample.autumn', '#b46543', '#ffda92', '#a97354', '#653934', '#3d2932'],
] as const;

function GallerySample() {
  const { t } = useI18n();
  return <div className="sample-covers">
    {scenes.map(([name, top, bottom, far, middle, near], index) => (
      <div key={name} className="sample-cover" style={{ background: `linear-gradient(${top}, ${bottom})` }}>
        <svg viewBox="0 0 240 156" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <circle cx={62 + index % 3 * 58} cy="46" r="32" fill="#fff0ba" />
          <g transform={index % 2 ? 'translate(240 0) scale(-1 1)' : undefined}>
            <path d="M0 68 29 84 54 79 78 86 103 74 124 73 153 47 175 56 186 53 218 66 240 49V156H0Z" fill={far} />
            <path d="M0 109 35 94 61 101 77 86 90 90 112 83 149 99 184 91 204 97 240 81V156H0Z" fill={middle} />
            <path d="M0 115 41 123 62 116 92 121 114 107 122 111 162 91 190 102 212 101 240 114V156H0Z" fill={near} />
          </g>
        </svg>
        <span>{t(name)}</span>
      </div>
    ))}
  </div>;
}

export default memo(function FileTabPreview() {
  const { t } = useI18n();
  const [page, setPage] = useState<'gallery' | 'notes'>('gallery');
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Start partially scrolled so the slider has a visible backdrop immediately.
    if (scroll.current) scroll.current.scrollTop = WORKSPACE_HEADER_HEIGHT + 8;
  }, [page]);
  const gallery = page === 'gallery';
  return (
    <Scene data-page={page} role="group" aria-label={t('shell.appearance.tabPreview')}>
      <div className="sample-content" ref={scroll}>
        {gallery ? <GallerySample /> : (
          <div className="sample-notes">
            <p>{t('shell.tabSample.morning')}</p>
            <p>{t('shell.tabSample.trail')}</p>
            <strong>{t('shell.tabSample.hills')}</strong>
            <p>{t('shell.tabSample.afternoon')}</p>
            <strong>{t('shell.tabSample.bay')}</strong>
            <p>{t('shell.tabSample.evening')}</p>
          </div>
        )}
      </div>
      <div className="sample-head">
        <div className="sample-tools" aria-hidden="true">
          <OutlineIcon name="agent" /><OutlineIcon name="folder" selected /><OutlineIcon name="tools" />
          <OutlineIcon name="browser" /><OutlineIcon name="refresh" />
        </div>
        <div className="sample-tabs">
          <SampleTab type="button" $active={gallery} aria-pressed={gallery} onClick={() => setPage('gallery')}>
            <span aria-hidden="true">{getDirectoryBuiltInIcon('GALLERY', 1)}</span>
            <span className="title">{t('shell.folderPreview.gallery')}</span>
            <span className="close-slot" aria-hidden="true"><OutlineIcon name="close" variant="rounded" inheritColor /></span>
          </SampleTab>
          <SampleTab type="button" $active={!gallery} aria-pressed={!gallery} onClick={() => setPage('notes')}>
            <span aria-hidden="true">{getFileNodeIcon('md')}</span>
            <span className="title">{t('shell.tabSample.notes')}</span>
            <span className="close-slot" aria-hidden="true"><OutlineIcon name="close" variant="rounded" inheritColor /></span>
          </SampleTab>
        </div>
      </div>
    </Scene>
  );
});
