import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, lstatSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { join } from 'node:path'
import {
  ORIGIN, REQUEST_LIMIT, LOCAL_LIMIT, RESPONSE_LIMIT, READ_MS, REPLY_MS,
  directory, installed, readSession, endpoint, encodeFrame, readFrame,
} from './transport-protocol.mjs'

export const isCollectorInstalled = installed

// Never steal a live desktop's session, or unlink an arbitrary path from a stale descriptor.
function clearStaleSession(path: string) {
  let previous
  try {
    previous = readSession()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  try {
    process.kill(previous.pid, 0)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
    const socket = endpoint(previous)
    if (process.platform !== 'win32' && lstatSync(socket, { throwIfNoEntry: false })?.isSocket()) {
      unlinkSync(socket)
    }
    if (readSession().token === previous.token) unlinkSync(path)
    return
  }
  throw new Error('busy')
}

function authenticate(frame: Record<string, unknown>, token: string) {
  if (frame.origin !== ORIGIN || typeof frame.token !== 'string' || !/^[0-9a-f]{96}$/.test(frame.token) ||
      !timingSafeEqual(Buffer.from(frame.token), Buffer.from(token))) throw new Error('invalidRequest')
  // Enforce the Chrome limit even for a direct local connection.
  encodeFrame(frame.request, REQUEST_LIMIT)
  return frame.request
}

export async function startCollectorTransport(
  handle: (request: unknown) => Promise<unknown>,
): Promise<() => void> {
  if (!installed()) throw new Error('notInstalled')
  const session = { pid: process.pid, token: randomBytes(48).toString('hex') }
  const socketPath = endpoint(session)
  const sessionPath = join(directory(), 'session')
  const sockets = new Set<Socket>()
  let running = true
  let pending = 0

  async function serve(socket: Socket) {
    sockets.add(socket)
    socket.on('error', () => socket.destroy())
    socket.once('close', () => sockets.delete(socket))
    const send = (response: unknown) => {
      if (!running || socket.destroyed || socket.writableEnded) return
      socket.setTimeout(READ_MS, () => socket.destroy())
      socket.end(encodeFrame(response, RESPONSE_LIMIT))
      socket.destroySoon()
    }
    let request
    try {
      request = authenticate(await readFrame(socket, LOCAL_LIMIT, READ_MS), session.token)
    } catch (error) {
      send({ ok: false, error: error instanceof Error && error.message === 'timeout' ? 'timeout' : 'invalidRequest' })
      return
    }
    if (!running || socket.destroyed) return
    if (!installed()) return send({ ok: false, error: 'desktopOffline' })
    if (pending >= 8) return send({ ok: false, error: 'busy' })
    pending++
    // A timeout ends the reply, not the operation. Never submit it again.
    const timer = setTimeout(() => send({ ok: false, error: 'timeout' }), REPLY_MS)
    socket.once('close', () => clearTimeout(timer))
    try {
      send(await handle(request))
    } catch {
      send({ ok: false, error: 'internalError' })
    } finally {
      clearTimeout(timer)
      pending--
    }
  }

  const server = createServer(socket => { void serve(socket) })
  server.maxConnections = 16
  function stop() {
    if (!running) return
    running = false
    for (const socket of sockets) socket.destroy()
    server.close()
    try {
      if (readSession().token === session.token) unlinkSync(sessionPath)
    } catch {
      // Missing or replaced session descriptors are not ours to clean up.
    }
  }

  clearStaleSession(sessionPath)
  writeFileSync(sessionPath, JSON.stringify(session), { mode: 0o600, flag: 'wx' })
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(socketPath, () => {
        server.off('error', reject)
        server.on('error', stop)
        resolve()
      })
    })
    if (process.platform !== 'win32') chmodSync(socketPath, 0o600)
    return stop
  } catch (error) {
    stop()
    throw error
  }
}
