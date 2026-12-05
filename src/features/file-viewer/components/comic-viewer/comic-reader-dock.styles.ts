import styled from 'styled-components';
import { WorkspaceViewModeGroup } from '@/components/ui/workspace-view-mode-controls';

export const ComicDockControls = styled.div`
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  .comic-dock-anchor { position: relative; }
  .comic-dock-anchor, > button { z-index: 2; }
  .comic-page-counter { height: 62px; padding: 5px 0; }
`;

export const ComicScrollProgressRing = styled.svg`
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
  z-index: 0;
  cursor: pointer;
  outline: none;
  &:focus-visible { filter: drop-shadow(0 0 2px var(--app-accent)); }
  .comic-scroll-progress-track, .comic-scroll-progress-fill { fill: none; stroke-width: 4; vector-effect: non-scaling-stroke; }
  .comic-scroll-progress-track { stroke: var(--app-border-strong); }
  .comic-scroll-progress-fill { stroke: var(--app-accent); stroke-linecap: round; }
`;

export const ComicDockPanel = styled(WorkspaceViewModeGroup)`
  position: absolute;
  right: calc(100% + 16px);
  top: 50%;
  transform: translateY(-50%);
  width: max-content;
  max-width: calc(100cqw - 84px);
  box-shadow: inset 0 0 0 1px var(--app-border), var(--app-shadow);
  animation: comic-dock-reveal 140ms ease-out;

  &::after {
    content: '';
    position: absolute;
    right: -5px;
    top: calc(50% - 5px);
    width: 8px;
    height: 8px;
    background: inherit;
    border-top: 1px solid var(--app-border);
    border-right: 1px solid var(--app-border);
    transform: rotate(45deg);
  }
  @keyframes comic-dock-reveal {
    from { opacity: 0; transform: translate(6px, -50%); }
    to { opacity: 1; transform: translate(0, -50%); }
  }
  @media (prefers-reduced-motion: reduce) { animation: none; }
`;
