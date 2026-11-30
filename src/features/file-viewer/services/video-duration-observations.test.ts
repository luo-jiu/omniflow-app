import { afterEach, expect, it, vi } from 'vitest';
import { API_CONFIG } from '@/config/api';
import { disposeAuthSessionRuntimes } from '@/service/auth-session-release';
import { notifyLibraryFileContentChanged } from './file-content-events';
import { notifyLibraryFilesDeleted } from './file-deletion-events';
import {
  beginLibraryVideoResumeObservation,
  getLibraryVideoDurationsRevision,
  readLibraryVideoDuration,
  readLibraryVideoResumeObservation,
  recordLibraryVideoDuration,
  subscribeLibraryVideoDurations,
} from './video-duration-observations';

const media = { accountScope: 'user:7', libraryId: 3, nodeId: 20 };
const event = { ...media, backendScope: API_CONFIG.BASE_URL };
const read = () => readLibraryVideoDuration(media.accountScope, media.libraryId, media.nodeId);
const readResume = () => readLibraryVideoResumeObservation(media.accountScope, media.libraryId, media.nodeId);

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

it('publishes completed saves through the shared subscription and retains the newest resume fact', () => {
  const listener = vi.fn();
  const stop = subscribeLibraryVideoDurations(listener);
  const older = beginLibraryVideoResumeObservation(media);
  const newer = beginLibraryVideoResumeObservation(media);

  expect(readResume()).toBeUndefined();
  newer?.({ positionSeconds: 12, updatedAt: 20 });
  older?.({ positionSeconds: 8, updatedAt: 10 });
  expect(readResume()).toEqual({ positionSeconds: 12, updatedAt: 20 });
  expect(readLibraryVideoResumeObservation('user:8', 3, 20)).toBeUndefined();
  expect(readLibraryVideoResumeObservation('user:7', 4, 20)).toBeUndefined();
  expect(readLibraryVideoResumeObservation('user:7', 3, 21)).toBeUndefined();
  expect(listener).toHaveBeenCalledTimes(1);

  recordLibraryVideoDuration({ ...media, durationSeconds: 100 });
  beginLibraryVideoResumeObservation(media)?.({ positionSeconds: null, updatedAt: 30 });
  expect(read()).toBe(100);
  expect(readResume()).toEqual({ positionSeconds: null, updatedAt: 30 });
  expect(listener).toHaveBeenCalledTimes(3);
  stop();
});

it('accepts unrelated edits and drops responses invalidated by file changes, deletion, or sign-out', () => {
  const saved = { positionSeconds: 12, updatedAt: 20 };
  const pending = beginLibraryVideoResumeObservation(media);
  notifyLibraryFileContentChanged({ ...event, nodeId: 21 });
  pending?.(saved);
  expect(readResume()).toEqual(saved);

  const edited = beginLibraryVideoResumeObservation(media);
  notifyLibraryFileContentChanged(event);
  edited?.({ ...saved, updatedAt: 30 });
  expect(readResume()).toBeUndefined();

  const deleted = beginLibraryVideoResumeObservation(media);
  notifyLibraryFilesDeleted({ ...event, nodeIds: [media.nodeId] });
  deleted?.({ ...saved, updatedAt: 40 });
  expect(readResume()).toBeUndefined();

  const signedOut = beginLibraryVideoResumeObservation(media);
  disposeAuthSessionRuntimes();
  signedOut?.({ ...saved, updatedAt: 50 });
  expect(readResume()).toBeUndefined();
});

it('does not reattribute a completed save across backend scopes', () => {
  const previousBackendScope = API_CONFIG.BASE_URL;
  const pending = beginLibraryVideoResumeObservation(media);
  try {
    API_CONFIG.BASE_URL = 'https://other.invalid';
    pending?.({ positionSeconds: 12, updatedAt: 20 });
    expect(readResume()).toBeUndefined();
  } finally {
    API_CONFIG.BASE_URL = previousBackendScope;
  }
  expect(readResume()).toBeUndefined();
});
