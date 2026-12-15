import React from 'react';
import { useI18n } from '@/shared/i18n/react';
import type { MessageKey } from '@/shared/i18n';
import OutlineIcon from '@/components/ui/outline-icon';
import BrowserPerformanceSettings from '@/features/embedded-browser/components/BrowserPerformanceSettings';
import EmbeddedBrowserCookieSettings from '@/features/embedded-browser/cookies/components/EmbeddedBrowserCookieSettings';
import EmbeddedBrowserPasswordSettings from '@/features/embedded-browser/passwords/components/EmbeddedBrowserPasswordSettings';
import EmbeddedBrowserCaptureRuleSettings from '@/features/embedded-browser/resources/components/EmbeddedBrowserCaptureRuleSettings';
import CaptureTempFileSettings from '@/features/embedded-browser/resources/components/CaptureTempFileSettings';
import EmbeddedBrowserExternalToolSettings from '@/features/embedded-browser/external-tools/components/EmbeddedBrowserExternalToolSettings';
import { BrowserSettingsContent } from './layout-styles';

const panels = {
  performance: BrowserPerformanceSettings,
  'capture-rules': EmbeddedBrowserCaptureRuleSettings,
  'capture-temp-files': CaptureTempFileSettings,
  'external-tools': EmbeddedBrowserExternalToolSettings,
  cookies: EmbeddedBrowserCookieSettings,
  passwords: EmbeddedBrowserPasswordSettings,
};

export type BrowserSettingsSection = keyof typeof panels;

type BrowserSettingsWorkspaceProps = {
  section: BrowserSettingsSection | null;
  cookieUrl?: string;
  onSectionChange: (section: BrowserSettingsSection | null) => void;
};

const groups: {
  title: MessageKey;
  items: { section: BrowserSettingsSection; icon: React.ReactElement; title: MessageKey; description: MessageKey }[];
}[] = [
  {
    title: 'browser.settings.resourcesGroup',
    items: [
      { section: 'performance', icon: <OutlineIcon name="tools" inheritColor />, title: 'browser-settings.performance.title', description: 'browser-settings.performance.description' },
      { section: 'capture-rules', icon: <OutlineIcon name="activity" inheritColor />, title: 'browser-settings.capture.title', description: 'browser.settings.capture.body' },
      { section: 'capture-temp-files', icon: <OutlineIcon name="database" inheritColor />, title: 'browser-settings.tempFiles.title', description: 'browser-settings.tempFiles.description' },
      { section: 'external-tools', icon: <OutlineIcon name="download" variant="rounded" inheritColor />, title: 'browser-settings.external.title', description: 'browser.settings.tools.body' },
    ],
  },
  {
    title: 'browser.settings.privacyGroup',
    items: [
      { section: 'cookies', icon: <OutlineIcon name="cookie" inheritColor />, title: 'browser-settings.cookies.title', description: 'browser.settings.cookies.body' },
      { section: 'passwords', icon: <OutlineIcon name="key" inheritColor />, title: 'browser-settings.passwords.title', description: 'browser.settings.passwords.body' },
    ],
  },
];

export default function BrowserSettingsWorkspace({ section, onSectionChange, cookieUrl }: BrowserSettingsWorkspaceProps) {
  const { t } = useI18n();
  const previousSection = React.useRef(section);
  const page = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    if (previousSection.current !== section) {
      const selector = section ? 'button' : `[data-section="${previousSection.current}"]`;
      page.current?.querySelector<HTMLButtonElement>(selector)?.focus();
    }
    previousSection.current = section;
  }, [section]);
  const handleBack = React.useCallback(() => onSectionChange(null), [onSectionChange]);
  const Panel = section && panels[section];

  return (
    <BrowserSettingsContent key={section ?? 'home'}>
      {Panel ? (
        <div ref={page} className="browser-settings-panel">{section === 'cookies'
          ? <EmbeddedBrowserCookieSettings key={cookieUrl ?? ''} onBack={handleBack} siteUrl={cookieUrl} />
          : <Panel onBack={handleBack} />}</div>
      ) : (
        <div ref={page} className="browser-settings-home">
          <h1 className="browser-settings-title">{t('browser.settings.heading')}</h1>
          {groups.map(group => (
            <section className="browser-settings-group" key={group.title}>
              <h2>{t(group.title)}</h2>
              <div className="browser-settings-list">
                {group.items.map(item => (
                  <button key={item.section} type="button" className="browser-settings-card"
                    data-section={item.section} onClick={() => onSectionChange(item.section)}>
                    <span className="browser-settings-glyph">{item.icon}</span>
                    <span className="browser-settings-copy">
                      <span className="browser-settings-card-title">{t(item.title)}</span>
                      <span className="browser-settings-card-body">{t(item.description)}</span>
                    </span>
                    <OutlineIcon name="chevron-right" />
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </BrowserSettingsContent>
  );
}
