import { afterEach, expect, it, vi } from 'vitest';
import { afterLocalEdits, confirmLocalEdits, localEditPending, trackLocalEdit, type LocalEditDecision } from './local-text-edits';
import { trackWindowEditor } from './window-editors';

const releases: (() => void)[] = [];
afterEach(() => {
  releases.splice(0).forEach(release => release());
  vi.unstubAllGlobals();
});

function edit(id: string, choice: LocalEditDecision) {
  let pending = true;
  const editor = {
    revision: vi.fn(() => 1),
    pending: () => pending,
    decide: vi.fn(async () => choice),
    save: vi.fn(async () => { pending = false; return true; }),
    discard: vi.fn(() => { pending = false; }),
  };
  releases.push(trackLocalEdit(id, editor));
  return editor;
}

it('does not discard earlier tabs when another one cancels or fails to save', async () => {
  const first = edit('a', 'discard');
  const second = edit('b', 'cancel');
  expect(await confirmLocalEdits()).toBe(false);
  expect(first.discard).not.toHaveBeenCalled();
  second.decide.mockResolvedValue('save');
  second.save.mockResolvedValueOnce(false);
  expect(await confirmLocalEdits()).toBe(false);
  expect(first.discard).not.toHaveBeenCalled();
  expect(await confirmLocalEdits(['a', 'a', 'b'])).toBe(true);
  expect(first.discard).toHaveBeenCalledOnce();
  expect(second.save).toHaveBeenCalledTimes(2);
});

it('prevents losing new input in a different pane and handles unrelated clean tabs immediately', async () => {
  const first = edit('a', 'discard');
  const second = edit('b', 'discard');
  const clean = vi.fn();
  afterLocalEdits(['c'], clean);
  expect(clean).toHaveBeenCalledOnce();
  second.decide.mockImplementationOnce(async () => {
    first.revision.mockReturnValue(2);
    return 'discard';
  });
  const close = confirmLocalEdits();
  expect(await confirmLocalEdits()).toBe(false);
  expect(await close).toBe(false);
  expect(first.discard).not.toHaveBeenCalled();
  expect(second.discard).not.toHaveBeenCalled();
});

it('keeps native close protection active for the other editor type', () => {
  const active = vi.fn();
  vi.stubGlobal('window', { electronWindow: { setEditorsActive: active } });
  const release = trackWindowEditor('library');
  edit('a', 'cancel');
  expect(localEditPending('a')).toBe(true);
  expect(active).toHaveBeenLastCalledWith(true, true);
  releases.pop()!();
  expect(localEditPending('a')).toBe(false);
  expect(active).toHaveBeenLastCalledWith(true, false);
  release();
  expect(active).toHaveBeenLastCalledWith(false, false);
});
