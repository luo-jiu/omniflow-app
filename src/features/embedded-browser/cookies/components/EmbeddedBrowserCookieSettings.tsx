import { getDateTimeFormatter, type AppLocale, type Translate } from '@/shared/i18n'
import { useBrowserSettingsI18n } from '../../useBrowserSettingsI18n'
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react'
import { Button, Input, Spin } from '@douyinfe/semi-ui'
import OutlineIcon from '@/components/ui/outline-icon'
import styled from 'styled-components'
import { BrowserSettingsLoadError } from '../../components/BrowserSettingsLoadError'
import { CompactModal } from '@/components/ui/compact-modal'
import { useWorkspaceModalHost } from '@/components/ui/use-workspace-modal-host'
import { BrowserSiteSettings } from '../../components/browser-site-settings-styles'
import {
  fetchEmbeddedBrowserCookies,
  groupCookiesByDomain,
  removeAllEmbeddedBrowserCookies,
  removeEmbeddedBrowserCookie,
  removeEmbeddedBrowserCookiesByDomain,
  type EmbeddedBrowserCookieDomainGroup,
} from '../services/embedded-browser-cookie.api'

type EmbeddedBrowserCookieSettingsProps = {
  onBack: () => void
  siteUrl?: string
}

type ClearSelection = {
  domain?: string
  ids: string[]
  count: number
  matched: number
}

function formatExpiration(cookie: EmbeddedBrowserCookie, locale: AppLocale, t: Translate): string {
  if (cookie.session || cookie.expirationDate == null) {
    return t('browser-settings.cookies.session')
  }
  const date = new Date(cookie.expirationDate * 1000)
  if (!Number.isFinite(date.getTime())) return t('common.unavailable')
  return getDateTimeFormatter(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function cookieScope(cookie: EmbeddedBrowserCookie, t: Translate): string {
  const path = cookie.path === '/' ? '' : cookie.path
  const partition = cookie.partitionKeyOpaque
    ? t('browser-settings.cookies.partitioned')
    : cookie.partitionKey?.topLevelSite
  return [path, partition].filter(Boolean).join(' · ')
}

export default function EmbeddedBrowserCookieSettings({ onBack, siteUrl }: EmbeddedBrowserCookieSettingsProps) {
  const { locale, t, feedbackText } = useBrowserSettingsI18n()
  const { toast: Toast } = useBrowserWindowFeedback();
  const [groups, setGroups] = React.useState<EmbeddedBrowserCookieDomainGroup[]>([])
  const [loading, setLoading] = React.useState(true)
  const [loadFailed, setLoadFailed] = React.useState(false)
  const [searchText, setSearchText] = React.useState('')
  const [expandedDomains, setExpandedDomains] = React.useState<Set<string>>(new Set())
  const [detailCookie, setDetailCookie] = React.useState<EmbeddedBrowserCookie | null>(null)
  const [clearSelection, setClearSelection] = React.useState<ClearSelection | null>(null)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const [operating, setOperating] = React.useState(false)

  const confirmHost = useWorkspaceModalHost(Boolean(clearSelection), () => setClearSelection(null), !operating, rootRef.current?.ownerDocument)
  const detailHost = useWorkspaceModalHost(Boolean(detailCookie), () => setDetailCookie(null), !operating, rootRef.current?.ownerDocument)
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

  const latestRead = React.useRef<symbol>()
  const loadCookies = React.useCallback(async () => {
    const request = Symbol()
    latestRead.current = request
    setLoading(true)
    setLoadFailed(false)
    try {
      const cookies = siteUrl ? await fetchEmbeddedBrowserCookies({ url: siteUrl }) : await fetchEmbeddedBrowserCookies()
      if (request === latestRead.current) setGroups(groupCookiesByDomain(cookies))
    } catch {
      if (request !== latestRead.current) return
      setGroups([])
      setLoadFailed(true)
    } finally {
      if (request === latestRead.current) setLoading(false)
    }
  }, [siteUrl])

  React.useEffect(() => {
    void loadCookies()
    return () => { latestRead.current = undefined }
  }, [loadCookies])

  const filteredGroups = React.useMemo(() => {
    if (!debouncedSearch) {
      return groups
    }
    const result: EmbeddedBrowserCookieDomainGroup[] = []
    for (const group of groups) {
      if (group.domain.toLowerCase().includes(debouncedSearch)) {
        result.push(group)
        continue
      }
      const matchedCookies = group.cookies.filter(
        (c) => c.name.toLowerCase().includes(debouncedSearch),
      )
      if (matchedCookies.length > 0) {
        result.push({
          domain: group.domain,
          cookieCount: group.cookieCount,
          cookies: matchedCookies,
        })
      }
    }
    return result
  }, [groups, debouncedSearch])

  const totalCookieCount = React.useMemo(
    () => groups.reduce((sum, g) => sum + g.cookieCount, 0),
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

  const handleRemoveSingleCookie = React.useCallback(async (cookie: EmbeddedBrowserCookie) => {
    setOperating(true)
    try {
      await removeEmbeddedBrowserCookie(cookie.id)
      Toast.success(feedbackText('browser-settings.cookies.deleted', { name: cookie.name }))
      setDetailCookie(null)
      await loadCookies()
    } catch {
      Toast.error(feedbackText('browser-settings.cookies.deleteFailed'))
    } finally {
      setOperating(false)
    }
  }, [feedbackText, Toast, loadCookies])

  const handleClearSelection = async () => {
    if (!clearSelection || operating) return
    const { domain, ids } = clearSelection
    setOperating(true)
    try {
      if (domain) {
        await removeEmbeddedBrowserCookiesByDomain(domain, ids)
        Toast.success(feedbackText('browser-settings.cookies.domainCleared', { domain }))
      } else if (!siteUrl) {
        await removeAllEmbeddedBrowserCookies()
        Toast.success(feedbackText('browser-settings.cookies.cleared'))
        setExpandedDomains(new Set())
      }
    } catch {
      Toast.error(feedbackText('browser-settings.cookies.clearFailed'))
    } finally {
      setClearSelection(null)
      await loadCookies()
      setOperating(false)
    }
  }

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
            <h1>{siteUrl ? t('browser.siteInfo.siteCookies', { host: new URL(siteUrl).host }) : t('browser-settings.cookies.title')}</h1>
            {!loading && !loadFailed && (
              <span className="site-total">{t('browser-settings.cookies.count', { count: totalCookieCount })}</span>
            )}
          </div>
        </div>
        <div className="site-search">
          <Input
            prefix={<OutlineIcon name="search" variant="rounded" inheritColor />}
            clearIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
            placeholder={t('browser-settings.cookies.search')}
            aria-label={t('browser-settings.cookies.search')}
            value={searchText}
            onChange={(v) => setSearchText(v)}
            showClear
          />
        </div>
        {!siteUrl && <button
          type="button"
          className="site-clear"
          onClick={() => setClearSelection({
            ids: [], count: totalCookieCount,
            matched: filteredGroups.reduce((sum, group) => sum + group.cookies.length, 0),
          })}
          disabled={operating || totalCookieCount === 0}
        >
          {t('browser-settings.cookies.clearAll')}
        </button>}
      </header>

      <CookieList className="site-list">
        {loading ? (
          <div className="site-empty" role="status" aria-label={t('browser-settings.shared.loading')}>
            <Spin size="small" indicator={<OutlineIcon name="loading" inheritColor />} />
          </div>
        ) : loadFailed ? (
          <div className="site-empty"><BrowserSettingsLoadError message={t('browser-settings.cookies.loadFailed')} onRetry={loadCookies} /></div>
        ) : filteredGroups.length === 0 ? (
          <div className="site-empty">
            <div className="site-empty-text">
              {debouncedSearch ? t('browser-settings.cookies.noMatch') : t('browser-settings.cookies.empty')}
            </div>
          </div>
        ) : (
          <>
            <div className="cookie-columns">
              <span>{t('browser-settings.cookies.siteOrName')}</span>
              <span className="cookie-value-label">{t('browser-settings.cookies.value')}</span>
              <span>{t('browser-settings.cookies.expires')}</span>
            </div>
            <div className="cookie-rows">
              {filteredGroups.map((group) => {
                const isExpanded = expandedDomains.has(group.domain)
                return (
                  <React.Fragment key={group.domain}>
                    <div className="site-domain">
                      <button className="site-domain-toggle" type="button"
                        aria-expanded={isExpanded} onClick={() => toggleDomain(group.domain)}>
                        <span className="site-chevron">
                          <OutlineIcon name={isExpanded ? 'chevron-down' : 'chevron-right'} inheritColor />
                        </span>
                        <OutlineIcon name="browser" inheritColor />
                        <span className="site-domain-name" title={group.domain}>{group.domain}</span>
                        <span className="site-domain-count">{group.cookies.length < group.cookieCount
                          ? t('browser-settings.cookies.matchedCount', { matched: group.cookies.length, count: group.cookieCount })
                          : t('browser-settings.cookies.domainCount', { count: group.cookieCount })}</span>
                      </button>
                      <button
                        type="button"
                        className="site-delete"
                        onClick={() => {
                          const all = groups.find(entry => entry.domain === group.domain)
                          if (all) {
                            const ids = all.cookies.filter(cookie => !cookie.partitionKeyOpaque).map(cookie => cookie.id)
                            setClearSelection({ domain: all.domain, ids, count: all.cookieCount, matched: group.cookies.length })
                          }
                        }}
                        disabled={operating}
                        title={t('browser-settings.cookies.clearDomain', { domain: group.domain })}
                        aria-label={t('browser-settings.cookies.clearDomain', { domain: group.domain })}
                      >
                        <OutlineIcon name="trash" variant="rounded" inheritColor />
                      </button>
                    </div>
                    {isExpanded && group.cookies.map((cookie, index) => {
                      const scope = cookieScope(cookie, t)
                      return (
                        <button type="button"
                          key={cookie.partitionKeyOpaque ? `opaque-${index}` : cookie.id}
                          className="site-item cookie-item"
                          onClick={() => setDetailCookie(cookie)}
                        >
                          <span className="cookie-identity">
                            <OutlineIcon name="cookie" inheritColor />
                            <span className="cookie-item-name" title={cookie.name}>
                              {cookie.name || t('browser-settings.cookies.unnamed')}
                              {scope && <small title={scope}>{scope}</small>}
                            </span>
                          </span>
                          <span className="cookie-item-value">{cookie.value || '—'}</span>
                          <span className="cookie-item-expires">{formatExpiration(cookie, locale, t)}</span>
                        </button>
                      )
                    })}
                  </React.Fragment>
                )
              })}
            </div>
          </>
        )}
      </CookieList>

      <CompactModal
        closeIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
        {...confirmHost}
        title={clearSelection?.domain ? t('browser-settings.cookies.clearDomain', { domain: clearSelection.domain }) : t('browser-settings.cookies.clearAll')}
        visible={Boolean(clearSelection)}
        onOk={handleClearSelection}
        confirmLoading={operating}
        okText={t('browser-settings.shared.clear')}
        okButtonProps={{ type: 'danger', disabled: Boolean(clearSelection?.domain && !clearSelection.ids.length) }}
        cancelButtonProps={{ disabled: operating }}
        cancelText={t('common.cancel')}
        closable={!operating}
        maskClosable={false}
        centered
      >
        {clearSelection && <p>
          {clearSelection.domain
            ? t('browser-settings.cookies.domainConfirm', { domain: clearSelection.domain, count: clearSelection.ids.length })
            : t('browser-settings.cookies.clearConfirm')}
          {clearSelection.matched < clearSelection.count && <> {t('browser-settings.cookies.filteredConfirm', { matched: clearSelection.matched })}</>}
          {clearSelection.domain && clearSelection.ids.length < clearSelection.count && <> {t('browser-settings.cookies.opaqueGroup', { count: clearSelection.count - clearSelection.ids.length })}</>}
        </p>}
      </CompactModal>

      <CompactModal
        closeIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
        {...detailHost}
        title={t('browser-settings.cookies.detail')}
        visible={detailCookie !== null}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button
              type="danger" theme="borderless" size="small"
              onClick={() => detailCookie && handleRemoveSingleCookie(detailCookie)}
              disabled={operating || detailCookie?.partitionKeyOpaque}
            >
              {t('browser-settings.cookies.deleteOne')}
            </Button>
          </div>
        }
        maskClosable
        centered
        width="min(480px, calc(100% - 24px))"
      >
        {detailCookie && (
          <CookieDetails>
            <DetailRow label={t('browser-settings.cookies.name')} value={detailCookie.name} />
            <DetailRow label={t('browser-settings.cookies.value')} value={detailCookie.value} scrollable />
            <DetailRow label={t('browser-settings.cookies.domain')} value={detailCookie.domain} />
            <DetailRow label={t('browser-settings.cookies.path')} value={detailCookie.path} />
            <DetailRow label={t('browser-settings.cookies.expires')} value={formatExpiration(detailCookie, locale, t)} />
            {detailCookie.partitionKey && <>
              <DetailRow label={t('browser-settings.cookies.partitionSite')} value={detailCookie.partitionKey.topLevelSite} />
              <DetailRow label={t('browser-settings.cookies.crossSiteAncestor')} value={detailCookie.partitionKey.hasCrossSiteAncestor ? t('browser-settings.cookies.yes') : t('browser-settings.cookies.no')} />
            </>}
            {detailCookie.partitionKeyOpaque && <p>{t('browser-settings.cookies.opaquePartition')}</p>}
            <DetailRow label="HttpOnly" value={detailCookie.httpOnly ? t('browser-settings.cookies.yes') : t('browser-settings.cookies.no')} />
            <DetailRow label="Secure" value={detailCookie.secure ? t('browser-settings.cookies.yes') : t('browser-settings.cookies.no')} />
            <DetailRow label="SameSite" value={detailCookie.sameSite} />
          </CookieDetails>
        )}
      </CompactModal>
    </BrowserSiteSettings>
  )
}

function DetailRow({ label, value, scrollable }: { label: string; value: string; scrollable?: boolean }) {
  return (
    <div className="cookie-detail-row">
      <div className="cookie-detail-label">{label}</div>
      <div className={`cookie-detail-value${scrollable ? ' scrollable' : ''}`}>{value}</div>
    </div>
  )
}


const CookieList = styled.div`
  --striped-list-row-height: 30px;
  --cookie-tracks: minmax(0, 1fr) minmax(0, 1fr) 144px;
  --cookie-cell-padding: 8px;
  --cookie-column-gap: 16px;
  .site-domain-toggle {
    display: flex;
    justify-content: flex-start;
    gap: 6px;
    padding-inline-start: var(--cookie-cell-padding);
  }
  .site-domain-name { font-size: 13px; }
  .site-domain-count { flex: none; }
  .cookie-columns, .site-item.cookie-item {
    display: grid;
    grid-template-columns: var(--cookie-tracks);
    column-gap: var(--cookie-column-gap);
    align-items: center;
    padding-inline: var(--cookie-cell-padding);
  }
  .cookie-columns {
    position: sticky;
    top: 0;
    z-index: 1;
    min-height: 28px;
    background-color: var(--app-bg);
    color: var(--app-text-secondary);
    font-size: 12px;
    border-bottom: 1px solid var(--app-border);
  }
  .cookie-columns > :last-child, .cookie-item-expires { text-align: end; }
  .site-item.cookie-item {
    padding-block: 3px;
    min-height: var(--striped-list-row-height);
  }
  .cookie-identity {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    /* One tree level, then the empty disclosure slot used by a leaf. */
    padding-inline-start: calc(20px + 16px + 6px);
  }
  .cookie-item-name, .cookie-item-name small, .cookie-item-value {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .cookie-item-name { font-size: 13px; font-weight: 500; }
  .cookie-item-name small, .cookie-item-value, .cookie-item-expires {
    color: var(--app-text-secondary);
    font-size: 12px;
    font-weight: 400;
  }
  .cookie-item-name small { display: block; }
  .cookie-item-value { font-family: ui-monospace, monospace; }
  .cookie-item-expires { font-variant-numeric: tabular-nums; }
  @container browser-site-settings (max-width: 520px) {
    & {
      --cookie-tracks: minmax(0, 1fr) min(43%, 144px);
      --cookie-column-gap: 8px;
    }
    .cookie-item-value, .cookie-value-label { display: none; }
  }
`

const CookieDetails = styled.div`
  display: grid;
  gap: 8px;
  .cookie-detail-row { display: grid; grid-template-columns: minmax(64px, 25%) minmax(0, 1fr); gap: 10px; }
  .cookie-detail-label { color: var(--app-text-secondary); font-size: 12px; }
  .cookie-detail-value { font-size: 13px; overflow-wrap: anywhere; user-select: text; }
  .cookie-detail-value.scrollable { max-height: 100px; overflow-y: auto; white-space: pre-wrap; }
`
