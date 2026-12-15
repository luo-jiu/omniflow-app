# Viewer 文档入口

更新时间：2026-08-16
适用范围：`file-viewer`、`archive-viewer` 以及后续各类具体 viewer 的长期说明文档。

## 1. 作用

本目录是 OmniFlow 前端 viewer 体系的统一文档入口。

目标不是把所有 viewer 细节都堆进 `AGENTS.md`，而是让：

- `AGENTS.md`
  - 只暴露一个稳定入口
- `docs/viewers/README.md`
  - 负责继续分发阅读路径
- `docs/viewers/*.md`
  - 分别沉淀具体 viewer 或 viewer 体系文档

这样后续即使 viewer 数量继续增加，也不会让入口层变成一串越来越长的路径清单。

## 2. 当前文档地图

- `file-viewer.md`
  - 普通 viewer 体系入口、职责和阅读顺序
- `audio-viewer.md`
  - 裸音频、普通音乐文件夹和音频归档共用的展开播放器、全局音量偏好与实时频谱
- `archive-viewer.md`
  - 归档 viewer 体系入口、职责和阅读顺序；当前同时记录音频归档 viewer 的轻量规则
- `asmr-viewer.md`
  - ASMR 集合 viewer 的局部模型、Warm session、播放协作和编辑链路
- `comic-viewer.md`
  - 漫画 viewer 的阅读模式、进度恢复、远端同步和视图设置
- `gallery-viewer.md`
  - 图集 viewer 的相册网格、图片 / 视频详情切换、缩略图链接加载和 MediaHub 接入
- `gallery-archive-viewer.md`
  - 图集归档 viewer 的相册分类卡片、封面来源和逐层进入规则
- `image-viewer.md`
  - 普通图片 viewer 的缩放、平移、旋转、裁剪边界和 Warm session 恢复
- `pdf-viewer.md`
  - PDF viewer 的 pdf.js 渲染、窗口化分页、锚点恢复和缩放重排
- `text-viewer.md`
  - 文本文档 viewer 的 CodeMirror 编辑、暂存上传保存和链接刷新链路
- `video-viewer.md`
  - 普通视频 viewer 的底部控制条、右侧操作台和字幕覆盖层
- `video-archive-viewer.md`
  - 视频归档 viewer 的卡片来源、封面策略、Warm session 恢复和返回链路
- `viewer-session-state.md`
  - 跨 viewer 的 tab 保活、阅读现场、快照生命周期、资源预算、统一接入契约和分阶段迁移方案

## 3. 阅读顺序

建议按这个顺序读：

1. `docs/file-viewer-and-archive-viewer-map.md`
2. `docs/viewers/file-viewer.md`
3. `docs/viewers/archive-viewer.md`
4. 再按需读具体 viewer：
   - `docs/viewers/audio-viewer.md`
   - `docs/viewers/asmr-viewer.md`
   - `docs/viewers/comic-viewer.md`
   - `docs/viewers/gallery-viewer.md`
   - `docs/viewers/gallery-archive-viewer.md`
   - `docs/viewers/image-viewer.md`
   - `docs/viewers/pdf-viewer.md`
   - `docs/viewers/text-viewer.md`
   - `docs/viewers/video-viewer.md`
   - `docs/viewers/video-archive-viewer.md`
5. 涉及 tab 保活、阅读位置、草稿、缓存、刷新失效或工作区释放时，继续阅读：
   - `docs/viewers/viewer-session-state.md`

## 3.1 跨 tab 播放策略

当前 viewer 体系的跨 tab / 多媒体规则：

- 视频 viewer 不再因为所在 tab 失活而自动 pause；保留进度落库（`persistVideoProgress(true)`），但不再触发 `<video>.pause()`。多个视频可在不同 tab 并行播放。
- 普通视频的 `<video>` 元素由 `global-video-elements` 按 tab 管理。离开资料库与点击播放器的小窗按钮使用同一桌面小窗。回到原 tab 时按小窗的进度与播放状态恢复。只有在库详情工作区内关闭对应 tab 或媒体控制中心移除时，才释放该 tab 的视频元素。
- 音频 viewer / asmr viewer / 音频归档播放器共用 `globalAudioPlayer` 单例 `<audio>`，所以同一时刻仍只能有一个音频源在播放（属预期范围）；组件侧统一通过 `useGlobalAudioPlayback` 订阅和控制这个单例。播放条布局仍可由各 viewer 决定，但音量统一复用 `MediaVolumeControl`，不得各自保存音量。
- 进入设置、传输中心、回收站等非库详情工作区页面时，音频 viewer 卸载不得清空 `globalAudioPlayer`，避免后台播放被页面跳转打断；只有在库详情工作区内关闭对应 tab，或通过媒体控制中心 / 播放器自身执行关闭、暂停、切歌等对应媒体操作时，才由 owner 清理或变更播放源。
- video 启动播放不再调用 `globalAudioPlayer.pause()` 暂停音频；audio 启动播放不再暂停所有视频。音视频可并行。
- 所有 audio / video / asmr viewer、图集 viewer 内的视频详情，以及音频归档页内置播放器，在挂载且首次播放后向 `MediaRegistry` 注册自身，由 `library detail` 工具栏右侧的"媒体控制中心"集中展示与控制，详见 `docs/library-detail-workspace.md` §11。

## 3.2 Viewer 共享能力边界

普通预览和归档使用工作区底色，文字预览和对应标签使用编辑器底色。单栏内容上移时渐隐穿过文件标签和相邻的主工具栏，在头部顶端消失。预览使用工作区提供的 `--file-tabs-overlap`，无需自行计算工具栏高度。

- 歌单、归档和图集网格等普通列表在滚动区标记 `data-scroll-under-tabs`，由标签栏补齐首行占位。
- 漫画、单图、图集大图、文本、Markdown 和 PDF 在查看器根部标记 `data-scroll-under-tabs="viewer"`。`FileDispatcher` 保留可见尺寸，只有阅读区向上延伸 `--file-tabs-overlap`。翻页、缩放、光标和进度恢复均以可见区域为准。
- 内置文本查看器取得文件地址后，内容或模块加载期间的占位沿用 `data-text-viewer` 和查看器渐隐标记，保持编辑器底色和头部高度连续。加载失败时移除占位。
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

## 4. 落点规则

从现在开始，viewer 相关长期文档优先放在：

- `docs/viewers/`

而不是散落在：

- `src/features/file-viewer/README.md`
- `src/features/archive-viewer/README.md`
- `src/features/**/components/**/docs/README.md`

代码目录里的 README 只有在下面情况才值得保留：

- 它是临时代码导览，不属于长期知识
- 它强依赖与代码紧邻维护，而且不会进入全局阅读入口

对 viewer 体系来说，长期知识更适合集中在 `docs/viewers/` 管理。

## 5. 何时新增单个 viewer 文档

满足任一条件时，应在本目录新增一个单独文档，而不是继续往总文档里堆：

- viewer 有独立状态机
- viewer 有缓存、恢复、排序、搜索、分页等复杂行为
- viewer 有独立播放器或媒体协作模型
- viewer 有项目内部术语，不适合只留在代码里
- viewer 已成为多人或多 agent 高频改动点

## 6. 维护规则

出现以下任一变化时，必须更新本目录的索引或新增对应文档：

- 新增新的 viewer
- 某个 viewer 复杂度明显上升
- viewer 文档路径调整
- 阅读顺序发生变化
