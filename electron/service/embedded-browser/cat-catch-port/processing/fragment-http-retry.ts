/** A download's workers share the server's backoff window and permission failures per origin. */
export class FragmentHttpError extends Error {
  readonly status: number
  readonly retryAfterMs: number

  constructor(response: Response) {
    super(`HTTP ${response.status}`)
    this.status = response.status
    const header = response.headers.get('retry-after')?.trim()
    const delay = header && /^\d+$/.test(header)
      ? Number(header) * 1000
      : Math.max(0, Date.parse(header || '') - Date.now())
    this.retryAfterMs = delay || 0
  }
}

export class FragmentOriginRequests {
  active = 0
  blockedBy?: Error
  concurrency = Infinity
  private successfulProbes = 0
  resumeAt = 0
  private denied = 0

  onSuccess(startedAt: number) {
    this.denied = 0
    // In-flight requests from before throttling say nothing about recovery.
    if (Number.isFinite(this.concurrency) && startedAt >= this.resumeAt && ++this.successfulProbes >= 3) {
      this.concurrency += 1
      this.successfulProbes = 0
    }
  }

  /** A negative delay makes this item terminal. Other origins can still make progress. */
  retryDelay(error: Error, attempt: number, maxRetries: number) {
    const backoff = Math.min(8000, 350 * 2 ** (attempt - 1))
    if (error instanceof FragmentHttpError) {
      if (error.status === 401 || error.status === 403) {
        if (++this.denied >= 2) this.blockedBy = error
        return -1
      }
      const isBusy = error.status === 429 || (error.status === 503 && error.retryAfterMs > 0)
      if (isBusy) {
        this.concurrency = 1
        this.successfulProbes = 0
        const delay = Math.max(error.retryAfterMs, backoff)
        this.resumeAt = Math.max(this.resumeAt, Date.now() + delay)
        // Leave long server cooldowns and unresponsive servers to explicit resume.
        if (delay > 60_000 || attempt > maxRetries) this.blockedBy = error
      }
      if (error.status < 500 && ![408, 425, 429].includes(error.status)) return -1
    }
    return this.blockedBy || attempt > maxRetries ? -1 : backoff
  }
}

/** Both HLS tracks can share one origin limit while keeping separate fragment queues. */
export class FragmentHttpRetryScope {
  private readonly origins = new Map<string, FragmentOriginRequests>()
  private readonly listeners = new Set<() => void>()

  forUrl(url: string) {
    const key = URL.canParse(url) ? new URL(url).origin : 'invalid:'
    let origin = this.origins.get(key)
    if (!origin) {
      origin = new FragmentOriginRequests()
      this.origins.set(key, origin)
    }
    return origin
  }

  subscribe(wake: () => void) {
    this.listeners.add(wake)
    return () => this.listeners.delete(wake)
  }

  wake() {
    for (const listener of this.listeners) listener()
  }
}
