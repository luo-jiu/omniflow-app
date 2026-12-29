import { useI18n } from '@/shared/i18n/react';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import type { MessageKey } from '@/shared/i18n';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import styled from 'styled-components';
import OutlineIcon, { type OutlineIconName } from '@/components/ui/outline-icon';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { focusVisibleStyles, interactiveItemStyles, selectedItemStyles, textToneStyles } from '@/components/ui/theme-foundation-styles';

const categories: { id: string; label: MessageKey; icon: OutlineIconName }[] = [
  { id: 'appearance', label: 'shell.settings.appearance', icon: 'tools' },
  { id: 'general', label: 'shell.settings.general', icon: 'settings' },
  { id: 'personalization', label: 'shell.settings.personalization', icon: 'star' },
  { id: 'files', label: 'shell.settings.files', icon: 'folder' },
  { id: 'browser', label: 'shell.settings.browser', icon: 'browser' },
  { id: 'plugins', label: 'shell.settings.plugins', icon: 'wrench' },
  { id: 'about', label: 'shell.settings.aboutUpdates', icon: 'help' },
];

const Layout = styled.div`
  display: grid;
  grid-template-columns: max(16px, calc((100% - 1024px) / 2)) auto minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  container-type: inline-size;

  .settings-navigation {
    grid-column: 2;
    width: 140px;
    min-width: min-content;
    box-sizing: border-box;
    margin: calc(24px + var(--file-tabs-overlap, 0px)) 0 24px;
    padding-right: 12px;
    border-right: 1px solid var(--app-border);
    overflow: auto;
    ${workspaceScrollbarStyles}
  }

  .settings-category {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 32px;
    margin-bottom: 2px;
    padding: 6px 12px;
    border: 0;
    border-radius: var(--app-radius-medium);
    ${textToneStyles('secondary')}
    background: transparent;
    text-align: left;
    font-size: 14px;
    line-height: 20px;
    cursor: pointer;
    ${interactiveItemStyles}
  }

  .settings-category:not(:disabled):not([aria-disabled='true']):hover { ${textToneStyles('primary')} }
  .settings-category[aria-current='location'] {
    ${selectedItemStyles}
  }

  .settings-content-scroll {
    grid-column: 3;
    min-width: 0;
    overflow: auto;
    /* WorkspaceSurfaces restores this offset when the header inset changes. */
    overflow-anchor: none;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    padding: 24px;
    ${workspaceScrollbarStyles}
    ${focusVisibleStyles}
  }

  .settings-content-inner { min-width: min(320px, 100%); max-width: 860px; }
  [data-settings-section] { padding: 28px 0; border-top: 1px solid var(--app-border); }
  [data-settings-section]:first-child { padding-top: 0; border-top: 0; }
  [data-settings-section]:last-child { padding-bottom: 0; }
  .settings-section-title { margin: 0 0 12px; font-size: 18px; font-weight: 600; line-height: 26px; }

  @container (max-width: 680px) {
    .settings-navigation { margin: calc(20px + var(--file-tabs-overlap, 0px)) 0 20px; }
    .settings-category { padding: 6px 8px; gap: 8px; }
    .settings-content-scroll { padding: 20px 16px 24px; }
    .setting-item { flex-wrap: wrap; gap: 12px; }
    && .setting-control-group, && .app-update-actions { max-width: 100%; flex-wrap: wrap; }
  }
  @container (max-width: 420px) {
    .settings-navigation { width: 42px; padding-right: 8px; }
    .settings-category { justify-content: center; padding-inline: 0; }
    .settings-category > span:last-child { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    .settings-content-scroll { padding-inline: 12px; }
  }
`;

export default function SettingsSections({ children, initialCategory, onCategoryChange }: {
  children: ReactNode;
  initialCategory: string;
  onCategoryChange: (id: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const layoutWindow = useViewerLayoutWindow();
  const offsets = useRef<{ id: string; top: number }[]>([]);
  const currentCategory = useRef(initialCategory);
  const [active, setActive] = useState(initialCategory);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const sections = Array.from(scroll.querySelectorAll<HTMLElement>('[data-settings-section]'));
    let frame: number | null = null;
    const updateActive = () => {
      frame = null;
      if (!offsets.current.length || !scroll.clientHeight) return;
      const top = scroll.scrollTop;
      const atBottom = scroll.scrollHeight > scroll.clientHeight
        && top + scroll.clientHeight >= scroll.scrollHeight - 2;
      const current = atBottom ? offsets.current.at(-1) : [...offsets.current].reverse().find(item => item.top <= top + 16);
      const id = current?.id ?? categories[0].id;
      if (id === currentCategory.current) return;
      currentCategory.current = id;
      setActive(id);
      onCategoryChange(id);
    };
    const scheduleUpdate = () => {
      if (frame === null) frame = layoutWindow.requestAnimationFrame(updateActive);
    };
    const measure = () => {
      if (!scroll.clientHeight || !sections.length) return;
      // Relative positions exclude both the workspace header and responsive padding.
      const firstMeasurement = !offsets.current.length;
      const origin = sections[0].getBoundingClientRect().top;
      offsets.current = sections.map(section => ({
        id: section.dataset.settingsSection!,
        top: section.getBoundingClientRect().top - origin,
      }));
      if (firstMeasurement && !scroll.scrollTop && currentCategory.current !== categories[0].id) {
        scroll.scrollTop = offsets.current.find(item => item.id === currentCategory.current)?.top ?? 0;
      }
      scheduleUpdate();
    };
    // The initial delivery runs after layout, before paint. Avoid forcing layout during mount.
    const observer = new layoutWindow.ResizeObserver(measure);
    observer.observe(scroll);
    sections.forEach(section => observer.observe(section));
    scroll.addEventListener('scroll', scheduleUpdate, { passive: true });
    return () => {
      observer.disconnect();
      scroll.removeEventListener('scroll', scheduleUpdate);
      if (frame !== null) layoutWindow.cancelAnimationFrame(frame);
    };
  }, [layoutWindow, onCategoryChange]);

  const { t } = useI18n();
  return <Layout>
    <nav className="settings-navigation" data-shell-part="settings-nav" aria-label={t('shell.settings.categories')}>
      {categories.map(category => <button
        key={category.id}
        type="button"
        className="settings-category"
        title={t(category.label)}
        aria-current={active === category.id ? 'location' : undefined}
        onClick={() => {
          const top = offsets.current.find(item => item.id === category.id)?.top ?? 0;
          scrollRef.current?.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        }}
      ><OutlineIcon name={category.icon} selected={active === category.id} /><span>{t(category.label)}</span></button>)}
    </nav>
    <div className="settings-content-scroll" data-scroll-under-tabs="" ref={scrollRef} tabIndex={0} role="region" aria-label={t('shell.settings.content')}>
      <div className="settings-content-inner">{children}</div>
    </div>
  </Layout>;
}
