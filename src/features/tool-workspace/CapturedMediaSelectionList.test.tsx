import type { ComponentProps } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DIRECTORY_MENU_ACTION_PATHS } from '@/shared/directory-menu-action-icons';
import { I18nProvider } from '@/shared/i18n/react';
import { CapturedMediaSelectionList, type MediaProcessingTableRow } from './CapturedMediaSelectionList';

const first: MediaProcessingTableRow = { id: 'one', name: 'track.m4s', type: 'Media', format: 'M4S', source: 'Network' };
const second: MediaProcessingTableRow = { ...first, id: 'two', type: 'Video', source: 'Library', size: 0 };
const callbacks = { onRemove: vi.fn(), onToggleAll: vi.fn(), onToggle: vi.fn() };
let renderer: TestRenderer.ReactTestRenderer;

function render(
  props: Pick<ComponentProps<typeof CapturedMediaSelectionList>, 'rows' | 'selectedIds' | 'actions'>,
  locale: 'en-US' | 'zh-CN' = 'en-US',
  allInput?: { indeterminate: boolean },
) {
  renderer = TestRenderer.create(<I18nProvider locale={locale}>
    <CapturedMediaSelectionList {...props} {...callbacks} />
  </I18nProvider>, { createNodeMock: element => element.props['aria-label'] === 'Select all files' ? allInput : null });
  return renderer.root;
}

afterEach(() => {
  act(() => renderer.unmount());
  vi.clearAllMocks();
});

describe('media processing table', () => {
  it('puts the total in the heading, distinguishes unknown size from zero and places actions after the table', () => {
    const root = render({
      rows: [first, second], selectedIds: new Set([first.id]), actions: <button type="button">Merge</button>,
    });
    expect(root.findAllByType('label')[0].children).toContain('File name (2)');
    expect(root.findAllByProps({ scope: 'row' })).toHaveLength(2);
    const cells = root.findAllByType('td').flatMap(cell => cell.children);
    expect(cells).toEqual(expect.arrayContaining(['Media', 'Video', 'M4S', 'Library', 'Unknown size', '0 B']));
    expect(root.findByType('table').findAllByProps({ className: 'selection-actions' })).toHaveLength(0);
    expect(root.findAllByType('button').at(-1)?.children).toEqual(['Merge']);
    expect(root.findAllByType('div').some(node => node.props['data-first-row'] === 'plain')).toBe(true);
  });

  it('retains the header and decorative striping without empty data rows', () => {
    const root = render({ rows: [], selectedIds: new Set() }, 'zh-CN');
    expect(root.findByType('thead').findByType('label').children).toContain('文件名（0）');
    expect(root.findByType('tbody').children).toHaveLength(0);
    expect(root.findByType('input').props.disabled).toBe(true);
    expect(root.findAllByType('div').some(node => node.props['aria-hidden'] && node.props['data-first-row'] === 'plain')).toBe(true);
  });

  it('targets the correct IDs for duplicate filenames and supports selecting all from a mixed state', () => {
    const allInput = { indeterminate: false };
    const root = render({ rows: [first, second], selectedIds: new Set([second.id]) }, 'en-US', allInput);
    const [all, one, two] = root.findAllByType('input');
    expect(allInput.indeterminate).toBe(true);
    expect([all, one, two].map(input => input.props.checked)).toEqual([false, false, true]);
    act(() => two.props.onChange());
    expect(callbacks.onToggle).toHaveBeenCalledWith(second.id);
    act(() => all.props.onChange());
    expect(callbacks.onToggleAll).toHaveBeenCalledOnce();
    const [removeFirst] = root.findAllByType('button');
    expect(removeFirst.findAllByType('path').map(path => path.props.d)).toEqual(DIRECTORY_MENU_ACTION_PATHS.delete);
    act(() => removeFirst.props.onClick());
    expect(callbacks.onRemove).toHaveBeenCalledWith(first.id);
  });

  it('uses picker icons for capture roles, MIME, extension and library folder context', () => {
    const root = render({ rows: [
      { ...first, mediaRole: 'video' },
      { ...first, id: 'audio', mimeType: 'audio/mp4' },
      { ...first, id: 'unknown' },
      { ...first, id: 'wave', name: 'sound.wav', format: 'WAV', parentBuiltInType: 'AUDIO' },
      { ...first, id: 'ts-video', name: 'part.ts', format: 'TS', parentBuiltInType: 'VIDEO' },
    ], selectedIds: new Set() });
    expect(root.findAllByType('img').map(icon => icon.props.className)).toEqual([
      'tree-file-type-icon tree-file-type-icon-video',
      'tree-file-type-icon tree-file-type-icon-audio',
      'tree-file-type-icon tree-file-type-icon-file',
      'tree-file-type-icon tree-file-type-icon-audio-wav',
      'tree-file-type-icon tree-file-type-icon-video',
    ]);
  });

  it('continues striping after an odd number of real rows', () => {
    const root = render({ rows: [first], selectedIds: new Set([first.id]) });
    expect(root.findAllByType('div').some(node => node.props['data-first-row'] === 'stripe')).toBe(true);
  });
});
