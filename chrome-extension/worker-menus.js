const titles = {
  zh: { 'save-image': '保存图片到 OmniFlow 快捷位置', 'choose-folder': '选择 OmniFlow 文件夹…' },
  en: { 'save-image': 'Save image to OmniFlow quick destination', 'choose-folder': 'Choose an OmniFlow folder…' },
}

export function registerImageMenus(api, onImage) {
  function setup() {
    const language = /^zh(?:-|$)/i.test(api.i18n.getUILanguage()) ? 'zh' : 'en'
    // Menu labels can outlive the connection. Keep private paths inside the panel.
    // Chrome 116 still requires a callback for removeAll.
    api.contextMenus.removeAll(() => {
      for (const [id, title] of Object.entries(titles[language])) {
        api.contextMenus.create({ id, contexts: ['image'], title })
      }
    })
    void api.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
  }
  api.runtime.onInstalled.addListener(setup)
  api.runtime.onStartup.addListener(setup)
  api.contextMenus.onClicked.addListener((info, tab) => {
    if (!tab || tab.incognito || !Object.hasOwn(titles.en, info.menuItemId)) return
    const source = info.mediaType === 'image' ? info.srcUrl : undefined
    onImage(tab.windowId, source, info.menuItemId === 'choose-folder')
  })
}
