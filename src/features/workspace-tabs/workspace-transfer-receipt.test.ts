import { expect, it, vi } from 'vitest';
import { keepTransferReceipt } from './workspace-transfer-receipt';

it.each(['beforeinput', 'pointerdown', 'wheel', 'keydown'])('retains a late receiver after %s', input => {
  const target = new EventTarget();
  const withdraw = vi.fn(() => true);
  const settle = keepTransferReceipt(target, withdraw);
  target.dispatchEvent(new Event(input));
  settle(false);
  expect(withdraw).not.toHaveBeenCalled();
});

it('withdraws the untouched receipt and retains the acknowledged one', () => {
  const withdraw = vi.fn(() => true);
  keepTransferReceipt(new EventTarget(), withdraw)(false);
  keepTransferReceipt(new EventTarget(), withdraw)(true);
  expect(withdraw).toHaveBeenCalledOnce();
});
