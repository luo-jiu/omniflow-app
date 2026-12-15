import { renderToStaticMarkup } from 'react-dom/server';
import { ServerStyleSheet } from 'styled-components';
import { describe, expect, it, vi } from 'vitest';
import { ViewerInputContext } from '@/contexts/viewer-input.context';
import { CompactSelect, CompactSelectPopupStyle } from './compact-select';

vi.mock('@douyinfe/semi-ui', () => ({
  Select: ({ dropdownClassName }: { dropdownClassName: string }) => <div className={dropdownClassName} />,
}));

describe('CompactSelect popup styles', () => {
  it('shares one set of popup rules across controls, including detached tabs', () => {
    const sheet = new ServerStyleSheet();
    try {
      const html = renderToStaticMarkup(sheet.collectStyles(
        <>
          <CompactSelectPopupStyle />
          <CompactSelect />
          <CompactSelect />
          <ViewerInputContext.Provider value={{ window: { document: {} } as Window, windowId: 'aux', focused: true }}>
            <CompactSelect position="bottomRight" />
          </ViewerInputContext.Provider>
        </>,
      ));
      expect(html.match(/app-compact-select-dropdown/g)).toHaveLength(3);
      expect(html).toContain('compact-select-owner-bottomRight');
      const css = sheet.getStyleTags();
      expect(css.match(/\.app-compact-select-dropdown\.semi-select-option-list-wrapper/g)).toHaveLength(1);
      expect(css).toContain('.compact-select-owner-bottomRight');
    } finally {
      sheet.seal();
    }
  });
});
