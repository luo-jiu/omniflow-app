import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import BrowserCredentialBars from './BrowserCredentialBars'
import AutoFillBar from './EmbeddedBrowserAutoFillBar'
import SaveBar from './EmbeddedBrowserPasswordSaveBar'

vi.mock('./EmbeddedBrowserAutoFillBar', () => ({ default: () => null }))
vi.mock('./EmbeddedBrowserPasswordSaveBar', () => ({ default: () => null }))

let view: TestRenderer.ReactTestRenderer
afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
})

it('clears the document account picker on full navigation and preserves a pending save after the login redirect', () => {
  const bridge = {
    onStateChange: vi.fn<Window['electronEmbeddedBrowser']['onStateChange']>(() => () => {}),
    onCredentialAutoFilled: vi.fn<Window['electronEmbeddedBrowser']['onCredentialAutoFilled']>(() => () => {}),
    onCredentialCaptured: vi.fn<Window['electronEmbeddedBrowser']['onCredentialCaptured']>(() => () => {}),
  }
  vi.stubGlobal('window', { electronEmbeddedBrowser: bridge })
  const tabId = 'fixture-tab'
  act(() => { view = TestRenderer.create(<BrowserCredentialBars tabId={tabId} />) })
  const state = bridge.onStateChange.mock.calls[0][0]
  const filled = bridge.onCredentialAutoFilled.mock.calls[0][0]
  const captured = bridge.onCredentialCaptured.mock.calls[0][0]
  const doc = { alternatives: [], documentId: 'doc', domain: 'example.test', filledUsername: 'fixture', tabId }
  act(() => filled(doc))
  act(() => state({ details: 'did-navigate-in-page', tabId }))
  act(() => state({ details: 'did-navigate', tabId: 'other-tab' }))
  expect(view.root.findAllByType(AutoFillBar)).toHaveLength(1)
  act(() => state({ details: 'did-navigate', tabId }))
  expect(view.root.findAllByType(AutoFillBar)).toHaveLength(0)

  act(() => captured({
    credentialRequestId: 'offer', domain: doc.domain, pageUrl: 'https://example.test', tabId, update: true, username: 'fixture',
  }))
  act(() => state({ details: 'did-navigate', tabId }))
  expect(view.root.findByType(SaveBar).props.credentialRequestId).toBe('offer')
})
