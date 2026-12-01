import { describe, expect, it } from 'vitest';
import { orderFileTabs } from './file-viewer-tab-order';

describe('file tab order committed from a workspace rail', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => ({ id }));
  const tabs = [a, b, c, d];
  it('uses current file instances and keeps files in other windows at their global positions', () => {
    const sorted = orderFileTabs(tabs, ['c', 'label:red', 'a', 'c']);
    expect(sorted).toEqual([c, b, a, d]);
    expect(sorted[0]).toBe(c);
    expect(sorted[2]).toBe(a);
  });
  it('avoids saving for panel-only reorders or a stale list with closed files', () => {
    expect(orderFileTabs(tabs, ['label:red', 'a', 'closed', 'b'])).toBe(tabs);
    expect(orderFileTabs(tabs, [])).toBe(tabs);
  });
});
