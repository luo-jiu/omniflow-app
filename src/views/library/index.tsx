import { useI18n } from '@/shared/i18n/react';
import { FileViewerProvider } from '@/contexts/FileViewerContext'
import { afterLocalEdits } from '@/features/file-viewer/services/local-text-edits'
import { useFileViewer } from '@/hooks/useFileViewer'
import { createWorkspaceTabLayout } from '@/features/workspace-tabs/layout'
import { openLocalTabs } from '@/features/workspace-tabs/open-local-files'
import { useLocalFileCommands } from '@/features/workspace-tabs/use-local-file-commands'
import { canOpenWorkspaceWindow, openWorkspaceWindow } from '@/service/workspace-tab-windows'
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Toast } from '@douyinfe/semi-ui'
import { Infinity as InfinityMark } from 'lucide-react'
import OutlineIcon from '@/components/ui/outline-icon'
import { useViewerContextMenu, ViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu'
import { isPageBackground, workspacePageActions } from '@/features/workspace-tabs/workspace-page-actions'

import LibraryWrapper, {
  ContentRow,
  VerticalDivider,
  CardArea,
  RightHeaderTitle,
  RightHeaderDivider,
  CardScroll,
  CardGrid,
  EmptyTip,
  LibrarySystemFrame,
  LibrarySystemScroll,
  LibraryMainToolbar,
  SideMenuAction,
} from './style'

import { useLibraryPage } from './hooks/useLibraryPage.ts'
import { useAuth } from '@/hooks/useAuth'
import QuickAccessSidebar from './components/quick-access-sidebar'
import type { QuickAccessMode } from './components/quick-access-sidebar'
import LibraryCard from './components/library-card'
import { LibraryOverviewModal } from '@/features/resource-monitor/components/LibraryOverviewModal'
import LibraryCreateModal from './components/library-create-modal'
import { LibraryCliSessionModal } from './components/LibraryCliSessionModal'
import type { Library } from "@/features/file-explorer/services/file.api"
import { useMediaEntries } from '@/hooks/useMediaRegistry'
import type { MediaEntry } from '@/contexts/media-registry.context'
import { MediaHubButton } from '@/components/business/media-hub-popover/MediaHubButton'
import { systemWorkspaceMeta, systemWorkspaceViews } from '@/features/system-workspace/registry'
import type {
  SettingsWorkspaceSection,
  SystemWorkspaceView,
} from '@/features/system-workspace'
import { disposeLibraryWorkspace } from '@/features/workspace-resource-release'
import { useViewerAccountScope } from '@/features/file-viewer/session'
import { openCompactConfirm } from '@/components/ui/compact-confirm'
import { API_CONFIG } from '@/config/api'
import { libraryAccessApi } from '@/service/library-access.api'
import { beginLibraryCardEntry } from '@/router/library-card-entry'
import type { LibraryAccessState } from '@/shared/library-access-lock'

type LibrarySystemView = Extract<SystemWorkspaceView, 'settings' | 'profile' | 'resource-monitor'>

const LocalViewer = React.lazy(() => import('@/components/business/app-main'))

const LibraryContent: React.FC = () => {
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const { user, isLoggedIn } = useAuth()
  const viewerAccountScope = useViewerAccountScope()
  const displayName = isLoggedIn ? user?.nickname || user?.username || 'User' : t('shell.library.anonymous')
  const mediaEntries = useMediaEntries()
  const {
    libraries,
    loading,
    loadLibraries,
    handleCreateLibrary,
    handleDeleteLibrary,
    handleRenameLibrary,
    toggleStar
  } = useLibraryPage()

  const accessIntent = useRef(0)
  const [overview, setOverview] = useState<{ library: Library; account: string | null; accessReady: boolean } | null>(null)
  const closeOverview = React.useCallback(() => {
    accessIntent.current += 1
    setOverview(null)
  }, [])
  const overviewVisible = overview !== null && overview.account === viewerAccountScope && isLoggedIn
  const [createVisible, setCreateVisible] = useState(false)
  const [cliLibrary, setCliLibrary] = useState<{ library: Library; account: string | null } | null>(null)
  const [createName, setCreateName] = useState('')
  const [editingLibraryId, setEditingLibraryId] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renamingLibraryId, setRenamingLibraryId] = useState<number | null>(null)
  const [quickAccessMode, setQuickAccessMode] = useState<QuickAccessMode>('all')
  const [librarySystemView, setLibrarySystemView] = useState<LibrarySystemView | null>(null)
  const [librarySettingsSection, setLibrarySettingsSection] = useState<SettingsWorkspaceSection>('home')
  const fileOwner = useFileViewer()
  const primaryContentRef = useRef<HTMLElement>(null)
  const viewingLocal = !librarySystemView && fileOwner.tabs.length > 0
  const localFiles = useLocalFileCommands({
    workspace: { primaryContentRef },
    receiving: !librarySystemView,
    blocked: overviewVisible || createVisible || !!cliLibrary || editingLibraryId !== null,
    onOpen(files, windowId, target) {
      const layout = createWorkspaceTabLayout(fileOwner.tabs.map(tab => tab.id), fileOwner.activeTabId)
      openLocalTabs(fileOwner, files, t('shell.workspace.local'), layout, windowId, target)
    },
  })
  const closeLocalFiles = (done?: () => void) => {
    const ids = fileOwner.tabs.map(tab => tab.id)
    afterLocalEdits(ids, () => {
      ids.forEach(id => fileOwner.closeTab(id))
      done?.()
    })
  }

  const renameSubmitRef = useRef<number | null>(null)
  useLayoutEffect(() => {
    setOverview(null)
    setCliLibrary(null)
    return () => { accessIntent.current += 1 }
  }, [viewerAccountScope, librarySystemView])

  const clearRenameDraft = () => {
    setEditingLibraryId(null)
    setRenameValue('')
  }

  const userContent = (
    <SideMenuAction
      type="button"
      className="avatar-action user-trigger"
      onClick={(event) => {
        event.stopPropagation()
        if (!isLoggedIn) {
          navigate('/login')
          return
        }
        setLibrarySystemView('profile')
      }}
      title={isLoggedIn ? displayName : t('shell.library.signIn')}
      aria-label={isLoggedIn ? `${t('shell.system.profile.title')} · ${displayName}` : t('shell.library.signIn')}
    >
      <Avatar
        size="extra-extra-small"
        src={user?.avatar}
        style={{
          backgroundColor: isLoggedIn ? 'var(--app-accent)' : 'var(--semi-color-fill-2)',
        }}
      >
        {displayName?.[0]?.toUpperCase() || 'U'}
      </Avatar>
    </SideMenuAction>
  )

  const handleMediaActivate = (entry: MediaEntry) => {
    if (entry.libraryId == null) {
      if (entry.tabId && fileOwner.tabs.some(tab => tab.id === entry.tabId)) {
        setLibrarySystemView(null)
        fileOwner.activateTab(entry.tabId)
      }
      return
    }
    afterLocalEdits(undefined, () => navigate(`/libraries/${entry.libraryId}`, { state: { mediaEntryId: entry.entryId, mediaTabId: entry.tabId } }))
  }

  const refreshLibraries = () => {
    if (renameSubmitRef.current !== null) return
    void loadLibraries()
  }

  const closeLibrarySystemView = () => {
    setLibrarySystemView(null)
    setLibrarySettingsSection('home')
  }

  const openLibrarySettingsView = () => {
    setLibrarySystemView('settings')
    setLibrarySettingsSection('home')
  }

  const openLibraryResourceMonitorView = () => {
    setLibrarySystemView('resource-monitor')
    setLibrarySettingsSection('home')
  }

  const editingLibrary = editingLibraryId === null
    ? null
    : libraries.find(library => library.id === editingLibraryId) ?? null
  const isInlineRenameVisible = librarySystemView === null
    && editingLibrary !== null
    && (quickAccessMode !== 'favorites' || editingLibrary.starred)

  const backendScope = API_CONFIG.BASE_URL
  const localTabId = fileOwner.activeTabId
  const menuScope = useMemo(() => ({ viewerAccountScope, backendScope, quickAccessMode, libraries, localTabId }),
    [viewerAccountScope, backendScope, quickAccessMode, libraries, localTabId])
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(
    librarySystemView === null && !createVisible && !overviewVisible && !isInlineRenameVisible && renamingLibraryId === null,
    menuScope,
    null,
  )

  const handleCreate = async () => {
    const success = await handleCreateLibrary(createName)
    if (success) {
      setCreateVisible(false)
      setCreateName('')
    }
  }

  const enterRename = (library: Library) => {
    if (renameSubmitRef.current !== null) return
    setEditingLibraryId(library.id)
    setRenameValue(library.name)
  }

  const cancelRename = () => {
    if (renameSubmitRef.current !== null) return
    clearRenameDraft()
  }

  const submitRename = async (): Promise<boolean> => {
    const libraryId = editingLibraryId
    if (libraryId === null) return true
    if (renameSubmitRef.current !== null) return false

    const library = libraries.find(item => item.id === libraryId)
    if (!library) {
      clearRenameDraft()
      return true
    }

    const nextName = renameValue.trim()
    if (!nextName) {
      Toast.warning(t('shell.library.emptyName'))
      return false
    }
    if (nextName === library.name) {
      clearRenameDraft()
      return true
    }

    renameSubmitRef.current = libraryId
    setRenamingLibraryId(libraryId)
    try {
      const success = await handleRenameLibrary(libraryId, nextName)
      if (success) {
        clearRenameDraft()
      }
      return success
    } finally {
      if (renameSubmitRef.current === libraryId) {
        renameSubmitRef.current = null
      }
      setRenamingLibraryId(current => current === libraryId ? null : current)
    }
  }

  const doDelete = (library: Library) => {
    openCompactConfirm({
      title: t('shell.library.confirmDelete'),
      content: t('shell.library.confirmDeleteName', { name: library.name }),
      okText: t('shell.library.delete'),
      cancelText: t('common.cancel'),
      okType: 'danger',
      async onOk() {
        const success = await handleDeleteLibrary(library.id)
        if (success) await releaseLibraryWorkspace(library)
      },
    });
  };

  const releaseLibraryWorkspace = React.useCallback(async (
    library: Pick<Library, 'id' | 'name'>,
    options?: { showToast?: boolean },
  ) => {
    const result = await disposeLibraryWorkspace(library.id, {
      accountScope: viewerAccountScope,
    })
    if (options?.showToast) {
      const incompleteReasons: string[] = []
      if (result.failedBrowserTabIds.length > 0) {
        incompleteReasons.push(t('shell.library.unconfirmedBrowserViews', { count: result.failedBrowserTabIds.length }))
      }
      if (result.viewerSessionCleanupFailed) {
        incompleteReasons.push(t('shell.library.unconfirmedReadingPosition'))
      }
      if (incompleteReasons.length > 0) {
        Toast.warning(t('shell.library.releaseIncomplete', { name: library.name, details: new Intl.ListFormat(locale).format(incompleteReasons) }))
        return
      }
      Toast.success(t('shell.library.released', { name: library.name }))
    }
  }, [locale, t, viewerAccountScope])

  const doReleaseWorkspace = (library: Library) => {
    openCompactConfirm({
      title: t('shell.library.releaseTitle'),
      content: t('shell.library.releaseHelp', { name: library.name }),
      okText: t('shell.library.release'),
      cancelText: t('common.cancel'),
      okType: 'danger',
      async onOk() {
        await releaseLibraryWorkspace(library, { showToast: true })
      },
    })
  }

  const withLibraryAccess = async (library: Library, action: (access?: LibraryAccessState) => void | Promise<unknown>, opening = false) => {
    const intent = ++accessIntent.current
    let access: LibraryAccessState | undefined
    if (opening || library.accessLocked !== false) {
      try {
        access = await libraryAccessApi.status(library.id)
        if (intent !== accessIntent.current) return
        if (!access.unlocked) {
          if (access.supported && libraryAccessApi.canVerify()) {
            if (!(await libraryAccessApi.verify(library.id, 'unlock'))?.unlocked) return
          } else if (!opening) {
            Toast.warning(t('shell.library.needsMac'))
            return
          }
        }
      } catch (error) {
        if (intent === accessIntent.current) {
          Toast.error(locale === 'zh-CN' && error instanceof Error ? error.message : t('shell.library.accessFailed'))
        }
        return
      }
    }
    if (intent === accessIntent.current) await action(access)
  }

  const openLibrary = (library: Library) => {
    const entry = beginLibraryCardEntry(library.id, user?.id)
    // Warm only the code while the card checks access. The route owns chunk recovery.
    void import('./detail').catch(() => undefined)
    void withLibraryAccess(library, access => entry.navigate(access, () => navigate(`/libraries/${library.id}`)), true)
      .finally(entry.finish)
  }

  const openOverview = (library: Library) => {
    const target = { library, account: viewerAccountScope, accessReady: library.accessLocked === false }
    setOverview(target)
    if (target.accessReady) {
      accessIntent.current += 1
      return
    }

    void withLibraryAccess(library, () => {
      setOverview(current => current === target ? { ...target, accessReady: true } : current)
    }).finally(() => {
      setOverview(current => current === target ? null : current)
    })
  }

  const changeLibraryLock = async (library: Library, enabled: boolean) => {
    try {
      if (!(await libraryAccessApi.verify(library.id, enabled ? 'enable' : 'disable'))) return
    } catch (error) {
      Toast.error(locale === 'zh-CN' && error instanceof Error ? error.message : t('shell.library.verifyFailed'))
    }
    await loadLibraries()
  }

  const localPageActions = (tabId?: string) => workspacePageActions(t, () => void localFiles.pick(),
    tabId ? () => fileOwner.reloadActiveTab(tabId) : undefined)

  const handleBlankContextMenu = (event: React.MouseEvent<HTMLElement>) => {
    if (viewingLocal) {
      const target = event.target as HTMLElement
      if (target.closest('[data-workspace-tab-rail]') && !target.closest('[data-workspace-tab-id]')) {
        openMenu(event, localPageActions())
      } else if (localTabId && target.closest('[data-viewer-interaction-root]') && isPageBackground(event)) {
        openMenu(event, localPageActions(localTabId))
      }
      return
    }
    if (!isPageBackground(event)) return
    openMenu(event, [{ key: 'create', label: t('shell.library.create'), actionIcon: 'new-folder', onClick: () => setCreateVisible(true) },
      ...localPageActions(),
      { key: 'refresh', label: t('shell.library.refresh'), actionIcon: 'refresh', disabled: loading || renamingLibraryId !== null, onClick: refreshLibraries }])
  }

  const openLibraryMenu = (event: React.MouseEvent, library: Library, position?: { x: number; y: number }) => {
    openMenu(event, [
      ...(canOpenWorkspaceWindow() ? [{
        key: 'open-in-window', label: t('shell.library.newWindow'), actionIcon: 'open-raw-folder' as const,
        onClick: () => withLibraryAccess(library, async () => { await openWorkspaceWindow(library.id) }, true),
      }] : []),
      { key: 'overview', label: t('shell.library.overview'), actionIcon: 'props', onClick: () => openOverview(library) },
      ...(library.accessLocked === false && libraryAccessApi.canVerify() ? [
        { key: 'enable-lock', label: t('shell.library.setLock'), actionIcon: 'lock' as const, onClick: () => changeLibraryLock(library, true) },
      ] : []),
      ...(library.accessLocked === true && libraryAccessApi.canVerify() ? [
        { key: 'cli-session', label: t('shell.library.cliAccess'), actionIcon: 'unlock' as const, onClick: () => setCliLibrary({ library, account: viewerAccountScope }) },
        { key: 'lock-now', label: t('shell.library.lock'), actionIcon: 'lock' as const, onClick: async () => { await libraryAccessApi.lock(library.id) } },
        { key: 'remove-lock', label: t('shell.library.removeLock'), actionIcon: 'unlock' as const, onClick: () => changeLibraryLock(library, false) },
      ] : []),
      { key: 'rename', label: t('shell.library.rename'), actionIcon: 'rename', onClick: () => withLibraryAccess(library, () => enterRename(library)) },
      { key: 'release-workspace', label: t('shell.library.releaseWorkspace'), actionIcon: 'release-workspace', onClick: () => doReleaseWorkspace(library) },
      { type: 'divider', key: 'before-delete' },
      { key: 'delete', label: t('shell.library.delete'), actionIcon: 'delete', danger: true, onClick: () => withLibraryAccess(library, () => doDelete(library)) },
    ], position)
  }

  const handleMoreClick = (event: React.MouseEvent, library: Library) => {
    const anchor = event.currentTarget.getBoundingClientRect()
    openLibraryMenu(event, library, { x: anchor.right, y: anchor.bottom })
  }

  const visibleLibraries = useMemo(() => {
    if (quickAccessMode === 'favorites') {
      return libraries.filter(library => library.starred)
    }
    if (quickAccessMode === 'recent') {
      return libraries
    }
    return libraries
  }, [libraries, quickAccessMode])

  const emptyTip = useMemo(() => {
    if (quickAccessMode === 'favorites') {
      return t('shell.library.noFavorites')
    }
    if (quickAccessMode === 'recent') {
      return t('shell.library.recentComing')
    }
    return t('shell.library.empty')
  }, [quickAccessMode, t])

  const isEmpty = useMemo(() => visibleLibraries.length === 0, [visibleLibraries])
  const activeSystemMeta = librarySystemView ? systemWorkspaceMeta[librarySystemView] : null
  const ActiveSystemView = librarySystemView ? systemWorkspaceViews[librarySystemView] : null
  const librarySystemFrameSize = librarySystemView === 'settings' && librarySettingsSection !== 'home'
    ? 'detail'
    : librarySystemView

  return (
    <LibraryWrapper className="library-home" onContextMenu={event => event.preventDefault()}>
      <ContentRow>
        <QuickAccessSidebar
          mode={quickAccessMode}
          onModeChange={mode => closeLocalFiles(() => setQuickAccessMode(mode))}
          onOpenSettings={openLibrarySettingsView}
          onOpenResourceMonitor={openLibraryResourceMonitorView}
          onSidebarClick={closeLibrarySystemView}
          footerContent={userContent}
        />
        <VerticalDivider />
        <CardArea ref={primaryContentRef} data-local-file-body="" onContextMenu={librarySystemView ? undefined : handleBlankContextMenu}>
          {localFiles.drop}
          <LibraryMainToolbar className="library-home-toolbar">
            <div className="toolbar-left">
              {viewingLocal && <button type="button" className="toolbar-action-btn" onClick={() => closeLocalFiles()}
                title={t('shell.workspace.backToLibraries')} aria-label={t('shell.workspace.backToLibraries')}>
                <OutlineIcon name="back" />
              </button>}
              <RightHeaderTitle>{activeSystemMeta ? t(activeSystemMeta.titleKey) :
                viewingLocal ? t('shell.workspace.localFiles') : t('shell.library.myLibraries')}</RightHeaderTitle>
            </div>
            <div className="toolbar-spacer" />
            <div className="toolbar-right">
              {!librarySystemView && <button type="button" className="toolbar-action-btn" onClick={() => void localFiles.pick()}
                title={t('desktop.menu.openLocal')} aria-label={t('desktop.menu.openLocal')}>
                <OutlineIcon name="folder-open" />
              </button>}
              {!viewingLocal && !librarySystemView && <button
                type="button"
                className="toolbar-action-btn"
                onClick={refreshLibraries}
                title={t('shell.library.refresh')}
                disabled={loading || renamingLibraryId !== null}
              >
                <OutlineIcon name="refresh" />
              </button>}
              {mediaEntries.length > 0 ? (
                <MediaHubButton entries={mediaEntries} title={t('shell.library.playing')} onActivate={handleMediaActivate} />
              ) : null}
            </div>
          </LibraryMainToolbar>
          <RightHeaderDivider />
          {fileOwner.tabs.length > 0 && (
            <div style={{ display: viewingLocal ? 'contents' : 'none' }}>
              <React.Suspense fallback={null}>
                <LocalViewer workspaceActive={viewingLocal} onTabContextMenu={(event, item) => {
                  if (item?.kind !== 'file') return
                  openMenu(event, localPageActions(item.id))
                }} />
              </React.Suspense>
            </div>
          )}
          {viewingLocal ? null : ActiveSystemView ? (
            <LibrarySystemScroll data-size={librarySystemFrameSize}>
              <LibrarySystemFrame data-size={librarySystemFrameSize}>
                <ActiveSystemView
                  currentView={librarySystemView as SystemWorkspaceView}
                  libraryId={0}
                  onClose={closeLibrarySystemView}
                  onOpenLegacyRoute={route => afterLocalEdits(undefined, () => navigate(route))}
                  onOpenView={(view) => {
                    if (view === 'settings' || view === 'profile' || view === 'resource-monitor') {
                      setLibrarySystemView(view)
                    }
                  }}
                  onSettingsSectionChange={setLibrarySettingsSection}
                  settingsSection={librarySystemView === 'settings' ? librarySettingsSection : 'home'}
                />
              </LibrarySystemFrame>
            </LibrarySystemScroll>
          ) : isEmpty ? (
            <EmptyTip>{emptyTip}</EmptyTip>
          ) : (
            <CardScroll className="library-home-scroll">
              <div className="library-home-brand" aria-hidden="true" hidden>
                <InfinityMark strokeWidth={1.7} />{t('shell.library.brand')}
              </div>
              <CardGrid className="library-home-grid">
                {visibleLibraries.map(library => (
                  <LibraryCard
                    key={library.id}
                    library={library}
                    isEditing={editingLibraryId === library.id}
                    isSubmittingRename={renamingLibraryId === library.id}
                    renameValue={renameValue}
                    onRenameChange={setRenameValue}
                    onRenameSubmit={submitRename}
                    onRenameCancel={cancelRename}
                    onContextMenu={event => openLibraryMenu(event, library)}
                    onMoreClick={(e) => handleMoreClick(e, library)}
                    onDoubleClick={() => openLibrary(library)}
                    onToggleStar={() => void withLibraryAccess(library, () => toggleStar(library))}
                  />
                ))}
              </CardGrid>
            </CardScroll>
          )}
        </CardArea>
      </ContentRow>

      <ViewerContextMenu fallback={fallback} onClose={closeMenu} className="directory-context-menu" ariaLabel={t('shell.library.actions')} />

      {overviewVisible && <LibraryOverviewModal key={overview.library.id} libraryId={overview.library.id}
        name={overview.library.name} accessReady={overview.accessReady} onClose={closeOverview} />}
      {cliLibrary && isLoggedIn && cliLibrary.account === viewerAccountScope && <LibraryCliSessionModal
        key={cliLibrary.library.id} library={cliLibrary.library} onClose={() => setCliLibrary(null)} />}
      <LibraryCreateModal
        visible={createVisible}
        name={createName}
        onNameChange={setCreateName}
        onConfirm={handleCreate}
        onCancel={() => setCreateVisible(false)}
      />

    </LibraryWrapper>
  )
}

export default function LibraryPage() {
  return <FileViewerProvider><LibraryContent /></FileViewerProvider>
}
