import { useState, type ReactElement, type ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { BookmarkDialog } from './BookmarkDialog';

const toPortal = vi.hoisted(() => vi.fn<(child: ReactNode, owner: unknown) => ReactNode>(child => child));
vi.mock('react-dom', async importOriginal => ({ ...await importOriginal<typeof import('react-dom')>(), createPortal: toPortal }));
vi.mock('@douyinfe/semi-ui', () => ({ Button: 'button' }));
vi.mock('@douyinfe/semi-icons', () => ({ IconCrossStroked: () => null }));

it('mounts nested bookmark dialogs in the owning window, keeping the editor alive when the picker closes', () => {
  const host = {};
  const ownerDocument = { getElementById: () => host } as unknown as Document;
  const editor = { showModal: vi.fn(), close: vi.fn(), querySelector: () => null };
  const picker = { ...editor, showModal: vi.fn(), close: vi.fn() };
  const closes = vi.fn();
  function Edit() {
    const [choosing, setChoosing] = useState(false);
    return <>
      <BookmarkDialog ownerDocument={ownerDocument} title="Edit" width={420} onCancel={closes}>
        <button data-location type="button" onClick={() => setChoosing(true)}>Location</button>
      </BookmarkDialog>
      {choosing && <BookmarkDialog ownerDocument={ownerDocument} title="Location" width={700} onCancel={() => setChoosing(false)}>
        Reading
      </BookmarkDialog>}
    </>;
  }
  let view!: ReactTestRenderer;
  let dialogs = 0;
  act(() => {
    view = create(<Edit />, { createNodeMock: (element: ReactElement) =>
      element.type === 'dialog' ? (++dialogs === 1 ? editor : picker) : null });
  });
  expect(editor.showModal).toHaveBeenCalledOnce();
  act(() => view.root.findByProps({ 'data-location': true }).props.onClick());
  expect(picker.showModal).toHaveBeenCalledOnce();
  expect(toPortal.mock.calls.every(([, owner]) => owner === host)).toBe(true);
  const key = { key: 'Escape', nativeEvent: {}, preventDefault: vi.fn(), stopPropagation: vi.fn() };
  act(() => view.root.findAllByType('dialog')[1].props.onKeyDown(key));
  expect(key.stopPropagation).toHaveBeenCalledOnce();
  expect(closes).not.toHaveBeenCalled();
  expect(editor.close).not.toHaveBeenCalled();
  expect(picker.close).toHaveBeenCalledOnce();
  expect(view.root.findAllByType('dialog')).toHaveLength(1);
  act(() => view.unmount());
  expect(editor.close).toHaveBeenCalledOnce();
});
