import { canOpenWorkspaceWindow, openWorkspaceWindow } from '@/service/workspace-tab-windows'
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Popover, Toast } from '@douyinfe/semi-ui'
import OutlineIcon from '@/components/ui/outline-icon'
import { useViewerContextMenu, ViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu'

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
} from './style'

import { useLibraryPage } from './hooks/useLibraryPage.ts'
import { useAuth } from '@/hooks/useAuth'
import QuickAccessSidebar from './components/quick-access-sidebar'
import type { QuickAccessMode } from './components/quick-access-sidebar'
import LibraryCard from './components/library-card'
import { LibraryOverviewModal } from '@/features/resource-monitor/components/LibraryOverviewModal'
import LibraryCreateModal from './components/library-create-modal'
import type { Library } from "@/features/file-explorer/services/file.api"
import { useMediaEntries } from '@/hooks/useMediaRegistry'
import { mediaRegistry } from '@/contexts/media-registry.singleton'
import MediaHubPopover from '@/components/business/media-hub-popover'
import { setPendingActivation } from '@/contexts/file-viewer-pending-activation'
import { getAppPopupContainer } from '@/utils/popup-container'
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

type LibrarySystemView = Extract<SystemWorkspaceView, 'settings' | 'profile' | 'resource-monitor'>

const LibraryPage: React.FC = () => {
  const navigate = useNavigate()
  const { user, isLoggedIn } = useAuth()
  const viewerAccountScope = useViewerAccountScope()
  const displayName = isLoggedIn ? user?.nickname || user?.username || 'User' : '未登录'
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

  const [overview, setOverview] = useState<{ library: Library; account: string | null } | null>(null)
  const closeOverview = React.useCallback(() => setOverview(null), [])
  const overviewVisible = overview !== null && overview.account === viewerAccountScope && isLoggedIn
  const [createVisible, setCreateVisible] = useState(false)
  const [createName, setCreateName] = useState('')
  const [editingLibraryId, setEditingLibraryId] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renamingLibraryId, setRenamingLibraryId] = useState<number | null>(null)
  const [quickAccessMode, setQuickAccessMode] = useState<QuickAccessMode>('all')
  const [librarySystemView, setLibrarySystemView] = useState<LibrarySystemView | null>(null)
  const [librarySettingsSection, setLibrarySettingsSection] = useState<SettingsWorkspaceSection>('home')

  const renameSubmitRef = useRef<number | null>(null)
  const accessIntent = useRef(0)
  useLayoutEffect(() => {
    setOverview(null)
    return () => { accessIntent.current += 1 }
  }, [viewerAccountScope, librarySystemView])

  const clearRenameDraft = () => {
    setEditingLibraryId(null)
    setRenameValue('')
  }

  const userContent = (
    <div
      className="user-trigger"
      onClick={(event) => {
        event.stopPropagation()
        if (!isLoggedIn) {
          navigate('/login')
          return
        }
        setLibrarySystemView('profile')
      }}
      title={isLoggedIn ? displayName : '登录'}
    >
      <Avatar
        size="extra-extra-small"
        src={user?.avatar}
        style={{
          backgroundColor: isLoggedIn ? 'var(--app-accent)' : 'var(--semi-color-fill-2)',
        }}
      >
        {isLoggedIn ? (displayName?.[0]?.toUpperCase() || 'U') : '未'}
      </Avatar>
    </div>
  )

  const handleMediaActivate = (tabId: string) => {
    const entry = mediaEntries.find(item => item.tabId === tabId)
    if (!entry || entry.libraryId == null) return
    setPendingActivation(entry.libraryId, tabId)
    navigate(`/libraries/${entry.libraryId}`)
  }

  const handleMediaRefresh = () => {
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
  const menuScope = useMemo(() => ({ viewerAccountScope, backendScope, quickAccessMode, libraries }), [viewerAccountScope, backendScope, quickAccessMode, libraries])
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
      Toast.warning('仓库名称不能为空')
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
      title: '确认删除？',
      content: `确定要删除库「${library.name}」吗？`,
      okText: '删除',
      cancelText: '取消',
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
        incompleteReasons.push(`${result.failedBrowserTabIds.length} 个浏览器视图未确认关闭`)
      }
      if (result.viewerSessionCleanupFailed) {
        incompleteReasons.push('设备阅读现场未确认清除')
      }
      if (incompleteReasons.length > 0) {
        Toast.warning(`已清空「${library.name}」的工作区状态，但${incompleteReasons.join('，')}`)
        return
      }
      Toast.success(`已释放「${library.name}」的工作区资源`)
    }
  }, [viewerAccountScope])

  const doReleaseWorkspace = (library: Library) => {
    openCompactConfirm({
      title: '释放仓库工作区？',
      content: `会清空「${library.name}」的文件页签、浏览器页签和搜索工作区状态，下次进入将从默认状态开始。`,
      okText: '释放',
      cancelText: '取消',
      okType: 'danger',
      async onOk() {
        await releaseLibraryWorkspace(library, { showToast: true })
      },
    })
  }

  const withLibraryAccess = async (library: Library, action: () => void | Promise<unknown>, opening = false) => {
    const intent = ++accessIntent.current
    if (opening || library.accessLocked) {
      try {
        const access = await libraryAccessApi.status(library.id)
        if (intent !== accessIntent.current) return
        if (!access.unlocked) {
          if (access.supported && libraryAccessApi.canVerify()) {
            if (!(await libraryAccessApi.verify(library.id, 'unlock'))?.unlocked) return
          } else if (!opening) {
            Toast.warning('请在设置此仓库锁的 Mac 上解锁')
            return
          }
        }
      } catch (error) {
        if (intent === accessIntent.current) {
          Toast.error(error instanceof Error ? error.message : '无法确认仓库访问状态')
        }
        return
      }
    }
    if (intent === accessIntent.current) await action()
  }

  const openLibrary = (library: Library) => {
    void withLibraryAccess(library, () => navigate(`/libraries/${library.id}`), true)
  }

  const changeLibraryLock = async (library: Library, enabled: boolean) => {
    try {
      if (!(await libraryAccessApi.verify(library.id, enabled ? 'enable' : 'disable'))) return
    } catch (error) {
      Toast.error(error instanceof Error ? error.message : '仓库系统验证失败')
    }
    await loadLibraries()
  }

  const handleBlankContextMenu = (event: React.MouseEvent) => {
    openMenu(event, [{ key: 'create', label: '新建库', actionIcon: 'new-folder', onClick: () => setCreateVisible(true) }])
  }

  const openLibraryMenu = (event: React.MouseEvent, library: Library, position?: { x: number; y: number }) => {
    openMenu(event, [
      ...(canOpenWorkspaceWindow() ? [{
        key: 'open-in-window', label: '在新窗口中打开', actionIcon: 'open-raw-folder' as const,
        onClick: () => withLibraryAccess(library, async () => { await openWorkspaceWindow(library.id) }, true),
      }] : []),
      { key: 'overview', label: '仓库概览', actionIcon: 'props',
        onClick: () => withLibraryAccess(library, () => setOverview({ library, account: viewerAccountScope })) },
      ...(library.accessLocked === false && libraryAccessApi.canVerify() ? [
        { key: 'enable-lock', label: '加锁…', actionIcon: 'lock' as const, onClick: () => changeLibraryLock(library, true) },
      ] : []),
      ...(library.accessLocked === true && libraryAccessApi.canVerify() ? [
        { key: 'lock-now', label: '立即锁定', actionIcon: 'lock' as const, onClick: async () => { await libraryAccessApi.lock(library.id) } },
        { key: 'remove-lock', label: '移除仓库锁…', actionIcon: 'unlock' as const, onClick: () => changeLibraryLock(library, false) },
      ] : []),
      { key: 'rename', label: '重命名', actionIcon: 'rename', onClick: () => withLibraryAccess(library, () => enterRename(library)) },
      { key: 'release-workspace', label: '释放工作区', actionIcon: 'release-workspace', onClick: () => doReleaseWorkspace(library) },
      { type: 'divider', key: 'before-delete' },
      { key: 'delete', label: '删除', actionIcon: 'delete', danger: true, onClick: () => withLibraryAccess(library, () => doDelete(library)) },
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
      return '暂无收藏库，点击库卡片右上角星标可收藏。'
    }
    if (quickAccessMode === 'recent') {
      return '最近访问即将支持。'
    }
    return '暂无库，右键空白区域可新建库。'
  }, [quickAccessMode])

  const isEmpty = useMemo(() => visibleLibraries.length === 0, [visibleLibraries])
  const activeSystemMeta = librarySystemView ? systemWorkspaceMeta[librarySystemView] : null
  const ActiveSystemView = librarySystemView ? systemWorkspaceViews[librarySystemView] : null
  const librarySystemFrameSize = librarySystemView === 'settings' && librarySettingsSection !== 'home'
    ? 'detail'
    : librarySystemView === 'settings' ? 'settings' : 'normal'

  return (
    <LibraryWrapper onContextMenu={event => event.preventDefault()}>
      <ContentRow>
        <QuickAccessSidebar
          mode={quickAccessMode}
          onModeChange={setQuickAccessMode}
          onOpenSettings={openLibrarySettingsView}
          onOpenResourceMonitor={openLibraryResourceMonitorView}
          onSidebarClick={closeLibrarySystemView}
          footerContent={userContent}
        />
        <VerticalDivider />
        <CardArea onContextMenu={librarySystemView ? undefined : handleBlankContextMenu}>
          <LibraryMainToolbar>
            <div className="toolbar-left">
              <RightHeaderTitle>{activeSystemMeta?.title || '我的库'}</RightHeaderTitle>
            </div>
            <div className="toolbar-spacer" />
            <div className="toolbar-right">
              {mediaEntries.length > 0 ? (
                <Popover
                  trigger="click"
                  showArrow={false}
                  position="bottomRight"
                  spacing={6}
                  getPopupContainer={getAppPopupContainer}
                  content={
                    <MediaHubPopover
                      entries={mediaEntries}
                      onActivate={handleMediaActivate}
                      onToggle={(entry) => {
                        if (entry.isPlaying) {
                          mediaRegistry.pause(entry.entryId)
                        } else {
                          void mediaRegistry.play(entry.entryId)
                        }
                      }}
                      onSeek={(entry, time) => {
                        mediaRegistry.seek(entry.entryId, time)
                      }}
                      onDismiss={(entry) => {
                        mediaRegistry.dismiss(entry.entryId)
                      }}
                    />
                  }
                >
                  <button
                    type="button"
                    className="toolbar-action-btn"
                    title="正在播放的媒体"
                  >
                    <OutlineIcon name="media-hub" variant="rounded" />
                  </button>
                </Popover>
              ) : null}
              <button
                type="button"
                className="toolbar-action-btn"
                onClick={handleMediaRefresh}
                title="刷新库列表"
                disabled={loading || renamingLibraryId !== null}
              >
                <OutlineIcon name="refresh" />
              </button>
            </div>
          </LibraryMainToolbar>
          <RightHeaderDivider />
          {ActiveSystemView ? (
            <LibrarySystemScroll data-size={librarySystemFrameSize}>
              <LibrarySystemFrame data-size={librarySystemFrameSize}>
                <ActiveSystemView
                  currentView={librarySystemView as SystemWorkspaceView}
                  libraryId={0}
                  onClose={closeLibrarySystemView}
                  onOpenLegacyRoute={navigate}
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
            <CardScroll>
              <CardGrid>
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

      <ViewerContextMenu fallback={fallback} onClose={closeMenu} className="directory-context-menu" ariaLabel="仓库操作" />

      {overviewVisible && <LibraryOverviewModal key={overview.library.id} libraryId={overview.library.id}
        name={overview.library.name} onClose={closeOverview} />}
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

export default LibraryPage
