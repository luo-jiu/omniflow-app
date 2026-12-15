import { useI18n } from '@/shared/i18n/react';
import { memo, useState } from 'react';
import styled from 'styled-components';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { textToneStyles } from '@/components/ui/theme-foundation-styles';
import { getMinimalNodeIconSvg } from '@/shared/minimal-node-icons';
import { findBuiltInColorTheme, MINIMAL_FOLDER_STYLE_OPTIONS } from './built-in-themes';
import { resolveColorTheme } from './color-theme';

const folders = [
  ['base', 'shell.folderPreview.base'],
  ['comic', 'shell.folderPreview.comic'],
  ['asmr', 'shell.folderPreview.asmr'],
  ['video', 'shell.folderPreview.video'],
  ['audio', 'shell.folderPreview.audio'],
  ['gallery', 'shell.folderPreview.gallery'],
] as const;

const modes = [['light', 'shell.appearance.light'], ['dark', 'shell.appearance.dark']] as const;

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
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [enlarged, setEnlarged] = useState(false);
  return (
    <Preview onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>{t('shell.folderPreview.title')}</summary>
      {expanded && (
        <>
          <div className="folder-preview-controls">
            <p>{t('shell.folderPreview.both')}</p>
            <ThemeButton $variant={enlarged ? 'secondary' : 'quiet'} aria-pressed={enlarged} onClick={() => setEnlarged(value => !value)}>
              {t('shell.folderPreview.zoom')}
            </ThemeButton>
          </div>
          <div className="folder-preview-modes" data-enlarged={enlarged ? '' : undefined}>
            <PreviewTables colorThemeId={colorThemeId} />
          </div>
        </>
      )}
    </Preview>
  );
}

const PreviewTables = memo(function PreviewTables({ colorThemeId }: { colorThemeId: string }) {
  const { t } = useI18n();
  const theme = findBuiltInColorTheme(colorThemeId);
  return (
    <>
      {modes.map(([mode, label]) => {
        const { tokens } = resolveColorTheme({ mode, theme });
        const sidebar = tokens['surface.sidebar'];
        const backgroundColor = mode === 'dark'
          ? sidebar
          : `color-mix(in srgb, ${tokens['surface.panel']} 82%, ${sidebar})`;
        return (
          <div key={mode} className="folder-preview-mode" style={{ backgroundColor, color: tokens['text.primary'] }}>
            <table>
              <caption>{t(label)}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('shell.folderPreview.kind')}</th>
                  {MINIMAL_FOLDER_STYLE_OPTIONS.map(({ style, label }) => <th key={style} scope="col">{label}</th>)}
                </tr>
              </thead>
              <tbody>
                {folders.map(([kind, name]) => (
                  <tr key={kind}>
                    <th scope="row">{t(name)}</th>
                    {MINIMAL_FOLDER_STYLE_OPTIONS.map(({ style }) => (
                      <td key={style}>
                        <div className="folder-preview-pair">
                          {[false, true].map(open => (
                            <img
                              key={open ? 'open' : 'closed'}
                              alt={open ? t('shell.folderPreview.open') : t('shell.folderPreview.closed')}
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
    </>
  );
});
