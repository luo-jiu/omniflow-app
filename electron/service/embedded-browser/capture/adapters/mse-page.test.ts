import { describe, expect, it, vi } from 'vitest'

import { installMseRuntime } from '../../cat-catch-port/mse/runtime'
import { createMsePlayerControl } from './mse-player-control'
import { installMsePageAdapter, type InstallMsePageAdapterInput } from './mse-page'

class FakeSourceBuffer {
  readonly appended: unknown[] = []

  appendBuffer(value: unknown) {
    this.appended.push(value)
  }
}

class FakeMediaSource {
  addSourceBuffer(mimeType?: string) {
    void mimeType
    return new FakeSourceBuffer()
  }

  endOfStream() {}
}

class FakeMediaElement extends EventTarget {
  readonly HAVE_CURRENT_DATA = 2
  src = 'blob:fixture'
  srcObject = null
  get currentSrc() { return this.src }
  paused = false
  muted = false
  ended = false
  seeking = false
  readyState = 4
  isConnected = true
  preview = false
  visible = true
  duration = 200
  currentTime = 62
  ranges = [[0, 10], [60, 90]]
  get buffered() {
    const ranges = this.ranges
    return { length: ranges.length, start: (i: number) => ranges[i][0], end: (i: number) => ranges[i][1] }
  }
  get seekable() { return this.buffered }
  getAttribute() { return this.src }
  checkVisibility() { return this.visible }
  getBoundingClientRect() { return { left: 20, top: 30, right: 340, bottom: 210, width: 320, height: 180 } }
  closest() { return this.preview ? {} : null }
  trigger(type: string) { this.dispatchEvent(new Event(type)) }
  play = vi.fn(async () => { this.paused = false; this.trigger('play') })
}

function pageWithPlayers(...elements: FakeMediaElement[]) {
  let click: ((event: unknown) => void) | undefined
  const controls = vi.fn()
  const prefs = {
    autoDownloadOnComplete: false, autoSeekToBufferedEnd: true, muteWhileAutoSeeking: true, clearCacheOnComplete: false,
    manualFileName: '', regexRule: '', regexWarning: '', restartAlwaysFromBeginning: false,
    saveEveryGigabyte: false, selectorRule: '', selectorWarning: '', trimExtraMediaHeaders: false,
  }
  const adapter = installMsePageAdapter({
    arrayBufferToBase64: buffer => Buffer.from(buffer).toString('base64'),
    combineArrayBuffers: buffers => Uint8Array.from(Buffer.concat(buffers.map(buffer => Buffer.from(buffer)))).buffer,
    document: {
      querySelectorAll: () => elements, addEventListener: (_type: string, listener: typeof click) => { click = listener },
      removeEventListener: () => { click = undefined },
    } as unknown as Document,
    emitCapture: vi.fn(), emitControl: controls, guessExtension: () => 'mp4', hostProbe: {},
    installRuntime: installMseRuntime, preferences: prefs, resolveFileName: () => 'fixture',
    scope: { ArrayBuffer, Blob, Element: FakeMediaElement, HTMLMediaElement: FakeMediaElement, MediaSource: FakeMediaSource,
      innerHeight: 600, innerWidth: 800, Uint8Array, setTimeout, clearTimeout } as unknown as InstallMsePageAdapterInput['scope'],
  })
  return { adapter, controls, prefs, click(media: FakeMediaElement, trusted = true) {
    click?.({ isTrusted: trusted, button: 0, composedPath: () => [media], preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() })
  } }
}

describe('MSE page adapter', () => {
  it('mse.auto-download-after-flush', () => {
    const controls: Array<Record<string, unknown>> = []
    const timers = vi.fn(() => 1)
    const adapter = installMsePageAdapter({
      arrayBufferToBase64: (buffer) => Buffer.from(buffer).toString('base64'),
      combineArrayBuffers: (buffers) => {
        const combined = new Uint8Array(buffers.reduce((total, buffer) => total + buffer.byteLength, 0))
        let offset = 0
        for (const buffer of buffers) {
          const bytes = new Uint8Array(buffer)
          combined.set(bytes, offset)
          offset += bytes.byteLength
        }
        return combined.buffer
      },
      emitCapture: vi.fn(),
      emitControl: (payload) => controls.push(payload),
      guessExtension: () => 'mp4',
      hostProbe: {},
      installRuntime: (runtimeInput) => installMseRuntime({
        ...runtimeInput,
        flushThresholdBytes: 4,
      }),
      preferences: {
        autoDownloadOnComplete: true,
        autoSeekToBufferedEnd: false,
        clearCacheOnComplete: false,
        manualFileName: '',
        regexRule: '',
        regexWarning: '',
        restartAlwaysFromBeginning: false,
        saveEveryGigabyte: false,
        selectorRule: '',
        selectorWarning: '',
        trimExtraMediaHeaders: true,
      },
      resolveFileName: () => 'fixture',
      scope: {
        ArrayBuffer,
        Blob,
        MediaSource: FakeMediaSource,
        URL: {
          createObjectURL: () => 'blob:fixture',
          revokeObjectURL: vi.fn(),
        },
        Uint8Array,
        location: { href: 'https://page.example/watch' },
        setTimeout: timers,
      } as unknown as InstallMsePageAdapterInput['scope'],
    })

    const mediaSource = new FakeMediaSource()
    const sourceBuffer = mediaSource.addSourceBuffer('video/mp4')
    sourceBuffer.appendBuffer(new Uint8Array([1, 2, 3, 4]).buffer)
    mediaSource.endOfStream()
    mediaSource.endOfStream()

    expect(controls).toEqual([
      expect.objectContaining({ event: 'mse-flush', resourceKey: expect.stringMatching(/^mse-stream:/) }),
      expect.objectContaining({ event: 'mse-complete', resourceKey: expect.stringMatching(/^mse-stream:/) }),
    ])
    expect(timers).not.toHaveBeenCalledWith(expect.anything(), 500)
    adapter.dispose()
  })

  it('mse.cross-flush-header-trim', async () => {
    const controls: Array<Record<string, unknown>> = []
    const adapter = installMsePageAdapter({
      arrayBufferToBase64: (buffer) => Buffer.from(buffer).toString('base64'),
      combineArrayBuffers: (buffers) => {
        const combined = new Uint8Array(buffers.reduce((total, buffer) => total + buffer.byteLength, 0))
        let offset = 0
        for (const buffer of buffers) {
          const bytes = new Uint8Array(buffer)
          combined.set(bytes, offset)
          offset += bytes.byteLength
        }
        return combined.buffer
      },
      emitCapture: vi.fn(),
      emitControl: (payload) => controls.push(payload),
      guessExtension: () => 'mp4',
      hostProbe: {},
      installRuntime: (runtimeInput) => installMseRuntime({
        ...runtimeInput,
        flushThresholdBytes: 4,
      }),
      preferences: {
        autoDownloadOnComplete: false,
        autoSeekToBufferedEnd: false,
        clearCacheOnComplete: false,
        manualFileName: '',
        regexRule: '',
        regexWarning: '',
        restartAlwaysFromBeginning: false,
        saveEveryGigabyte: false,
        selectorRule: '',
        selectorWarning: '',
        trimExtraMediaHeaders: true,
      },
      resolveFileName: () => 'fixture',
      scope: {
        ArrayBuffer,
        Blob,
        MediaSource: FakeMediaSource,
        URL: {
          createObjectURL: () => 'blob:fixture',
          revokeObjectURL: vi.fn(),
        },
        Uint8Array,
        location: { href: 'https://page.example/watch' },
        setTimeout: vi.fn(),
      } as unknown as InstallMsePageAdapterInput['scope'],
    })

    const mediaSource = new FakeMediaSource()
    const sourceBuffer = mediaSource.addSourceBuffer('video/mp4')
    sourceBuffer.appendBuffer(new Uint8Array([1, 2, 3, 4]).buffer)
    sourceBuffer.appendBuffer(new Uint8Array([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 5]).buffer)

    const flushes = controls.filter(control => control.event === 'mse-flush')
    expect(flushes).toHaveLength(2)
    expect(Buffer.concat(flushes.map(part => Buffer.from(String(part.base64), 'base64'))))
      .toEqual(Buffer.from([1, 2, 3, 4, 0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 5]))
    expect(flushes.every(part => !('trimBeforeHeader' in part))).toBe(true)
    const key = String(flushes[0].resourceKey)
    expect(await adapter.readResource(key)).toMatchObject({ spoolBytes: 13, mseExportOffset: 4 })
    adapter.dispose()
  })

  it('mse.snapshot-header-trim', async () => {
    const input: InstallMsePageAdapterInput = {
      arrayBufferToBase64: (buffer) => Buffer.from(buffer).toString('base64'),
      combineArrayBuffers: (buffers) => {
        const combined = new Uint8Array(buffers.reduce((total, buffer) => total + buffer.byteLength, 0))
        let offset = 0
        for (const buffer of buffers) {
          const bytes = new Uint8Array(buffer)
          combined.set(bytes, offset)
          offset += bytes.byteLength
        }
        return combined.buffer
      },
      emitCapture: vi.fn(),
      emitControl: vi.fn(),
      guessExtension: () => 'webm',
      hostProbe: {},
      installRuntime: (runtimeInput) => installMseRuntime({
        ...runtimeInput,
        createStreamId: () => 'webm-drain',
        flushThresholdBytes: 16,
      }),
      preferences: {
        autoDownloadOnComplete: false,
        autoSeekToBufferedEnd: false,
        clearCacheOnComplete: false,
        manualFileName: '',
        regexRule: '',
        regexWarning: '',
        restartAlwaysFromBeginning: false,
        saveEveryGigabyte: false,
        selectorRule: '',
        selectorWarning: '',
        trimExtraMediaHeaders: true,
      },
      resolveFileName: () => 'fixture',
      scope: {
        ArrayBuffer,
        Blob,
        MediaSource: FakeMediaSource,
        URL: {
          createObjectURL: () => 'blob:fixture',
          revokeObjectURL: vi.fn(),
        },
        Uint8Array,
        location: { href: 'https://page.example/watch' },
        setTimeout: vi.fn(),
      } as unknown as InstallMsePageAdapterInput['scope'],
    }
    const adapter = installMsePageAdapter(input)

    const mediaSource = new FakeMediaSource()
    const sourceBuffer = mediaSource.addSourceBuffer('video/webm')
    sourceBuffer.appendBuffer(new Uint8Array([1, 2, 3, 4]).buffer)
    adapter.runtime.flush()
    sourceBuffer.appendBuffer(new Uint8Array([0x1A, 0x45, 0xDF, 0xA3, 5]).buffer)

    const snapshot = await adapter.readResource('mse-stream:webm-drain')
    expect(snapshot).toMatchObject({
      base64: Buffer.from([0x1A, 0x45, 0xDF, 0xA3, 5]).toString('base64'),
      spoolBytes: 4, mseExportOffset: 4,
    })
    expect(await adapter.readResource('mse-stream:webm-drain')).toEqual(snapshot)
    input.preferences.trimExtraMediaHeaders = false
    expect(await adapter.readResource('mse-stream:webm-drain')).toMatchObject({ ...snapshot, mseExportOffset: 0 })
    adapter.dispose()
  })

  it('mse.auto-buffer-seek-uses-current-range', () => {
    const movie = new FakeMediaElement(), inlinePreview = new FakeMediaElement()
    const { adapter, controls, click } = pageWithPlayers(movie, inlinePreview)
    try {
      expect(adapter.getState()).toMatchObject({ playerCandidateCount: 2, playerTargetStatus: 'idle' })
      expect(adapter.setPlayerTargetMode('auto')).toBe(false)
      expect(adapter.setPlayerTargetMode('pick')).toBe(true)
      click(movie, false)
      expect(adapter.getState().playerTargetStatus).toBe('picking')
      click(movie)
      expect(adapter.getState().playerTargetStatus).toBe('picked')
      movie.trigger('progress')
      expect(movie.currentTime).toBe(62)
      expect(movie.muted).toBe(false)
      expect(adapter.setPlayerTargetMode('confirm')).toBe(true)
      expect(movie.muted).toBe(true)
      expect(movie.currentTime).toBe(85)
      movie.trigger('progress')
      inlinePreview.trigger('progress')
      expect(movie.currentTime).toBe(85)
      expect(inlinePreview.currentTime).toBe(62)
      expect(inlinePreview.muted).toBe(false)
      movie.trigger('seeking')
      movie.trigger('seeked')
      movie.currentTime = 88
      movie.trigger('progress')
      expect(movie.currentTime).toBe(88)
      movie.currentTime = 22
      movie.trigger('progress')
      expect(movie.currentTime).toBe(22)
      expect(adapter.getState().playerTargetStatus).toBe('released')
      expect(movie.muted).toBe(false)
      expect(controls.mock.calls).toEqual([[{ event: 'mse-player-change' }], [{ event: 'mse-player-change' }]])
    } finally { adapter.dispose() }
  })

  it('accelerates a playing target on its first lock, without waiting for another progress event', () => {
    const movie = new FakeMediaElement()
    const { adapter } = pageWithPlayers(movie)
    try {
      expect(adapter.setPlayerTargetMode('auto')).toBe(true)
      expect(movie.currentTime).toBe(85)
      expect(movie.muted).toBe(true)
    } finally { adapter.dispose() }
  })

  it('counts an initializing player and notifies the host once its restored position is ready', () => {
    const movie = new FakeMediaElement(), preview = new FakeMediaElement()
    preview.visible = false
    movie.readyState = 0
    const { adapter, controls } = pageWithPlayers(movie, preview)
    try {
      expect(adapter.getState()).toMatchObject({ playerCandidateCount: 1, playerCandidatesPending: true })
      preview.visible = true
      expect(adapter.getState().playerCandidateCount).toBe(2)
      preview.visible = false
      movie.seeking = true
      movie.readyState = 2
      expect(adapter.getState().playerCandidatesPending).toBe(true)
      expect(adapter.setPlayerTargetMode('auto')).toBe(false)
      movie.trigger('loadeddata')
      expect(controls).not.toHaveBeenCalled()
      movie.seeking = false
      movie.trigger('seeked')
      movie.trigger('canplay')
      expect(controls).toHaveBeenCalledTimes(1)
      expect(adapter.getState()).toMatchObject({ playerCandidateCount: 1, playerCandidatesPending: false })
      expect(adapter.setPlayerTargetMode('auto')).toBe(true)
      expect(movie.currentTime).toBe(85)
      movie.currentTime = 62
      movie.trigger('seeking')
      expect(adapter.getState().playerTargetStatus).toBe('released')
      expect(preview.currentTime).toBe(62)
    } finally { adapter.dispose() }
  })

  it('stops watching a loading candidate when capture is disabled', () => {
    const movie = new FakeMediaElement()
    movie.readyState = 0
    const { adapter, controls } = pageWithPlayers(movie)
    try {
      expect(adapter.getState().playerCandidatesPending).toBe(true)
      adapter.setCaptureEnabled(false)
      movie.readyState = 4
      movie.trigger('canplay')
      expect(controls).not.toHaveBeenCalled()
      expect(movie.currentTime).toBe(62)
      expect(movie.muted).toBe(false)
    } finally { adapter.dispose() }
  })

  it('preserves mute preferences, pauses jumps and relinquishes manual seeking or replaced players', () => {
    const movie = new FakeMediaElement(), preview = new FakeMediaElement()
    preview.preview = true
    movie.paused = true
    const { adapter, prefs } = pageWithPlayers(movie, preview)
    try {
      expect(adapter.getState().playerCandidateCount).toBe(1)
      expect(adapter.setPlayerTargetMode('auto')).toBe(true)
      movie.trigger('pause')
      movie.trigger('progress')
      expect(movie.muted).toBe(false)
      expect(movie.currentTime).toBe(62)
      movie.paused = false
      movie.trigger('play')
      expect(movie.muted).toBe(true)
      movie.muted = false
      movie.trigger('volumechange')
      adapter.syncPlayerPreferences()
      expect(movie.muted).toBe(false)
      movie.currentTime = 34
      movie.trigger('seeking')
      expect(adapter.getState().playerTargetStatus).toBe('released')
      movie.currentTime = 62
      movie.muted = true
      expect(adapter.setPlayerTargetMode('auto')).toBe(true)
      adapter.setPlayerTargetMode('off')
      expect(movie.muted).toBe(true)
      movie.muted = false
      expect(adapter.setPlayerTargetMode('auto')).toBe(true)
      prefs.muteWhileAutoSeeking = false
      adapter.syncPlayerPreferences()
      expect(movie.muted).toBe(false)
      prefs.muteWhileAutoSeeking = true
      adapter.syncPlayerPreferences()
      expect(movie.muted).toBe(true)
      movie.src = 'blob:replacement'
      movie.trigger('loadedmetadata')
      expect(movie.muted).toBe(false)
      expect(adapter.getState().playerTargetStatus).toBe('released')
      expect(adapter.setPlayerTargetMode('auto')).toBe(true)
      movie.isConnected = false
      movie.trigger('progress')
      expect(adapter.getState().playerTargetStatus).toBe('released')
      expect(movie.muted).toBe(false)
      expect(preview.muted).toBe(false)
    } finally { adapter.dispose() }
  })

  it('checks clipping through ancestor frames before automatically controlling a guest player', () => {
    const movie = new FakeMediaElement()
    const changed = vi.fn(), disconnect = vi.fn()
    let deliver!: (entries: unknown[]) => void
    const scope = { HTMLMediaElement: FakeMediaElement, innerHeight: 600, innerWidth: 800,
      IntersectionObserver: class {
        constructor(callback: typeof deliver) { deliver = callback }
        observe() {}
        disconnect = disconnect
      },
    } as unknown as typeof globalThis
    const ctl = createMsePlayerControl(scope, { defaultView: { parent: {}, removeEventListener: vi.fn() },
      querySelectorAll: () => [movie] } as unknown as Document,
    { autoSeekToBufferedEnd: true, restartAlwaysFromBeginning: false }, changed)
    const report = (visible: boolean) => deliver([{ target: movie, isIntersecting: visible,
      intersectionRect: { width: visible ? 80 : 0, height: visible ? 60 : 0 } }])
    expect(ctl.getState()).toMatchObject({ playerCandidatesPending: true, playerCandidateCount: 0 })
    report(false)
    expect(ctl.getState()).toMatchObject({ playerCandidatesPending: false, playerCandidateCount: 0 })
    expect(ctl.setMode('auto')).toBe(false)
    report(true)
    report(true)
    expect(changed).toHaveBeenCalledTimes(2)
    movie.duration = 90
    expect(ctl.setMode('auto')).toBe(true)
    movie.trigger('timeupdate')
    expect(movie.currentTime).toBe(62)
    expect(movie.muted).toBe(false)
    movie.duration = 200
    movie.trigger('timeupdate')
    expect(movie.muted).toBe(true)
    movie.currentTime = 92
    movie.trigger('timeupdate')
    expect(ctl.getState().playerTargetStatus).toBe('released')
    expect(movie.muted).toBe(false)
    ctl.setEnabled(false)
    expect(disconnect).toHaveBeenCalledOnce()
    expect(ctl.getState()).toMatchObject({ playerCandidatesPending: false, playerCandidateCount: 0 })
  })

  it('accepts a click through a custom control layer only when the video under the pointer is unambiguous', () => {
    const movie = new FakeMediaElement(), other = new FakeMediaElement()
    const listeners = new Map<string, (event: unknown) => void>()
    const behind = [movie, other]
    const ctl = createMsePlayerControl({ Element: FakeMediaElement, HTMLMediaElement: FakeMediaElement,
      innerHeight: 600, innerWidth: 800 } as unknown as typeof globalThis, {
      elementsFromPoint: () => behind, querySelectorAll: () => [movie, other],
      addEventListener: (type: string, fn: (event: unknown) => void) => { listeners.set(type, fn) },
      removeEventListener: (type: string) => { listeners.delete(type) },
    } as unknown as Document, { autoSeekToBufferedEnd: true, restartAlwaysFromBeginning: false }, vi.fn())
    const event = { type: 'click', isPrimary: true, isTrusted: true, button: 0, detail: 1,
      preventDefault: vi.fn(), stopImmediatePropagation: vi.fn(), composedPath: () => [] }
    ctl.setMode('pick')
    listeners.get('click')!(event)
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(ctl.getState().playerTargetStatus).toBe('picking')
    behind.pop()
    listeners.get('pointerdown')!(event)
    listeners.get('click')!(event)
    expect(event.preventDefault).toHaveBeenCalledTimes(2)
    expect(listeners.size).toBe(0)
    expect(ctl.getState().playerTargetStatus).toBe('picked')
    expect(movie.muted).toBe(false)
    expect(ctl.setMode('confirm')).toBe(true)
    expect(movie.muted).toBe(true)
    ctl.setMode('off')
    expect(movie.muted).toBe(false)
  })

  it('mse.restart-only-selected-player', async () => {
    const movie = new FakeMediaElement(), other = new FakeMediaElement()
    const { adapter, prefs, click } = pageWithPlayers(movie, other)
    try {
      const track = new FakeMediaSource().addSourceBuffer('audio/mp4')
      track.appendBuffer(Uint8Array.of(42).buffer)
      const [before] = adapter.runtime.getSnapshot().streams
      prefs.restartAlwaysFromBeginning = true
      expect(adapter.restart()).toBe(false)
      adapter.setPlayerTargetMode('pick')
      click(movie)
      expect(adapter.setPlayerTargetMode('confirm')).toBe(true)
      expect(movie.currentTime).toBe(0)
      movie.trigger('seeked')
      movie.currentTime = 44
      movie.paused = true
      movie.trigger('pause')
      expect(await adapter.restart()).toBe(true)
      expect(movie.currentTime).toBe(0)
      expect(movie.play).toHaveBeenCalledOnce()
      expect(other.currentTime).toBe(62)
      expect(other.play).not.toHaveBeenCalled()
      expect(adapter.runtime.getSnapshot().streams).toEqual([before])
      expect(await adapter.readResource('mse-stream:' + before.streamId)).toMatchObject({ base64: 'Kg==' })
      adapter.setCaptureEnabled(false)
      expect(movie.muted).toBe(false)
      movie.trigger('play')
      movie.trigger('progress')
      expect(movie.currentTime).toBe(0)
      expect(adapter.restart()).toBe(false)
    } finally { adapter.dispose() }
  })

  it('reports refused playback, an unseekable start and a stalled seek without hanging', async () => {
    vi.useFakeTimers()
    const movie = new FakeMediaElement()
    const { adapter } = pageWithPlayers(movie)
    try {
      movie.paused = true
      expect(adapter.setPlayerTargetMode('auto')).toBe(true)
      movie.play.mockRejectedValueOnce(new Error('play refused'))
      expect(await adapter.restart()).toBe(false)
      expect(movie.currentTime).toBe(0)
      movie.ranges = [[40, 90]]
      movie.currentTime = 64
      expect(adapter.restart()).toBe(false)
      expect(movie.currentTime).toBe(64)
      movie.ranges = []
      expect(adapter.restart()).toBe(false)
      expect(movie.play).toHaveBeenCalledTimes(1)
      movie.ranges = [[0, 90]]
      movie.seeking = true
      movie.paused = false
      const result = adapter.restart()
      await vi.advanceTimersByTimeAsync(2500)
      expect(await result).toBe(false)
      const changed = adapter.restart()
      adapter.setCaptureEnabled(false)
      expect(await changed).toBe(false)
      expect(vi.getTimerCount()).toBe(0)
    } finally { adapter.dispose(); vi.useRealTimers() }
  })

  it('mse.confirmed-save-cleans-only-the-exact-track-revision', async () => {
    const prefs = {
      autoDownloadOnComplete: false, autoSeekToBufferedEnd: false, clearCacheOnComplete: true,
      manualFileName: '', regexRule: '', regexWarning: '', restartAlwaysFromBeginning: false,
      saveEveryGigabyte: false, selectorRule: '', selectorWarning: '', trimExtraMediaHeaders: true,
    }
    const controls: Array<Record<string, unknown>> = []
    const adapter = installMsePageAdapter({
      arrayBufferToBase64: buffer => Buffer.from(buffer).toString('base64'),
      combineArrayBuffers: buffers => Uint8Array.from(Buffer.concat(buffers.map(value => Buffer.from(value)))).buffer,
      emitCapture: vi.fn(), emitControl: value => controls.push(value), guessExtension: () => 'mp4',
      hostProbe: {}, installRuntime: installMseRuntime, preferences: prefs, resolveFileName: () => 'capture',
      scope: { ArrayBuffer, Blob, MediaSource: FakeMediaSource, Uint8Array, setTimeout } as unknown as InstallMsePageAdapterInput['scope'],
    })
    try {
      const source = new FakeMediaSource()
      const audio = source.addSourceBuffer('audio/mp4')
      const video = source.addSourceBuffer('video/mp4')
      audio.appendBuffer(Uint8Array.of(1).buffer)
      video.appendBuffer(Uint8Array.of(2).buffer)
      const [audioTrack, videoTrack] = adapter.runtime.getSnapshot().streams
      const key = 'mse-stream:' + audioTrack.streamId
      source.endOfStream()
      await new Promise(resolve => setTimeout(resolve, 1))
      expect(controls).toEqual([])
      expect((await adapter.readResource(key))?.base64).toBe('AQ==')
      // The user may cancel the dialog, or another append may arrive before a save finishes.
      audio.appendBuffer(Uint8Array.of(3).buffer)
      adapter.clearSavedTracks([{ resourceKey: key, revision: audioTrack.revision }])
      expect((await adapter.readResource(key))?.base64).toBe('AQM=')
      const latest = adapter.runtime.getSnapshot().streams[0]
      prefs.clearCacheOnComplete = false
      adapter.clearSavedTracks([{ resourceKey: key, revision: latest.revision }])
      expect(await adapter.readResource(key)).toBeTruthy()
      prefs.clearCacheOnComplete = true
      adapter.setCaptureEnabled(false)
      adapter.clearSavedTracks([{ resourceKey: key, revision: latest.revision }])
      expect(await adapter.readResource(key)).toBeNull()
      expect((await adapter.readResource('mse-stream:' + videoTrack.streamId))?.base64).toBe('Ag==')
      expect(controls).toEqual([expect.objectContaining({ event: 'mse-reset', removed: true, resourceKey: key })])
    } finally {
      adapter.dispose()
    }
  })

  it('mse.periodic-large-output', () => {
    const controls: Array<Record<string, unknown>> = []
    const adapter = installMsePageAdapter({
      arrayBufferToBase64: (buffer) => Buffer.from(buffer).toString('base64'),
      combineArrayBuffers: (buffers) => {
        const combined = new Uint8Array(buffers.reduce((total, buffer) => total + buffer.byteLength, 0))
        let offset = 0
        for (const buffer of buffers) {
          const bytes = new Uint8Array(buffer)
          combined.set(bytes, offset)
          offset += bytes.byteLength
        }
        return combined.buffer
      },
      emitCapture: vi.fn(),
      emitControl: (payload) => controls.push(payload),
      guessExtension: () => 'mp4',
      hostProbe: {},
      installRuntime: (runtimeInput) => installMseRuntime({
        ...runtimeInput,
        flushThresholdBytes: 4,
      }),
      largeOutputThresholdBytes: 4,
      preferences: {
        autoDownloadOnComplete: false,
        autoSeekToBufferedEnd: false,
        clearCacheOnComplete: false,
        manualFileName: '',
        regexRule: '',
        regexWarning: '',
        restartAlwaysFromBeginning: false,
        saveEveryGigabyte: true,
        selectorRule: '',
        selectorWarning: '',
        trimExtraMediaHeaders: true,
      },
      resolveFileName: () => 'fixture',
      scope: {
        ArrayBuffer,
        Blob,
        MediaSource: FakeMediaSource,
        URL: {
          createObjectURL: () => 'blob:fixture',
          revokeObjectURL: vi.fn(),
        },
        Uint8Array,
        location: { href: 'https://page.example/watch' },
        setTimeout: vi.fn(),
      } as unknown as InstallMsePageAdapterInput['scope'],
    })

    const mediaSource = new FakeMediaSource()
    const sourceBuffer = mediaSource.addSourceBuffer('video/mp4')
    sourceBuffer.appendBuffer(new Uint8Array([1, 2, 3, 4]).buffer)

    expect(controls).toEqual([
      expect.objectContaining({ event: 'mse-flush', resourceKey: expect.stringMatching(/^mse-stream:/) }),
      expect.objectContaining({ event: 'mse-save', resourceKey: expect.stringMatching(/^mse-stream:/) }),
    ])

    sourceBuffer.appendBuffer(new Uint8Array([5, 6, 7, 8]).buffer)
    expect(controls.filter(control => control.event === 'mse-save')).toHaveLength(2)
    expect(adapter.runtime.getSnapshot().streams).toHaveLength(1)
    expect(controls.filter(control => control.event === 'mse-save').map(control => control.checkpoint)).toEqual([1, 2])
    adapter.clear()
    sourceBuffer.appendBuffer(new Uint8Array([9, 10, 11, 12]).buffer)
    expect(controls.filter(control => control.event === 'mse-save')).toHaveLength(3)
    sourceBuffer.appendBuffer(Uint8Array.of(13).buffer)
    mediaSource.endOfStream()
    const saved = controls.filter(control => control.event === 'mse-save')
    expect(saved).toHaveLength(4)
    expect(new Set(saved.map(control => control.resourceKey)).size).toBe(2)
    expect(saved[3].checkpoint).toBeUndefined()
    adapter.dispose()
  })

  it('mse.periodic-large-output-uses-total-bytes', () => {
    const controls: Array<Record<string, unknown>> = []
    const adapter = installMsePageAdapter({
      arrayBufferToBase64: (buffer) => Buffer.from(buffer).toString('base64'),
      combineArrayBuffers: (buffers) => {
        const combined = new Uint8Array(buffers.reduce((total, buffer) => total + buffer.byteLength, 0))
        let offset = 0
        for (const buffer of buffers) {
          const bytes = new Uint8Array(buffer)
          combined.set(bytes, offset)
          offset += bytes.byteLength
        }
        return combined.buffer
      },
      emitCapture: vi.fn(),
      emitControl: (payload) => controls.push(payload),
      guessExtension: () => 'mp4',
      hostProbe: {},
      installRuntime: (runtimeInput) => installMseRuntime({
        ...runtimeInput,
        flushThresholdBytes: 12,
      }),
      largeOutputThresholdBytes: 10,
      preferences: {
        autoDownloadOnComplete: false,
        autoSeekToBufferedEnd: false,
        clearCacheOnComplete: false,
        manualFileName: '',
        regexRule: '',
        regexWarning: '',
        restartAlwaysFromBeginning: false,
        saveEveryGigabyte: true,
        selectorRule: '',
        selectorWarning: '',
        trimExtraMediaHeaders: true,
      },
      resolveFileName: () => 'fixture',
      scope: {
        ArrayBuffer,
        Blob,
        MediaSource: FakeMediaSource,
        URL: {
          createObjectURL: () => 'blob:fixture',
          revokeObjectURL: vi.fn(),
        },
        Uint8Array,
        location: { href: 'https://page.example/watch' },
        setTimeout: vi.fn(),
      } as unknown as InstallMsePageAdapterInput['scope'],
    })

    const mediaSource = new FakeMediaSource()
    const videoBuffer = mediaSource.addSourceBuffer('video/mp4')
    const audioBuffer = mediaSource.addSourceBuffer('audio/mp4')
    videoBuffer.appendBuffer(new Uint8Array([1, 2, 3, 4, 5, 6]).buffer)
    audioBuffer.appendBuffer(new Uint8Array([7, 8, 9, 10, 11, 12]).buffer)

    expect(controls.filter(control => control.event === 'mse-save')).toHaveLength(1)
    expect(controls.filter(control => control.event === 'mse-flush')).toHaveLength(2)
    adapter.dispose()
  })
})
