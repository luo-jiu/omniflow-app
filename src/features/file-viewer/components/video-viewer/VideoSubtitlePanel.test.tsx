import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import LibraryNodePickerModal from '@/features/file-explorer/components/library-node-picker-modal';
import { VideoSubtitlePicker } from './VideoSubtitlePicker';
import VideoSubtitlePanel from './VideoSubtitlePanel';

const children = vi.hoisted(() => vi.fn());
vi.mock('@/features/file-explorer/components/library-node-picker-modal', () => ({ default: () => null }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getChildrenByNodeId: children }));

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
      <VideoSubtitlePanel open onClose={vi.fn()} libraryId={1} loadTemporarySubtitle={vi.fn()}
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
  const library = view.root.findByProps({ className: 'subtitle-library-button' });
  act(() => library.props.onClick());
  expect(view.root.findByType(LibraryNodePickerModal).props.confirmText).toBe('仅本次使用');
  act(() => view.root.findByType(LibraryNodePickerModal).props.onCancel());
  expect(view.root.findAllByType(LibraryNodePickerModal)).toHaveLength(0);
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

it('keeps folders and timed-text files in the picker and rechecks the selection on confirmation', async () => {
  const onPick = vi.fn();
  const file = (id: number, name: string, ext?: string) => ({ id, name, ext, type: 'file', libraryId: 3, parentId: 4 });
  const nodes = [
    { ...file(5, 'Folder'), type: 'dir' }, file(6, 'Test', 'SRT'), file(7, 'a.Vtt'), file(8, 'lyrics.qrc', 'xml'),
    file(9, 'ordinary', 'xml'), file(10, 'movie.mp4'), file(11, 'text', 'txt'), file(12, 'nested.srt.exe'),
    file(13, 'one', 'ass'), file(14, 'two', 'ssa'), file(15, 'three.lrc'), file(16, 'four.qrc'),
  ];
  children.mockResolvedValueOnce(nodes);
  const view = create(<VideoSubtitlePicker libraryId={3} initialNodeId={8} onPick={onPick} onCancel={vi.fn()}
    getPopupContainer={vi.fn()} />);
  const props = view.root.findByType(LibraryNodePickerModal).props;
  expect(props).toMatchObject({ displayMode: 'files', libraryId: 3, initialNodeId: 8 });
  const branch = await props.reads.readPickerBranch(4, 3, 'files');
  expect(branch.nodes.map((node: { id: number }) => node.id)).toEqual([5, 6, 7, 8, 13, 14, 15, 16]);
  for (const node of [nodes[0], nodes[4], { ...nodes[1], libraryId: 2 }]) props.onConfirm({ node });
  expect(onPick).not.toHaveBeenCalled();
  props.onConfirm({ node: nodes[1] });
  expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ nodeId: 6, libraryId: 3 }));
  act(() => view.unmount());
});
