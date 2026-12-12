import { expect, it, vi } from 'vitest';
import { LibraryDownloadQueue } from './library-download-concurrency';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

it('shares three slots between batches, rotates them and preserves selection order in results', async () => {
  const queue = new LibraryDownloadQueue();
  const gates = Array.from({ length: 7 }, deferred);
  const started = Array.from({ length: 7 }, deferred);
  const order: number[] = [];
  const save = async (id: number) => {
    order.push(id);
    started[id].resolve();
    await gates[id].promise;
    return id;
  };
  const a = queue.run([0, 1, 2, 3, 4], save);
  const b = queue.run([5, 6], save);
  await started[2].promise;
  expect(order).toEqual([0, 1, 2]);
  gates[2].resolve();
  await started[3].promise;
  gates[0].resolve();
  await started[5].promise;
  expect(order).toEqual([0, 1, 2, 3, 5]);
  gates.forEach(gate => gate.resolve());
  await expect(a).resolves.toEqual([0, 1, 2, 3, 4]);
  await expect(b).resolves.toEqual([5, 6]);
});

it('applies increases immediately and drains existing transfers before admitting more after a decrease', async () => {
  const queue = new LibraryDownloadQueue();
  queue.setLimit(1);
  const gates = Array.from({ length: 4 }, deferred);
  const started = Array.from({ length: 4 }, deferred);
  const save = vi.fn(async (id: number) => {
    started[id].resolve();
    await gates[id].promise;
    return id;
  });
  const runs = [0, 1, 2, 3].map(id => queue.run([id], save));
  await started[0].promise;
  expect(save).toHaveBeenCalledTimes(1);
  queue.setLimit(3);
  await started[2].promise;
  expect(save).toHaveBeenCalledTimes(3);
  queue.setLimit(1);
  gates[1].resolve();
  gates[2].resolve();
  await Promise.all([runs[1], runs[2]]);
  expect(save).toHaveBeenCalledTimes(3);
  gates[0].resolve();
  await started[3].promise;
  gates[3].resolve();
  await expect(Promise.all(runs)).resolves.toEqual([[0], [1], [2], [3]]);
});

it('stops dispatching a failed batch, waits for in-flight writes and releases capacity for other batches', async () => {
  const queue = new LibraryDownloadQueue();
  queue.setLimit(2);
  const write = deferred();
  const fail = vi.fn((id: number) => {
    if (id === 1) throw new Error('transfer error');
    return write.promise;
  });
  const done = vi.fn();
  const result = queue.run([0, 1, 2, 3], fail).catch(done);
  await expect(queue.run(['other'], async value => value)).resolves.toEqual(['other']);
  expect(fail).toHaveBeenCalledTimes(2);
  expect(done).not.toHaveBeenCalled();
  write.resolve();
  await result;
  expect(done).toHaveBeenCalledWith(new Error('transfer error'));
  expect(fail).toHaveBeenCalledTimes(2);
  await expect(queue.run([], fail)).resolves.toEqual([]);
});
