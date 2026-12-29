# 查看器索引

从[文件与归档映射](../file-viewer-and-archive-viewer-map.md)确认入口。按改动核对对应查看器即可。

| 场景 | 契约 |
| --- | --- |
| 普通文件、归档分发 | [File Viewer](file-viewer.md)、[Archive Viewer](archive-viewer.md)、[内置类型与归档](../built-in-type-and-archive-mode.md) |
| 拖入和打开本机文件 | [本机文件预览](../file-explorer-file-viewer-boundary.md#41-本机文件预览)、[本机文本编辑](text-viewer.md#38-本机文本编辑) |
| 切换页签、草稿、缓存和恢复 | [会话与驻留](viewer-session-state.md)、[文件树与预览](../file-explorer-file-viewer-boundary.md) |
| 音频与 ASMR | [音乐和音频归档](audio-viewer.md)、[ASMR](asmr-viewer.md)、[播放注册与释放](../media-hub-contract.md) |
| 视频 | [播放器](video-viewer.md)、[视频归档](video-archive-viewer.md) |
| 图片与图集 | [图片](image-viewer.md)、[图集](gallery-viewer.md)、[图集归档](gallery-archive-viewer.md) |
| 文本与连续阅读 | [文本](text-viewer.md)、[PDF](pdf-viewer.md)、[漫画](comic-viewer.md) |
| 电子表格 | [XLSX 只读预览](file-viewer.md#xlsx-只读预览)、[CSV 表格与文本](file-viewer.md#csv-表格与文本) |

## 3.1 跨 tab 播放策略

音频、ASMR 和音频归档共用一个音频源。视频按标签独立，可与音频并行。切换页签、隐藏和暂离工作区不会主动暂停全部媒体。小窗接续、保活条件与真正的关闭释放见[媒体契约](../media-hub-contract.md)。组件只订阅服务的注册状态，避免重挂载后出现重复条目。

## 3.2 Viewer 共享能力边界

工作区通过 `--workspace-canvas` 提供查看器外围底色，`--workspace-ink` 提供其上的文字色。沉浸单栏和固定了[窗口背景](../appearance-system.md#1-当前入口与能力)的经典单栏允许外围透出背景。经典默认与分屏使用查看器各自的回退值。

主窗口和文件副窗只向可见的沉浸单栏提供 `workspaceBackdropHost`，用于唱片跨区显示、自动隐藏控件及视频环境光。音乐页的纯装饰背景单独通过 `setWorkspaceBackground` 在本窗渐变，经典也能使用。切页时媒体和控件立即退出，背景独立淡出。

| 内置查看器 | 采用窗口背景的单栏视图 |
| --- | --- |
| 图片、漫画、图集 | 网格和画面外围透出背景，保留原图和裁剪底色。沉浸下图集视频和普通视频共用环境光。 |
| 视频 | 保持画面比例，沉浸下在窗口背景上叠加低强度环境光。全屏和独立播放器使用黑底。 |
| 音频、ASMR | 开启「音乐页背景跟随封面」后，展开的音乐页可接管整窗背景。曲目列表和 ASMR 页沿用工作区底色。 |
| 文本、PDF、表格 | Markdown 阅读区、纸张和表格外围透出背景。编辑器、纸张和单元格保留自身底色。 |
| 漫画、图集、视频、音频、ASMR 五类归档 | 列表和网格沿用工作区底色，卡片、封面和文字衬底保留各自样式。 |
| 其他文件 | 通用提示页沿用工作区底色。 |

单栏内容上移时渐隐穿过文件标签和相邻的主工具栏，在头部顶端消失。预览使用工作区提供的 `--file-tabs-overlap`，无需自行计算工具栏高度。

- 歌单、归档和图集网格等普通列表在滚动区标记 `data-scroll-under-tabs`，由标签栏补齐首行占位。
- 漫画、单图、图集大图、文本、Markdown 和 PDF 在查看器根部标记 `data-scroll-under-tabs="viewer"`。`FileDispatcher` 保留可见尺寸，只有阅读区向上延伸 `--file-tabs-overlap`。沉浸单栏的代码和纯文本编辑区与底部状态栏共用圆角面板，正文在面板内滚动。Markdown 阅读模式保留顶部渐隐。翻页、缩放、光标和进度恢复均以可见区域为准。
- 内置文本查看器取得文件地址后，内容或模块加载期间的占位沿用 `data-text-viewer` 和查看器渐隐标记，保持头部高度连续。占位底色跟随工作区，经典默认与分屏使用编辑器底色。加载失败时移除占位。
- ASMR 和标签结果有固定路径栏或字段头时，仅在栏下缘做短渐隐。嵌套滚动区用 `data-workspace-scroll` 标记实际滚动元素，切换页签时保留阅读位置。
- 分屏、裁剪、视频和上方有固定选择栏的页面保留自身边界。无标签栏时不预留渐隐空间。

当前只抽稳定的底层能力，不抽强 UI：

- `src/features/file-viewer/timed-text/`
  - 负责字幕 / 歌词这类时间轴文本的解析、库内文本加载、当前 cue 匹配。
  - video、普通 audio、音频归档播放器可复用；具体展示方式仍由各 viewer 自己决定。
- `src/features/file-viewer/hooks/useGlobalAudioPlayback.ts`
  - 负责订阅和控制 `globalAudioPlayer` 单例，统一 owner 判断、播放、暂停、进度、音量和清理。
  - 普通 audio、ASMR、音频归档播放器可复用；底部播放条、展开歌词页、ASMR 列表播放器这些 UI 不在这个 hook 里统一。
- `src/features/file-viewer/services/media-volume-preference.ts` 与 `components/media-volume-control/`
  - 分别拥有本机音量持久化状态和统一音量交互；普通 audio、ASMR、音频归档播放器必须复用。
- `src/features/file-viewer/session/`
  - 统一 viewer resource identity、Warm registry、reload generation、关闭 policy 和单库/session 释放。
  - 具体 snapshot codec 继续留在各 viewer 目录；禁止重新新增逐 viewer 模块级 cache `Map`。

不要为了“看起来通用”抽出统一卡片或统一播放条。归档卡片、歌曲列表、ASMR 文件列表和普通播放器未来都可能分化，只有当多个 viewer 的行为模型真正稳定一致时，再抽更高层组件。

## 3.3 普通音视频键盘控制

普通 `audio` / `video` viewer 在 `active=true` 且焦点不在输入框、文本域或可编辑元素内时响应基础媒体快捷键：

- `Space` / `K`：播放或暂停
- `ArrowLeft` / `ArrowRight`：快退 / 快进 10 秒
- `Shift + ArrowLeft` / `Shift + ArrowRight`：快退 / 快进 30 秒
- `J` / `L`：快退 / 快进 10 秒
- `ArrowUp` / `ArrowDown`：音量增减
- `M`：静音切换

`video` 额外支持 `F` 切换全屏。所有快捷键必须受 viewer `active` 状态保护，避免在浏览器、搜索主页、工具区或其他 file tab 中拦截输入。

## 个人阅读位置和手动标记

[useReadingActivity](../../src/features/file-viewer/hooks/useReadingActivity.ts) 仅处理已登录资料库中的实际查看器。确认原件版本后，阅读位置通常需在前台窗口稳定可见 2 秒才上报。换页、失焦、切页签和清除记录会打断停留。[漫画](comic-viewer.md#34-远端阅读进度同步)主动滚动、翻页或使用进度条时，实际显示的目标页停稳 300 毫秒即可记录。同一长页内慢滚可以连续计时。其他查看器滚动后重新计时。查看器本机现场负责恢复视图、缩放和选区。服务端个人摘要负责跨设备续读。两者都不会将翻到最后一页自动判为完成。

进入时按「我的标记」显式定位、个人摘要、本机现场的顺序处理。定位书签后主动滚动、翻页或选择新单元格才重新计时。原件无法确认时提示位置失效，不拿旧页码指向同序的新文件。暂停自动记录时仍可用书签按钮保存标记。清除记录保留手动标记。身份、权限和控制项见[个人活动文档](../personal-activity-cards.md#记录规则与数据归属)。
