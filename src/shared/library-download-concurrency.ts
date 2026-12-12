export const DEFAULT_DOWNLOAD_CONCURRENCY = 3;
export const DOWNLOAD_CONCURRENCY_OPTIONS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export function isDownloadConcurrency(value: unknown): value is number {
  return typeof value === 'number' && DOWNLOAD_CONCURRENCY_OPTIONS.includes(value);
}

/** Keep one pending entry per batch, rotating between books as file slots become available. */
export class LibraryDownloadQueue {
  private limit = DEFAULT_DOWNLOAD_CONCURRENCY;
  private running = 0;
  private readonly waiting: Array<() => void> = [];

  setLimit(limit: number) {
    if (!isDownloadConcurrency(limit)) return;
    this.limit = limit;
    this.pump();
  }

  private pump() {
    while (this.running < this.limit && this.waiting.length) this.waiting.shift()!();
  }

  run<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
    if (!items.length) return Promise.resolve([]);
    return new Promise((resolve, reject) => {
      let cursor = 0;
      let active = 0;
      let failure: { error: unknown } | undefined;
      const results: R[] = [];

      const start = () => {
        if (failure) return;
        const index = cursor++;
        if (cursor < items.length) this.waiting.push(start);
        this.running++;
        active++;
        void Promise.resolve().then(() => work(items[index])).then(
          result => { results[index] = result; },
          error => { failure ??= { error }; },
        ).finally(() => {
          this.running--;
          active--;
          if (!active) {
            if (failure) reject(failure.error);
            else if (cursor === items.length) resolve(results);
          }
          this.pump();
        });
      };

      this.waiting.push(start);
      this.pump();
    });
  }
}
