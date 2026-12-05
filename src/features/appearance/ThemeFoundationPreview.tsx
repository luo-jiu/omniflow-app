import { useI18n } from '@/shared/i18n/react';
import type { MessageKey, MessageValues } from '@/shared/i18n';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { Button, Checkbox, Switch } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import { CompactSelect } from '@/components/ui/compact-select';
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control';
import { ResourceLabel } from '@/components/business/resource-label';
import ContextMenu from '@/components/ui/context-menu';
import {
  ThemeButton, ThemeInput, ThemeSelectableButton, ThemeSurface, ThemeText,
} from '@/components/ui/theme-foundation';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import folderIcon from '@/assets/icons/material/folder-base.svg';
import galleryIcon from '@/assets/icons/material/folder-gallery.svg';
import { AppearanceControlContext, AppearanceViewContext } from './appearance.context';
import { BUILT_IN_COLOR_THEMES } from './built-in-themes';
import ThemedDirectoryIcon from './ThemedDirectoryIcon';
import type { ThemeOperationToken, ThemeSelection } from './theme-state';

const Page = styled(ThemeSurface)<{ $embedded: boolean }>`
  width: 100%; min-width: 0; flex: 1; height: 100%; min-height: 0; overflow: auto;
  padding: ${({ $embedded }) => $embedded ? '16px' : '38px 28px 28px'};
  container: theme-preview / inline-size;
  font-size: 13px; line-height: 1.5;
  ${workspaceScrollbarStyles}
  h1, h2, h3, p { margin: 0; }
  h1 { font-size: 22px; line-height: 1.35; font-weight: 600; }
  h2 { font-size: 14px; line-height: 1.5; font-weight: 600; }
  h3 { font-size: 13px; line-height: 1.5; font-weight: 600; }
  @media (max-width: 760px) {
    padding: ${({ $embedded }) => $embedded ? '16px' : '38px 16px 20px'};
  }
`;
const Content = styled.div`max-width: 1160px; margin: 0 auto; display: grid; gap: 18px;`;
const Header = styled.header`
  display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 14px;
  > div { min-width: 0; }
  p { margin-top: 6px; max-width: 680px; }
`;
const Row = styled.div`display: flex; align-items: center; flex-wrap: wrap; gap: 8px;`;
const Toolbar = styled(ThemeSurface)`
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap;
  gap: 12px; padding: 12px 14px; border: 1px solid var(--app-border); border-radius: var(--app-radius-medium);
`;
const ControlGroup = styled.div`
  display: flex; align-items: center; flex-wrap: wrap; gap: 5px;
  > span:first-child { margin-right: 6px; font-size: 12px; }
`;
const Grid = styled.div`
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px;
  @container theme-preview (max-width: 820px) { grid-template-columns: minmax(0, 1fr); }
`;
const Section = styled(ThemeSurface)`
  min-width: 0; padding: 16px; border: 1px solid var(--app-border); border-radius: var(--app-radius-medium);
  > p { margin: 5px 0 14px; }
`;
const SurfaceGrid = styled.div`
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;
  @container theme-preview (max-width: 440px) { grid-template-columns: minmax(0, 1fr); }
`;
const SurfaceSample = styled(ThemeSurface)`
  min-height: 70px; padding: 12px; border: 1px solid var(--app-border); border-radius: var(--app-radius-small);
  display: grid; gap: 4px; align-content: center;
`;
const TextSamples = styled.div`
  display: grid; gap: 8px; padding-top: 14px; margin-top: 14px; border-top: 1px solid var(--app-border);
`;
const DirectoryList = styled(ThemeSurface)`
  padding: 6px; border: 1px solid var(--app-border); border-radius: var(--app-radius-small);
`;
const DirectoryRow = styled(ThemeSelectableButton)`
  width: 100%; display: flex; align-items: center; justify-content: flex-start; gap: 8px;
  padding: 8px; min-height: 36px; text-align: left;
  .directory-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .directory-detail { margin-left: auto; flex: none; font-size: 11px; }
`;
const SelectionSummary = styled(ThemeSurface)`
  margin-top: 12px; padding: 12px; border-radius: var(--app-radius-small);
  display: grid; gap: 5px;
`;
const Field = styled.label`
  display: grid; gap: 6px; min-width: 0;
  > span { font-size: 12px; }
`;
const FormGrid = styled.div`
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px;
  @container theme-preview (max-width: 440px) { grid-template-columns: minmax(0, 1fr); }
`;
const ErrorText = styled.p`color: var(--app-danger-text); font-size: 12px;`;
const StatusLine = styled.div<{ $tone: 'success' | 'warning' | 'danger' | 'info' }>`
  color: ${({ $tone }) => `var(--app-${$tone}-text)`};
  background: ${({ $tone }) => `var(--app-${$tone}-bg)`};
  border-left: 2px solid ${({ $tone }) => `var(--app-${$tone}-border)`};
  padding: 8px 10px; border-radius: var(--app-radius-small); font-size: 12px;
`;
const Stack = styled.div`display: grid; gap: 10px;`;
const Footer = styled.footer`font-size: 12px; display: grid; gap: 4px;`;

const directories = [
  { id: 'notes', name: 'shell.themePreview.notes', detail: 'shell.themePreview.folder', icon: folderIcon, assetName: 'folder-base', archived: false },
  { id: 'gallery', name: 'shell.themePreview.travel', detail: 'shell.themePreview.gallery', icon: galleryIcon, assetName: 'folder-gallery', archived: false },
  { id: 'archive', name: 'shell.themePreview.archive', detail: 'shell.themePreview.archived', icon: galleryIcon, assetName: 'folder-gallery', archived: true },
  { id: 'long', name: 'shell.themePreview.long', detail: 'shell.themePreview.folder', icon: folderIcon, assetName: 'folder-base', archived: false },
] as const;
const surfaces = [
  { surface: 'app', title: 'shell.themePreview.surfaceApp', description: 'shell.themePreview.surfaceAppHelp' },
  { surface: 'panel', title: 'shell.themePreview.surfacePanel', description: 'shell.themePreview.surfacePanelHelp' },
  { surface: 'elevated', title: 'shell.themePreview.surfaceElevated', description: 'shell.themePreview.surfaceElevatedHelp' },
  { surface: 'raised', title: 'shell.themePreview.surfaceRaised', description: 'shell.themePreview.surfaceRaisedHelp' },
  { surface: 'input', title: 'shell.themePreview.surfaceInput', description: 'shell.themePreview.surfaceInputHelp' },
  { surface: 'popover', title: 'shell.themePreview.surfacePopover', description: 'shell.themePreview.surfacePopoverHelp' },
] as const;
const modes = [{ mode: 'light', label: 'shell.themePreview.day' }, { mode: 'dark', label: 'shell.themePreview.night' }, { mode: 'system', label: 'shell.themePreview.system' }] as const;

interface ThemeFoundationPreviewProps {
  embedded?: boolean;
  onBack?: () => void;
}

/** Reusable preview. The application ThemeProvider remains the sole theme owner. */
export default function ThemeFoundationPreview({ embedded = false, onBack }: ThemeFoundationPreviewProps) {
  const { t } = useI18n();
  const controls = useContext(AppearanceControlContext);
  const view = useContext(AppearanceViewContext);
  const activePreview = useRef<ThemeOperationToken | null>(null);
  const cancel = controls?.cancel;
  const id = useId();
  const [error, setError] = useState(false);
  const [selectedDirectory, setSelectedDirectory] = useState<string>('archive');
  const [titleDraft, setName] = useState<string | null>(null);
  const name = titleDraft ?? t('shell.themePreview.sampleTitle');
  const [fieldError, setFieldError] = useState(true);
  const [checked, setChecked] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [density, setDensity] = useState('compact');
  const [action, setAction] = useState<{ key: MessageKey; values?: MessageValues }>({ key: 'shell.themePreview.noAction' });

  useEffect(() => () => {
    if (activePreview.current) cancel?.(activePreview.current);
    activePreview.current = null;
  }, [cancel]);

  if (!controls || !view) return null;
  const selected = directories.find(directory => directory.id === selectedDirectory)!;
  const preview = (patch: Partial<Pick<ThemeSelection, 'colorThemeId' | 'mode'>>) => {
    try {
      activePreview.current = controls.preview({
        ...controls.selection,
        ...patch,
      });
      setError(false);
    } catch {
      setError(true);
    }
  };
  const restore = () => {
    if (activePreview.current) controls.cancel(activePreview.current);
    activePreview.current = null;
    setError(false);
  };
  return <Page as="main" $surface="app" $embedded={embedded} aria-label={t('shell.themePreview.title')}>
    <Content>
      {onBack && <Row><ThemeButton $variant="quiet" onClick={onBack}>{t('shell.themePreview.back')}</ThemeButton></Row>}
      <Header>
        <div>
          <ThemeText as="h1" $tone="primary">{t('shell.themePreview.title')}</ThemeText>
          <ThemeText as="p" $tone="secondary">{t('shell.themePreview.intro')}</ThemeText>
        </div>
        <ThemeButton onClick={restore} disabled={!activePreview.current || controls.phase !== 'preview'}>{t('shell.themePreview.restore')}</ThemeButton>
      </Header>
      <Toolbar $surface="panel" aria-label={t('shell.themePreview.toolbar')}>
        <ControlGroup>
          <ThemeText $tone="secondary">{t('shell.themePreview.palette')}</ThemeText>
          <SegmentedControl role="group" aria-label={t('shell.themePreview.previewPalette')}>
            {BUILT_IN_COLOR_THEMES.map(theme => <TextSegmentButton key={theme.id}
              aria-pressed={controls.selection.colorThemeId === theme.id}
              onClick={() => preview({ colorThemeId: theme.id })}>{t(theme.nameKey)}</TextSegmentButton>)}
          </SegmentedControl>
        </ControlGroup>
        <ControlGroup>
          <ThemeText $tone="secondary">{t('shell.themePreview.mode')}</ThemeText>
          <SegmentedControl role="group" aria-label={t('shell.themePreview.previewMode')}>
            {modes.map(({ mode, label }) => <TextSegmentButton key={mode} aria-pressed={controls.selection.mode === mode}
              onClick={() => preview({ mode })}>{t(label)}</TextSegmentButton>)}
          </SegmentedControl>
        </ControlGroup>
      </Toolbar>
      {error && <ErrorText role="alert">{t('shell.themePreview.error')}</ErrorText>}
      <Grid>
        <Section as="section" $surface="panel" aria-labelledby={`${id}-surfaces`}>
          <ThemeText as="h2" id={`${id}-surfaces`}>{t('shell.themePreview.surfaces')}</ThemeText>
          <ThemeText as="p" $tone="secondary">{t('shell.themePreview.surfacesHelp')}</ThemeText>
          <SurfaceGrid>
            {surfaces.map(({ surface, title, description }) => <SurfaceSample key={surface} $surface={surface}>
              <ThemeText as="h3">{t(title)}</ThemeText>
              <ThemeText $tone="secondary">{t(description)}</ThemeText>
            </SurfaceSample>)}
          </SurfaceGrid>
          <TextSamples>
            <ThemeText $tone="primary">{t('shell.themePreview.primaryText')}</ThemeText>
            <ThemeText $tone="secondary">{t('shell.themePreview.secondaryText')}</ThemeText>
            <ThemeText $tone="muted">{t('shell.themePreview.mutedText')}</ThemeText>
            <ThemeText $tone="disabled">{t('shell.themePreview.disabledText')}</ThemeText>
            <ThemeText $tone="accent">{t('shell.themePreview.accentText')}</ThemeText>
          </TextSamples>
        </Section>
        <Section as="section" $surface="panel" aria-labelledby={`${id}-selection`}>
          <ThemeText as="h2" id={`${id}-selection`}>{t('shell.themePreview.selection')}</ThemeText>
          <ThemeText as="p" $tone="secondary">{t('shell.themePreview.selectionHelp')}</ThemeText>
          <DirectoryList $surface="sidebar" role="group" aria-label={t('shell.themePreview.demoFolders')}>
            {directories.map(directory => <DirectoryRow key={directory.id}
              data-selected={directory.id === selectedDirectory} aria-pressed={directory.id === selectedDirectory}
              onClick={() => setSelectedDirectory(directory.id)} title={t(directory.name)}>
              <ThemedDirectoryIcon src={directory.icon} assetName={directory.assetName} alt="" aria-hidden="true" />
              <ResourceLabel className="directory-name" $archived={directory.archived}>{t(directory.name)}</ResourceLabel>
              <ThemeText className="directory-detail" $tone="secondary">{t(directory.detail)}</ThemeText>
            </DirectoryRow>)}
          </DirectoryList>
          <SelectionSummary $surface="raised" aria-live="polite">
            <ThemeText $tone="secondary">{t('shell.themePreview.selected')}</ThemeText>
            <ResourceLabel $archived={selected.archived}>{t(selected.name)}</ResourceLabel>
            <ThemeText $tone="secondary">{selected.archived ? t('shell.themePreview.archiveSelection') : t('shell.themePreview.normalSelection')}</ThemeText>
          </SelectionSummary>
          <ThemeText as="p" $tone="muted">{t('shell.themePreview.focusHelp')}</ThemeText>
        </Section>
        <Section as="section" $surface="panel" aria-labelledby={`${id}-controls`}>
          <ThemeText as="h2" id={`${id}-controls`}>{t('shell.themePreview.controls')}</ThemeText>
          <ThemeText as="p" $tone="secondary">{t('shell.themePreview.controlsHelp')}</ThemeText>
          <Stack>
            <FormGrid>
              <Field><ThemeText>{t('shell.themePreview.fieldTitle')}</ThemeText><ThemeInput value={name} onChange={event => setName(event.target.value)} placeholder={t('shell.themePreview.enterTitle')} /></Field>
              <Field><ThemeText>{t('shell.themePreview.readOnly')}</ThemeText><ThemeInput value={t('shell.themePreview.readOnlySample')} disabled /></Field>
            </FormGrid>
            <Field>
              <ThemeText>{t('shell.themePreview.required')}</ThemeText>
              <ThemeInput required aria-invalid={fieldError} aria-describedby={`${id}-field-message`} placeholder={t('shell.themePreview.enterValue')} onChange={event => setFieldError(!event.target.value.trim())} />
              {fieldError ? <ErrorText id={`${id}-field-message`}>{t('shell.themePreview.requiredError')}</ErrorText>
                : <ThemeText id={`${id}-field-message`} $tone="secondary">{t('shell.themePreview.valueEntered')}</ThemeText>}
            </Field>
            <Row aria-label={t('shell.themePreview.actions')}>
              <ThemeButton $variant="primary" onClick={() => setAction({ key: 'shell.themePreview.primaryFeedback', values: { name: name.trim() || t('shell.themePreview.noTitle') } })}>{t('shell.themePreview.primary')}</ThemeButton>
              <ThemeButton $variant="secondary" onClick={() => setAction({ key: 'shell.themePreview.secondaryFeedback' })}>{t('shell.themePreview.secondary')}</ThemeButton>
              <ThemeButton $variant="outline" onClick={() => setAction({ key: 'shell.themePreview.outlineFeedback' })}>{t('shell.themePreview.outline')}</ThemeButton>
              <ThemeButton $variant="quiet" onClick={() => setAction({ key: 'shell.themePreview.quietFeedback' })}>{t('shell.themePreview.quiet')}</ThemeButton>
              <ThemeButton $variant="danger" onClick={() => setAction({ key: 'shell.themePreview.dangerFeedback' })}>{t('shell.themePreview.danger')}</ThemeButton>
              <ThemeButton disabled>{t('shell.themePreview.disabled')}</ThemeButton>
            </Row>
            <ThemeText as="p" $tone="secondary" role="status">{t(action.key, action.values)}</ThemeText>
          </Stack>
        </Section>
        <Section as="section" $surface="panel" aria-labelledby={`${id}-states`}>
          <ThemeText as="h2" id={`${id}-states`}>{t('shell.themePreview.feedback')}</ThemeText>
          <ThemeText as="p" $tone="secondary">{t('shell.themePreview.feedbackHelp')}</ThemeText>
          <Stack>
            <Row>
              <Checkbox checked={checked} onChange={event => setChecked(Boolean(event.target.checked))}>{t('shell.themePreview.selectContent')}</Checkbox>
              <Switch checked={enabled} onChange={setEnabled} aria-label={t('shell.themePreview.switch')} size="small" />
              <ThemeText $tone="secondary">{enabled ? t('shell.themePreview.enabled') : t('shell.themePreview.off')}</ThemeText>
              <Button theme="solid" size="small" onClick={() => setAction({ key: 'shell.themePreview.extraFeedback' })}>{t('shell.themePreview.extra')}</Button>
            </Row>
            <Field>
              <ThemeText id={`${id}-select-label`}>{t('shell.themePreview.dropdown')}</ThemeText>
              <CompactSelect value={density} onChange={value => setDensity(String(value))} aria-labelledby={`${id}-select-label`}
                optionList={[{ value: 'compact', label: t('shell.themePreview.compact') }, { value: 'comfortable', label: t('shell.themePreview.comfortable') }, { value: 'unavailable', label: t('shell.themePreview.optionUnavailable'), disabled: true }]} />
            </Field>
            <StatusLine $tone="success">{t('shell.themePreview.success')}</StatusLine>
            <StatusLine $tone="warning">{t('shell.themePreview.warning')}</StatusLine>
            <StatusLine $tone="danger">{t('shell.themePreview.failure')}</StatusLine>
            <StatusLine $tone="info">{t('shell.themePreview.info')}</StatusLine>
          </Stack>
        </Section>
      </Grid>
      <Section as="section" $surface="panel" aria-labelledby={`${id}-menu`}>
        <ThemeText as="h2" id={`${id}-menu`}>{t('shell.themePreview.menu')}</ThemeText>
        <ThemeText as="p" $tone="secondary">{t('shell.themePreview.menuHelp')}</ThemeText>
        <ContextMenu className="directory-context-menu" style={{ maxWidth: 360 }} items={[
          { key: 'open', label: t('shell.themePreview.openSample'), onClick: () => setAction({ key: 'shell.themePreview.menuFeedback' }) },
          { key: 'unavailable', label: t('shell.themePreview.unavailable'), disabled: true },
          { key: 'divider', type: 'divider' },
          { key: 'delete', label: t('shell.themePreview.deleteSample'), danger: true, onClick: () => setAction({ key: 'shell.themePreview.menuDangerFeedback' }) },
          { key: 'disabled-delete', label: t('shell.themePreview.deleteDisabled'), danger: true, disabled: true },
        ]} />
        <ThemeText as="p" $tone="secondary">{t(action.key, action.values)}</ThemeText>
      </Section>
      <Footer>
        <ThemeText $tone="secondary">{t('shell.themePreview.tempNote')}</ThemeText>
        <ThemeText $tone="muted">{t('shell.themePreview.materialsNote')}</ThemeText>
      </Footer>
    </Content>
  </Page>;
}
