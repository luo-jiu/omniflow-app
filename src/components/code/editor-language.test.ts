import { EditorSelection, EditorState, StateEffect, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { expect, it, vi } from 'vitest';
import { editorLanguageExtension, updateEditorLanguage } from './editor-language';

it('uses the application locale for CodeMirror controls and preserves its search input and document', () => {
  const initialState = EditorState.create({
    doc: '正文\nSearch',
    selection: EditorSelection.single(1, 3),
    extensions: editorLanguageExtension('zh-CN'),
  });
  expect(initialState.phrase('Find')).toBe('查找');
  expect(initialState.phrase('replaced $ matches', 2)).toBe('已替换 2 个匹配项');
  const input = {
    tagName: 'INPUT', value: '未提交的词', selectionStart: 1, selectionEnd: 4,
    selectionDirection: 'forward', closest: () => true, getAttribute: () => 'search',
  };
  const nextInput = {
    tagName: 'INPUT', value: '', getAttribute: () => 'search', focus: vi.fn(), setSelectionRange: vi.fn(),
  };
  const scrollSnapshot = StateEffect.define<boolean>().of(true);
  const fixture = {
    dom: { contains: () => true, querySelectorAll: () => [nextInput] },
    root: { activeElement: input },
    state: initialState,
    scrollSnapshot: () => scrollSnapshot,
    dispatch: vi.fn((spec: TransactionSpec) => { fixture.state = fixture.state.update(spec).state; }),
  };
  const view = fixture as unknown as EditorView;
  updateEditorLanguage(view, 'en-US');

  expect(view.state.phrase('Find')).toBe('Find');
  expect(view.state.phrase('match case')).toBe('Match case');
  expect(view.state.doc).toBe(initialState.doc);
  expect(view.state.selection.eq(initialState.selection)).toBe(true);
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ effects: scrollSnapshot });
  expect(nextInput.value).toBe(input.value);
  expect(nextInput.focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(nextInput.setSelectionRange).toHaveBeenCalledWith(1, 4, 'forward');
  updateEditorLanguage(view, 'en-US');
  expect(fixture.dispatch).toHaveBeenCalledTimes(2);
});
