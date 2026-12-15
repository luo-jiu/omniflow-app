// A page can restore a draft or autofill a control without dispatching a trusted
// input event. Compare with the initial DOM state locally, only when a page is due.
function hasFormChanges() {
  for (const control of document.querySelectorAll('input, textarea, select')) {
    if (control instanceof HTMLTextAreaElement) {
      if (control.value !== control.defaultValue) return true
    } else if (control instanceof HTMLSelectElement) {
      const explicit = control.querySelector('option[selected]') !== null
      for (const option of control.options) {
        const initial = explicit ? option.defaultSelected : !control.multiple && control.size <= 1 && option.index === 0
        if (option.selected !== initial) return true
      }
    } else if (control instanceof HTMLInputElement) {
      switch (control.type) {
        case 'checkbox':
        case 'radio':
          if (control.checked !== control.defaultChecked || control.indeterminate) return true
          break
        case 'file':
          if (control.files?.length) return true
          break
        case 'hidden': case 'button': case 'submit': case 'reset': case 'image':
        case 'range': case 'color': // The browser supplies defaults even without a value attribute.
          break
        default:
          if (control.value !== control.defaultValue) return true
      }
    }
  }
  return false
}

// Runs only in the isolated preload. Never send DOM, form values or page storage.
export function observeBrowserActivity(ipc: Pick<Electron.IpcRenderer, 'on' | 'send'>) {
  let userEdited = false
  let userInteracted = false
  let cancelRestore: (() => void) | undefined
  const interacted = () => {
    userInteracted = true
    cancelRestore?.()
  }
  const edited = (event: Event) => {
    if (!event.isTrusted) return
    userEdited = true
    interacted()
  }
  for (const name of ['beforeinput', 'input', 'change', 'compositionstart', 'drop', 'submit']) {
    window.addEventListener(name, edited, true)
  }
  for (const name of ['wheel', 'pointerdown', 'touchstart', 'keydown', 'pagehide']) {
    window.addEventListener(name, interacted, { capture: true, passive: true })
  }

  ipc.on('browser-memory:measure', async (_event, token: string) => {
    if (typeof token !== 'string' || !token) return
    let privateKiB: number | null = null
    try {
      const info = await process.getProcessMemoryInfo()
      if (typeof info.private === 'number') privateKiB = info.private
    } catch { /* The platform may not provide this counter. */ }
    try { ipc.send('browser-memory:measured', token, privateKiB) } catch { /* Document has gone away. */ }
  })

  ipc.on('browser-memory:check', (_event, token: string) => {
    if (typeof token !== 'string') return
    let ready = false
    try {
      ready = !userEdited && !cancelRestore && navigator.onLine && document.readyState === 'complete' && !window.opener
        && !document.pictureInPictureElement && !document.fullscreenElement
        && navigator.mediaSession?.playbackState !== 'playing' && document.designMode !== 'on'
        && !hasFormChanges()
        && !Array.from(document.querySelectorAll<HTMLMediaElement>('audio,video')).some(media =>
          !!media.srcObject || (!media.ended && (!media.paused || media.currentTime > 0)))
    } catch { /* An unknown document state is never eligible. */ }
    ipc.send('browser-memory:checked', token, ready ? { x: window.scrollX, y: window.scrollY } : null)
  })

  ipc.on('browser-memory:restore', (_event, x: number, y: number) => {
    if (userInteracted || !Number.isFinite(x) || !Number.isFinite(y) || (!x && !y)) return
    cancelRestore?.()
    // Late images may grow the document after load. Stop as soon as the reader takes over.
    const restore = () => {
      window.scrollTo({ left: x, top: y, behavior: 'instant' })
      if (Math.abs(window.scrollX - x) < 1 && Math.abs(window.scrollY - y) < 1) cancelRestore?.()
    }
    const observer = new ResizeObserver(restore)
    const timer = window.setTimeout(() => cancelRestore?.(), 3000)
    cancelRestore = () => {
      observer.disconnect()
      window.clearTimeout(timer)
      cancelRestore = undefined
    }
    observer.observe(document.documentElement)
    if (document.body) observer.observe(document.body)
    restore()
  })
}
