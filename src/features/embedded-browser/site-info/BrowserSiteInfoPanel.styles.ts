import styled from 'styled-components';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';

export const SiteInfoCard = styled.section`
  position: absolute;
  box-sizing: border-box;
  width: min(320px, calc(100vw - 16px));
  padding: 8px;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--app-border-strong);
  border-radius: var(--app-radius-medium);
  background: var(--app-bg-popover);
  box-shadow: var(--app-shadow);
  color: var(--app-text);
  font-size: 14px;
  &:focus { outline: none; }
  ${workspaceScrollbarStyles}

  header { display: flex; align-items: center; gap: 4px; min-height: 38px; margin-bottom: 3px; }
  h2 { flex: 1; min-width: 0; margin: 0 6px; font-size: 16px; font-weight: 600; overflow-wrap: anywhere; }
  button { font: inherit; cursor: pointer; color: inherit; background: transparent; ${focusVisibleStyles} }
  button:hover { background: var(--app-hover-bg); }
  .site-info-icon { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border-radius: 50%; flex: none; }
  .site-info-row {
    width: 100%; min-height: 38px; border-radius: var(--app-radius-small); padding: 7px 9px;
    display: flex; gap: 12px; align-items: center; text-align: start;
  }
  .site-info-row > span:nth-child(2) { flex: 1; min-width: 0; }
  .site-info-row small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--app-text-secondary); }
  hr { margin: 7px 5px; border: 0; border-top: 1px solid var(--app-border-strong); }
  .site-info-details { padding: 0 6px 5px; }
  p { margin: 7px 0 12px; line-height: 1.5; }
  dl { margin: 0; }
  dt, label { font-size: 12px; color: var(--app-text-secondary); margin-top: 10px; }
  dd { margin: 2px 0 7px; overflow-wrap: anywhere; user-select: text; }
  select { width: 100%; margin: 4px 0; padding: 5px; color: inherit; background: var(--app-bg-elevated); border: 1px solid var(--app-border-strong); border-radius: var(--app-radius-small); ${focusVisibleStyles} }
`;
