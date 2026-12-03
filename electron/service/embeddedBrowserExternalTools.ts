import { randomUUID } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { app, shell } from 'electron'

import { expandExternalToolArguments, parseExternalToolCommand } from '../../src/features/embedded-browser/external-tools/model/command-template'
import { runtimeLogger } from '../runtimeLogger'
import { terminateDesktopProcessTree } from '../platform/processTree'
import { defaultProcessingTaskRegistry } from './embedded-browser/processing/task-registry'
import type {
  EmbeddedBrowserExternalToolDispatchPayload,
  EmbeddedBrowserExternalToolKey,
  EmbeddedBrowserExternalToolOption,
  EmbeddedBrowserExternalToolReceipt,
  EmbeddedBrowserExternalToolSettings,
} from '../../src/features/embedded-browser/external-tools/model/embedded-browser-external-tools'
import {
  cloneEmbeddedBrowserExternalToolSettings,
  createDefaultEmbeddedBrowserExternalToolSettings,
  listEnabledEmbeddedBrowserExternalTools,
} from '../../src/features/embedded-browser/external-tools/model/embedded-browser-external-tools'

const STORE_FILE_NAME = 'embedded-browser-external-tools.json'

let cachedSettings: EmbeddedBrowserExternalToolSettings | null = null

function getExternalToolStorePath() {
  return path.join(app.getPath('userData'), STORE_FILE_NAME)
}

function sanitizeLabel(value: string, fallback: string) {
  return String(value || '').trim() || fallback
}

function normalizeSettings(
  input?: Partial<EmbeddedBrowserExternalToolSettings> | null,
): EmbeddedBrowserExternalToolSettings {
  const defaults = createDefaultEmbeddedBrowserExternalToolSettings()
  return {
    aria2: {
      downloadDir: String(input?.aria2?.downloadDir || '').trim(),
      enabled: Boolean(input?.aria2?.enabled),
      label: sanitizeLabel(input?.aria2?.label || '', defaults.aria2.label),
      rpcUrl: String(input?.aria2?.rpcUrl || defaults.aria2.rpcUrl).trim(),
      secret: String(input?.aria2?.secret || '').trim(),
    },
    command: {
      enabled: Boolean(input?.command?.enabled),
      label: sanitizeLabel(input?.command?.label || '', defaults.command.label),
      template: String(input?.command?.template || defaults.command.template).trim(),
      workingDirectory: String(input?.command?.workingDirectory || '').trim(),
    },
    protocol: {
      enabled: Boolean(input?.protocol?.enabled),
      encodePayload: Boolean(input?.protocol?.encodePayload),
      label: sanitizeLabel(input?.protocol?.label || '', defaults.protocol.label),
      urlTemplate: String(input?.protocol?.urlTemplate || defaults.protocol.urlTemplate).trim(),
    },
  }
}

function loadSettingsFromDisk(): EmbeddedBrowserExternalToolSettings {
  const storePath = getExternalToolStorePath()
  if (!existsSync(storePath)) {
    return createDefaultEmbeddedBrowserExternalToolSettings()
  }
  try {
    const raw = readFileSync(storePath, 'utf8')
    const parsed = JSON.parse(raw) as EmbeddedBrowserExternalToolSettings
    return normalizeSettings(parsed)
  } catch (error) {
    runtimeLogger.warn('embedded browser external tool settings load failed', {
      error: error instanceof Error ? error.message : String(error),
    })
    return createDefaultEmbeddedBrowserExternalToolSettings()
  }
}

function persistSettings(settings: EmbeddedBrowserExternalToolSettings) {
  const storePath = getExternalToolStorePath()
  const directoryPath = path.dirname(storePath)
  if (!existsSync(directoryPath)) {
    mkdirSync(directoryPath, { recursive: true })
  }
  const temporaryPath = `${storePath}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporaryPath, JSON.stringify(settings, null, 2), { encoding: 'utf8', mode: 0o600 })
    renameSync(temporaryPath, storePath)
  } finally {
    if (existsSync(temporaryPath)) rmSync(temporaryPath, { force: true })
  }
  cachedSettings = settings
}

function getSettings() {
  if (!cachedSettings) {
    cachedSettings = loadSettingsFromDisk()
  }
  return cloneEmbeddedBrowserExternalToolSettings(cachedSettings)
}

function resolveDownloadDirectory(preferredPath: string) {
  return String(preferredPath || '').trim() || path.join(os.homedir(), 'Downloads')
}

function deriveFileName(input: EmbeddedBrowserExternalToolDispatchPayload) {
  const explicit = String(input.fileName || '').trim()
  if (explicit) {
    return explicit
  }
  const title = String(input.title || '').trim().replace(/[\\/:*?"<>|]+/g, '_')
  if (title) {
    return title
  }
  try {
    const pathname = new URL(input.url).pathname
    const fileName = decodeURIComponent(pathname.split('/').filter(Boolean).pop() || '')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim()
    if (fileName) {
      return fileName
    }
  } catch {
    // fall through
  }
  return 'captured-resource'
}

function buildDispatchContext(
  settings: EmbeddedBrowserExternalToolSettings,
  input: EmbeddedBrowserExternalToolDispatchPayload,
) {
  const headers = Object.fromEntries(
    Object.entries(input.headers || {}).filter(([headerName, headerValue]) => (
      Boolean(String(headerName || '').trim()) && Boolean(String(headerValue || '').trim())
    )),
  )
  const fileName = deriveFileName(input)
  const title = String(input.title || fileName).trim() || fileName
  const downloadDir = resolveDownloadDirectory(settings.aria2.downloadDir)
  const referer = String(input.referer || input.pageUrl || headers.referer || headers.Referer || '').trim()
  const cookie = String(headers.cookie || headers.Cookie || '').trim()
  const userAgent = String(headers['user-agent'] || headers['User-Agent'] || '').trim()
  const headerArgs = Object.entries(headers)
    .map(([headerName, headerValue]) => `--header "${headerName}: ${String(headerValue).replace(/"/g, '\\"')}"`)
    .join(' ')
    .trim()

  return {
    cookie,
    downloadDir,
    encodedUrl: encodeURIComponent(input.url),
    fileName,
    filename: fileName,
    headerArgs,
    headersJson: JSON.stringify(headers),
    mimeType: String(input.mimeType || '').trim(),
    pageUrl: String(input.pageUrl || '').trim(),
    referer,
    title,
    url: input.url,
    userAgent,
  }
}

function applyTemplate(template: string, context: Record<string, string>) {
  return String(template || '').replace(/\{([a-zA-Z0-9]+)\}/g, (_match, key) => context[key] ?? '')
}

function readAria2Receipt(body: string, requestId: string): EmbeddedBrowserExternalToolReceipt {
  try {
    const reply = JSON.parse(body)
    if (reply?.jsonrpc === '2.0' && reply.id === requestId) {
      if (!('result' in reply) && Number.isInteger(reply.error?.code) && typeof reply.error.message === 'string') {
        return { status: 'failed', reason: 'rejected' }
      }
      if (!('error' in reply) && typeof reply.result === 'string' && /^[0-9a-f]{16}$/i.test(reply.result) && reply.result !== '0000000000000000') {
        return { status: 'queued', gid: reply.result }
      }
    }
  } catch {
    // A proxy or login page can reply with HTTP 200 without ever reaching aria2.
  }
  return { status: 'failed', reason: 'unconfirmed' }
}

async function dispatchToAria2(
  settings: EmbeddedBrowserExternalToolSettings,
  input: EmbeddedBrowserExternalToolDispatchPayload,
): Promise<EmbeddedBrowserExternalToolReceipt> {
  let rpcUrl: URL
  try {
    rpcUrl = new URL(settings.aria2.rpcUrl)
    if (rpcUrl.protocol !== 'http:' && rpcUrl.protocol !== 'https:') throw new Error()
  } catch {
    return { status: 'failed', reason: 'invalid-url' }
  }
  const transport = rpcUrl.protocol === 'https:' ? https : http
  const context = buildDispatchContext(settings, input)
  const params: unknown[] = []
  if (settings.aria2.secret) {
    params.push(`token:${settings.aria2.secret}`)
  }
  params.push([input.url])
  params.push({
    dir: settings.aria2.downloadDir || undefined,
    header: Object.entries(input.headers || {}).map(([headerName, headerValue]) => `${headerName}: ${headerValue}`),
    out: context.fileName,
    referer: context.referer || undefined,
    'user-agent': context.userAgent || undefined,
  })

  const requestId = randomUUID()
  const payload = JSON.stringify({
    id: requestId,
    jsonrpc: '2.0',
    method: 'aria2.addUri',
    params,
  })

  return new Promise((resolve) => {
    const request = transport.request(rpcUrl, {
      method: 'POST',
      headers: {
        'content-length': Buffer.byteLength(payload),
        'content-type': 'application/json',
      },
    }, (response) => {
      const httpStatus = response.statusCode ?? 0
      if (httpStatus < 200 || httpStatus >= 300) {
        resolve({ status: 'failed', reason: 'http', httpStatus })
        response.destroy()
        return
      }
      const chunks: Buffer[] = []
      let bytes = 0
      response.on('error', () => resolve({ status: 'failed', reason: 'unconfirmed' }))
      response.on('data', (chunk: Buffer) => {
        bytes += chunk.length
        if (bytes > 64 * 1024) {
          resolve({ status: 'failed', reason: 'unconfirmed' })
          response.destroy()
          return
        }
        chunks.push(chunk)
      })
      response.on('end', () => resolve(readAria2Receipt(Buffer.concat(chunks).toString('utf8'), requestId)))
    })
    // A timeout after sending addUri can mean the task is already queued. Never retry it automatically.
    const deadline = setTimeout(() => {
      resolve({ status: 'failed', reason: 'timeout' })
      request.destroy()
    }, 10_000)
    request.once('close', () => clearTimeout(deadline))
    request.on('error', (error: NodeJS.ErrnoException) => {
      const reason = error.code === 'ECONNREFUSED' || error.code === 'ENOTFOUND' ? 'connection' : 'unconfirmed'
      resolve({ status: 'failed', reason })
    })
    request.end(payload)
  })
}

async function dispatchToProtocol(
  settings: EmbeddedBrowserExternalToolSettings,
  input: EmbeddedBrowserExternalToolDispatchPayload,
) {
  const template = String(settings.protocol.urlTemplate || '').trim()
  if (!template) {
    throw new Error('请先填写 URL 协议模板')
  }
  const targetUrl = applyTemplate(template, buildDispatchContext(settings, input))
  if (!targetUrl) {
    throw new Error('URL 协议模板展开后为空')
  }
  const separatorIndex = targetUrl.indexOf(':')
  const protocolUrl = settings.protocol.encodePayload && separatorIndex > 0
    ? `${targetUrl.slice(0, separatorIndex + 1)}${Buffer.from(targetUrl.slice(separatorIndex + 1), 'utf8').toString('base64')}`
    : targetUrl
  await shell.openExternal(protocolUrl)
}

async function dispatchToCommand(
  settings: EmbeddedBrowserExternalToolSettings,
  input: EmbeddedBrowserExternalToolDispatchPayload,
) {
  const template = parseExternalToolCommand(settings.command.template)
  if (!template) return { status: 'failed', reason: 'command-template' } as const
  const args = expandExternalToolArguments(template, buildDispatchContext(settings, input), input.headers || {})
  await new Promise<void>((resolve, reject) => {
    const child = spawn(template.executable, args, {
      cwd: String(settings.command.workingDirectory || '').trim() || undefined,
      detached: true,
      shell: false,
      stdio: 'ignore',
      windowsHide: true,
    })

    let settled = false
    let timer: NodeJS.Timeout | null = null
    let forceTimer: NodeJS.Timeout | null = null
    let cancelRequested = false
    let settleProcess: (() => void) | undefined
    const processSettled = new Promise<void>((resolveProcess) => {
      settleProcess = () => {
        if (forceTimer) {
          clearTimeout(forceTimer)
          forceTimer = null
        }
        resolveProcess()
      }
    })
    let registration: ReturnType<typeof defaultProcessingTaskRegistry.register>
    try {
      registration = defaultProcessingTaskRegistry.register({
        cancel: () => {
          if (cancelRequested) return
          cancelRequested = true
          terminateDesktopProcessTree(child, {
            environment: process.env,
            force: false,
          })
          forceTimer = setTimeout(() => {
            terminateDesktopProcessTree(child, {
              environment: process.env,
              force: true,
            })
          }, 1_500)
          forceTimer.unref?.()
        },
        kind: 'external-command',
        settled: processSettled,
      })
    } catch (error) {
      terminateDesktopProcessTree(child, {
        environment: process.env,
        force: true,
      })
      reject(error)
      return
    }
    void processSettled.then(() => registration.release())

    const cleanupProcessListeners = () => {
      child.removeListener('error', handleError)
      child.removeListener('exit', handleExit)
    }

    const cleanupLaunchTimer = () => {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
    }

    const cleanup = () => {
      cleanupProcessListeners()
      cleanupLaunchTimer()
    }

    const resolveLaunch = () => {
      if (settled) {
        return
      }
      settled = true
      cleanupLaunchTimer()
      resolve()
    }

    const rejectLaunch = (error: Error) => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      runtimeLogger.warn('embedded browser external command launch failed')
      reject(error)
    }

    const handleError = (error: Error) => {
      settleProcess?.()
      cleanupProcessListeners()
      rejectLaunch(error instanceof Error ? error : new Error(String(error)))
    }

    const handleExit = (code: number | null, signal: NodeJS.Signals | null) => {
      settleProcess?.()
      cleanupProcessListeners()
      if (settled) {
        return
      }
      if (typeof code === 'number' && code !== 0) {
        rejectLaunch(new Error(`本地命令启动失败，退出码 ${code}`))
        return
      }
      if (signal) {
        rejectLaunch(new Error(`本地命令启动失败，进程被 ${signal} 中断`))
        return
      }
      resolveLaunch()
    }

    child.once('error', handleError)
    child.once('exit', handleExit)

    child.unref()
    timer = setTimeout(() => {
      resolveLaunch()
    }, 800)
  })
  return { status: 'command-started' } as const
}

export function listEmbeddedBrowserExternalToolSettings(): EmbeddedBrowserExternalToolSettings {
  return getSettings()
}

export function listEnabledEmbeddedBrowserExternalToolOptions(): EmbeddedBrowserExternalToolOption[] {
  return listEnabledEmbeddedBrowserExternalTools(getSettings())
}

export function updateEmbeddedBrowserExternalToolSettings(
  nextSettings: EmbeddedBrowserExternalToolSettings,
): EmbeddedBrowserExternalToolSettings {
  const normalizedSettings = normalizeSettings(nextSettings)
  persistSettings(normalizedSettings)
  return cloneEmbeddedBrowserExternalToolSettings(normalizedSettings)
}

export function resetEmbeddedBrowserExternalToolSettings(): EmbeddedBrowserExternalToolSettings {
  const defaults = createDefaultEmbeddedBrowserExternalToolSettings()
  persistSettings(defaults)
  return cloneEmbeddedBrowserExternalToolSettings(defaults)
}

export async function dispatchEmbeddedBrowserExternalTool(
  toolKey: EmbeddedBrowserExternalToolKey,
  payload: EmbeddedBrowserExternalToolDispatchPayload,
): Promise<EmbeddedBrowserExternalToolReceipt> {
  const settings = getSettings()
  if (!/^https?:\/\//i.test(String(payload.url || '').trim())) {
    return { status: 'failed', reason: 'resource' }
  }
  if (!settings[toolKey]?.enabled) return { status: 'failed', reason: 'disabled' }

  if (toolKey === 'aria2') return dispatchToAria2(settings, payload)
  if (toolKey === 'protocol') {
    try {
      await dispatchToProtocol(settings, payload)
      return { status: 'protocol-opened' }
    } catch {
      return { status: 'failed', reason: 'protocol' }
    }
  }
  try {
    return await dispatchToCommand(settings, payload)
  } catch {
    return { status: 'failed', reason: 'command' }
  }
}
