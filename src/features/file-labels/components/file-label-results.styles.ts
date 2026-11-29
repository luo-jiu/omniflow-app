import styled from 'styled-components';
import { stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { focusVisibleStyles, interactiveItemStyles, selectableItemStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';

export const ResultsFrame = styled.section`
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  block-size: 100%;
  container: file-label-results / inline-size;
  color: var(--app-text);
`;

export const ResultsToolbar = styled.header`
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  height: 45px;
  padding: 0 12px 0 8px;
  box-sizing: border-box;
  border-bottom: 1px solid var(--app-border);

  @container file-label-results (width < 350px) {
    height: auto;
    min-height: 45px;
    flex-wrap: wrap;
    padding-block: 6px;
  }
`;

export const ResultsBreadcrumb = styled.nav`
  flex: 1 1 0%;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar { display: none; }

  ol {
    display: flex;
    align-items: center;
    width: max-content;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
    max-inline-size: min(200px, 58cqw);
  }

  .file-label-path-separator {
    margin-inline-start: 2px;
    flex: none;
    color: var(--app-text-muted);
    font-size: 12px;
  }

  button {
    ${interactiveItemStyles}
    display: inline-flex;
    align-items: center;
    min-width: 0;
    height: 28px;
    padding: 0 5px;
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: var(--app-text-secondary);
    font: inherit;
    font-size: 13px;
    cursor: pointer;

    &[data-forward='true'] { color: var(--app-text-muted); }
    &[aria-current='location'], &:hover, &:focus-visible { color: var(--app-text); }
    &[aria-current='location'] { font-weight: 600; cursor: default; }
  }

  .file-label-path-root {
    justify-content: center;
    width: 28px;
    flex: none;
    padding: 0;
  }

  button > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

export const ResultSearch = styled.label`
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 1 168px;
  margin-inline-start: auto;
  min-width: 84px;
  height: 28px;
  padding: 0 6px;
  box-sizing: border-box;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-small);
  background: var(--app-bg-input);

  input {
    width: 100%;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--app-text);
    font: inherit;
    font-size: 12px;
  }

  &:focus-within { border-color: var(--app-focus-border); }

  @container file-label-results (width < 350px) {
    order: 1;
    flex-basis: 100%;
  }
`;

export const ViewModeGroup = styled.div`
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--app-radius-medium);
  background: color-mix(in srgb, var(--app-text) 5%, transparent);

  @container file-label-results (width < 350px) {
    margin-inline-start: auto;
  }
`;

export const IconButton = styled.button`
  ${selectableItemStyles}
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--app-radius-small);
  color: var(--app-text-secondary);
  cursor: pointer;

  &[data-selected='true'] { color: var(--app-accent); }
`;

export const ResultsScroll = styled.div`
  ${workspaceScrollbarStyles}
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 0 8px 8px;
  --file-label-list-columns: minmax(125px, 4fr) 30px minmax(95px, 2.1fr) minmax(58px, .8fr) minmax(100px, 1.4fr);
  @container file-label-results (width < 570px) {
    --file-label-list-columns: minmax(112px, 3fr) 30px minmax(80px, 2fr) minmax(72px, 1fr);
    .file-label-column-date { display: none; }
  }

  @container file-label-results (width < 390px) {
    --file-label-list-columns: minmax(0, 3fr) 30px minmax(65px, 2fr);
    .file-label-column-kind { display: none; }
  }
`;

export const ResultsList = styled.div`
  ${stripedListStyles}
  --striped-list-row-height: 32px;

  &.file-label-results-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, min(100%, calc(var(--file-label-preview-size, 60px) + 36px)));
    justify-content: start;
    align-items: start;
    gap: 7px;
    padding: 10px 3px 3px;
  }
`;

export const ResultColumns = styled.div`
  display: grid;
  grid-template-columns: var(--file-label-list-columns);
  gap: 9px;
  position: sticky;
  z-index: 1;
  top: 0;
  padding: 10px 9px 7px;
  box-sizing: border-box;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
`;

export const ResultRow = styled.div`
  ${stripedListRowStyles}
  ${focusVisibleStyles}
  display: grid;
  grid-template-columns: var(--file-label-list-columns);
  align-items: center;
  gap: 9px;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 0 9px;
  border: 0;
  background: transparent;
  color: var(--app-text);
  font: inherit;
  font-size: 12px;
  text-align: start;
  cursor: default;

  &:hover:not(.is-selected) { background: var(--app-hover-bg); }
  &:focus-visible { scroll-margin-top: 34px; }

  .file-label-cell {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .file-label-secondary { color: var(--app-text-secondary); }

  .file-label-column-dots {
    display: flex;
    align-items: center;
  }

  .file-label-row-name {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
    padding-inline-start: min(calc(var(--result-depth, 0) * 16px), 45%);
  }

  .file-label-disclosure {
    ${focusVisibleStyles}
    display: grid;
    flex: 0 0 22px;
    height: 22px;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--app-text-muted);
  }

  button.file-label-disclosure { cursor: pointer; }
  .file-label-disclosure svg { width: 12px; height: 12px; }
  .file-label-disclosure[data-expanded='true'] svg { transform: rotate(90deg); }

  .file-label-node {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
`;

export const ResultCard = styled.button`
  ${focusVisibleStyles}
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 7px;
  border: 0;
  border-radius: var(--app-radius-medium);
  background: transparent;
  color: var(--app-text);
  font: inherit;
  font-size: 12px;
  text-align: start;
  cursor: pointer;

  .file-label-card-caption {
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
  }

  .file-label-card-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &[data-selected='true'] .file-label-card-title {
    color: var(--app-accent);
  }
`;

export const PreviewSlot = styled.span`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  place-items: center;
  inline-size: min(100%, var(--file-label-preview-size, 60px));
  block-size: var(--file-label-preview-size, 60px);

  .file-label-thumbnail {
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    object-fit: contain;
  }

  .file-label-preview-icon {
    --tree-node-icon-size: 100%;
    display: grid;
    place-items: center;
    inline-size: min(100%, var(--file-label-fallback-size, 34px));
    block-size: var(--file-label-fallback-size, 34px);
  }

  .tree-file-type-icon {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  && .app-outline-icon,
  &&& .app-outline-icon svg {
    width: 100%;
    height: 100%;
  }
`;

export const ResultIconSlot = styled.span`
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  flex: none;

  .tree-file-type-icon { width: 16px; height: 16px; object-fit: contain; }
`;

export const ResultsStatus = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 36px;
  padding: 13px 8px;
  color: var(--app-text-secondary);
  text-align: center;
  font-size: 12px;
  grid-column: 1 / -1;

  &[data-inline='true'] {
    justify-content: flex-start;
    padding: 2px 8px;
    padding-inline-start: calc(35px + min(calc(var(--result-depth, 0) * 16px), 40%));
    min-height: 26px;
  }
`;

export const StatusButton = styled.button`
  ${interactiveItemStyles}
  min-height: 26px;
  padding: 0 9px;
  border: 0;
  border-radius: var(--app-radius-small);
  background: transparent;
  color: var(--app-accent);
  font: inherit;
  cursor: pointer;
`;
