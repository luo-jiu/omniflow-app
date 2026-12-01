'use strict'

const MAIN_ID = 'main'

function createModel() {
  const resources = [
    { id: 'comic', title: '漫画', kind: 'comic', text: '', page: 1, pageCount: 6 },
    { id: 'note', title: '阅读笔记.md', kind: 'note', text: '', page: 1 },
    { id: 'image', title: '图集', kind: 'image', text: '', page: 1 },
    { id: 'text', title: '摘录.txt', kind: 'text', text: '窗外的雨刚停。', page: 1 },
    { id: 'sketch', title: '速写', kind: 'image', text: '', page: 1 },
  ]
  const windows = new Map()
  let nextTab = 1

  function singleTab(resourceId) {
    return { id: 'tab-' + nextTab++, left: resourceId, right: null, split: false, focus: 'left', ratio: 50 }
  }

  function createWindow(id) {
    if (!windows.has(id)) {
      windows.set(id, { id, main: id === MAIN_ID, tabs: [], activeId: null })
    }
  }

  createWindow(MAIN_ID)
  const main = windows.get(MAIN_ID)
  main.tabs = resources.slice(0, 3).map(resource => singleTab(resource.id))
  main.activeId = main.tabs[0].id

  function snapshot(windowId) {
    const window = windows.get(windowId)
    return window ? structuredClone({ ...window, resources }) : null
  }

  // On removal, prefer the next tab in the strip, or the preceding tab at the end.
  function removeTab(window, tab) {
    const index = window.tabs.indexOf(tab)
    window.tabs.splice(index, 1)
    if (window.activeId === tab.id) {
      window.activeId = (window.tabs[index] ?? window.tabs[index - 1])?.id ?? null
    }
  }

  function move(sourceId, tabId, targetId, beforeTabId) {
    const source = windows.get(sourceId)
    const target = windows.get(targetId)
    const tab = source?.tabs.find(item => item.id === tabId)
    const before = target?.tabs.find(item => item.id === beforeTabId)
    if (!tab || !target || (beforeTabId != null && !before)) return false
    if (tab !== before) {
      removeTab(source, tab)
      const index = before ? target.tabs.indexOf(before) : target.tabs.length
      target.tabs.splice(index, 0, tab)
    }
    target.activeId = tab.id
    return true
  }

  function findResourceTab(resourceId) {
    for (const window of windows.values()) {
      const tab = window.tabs.find(item => item.left === resourceId || item.right === resourceId)
      if (tab) return { window, tab }
    }
    return null
  }

  function returnRightToStrip(window, tab) {
    if (!tab.right) return
    window.tabs.splice(window.tabs.indexOf(tab) + 1, 0, singleTab(tab.right))
    tab.right = null
  }

  function openResource(window, resourceId) {
    if (!resources.some(resource => resource.id === resourceId)) return
    const active = window.tabs.find(tab => tab.id === window.activeId)
    const existing = findResourceTab(resourceId)
    if (active?.split && existing?.tab !== active) {
      // A tree selection always fills the right side of the active pair.
      // Detach only the selected resource, even when it belongs to another pair.
      if (existing) {
        const { window: owner, tab } = existing
        if (tab.right) {
          if (resourceId === tab.left) tab.left = tab.right
          Object.assign(tab, { right: null, split: false, focus: 'left' })
        } else {
          removeTab(owner, tab)
        }
      }
      returnRightToStrip(window, active)
      active.right = resourceId
      active.focus = 'right'
      return window.id
    }
    if (existing) {
      existing.window.activeId = existing.tab.id
      existing.tab.focus = existing.tab.right === resourceId ? 'right' : 'left'
      return existing.window.id
    }
    const tab = singleTab(resourceId)
    window.tabs.push(tab)
    window.activeId = tab.id
    return window.id
  }

  function act(windowId, action) {
    const window = windows.get(windowId)
    if (!window || !action) return
    if (action.type === 'open') return openResource(window, action.resourceId)

    const tab = window.tabs.find(item => item.id === action.tabId)
    if (action.type === 'edit' || action.type === 'page') {
      // An event already in flight from a former owner cannot overwrite a page after transfer.
      const current = window.tabs.find(item => item.id === window.activeId)
      if (!current || (current.left !== action.resourceId && current.right !== action.resourceId)) return
      const resource = resources.find(item => item.id === action.resourceId)
      if (!resource) return
      if (action.type === 'edit' && (resource.kind === 'note' || resource.kind === 'text') && typeof action.text === 'string') {
        resource.text = action.text
      }
      if (action.type === 'page' && resource.kind === 'comic' && Number.isInteger(action.page)) {
        resource.page = Math.max(1, Math.min(resource.pageCount, action.page))
      }
      return windowId
    }

    if (!tab) return
    switch (action.type) {
      case 'activate':
        window.activeId = tab.id
        break
      case 'close':
        removeTab(window, tab)
        break
      case 'split':
        tab.split = true
        window.activeId = tab.id
        break
      case 'choose': {
        const other = window.tabs.find(item => item.id === action.otherTabId)
        if (!tab.split || !other || other === tab || other.split) return
        window.activeId = tab.id
        return openResource(window, other.left)
      }
      case 'swap': {
        if (!tab.right) return
        const left = tab.left
        tab.left = tab.right
        tab.right = left
        tab.focus = tab.focus === 'left' ? 'right' : 'left'
        break
      }
      case 'resize':
        if (tab.split && Number.isFinite(action.ratio)) {
          tab.ratio = Math.max(20, Math.min(80, Math.round(action.ratio)))
        }
        break
      case 'unsplit':
        returnRightToStrip(window, tab)
        tab.split = false
        tab.focus = 'left'
        break
      case 'focus':
        if (window.activeId !== tab.id) return
        if (action.side === 'left' || (action.side === 'right' && tab.right)) tab.focus = action.side
        break
      default:
        return
    }
    return windowId
  }

  return { snapshot, createWindow, removeWindow: id => windows.delete(id), move, act }
}

module.exports = { createModel, MAIN_ID }
