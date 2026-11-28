import { afterEach, expect, it, vi } from 'vitest';
import { API_CONFIG } from '@/config/api';
import { disposeAuthSessionRuntimes } from '@/service/auth-session-release';
import { notifyLibraryFileContentChanged } from './file-content-events';
import { notifyLibraryFilesDeleted } from './file-deletion-events';
import {
  getLibraryVideoDurationsRevision,
  readLibraryVideoDuration,
  recordLibraryVideoDuration,
  subscribeLibraryVideoDurations,
} from './video-duration-observations';

const media = { accountScope: 'user:7', libraryId: 3, nodeId: 20 };
const event = { ...media, backendScope: API_CONFIG.BASE_URL };
const read = () => readLibraryVideoDuration(media.accountScope, media.libraryId, media.nodeId);

afterEach(() => disposeAuthSessionRuntimes());

it('publishes a finite duration under its account, library, and media node only', () => {
  const listener = vi.fn();
  const stop = subscribeLibraryVideoDurations(listener);
  const before = getLibraryVideoDurationsRevision();

  recordLibraryVideoDuration({ ...media, durationSeconds: Infinity });
  recordLibraryVideoDuration({ ...media, durationSeconds: 41.2 });
  recordLibraryVideoDuration({ ...media, durationSeconds: 41.2 });
  expect(read()).toBe(41.2);
  expect(readLibraryVideoDuration('user:8', 3, 20)).toBeUndefined();
  expect(readLibraryVideoDuration('user:7', 4, 20)).toBeUndefined();
  expect(readLibraryVideoDuration('user:7', 3, 21)).toBeUndefined();
  expect(getLibraryVideoDurationsRevision()).toBe(before + 1);
  expect(listener).toHaveBeenCalledTimes(1);
  stop();
});

it('invalidates matching content changes, deletions, and signed-out sessions', () => {
  recordLibraryVideoDuration({ ...media, durationSeconds: 41.2 });
  notifyLibraryFileContentChanged({ ...event, backendScope: 'https://other.invalid' });
  expect(read()).toBe(41.2);
  notifyLibraryFileContentChanged(event);
  expect(read()).toBeUndefined();

  recordLibraryVideoDuration({ ...media, durationSeconds: 90.5 });
  notifyLibraryFilesDeleted({ ...event, nodeIds: [media.nodeId] });
  expect(read()).toBeUndefined();
  recordLibraryVideoDuration({ ...media, durationSeconds: 90.5 });
  disposeAuthSessionRuntimes();
  expect(read()).toBeUndefined();
});
