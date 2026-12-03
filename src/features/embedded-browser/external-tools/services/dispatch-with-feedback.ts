import { getCurrentAppLanguage } from '@/features/user/preferences/app-language'
import { getTranslator, type Translate } from '@/shared/i18n'
import type { BrowserWindowFeedback } from '../../browser-window-feedback'
import type { EmbeddedBrowserExternalToolOption, EmbeddedBrowserExternalToolReceipt } from '../model/embedded-browser-external-tools'
import { dispatchEmbeddedBrowserExternalTool } from './embedded-browser-external-tool.api'

type CapturedResource = { id: string; tabId: string; name?: string }
type Failure = Extract<EmbeddedBrowserExternalToolReceipt, { status: 'failed' }>
const failures = {
  command: 'capture.external.commandFailed',
  'command-template': 'browser-settings.external.invalidCommand',
  connection: 'capture.external.connection',
  disabled: 'capture.external.disabled',
  'invalid-url': 'browser-settings.external.invalidRpcUrl',
  protocol: 'capture.external.protocolFailed',
  rejected: 'capture.external.rejected',
  resource: 'capture.external.resource',
  timeout: 'capture.external.timeout',
  unconfirmed: 'capture.external.unconfirmed',
} as const

function failureText(t: Translate, receipt: Failure) {
  return receipt.reason === 'http'
    ? t('capture.external.http', { status: receipt.httpStatus })
    : t(failures[receipt.reason])
}

const successKeys = {
  queued: 'capture.external.queued',
  'command-started': 'capture.external.started',
  'protocol-opened': 'capture.external.opened',
} as const

export async function dispatchWithFeedback(
  tool: EmbeddedBrowserExternalToolOption,
  resources: readonly CapturedResource[],
  toast: BrowserWindowFeedback['toast'],
): Promise<void> {
  let confirmed = 0
  for (const resource of resources) {
    let receipt: EmbeddedBrowserExternalToolReceipt
    try {
      receipt = await dispatchEmbeddedBrowserExternalTool(tool.key, { resourceId: resource.id, tabId: resource.tabId })
    } catch {
      receipt = { status: 'failed', reason: 'resource' }
    }
    const t = getTranslator(getCurrentAppLanguage())
    if (!receipt || receipt.status === 'failed') {
      const reason = receipt ? failureText(t, receipt) : t('capture.card.externalFailed')
      toast.error(resources.length === 1 ? reason : t('capture.external.batchStopped', {
        confirmed, total: resources.length, resource: resource.name || t('capture.external.unnamed'), reason,
      }))
      return
    }

    confirmed++
    if (confirmed === resources.length) {
      toast.success(t(successKeys[receipt.status], { name: tool.label, count: confirmed }))
    }
  }
}
