import type { CapturedResourceKind } from '../../contracts/captured-resource'
import { parseCaptureTypeRule } from '../../contracts/capture-type-rule'
import {
  classifyResource,
  type NetworkResourceClassification,
  type NetworkResourceInput,
} from '../../cat-catch-port/network/classifier'
import {
  CAT_CATCH_DEFAULT_EXTENSION_RULES,
  CAT_CATCH_DEFAULT_MIME_RULES,
  compileCatCatchRules,
  checkCatCatchSize,
  type CompiledCatCatchSizedRule,
  type CatCatchCompiledRules,
  type CatCatchExtensionRule,
  type CatCatchMimeRule,
  type CatCatchRegexRule,
} from '../../cat-catch-port/network/rules'

export type OmniFlowProductResourceKind = 'document' | 'image' | 'key' | 'subtitle'

export type OmniFlowNetworkResourceClassification = Omit<
  NetworkResourceClassification,
  'kind' | 'reason'
> & {
  kind?: CapturedResourceKind
  reason: NetworkResourceClassification['reason']
    | 'capture-filter'
    | 'omniflow-document'
    | 'omniflow-image'
    | 'omniflow-key'
    | 'omniflow-subtitle'
}

export type OmniFlowResourceSignalInput = {
  size?: number
  browserMediaDestination?: 'audio' | 'video' | 'media'
  declaredKind?: string
  extension?: string
  mimeType?: string
  resourceType?: string
  url: string
}

export type OmniFlowCaptureRegexSetting = {
  blacklist?: boolean
  enabled?: boolean
  ext?: string
  flags?: string
  pattern: string
}

export type OmniFlowCaptureSettings = {
  domainBlacklist?: readonly string[]
  domainWhitelist?: readonly string[]
  extensions?: readonly string[]
  mimeTypes?: readonly string[]
  regexRules?: readonly OmniFlowCaptureRegexSetting[]
}

export type CompiledOmniFlowCaptureSettings = {
  matchesSize(input: OmniFlowResourceSignalInput): boolean
  allowsProductResource(input: OmniFlowResourceSignalInput): boolean
  allowsResourceUrl(input: { pageUrl?: string; url: string }): boolean
  rules: CatCatchCompiledRules
}

export type OmniFlowProductCapturePolicy = Pick<
  CompiledOmniFlowCaptureSettings,
  'allowsProductResource' | 'allowsResourceUrl' | 'matchesSize'
>

const imageExtensions = new Set([
  'avif', 'bmp', 'gif', 'ico', 'jpeg', 'jpg', 'png', 'svg', 'webp',
])
const subtitleExtensions = new Set([
  'ass', 'dfxp', 'idx', 'krc', 'ksc', 'lrc', 'lyric', 'lyrics', 'qrc', 'sami',
  'sbv', 'scc', 'smi', 'srt', 'ssa', 'stl', 'sub', 'sup', 'trc', 'ttml', 'vtt',
  'webvtt', 'yrc',
])
const keyExtensions = new Set(['base64key', 'key'])
const genericMediaMimeTypes = new Set(['', 'application/octet-stream', 'binary/octet-stream',
  'application/binary', 'application/x-binary', 'application/force-download', 'application/download',
  'application/x-download', 'application/unknown', 'application/x-unknown'])
const manifestExtensions = new Set(['m3u', 'm3u8', 'mpd'])
const mediaExtensions = new Set(
  CAT_CATCH_DEFAULT_EXTENSION_RULES
    .map(rule => rule.ext)
    .filter(extension => (
      !manifestExtensions.has(extension)
      && !subtitleExtensions.has(extension)
    )),
)
const manifestMimeTypes = new Set([
  'application/dash+xml',
  'application/mpegurl',
  'application/octet-stream-m3u8',
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
  'audio/mpegurl',
  'audio/x-mpegurl',
])
const subtitleMimeTypes = new Set([
  'application/ttml+xml',
  'application/x-srt',
  'application/x-subrip',
  'application/x-subtitle',
  'text/srt',
  'text/vtt',
  'text/x-ass',
  'text/x-srt',
  'text/x-ssa',
])
const capturedResourceKinds = new Set<CapturedResourceKind>([
  'document', 'image', 'key', 'manifest', 'media', 'other', 'subtitle',
])

function normalizeExtension(value?: string) {
  return String(value || '').trim().replace(/^\./, '').toLowerCase()
}

function normalizeMimeType(value?: string) {
  return String(value || '').split(';')[0]?.trim().toLowerCase() || ''
}

function parseUrlFile(url: string) {
  try {
    const rawName = new URL(url).pathname.split('/').pop() || ''
    const name = decodeURI(rawName)
    const extension = name.includes('.')
      ? normalizeExtension(name.split('.').pop())
      : ''
    return { extension, name: name || undefined }
  } catch {
    return { extension: '', name: undefined }
  }
}

function hasSubtitleMimeType(mimeType: string) {
  return subtitleMimeTypes.has(mimeType)
    || mimeType.includes('subrip')
    || mimeType.includes('subtitle')
    || mimeType.includes('ttml+xml')
}

function matchesMimePattern(mimeType: string, pattern: string) {
  if (!mimeType || !pattern) return false
  return pattern.endsWith('/*')
    ? mimeType.startsWith(pattern.slice(0, -1))
    : mimeType === pattern
}

function normalizeDomain(value: unknown) {
  return String(value ?? '').trim().toLowerCase()
}

function extractHostname(value: unknown) {
  try {
    return new URL(String(value ?? '')).hostname.toLowerCase()
  } catch {
    return ''
  }
}

function matchesDomain(hostname: string, domain: string) {
  return hostname === domain || hostname.endsWith(`.${domain}`)
}

function compileExtensionSettings(extensions: Set<string>): CatCatchExtensionRule[] {
  const known = new Set<string>()
  const rules = CAT_CATCH_DEFAULT_EXTENSION_RULES.map((rule) => {
    known.add(rule.ext)
    return { ...rule, state: extensions.has(rule.ext) }
  })
  for (const extension of extensions) {
    if (known.has(extension)) continue
    rules.push({ ext: extension, operator: '>=', size: 0, state: true, unit: 'KB' })
  }
  return rules
}

function compileMimeSettings(mimeTypes: Set<string>): CatCatchMimeRule[] {
  const known = new Set<string>()
  // The port checks wildcards first. A disabled video/* must leave room for an explicit video/mp4.
  const explicitFamilies = new Set(Array.from(mimeTypes, type => type.split('/')[0]))
  const rules = CAT_CATCH_DEFAULT_MIME_RULES.filter(rule => !rule.type.endsWith('/*')
    || mimeTypes.has(rule.type) || !explicitFamilies.has(rule.type.split('/')[0])).map((rule) => {
    known.add(rule.type)
    return { ...rule, state: mimeTypes.has(rule.type) }
  })
  for (const mimeType of mimeTypes) {
    if (known.has(mimeType)) continue
    rules.push({ operator: '>=', size: 0, state: true, type: mimeType, unit: 'KB' })
  }
  return rules
}

function compileRegexSettings(settings: readonly OmniFlowCaptureRegexSetting[]) {
  const rules = settings.map((setting): CatCatchRegexRule => ({
    blackList: Boolean(setting.blacklist),
    ext: normalizeExtension(setting.ext),
    regex: String(setting.pattern || ''),
    state: setting.enabled !== false,
    type: String(setting.flags || '').trim() || 'ig',
  }))
  return [...rules.filter(rule => rule.blackList), ...rules.filter(rule => !rule.blackList)]
}

// Parentheses group normal matching expressions. Only a captured HTTP(S) address is a rewrite.
function resolveGroupedUrl(match: RegExpExecArray, originalUrl: string) {
  const captured = match.slice(1).join('')
  try {
    const url = /^https?%3a/i.test(captured) ? decodeURIComponent(captured) : captured
    if (/^https?:\/\//i.test(url) && new URL(url).hostname) return url
  } catch {
    // A partial protocol or encoded fragment is an ordinary group, not a destination.
  }
  return originalUrl
}

/** Compiles the persisted OmniFlow settings without reimplementing Cat Catch rules. */
export function compileOmniFlowCaptureSettings(
  input: OmniFlowCaptureSettings,
): CompiledOmniFlowCaptureSettings {
  const conditions = new Map<string, CompiledCatCatchSizedRule>()
  function readTypes(values: readonly string[], normalize: (value: string) => string) {
    const names = new Set<string>()
    for (const value of values) {
      const rule = parseCaptureTypeRule(value)
      if (!rule) continue
      const name = normalize(rule.name)
      names.add(name)
      if (rule.condition) conditions.set(name, rule.condition)
    }
    return names
  }
  const extensions = readTypes(input.extensions || [], normalizeExtension)
  const mimeTypes = readTypes(input.mimeTypes || [], normalizeMimeType)
  const domainBlacklist = Array.from(new Set(
    (input.domainBlacklist || []).map(normalizeDomain).filter(Boolean),
  ))
  const domainWhitelist = Array.from(new Set(
    (input.domainWhitelist || []).map(normalizeDomain).filter(Boolean),
  ))

  return {
    matchesSize(resource) {
      const size = resource.size
      // Running cache tracks report bytes buffered so far, not the file's size.
      if (!conditions.size || size === undefined || resource.resourceType === 'mse-stream') return true
      const extension = normalizeExtension(resource.extension) || parseUrlFile(resource.url).extension
      const mime = normalizeMimeType(resource.mimeType)
      const rules = [conditions.get(extension), conditions.get(mime), conditions.get(mime.split('/')[0] + '/*')]
      if (resource.browserMediaDestination && genericMediaMimeTypes.has(mime)) {
        const dest = resource.browserMediaDestination
        if (dest === 'audio' || dest === 'video') rules.push(conditions.get(dest + '/*'))
        if (dest === 'media' && !extension && mimeTypes.has('audio/*') && mimeTypes.has('video/*')) {
          const candidates = [conditions.get('audio/*'), conditions.get('video/*')]
          if (candidates.every(rule => rule && !checkCatCatchSize(size, rule))) return false
        }
      }
      return rules.every(rule => !rule || checkCatCatchSize(size, rule))
    },
    allowsProductResource(resource) {
      const parsedFile = parseUrlFile(resource.url)
      const extension = normalizeExtension(resource.extension) || parsedFile.extension
      const mimeType = normalizeMimeType(resource.mimeType)
      if (!extension && resource.browserMediaDestination && genericMediaMimeTypes.has(mimeType)) {
        const dest = resource.browserMediaDestination
        if (dest === 'media' ? mimeTypes.has('audio/*') && mimeTypes.has('video/*') : mimeTypes.has(dest + '/*')) return true
      }
      if (extension && extensions.has(extension)) return true
      if (mimeType && Array.from(mimeTypes).some(pattern => matchesMimePattern(mimeType, pattern))) {
        return true
      }
      return String(resource.resourceType || '').toLowerCase() === 'key'
        && (extensions.has('key') || extensions.has('base64key'))
    },
    allowsResourceUrl({ pageUrl, url }) {
      const hostname = extractHostname(url) || extractHostname(pageUrl)
      if (
        domainWhitelist.length > 0
        && !domainWhitelist.some(domain => matchesDomain(hostname, domain))
      ) {
        return false
      }
      return !hostname || !domainBlacklist.some(domain => matchesDomain(hostname, domain))
    },
    rules: compileCatCatchRules({
      extensions: compileExtensionSettings(extensions),
      mimeTypes: compileMimeSettings(mimeTypes),
      regex: compileRegexSettings(input.regexRules || []),
    }),
  }
}

export function classifyOmniFlowOnlyResource(
  input: OmniFlowResourceSignalInput,
): OmniFlowProductResourceKind | null {
  const extension = normalizeExtension(input.extension) || parseUrlFile(input.url).extension
  const mimeType = normalizeMimeType(input.mimeType)
  const resourceType = String(input.resourceType || '').trim().toLowerCase()

  if (keyExtensions.has(extension) || resourceType === 'key') return 'key'
  if (subtitleExtensions.has(extension) || hasSubtitleMimeType(mimeType)) return 'subtitle'
  if (extension === 'pdf' || mimeType === 'application/pdf') return 'document'
  if (imageExtensions.has(extension) || mimeType.startsWith('image/')) return 'image'
  return null
}

/**
 * Cat Catch remains authoritative for its own network rules. OmniFlow additions
 * only fill product-owned resource kinds and never bypass a regex blacklist.
 */
export function classifyOmniFlowNetworkResource(
  input: NetworkResourceInput & Pick<OmniFlowResourceSignalInput, 'browserMediaDestination'>,
  rules: CatCatchCompiledRules,
  productPolicy?: OmniFlowProductCapturePolicy,
): OmniFlowNetworkResourceClassification {
  const upstream = classifyResource(input, rules, productPolicy ? resolveGroupedUrl : undefined)
  if (input.stage === 'response' && productPolicy && !productPolicy.matchesSize({
    ...input, extension: upstream.reason === 'content-disposition' ? upstream.extension : undefined,
  })) return { decision: 'reject', reason: 'capture-filter', url: input.url }
  if (upstream.decision === 'capture') {
    if (productPolicy && upstream.url !== input.url
      && (!productPolicy.allowsResourceUrl({ url: upstream.url })
        || classifyResource({ stage: 'request', url: upstream.url }, rules, resolveGroupedUrl).decision === 'reject')) {
      return { decision: 'reject', reason: 'capture-filter', url: input.url }
    }
    if (upstream.reason === 'resource-type' && productPolicy && !productPolicy.allowsProductResource(input)) {
      return { decision: 'ignore', reason: 'capture-filter', url: input.url }
    }
    if (input.browserMediaDestination && genericMediaMimeTypes.has(normalizeMimeType(input.mimeType))
      && !parseUrlFile(input.url).extension && (upstream.reason === 'resource-type' || upstream.reason === 'mime-type')) {
      return { ...upstream, kind: 'media', extension: undefined }
    }
    if (upstream.kind === 'other' || upstream.reason === 'mime-type') {
      // Acceptance follows Cat Catch's extension-first rules. Determine the display kind
      // from the accepted response, including streams served under image filenames.
      const kind = classifyCapturedKind({
        extension: upstream.extension,
        mimeType: upstream.mimeType || input.mimeType,
        resourceType: input.resourceType,
        url: upstream.url,
      })
      if (kind !== 'other') return { ...upstream, kind }
    }
    return upstream
  }
  if (upstream.reason === 'regex-blacklist') {
    return upstream
  }
  if (input.stage !== 'response') return upstream

  const parsedFile = parseUrlFile(input.url)
  const mimeType = normalizeMimeType(input.mimeType)
  const kind = classifyOmniFlowOnlyResource({
    extension: parsedFile.extension,
    mimeType,
    resourceType: input.resourceType,
    url: input.url,
  })
  if (!kind) return upstream
  if (productPolicy && !productPolicy.allowsProductResource({
    extension: parsedFile.extension,
    mimeType,
    resourceType: input.resourceType,
    url: input.url,
  })) {
    return upstream
  }

  return {
    decision: 'capture',
    extension: parsedFile.extension || undefined,
    kind,
    mimeType: mimeType || undefined,
    name: parsedFile.name,
    reason: `omniflow-${kind}`,
    url: input.url,
  }
}

export function classifyConfiguredProbeResource(
  input: OmniFlowResourceSignalInput,
  settings: CompiledOmniFlowCaptureSettings,
  pageOrigin: string | null,
): OmniFlowResourceSignalInput | null {
  if (!settings.allowsResourceUrl({ url: input.url, pageUrl: pageOrigin ?? undefined })) return null
  if (!settings.matchesSize(input)) return null
  const request = classifyOmniFlowNetworkResource({ stage: 'request', url: input.url }, settings.rules, settings)
  if (request.decision === 'reject') return null
  if (request.decision === 'capture') {
    return { ...input, url: request.url, extension: request.extension || input.extension }
  }
  const response = classifyOmniFlowNetworkResource({ ...input, stage: 'response' }, settings.rules, settings)
  if (response.decision === 'capture') return input
  // A page-generated blob has no filename. Its discovery may supply a format independently of the URL.
  if (response.decision === 'ignore' && input.extension && settings.allowsProductResource(input)) return input
  return null
}

export function classifyCapturedKind(
  input: OmniFlowResourceSignalInput,
): CapturedResourceKind {
  const extension = normalizeExtension(input.extension) || parseUrlFile(input.url).extension
  const mimeType = normalizeMimeType(input.mimeType)
  const resourceType = String(input.resourceType || '').trim().toLowerCase()

  if (manifestExtensions.has(extension) || manifestMimeTypes.has(mimeType)) return 'manifest'
  if (
    mediaExtensions.has(extension)
    || mimeType.startsWith('audio/')
    || mimeType.startsWith('video/')
    || mimeType === 'application/m4s'
    || mimeType === 'application/ogg'
    || resourceType === 'media'
    || resourceType === 'mse-stream'
  ) {
    return 'media'
  }

  const productKind = classifyOmniFlowOnlyResource({
    extension,
    mimeType,
    resourceType,
    url: input.url,
  })
  if (productKind) return productKind

  const declaredKind = String(input.declaredKind || '').trim() as CapturedResourceKind
  return capturedResourceKinds.has(declaredKind) ? declaredKind : 'other'
}
