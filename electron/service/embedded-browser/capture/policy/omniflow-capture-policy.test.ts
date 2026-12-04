import { describe, expect, it } from 'vitest'

import { compileCatCatchRules } from '../../cat-catch-port/network/rules'
import {
  classifyOmniFlowNetworkResource,
  classifyCapturedKind,
  compileOmniFlowCaptureSettings,
} from './omniflow-capture-policy'

describe('network.omniflow-policy-boundary', () => {
  it('keeps ordinary images distinct from streams served under image filenames', () => {
    const settings = compileOmniFlowCaptureSettings({
      extensions: ['webp', 'png', 'jpg', 'm3u8', 'key'],
      mimeTypes: ['video/*', 'audio/*', 'application/vnd.apple.mpegurl', 'application/m4s'],
    })
    for (const [file, mimeType, resourceType, kind] of [
      ['thumbnail.webp', 'image/webp', 'image', 'image'],
      ['playlist.webp', 'application/vnd.apple.mpegurl; charset=utf-8', 'xhr', 'manifest'],
      ['playlist.png', 'audio/x-mpegurl', 'xhr', 'manifest'],
      ['fragment.jpg', 'video/mp2t', 'xhr', 'media'],
      ['track.webp', 'application/m4s', 'xhr', 'media'],
      ['movie.png', 'application/octet-stream', 'media', 'media'],
      ['encryption.key', 'image/png', 'xhr', 'key'],
      ['manifest.m3u8', 'image/jpeg', 'xhr', 'manifest'],
    ]) {
      const signal = { url: 'https://cdn.example/' + file, mimeType, resourceType }
      expect(classifyOmniFlowNetworkResource({ ...signal, stage: 'response' }, settings.rules, settings), file)
        .toMatchObject({ decision: 'capture', kind })
      expect(classifyCapturedKind(signal), file).toBe(kind)
    }
  })

  it('adds product resource kinds without overriding Cat Catch capture or hard rejection', () => {
    const defaultRules = compileCatCatchRules()

    expect(classifyOmniFlowNetworkResource({
      mimeType: 'video/mp4',
      stage: 'response',
      url: 'https://cdn.example/movie.mp4',
    }, defaultRules)).toMatchObject({
      decision: 'capture',
      kind: 'media',
      reason: 'extension',
    })
    expect(classifyOmniFlowNetworkResource({
      mimeType: 'text/vtt',
      stage: 'response',
      url: 'https://cdn.example/captions.vtt',
    }, defaultRules)).toMatchObject({
      decision: 'capture',
      kind: 'subtitle',
      reason: 'omniflow-subtitle',
    })
    expect(classifyOmniFlowNetworkResource({
      mimeType: 'application/octet-stream',
      stage: 'response',
      url: 'https://cdn.example/secret.base64key',
    }, defaultRules)).toMatchObject({
      decision: 'capture',
      kind: 'key',
      reason: 'omniflow-key',
    })
    expect(classifyOmniFlowNetworkResource({
      mimeType: 'image/avif',
      stage: 'response',
      url: 'https://cdn.example/cover',
    }, defaultRules)).toMatchObject({
      decision: 'capture',
      kind: 'image',
      reason: 'omniflow-image',
    })
    expect(classifyOmniFlowNetworkResource({
      mimeType: 'application/pdf',
      stage: 'response',
      url: 'https://cdn.example/document',
    }, defaultRules)).toMatchObject({
      decision: 'capture',
      kind: 'document',
      reason: 'omniflow-document',
    })
    expect(classifyOmniFlowNetworkResource({
      mimeType: 'application/octet-stream',
      stage: 'response',
      url: 'https://cdn.example/opaque',
    }, defaultRules)).toMatchObject({
      decision: 'ignore',
      reason: 'no-match',
    })
    expect(classifyOmniFlowNetworkResource({
      mimeType: 'video/mp2t',
      stage: 'response',
      url: 'https://cdn.example/segment.ts',
    }, defaultRules)).toMatchObject({
      decision: 'reject',
      reason: 'extension-disabled-or-size',
    })

    const blacklistRules = compileCatCatchRules({
      regex: [{
        blackList: true,
        regex: String.raw`https://blocked\.example/.*`,
        state: true,
        type: 'i',
      }],
    })
    expect(classifyOmniFlowNetworkResource({
      stage: 'request',
      url: 'https://blocked.example/cover.jpg',
    }, blacklistRules)).toMatchObject({
      decision: 'reject',
      reason: 'regex-blacklist',
    })
  })
})

describe('network.omniflow-settings-adaptation', () => {
  it('preserves ordinary groups, extracts explicit URLs, and gives enabled blocks priority on both addresses', () => {
    const settings = compileOmniFlowCaptureSettings({
      domainBlacklist: ['blocked.test'],
      regexRules: [
        { pattern: '/(preview|trailer)/' },
        { pattern: '^(https?://)partial.test/' },
        { pattern: 'target=(.+)$' },
        { pattern: '(^https://.+)&bytestart=.*' },
        { blacklist: true, pattern: '/private/' },
        { blacklist: true, enabled: false, pattern: '/public/' },
      ],
    })
    const check = (url: string) => classifyOmniFlowNetworkResource({ stage: 'request', url }, settings.rules, settings)
    const grouped = 'https://studio.test/preview/100'
    expect(check(grouped)).toMatchObject({ decision: 'capture', url: grouped })
    const protocolGroup = 'https://partial.test/movie'
    expect(check(protocolGroup)).toMatchObject({ decision: 'capture', url: protocolGroup })
    expect(check('https://studio.test/preview/private/100').decision).toBe('reject')
    const direct = 'https://cdn.test/public/a%2Fb.mp4'
    expect(check(`https://studio.test/wrapper?target=${encodeURIComponent(direct)}`))
      .toMatchObject({ decision: 'capture', url: direct })
    expect(check(`${direct}&bytestart=100`)).toMatchObject({ decision: 'capture', url: direct })
    for (const destination of ['https://blocked.test/movie', 'https://cdn.test/private/movie']) {
      expect(check(`https://studio.test/wrapper?target=${encodeURIComponent(destination)}`).decision).toBe('reject')
    }
  })

  it('honors a specific MIME without the family wildcard and respects empty configured media filters', () => {
    const settings = compileOmniFlowCaptureSettings({ mimeTypes: ['video/mp4'] })
    const media = { resourceType: 'media', stage: 'response' as const, url: 'https://cdn.test/opaque' }
    expect(classifyOmniFlowNetworkResource({ ...media, mimeType: 'video/mp4; codecs=avc1' }, settings.rules, settings))
      .toMatchObject({ decision: 'capture', kind: 'media' })
    for (const mimeType of ['video/webm', 'application/octet-stream']) {
      expect(classifyOmniFlowNetworkResource({ ...media, mimeType }, settings.rules, settings).decision)
        .not.toBe('capture')
    }
    const empty = compileOmniFlowCaptureSettings({})
    expect(classifyOmniFlowNetworkResource(media, empty.rules, empty).decision).not.toBe('capture')
    expect(classifyOmniFlowNetworkResource(media, compileCatCatchRules()).decision).toBe('capture')
  })

  it('compiles user extension, MIME, regex, and domain settings into the target policy', () => {
    const settings = compileOmniFlowCaptureSettings({
      domainBlacklist: ['blocked.example', 'blocked.allowed.example'],
      domainWhitelist: ['allowed.example'],
      extensions: ['asset', 'jpg', 'key'],
      mimeTypes: [],
      regexRules: [{
        enabled: true,
        ext: 'asset',
        flags: 'i',
        pattern: String.raw`(^https://allowed\.example/original)/rewrite$`,
      }],
    })

    expect(settings.allowsResourceUrl({
      url: 'https://media.allowed.example/file.asset',
    })).toBe(true)
    expect(settings.allowsResourceUrl({
      url: 'https://blocked.example/file.asset',
    })).toBe(false)
    expect(settings.allowsResourceUrl({
      url: 'https://blocked.allowed.example/file.asset',
    })).toBe(false)
    expect(settings.allowsResourceUrl({
      url: 'https://unlisted.example/file.asset',
    })).toBe(false)

    expect(classifyOmniFlowNetworkResource({
      mimeType: 'video/mp4',
      stage: 'response',
      url: 'https://allowed.example/movie.mp4',
    }, settings.rules, settings)).toMatchObject({
      decision: 'reject',
      reason: 'extension-disabled-or-size',
    })
    expect(classifyOmniFlowNetworkResource({
      mimeType: 'application/octet-stream',
      stage: 'response',
      url: 'https://allowed.example/file.asset',
    }, settings.rules, settings)).toMatchObject({
      decision: 'capture',
      extension: 'asset',
      kind: 'other',
    })
    expect(classifyOmniFlowNetworkResource({
      mimeType: 'image/jpeg',
      stage: 'response',
      url: 'https://allowed.example/cover.jpg',
    }, settings.rules, settings)).toMatchObject({
      decision: 'capture',
      kind: 'image',
    })
    expect(classifyOmniFlowNetworkResource({
      mimeType: 'image/png',
      stage: 'response',
      url: 'https://allowed.example/cover',
    }, settings.rules, settings)).toMatchObject({
      decision: 'ignore',
    })
    expect(classifyOmniFlowNetworkResource({
      stage: 'request',
      url: 'https://allowed.example/original/rewrite',
    }, settings.rules, settings)).toMatchObject({
      decision: 'capture',
      extension: 'asset',
      reason: 'regex',
      url: 'https://allowed.example/original',
    })
  })
})
