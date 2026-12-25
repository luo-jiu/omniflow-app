import type { WebContentsView } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import type { OwnedCapturedResource } from '../capture/state/resource-state-store'
import { writeMseSpoolSnapshot } from '../processing/mse-spool'
import { acknowledgeSavedMseTracks, createCaptureFrames } from './capture-frames'

vi.mock('../processing/mse-spool', () => ({ writeMseSpoolSnapshot: vi.fn() }))

const resourceKey = 'mse-stream:a'
const tabId = 'tab'

function fixture() {
  const track: OwnedCapturedResource = {
    id: 'track', tabId, resourceKey, capturedAt: 1, source: 'probe', kind: 'media', url: '',
    resourceType: 'mse-stream', capturedIncarnation: 1, capturedNavigationGeneration: 1,
    capturedPageOrigin: null, capturedWebContentsId: 1,
  }
  const executeJavaScript = vi.fn(async () => ({
    resourceKey, fileName: 'untrusted.exe', mimeType: 'audio/mp4', base64: 'eA==',
    spoolBytes: 4, spoolRevision: 2, mseExportOffset: 1, mseRevision: 3,
  }))
  const view = { webContents: { executeJavaScript, isDestroyed: () => false } } as unknown as WebContentsView
  const getMseTrack = vi.fn<() => OwnedCapturedResource | null>(() => track)
  const get = vi.fn(async () => ({
    resourceKey, tabId, bytesWritten: 8, revision: 3, fileName: 'track', directoryPath: 'dir', filePath: 'spool', updatedAt: 1,
  }))
  const create = vi.fn(async () => ({
    leaseId: 'lease', path: 'snapshot', metadata: { fileName: 'file', purpose: 'test', sizeBytes: 4 },
  }))
  const release = vi.fn<(id: string) => Promise<boolean>>().mockResolvedValue(true)
  const pendingMseWrites = vi.fn(async () => {})
  const frames = createCaptureFrames({
    getRuntime: () => ({ getMseTrack }), getEmbeddedBrowserView: () => view, pendingMseWrites,
    embeddedBrowserMseSpoolStore: { get }, getEmbeddedBrowserStagedOutputLeaseStore: () => ({ create, release }),
  })
  return { frames, view, getMseTrack, pendingMseWrites, create, release, get, executeJavaScript }
}

describe('captured frame snapshots', () => {
  it('rechecks the track after waiting for the page write and skips a retired owner', async () => {
    const f = fixture()
    f.pendingMseWrites.mockImplementationOnce(async () => { f.getMseTrack.mockReturnValue(null) })
    expect(await f.frames.extractEmbeddedBrowserResourceFromFrames(tabId, f.view, resourceKey)).toBeNull()
    expect(f.pendingMseWrites).toHaveBeenCalledWith(tabId)
    expect(f.get).toHaveBeenCalledOnce()
    expect(f.create).not.toHaveBeenCalled()
  })

  it('writes the selected prefix using the container extension and releases a failed lease', async () => {
    const f = fixture()
    vi.mocked(writeMseSpoolSnapshot).mockRejectedValueOnce(new Error('write failed'))
    await expect(f.frames.extractEmbeddedBrowserMseResourceFromFrames(tabId, f.view, resourceKey)).rejects.toThrow('write failed')
    expect(f.create).toHaveBeenCalledWith({ fileName: 'buffered-track.m4a', ownerTaskId: tabId, purpose: 'mse-capture-snapshot' })
    expect(writeMseSpoolSnapshot).toHaveBeenLastCalledWith('spool', 'snapshot', 4, Buffer.from('x'), 1)
    expect(f.release).toHaveBeenCalledWith('lease')
  })

  it('releases every snapshot despite one rejected cleanup and never clears a shortened pair', async () => {
    const f = fixture()
    f.release.mockRejectedValueOnce(new Error('release failed'))
    await f.frames.releaseMseSnapshots(['a', 'b'].map(id => ({ fileName: id, mseSnapshotLeaseId: id })))
    expect(f.release.mock.calls).toEqual([['a'], ['b']])
    const track = { resourceKey, mseRevision: 3 }
    await acknowledgeSavedMseTracks(f.view, [track, { resourceKey: 'mse-stream:b', mseRevision: 1, mseExportOffset: 1 }], true)
    expect(f.executeJavaScript).not.toHaveBeenCalled()
    await acknowledgeSavedMseTracks(f.view, [track], true)
    expect(f.executeJavaScript).toHaveBeenCalledWith(expect.stringContaining('[{"resourceKey":"mse-stream:a","revision":3}], true)'), true)
  })
})
