import type { ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { hasBlockingDialog, isLocalFileDrag, readDroppedPaths } from './local-file-drop';
import { useLocalFileDrop } from './use-local-file-drop';

const warn = vi.fn();
vi.mock('react-dom', () => ({ createPortal: (children: ReactNode) => children }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { useToast: () => [{ warning: warn }, null] } }));

let view: ReactTestRenderer;
afterEach(() => {
  if (view) act(() => view.unmount());
  vi.unstubAllGlobals();
  warn.mockClear();
});

it('distinguishes OS files from links, browser resources and library drags', () => {
  const allowed = (...types: string[]) => isLocalFileDrag({ types });
  expect(allowed('Files', 'text/uri-list')).toBe(true);
  expect(allowed('text/plain', 'text/uri-list')).toBe(false);
  for (const type of ['text/html', 'DownloadURL', 'application/x-omniflow-tree-selection',
    'application/x-omniflow-library-file', 'application/x-omniflow-browser-page-drag']) {
    expect(allowed('Files', type)).toBe(false);
  }
});

it('reads only disk-backed files in order, ignoring folders, missing paths and duplicates', () => {
  const files = ['b', 'folder', 'virtual', 'error', 'a', 'b'].map(name => ({ name }));
  const items = [{ kind: 'string' }, ...files.map(file => ({
    kind: 'file', webkitGetAsEntry: () => ({ isDirectory: file.name === 'folder' }),
  }))];
  const path = vi.fn((file: File) => {
    if (file.name === 'error') throw new Error();
    return file.name === 'virtual' ? '' : '/' + file.name;
  });
  expect(readDroppedPaths({ items, files } as unknown as DataTransfer, path))
    .toEqual({ paths: ['/b', '/a'], skipped: 3 });
  expect(path).not.toHaveBeenCalledWith(files[1]);
});

function surface() {
  const rect = { left: 20, top: 40, width: 400, height: 32, right: 420, bottom: 72 };
  const rail = {
    getBoundingClientRect: () => rect,
    querySelectorAll: () => ['first', 'second'].map((id, index) => ({
      dataset: { workspaceTabId: id },
      getBoundingClientRect: () => ({ left: 20 + index * 100, width: 100, right: 120 + index * 100 }),
    })),
  };
  const root = {
    contains: (node: { outside: boolean }) => !node.outside,
    querySelector: (selector: string) => selector.includes('tab-rail') ? rail : null,
  };
  const doc = Object.assign(new EventTarget(), { body: root, querySelectorAll: () => [] as unknown[] });
  Object.assign(root, { ownerDocument: doc });
  const host = Object.assign(new EventTarget(), { document: doc, closed: false });
  const send = (type: string, selector: string, x = 100, claimed = false) => {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      dataTransfer: { types: ['Files'], items: [], files: [{ name: 'a' }], dropEffect: 'none' }, clientX: x,
    });
    const node = {
      outside: selector === 'outside', isContentEditable: ['editor', 'read-only', 'local-text'].includes(selector),
      closest(query: string) {
        if (selector === 'local-text' && /data-local-text-editor|textbox|\.workspace-pane/.test(query)) return this;
        if (selector === 'read-only' && /cm-content|textbox|\.workspace-pane/.test(query)) return this;
        return query.includes(selector) ? this : null;
      },
      dataset: { workspacePane: 'right' }, getBoundingClientRect: () => rect,
    };
    Object.defineProperty(event, 'target', { value: node });
    if (claimed) event.preventDefault();
    act(() => { doc.dispatchEvent(event); });
    return event;
  };
  return { doc, host, root, send };
}

it('uses the release point, preserves split sides and keeps file windows independent of main mode', () => {
  const main = surface(), aux = surface();
  const getDroppedFilePath = vi.fn(() => '/a');
  vi.stubGlobal('window', Object.assign(main.host, { electronAPI: { getDroppedFilePath } }));
  const workspace = {
    primaryContentRef: { current: main.root }, windowIds: ['aux'],
    auxiliary: { current: new Map([['aux', { window: aux.host }]]) },
  } as unknown as Parameters<typeof useLocalFileDrop>[0]['workspace'];
  const onOpen = vi.fn();
  function Harness({ receiving = true, blocked = false }) {
    return useLocalFileDrop({ workspace, receiving, blocked, onOpen });
  }
  act(() => { view = create(<Harness />); });
  const drag = main.send('dragover', 'tab-rail', 25);
  expect(drag.dataTransfer.dropEffect).toBe('copy');
  expect(view.root.findByProps({ 'data-local-file-drop': 'rail' }).props.style.left).toBe(20);
  expect(getDroppedFilePath).not.toHaveBeenCalled();
  main.send('drop', 'tab-rail', 103);
  expect(onOpen).toHaveBeenLastCalledWith(['/a'], 'main', { kind: 'rail', beforeId: 'second' });
  main.send('drop', 'tab-rail', 300);
  expect(onOpen).toHaveBeenLastCalledWith(['/a'], 'main', { kind: 'rail', beforeId: null });
  main.send('drop', 'data-local-file-body');
  expect(onOpen).toHaveBeenLastCalledWith(['/a'], 'main', { kind: 'body' });
  main.send('drop', 'read-only');
  expect(onOpen).toHaveBeenLastCalledWith(['/a'], 'main', { kind: 'body' });
  const getLocalEditorPath = vi.fn(() => '/local');
  Object.assign(window.electronAPI, { getLocalEditorPath });
  expect(main.send('drop', 'local-text').defaultPrevented).toBe(true);
  expect(onOpen).toHaveBeenLastCalledWith(['/local'], 'main', { kind: 'body' });
  expect(getLocalEditorPath).toHaveBeenCalledOnce();
  Object.assign(window.electronAPI, { getLocalEditorPath: undefined });
  main.send('drop', 'input');
  main.send('drop', 'editor');
  main.send('drop', 'outside');
  main.send('drop', 'data-local-file-body', 20, true);
  main.doc.querySelectorAll = () => [{ getClientRects: () => [{}] }];
  expect(hasBlockingDialog(main.doc as unknown as Document)).toBe(true);
  main.send('drop', 'tab-rail');
  main.doc.querySelectorAll = () => [];
  act(() => view.update(<Harness receiving={false} />));
  main.send('drop', 'tab-rail');
  expect(onOpen).toHaveBeenCalledTimes(5);
  aux.send('drop', 'pane');
  expect(onOpen).toHaveBeenLastCalledWith(['/a'], 'aux', { kind: 'body', side: 'right' });
  getDroppedFilePath.mockReturnValueOnce('');
  aux.send('drop', 'pane');
  expect(warn).toHaveBeenCalledOnce();
  act(() => view.update(<Harness blocked />));
  aux.send('drop', 'pane');
  expect(onOpen).toHaveBeenCalledTimes(6);
});
