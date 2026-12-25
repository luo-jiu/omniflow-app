import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreateFileOverlayProps, CreateFileResult } from '@/service/overlay/types';
import type { ProviderListResponse } from '@/features/storage-config/services/storage-config.api';
import type { StorageProviderAvailability } from '@/features/resource-monitor/services/storage-provider-health';

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  fetchProviders: vi.fn(),
  start: vi.fn(),
  refresh: vi.fn(),
  subscribe: vi.fn(),
  getState: vi.fn(),
  getProbeStatus: vi.fn(),
  ensureAvailable: vi.fn(),
  create: vi.fn(),
  lookup: vi.fn(),
  userId: 7,
  token: 'session',
  backend: 'https://fixture.invalid',
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  logWarning: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('@douyinfe/semi-ui', () => ({
  Toast: { success: mocks.success, warning: mocks.warning, error: mocks.error },
}));
vi.mock('@/service/overlay/overlay.api', () => ({ openOverlaySession: mocks.open }));
vi.mock('@/features/storage-config/services/storage-config.api', () => ({ fetchProviders: mocks.fetchProviders }));
vi.mock('@/features/resource-monitor/services/resource-monitor-runtime', () => ({
  resourceMonitorProbeRuntime: {
    start: mocks.start,
    refresh: mocks.refresh,
    subscribe: mocks.subscribe,
    getState: mocks.getState,
  },
}));
vi.mock('@/features/resource-monitor/services/storage-provider-health', async importOriginal => {
  const actual = await importOriginal<typeof import('@/features/resource-monitor/services/storage-provider-health')>();
  return {
    ...actual,
    getStorageProviderProbeStatus: mocks.getProbeStatus,
    ensureStorageProviderAvailable: mocks.ensureAvailable,
  };
});
vi.mock('@/config/api', () => ({ API_CONFIG: { get BASE_URL() { return mocks.backend; } } }));
vi.mock('@/utils/auth', () => ({
  auth: { getToken: () => mocks.token, getUsername: () => 'fixture', getUserInfo: () => ({ id: mocks.userId }) },
}));
vi.mock('../services/empty-file.api', async importOriginal => ({
  ...await importOriginal<typeof import('../services/empty-file.api')>(),
  createEmptyFile: mocks.create,
  lookupEmptyFile: mocks.lookup,
}));
vi.mock('@/utils/runtimeLogger', () => ({
  runtimeLogger: { warn: mocks.logWarning, error: mocks.logError },
}));

import { ApiResponseError } from '@/service/request/api-error';
import { EmptyFileChangedError, EmptyFileResultUnknownError } from '../services/empty-file.api';
import { useCreateFileOverlay } from './useCreateFileOverlay';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function makeSession(props: CreateFileOverlayProps) {
  const result = deferred<CreateFileResult>();
  return {
    props,
    result: result.promise,
    resolve: result.resolve,
    cancel: vi.fn(async () => {
      result.resolve({ type: 'cancel' });
      return true;
    }),
    updateProps: vi.fn<(props: CreateFileOverlayProps) => Promise<boolean>>().mockResolvedValue(true),
  };
}

const providerData: ProviderListResponse = {
  defaultProvider: 'local-minio',
  providers: [{
    alias: 'local-minio',
    type: 'minio',
    endpoint: 'localhost:9000',
    bucket: 'test-fixtures',
    label: 'Local storage',
    useSSL: false,
    region: '',
    accessKey: 'fixture-access-key',
    secretKey: 'fixture-secret-key',
  }],
};
const confirmed: CreateFileResult = { type: 'confirm', name: ' draft.ts ', storageProvider: 'local-minio' };
const available: StorageProviderAvailability = { available: true, message: '', status: 'ok' };
const createdNode = { id: 31, libraryId: 3, parentId: 20, name: 'draft', ext: 'ts', type: 'file' };
const savedNode = { ...createdNode, storageProvider: 'local-minio', fileSize: 0 };
const scopeChanges = [
  { label: 'library', libraryId: 4, accountScope: 'user:7' },
  { label: 'account', libraryId: 3, accountScope: 'user:8' },
];

let renderer: TestRenderer.ReactTestRenderer | undefined;
let show: ReturnType<typeof useCreateFileOverlay>;
let sessions: ReturnType<typeof makeSession>[];
let subscriptions: Array<{ notify: () => void; unsubscribe: ReturnType<typeof vi.fn> }>;

function Probe({ libraryId = 3, accountScope = 'user:7' }: { libraryId?: number; accountScope?: string }) {
  show = useCreateFileOverlay({ libraryId, accountScope });
  return null;
}

function mount() {
  act(() => { renderer = TestRenderer.create(<Probe />); });
}

function begin() {
  let pending!: ReturnType<typeof show>;
  act(() => { pending = show(20); });
  return pending;
}

async function submit(result = confirmed) {
  await act(async () => { await Promise.resolve(); sessions.at(-1)!.resolve(result); });
}

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  mocks.userId = 7;
  mocks.token = 'session';
  mocks.backend = 'https://fixture.invalid';
  vi.resetAllMocks();
  sessions = [];
  subscriptions = [];
  mocks.open.mockImplementation((_type: string, props: CreateFileOverlayProps) => {
    const session = makeSession(props);
    sessions.push(session);
    return session;
  });
  mocks.subscribe.mockImplementation((notify: () => void) => {
    const unsubscribe = vi.fn();
    subscriptions.push({ notify, unsubscribe });
    return unsubscribe;
  });
  mocks.fetchProviders.mockResolvedValue(providerData);
  mocks.refresh.mockResolvedValue(undefined);
  mocks.getState.mockReturnValue({ snapshot: null });
  mocks.getProbeStatus.mockReturnValue('ok');
  mocks.ensureAvailable.mockResolvedValue(available);
  mocks.create.mockResolvedValue(savedNode);
  mocks.lookup.mockResolvedValue(null);
});

afterEach(() => {
  act(() => { renderer?.unmount(); });
  renderer = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useCreateFileOverlay', () => {
  it('does not update or create after cancellation when providers arrive late, and allows reopening', async () => {
    const providers = deferred<ProviderListResponse>();
    mocks.fetchProviders.mockReturnValueOnce(providers.promise);
    mount();
    const pending = begin();
    expect(sessions[0].props.providerLoading).toBe(true);

    await act(async () => { sessions[0].resolve({ type: 'cancel' }); await pending; });
    expect(subscriptions[0].unsubscribe).toHaveBeenCalledOnce();
    await act(async () => { providers.resolve(providerData); subscriptions[0].notify(); });
    expect(sessions[0].updateProps).not.toHaveBeenCalled();
    expect(mocks.ensureAvailable).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    await expect(pending).resolves.toBeNull();

    const reopened = begin();
    expect(sessions).toHaveLength(2);
    await act(async () => { sessions[1].resolve({ type: 'cancel' }); await reopened; });
  });

  it('keeps repeated requests single-flight through confirmation and the availability check', async () => {
    const health = deferred<StorageProviderAvailability>();
    mocks.ensureAvailable.mockReturnValueOnce(health.promise);
    mount();
    const pending = begin();
    await act(async () => { await expect(show(20)).resolves.toBeNull(); });
    expect(sessions).toHaveLength(1);
    expect(mocks.fetchProviders).toHaveBeenCalledOnce();

    await act(async () => { sessions[0].resolve(confirmed); });
    expect(mocks.ensureAvailable).toHaveBeenCalledWith('local-minio');
    await act(async () => { await expect(show(20)).resolves.toBeNull(); });
    expect(sessions).toHaveLength(1);
    expect(mocks.create).not.toHaveBeenCalled();

    await act(async () => { health.resolve(available); await pending; });
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.create).toHaveBeenCalledWith({
      name: 'draft', ext: 'ts', parentId: 20, libraryId: 3, storageProvider: 'local-minio',
      clientOperationId: expect.stringMatching(/^ef1-\d{13}-[a-f0-9]{32}$/),
    }, expect.any(Function));
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.success).toHaveBeenCalledOnce();
    await expect(pending).resolves.toEqual(savedNode);
  });

  it('projects live provider health without passing storage credentials to the overlay', async () => {
    mount();
    const pending = begin();
    await act(async () => { await Promise.resolve(); });
    expect(sessions[0].updateProps).toHaveBeenLastCalledWith(expect.objectContaining({
      providerLoading: false,
      defaultProvider: 'local-minio',
      providers: [{
        alias: 'local-minio', type: 'minio', endpoint: 'localhost:9000', bucket: 'test-fixtures',
        label: 'Local storage', useSSL: false, healthStatus: 'ok',
      }],
    }));
    mocks.getProbeStatus.mockReturnValue('error');
    act(() => subscriptions[0].notify());
    expect(sessions[0].updateProps.mock.lastCall?.[0].providers[0].healthStatus).toBe('error');
    await act(async () => { sessions[0].resolve({ type: 'cancel' }); await pending; });
  });

  it('reuses fresh probes for consecutive file creations within one minute', async () => {
    const checkedAt = 2_000_000_000_000;
    let now = checkedAt + 10_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    mocks.getState.mockReturnValue({
      snapshot: { probes: [{ kind: 'object_storage', provider: 'local-minio', status: 'ok', checkedAt: new Date(checkedAt).toISOString() }] },
    });
    mount();

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const pending = begin();
      await act(async () => { await Promise.resolve(); });
      expect(mocks.refresh).not.toHaveBeenCalled();
      await act(async () => { sessions[attempt].resolve(confirmed); await pending; });
      await expect(pending).resolves.toEqual(savedNode);
      now += 30_000;
    }
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it.each(['stale', 'missing'])('refreshes %s probes after providers become available', async probeState => {
    const providers = deferred<ProviderListResponse>();
    mocks.fetchProviders.mockReturnValueOnce(providers.promise);
    mocks.getState.mockReturnValue({
      snapshot: { probes: probeState === 'missing' ? [] : [{
        kind: 'object_storage', provider: 'local-minio', status: 'ok', checkedAt: new Date(Date.now() - 61_000).toISOString(),
      }] },
    });
    mount();
    const pending = begin();
    expect(mocks.refresh).not.toHaveBeenCalled();
    await act(async () => { providers.resolve(providerData); });
    expect(mocks.refresh).toHaveBeenCalledOnce();
    expect(mocks.refresh).toHaveBeenCalledWith({ silent: true });
    await act(async () => { sessions[0].resolve({ type: 'cancel' }); await pending; });
  });

  it('reopens with the submitted name and provider after an unavailable storage check and permits retry', async () => {
    mocks.ensureAvailable.mockResolvedValueOnce({ available: false, message: 'Storage is offline', status: 'error' });
    mount();
    const pending = begin();
    await act(async () => { await Promise.resolve(); });
    await act(async () => { sessions[0].resolve(confirmed); });

    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(sessions[1].props).toMatchObject({
      initialName: ' draft.ts ', initialStorageProvider: 'local-minio', error: { key: 'files.create.bucketConnectionFailed', values: { bucket: 'local-minio' } },
    });
    expect(subscriptions[0].unsubscribe).toHaveBeenCalledOnce();
    await act(async () => { sessions[1].resolve(confirmed); await pending; });
    expect(mocks.ensureAvailable).toHaveBeenCalledTimes(2);
    expect(mocks.create).toHaveBeenCalledOnce();
    await expect(pending).resolves.toEqual(savedNode);
  });

  it('checks an unknown result before probing or resending and keeps the draft when the lookup fails', async () => {
    mocks.create.mockRejectedValueOnce(new EmptyFileResultUnknownError('first'));
    mocks.lookup.mockRejectedValueOnce(new EmptyFileResultUnknownError('lookup')).mockResolvedValueOnce(savedNode);
    mount();
    const pending = begin();
    await submit();
    expect(sessions[1].props).toMatchObject({
      initialName: confirmed.name, initialStorageProvider: confirmed.storageProvider,
      error: { key: 'files.create.resultUnknown', requestId: 'first' },
    });
    await submit({ ...confirmed, name: 'draft.ts' });
    expect(sessions[2].props.error).toEqual({ key: 'files.create.resultUnknown', requestId: 'lookup' });
    expect(mocks.success).not.toHaveBeenCalled();
    await submit();
    await expect(pending).resolves.toEqual(savedNode);
    expect(mocks.lookup).toHaveBeenCalledTimes(2);
    expect(mocks.lookup.mock.calls.map(call => call[0])).toEqual([mocks.create.mock.calls[0][0], mocks.create.mock.calls[0][0]]);
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.ensureAvailable).toHaveBeenCalledOnce();
    expect(mocks.success).toHaveBeenCalledOnce();
  });

  it('allows repeated checks through a provider outage without resubmitting or switching buckets', async () => {
    mocks.fetchProviders.mockResolvedValueOnce(providerData).mockRejectedValueOnce(new Error('offline'));
    mocks.create.mockRejectedValueOnce(new EmptyFileResultUnknownError());
    mocks.lookup.mockRejectedValueOnce(new EmptyFileResultUnknownError()).mockResolvedValueOnce(null).mockResolvedValueOnce(savedNode);
    mount();
    const pending = begin();
    await submit();
    expect(sessions[1].updateProps.mock.lastCall?.[0]).toMatchObject({
      initialName: confirmed.name, initialStorageProvider: confirmed.storageProvider,
      providerLoading: false, error: { key: 'files.create.resultUnknown' }, canCheckResult: true,
    });
    for (let index = 1; index <= 3; index++) {
      expect(sessions[index].props.canCheckResult).toBe(true);
      await submit({ ...confirmed, storageProvider: 'other', checkOnly: true });
      expect(mocks.lookup.mock.calls[index - 1][0]).toEqual(mocks.create.mock.calls[0][0]);
    }
    expect(mocks.ensureAvailable).toHaveBeenCalledOnce();
    expect(mocks.create).toHaveBeenCalledOnce();
    await expect(pending).resolves.toEqual(savedNode);
  });

  it('keeps an operation per submitted name and bucket until cancellation or success', async () => {
    mocks.fetchProviders.mockResolvedValue({ ...providerData, providers: [
      ...providerData.providers, { ...providerData.providers[0], alias: 'other' },
    ] });
    mocks.create.mockRejectedValueOnce(new EmptyFileResultUnknownError())
      .mockRejectedValueOnce(new ApiResponseError('conflict', 409, 'A000001', { reason: 'NODE_NAME_CONFLICT', requestId: 'ref' }))
      .mockRejectedValueOnce(new EmptyFileResultUnknownError());
    mount();
    const pending = begin();
    await submit();
    await submit({ ...confirmed, name: 'draft.md' });
    expect(sessions[2].props.error).toEqual({ key: 'request.error.nameConflict', requestId: 'ref' });
    await submit({ ...confirmed, storageProvider: 'other' });
    expect(mocks.lookup).not.toHaveBeenCalled();
    await submit();
    const requests = mocks.create.mock.calls.map(call => call[0]);
    expect(new Set(requests.map(request => request.clientOperationId)).size).toBe(3);
    expect(mocks.lookup).toHaveBeenCalledOnce();
    expect(mocks.lookup.mock.calls[0][0]).toEqual(requests[0]);
    expect(mocks.lookup.mock.invocationCallOrder[0]).toBeLessThan(mocks.ensureAvailable.mock.invocationCallOrder[3]);
    expect(requests[3]).toEqual(requests[0]);
    await expect(pending).resolves.toEqual(savedNode);
  });

  it('never resubmits a known commit after another window changed the file, even if its record disappears', async () => {
    mocks.create.mockRejectedValueOnce(new EmptyFileChangedError('changed'));
    mocks.lookup.mockRejectedValueOnce(new EmptyFileResultUnknownError());
    mount();
    const pending = begin();
    await submit();
    expect(sessions[1].props).toMatchObject({ canCheckResult: true, error: { key: 'files.create.changed', requestId: 'changed' } });
    await submit();
    await submit();
    expect(sessions[3].props.error?.key).toBe('files.create.changed');
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.create).toHaveBeenCalledOnce();
    await act(async () => { sessions[3].resolve({ type: 'cancel' }); await pending; });
    const next = begin();
    await submit();
    expect(mocks.create.mock.calls[1][0].clientOperationId).not.toBe(mocks.create.mock.calls[0][0].clientOperationId);
    await expect(next).resolves.toEqual(savedNode);
  });

  it.each(scopeChanges)('ignores a late confirmation after changing $label', async scope => {
    mount();
    const pending = begin();
    await act(async () => { await Promise.resolve(); });
    mocks.userId = scope.accountScope === 'user:8' ? 8 : 7;
    act(() => { renderer?.update(<Probe libraryId={scope.libraryId} accountScope={scope.accountScope} />); });
    expect(sessions[0].cancel).toHaveBeenCalledOnce();
    expect(subscriptions[0].unsubscribe).toHaveBeenCalledOnce();
    await act(async () => { await pending; });
    await expect(pending).resolves.toBeNull();
    sessions[0].updateProps.mockClear();

    await act(async () => { subscriptions[0].notify(); sessions[0].resolve(confirmed); await pending; });
    expect(sessions[0].updateProps).not.toHaveBeenCalled();
    expect(mocks.ensureAvailable).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
    await expect(pending).resolves.toBeNull();

    const reopened = begin();
    expect(sessions).toHaveLength(2);
    await act(async () => { sessions[1].resolve({ type: 'cancel' }); await reopened; });
  });

  it.each(scopeChanges)('ignores a late availability result after changing $label', async scope => {
    const health = deferred<StorageProviderAvailability>();
    mocks.ensureAvailable.mockReturnValueOnce(health.promise);
    mount();
    const pending = begin();
    await act(async () => { await Promise.resolve(); });
    await act(async () => { sessions[0].resolve(confirmed); });
    expect(mocks.ensureAvailable).toHaveBeenCalledOnce();
    mocks.userId = scope.accountScope === 'user:8' ? 8 : 7;
    act(() => { renderer?.update(<Probe libraryId={scope.libraryId} accountScope={scope.accountScope} />); });

    await act(async () => { health.resolve(available); await pending; });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
    expect(sessions).toHaveLength(1);
    await expect(pending).resolves.toBeNull();
  });

  it('keeps a replacement session busy when an earlier creation finishes', async () => {
    const creation = deferred<typeof savedNode>();
    mocks.create.mockReturnValueOnce(creation.promise);
    mount();
    const pending = begin();
    await submit();
    const current = mocks.create.mock.calls[0][1];
    expect(current()).toBe(true);
    mocks.userId = 8;
    act(() => { renderer?.update(<Probe accountScope="user:8" />); });
    const next = begin();
    expect(current()).toBe(false);
    await act(async () => { creation.resolve(savedNode); await pending; });
    await expect(pending).resolves.toBeNull();
    await expect(show(20)).resolves.toBeNull();
    expect(sessions).toHaveLength(2);
    expect(mocks.success).not.toHaveBeenCalled();
    await act(async () => { sessions[1].resolve({ type: 'cancel' }); await next; });
  });

  it.each(['token', 'backend', 'user', 'unmount'])('stops a delayed retry lookup after a change to %s', async change => {
    const lookup = deferred<null>();
    mocks.create.mockRejectedValueOnce(new EmptyFileResultUnknownError());
    mocks.lookup.mockReturnValueOnce(lookup.promise);
    mount();
    const pending = begin();
    await submit();
    await submit();
    expect(mocks.lookup).toHaveBeenCalledOnce();
    if (change === 'token') mocks.token = 'replacement';
    if (change === 'backend') mocks.backend = 'https://replacement.invalid';
    if (change === 'user') mocks.userId = 8;
    if (change === 'unmount') act(() => { renderer?.unmount(); renderer = undefined; });
    expect(mocks.lookup.mock.calls[0][1]()).toBe(false);
    await act(async () => { lookup.resolve(null); await pending; });
    expect(mocks.ensureAvailable).toHaveBeenCalledOnce();
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.success).not.toHaveBeenCalled();
    expect(sessions).toHaveLength(2);
    await expect(pending).resolves.toBeNull();
  });

  it('unsubscribes on unmount and ignores delayed provider, health and confirmation callbacks', async () => {
    const providers = deferred<ProviderListResponse>();
    mocks.fetchProviders.mockReturnValueOnce(providers.promise);
    mount();
    const pending = begin();
    act(() => { renderer?.unmount(); renderer = undefined; });
    expect(sessions[0].cancel).toHaveBeenCalledOnce();
    expect(subscriptions[0].unsubscribe).toHaveBeenCalledOnce();
    await act(async () => { await pending; });
    await expect(pending).resolves.toBeNull();

    await act(async () => {
      providers.resolve(providerData);
      subscriptions[0].notify();
      sessions[0].resolve(confirmed);
      await pending;
    });
    expect(sessions[0].updateProps).not.toHaveBeenCalled();
    expect(mocks.ensureAvailable).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    await expect(pending).resolves.toBeNull();
  });
});
