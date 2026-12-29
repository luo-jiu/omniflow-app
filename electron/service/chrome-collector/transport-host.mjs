import { createConnection } from 'node:net'
import {
  ORIGIN, REQUEST_LIMIT, LOCAL_LIMIT, RESPONSE_LIMIT, READ_MS, REPLY_MS,
  installed, readSession, endpoint, encodeFrame, readFrame,
} from './transport-protocol.mjs'

async function exchange() {
  const [origin, ...args] = process.argv.slice(2)
  if (origin !== ORIGIN || (args.length && !(process.platform === 'win32' &&
    args.length === 1 && /^--parent-window=\d+$/.test(args[0])))) {
    return { ok: false, error: 'invalidRequest' }
  }

  let request
  try {
    request = await readFrame(process.stdin, REQUEST_LIMIT, READ_MS)
  } catch (error) {
    return { ok: false, error: error.message === 'timeout' ? 'timeout' : 'invalidRequest' }
  } finally {
    process.stdin.destroy()
  }

  let socket
  try {
    if (!installed()) throw new Error('notInstalled')
    const session = readSession()
    const frame = encodeFrame({ token: session.token, origin, request }, LOCAL_LIMIT)
    socket = createConnection(endpoint(session))
    socket.write(frame)
    return await readFrame(socket, RESPONSE_LIMIT, REPLY_MS + READ_MS)
  } catch (error) {
    return { ok: false, error: error.message === 'timeout' ? 'timeout' : 'desktopOffline' }
  } finally {
    socket?.destroy()
  }
}

// No logs or exception details on the native messaging channel.
process.stdout.on('error', () => process.exit(1))
const reply = await exchange()
const exit = setTimeout(() => process.exit(1), READ_MS)
process.stdout.write(encodeFrame(reply, RESPONSE_LIMIT), () => clearTimeout(exit))
