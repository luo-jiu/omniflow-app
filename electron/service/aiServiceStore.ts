import crypto from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { app, safeStorage } from 'electron'
import type { AIServiceSaveInput, AIServiceSnapshot } from '@/features/ai-services/ai-service.types'
import { AI_SERVICE_STORE_UNAVAILABLE } from '../../src/shared/ai-service-errors'
import { runtimeLogger } from '../runtimeLogger'
import { aiServiceRunSessionRegistry } from './aiServiceRunSession'
import {
  decodeAIServiceStore,
  deleteAIServiceProfile,
  duplicateAIServiceProfile,
  normalizeAIServiceState,
  projectAIServiceSnapshot,
  reorderAIServiceProfiles,
  setActiveAIServiceProfile,
  type StoredAIServiceState,
  upsertAIServiceProfile,
} from './aiServiceStoreModel'

const STORE_FILE_NAME = 'ai-services.json'
// undefined: no file seen yet. null: failed read, never fall back to a new store.
let cachedState: StoredAIServiceState | null | undefined

function getStorePath() {
  return path.join(app.getPath('userData'), STORE_FILE_NAME)
}

function unavailable(reason: 'read' | 'format'): never {
  cachedState = null
  // JSON parse errors can include fragments of the file.
  runtimeLogger.warn('AI service store load failed', { reason })
  throw new Error(AI_SERVICE_STORE_UNAVAILABLE)
}

/** Only runtime lookups may reuse a successful read. Lists and edits re-read the file. */
function readState(): StoredAIServiceState {
  let contents: string
  try {
    contents = readFileSync(getStorePath(), 'utf-8')
  } catch (error) {
    if (cachedState === undefined && (error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return normalizeAIServiceState(null)
    }
    return unavailable('read')
  }

  try {
    cachedState = decodeAIServiceStore(JSON.parse(contents))
  } catch {
    return unavailable('format')
  }
  if (!cachedState) return unavailable('format')
  return cachedState
}

function updateState(change: (current: StoredAIServiceState) => StoredAIServiceState): AIServiceSnapshot {
  const state = change(readState())
  const filePath = getStorePath()
  const directory = path.dirname(filePath)
  const tempPath = `${filePath}.${process.pid}.tmp`
  mkdirSync(directory, { recursive: true })
  try {
    writeFileSync(tempPath, JSON.stringify(state, null, 2), { encoding: 'utf-8', mode: 0o600 })
    renameSync(tempPath, filePath)
  } finally {
    if (existsSync(tempPath)) rmSync(tempPath, { force: true })
  }
  cachedState = state
  return projectAIServiceSnapshot(state)
}

export function listAIServiceProfiles(): AIServiceSnapshot {
  return projectAIServiceSnapshot(readState())
}

export function getAIServiceRuntimeProfile(id: string) {
  const state = cachedState ?? readState()
  const profile = state.profiles.find((item) => item.id === String(id || ''))
  if (!profile) {
    throw new Error('AI 服务配置不存在或已被删除')
  }

  let apiKey = ''
  if (profile.encryptedApiKey) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('系统加密服务不可用，无法读取 API Key')
    }
    try {
      apiKey = safeStorage.decryptString(Buffer.from(profile.encryptedApiKey, 'base64'))
    } catch {
      throw new Error('API Key 解密失败，请重新保存 AI 服务配置')
    }
  }

  return {
    baseUrl: profile.baseUrl,
    configurationRevision: profile.updatedAt,
    id: profile.id,
    name: profile.name,
    providerType: profile.providerType,
    apiKey,
  }
}

export function getActiveAIServiceRuntimeProfile() {
  const state = cachedState ?? readState()
  if (!state.activeProfileId) {
    throw new Error('请先在 AI 服务配置中启用一个服务')
  }
  return getAIServiceRuntimeProfile(state.activeProfileId)
}

export function revealAIServiceProfileApiKey(id: string) {
  return getAIServiceRuntimeProfile(String(id || '')).apiKey
}

export function saveAIServiceProfile(input: AIServiceSaveInput): AIServiceSnapshot {
  if (input.id) {
    aiServiceRunSessionRegistry.assertProfileUnlocked(String(input.id))
  }
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
  let encryptedApiKey: string | undefined
  if (apiKey && !input.removeApiKey) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('系统加密服务不可用，无法保存 API Key')
    }
    encryptedApiKey = safeStorage.encryptString(apiKey).toString('base64')
  }
  return updateState(state => upsertAIServiceProfile(state, input, {
    encryptedApiKey,
    generatedId: crypto.randomUUID(),
    now: new Date().toISOString(),
  }))
}

export function activateAIServiceProfile(id: string): AIServiceSnapshot {
  return updateState(state => setActiveAIServiceProfile(state, String(id || '')))
}

export function reorderAIServiceProfileList(orderedIds: string[]): AIServiceSnapshot {
  return updateState(state => reorderAIServiceProfiles(state, orderedIds))
}

export function copyAIServiceProfile(id: string): AIServiceSnapshot {
  return updateState(state => duplicateAIServiceProfile(
    state,
    String(id || ''),
    crypto.randomUUID(),
    new Date().toISOString(),
  ))
}

export function removeAIServiceProfile(id: string): AIServiceSnapshot {
  aiServiceRunSessionRegistry.assertProfileUnlocked(String(id || ''))
  return updateState(state => deleteAIServiceProfile(state, String(id || '')))
}
