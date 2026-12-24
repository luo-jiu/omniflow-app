import React, { useLayoutEffect, useRef } from 'react';
import styled from 'styled-components';
import { useI18n } from '@/shared/i18n/react';
import { focusVisibleStyles, interactiveItemStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import type { WorkspacePaneSide, WorkspaceTabGroup } from './layout';
import { bindWorkspaceSplitResize, SPLIT_GUTTER } from './workspace-split-resize';

export interface WorkspaceSplitCandidate {
  id: string;
  title: string;
  icon?: React.ReactNode;
}

interface Props {
  tab: WorkspaceTabGroup;
  renderPane: (contentId: string, side: WorkspacePaneSide) => React.ReactNode;
  candidates: readonly WorkspaceSplitCandidate[];
  onChoose: (contentId: string) => void;
  onFocus: (side: WorkspacePaneSide) => void;
  onResize: (ratio: number) => void;
  onCancel?: () => void;
  canOpenFromTree?: boolean;
}

const Pane = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  > * { flex: 1 1 auto; min-height: 0; min-width: 0; }
  min-width: 0;
  min-height: 0;
  overflow: hidden;
`;

const Frame = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  position: relative;
  overflow: hidden;

  &[data-split='true'] {
    /* The panes supply their own opaque base. Restore each reader's native surface. */
    --workspace-canvas: initial;
    --workspace-ink: initial;
    --workspace-heading: var(--app-bg);
    --striped-list-surface: var(--app-bg);
    padding: ${SPLIT_GUTTER}px;
    background-color: var(--app-workspace-toolbar-bg);

    > ${Pane} {
      border-radius: var(--app-radius-medium);
      background-color: var(--app-bg);
    }
  }
`;

const Divider = styled.div`
  position: relative;
  z-index: 1;
  cursor: col-resize;
  touch-action: none;
  user-select: none;
  &:before {
    content: '';
    position: absolute;
    inset: 0 -2px;
  }
  &:hover, &:focus-visible, &:active {
    background: linear-gradient(var(--app-accent), var(--app-accent)) center / 1px 100% no-repeat;
  }
  ${focusVisibleStyles}
`;

const Picker = styled.div`
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 16px;
  color: var(--app-text);
  font-size: 13px;
  h2 { margin: 0 0 10px; font-size: 14px; font-weight: 600; }
  p { margin: 4px 0 12px; color: var(--app-text-muted); }
  ${workspaceScrollbarStyles}
`;

const Choice = styled.button`
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--app-radius-small);
  color: inherit;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
  > span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  ${interactiveItemStyles}
`;

const Cancel = styled(Choice)`
  width: auto;
  margin-top: 8px;
  color: var(--app-text-muted);
`;

export function WorkspaceSplitView({ tab, renderPane, candidates, onChoose, onFocus, onResize, onCancel, canOpenFromTree = true }: Props) {
  const { t } = useI18n();
  const frame = useRef<HTMLDivElement>(null);
  const divider = useRef<HTMLDivElement>(null);
  const commitRatio = useRef(onResize);
  useLayoutEffect(() => { commitRatio.current = onResize; }, [onResize]);
  useLayoutEffect(() => {
    const grid = frame.current;
    if (!grid) return;
    if (!tab.split || !divider.current) {
      grid.style.removeProperty('grid-template-columns');
      return;
    }
    return bindWorkspaceSplitResize(grid, divider.current, tab.ratio, ratio => commitRatio.current(ratio));
  }, [tab.id, tab.split, tab.ratio]);
  const pane = (contentId: string, side: WorkspacePaneSide) => (
    <Pane data-workspace-pane={side}
      onPointerDownCapture={() => onFocus(side)}
      onFocusCapture={() => onFocus(side)}>
      {renderPane(contentId, side)}
    </Pane>
  );
  const available = candidates.filter(candidate => candidate.id !== tab.left && candidate.id !== tab.right);
  return (
    <Frame ref={frame} data-split={tab.split}>
      {pane(tab.left, 'left')}
      {tab.split && <>
        <Divider ref={divider} role="separator" tabIndex={0} aria-label={t('shell.workspace.split.resize')}
          aria-orientation="vertical" aria-valuemin={20} aria-valuemax={80} aria-valuenow={tab.ratio}
          onDoubleClick={() => onResize(50)}
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            onResize(tab.ratio + (event.key === 'ArrowLeft' ? -5 : 5));
            event.preventDefault();
            event.stopPropagation();
          }}/>
        {tab.right !== null ? pane(tab.right, 'right') : (
          <Pane data-workspace-pane="right">
            <Picker data-workspace-split-picker>
              <h2>{t('shell.workspace.split.pickRight')}</h2>
              {available.length === 0 && <p>{t(canOpenFromTree ? 'shell.workspace.split.openFromTree' : 'shell.workspace.split.noTabs')}</p>}
              {available.map(candidate => (
                <Choice key={candidate.id} type="button" title={candidate.title} onClick={() => onChoose(candidate.id)}>
                  {candidate.icon}<span>{candidate.title}</span>
                </Choice>
              ))}
              {onCancel && <Cancel type="button" onClick={onCancel}>{t('shell.workspace.split.cancel')}</Cancel>}
            </Picker>
          </Pane>
        )}
      </>}
    </Frame>
  );
}

export default WorkspaceSplitView;
