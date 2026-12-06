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
  IconCrossStroked: () => null,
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

it('edits size conditions in the existing capture lists and rejects invalid ranges', async () => {
  const rules = { extensions: ['mp4'], mimeTypes: ['video/*'], regexRules: [], domainBlacklist: [], domainWhitelist: [] }
  const updateResourceCaptureRules = vi.fn(async input => input)
  vi.stubGlobal('window', { electronEmbeddedBrowser: { getResourceCaptureRules: async () => rules, updateResourceCaptureRules } })
  await act(async () => { view = TestRenderer.create(renderSettings('en-US', <CaptureRuleSettings onBack={onBack} />)) })
  const extensions = () => view.root.findAllByType('textarea')[0]
  act(() => extensions().props.onChange('mp4 ~ 100-1 KB'))
  await act(async () => button('Save rules').props.onClick())
  expect(feedback.toast.error).toHaveBeenCalledWith('The size condition in “mp4 ~ 100-1 kb” is invalid.')
  expect(updateResourceCaptureRules).not.toHaveBeenCalled()
  act(() => extensions().props.onChange('mp4 >= 1 MB'))
  await act(async () => button('Save rules').props.onClick())
  expect(updateResourceCaptureRules).toHaveBeenCalledWith(expect.objectContaining({ extensions: ['mp4 >= 1 mb'], mimeTypes: ['video/*'] }))
})

it('keeps the external tool draft on reset cancellation and on a failed reset', async () => {
  const original = createDefaultEmbeddedBrowserExternalToolSettings()
  const resetExternalToolSettings = vi.fn().mockRejectedValueOnce(new Error('fixture')).mockResolvedValue(original)
  vi.stubGlobal('window', {
    dispatchEvent: vi.fn(),
    electronEmbeddedBrowser: { getExternalToolSettings: async () => original, resetExternalToolSettings },
  })
  const settings = <ExternalToolSettings onBack={onBack} />
  await act(async () => { view = TestRenderer.create(renderSettings('en-US', settings)) })
  const template = () => view.root.findByProps({ 'aria-label': 'Command template' })
  act(() => template().props.onChange('pending fixture'))
  act(() => button('Restore defaults').props.onClick())
  expect(resetExternalToolSettings).not.toHaveBeenCalled()
  act(() => button('Cancel').props.onClick())
  expect(template().props.value).toBe('pending fixture')
  act(() => button('Restore defaults').props.onClick())
  await act(async () => button('Confirm reset').props.onClick())
  expect(feedback.toast.error).toHaveBeenCalledWith('Could not restore defaults')
  expect(template().props.value).toBe('pending fixture')
  await act(async () => button('Confirm reset').props.onClick())
  expect(resetExternalToolSettings).toHaveBeenCalledTimes(2)
  expect(template().props.value).toBe(original.command.template)
})

it('rejects an invalid enabled RPC endpoint before saving', async () => {
  const original = createDefaultEmbeddedBrowserExternalToolSettings()
  original.aria2.enabled = true
  const updateExternalToolSettings = vi.fn()
  vi.stubGlobal('window', {
    electronEmbeddedBrowser: { getExternalToolSettings: async () => original, updateExternalToolSettings },
  })
  await act(async () => { view = TestRenderer.create(renderSettings('en-US', <ExternalToolSettings onBack={onBack} />)) })
  act(() => view.root.findByProps({ 'aria-label': 'RPC URL' }).props.onChange('unusable'))
  await act(async () => button('Save settings').props.onClick())
  expect(updateExternalToolSettings).not.toHaveBeenCalled()
  expect(feedback.toast.error).toHaveBeenCalledWith('Enter an HTTP or HTTPS URL for the aria2 RPC endpoint.')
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

it('keeps a cookie detail open, formats its expiry, and removes the precise cookie identity', async () => {
  const cookie = { id: 'fixture:cookie', name: 'test-cookie', value: 'original-content', domain: '.example.test', path: '/path', secure: true,
    session: false, expirationDate: 1788000000 }
  const getCookies = vi.fn().mockResolvedValueOnce([cookie]).mockResolvedValueOnce([])
  const removeCookie = vi.fn(async () => {})
  vi.stubGlobal('window', { electronEmbeddedBrowser: { getCookies, removeCookie } })
  const settings = <CookieSettings onBack={onBack} />
  await act(async () => { view = TestRenderer.create(renderSettings('zh-CN', settings)) })
  act(() => view.root.findByProps({ className: 'site-domain-toggle' }).props.onClick())
  const expiry = view.root.findByProps({ className: 'cookie-item-expires' }).children
  act(() => view.root.findByProps({ className: 'site-item cookie-item' }).props.onClick())
  await act(async () => { view.update(renderSettings('en-US', settings)) })
  expect(getCookies).toHaveBeenCalledOnce()
  expect(view.root.findByProps({ title: 'Cookie details' }).props.visible).toBe(true)
  expect(view.root.findByProps({ className: 'site-total' }).children).toEqual(['1 cookie'])
  expect(view.root.findByProps({ className: 'cookie-item-expires' }).children).not.toEqual(expiry)
  await act(async () => button('Delete this cookie').props.onClick())
  expect(removeCookie).toHaveBeenCalledWith('fixture:cookie')
  expect(view.root.findByProps({ className: 'site-empty-text' }).children).toEqual(['No cookies yet'])
})

it('shows the real cookie group scope after a name search and confirms only the displayed domain snapshot', async () => {
  const cookies = ['prefs', 'session'].map(name => ({
    id: name, name, domain: 'example.test', path: '/', value: 'fixture', session: true,
  }))
  const removeCookiesByDomain = vi.fn(async () => {})
  vi.stubGlobal('window', { electronEmbeddedBrowser: { getCookies: async () => cookies, removeCookiesByDomain } })
  const settings = <CookieSettings onBack={onBack} />
  await act(async () => { view = TestRenderer.create(renderSettings('en-US', settings)) })
  act(() => view.root.findByType('input').props.onChange('prefs'))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 325)) })
  expect(view.root.findByProps({ className: 'site-domain-count' }).children).toEqual(['1 of 2'])
  const showConfirmation = () => view.root.findByProps({ className: 'site-delete' }).props.onClick({ stopPropagation() {} })
  act(showConfirmation)
  expect(removeCookiesByDomain).not.toHaveBeenCalled()
  const confirmation = () => view.root.findAll(node => node.type === 'div' && node.props.title === 'Clear all cookies for example.test')[0]
  expect(JSON.stringify(confirmation().findByType('p').children)).toContain('Clear 2 cookies')
  expect(JSON.stringify(confirmation().findByType('p').children)).toContain('1 matching cookie')
  act(() => confirmation().props.onCancel())
  expect(removeCookiesByDomain).not.toHaveBeenCalled()
  act(showConfirmation)
  await act(async () => confirmation().props.onOk())
  expect(removeCookiesByDomain).toHaveBeenCalledWith('example.test', ['prefs', 'session'])
})

it('keeps site and cookie detail rows as ordered siblings when expanding, collapsing and filtering', async () => {
  const first = 'alpha.example.test'
  const second = 'beta.example.test'
  const cookies = [[second, 'session-b'], [first, 'theme'], [first, 'session-a'], [first, 'language']]
    .map(([domain, name]) => ({ id: name, name, domain, path: '/', value: 'fixture', session: true }))
  vi.stubGlobal('window', { electronEmbeddedBrowser: { getCookies: async () => cookies } })
  await act(async () => { view = TestRenderer.create(renderSettings('en-US', <CookieSettings onBack={onBack} />)) })

  const order = () => {
    const rows = view.root.findByProps({ className: 'cookie-rows' })
    expect(view.root.findAllByProps({ className: 'cookie-columns' })).toHaveLength(1)
    expect(rows.findAllByProps({ className: 'cookie-columns' })).toHaveLength(0)
    return rows.children.map(row => {
      if (typeof row === 'string') return row
      if (row.props.className === 'site-domain') return row.findByProps({ className: 'site-domain-name' }).children[0]
      expect(row.type).toBe('button')
      expect(row.props.className).toBe('site-item cookie-item')
      expect(row.props['aria-expanded']).toBeUndefined()
      return row.findByProps({ className: 'cookie-item-name' }).children[0]
    })
  }
  const toggle = (index: number) => act(() =>
    view.root.findAllByProps({ className: 'site-domain-toggle' })[index].props.onClick(),
  )
  expect(order()).toEqual([first, second])
  toggle(0)
  toggle(1)
  expect(order()).toEqual([first, 'language', 'session-a', 'theme', second, 'session-b'])
  toggle(0)
  expect(order()).toEqual([first, second, 'session-b'])
  toggle(0)
  vi.useFakeTimers()
  try {
    act(() => view.root.findByType('input').props.onChange('session'))
    act(() => { vi.runOnlyPendingTimers() })
    expect(order()).toEqual([first, 'session-a', second, 'session-b'])
  } finally {
    vi.useRealTimers()
  }
})

it('advances password reveal only after the adapter reports a successful verification', async () => {
  const listPasswords = vi.fn(async () => [{ id: 'fixture', username: '样例用户', domain: 'example.test' }])
  const getDecryptedPassword = vi.fn().mockRejectedValueOnce(new Error('Authentication canceled'))
    .mockResolvedValueOnce('synthetic-value')
  vi.stubGlobal('window', { electronEmbeddedBrowser: { listPasswords, listBlacklistedDomains: async () => [], getDecryptedPassword } })
  const settings = <PasswordSettings onBack={onBack} />
  await act(async () => { view = TestRenderer.create(renderSettings('en-US', settings)) })
  act(() => view.root.findByProps({ className: 'site-domain-toggle' }).props.onClick())
  await act(async () => button('Show').props.onClick())
  expect(feedback.toast.error).not.toHaveBeenCalled()
  expect(button('Show')).toBeTruthy()
  await act(async () => button('Show').props.onClick())
  expect(button('Hide')).toBeTruthy()
  expect(view.root.findByProps({ className: 'pwd-item-username' }).children).toEqual(['样例用户'])
  expect(view.root.findByProps({ className: 'pwd-item-password' }).children).toEqual(['synthetic-value'])
  expect(getDecryptedPassword.mock.calls).toEqual([['fixture'], ['fixture']])
})

it('preserves multiline separators while editing and only returns after a successful save or an explicit discard', async () => {
  const rules = { domainBlacklist: [], domainWhitelist: [], extensions: ['mp4'], mimeTypes: [], regexRules: [] }
  const updateResourceCaptureRules = vi.fn().mockRejectedValueOnce(new Error('write failed'))
    .mockImplementation(async input => input)
  vi.stubGlobal('window', { electronEmbeddedBrowser: { getResourceCaptureRules: async () => rules, updateResourceCaptureRules } })
  await act(async () => { view = TestRenderer.create(renderSettings('en-US', <CaptureRuleSettings onBack={onBack} />)) })
  const back = () => view.root.findAllByType('button').find(node => node.props.className === 'capture-back-btn')!.props.onClick()
  const extensions = () => view.root.findAllByType('textarea').find(node => node.props.placeholder?.startsWith('mp4'))!
  act(back)
  expect(onBack).toHaveBeenCalledOnce()
  onBack.mockClear()
  const raw = 'mp4,\n.WEBM\n'
  act(() => extensions().props.onChange(raw))
  expect(extensions().props.value).toBe(raw)
  act(back)
  act(() => button('Keep editing').props.onClick())
  expect(extensions().props.value).toBe(raw)
  expect(updateResourceCaptureRules).not.toHaveBeenCalled()
  act(back)
  await act(async () => button('Save and return').props.onClick())
  expect(onBack).not.toHaveBeenCalled()
  expect(extensions().props.value).toBe(raw)
  act(back)
  await act(async () => button('Save and return').props.onClick())
  expect(updateResourceCaptureRules).toHaveBeenLastCalledWith({ ...rules, extensions: ['mp4', 'webm'] })
  expect(onBack).toHaveBeenCalledOnce()
  act(() => extensions().props.onChange('mkv'))
  act(back)
  act(() => button('Discard changes').props.onClick())
  expect(onBack).toHaveBeenCalledTimes(2)
  expect(updateResourceCaptureRules).toHaveBeenCalledTimes(2)
})


it('lists ignored sites, restores one and keeps the other after switching language', async () => {
  const ignored = new Set(['one.example.test', 'two.example.test'])
  const removeBlacklistedDomain = vi.fn(async (domain: string) => { ignored.delete(domain) })
  vi.stubGlobal('window', { electronEmbeddedBrowser: {
    listPasswords: async () => [], listBlacklistedDomains: async () => [...ignored], removeBlacklistedDomain,
  } })
  const settings = <PasswordSettings onBack={onBack} />
  await act(async () => { view = TestRenderer.create(renderSettings('zh-CN', settings)) })
  expect(view.root.findByProps({ 'aria-label': '恢复 one.example.test 的密码保存提醒' })).toBeTruthy()
  await act(async () => { view.update(renderSettings('en-US', settings)) })
  await act(async () => view.root.findByProps({ 'aria-label': 'Allow password saving prompts for one.example.test' }).props.onClick())
  expect(removeBlacklistedDomain).toHaveBeenCalledWith('one.example.test')
  expect(view.root.findAllByProps({ 'aria-label': 'Allow password saving prompts for one.example.test' })).toHaveLength(0)
  expect(view.root.findByProps({ 'aria-label': 'Allow password saving prompts for two.example.test' })).toBeTruthy()
})

it('opens cookie management from site information with the current page scope', async () => {
  const siteUrl = 'https://www.example.test/news/'
  const getCookies = vi.fn(async () => [])
  vi.stubGlobal('window', { electronEmbeddedBrowser: { getCookies } })
  await act(async () => {
    view = TestRenderer.create(renderSettings('en-US', <CookieSettings onBack={onBack} siteUrl={siteUrl} />))
  })
  expect(getCookies).toHaveBeenCalledWith({ url: siteUrl })
  expect(view.root.findByType('h1').children).toEqual(['Cookies for www.example.test'])
  expect(view.root.findAllByProps({ className: 'site-clear' })).toHaveLength(0)
})

it.each([
  ['cookies', 'Could not load cookies', 'No cookies yet'],
  ['passwords', 'Could not load passwords', 'No saved passwords'],
])('keeps the %s load failure distinct from a successful empty result and allows retry', async (page, failed, empty) => {
  const read = vi.fn().mockRejectedValueOnce(new Error('fixture')).mockResolvedValueOnce([])
  const settings = page === 'cookies' ? <CookieSettings onBack={onBack} /> : <PasswordSettings onBack={onBack} />
  vi.stubGlobal('window', { electronEmbeddedBrowser: { getCookies: read, listPasswords: read, listBlacklistedDomains: async () => [] } })
  await act(async () => { view = TestRenderer.create(renderSettings('en-US', settings)) })
  expect(view.root.findByProps({ role: 'alert' }).findByType('span').children).toEqual([failed])
  await act(async () => button('Retry').props.onClick())
  expect(read).toHaveBeenCalledTimes(2)
  expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(0)
  expect(view.root.findAllByType('div').some(node => node.children.includes(empty))).toBe(true)
})
