import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import VideoSubtitlePanel from './VideoSubtitlePanel';

vi.mock('@douyinfe/semi-ui', () => ({ Button: 'button', Switch: 'button' }));
vi.mock('@/components/ui/compact-select', () => ({ CompactSelect: 'select' }));
vi.mock('@/components/ui/outline-icon', () => ({ default: () => null }));

it('exposes searchable embedded tracks and external files in both languages, including silent segments', () => {
  const options = Array.from({ length: 45 }, (_, index) => ({
    value: `embedded:${index}`, label: `Track ${index}`, disabled: false,
  }));
  const selectEmbedded = vi.fn(), selectExternal = vi.fn(), loadLibrarySubtitle = vi.fn(), setVisible = vi.fn();
  const source = { id: 'library:1:1', libraryId: 1, nodeId: 1, fileName: 'test.srt', sourceType: 'library' as const };
  const panel = (external: boolean) => (
    <I18nProvider locale={external ? 'en-US' : 'zh-CN'}>
      <VideoSubtitlePanel
        embeddedPanel={{ options, pending: null, error: false, loading: false, selectEmbedded, selectExternal, setVisible }}
        loadedSubtitleSourceId={external ? source.id : options[37].value}
        librarySubtitleSources={[source]} loadLibrarySubtitle={loadLibrarySubtitle}
        subtitleEnabled setSubtitleEnabled={setVisible} activeSubtitleCue={null} subtitleCues={[]}
        subtitleError={null} subtitleFileName={external ? source.fileName : options[37].label}
        clearSubtitle={vi.fn()} commitSubtitleAppearance={vi.fn()} openSubtitlePicker={vi.fn()}
        subtitleBottomOffset={72} subtitleFontSize={44} setSubtitleBottomOffset={vi.fn()} setSubtitleFontSize={vi.fn()}
      />
    </I18nProvider>
  );
  const view = create(panel(false));
  const control = (label: string) => view.root.findByProps({ 'aria-label': label }).props;
  expect(control('显示字幕').disabled).toBe(false);
  const menu = { position: 'bottomRight', dropdownStyle: { width: 'min-content', maxHeight: 'min(280px, 36dvh)' } };
  expect(control('字幕来源')).toMatchObject({ ...menu, value: 'embedded' });
  expect(control('内嵌字幕轨道')).toMatchObject({ ...menu, value: 'embedded:37', filter: true, optionList: options });
  control('内嵌字幕轨道').onChange('embedded:43');
  expect(selectEmbedded).toHaveBeenCalledWith('embedded:43');
  control('字幕来源').onChange('external');
  expect(selectExternal).toHaveBeenCalledOnce();
  act(() => view.update(panel(true)));
  expect(control('Subtitle source').value).toBe('external');
  expect(control('Subtitle file')).toMatchObject({ ...menu, value: source.id });
  control('Subtitle file').onChange(source.id);
  expect(loadLibrarySubtitle).toHaveBeenCalledWith(source);
  control('Subtitle source').onChange('embedded');
  expect(selectEmbedded).toHaveBeenLastCalledWith();
  act(() => view.unmount());
});
