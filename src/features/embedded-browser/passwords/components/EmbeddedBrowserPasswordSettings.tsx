import { useBrowserSettingsI18n } from '../../useBrowserSettingsI18n'
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react'
import { Input, Spin } from '@douyinfe/semi-ui'
import OutlineIcon from '@/components/ui/outline-icon'
import { CompactModal } from '@/components/ui/compact-modal'
import { useWorkspaceModalHost } from '@/components/ui/use-workspace-modal-host'
import { BrowserSettingsLoadError } from '../../components/BrowserSettingsLoadError'
import { BrowserSiteSettings } from '../../components/browser-site-settings-styles'
import {
  deleteAllSavedPasswords,
  deleteSitePasswords,
  deleteSavedPassword,
  fetchSavedPasswords,
  fetchIgnoredPasswordDomains,
  allowPasswordSaving,
  getDecryptedPassword,
  groupPasswordsByDomain,
  type EmbeddedBrowserPasswordDomainGroup,
} from '../services/embedded-browser-password.api'

type EmbeddedBrowserPasswordSettingsProps = {
  onBack: () => void
}

export default function EmbeddedBrowserPasswordSettings({ onBack }: EmbeddedBrowserPasswordSettingsProps) {
  const { t, feedbackText } = useBrowserSettingsI18n()
  const { toast: Toast } = useBrowserWindowFeedback();
  const [groups, setGroups] = React.useState<EmbeddedBrowserPasswordDomainGroup[]>([])
  const [loading, setLoading] = React.useState(true)
  const [loadFailed, setLoadFailed] = React.useState(false)
  const [ignoredDomains, setIgnoredDomains] = React.useState<string[]>([])
  const [searchText, setSearchText] = React.useState('')
  const [expandedDomains, setExpandedDomains] = React.useState<Set<string>>(new Set())
  const [clearAllConfirmVisible, setClearAllConfirmVisible] = React.useState(false)
  const [removal, setRemoval] = React.useState<{ domain: string; ids: string[]; matched: number } | null>(null)
  const [operating, setOperating] = React.useState(false)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const siteDialogHost = useWorkspaceModalHost(Boolean(removal), () => { if (!operating) setRemoval(null) }, !operating, rootRef.current?.ownerDocument)
  const clearDialogHost = useWorkspaceModalHost(clearAllConfirmVisible, () => { if (!operating) setClearAllConfirmVisible(false) }, !operating, rootRef.current?.ownerDocument)
  const [revealedPasswords, setRevealedPasswords] = React.useState<Map<string, string>>(new Map())
  const revealTimersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const searchTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const [debouncedSearch, setDebouncedSearch] = React.useState('')

  React.useEffect(() => {
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current)
    }
    searchTimerRef.current = setTimeout(() => {
      setDebouncedSearch(searchText.trim().toLowerCase())
    }, 300)
    return () => {
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current)
      }
    }
  }, [searchText])

  React.useEffect(() => {
    const timers = revealTimersRef.current
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer)
      }
    }
  }, [])

  const latestRead = React.useRef<symbol>()
  const loadPasswords = React.useCallback(async () => {
    const request = Symbol()
    latestRead.current = request
    setLoading(true)
    setLoadFailed(false)
    try {
      const [entries, ignored] = await Promise.all([fetchSavedPasswords(), fetchIgnoredPasswordDomains()])
      if (latestRead.current !== request) return
      setGroups(groupPasswordsByDomain(entries))
      setIgnoredDomains(ignored)
    } catch {
      if (latestRead.current !== request) return
      setGroups([])
      setIgnoredDomains([])
      setLoadFailed(true)
    } finally {
      if (latestRead.current === request) setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    void loadPasswords()
    return () => { latestRead.current = undefined }
  }, [loadPasswords])

  const restoreSaving = async (domain: string) => {
    setOperating(true)
    try {
      await allowPasswordSaving(domain)
      await loadPasswords()
      Toast.success(feedbackText('browser-settings.passwords.allowSuccess', { domain }))
    } catch {
      Toast.error(feedbackText('browser-settings.passwords.allowFailed'))
    } finally {
      setOperating(false)
    }
  }

  const visibleIgnoredDomains = ignoredDomains.filter(domain => domain.includes(debouncedSearch))
  const filteredGroups = React.useMemo(() => {
    if (!debouncedSearch) {
      return groups
    }
    const result: EmbeddedBrowserPasswordDomainGroup[] = []
    for (const group of groups) {
      if (group.domain.toLowerCase().includes(debouncedSearch)) {
        result.push(group)
        continue
      }
      const matched = group.passwords.filter(
        (p) => p.username.toLowerCase().includes(debouncedSearch),
      )
      if (matched.length > 0) {
        result.push({
          domain: group.domain,
          passwordCount: matched.length,
          passwords: matched,
        })
      }
    }
    return result
  }, [groups, debouncedSearch])

  const totalCount = React.useMemo(
    () => groups.reduce((sum, g) => sum + g.passwordCount, 0),
    [groups],
  )

  const toggleDomain = React.useCallback((domain: string) => {
    setExpandedDomains((prev) => {
      const next = new Set(prev)
      if (next.has(domain)) {
        next.delete(domain)
      } else {
        next.add(domain)
      }
      return next
    })
  }, [])

  const handleDeletePassword = React.useCallback(async (id: string) => {
    setOperating(true)
    try {
      await deleteSavedPassword(id)
      Toast.success(feedbackText('browser-settings.passwords.deleted'))
      setRevealedPasswords((prev) => {
        const next = new Map(prev)
        next.delete(id)
        return next
      })
      const timer = revealTimersRef.current.get(id)
      if (timer) {
        clearTimeout(timer)
        revealTimersRef.current.delete(id)
      }
      await loadPasswords()
    } catch {
      Toast.error(feedbackText('browser-settings.passwords.deleteFailed'))
    } finally {
      setOperating(false)
    }
  }, [feedbackText, Toast, loadPasswords])

  const handleDeleteDomain = async () => {
    if (!removal) return
    setOperating(true)
    try {
      await deleteSitePasswords(removal.domain, removal.ids)
      setRemoval(null)
      for (const id of removal.ids) {
        clearTimeout(revealTimersRef.current.get(id))
        revealTimersRef.current.delete(id)
      }
      setRevealedPasswords(current => {
        const next = new Map(current)
        for (const id of removal.ids) next.delete(id)
        return next
      })
      Toast.success(feedbackText('browser-settings.passwords.domainDeleted', { domain: removal.domain }))
      await loadPasswords()
    } catch {
      Toast.error(feedbackText('browser-settings.passwords.deleteFailed'))
    } finally { setOperating(false) }
  }

  const handleClearAll = React.useCallback(async () => {
    setOperating(true)
    try {
      await deleteAllSavedPasswords()
      Toast.success(feedbackText('browser-settings.passwords.cleared'))
      setClearAllConfirmVisible(false)
      setExpandedDomains(new Set())
      setRevealedPasswords(new Map())
      for (const timer of revealTimersRef.current.values()) {
        clearTimeout(timer)
      }
      revealTimersRef.current.clear()
      await loadPasswords()
    } catch {
      Toast.error(feedbackText('browser-settings.passwords.clearFailed'))
    } finally {
      setOperating(false)
    }
  }, [feedbackText, Toast, loadPasswords])

  const handleRevealPassword = React.useCallback(async (id: string) => {
    if (revealedPasswords.has(id)) {
      setRevealedPasswords((prev) => {
        const next = new Map(prev)
        next.delete(id)
        return next
      })
      const timer = revealTimersRef.current.get(id)
      if (timer) {
        clearTimeout(timer)
        revealTimersRef.current.delete(id)
      }
      return
    }
    try {
      const result = await getDecryptedPassword(id)
      if (result.status === 'cancelled') return
      setRevealedPasswords((prev) => new Map(prev).set(id, result.password))
      const timer = setTimeout(() => {
        setRevealedPasswords((prev) => {
          const next = new Map(prev)
          next.delete(id)
          return next
        })
        revealTimersRef.current.delete(id)
      }, 10_000)
      revealTimersRef.current.set(id, timer)
    } catch {
      Toast.error(feedbackText('browser-settings.passwords.revealFailed'))
    }
  }, [feedbackText, Toast, revealedPasswords])

  return (
    <BrowserSiteSettings ref={rootRef}>
      <header className="site-header">
        <div className="site-heading">
          <button
            type="button"
            className="site-back"
            onClick={onBack}
            aria-label={t('browser-settings.shared.back')}
          >
            <OutlineIcon name="back" inheritColor />
          </button>
          <div className="site-heading-text">
            <h1>{t('browser-settings.passwords.title')}</h1>
            {!loading && !loadFailed && (
              <span className="site-total">{t('browser-settings.passwords.count', { count: totalCount })}</span>
            )}
          </div>
        </div>
        <div className="site-search">
          <Input
            prefix={<OutlineIcon name="search" variant="rounded" inheritColor />}
            clearIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
            placeholder={t('browser-settings.passwords.search')}
            aria-label={t('browser-settings.passwords.search')}
            value={searchText}
            onChange={(v) => setSearchText(v)}
            showClear
          />
        </div>
        <button
          type="button"
          className="site-clear"
          onClick={() => setClearAllConfirmVisible(true)}
          disabled={operating || totalCount === 0}
        >
          {t('browser-settings.passwords.clearAll')}
        </button>
      </header>

      <div className="site-list">
        {loading ? (
          <div className="site-empty" role="status" aria-label={t('browser-settings.shared.loading')}>
            <Spin size="small" indicator={<OutlineIcon name="loading" inheritColor />} />
          </div>
        ) : loadFailed ? (
          <div className="site-empty"><BrowserSettingsLoadError message={t('browser-settings.passwords.loadFailed')} onRetry={loadPasswords} /></div>
        ) : filteredGroups.length === 0 && visibleIgnoredDomains.length === 0 ? (
          <div className="site-empty">
            <div className="site-empty-text">
              {debouncedSearch ? t('browser-settings.passwords.noMatch') : t('browser-settings.passwords.empty')}
            </div>
          </div>
        ) : (
          filteredGroups.map((group) => {
            const all = groups.find(item => item.domain === group.domain)!
            const isExpanded = expandedDomains.has(group.domain)
            return (
              <div key={group.domain} className="site-group">
                <div className="site-domain">
                  <button className="site-domain-toggle" type="button"
                    aria-expanded={isExpanded} onClick={() => toggleDomain(group.domain)}>
                    <span className="site-chevron">
                      <OutlineIcon name={isExpanded ? 'chevron-down' : 'chevron-right'} inheritColor />
                    </span>
                    <span className="site-domain-name">{group.domain}</span>
                    <span className="site-domain-count">{all.passwordCount === group.passwordCount ? t('browser-settings.passwords.domainCount', { count: group.passwordCount }) : t('browser-settings.passwords.matches', { matched: group.passwordCount, total: all.passwordCount })}</span>
                  </button>
                  <button
                    type="button"
                    className="site-delete"
                    onClick={() => {
                      setRemoval({ domain: group.domain, ids: all.passwords.map(entry => entry.id), matched: group.passwordCount })
                    }}
                    disabled={operating}
                    title={t('browser-settings.passwords.deleteDomain', { domain: group.domain })}
                    aria-label={t('browser-settings.passwords.deleteDomain', { domain: group.domain })}
                  >
                    <OutlineIcon name="trash" variant="rounded" inheritColor />
                  </button>
                </div>
                {isExpanded && (
                  <div className="site-items">
                    {group.passwords.map((entry) => {
                      const revealed = revealedPasswords.get(entry.id)
                      return (
                        <div key={entry.id} className="site-item pwd-item">
                          <span className="pwd-item-username">{entry.username}</span>
                          <span className="pwd-item-password">
                            {revealed != null ? revealed : '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022'}
                          </span>
                          <button
                            type="button"
                            className="site-link"
                            onClick={() => handleRevealPassword(entry.id)}
                          >
                            {revealed != null ? t('browser-settings.passwords.hide') : t('browser-settings.passwords.reveal')}
                          </button>
                          <button
                            type="button"
                            className="site-delete"
                            onClick={() => handleDeletePassword(entry.id)}
                            disabled={operating}
                            title={t('browser-settings.passwords.deleteOne')}
                            aria-label={t('browser-settings.passwords.deleteOne')}
                          >
                            <OutlineIcon name="trash" variant="rounded" inheritColor />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })
        )}
        {!loading && visibleIgnoredDomains.length > 0 && <section aria-label={t('browser-settings.passwords.ignoredSites')}>
          <h2 className="pwd-ignored-title">{t('browser-settings.passwords.ignoredSites')}</h2>
          {visibleIgnoredDomains.map(domain => <div className="site-item pwd-ignored-item" key={domain}>
            <span className="site-domain-name">{domain}</span>
            <button type="button" className="site-link" disabled={operating}
              aria-label={t('browser-settings.passwords.allowSite', { domain })} onClick={() => restoreSaving(domain)}>
              {t('browser-settings.passwords.allowSaving')}
            </button>
          </div>)}
        </section>}
      </div>

      {removal && <CompactModal {...siteDialogHost} visible centered className="app-compact-confirm" width="min(380px, calc(100% - 24px))"
        closeIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
        title={t('browser-settings.passwords.removeSiteTitle', { domain: removal.domain })}
        maskClosable={false} closable={!operating} cancelButtonProps={{ disabled: operating }}
        confirmLoading={operating} onOk={handleDeleteDomain}
        okButtonProps={{ type: 'danger' }} okText={t('browser-settings.shared.clear')} cancelText={t('common.cancel')}>
        {t('browser-settings.passwords.removeSiteScope', { matched: removal.matched, total: removal.ids.length })}
      </CompactModal>}
      <CompactModal
        closeIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
        {...clearDialogHost}
        title={t('browser-settings.passwords.clearAll')}
        visible={clearAllConfirmVisible}
        onOk={handleClearAll}
        closable={!operating}
        cancelButtonProps={{ disabled: operating }}
        confirmLoading={operating}
        okText={t('browser-settings.shared.clear')}
        okButtonProps={{ type: 'danger' }}
        cancelText={t('common.cancel')}
        maskClosable={false}
        centered
      >
        <p>
          {t('browser-settings.passwords.clearConfirm')}
        </p>
      </CompactModal>
    </BrowserSiteSettings>
  )
}
