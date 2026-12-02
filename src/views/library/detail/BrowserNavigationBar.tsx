import type { ReactNode } from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import { ContentToolbar } from './layout-styles';
import type { BrowserTab } from './workspace-state';

export default function BrowserNavigationBar({ tab, input, onInput, onSubmit, onReload, children }: {
  tab: BrowserTab | null;
  input: string;
  onInput: (value: string) => void;
  onSubmit: (value: string) => void;
  onReload: () => void;
  children?: ReactNode;
}) {
  return <ContentToolbar className="browser-url-toolbar" role="toolbar" aria-label="浏览器工具栏">
    <div className="toolbar-left">
      <button type="button" className="toolbar-action-btn" title="后退" disabled={!tab?.canGoBack}
        onClick={() => tab && void window.electronEmbeddedBrowser.goBack(tab.id)}><OutlineIcon name="back" /></button>
      <button type="button" className="toolbar-action-btn" title="前进" disabled={!tab?.canGoForward}
        onClick={() => tab && void window.electronEmbeddedBrowser.goForward(tab.id)}><OutlineIcon name="forward" /></button>
      <button type="button" className="toolbar-action-btn" title="刷新网页" disabled={!tab}
        onClick={onReload}><OutlineIcon name="refresh" /></button>
    </div>
    <div className="toolbar-spacer">
      <form className="toolbar-browser-form" onSubmit={event => { event.preventDefault(); onSubmit(input); }}>
        <input className="toolbar-browser-input" data-browser-address-field="toolbar" data-browser-address-tab={tab?.id ?? ''} value={input} onChange={event => onInput(event.target.value)}
          placeholder="输入网址后回车" aria-label="网址" spellCheck={false} autoCorrect="off" autoCapitalize="off" />
      </form>
    </div>
    {children && <div className="toolbar-right">{children}</div>}
  </ContentToolbar>;
}
