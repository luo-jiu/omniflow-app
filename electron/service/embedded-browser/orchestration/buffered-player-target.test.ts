import { describe, expect, it, vi } from 'vitest'
import type { EmbeddedBrowserCatchToolkitStatePayload } from '../../embeddedBrowserCatchToolkitPageBridge'
import { BufferedPlayerTarget, type BufferedPlayerFrame } from './buffered-player-target'

function frame(id: string, count: number) {
  const state = {
    playerCandidateCount: count, playerTargetStatus: 'idle', autoSeekToBufferedEnd: true,
    diagnostics: { installedAt: 1 },
  } as EmbeddedBrowserCatchToolkitStatePayload
  const setMode = vi.fn<BufferedPlayerFrame['setMode']>(async mode => {
    state.playerTargetStatus = { off: 'idle', auto: 'locked', confirm: 'locked', pick: 'picking' }[mode] as typeof state.playerTargetStatus
    return true
  })
  return { id, state, setMode, restart: vi.fn(async () => true) }
}

describe('buffered player control across frames', () => {
  it('arms the frames, grants only the clicked frame and keeps the lock when another player appears', async () => {
    const target = new BufferedPlayerTarget()
    const frames = [frame('parent', 1), frame('child', 1)]
    expect(await target.reconcile(frames, 'enable')).toMatchObject({ playerTargetStatus: 'picking', playerCandidateCount: 2 })
    expect(frames.every(f => f.setMode.mock.calls.length === 1 && f.setMode.mock.calls[0][0] === 'pick')).toBe(true)
    frames[1].state.playerTargetStatus = 'picked'
    expect((await target.reconcile(frames, 'observe')).playerTargetStatus).toBe('locked')
    expect(frames[0].state.playerTargetStatus).toBe('idle')
    frames[0].state.playerCandidateCount = 3
    expect((await target.reconcile(frames, 'restart')).performed).toBe(true)
    expect(frames[0].restart).not.toHaveBeenCalled()
    expect(frames[1].restart).toHaveBeenCalledOnce()
    expect((await target.reconcile([frames[0]], 'observe')).playerTargetStatus).toBe('released')
    frames[0].state.playerCandidateCount = 1
    expect((await target.reconcile([frames[0]], 'observe')).playerTargetStatus).toBe('released')
  })

  it('keeps waiting for a real click if another matching frame disappears during manual selection', async () => {
    const target = new BufferedPlayerTarget()
    const a = frame('a', 1), b = frame('b', 1)
    a.state.autoSeekToBufferedEnd = false
    await target.reconcile([a,b], 'pick')
    expect((await target.reconcile([a], 'observe')).playerTargetStatus).toBe('picking')
    a.state.playerTargetStatus = 'picked'
    expect((await target.reconcile([a], 'observe')).playerTargetStatus).toBe('locked')
    a.state.playerTargetStatus = 'released'
    expect((await target.reconcile([a], 'observe')).playerTargetStatus).toBe('released')
  })

  it('waits for a player, then selects a sole candidate and releases on disable', async () => {
    const target = new BufferedPlayerTarget()
    const f = frame('a', 0)
    expect((await target.reconcile([f], 'enable')).playerTargetStatus).toBe('waiting')
    f.state.playerCandidateCount = 1
    expect((await target.reconcile([f], 'observe')).playerTargetStatus).toBe('locked')
    f.state.autoSeekToBufferedEnd = false
    expect((await target.reconcile([f], 'disable')).playerTargetStatus).toBe('idle')
    expect(f.setMode).toHaveBeenLastCalledWith('off')
  })

  it('waits for an embedded player visibility check before granting the parent', async () => {
    const target = new BufferedPlayerTarget()
    const a = frame('parent', 1), b = frame('child', 0)
    b.state.playerCandidatesPending = true
    expect((await target.reconcile([a, b], 'enable')).playerTargetStatus).toBe('waiting')
    expect(a.setMode).not.toHaveBeenCalled()
    b.state.playerCandidateCount = 1
    expect((await target.reconcile([a, b], 'observe')).playerTargetStatus).toBe('picking')
    expect((await target.reconcile([a, b], 'cancel')).playerTargetStatus).toBe('released')
    b.state.playerCandidateCount = 0
    expect((await target.reconcile([a, b], 'observe')).playerTargetStatus).toBe('released')
    expect(a.setMode).toHaveBeenLastCalledWith('off')
  })

  it('requires an explicit command to take control if the startup reload went to another page', async () => {
    const target = new BufferedPlayerTarget('released')
    const candidate = frame('destination', 1)
    expect((await target.reconcile([candidate], 'observe')).playerTargetStatus).toBe('released')
    expect(candidate.setMode).not.toHaveBeenCalled()
    expect((await target.reconcile([candidate], 'enable')).playerTargetStatus).toBe('locked')
  })

  it('uses the one player on explicit replay even with automation off; never reuses a replaced document', async () => {
    const target = new BufferedPlayerTarget()
    const a = frame('parent', 0), b = frame('child', 1)
    a.state.autoSeekToBufferedEnd = false
    expect((await target.reconcile([a,b], 'restart')).performed).toBe(true)
    expect(b.restart).toHaveBeenCalledOnce()
    b.state.diagnostics.installedAt++
    expect((await target.reconcile([a,b], 'observe')).playerTargetStatus).toBe('released')
    target.dispose()
    expect((await target.reconcile([a,b], 'restart')).performed).toBe(false)
    expect(b.restart).toHaveBeenCalledOnce()
  })
})
