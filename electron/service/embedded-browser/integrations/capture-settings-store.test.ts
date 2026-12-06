import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => '/unused-user-data' },
}))

import { compileOmniFlowCaptureSettings, classifyOmniFlowNetworkResource } from '../capture/policy/omniflow-capture-policy'
import { EmbeddedBrowserCaptureSettingsStore } from './capture-settings-store'

const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('EmbeddedBrowserCaptureSettingsStore', () => {
  it('reloads byte thresholds alongside legacy MIME parameters and unrestricted types', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'omniflow-sized-rules-'))
    temporaryDirectories.push(directory)
    const storePath = path.join(directory, 'capture-rules.json')
    const store = new EmbeddedBrowserCaptureSettingsStore({ storePath })
    store.update({ ...store.list(), extensions: ['.mp4 >= 2 KB', 'png'],
      mimeTypes: ['video/mp4; codecs="avc1"', 'video/* >= 1 KB', 'audio/* >= 512 B'] })
    const policy = compileOmniFlowCaptureSettings(new EmbeddedBrowserCaptureSettingsStore({ storePath }).list())
    const video = { url: 'https://fixture.test/movie.mp4', mimeType: 'video/mp4' }
    expect(policy.matchesSize({ ...video, size: 2047 })).toBe(false)
    expect(policy.matchesSize({ ...video, size: 2048 })).toBe(true)
    expect(policy.allowsProductResource({ url: 'https://fixture.test/image.png' })).toBe(true)
    const legacy = compileOmniFlowCaptureSettings({ ...store.list(), extensions: [], mimeTypes: ['video/mp4; codecs="avc1"'] })
    expect(legacy.allowsProductResource({ url: 'https://fixture.test/opaque', mimeType: 'video/mp4' })).toBe(true)
    const media = { url: 'https://fixture.test/opaque', mimeType: 'application/octet-stream', browserMediaDestination: 'media' as const }
    expect(policy.matchesSize({ ...media, size: 511 })).toBe(false)
    expect(policy.matchesSize({ ...media, size: 512 })).toBe(true)
    expect(policy.matchesSize(media)).toBe(true)
  })

  it('keeps the last saved settings after a failed update or reset and allows a retry', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'omniflow-capture-settings-'))
    temporaryDirectories.push(directory)
    const storePath = path.join(directory, 'capture-rules.json')
    const store = new EmbeddedBrowserCaptureSettingsStore({ storePath })
    const saved = store.update({ ...store.list(), domainWhitelist: ['one.test'] })
    const next = { ...saved, domainWhitelist: ['two.test'] }
    const preservedPath = path.join(directory, 'preserved.json')
    renameSync(storePath, preservedPath)
    mkdirSync(storePath)

    expect(() => store.update(next)).toThrow()
    expect(() => store.reset()).toThrow()
    expect(store.list()).toEqual(saved)
    expect(readdirSync(directory).sort()).toEqual(['capture-rules.json', 'preserved.json'])
    rmSync(storePath, { recursive: true })
    renameSync(preservedPath, storePath)
    expect(new EmbeddedBrowserCaptureSettingsStore({ storePath }).list()).toEqual(saved)
    expect(store.update(next)).toEqual(next)
    expect(new EmbeddedBrowserCaptureSettingsStore({ storePath }).list()).toEqual(next)
  })

  it('network.capture-settings-persistence preserves defaults, normalization, and schema upgrades', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'omniflow-capture-settings-'))
    temporaryDirectories.push(directory)
    const storePath = path.join(directory, 'nested', 'capture-rules.json')
    const store = new EmbeddedBrowserCaptureSettingsStore({
      createRuleId: () => 'generated-rule-id',
      storePath,
    })

    const updated = store.update({
      domainBlacklist: [' Blocked.Example ', 'blocked.example'],
      domainWhitelist: [' Allowed.Example '],
      extensions: ['.MP4', 'mp4'],
      mimeTypes: [' Video/MP4 '],
      regexRules: [
        {
          builtIn: false,
          enabled: true,
          flags: 'i',
          id: '',
          label: '',
          pattern: String.raw`https://allowed\.example/(.*)`,
        },
        {
          builtIn: false,
          enabled: true,
          flags: '[',
          id: 'invalid',
          label: 'invalid',
          pattern: '(',
        },
      ],
      version: 1,
    })

    expect(updated).toMatchObject({
      domainBlacklist: ['blocked.example'],
      domainWhitelist: ['allowed.example'],
      extensions: expect.arrayContaining(['mp4', 'lrc', 'webvtt']),
      mimeTypes: expect.arrayContaining(['video/mp4', 'text/vtt', 'application/ttml+xml']),
      regexRules: [{
        builtIn: false,
        enabled: true,
        flags: 'i',
        id: 'generated-rule-id',
        label: '未命名规则',
        pattern: String.raw`https://allowed\.example/(.*)`,
      }],
      version: 3,
    })

    const reloaded = new EmbeddedBrowserCaptureSettingsStore({ storePath }).list()
    expect(reloaded).toEqual(updated)

    const defaults = store.reset()
    expect(defaults.extensions).toEqual(expect.arrayContaining(['m3u8', 'mp4', 'ts', 'vtt', 'key']))
    expect(defaults.regexRules).toContainEqual(expect.objectContaining({
      blacklist: true,
      enabled: true,
      id: 'bilibili-live-m4s',
    }))
  })
})

it('discovers opaque HLS requests by MIME after upgrading factory rules and retains segment context candidates', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'omniflow-capture-settings-'))
  temporaryDirectories.push(directory)
  const storePath = path.join(directory, 'capture-rules.json')
  const mimeTypes = ['application/mpegurl', 'application/octet-stream-m3u8']
  const store = new EmbeddedBrowserCaptureSettingsStore({ storePath })
  const defaults = store.list()
  const previous = { ...defaults, version: 2, mimeTypes: defaults.mimeTypes.filter(type => !mimeTypes.includes(type)) }
  writeFileSync(storePath, JSON.stringify(previous))
  const migrated = new EmbeddedBrowserCaptureSettingsStore({ storePath }).list()
  expect(migrated.mimeTypes).toEqual(defaults.mimeTypes)
  const policy = compileOmniFlowCaptureSettings(migrated)
  for (const mimeType of mimeTypes) {
    expect(classifyOmniFlowNetworkResource({
      stage: 'response', url: 'https://fixture.test/playlist', mimeType: mimeType + '; charset=utf-8',
    }, policy.rules, policy)).toMatchObject({ decision: 'capture', kind: 'manifest' })
  }
  expect(classifyOmniFlowNetworkResource({
    stage: 'response', url: 'https://fixture.test/video-43.ts', mimeType: 'video/mp2t',
  }, policy.rules, policy)).toMatchObject({ decision: 'capture', kind: 'media' })

  const custom = { ...previous, mimeTypes: ['video/mp2t'], extensions: ['ts'] }
  writeFileSync(storePath, JSON.stringify(custom))
  expect(new EmbeddedBrowserCaptureSettingsStore({ storePath }).list()).toMatchObject({ mimeTypes: custom.mimeTypes, extensions: custom.extensions, version: 3 })
  expect(store.update({ ...defaults, mimeTypes: previous.mimeTypes }).mimeTypes).toEqual(previous.mimeTypes)
})
