import { useI18n } from '@/shared/i18n/react';
import type { MessageKey, Translate } from '@/shared/i18n';
import React from 'react';
import EmbeddedBrowserCookieSettings from '@/features/embedded-browser/cookies/components/EmbeddedBrowserCookieSettings';
import EmbeddedBrowserPasswordSettings from '@/features/embedded-browser/passwords/components/EmbeddedBrowserPasswordSettings';
import EmbeddedBrowserCaptureRuleSettings from '@/features/embedded-browser/resources/components/EmbeddedBrowserCaptureRuleSettings';
import EmbeddedBrowserExternalToolSettings from '@/features/embedded-browser/external-tools/components/EmbeddedBrowserExternalToolSettings';
import { BrowserSettingsContent } from './layout-styles';

export type BrowserSettingsSection = 'cookies' | 'passwords' | 'capture-rules' | 'external-tools';

type BrowserSettingsWorkspaceProps = {
  section: BrowserSettingsSection | null;
  onSectionChange: (section: BrowserSettingsSection | null) => void;
};

type BrowserSettingsCard = {
  body: MessageKey;
  chip: MessageKey;
  section?: BrowserSettingsSection;
  title: MessageKey;
};

const browserSettingsCards: BrowserSettingsCard[] = [
  {
    chip: 'browser.settings.capture.chip',
    section: 'capture-rules',
    title: 'browser.settings.capture.title',
    body: 'browser.settings.capture.body',
  },
  {
    chip: 'browser.settings.tools.chip',
    section: 'external-tools',
    title: 'browser.settings.tools.title',
    body: 'browser.settings.tools.body',
  },
  {
    chip: 'browser.settings.cookies.chip',
    section: 'cookies',
    title: 'browser.settings.cookies.title',
    body: 'browser.settings.cookies.body',
  },
  {
    chip: 'browser.settings.passwords.chip',
    section: 'passwords',
    title: 'browser.settings.passwords.title',
    body: 'browser.settings.passwords.body',
  },
  {
    chip: 'browser.settings.downloads.chip',
    title: 'browser.settings.downloads.title',
    body: 'browser.settings.downloads.body',
  },
  {
    chip: 'browser.settings.debug.chip',
    title: 'browser.settings.debug.title',
    body: 'browser.settings.debug.body',
  },
];

function renderSettingsCard(
  card: BrowserSettingsCard,
  onSectionChange: BrowserSettingsWorkspaceProps['onSectionChange'],
  t: Translate,
) {
  const interactive = Boolean(card.section);
  const openSection = () => {
    if (card.section) {
      onSectionChange(card.section);
    }
  };

  return (
    <div
      key={card.title}
      className={`browser-settings-card ${interactive ? 'browser-settings-card-clickable' : ''}`}
      onClick={interactive ? openSection : undefined}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={interactive
        ? (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openSection();
            }
          }
        : undefined}
    >
      <span className="browser-settings-chip">{t(card.chip)}</span>
      <div className="browser-settings-card-title">{t(card.title)}</div>
      <div className="browser-settings-card-body">{t(card.body)}</div>
    </div>
  );
}

const BrowserSettingsWorkspace: React.FC<BrowserSettingsWorkspaceProps> = ({
  section,
  onSectionChange,
}) => {
  const { t } = useI18n();
  const handleBack = React.useCallback(() => {
    onSectionChange(null);
  }, [onSectionChange]);

  if (section === 'cookies') {
    return (
      <BrowserSettingsContent>
        <EmbeddedBrowserCookieSettings onBack={handleBack} />
      </BrowserSettingsContent>
    );
  }

  if (section === 'passwords') {
    return (
      <BrowserSettingsContent>
        <EmbeddedBrowserPasswordSettings onBack={handleBack} />
      </BrowserSettingsContent>
    );
  }

  if (section === 'capture-rules') {
    return (
      <BrowserSettingsContent>
        <EmbeddedBrowserCaptureRuleSettings onBack={handleBack} />
      </BrowserSettingsContent>
    );
  }

  if (section === 'external-tools') {
    return (
      <BrowserSettingsContent>
        <EmbeddedBrowserExternalToolSettings onBack={handleBack} />
      </BrowserSettingsContent>
    );
  }

  return (
    <BrowserSettingsContent>
      <div className="browser-settings-hero">
        <span className="browser-settings-eyebrow">{t('browser.settings.eyebrow')}</span>
        <div className="browser-settings-intro">
          <div className="browser-settings-title">{t('browser.settings.heading')}</div>
          <div className="browser-settings-description">
            {t('browser.settings.description')}
          </div>
        </div>
      </div>
      <div className="browser-settings-grid">
        {browserSettingsCards.map((card) => renderSettingsCard(card, onSectionChange, t))}
      </div>
      <div className="browser-settings-footer">
        {t('browser.settings.footer')}
      </div>
    </BrowserSettingsContent>
  );
};

export default BrowserSettingsWorkspace;
