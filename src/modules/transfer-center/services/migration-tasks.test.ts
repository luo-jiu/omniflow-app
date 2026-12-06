import { afterEach, expect, it, vi } from 'vitest';
import { cancelMigrationTask, enqueueMigrationBatch, listMigrationTasks } from './migration.api';

vi.mock('@/config/api', () => ({ API_CONFIG: { BASE_URL: 'http://test.invalid/api' } }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => 'test-token', getUsername: () => 'test-user' } }));

function respond(status: number, body?: unknown) {
  const fetch = vi.fn().mockResolvedValue({ status, body });
  const dispatchEvent = vi.fn();
  vi.stubGlobal('window', { electronAPI: { fetch }, dispatchEvent });
  return { fetch, dispatchEvent };
}

afterEach(() => { vi.unstubAllGlobals(); });

it('queries only the requested library and preserves the server status and counts', async () => {
  const task = { id: 'migration-7', libraryId: 3, status: 'running', totalObjects: 11, completedObjects: 6 };
  const { fetch } = respond(200, { code: '0', data: { tasks: [task] } });
  await expect(listMigrationTasks({ libraryId: 3 })).resolves.toEqual([task]);
  expect(fetch).toHaveBeenCalledWith('http://test.invalid/api/v1/migration/tasks?libraryId=3', expect.objectContaining({ method: 'GET' }));
});

it('distinguishes an empty list from a bad response or a result belonging to another library', async () => {
  respond(200, { code: '0', data: { tasks: [] } });
  await expect(listMigrationTasks({ libraryId: 3 })).resolves.toEqual([]);
  respond(200, { code: '0', data: {} });
  await expect(listMigrationTasks({ libraryId: 3 })).rejects.toThrow();
  respond(200, { code: '0', data: { tasks: [{ id: 'task', libraryId: 7 }] } });
  await expect(listMigrationTasks({ libraryId: 3 })).rejects.toThrow();
});

it('never falls back to the global task list for an invalid library ID', async () => {
  const { fetch } = respond(200, { code: '0', data: { tasks: [] } });
  await expect(listMigrationTasks({ libraryId: 0 })).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('preserves the locked-library error and notifies the access guard', async () => {
  const { dispatchEvent } = respond(423, { code: 'LIBRARY_LOCKED', message: 'library is locked' });
  await expect(listMigrationTasks({ libraryId: 3 })).rejects.toMatchObject({ status: 423, apiCode: 'LIBRARY_LOCKED' });
  expect(dispatchEvent).toHaveBeenCalledOnce();
});

it('accepts an empty success receipt and surfaces a task that finished before cancellation', async () => {
  const { fetch } = respond(200, { code: '0', data: null });
  await expect(cancelMigrationTask('migration-7')).resolves.toBeUndefined();
  expect(fetch).toHaveBeenCalledWith('http://test.invalid/api/v1/migration/tasks/migration-7/cancel', expect.objectContaining({ method: 'POST' }));
  respond(204);
  await expect(cancelMigrationTask('migration-7')).resolves.toBeUndefined();
  respond(409, { code: 'A000001', message: 'task already terminal: completed' });
  await expect(cancelMigrationTask('migration-7')).rejects.toMatchObject({ status: 409, apiCode: 'A000001' });
});


it('posts the whole selection for atomic migration planning and keeps server object counts', async () => {
  const req = { libraryId: 3, rootNodeIds: [71, 72], targetProvider: 'mac' };
  const task = { id: 'task-71', libraryId: 3, rootNodeId: 71, targetProvider: 'mac' };
  const receipt = { plannedObjects: 1, plannedBytes: 0, tasks: [task] };
  const { fetch } = respond(200, { code: '0', data: receipt });
  await expect(enqueueMigrationBatch(req)).resolves.toEqual(receipt);
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith('http://test.invalid/api/v1/migration/tasks/batch',
    expect.objectContaining({ method: 'POST', body: JSON.stringify(req) }));
  respond(200, { code: '0', data: { ...receipt, tasks: [{ ...task, rootNodeId: 70 }] } });
  await expect(enqueueMigrationBatch(req)).rejects.toThrow('invalid migration batch receipt');
});
