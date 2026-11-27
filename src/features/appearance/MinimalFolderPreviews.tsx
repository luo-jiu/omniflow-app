import { useState } from 'react';
import styled from 'styled-components';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { textToneStyles } from '@/components/ui/theme-foundation-styles';
import { getMinimalNodeIconSvg } from '@/shared/minimal-node-icons';
import { findBuiltInColorTheme, MINIMAL_FOLDER_STYLE_OPTIONS } from './built-in-themes';
import { resolveColorTheme } from './color-theme';

const folders = [
  ['base', '普通'],
  ['comic', '漫画'],
  ['asmr', 'ASMR'],
  ['video', '视频'],
  ['audio', '音频'],
  ['gallery', '图集'],
] as const;

const modes = [['light', '亮色'], ['dark', '暗色']] as const;

const Preview = styled.details`
  margin-top: 14px;

  summary {
    width: fit-content;
    padding: 6px 0;
    border-radius: var(--app-radius-small);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  summary:focus-visible {
    outline: 2px solid var(--app-focus-border);
    outline-offset: 3px;
  }

  .folder-preview-controls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 12px;
    margin-bottom: 10px;
  }

  p {
    ${textToneStyles('muted')}
    margin: 0;
  }

  .folder-preview-modes {
    --folder-preview-icon-size: 17px;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
    gap: 10px;
  }

  .folder-preview-modes[data-enlarged] {
    --folder-preview-icon-size: 34px;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 470px), 1fr));
  }

  .folder-preview-mode {
    min-width: 0;
    padding: 8px;
    border-radius: var(--app-radius-medium);
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
  }

  caption {
    padding: 2px 4px 5px;
    text-align: left;
    font-size: 13px;
    font-weight: 600;
  }

  th, td {
    padding: 4px;
    white-space: nowrap;
    text-align: center;
  }

  th:first-child { text-align: left; }
  tbody th { font-weight: 400; }

  .folder-preview-pair {
    display: flex;
    justify-content: center;
    gap: 5px;
  }

  img {
    display: block;
    width: var(--folder-preview-icon-size);
    height: var(--folder-preview-icon-size);
    box-sizing: border-box;
    padding: calc(var(--folder-preview-icon-size) / 34);
  }
`;

export default function MinimalFolderPreviews({ colorThemeId }: { colorThemeId: string }) {
  const [enlarged, setEnlarged] = useState(false);
  const theme = findBuiltInColorTheme(colorThemeId);
  return (
    <Preview>
      <summary>对比简约文件夹图标</summary>
      <div className="folder-preview-controls">
        <p>左侧为闭合，右侧为展开。</p>
        <ThemeButton $variant={enlarged ? 'secondary' : 'quiet'} aria-pressed={enlarged} onClick={() => setEnlarged(value => !value)}>
          放大 2×
        </ThemeButton>
      </div>
      <div className="folder-preview-modes" data-enlarged={enlarged ? '' : undefined}>
        {modes.map(([mode, label]) => {
          const { tokens } = resolveColorTheme({ mode, theme });
          const sidebar = tokens['surface.sidebar'];
          const backgroundColor = mode === 'dark'
            ? sidebar
            : `color-mix(in srgb, ${tokens['surface.panel']} 82%, ${sidebar})`;
          return (
            <div key={mode} className="folder-preview-mode" style={{ backgroundColor, color: tokens['text.primary'] }}>
              <table>
                <caption>{label}</caption>
                <thead>
                  <tr>
                    <th scope="col">类型</th>
                    {MINIMAL_FOLDER_STYLE_OPTIONS.map(({ style, label }) => <th key={style} scope="col">{label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {folders.map(([kind, name]) => (
                    <tr key={kind}>
                      <th scope="row">{name}</th>
                      {MINIMAL_FOLDER_STYLE_OPTIONS.map(({ style }) => (
                        <td key={style}>
                          <div className="folder-preview-pair">
                            {[false, true].map(open => (
                              <img
                                key={open ? 'open' : 'closed'}
                                alt={open ? '展开' : '闭合'}
                                loading="lazy"
                                src={`data:image/svg+xml,${encodeURIComponent(getMinimalNodeIconSvg(`folder-${kind}${open ? '-open' : ''}`, mode, style)!)}`}
                              />
                            ))}
                          </div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    </Preview>
  );
}
