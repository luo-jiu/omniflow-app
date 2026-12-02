import type { ReactNode } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import type { AppLocale } from '@/shared/i18n'
import { I18nProvider } from '@/shared/i18n/react'
import { BrowserFeedbackContext } from './browser-window-feedback'
import CookieSettings from './cookies/components/EmbeddedBrowserCookieSettings'
import ExternalToolSettings from './external-tools/components/EmbeddedBrowserExternalToolSettings'
import { createDefaultEmbeddedBrowserExternalToolSettings } from './external-tools/model/embedded-browser-external-tools'
import PasswordSettings from './passwords/components/EmbeddedBrowserPasswordSettings'
import CaptureRuleSettings from './resources/components/EmbeddedBrowserCaptureRuleSettings'
import type { EmbeddedBrowserCaptureRuleSet } from './resources/model/embedded-browser-capture-rules'

vi.mock('@douyinfe/semi-ui', () => ({
  Button: 'button',
  Input: 'input',
  Modal: ({ children, footer, ...props }: { children: ReactNode; footer?: ReactNode; title: string; visible: boolean }) =>
    <div {...props}>{children}{footer}</div>,
  Spin: 'span',
  Switch: 'input',
  TextArea: 'textarea',
}))
vi.mock('@douyinfe/semi-icons', () => ({
  IconArrowLeft: () => null,
  IconChevronDown: () => null,
  IconChevronRight: () => null,
  IconDelete: () => null,
  IconPlus: () => null,
  IconSearch: () => null,
}))

const feedback = {
  writeText: vi.fn(),
  toast: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}
const onBack = vi.fn()
let view: TestRenderer.ReactTestRenderer

afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function renderSettings(locale: AppLocale, settings: ReactNode) {
  return <I18nProvider locale={locale}>
    <BrowserFeedbackContext.Provider value={feedback}>{settings}</BrowserFeedbackContext.Provider>
  </I18nProvider>
}

function button(name: string) {
  return view.root.findAllByType('button').find((node) => node.children.includes(name))!
}

it('updates an open capture rule editor and submits its untranslated draft', async () => {
  const rules: EmbeddedBrowserCaptureRuleSet = {
    domainBlacklist: [], domainWhitelist: [], extensions: ['mp4'], mimeTypes: [],
    regexRules: [
      { id: 'iqiyi-json', builtIn: true, enabled: true, flags: 'ig', label: '爱奇艺 JSON', pattern: 'fixture' },
      { id: 'fixture', builtIn: false, enabled: true, flags: 'ig', label: '我的规则', pattern: 'fixture' },
    ],
  }
  const getResourceCaptureRules = vi.fn(async () => rules)
  const updateResourceCaptureRules = vi.fn(async (input: EmbeddedBrowserCaptureRuleSet) => input)
  vi.stubGlobal('window', { electronEmbeddedBrowser: { getResourceCaptureRules, updateResourceCaptureRules } })
  const settings = <CaptureRuleSettings onBack={onBack} />

  await act(async () => { view = TestRenderer.create(renderSettings('zh-CN', settings)) })
  const field = view.root.findAllByType('textarea').find((node) => node.props.placeholder === 'https://example.com/.*' && !node.props.disabled)!
  act(() => field.props.onChange('['))
  await act(async () => { view.update(renderSettings('en-US', settings)) })
  expect(getResourceCaptureRules).toHaveBeenCalledOnce()
  expect(view.root.findByProps({ value: 'iQIYI JSON' })).toBeTruthy()
  expect(view.root.findByProps({ value: '我的规则' })).toBeTruthy()
  expect(view.root.findByProps({ value: '[' })).toBeTruthy()

  await act(async () => button('Save rules').props.onClick())
  expect(feedback.toast.error).toHaveBeenCalledWith('The regular expression for “我的规则” is invalid.')
  expect(updateResourceCaptureRules).not.toHaveBeenCalled()

  act(() => view.root.findByProps({ value: '[' }).props.onChange('example[.]com'))
  await act(async () => button('Save rules').props.onClick())
  expect(updateResourceCaptureRules).toHaveBeenCalledWith({
    ...rules,
    regexRules: [
      { ...rules.regexRules[0], ext: '' },
      { ...rules.regexRules[1], ext: '', pattern: 'example[.]com' },
    ],
  })
  expect(feedback.toast.success).toHaveBeenCalledWith('Capture rules saved')
})

it('keeps an external tool draft when changing locale and saves the original values', async () => {
  const original = createDefaultEmbeddedBrowserExternalToolSettings()
  const getExternalToolSettings = vi.fn(async () => original)
  const updateExternalToolSettings = vi.fn(async (input: typeof original) => input)
  vi.stubGlobal('window', {
    dispatchEvent: vi.fn(),
    electronEmbeddedBrowser: { getExternalToolSettings, updateExternalToolSettings },
  })
  const settings = <ExternalToolSettings onBack={onBack} />
  await act(async () => { view = TestRenderer.create(renderSettings('zh-CN', settings)) })
  act(() => view.root.findByProps({ 'aria-label': '命令模板' }).props.onChange('fixture "{url}" "中文"'))
  await act(async () => { view.update(renderSettings('en-US', settings)) })
  expect(getExternalToolSettings).toHaveBeenCalledOnce()
  expect(view.root.findByProps({ 'aria-label': 'Command template' }).props.value).toBe('fixture "{url}" "中文"')
  await act(async () => button('Save settings').props.onClick())
  expect(updateExternalToolSettings).toHaveBeenCalledWith({
    ...original, command: { ...original.command, template: 'fixture "{url}" "中文"' },
  })
  expect(feedback.toast.success).toHaveBeenCalledWith('External tool settings saved')
})

it('keeps a cookie detail open, formats its expiry, and removes the same fixture by URL and name', async () => {
  const cookie = { name: 'test-cookie', value: 'original-content', domain: '.example.test', path: '/path', secure: true,
    session: false, expirationDate: 1788000000 }
  const getCookies = vi.fn().mockResolvedValueOnce([cookie]).mockResolvedValueOnce([])
  const removeCookie = vi.fn(async () => {})
  vi.stubGlobal('window', { electronEmbeddedBrowser: { getCookies, removeCookie } })
  const settings = <CookieSettings onBack={onBack} />
  await act(async () => { view = TestRenderer.create(renderSettings('zh-CN', settings)) })
  act(() => view.root.findByProps({ className: 'cookie-domain-row' }).props.onClick())
  const expiry = view.root.findByProps({ className: 'cookie-item-expires' }).children
  act(() => view.root.findByProps({ className: 'cookie-item-row' }).props.onClick())
  await act(async () => { view.update(renderSettings('en-US', settings)) })
  expect(getCookies).toHaveBeenCalledOnce()
  expect(view.root.findByProps({ title: 'Cookie details' }).props.visible).toBe(true)
  expect(view.root.findByProps({ className: 'cookie-header-count' }).children).toEqual(['1 cookie'])
  expect(view.root.findByProps({ className: 'cookie-item-expires' }).children).not.toEqual(expiry)
  await act(async () => button('Delete this cookie').props.onClick())
  expect(removeCookie).toHaveBeenCalledWith('https://example.test/path', 'test-cookie')
  expect(view.root.findByProps({ className: 'cookie-empty-text' }).children).toEqual(['No cookies yet'])
})

it('advances password reveal only after the adapter reports a successful verification', async () => {
  const listPasswords = vi.fn(async () => [{ id: 'fixture', username: '样例用户', domain: 'example.test' }])
  const getDecryptedPassword = vi.fn().mockRejectedValueOnce(new Error('Authentication canceled'))
    .mockResolvedValueOnce('synthetic-value')
  vi.stubGlobal('window', { electronEmbeddedBrowser: { listPasswords, getDecryptedPassword } })
  const settings = <PasswordSettings onBack={onBack} />
  await act(async () => { view = TestRenderer.create(renderSettings('en-US', settings)) })
  act(() => view.root.findByProps({ className: 'pwd-domain-row' }).props.onClick())
  await act(async () => button('Show').props.onClick())
  expect(feedback.toast.error).not.toHaveBeenCalled()
  expect(button('Show')).toBeTruthy()
  await act(async () => button('Show').props.onClick())
  expect(button('Hide')).toBeTruthy()
  expect(view.root.findByProps({ className: 'pwd-item-username' }).children).toEqual(['样例用户'])
  expect(view.root.findByProps({ className: 'pwd-item-password' }).children).toEqual(['synthetic-value'])
  expect(getDecryptedPassword.mock.calls).toEqual([['fixture'], ['fixture']])
})
