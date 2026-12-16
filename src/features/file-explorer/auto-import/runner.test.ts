import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_CONFIG } from '@/config/api';
import { runDirectUpload } from '@/modules/upload-center/services/upload-direct';
import { uploadManager } from '@/utils/uploadManager';
import { runAutoImportTick } from './runner';

vi.mock('@/modules/upload-center/services/upload-direct', () => ({ runDirectUpload: vi.fn() }));

const staged = { name: 'example.jpg', size: 12, localPath: '/tmp/staged/example.jpg', relativePath: 'example.jpg' };
const claim = vi.fn();
const cleanup = vi.fn();
const onNodeCreated = vi.fn();
const initialServer = API_CONFIG.BASE_URL;
let session: string;

const tick = () => runAutoImportTick({ libraryId: 4, rootNodeId: 6, onNodeCreated });

beforeEach(() => {
  session = 'fixture-session';
  vi.stubGlobal('localStorage', {
    getItem(key: string) {
      if (key === 'app-auto-import-enabled') return 'true';
      if (key === 'AUTH_TOKEN') return JSON.stringify(session);
      return null;
    },
  });
  vi.stubGlobal('window', { electronAPI: { claimAutoImportFiles: claim, cleanupAutoImportStagedFile: cleanup } });
  claim.mockResolvedValue({ files: [staged] });
});

afterEach(() => {
  API_CONFIG.BASE_URL = initialServer;
  uploadManager.clearTaskRecords();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('automatic import ownership', () => {
  it('protects the staged original when the account changes while claiming it', async () => {
    claim.mockImplementationOnce(async () => {
      session = 'replacement';
      return { files: [staged] };
    });
    await tick();
    await vi.waitFor(() => expect(uploadManager.getSummary().failed).toBe(1));
    expect(runDirectUpload).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
    expect(uploadManager.retryTask(uploadManager.getTasks()[0].id)).toBeNull();
  });

  it('releases the original exactly once after a successful retry in a new batch', async () => {
    const receipt = { id: 25 };
    vi.mocked(runDirectUpload).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(receipt);
    await tick();
    await vi.waitFor(() => expect(uploadManager.getSummary().failed).toBe(1));
    expect(cleanup).not.toHaveBeenCalled();
    const retry = uploadManager.retryTask(uploadManager.getTasks()[0].id);
    expect(await retry?.terminal).toBe('completed');
    expect(cleanup).toHaveBeenCalledOnce();
    expect(cleanup).toHaveBeenCalledWith(staged.localPath);
    expect(onNodeCreated).toHaveBeenCalledOnce();
    expect(onNodeCreated).toHaveBeenCalledWith(receipt);
  });

  it('keeps the original server binding on retries', async () => {
    vi.mocked(runDirectUpload).mockRejectedValueOnce(new Error('offline'));
    await tick();
    await vi.waitFor(() => expect(uploadManager.getSummary().failed).toBe(1));
    API_CONFIG.BASE_URL = 'https://replacement.example.test/api';
    const retry = uploadManager.retryTask(uploadManager.getTasks()[0].id);
    expect(await retry?.terminal).toBe('failed');
    expect(runDirectUpload).toHaveBeenCalledOnce();
    expect(cleanup).not.toHaveBeenCalled();
  });

  it.each([true, false])('only delivers a receipt to the original session (changed=%s)', async changed => {
    const receipt = { id: 16 };
    vi.mocked(runDirectUpload).mockImplementationOnce(async () => {
      if (changed) session = 'replacement';
      return receipt;
    });
    await tick();
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledWith(staged.localPath));
    expect(runDirectUpload).toHaveBeenCalledWith(expect.objectContaining({ libraryId: 4, parentId: 6 }));
    if (changed) expect(onNodeCreated).not.toHaveBeenCalled();
    else expect(onNodeCreated).toHaveBeenCalledWith(receipt);
  });
});
