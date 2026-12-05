import type { EmbeddedBrowserCatchToolkitStatePayload, PlayerTargetMode, PlayerTargetStatus } from '../../embeddedBrowserCatchToolkitPageBridge'

export type BufferedPlayerFrame = {
  id: string
  state: EmbeddedBrowserCatchToolkitStatePayload
  setMode(mode: PlayerTargetMode): Promise<boolean>
  restart(): Promise<boolean>
}

export type BufferedPlayerRequest = 'observe' | 'pick' | 'cancel' | 'restart' | 'enable' | 'disable'

// A page knows which element was clicked. Only the host can count candidates and grant
// control across sibling frames, including cross-origin frames.
export class BufferedPlayerTarget {
  private owner: { id: string; installedAt: number } | null = null
  private status: PlayerTargetStatus
  private queue = Promise.resolve()
  private disposed = false

  constructor(initialStatus: 'idle' | 'released' = 'idle') { this.status = initialStatus }

  serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation)
    this.queue = result.then(() => undefined, () => undefined)
    return result
  }

  dispose() { this.disposed = true }

  async reconcile(frames: BufferedPlayerFrame[], request: BufferedPlayerRequest) {
    const count = frames.reduce((sum, frame) => sum + frame.state.playerCandidateCount, 0)
    const result = (performed = false) => ({ playerTargetStatus: this.status, playerCandidateCount: count, performed })
    if (this.disposed) return result()
    const run = (frame: BufferedPlayerFrame, mode: PlayerTargetMode) =>
      this.disposed ? Promise.resolve(false) : frame.setMode(mode).catch(() => false)
    const stopOthers = async (except?: BufferedPlayerFrame) => {
      const active = frames.filter(frame => frame !== except && ['locked', 'picking', 'picked', 'waiting'].includes(frame.state.playerTargetStatus))
      return (await Promise.all(active.map(frame => run(frame, 'off')))).every(Boolean)
    }

    const prefs = frames[0]?.state
    const automatic = prefs?.autoSeekToBufferedEnd || prefs?.restartAlwaysFromBeginning
    const owner = this.owner
    const selected = owner && frames.find(frame => frame.id === owner.id && frame.state.diagnostics.installedAt === owner.installedAt)
    if (request === 'pick' || request === 'cancel' || (request === 'disable' && !automatic)) {
      if (!await stopOthers()) return result()
      this.owner = null
      if (request === 'cancel' || request === 'disable') {
        this.status = request === 'cancel' ? 'released' : 'idle'
        return result(true)
      }
      this.status = 'picking'
    } else if (this.owner) {
      if (selected?.state.playerTargetStatus === 'locked') {
        this.status = 'locked'
        return result(request === 'restart' && !this.disposed && await selected.restart())
      }
      this.owner = null
      this.status = 'released'
    }

    if (this.status === 'released' && request !== 'enable' && request !== 'restart') return result()
    if (request === 'enable' && this.status === 'released') this.status = 'idle'
    if (!automatic && this.status !== 'picking' && request !== 'restart') return result()
    if (count < 2 && this.status !== 'picking' && frames.some(frame => frame.state.playerCandidatesPending)) {
      this.status = 'waiting'
      return result()
    }
    const picked = request === 'pick' ? [] : frames.filter(frame => frame.state.playerTargetStatus === 'picked')
    const unique = frames.find(frame => frame.state.playerCandidateCount === 1)
    const choose = picked.length === 1 ? picked[0] : count === 1 && this.status !== 'picking' ? unique : undefined
    if (choose) {
      if (!await stopOthers(choose)) return result()
      if (await run(choose, picked.length ? 'confirm' : 'auto')) {
        this.owner = { id: choose.id, installedAt: choose.state.diagnostics.installedAt }
        this.status = 'locked'
        return result(request === 'restart' && !this.disposed && await choose.restart())
      }
    }
    if (picked.length > 1 && !await stopOthers()) return result()
    if (count > 1 || picked.length > 1 || request === 'pick') this.status = 'picking'
    else if (this.status !== 'picking') this.status = 'waiting'
    const arm = frames.filter(frame => request === 'pick' || picked.length > 1 || !['picking', 'waiting'].includes(frame.state.playerTargetStatus))
    const armed = await Promise.all(arm.map(frame => run(frame, 'pick')))
    return result(request === 'pick' && armed.some(Boolean))
  }
}
