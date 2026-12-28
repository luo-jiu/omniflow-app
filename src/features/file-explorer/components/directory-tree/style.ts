import styled, { createGlobalStyle } from 'styled-components';
import { interactiveItemStyles, selectedItemStyles } from '@/components/ui/theme-foundation-styles';
import { FILE_LABEL_SWATCH_SIZE } from '@/shared/file-label-swatch';
import { fileNodeIconStyles } from '../../utils/file-node-icon-styles';

export const DirectoryTreeProperties = createGlobalStyle`
  /* Newly inserted rows use the current animated indentation. */
  @property --tree-indent-step {
    syntax: '<length>';
    inherits: true;
    initial-value: 20px;
  }
  @property --tree-shallow-indent {
    syntax: '<length>';
    inherits: true;
    initial-value: 20px;
  }
  /* Only the scrollbar thumb needs the animation, not every row in the tree. */
  @property --tree-scrollbar-visibility {
    syntax: '<percentage>';
    inherits: false;
    initial-value: 0%;
  }
`;

export const DirectorySidebarWrapper = styled.aside<{ $isDragging?: boolean }>`
  ${fileNodeIconStyles}
  position: relative;
  display: flex;
  flex-direction: row;
  flex-shrink: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 0;
  background: transparent;
  border: none;

  .sidebar-container {
    user-select: none;
    background: transparent;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    padding-top: 3px;
    overflow: hidden;
  }

  .repository-selector {
    padding: 7px 8px;
    border-bottom: 1px solid var(--app-border);
    flex-shrink: 0;
  }

  .tree-container {
    flex: 1;
    min-height: 0;
    container-type: inline-size;
    overflow-y: auto;
    overflow-x: hidden;
    box-sizing: border-box;
    position: relative;
    padding: 0 0 7px 1px;
    overscroll-behavior: contain;
    font-size: 13px;
    /* Reserve the same space with and without overflow. Non-auto values
       make Chromium use the system overlay instead of the fixed thumb. */
    scrollbar-gutter: stable;
    scrollbar-width: auto;
    scrollbar-color: auto;
    transition: --tree-scrollbar-visibility 160ms ease 500ms;
  }

  .tree-container[data-scrolling] {
    --tree-scrollbar-visibility: 100%;
    transition: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .tree-container {
      transition-duration: 0s;
    }
  }

  /* 悬停不改变行底色，按下和键盘焦点沿用共享样式。 */
  .custom-tree .semi-tree-option,
  [data-directory-tree-section] button {
    --app-hover-bg: transparent;
    --app-control-selected-hover-bg: var(--app-control-selected-bg);
  }

  .tree-library-header {
    flex: none;
    margin: 0 5px 2px 1px;
  }

  .tree-trailing-sections {
    display: grid;
    gap: 2px;
    min-width: 0;
  }

  .custom-tree-wrapper[data-expanded='true'] + .tree-trailing-sections {
    padding-top: 6px;
  }

  .tree-container::-webkit-scrollbar {
    width: 6px;
  }

  .tree-container::-webkit-scrollbar-track,
  .tree-container::-webkit-scrollbar-corner {
    background: var(--app-scrollbar-track);
  }

  .tree-container::-webkit-scrollbar-thumb {
    --tree-scrollbar-visibility: inherit;
    --tree-thumb-color: var(--app-scrollbar-thumb);
    background-color: color-mix(in srgb, var(--tree-thumb-color) var(--tree-scrollbar-visibility), transparent);
    /* The inner 2px extend the grab area towards the rows. Keep both caps round. */
    border-left: 2px solid transparent;
    background-clip: padding-box;
    border-radius: 4px 2px 2px 4px / 2px;
  }

  .tree-container::-webkit-scrollbar-thumb:hover {
    --tree-thumb-color: var(--app-scrollbar-thumb-hover);
  }

  .tree-container::-webkit-scrollbar-thumb:active {
    --tree-thumb-color: color-mix(in srgb, var(--app-scrollbar-thumb-hover) 84%, var(--app-text));
  }

  .resize-handle {
    position: absolute;
    top: 0;
    right: 0;
    width: 6px;
    height: 100%;
    cursor: col-resize;
    background: transparent;
    z-index: 12;
  }
  .resize-handle::after {
    content: "";
    position: absolute;
    left: -4px;
    right: -4px;
    top: 0;
    bottom: 0;
    cursor: col-resize;
  }
  .resize-handle:hover {
    background: var(--app-hover-bg);
  }

  .custom-tree-wrapper {
    display: block;
    min-width: 0;
    font-size: 13px;
  }

  /* 全局覆盖 Semi Tree 的字体大小 */
  .custom-tree,
  .custom-tree * {
    font-size: 13px !important;
  }

  .custom-tree {
    --tree-fixed-levels: 2;
    --tree-indent-budget: min(40cqi, max(0px, calc(100cqi - 120px)));
    --tree-flexible-levels: max(1, calc(var(--tree-visible-depth) - var(--tree-fixed-levels)));
    --tree-step-target: clamp(0px, calc((var(--tree-indent-budget) - var(--tree-fixed-levels) * 20px) / var(--tree-flexible-levels)), 20px);
    --tree-indent-step: var(--tree-step-target);
    --tree-shallow-indent: min(20px, calc(var(--tree-indent-budget) / 2));

    .semi-tree-option-list .semi-tree-option {
      box-sizing: border-box;
      min-height: 20px;
      padding: 1px var(--tree-row-padding-end, 3px);
      border-radius: 6px;
      font-size: 13px !important;
      line-height: 17px !important;
      color: var(--app-text);
    }
  }

  .custom-tree-wrapper[data-indent-mode='uniform'] .custom-tree {
    --tree-fixed-levels: 0;
    --tree-shallow-indent: var(--tree-step-target);
  }

  @media (prefers-reduced-motion: no-preference) {
    .custom-tree {
      transition: --tree-indent-step 280ms ease-in-out, --tree-shallow-indent 280ms ease-in-out;
    }
    .is-side-panel-resizing & .custom-tree {
      transition: none;
    }
  }

  /* 压缩 Semi Tree 内部左侧间距 */
  .custom-tree .semi-tree-option-list {
    padding-left: 0 !important;
  }

  .custom-tree .semi-tree-option {
    padding-left: var(--tree-row-padding-start, 2px) !important;
    transition:
      background-color 120ms ease,
      color 120ms ease,
      border-radius 120ms ease;
  }

    .custom-tree .semi-tree-option-list .semi-tree-option {
      ${interactiveItemStyles}
    }

    .custom-tree .semi-tree-option-list .semi-tree-option:has(.tree-node-label[data-tree-selection]) {
      ${selectedItemStyles}
    }

    &[data-directory-selection-active='false'] .custom-tree .semi-tree-option-list .semi-tree-option:has(.tree-node-label[data-tree-selection]) {
      --app-control-selected-bg: var(--app-fill-strong);
      --app-control-selected-active-bg: var(--app-fill-strong);
    }

    /* Semi Tree 的选中行会把外层主文字色继承给 label；选中只改背景，
       普通名称与未选中状态保持同一正文前景，归档名称保留独立语义色。 */
    .custom-tree .semi-tree-option-list .semi-tree-option:has(.tree-node-label[data-tree-selection]) .tree-node-text:not(.tree-node-text-archive) {
      color: var(--app-text) !important;
    }

    .custom-tree .semi-tree-option-list .semi-tree-option:has(.tree-node-label[data-tree-selection]) .tree-node-text-archive {
      color: var(--app-folder-archive-label) !important;
    }

    /* 连续选区只保留整段的外侧圆角。 */
    .semi-tree-option:has(.tree-node-label[data-tree-selection='start']) {
      border-radius: 6px 6px 0 0;
    }

    .semi-tree-option:has(.tree-node-label[data-tree-selection='middle']) {
      border-radius: 0;
    }

    .semi-tree-option:has(.tree-node-label[data-tree-selection='end']) {
      border-radius: 0 0 6px 6px;
    }

    .semi-tree-option-selected,
    .semi-tree-option-selected:hover {
      background: transparent;
      color: inherit;
    }

    .semi-tree-option-label,
    .semi-tree-option-label-text {
      min-width: 0;
      font-size: 13px !important;
    }

    /* Keep room for the toggle, icon, filename and swatches at deep levels. */
    .semi-tree-option-indent {
      max-inline-size: var(--tree-indent-budget);
      overflow: hidden;
    }

    .custom-tree .semi-tree-option-indent-unit {
      width: var(--tree-indent-step);
    }

    .custom-tree .semi-tree-option-indent-unit:nth-child(-n + 2) {
      width: var(--tree-shallow-indent);
    }

    .semi-tree-option-label {
      flex: 1;
    }

    .semi-tree-option-label .semi-icon,
    .semi-tree-option-icon {
      font-size: 14px !important;
      margin-right: 3px;
      color: var(--app-text-muted);
    }

    /* loadData 期间 Semi 会把 expand-icon 整个替换成 spin-icon。
       Semi 默认 expand-icon 用 box-sizing: content-box + 内 svg 14px + 我们的 padding 4px，
       但折叠态的 transform: rotate(270deg) 会让 boundingClientRect 出现亚像素差异，
       展开态 width 又比折叠态少 1px，再加 spin-icon 默认 footprint 不一致，
       三者宽度依次跳变 21 → 22 → 20，标签起点跟着右移再左回造成"加载闪烁"。
       这里把展开、加载和叶节点三种前缀槽都锁成 border-box 22x22，从根上消除宽度跳变。 */
    .semi-tree-option-expand-icon,
    .semi-tree-option-spin-icon,
    .semi-tree-option-empty-icon {
      box-sizing: border-box !important;
      width: 22px !important;
      min-width: 22px !important;
      height: 22px !important;
      padding: 4px !important;
      margin: -4px 0 !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      flex-shrink: 0 !important;
    }

    .semi-tree-option-expand-icon {
      font-size: 13px !important;
      color: var(--app-text-muted);
      cursor: pointer;
      line-height: 0;
      background: transparent !important;
    }

    /* Semi 的默认三角形会在折叠态旋转整个 22px 插槽，视觉上偏重且不易和文字对齐。
       外层槽位保持不动，只旋转 10px 的线性 glyph；1.3px 上移用于校准实际字形的视觉中心。 */
    .tree-expand-icon {
      transform: none !important;
    }

    .tree-expand-icon-glyph {
      display: block;
      width: 10px !important;
      height: 10px !important;
      flex: 0 0 10px;
      color: currentColor;
      transform: translateY(-1.3px) rotate(90deg);
      transform-origin: center;
      transition: transform 180ms ease;
    }

    .semi-tree-option-collapsed .tree-expand-icon-glyph {
      transform: translateY(-1.3px) rotate(0deg);
    }

    .semi-tree-option-expand-icon:hover,
    .semi-tree-option-expand-icon:active {
      color: var(--app-text-muted);
      background: transparent !important;
    }
  }

  .custom-tree .semi-input {
    font-size: 13px;
    line-height: 17px;
  }

  .custom-tree .semi-input-wrapper {
    height: 24px;
    border-radius: 6px;
    background: var(--app-bg-elevated);
    border: 1px solid var(--app-border);
  }

  /* 编辑态行高必须和普通态严格一致（实测普通态 .semi-tree-option-label 自然高 25px，
     来自 Semi draggable Tree 的 .option-label padding 2px + 字体行高）。
     如果让编辑态 label 走自然高度，Input 20px + Semi padding 会撑成 ~28px，反向变高。
     这里直接把编辑态 label 锁成 25px border-box，padding 清零让 Input 自己在 25px 槽位
     里通过 align-items:center 垂直居中，从结构上消除任何上下抽动。 */
  .custom-tree .tree-node-label.editing {
    display: inline-flex;
    align-items: center;
    padding-right: 0;
  }

  /* Chromium otherwise starts a file drag when selecting text in the input. */
  .custom-tree .semi-tree-option:has(.tree-node-rename-input) {
    -webkit-user-drag: none;
  }

  .custom-tree .semi-tree-option-label:has(.tree-node-rename-input),
  .custom-tree .semi-tree-option-label-text:has(.tree-node-rename-input) {
    display: flex;
    align-items: center;
    min-width: 0;
    height: 25px;
    min-height: 25px;
    max-height: 25px;
    box-sizing: border-box;
    padding-top: 0 !important;
    padding-bottom: 0 !important;
  }

  .custom-tree .tree-node-rename-input.semi-input-wrapper {
    min-width: 0;
    height: 20px;
    line-height: 18px !important;
    vertical-align: middle;
    margin-left: -3px;
    border-color: var(--app-focus-border);
    border-radius: 6px;
    background: var(--semi-color-bg-1);
  }

  .custom-tree .tree-node-rename-input .semi-input {
    user-select: text;
    display: block;
    height: 18px;
    line-height: 18px;
    padding-left: 2px;
    padding-top: 0;
    padding-bottom: 0;
  }

  .tree-node-label {
    display: inline-flex;
    align-items: center;
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    gap: 5px;
  }

  .tree-node-label.drag-over {
    background: color-mix(in srgb, var(--app-accent-soft) 75%, transparent);
    outline: 1px dashed var(--app-accent);
    border-radius: 4px;
  }

  .tree-node-text {
    display: flex;
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    font-size: 13px !important;
    line-height: 17px;
  }

  .tree-node-name, .tree-node-suffix {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tree-node-suffix {
    flex: none;
    max-width: max(50%, calc(100% - 3ch));
  }

  .tree-node-playback {
    display: none;
    flex: none;
    height: ${FILE_LABEL_SWATCH_SIZE}px;
    pointer-events: none;

    /* Align the meter's centre with a single label dot when it ends the row. */
    &:last-child {
      translate: calc(50% - ${FILE_LABEL_SWATCH_SIZE / 2}px);
    }
  }

  .tree-node-label-dots {
    margin-inline-start: auto;
  }

  .tree-file-type-icon {
    margin-right: 2px;
  }

  .tree-built-in-type-icon-comic {
    color: #8a4b00;
    background: #ffe9c4;
    border: 1px solid #ffcf8b;
  }

`;

export default DirectorySidebarWrapper;
