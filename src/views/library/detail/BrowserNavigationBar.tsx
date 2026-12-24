import { useI18n } from '@/shared/i18n/react';
import type { ReactNode } from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import BrowserAddressCombobox from '@/features/embedded-browser/components/BrowserAddressCombobox';
import { BrowserNavigationSurface, ContentToolbar } from './layout-styles';
import type { BrowserTab } from './workspace-state';

interface NavigationBarProps {
  tab: BrowserTab | null;
  input: string;
  onInput: (value: string) => void;
  onSubmit: (value: string) => void;
  onReload: () => void;
  onEditingChange?: (editing: boolean) => void;
  children?: ReactNode;
  siteInfo?: ReactNode;
  bookmarkBar?: ReactNode;
}

export default function BrowserNavigationBar({ tab, input, onInput, onSubmit, onReload, onEditingChange, children, siteInfo, bookmarkBar }: NavigationBarProps) {
  const { t } = useI18n();
  return <BrowserAddressCombobox key={tab?.id} kind="toolbar" tabId={tab?.id} currentUrl={tab?.url ?? ''}
    siteInfo={siteInfo} input={input} onInput={onInput} onSubmit={onSubmit} onEditingChange={onEditingChange}
    formClassName="toolbar-browser-form" inputClassName="toolbar-browser-input" placeholder={t('browser.navigation.placeholder')}
    layout={(form, suggestions) => <BrowserNavigationSurface data-shell-part="browser-navigation">
      <ContentToolbar className="browser-url-toolbar" role="toolbar" aria-label={t('browser.navigation.toolbar')}>
        <div className="toolbar-left">
          <button type="button" className="toolbar-action-btn" title={t('browser.navigation.back')} aria-label={t('browser.navigation.back')} disabled={!tab?.canGoBack}
            onClick={() => tab && void window.electronEmbeddedBrowser.goBack(tab.id)}><OutlineIcon name="back" variant="rounded" /></button>
          <button type="button" className="toolbar-action-btn" title={t('browser.navigation.forward')} aria-label={t('browser.navigation.forward')} disabled={!tab?.canGoForward}
            onClick={() => tab && void window.electronEmbeddedBrowser.goForward(tab.id)}><OutlineIcon name="forward" variant="rounded" /></button>
          <button type="button" className="toolbar-action-btn" title={t('browser.navigation.reload')} aria-label={t('browser.navigation.reload')} disabled={!tab}
            onClick={onReload}><OutlineIcon name="refresh" /></button>
        </div>
        <div className="toolbar-spacer">{form}</div>
        {children && <div className="toolbar-right">{children}</div>}
      </ContentToolbar>
      {bookmarkBar}
      {suggestions}
    </BrowserNavigationSurface>} />;
}
