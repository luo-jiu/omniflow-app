import type { PlayerTargetMode, PlayerTargetStatus } from '../../../embeddedBrowserCatchToolkitPageBridge'

type PlayerPreferences = {
  autoSeekToBufferedEnd: boolean
  muteWhileAutoSeeking?: boolean
  restartAlwaysFromBeginning: boolean
}

/** Self-contained because the production probe serializes this function into the guest document. */
export function createMsePlayerControl(
  scope: typeof globalThis,
  doc: Document | undefined,
  preferences: PlayerPreferences,
  onChange: () => void,
) {
  let status: PlayerTargetStatus = 'idle'
  let player: HTMLMediaElement | undefined
  let originalObject: HTMLMediaElement['srcObject']
  let declaredSource = ''
  let loadedSource = ''
  let observer: MutationObserver | undefined
  let expectedSeek: number | undefined
  let observedMuted = false
  let mutedByUs = false
  let userChangedMute = false
  let muteRequested = false
  let restarted = false
  let finishRestart: ((ok: boolean) => void) | undefined
  let candidateObserver: MutationObserver | undefined
  let candidateTimer: ReturnType<typeof setTimeout> | undefined
  let visibleCount = 0
  let loadingCandidate: HTMLMediaElement | undefined
  const readinessEvents = ['loadeddata', 'canplay', 'seeked']
  let enabled = true
  let hostDisabled = false
  const guestWindow = doc?.defaultView
  const nested = Boolean(guestWindow && guestWindow.parent !== guestWindow)
  const clickSurface = guestWindow || doc
  let intersectionObserver: IntersectionObserver | undefined
  const intersections = new Map<HTMLMediaElement, boolean | undefined>()

  function isMedia(node: unknown): node is HTMLMediaElement {
    return typeof scope.HTMLMediaElement === 'function' && node instanceof scope.HTMLMediaElement
  }

  function selectable(media: HTMLMediaElement) {
    if (!media.isConnected || media.closest('#__omniflow_embedded_browser_resource_preview__')) return false
    if (!media.srcObject && !media.currentSrc && !media.getAttribute('src') && !media.querySelector('source[src]')) return false
    if (doc?.pictureInPictureElement === media) return true
    if (media.checkVisibility && !media.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
    const rect = media.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
      rect.left < scope.innerWidth && rect.top < scope.innerHeight
  }

  function localCandidates() {
    return Array.from(doc?.querySelectorAll('video, audio') ?? []).filter(
      (node): node is HTMLMediaElement => isMedia(node) && selectable(node),
    )
  }

  function candidates() {
    if (!enabled) return []
    const local = localCandidates()
    if (!nested) return local
    // The implicit root clips through ancestor frames, including cross-origin containers.
    // A child frame's own window dimensions cannot tell whether it is on the screen.
    if (!scope.IntersectionObserver) return local.filter(media => doc?.pictureInPictureElement === media)
    intersectionObserver ??= new scope.IntersectionObserver(entries => {
      let changed = false
      for (const entry of entries) {
        const media = entry.target
        if (!isMedia(media) || !intersections.has(media)) continue
        const visible = entry.isIntersecting && entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0
        if (intersections.get(media) !== visible) changed = true
        intersections.set(media, visible)
      }
      if (changed && enabled && status !== 'locked' && status !== 'released') onChange()
    }, { threshold: [0, 0.001] })
    const current = new Set(local)
    for (const media of intersections.keys()) {
      if (current.has(media)) continue
      intersectionObserver.unobserve(media)
      intersections.delete(media)
    }
    for (const media of local) {
      if (intersections.has(media)) continue
      intersections.set(media, undefined)
      intersectionObserver.observe(media)
    }
    return local.filter(media => doc?.pictureInPictureElement === media || intersections.get(media))
  }

  function changedCandidates() {
    if (candidateTimer !== undefined) return
    candidateTimer = scope.setTimeout(() => {
      candidateTimer = undefined
      const count = candidates().length
      if (visibleCount === count) return
      visibleCount = count
      onChange()
    }, 100)
  }

  function needsPlaybackData(media: HTMLMediaElement) {
    return media.readyState < media.HAVE_CURRENT_DATA || media.seeking
  }

  function observeReadiness(media?: HTMLMediaElement) {
    if (loadingCandidate === media) return
    for (const event of readinessEvents) loadingCandidate?.removeEventListener(event, onPlaybackData)
    loadingCandidate = media
    for (const event of readinessEvents) loadingCandidate?.addEventListener(event, onPlaybackData)
  }

  function onPlaybackData() {
    if (!loadingCandidate || needsPlaybackData(loadingCandidate)) return
    observeReadiness()
    onChange()
  }

  function stopWatchingCandidates() {
    candidateObserver?.disconnect()
    candidateObserver = undefined
    if (candidateTimer !== undefined) scope.clearTimeout(candidateTimer)
    candidateTimer = undefined
    scope.removeEventListener?.('scroll', changedCandidates, true)
    scope.removeEventListener?.('resize', changedCandidates)
    doc?.removeEventListener?.('loadedmetadata', changedCandidates, true)
    doc?.removeEventListener?.('emptied', changedCandidates, true)
  }

  function watchCandidates() {
    if (!doc || !scope.MutationObserver || candidateObserver) return
    visibleCount = candidates().length
    candidateObserver = new scope.MutationObserver(changedCandidates)
    candidateObserver.observe(doc, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'style', 'class', 'hidden'] })
    scope.addEventListener?.('scroll', changedCandidates, true)
    scope.addEventListener?.('resize', changedCandidates)
    doc.addEventListener('loadedmetadata', changedCandidates, true)
    doc.addEventListener('emptied', changedCandidates, true)
    if (status === 'idle' && visibleCount) onChange()
  }

  function restoreMute() {
    if (player && mutedByUs && player.muted) {
      observedMuted = false
      player.muted = false
    }
    mutedByUs = false
  }

  function syncMute(canAccelerate: boolean) {
    if (!player) return
    const requested = preferences.autoSeekToBufferedEnd && preferences.muteWhileAutoSeeking !== false
    if (requested !== muteRequested) userChangedMute = false
    muteRequested = requested
    if (!requested || !canAccelerate || player.paused || player.ended) {
      restoreMute()
    } else if (!player.muted && !userChangedMute) {
      // An unmute may precede its queued volumechange event.
      if (mutedByUs) {
        mutedByUs = false
        userChangedMute = true
      } else {
        mutedByUs = true
        observedMuted = true
        player.muted = true
      }
    }
  }

  function mediaSourceAttribute(media: HTMLMediaElement) {
    return media.getAttribute('src') || media.querySelector('source[src]')?.getAttribute('src') || ''
  }

  function sameSource() {
    if (!player || !player.isConnected || player.srcObject !== originalObject ||
        mediaSourceAttribute(player) !== declaredSource || (loadedSource && player.currentSrc && player.currentSrc !== loadedSource)) {
      release('released')
      return false
    }
    if (!loadedSource) loadedSource = player.currentSrc
    return true
  }

  function seek(to: number) {
    if (!player || !Number.isFinite(to)) return false
    try {
      expectedSeek = to
      player.currentTime = to
      return true
    } catch {
      expectedSeek = undefined
      return false
    }
  }

  function syncBuffer(advance: boolean) {
    if (!player) return
    if (player.paused || player.ended || !preferences.autoSeekToBufferedEnd) {
      syncMute(false)
      return
    }
    if (player.seeking) return
    const time = player.currentTime
    const ranges = player.buffered
    try {
      // A newly created player may not have received its first append yet.
      if (!ranges.length) {
        syncMute(false)
        return
      }
      for (let index = 0; index < ranges.length; index++) {
        const start = ranges.start(index)
        const end = ranges.end(index)
        if (time < start) break
        if (time >= end) continue
        const fullyBuffered = Number.isFinite(player.duration) && end >= player.duration
        syncMute(!fullyBuffered)
        const next = end - 5
        if (advance && !finishRestart && !fullyBuffered && next > time + 1) seek(next)
        return
      }
      syncMute(false)
      if (advance) release('released')
    } catch {
      // A moving buffer can evict a range between reading its start and end.
      syncMute(false)
    }
  }

  function rewind() {
    if (status !== 'locked' || !player || !sameSource() || player.duration === Infinity) return false
    const ranges = player.seekable
    if (!ranges.length || ranges.start(0) > 0.1) return false
    restarted = seek(ranges.start(0))
    return restarted
  }

  function restart() {
    finishRestart?.(false)
    if (!rewind() || !player) return false
    const media = player
    // Seeking can succeed even when the site refuses play(). Confirm both parts,
    // and release the request if the stream stalls or the user changes target.
    return new Promise<boolean>(resolve => {
      let playing = !media.paused
      const confirm = () => {
        if (playing && !media.seeking) finish(!media.paused && !media.ended && media.currentTime < 1)
      }
      const fail = () => finish(false)
      const timer = scope.setTimeout(fail, 2500)
      function finish(ok: boolean) {
        if (finishRestart !== finish) return
        finishRestart = undefined
        scope.clearTimeout(timer)
        media.removeEventListener('seeked', confirm)
        media.removeEventListener('error', fail)
        resolve(ok)
      }
      finishRestart = finish
      media.addEventListener('seeked', confirm)
      media.addEventListener('error', fail)
      if (playing) confirm()
      else {
        try {
          void media.play().then(() => { playing = true; confirm() }, fail)
        } catch {
          fail()
        }
      }
    })
  }

  function syncPreferences(advance = false) {
    if (status === 'idle' && !hostDisabled) {
      if (preferences.autoSeekToBufferedEnd || preferences.restartAlwaysFromBeginning) watchCandidates()
      else stopWatchingCandidates()
    }
    if (status !== 'locked' || !player || !sameSource()) return
    syncBuffer(advance && !preferences.restartAlwaysFromBeginning)
    if (!preferences.restartAlwaysFromBeginning) restarted = false
    else if (!restarted && !player.paused) rewind()
  }

  function onMediaEvent(event: Event) {
    if (!player || !sameSource()) return
    switch (event.type) {
      case 'emptied':
      case 'ended':
        release('released')
        return
      case 'seeking':
      case 'seeked':
        if (expectedSeek === undefined || Math.abs(player.currentTime - expectedSeek) > 0.35) release('released')
        if (event.type === 'seeked') expectedSeek = undefined
        return
      case 'volumechange':
        if (muteRequested && observedMuted && !player.muted) {
          userChangedMute = true
          mutedByUs = false
        }
        observedMuted = player.muted
        return
      case 'progress':
      case 'timeupdate':
        syncBuffer(true)
        return
      default:
        syncPreferences()
    }
  }

  const events = ['progress', 'timeupdate', 'play', 'pause', 'seeking', 'seeked', 'volumechange', 'loadedmetadata', 'canplay', 'emptied', 'ended']

  function release(next: PlayerTargetStatus) {
    finishRestart?.(false)
    observeReadiness()
    stopWatchingCandidates()
    clickSurface?.removeEventListener?.('click', pick, true)
    clickSurface?.removeEventListener?.('pointerdown', interceptPress, true)
    clickSurface?.removeEventListener?.('pointerup', interceptPress, true)
    scope.removeEventListener?.('pagehide', onPageHide)
    observer?.disconnect()
    observer = undefined
    if (player) for (const type of events) player.removeEventListener(type, onMediaEvent)
    restoreMute()
    player = undefined
    originalObject = null
    expectedSeek = undefined
    muteRequested = false
    userChangedMute = false
    restarted = false
    status = next
    if (next === 'released') onChange()
  }

  function onPageHide() {
    release('released')
  }

  function remember(media: HTMLMediaElement) {
    player = media
    observedMuted = media.muted
    originalObject = media.srcObject
    declaredSource = mediaSourceAttribute(media)
    loadedSource = media.currentSrc
    scope.addEventListener?.('pagehide', onPageHide)
    if (scope.MutationObserver && doc) {
      observer = new scope.MutationObserver(records => {
        if (!media.isConnected || records.some(record => media.contains(record.target))) sameSource()
      })
      observer.observe(doc, { childList: true, subtree: true })
      observer.observe(media, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] })
    }
  }

  function hitMedia(event: MouseEvent) {
    const path = event.composedPath()
    if (path.some(node => node instanceof scope.Element && node.id === '__omniflow_embedded_browser_resource_preview__')) return
    const direct = path.find(isMedia)
    if (direct) return selectable(direct) ? direct : undefined
    if (!event.detail && event.type === 'click') return
    const beneath = doc?.elementsFromPoint(event.clientX, event.clientY).filter(isMedia).filter(selectable) ?? []
    if (beneath.length) return beneath.length === 1 ? beneath[0] : undefined
    // A video with pointer-events:none is absent even from elementsFromPoint. Only
    // accept a single geometric match sharing a player container with the click.
    const inside = localCandidates().filter(media => {
      const r = media.getBoundingClientRect()
      return r.left <= event.clientX && event.clientX < r.right && r.top <= event.clientY && event.clientY < r.bottom &&
        path.some(node => node instanceof scope.Element && node !== doc?.body && node !== doc?.documentElement && node.contains(media))
    })
    return inside.length === 1 ? inside[0] : undefined
  }

  function interceptPress(event: Event) {
    const pointer = event as PointerEvent
    if (status === 'picking' && pointer.isTrusted && pointer.isPrimary && pointer.button === 0 && hitMedia(pointer)) {
      pointer.preventDefault()
      pointer.stopImmediatePropagation()
    }
  }

  function pick(event: Event) {
    const click = event as MouseEvent
    if (status !== 'picking' || !click.isTrusted || click.button !== 0) return
    const media = hitMedia(click)
    if (!media) return
    event.preventDefault()
    event.stopImmediatePropagation()
    release('picked')
    remember(media)
    onChange()
  }

  function lock() {
    if (!player || !sameSource()) return false
    status = 'locked'
    for (const type of events) player.addEventListener(type, onMediaEvent)
    syncPreferences(true)
    return true
  }

  function setMode(mode: PlayerTargetMode) {
    if (mode === 'off') {
      hostDisabled = true
      release('idle')
      return true
    }
    if (!doc) return false
    hostDisabled = false
    if (mode === 'confirm') return status === 'picked' && lock()
    if (mode === 'pick') {
      if (status !== 'picking' && status !== 'picked') {
        release('picking')
        watchCandidates()
        clickSurface?.addEventListener('pointerdown', interceptPress, true)
        clickSurface?.addEventListener('pointerup', interceptPress, true)
        clickSurface?.addEventListener('click', pick, true)
      }
      return true
    }
    if (mode !== 'auto') return false
    if (status === 'locked') return sameSource()
    const visible = candidates()
    release('waiting')
    if (visible.length !== 1) {
      watchCandidates()
      return false
    }
    if (needsPlaybackData(visible[0])) {
      observeReadiness(visible[0])
      watchCandidates()
      return false
    }
    remember(visible[0])
    return lock()
  }

  return {
    getState() {
      const visible = candidates()
      // Keep loading players in the count so a ready sibling cannot win an ambiguous selection.
      const loading = visible.length === 1 && (status === 'idle' || status === 'waiting')
        && needsPlaybackData(visible[0]) ? visible[0] : undefined
      observeReadiness(loading)
      const playerCandidatesPending = Boolean(loading) || [...intersections.values()].some(value => value === undefined)
      return { playerTargetStatus: status, playerCandidateCount: visible.length, playerCandidatesPending }
    },
    setEnabled(next: boolean) {
      enabled = next
      if (enabled) {
        hostDisabled = false
        syncPreferences()
      } else {
        setMode('off')
        intersectionObserver?.disconnect()
        intersectionObserver = undefined
        intersections.clear()
      }
    },
    setMode,
    restart,
    syncPreferences,
  }
}
