import { expect, it } from 'vitest';
import { activityPages } from './use-visible-activity';

it('batches nearby pages of a 1,000-work archive without sorting or using display indices as identifiers', () => {
  const rows = Array.from({ length: 1000 }, (_, index) => ({ id: 3000 - index, workId: 6000 + index }));
  const page = (start: number, end: number) => rows.slice(start, end).map(row => row.workId);
  expect(activityPages(rows, [])).toEqual(page(0, 48));
  expect(activityPages(rows, [2952, 2953, 2953])).toEqual(page(0, 96));
  expect(activityPages(rows, [2790, 2789])).toEqual(page(192, 240));
  expect(activityPages(rows, [2001])).toEqual(page(960, 1000));
  expect(activityPages([rows[3], rows[2], rows[3]], [2997])).toEqual([6003, 6002]);
});
