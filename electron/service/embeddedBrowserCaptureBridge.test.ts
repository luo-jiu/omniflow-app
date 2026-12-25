import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser/orchestration/embedded-browser-capture-runtime'
import { createBrowserResourceFetch } from './embeddedBrowserCaptureBridge'

const request = vi.hoisted(() => vi.fn())
vi.mock('./embeddedBrowserService', () => ({ getEmbeddedBrowserSession: () => ({ fetch: request }) }))
vi.mock('./embedded-browser/orchestration/embedded-browser-capture-runtime', () => ({}))
vi.mock('./embedded-browser/integrations/capture-settings-store', () => ({}))
vi.mock('./embedded-browser/processing/hls-preview', () => ({}))

const url = 'https://resource.invalid/sample'
const headers = { Range: 'bytes=0-10', Accept: 'text/plain', 'X-Private': 'fixture' }

describe('browser capture resource access', () => {
  beforeEach(() => {
    request.mockReset().mockResolvedValue(new Response())
  })

  it('blocks host schemes and forwards only the permitted headers without a capture grant', async () => {
    const fetchResource = createBrowserResourceFetch(() => null)('tab')
    for (const input of ['file:///fixture', 'omniflow-local-file://fixture', 'app://fixture']) {
      expect((await fetchResource(input)).status).toBe(400)
    }
    expect(request).not.toHaveBeenCalled()
    await fetchResource(url, { headers })
    expect(request).toHaveBeenCalledOnce()
    expect(Object.fromEntries(request.mock.calls[0][1].headers)).toEqual({ range: 'bytes=0-10', accept: 'text/plain' })
  })

  it('rechecks the seed URL and current runtime for each fragment', async () => {
    const access = {
      redeem: vi.fn(() => ({ resource: { url } })),
      fetch: vi.fn().mockResolvedValue({ response: new Response() }),
    }
    let runtime: EmbeddedBrowserCaptureRuntime | null = {
      resolveResourceIdByUrl: () => undefined, access,
    } as unknown as EmbeddedBrowserCaptureRuntime
    const fetchResource = createBrowserResourceFetch(() => runtime)('tab', ' seed ')
    await fetchResource(url, { headers })
    expect(access.fetch).toHaveBeenCalledWith(expect.objectContaining({
      purpose: 'resource-download', resourceId: 'seed', tabId: 'tab', range: 'bytes=0-10',
    }))
    await fetchResource(url + '/mismatch')
    runtime = null
    await fetchResource(url)
    expect(access.redeem).toHaveBeenCalledTimes(2)
    expect(access.fetch).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('prevents a preview from replaying a non-GET request and keeps the final URL on success', async () => {
    const access = {
      redeem: vi.fn().mockReturnValueOnce({ resource: { method: 'POST' } }).mockReturnValue({ resource: { method: 'GET' } }),
      fetch: vi.fn().mockResolvedValue({ response: new Response(), finalUrl: url + '/final' }),
    }
    const runtime = { resolveResourceIdByUrl: () => 'record', access } as unknown as EmbeddedBrowserCaptureRuntime
    const preview = createBrowserResourceFetch(() => runtime)('tab', undefined, true)
    expect((await preview(url)).status).toBe(405)
    expect(access.fetch).not.toHaveBeenCalled()
    expect((await preview(url)).url).toBe(url + '/final')
    expect(access.fetch).toHaveBeenCalledWith(expect.objectContaining({ resourceId: 'record', mediaPreview: true }))
    expect(request).not.toHaveBeenCalled()
  })
})
