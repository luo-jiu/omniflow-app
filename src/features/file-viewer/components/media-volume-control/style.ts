import styled, { css } from 'styled-components';

const volumeButtonSize = css`
  width: 28px;
  min-width: 28px;
  height: 28px;
  min-height: 28px;
  padding: 0;
`;

export const CompactVolumeControl = styled.div`
  flex: 0 0 28px;
  width: 28px;
  height: 28px;

  .media-volume-trigger {
    ${volumeButtonSize}
    border-radius: var(--app-radius-small);
  }

  .media-volume-popover {
    position: fixed;
    inset: auto;
    /* The native invoker is the anchor, even after the viewer moves to another document. */
    position-anchor: auto;
    right: clamp(6px, anchor(right), calc(100vw - 146px - 6px));
    bottom: calc(anchor(top) + 6px);
    position-try-fallbacks: flip-block;
    margin: 0;
    padding: 6px;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-medium);
    color: var(--app-text);
    background: var(--app-bg-popover);
    box-shadow: var(--app-shadow);
  }
`;

export const MediaVolumeControlWrapper = styled.div`
  width: 132px;
  min-width: 132px;
  height: 28px;
  display: grid;
  grid-template-columns: 28px 66px 30px;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;

  .media-volume-toggle {
    ${volumeButtonSize}
    border-radius: 6px;
  }

  .media-volume-value {
    width: 30px;
    color: var(--semi-color-text-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 10px;
    line-height: 1;
    text-align: right;
    white-space: nowrap;
  }
`;
