# MediaHub 契约

更新时间：2026-12-15
适用范围：`MediaRegistry`、`globalAudioPlayer`、`floatingVideoService`、`MediaHubPopover`、`FloatingMiniVideoPlayer`，以及 audio / video / asmr / audio-archive viewer 与 `FileViewerContext` 的 tab close 路径。

> 本文是 MediaHub 行为的**单一真源**。修改任何与"出声"或 MediaHub 入口相关的代码前必须先读这里。变更行为时必须同步更新本文，并在 PR 描述中点名。

## 省内存模式与播放会话

文件页签休眠只卸载可恢复的界面。全局服务按资料库和标签核对归属。隐藏页签不会转移媒体中心控制权，暂停也不会解除当前会话的保护。

| 播放器 | 暂缓回收的条件 |
|---|---|
| [音频和 ASMR](viewers/audio-viewer.md#后台保活) | 正在请求起播或切歌，或全局服务仍持有该标签的音源。预载音源可以受到保护，首次成功播放后才登记到媒体中心。 |
| [普通视频](viewers/video-viewer.md#后台保活) | 正在播放、起播后暂停、处于浮窗或画中画，或仍在等待自动起播、列表翻页、切集、小窗交接。从本机或当前资料库临时选取的字幕在读取中或仍在使用时也保留查看器。 |
| 图集视频 | 正在播放、当前播放会话已起播后暂停，或处于浮窗或画中画。 |

`FileViewerContext.onViewerReclaimed` 在确认原页签仍存在且查看器已卸载后调用 `floatingVideoService.trimIdleDecoders`，并清除原页签的一次性自动播放指令。只清理该标签停放的空闲视频元素，跳过播放中、正在定位或交接窗口的元素，以及有未结束进度的图集视频。真正关闭继续经 `closeTab` 或 `closeTabByNodeId` 走 `releaseForTab`。

内置浏览器在存在网页播放器、采集和其他原文档任务时跳过自动释放。网页重载后由 `connectBrowserMedia` 按新文档重新注册。

## 1. 角色与不变量

### 1.1 出声实体

- **音频**：普通音频 viewer、ASMR viewer、音频归档 viewer，统一通过 `globalAudioPlayer`（模块级单例 `<audio>`）出声。
- **视频**：普通视频 viewer、视频归档点开后的 video viewer、图集 viewer 内的视频详情，DOM 元素由 `global-video-elements` 单例池持有，由 `floatingVideoService`（模块级单例）跨路由跟踪状态。

普通视频遇到 E-AC-3、AC-3、DTS 或 TrueHD 且没有原生音频解码迹象时，按当前播放位置调用本机 FFmpeg 将选定音轨转换为临时双声道 MP3 流。画面、时钟、音量和倍速仍由原视频控制。兼容声音随视频暂停、缓冲、定位、切源或关闭而释放，不额外登记 MediaHub 条目。系统小窗使用自身解码状态和时钟，原生音频已生效时停止兼容流。此模式不保留多声道和 Atmos 空间效果。

每次兼容音频请求只签发一次性播放地址。库内浮窗在同一文档切换路由后仅可续用已获准的同一链接和音轨，切源、会话销毁或库重新上锁后撤销。原链接有效期不延长。本机直开沿用原预览授权。缺少 FFmpeg 或转换失败时保留视频并提示声音不可用。

网页音视频由内置浏览器的沙箱 preload 观察。主文档和同源 iframe 内实际播放的媒体都可以入列。多个标签可以分别登记，同一标签同时显示一个播放器。

[回收站只读预览](../src/features/file-explorer/components/RecycleBinPreview.tsx)只在弹窗内提供临时原生播放。点击文件后[申请同源短期内容链接](../src/features/file-explorer/services/recycle-bin-preview.ts)，由用户手动播放，支持按字节范围读取。弹窗不创建文件标签，不进入最近打开、MediaHub、浮窗或画中画，也不接管现有播放会话。关闭、切换文件、离开回收站或资料库重新上锁时，卸载弹窗内的播放器，暂停并移除音视频源，取消在途读取。

### 1.2 单例约束

- 同一时刻资料库播放器至多登记 1 条 audio 记录（`entryId = 'audio:active'`）。
- 同一时刻资料库播放器至多登记 1 条 video 记录（`entryId = 'video:active'`）。
- 新源接管旧源：在 audio / video 服务内通过 `ensureSource` / `bindInline` 直接覆盖。

### 1.3 注册由"服务层"完成，不绑定 React 生命周期

> ⚠️ 这是 MediaHub 最重要的契约。打破它会立刻引发"音频/视频还在出声但 MediaHub 看不到"或者"切走页面就被自动暂停"。

- `globalAudioPlayer` 在音源首次成功播放且有 `tabId` 时通过 `syncMediaRegistry()` 注册。只预载音源不会进入控制中心。`clear()`（含 `releaseForTab`）时取消注册。
- `floatingVideoService` 在视频被 play 过（`hasStarted=true`）且有 `tabId` 时注册；`dismiss()`（含 `releaseForTab`）时取消注册。
- `GalleryViewer` 不复用普通 `VideoViewer` UI，但图集视频详情必须继续通过 `mountGlobalVideoElement` + `floatingVideoService.bindInline()` 接入服务层；不得在图集组件内直接调用 `mediaRegistry.register()`。
- **viewer 组件不得调用 `useRegisterMediaEntry`**。`MediaRegistryProvider` 仍存在但只做 Context 注入，不再决定 registry 生命周期。
- `mediaRegistry` 是模块级单例（`src/contexts/media-registry.singleton.ts` 的 `export const mediaRegistry`），全应用生存期内只有一份；`MediaRegistryContext.tsx` 只暴露 `MediaRegistryProvider`。

### 1.4 释放 vs 软关闭 / 收起

| 路径 | 视频 | 音频 | 是否释放元素 | hub entry |
|---|---|---|---|---|
| 浮窗 ×（软关闭） | pause + 收起浮窗 | —— | 否 | 保留（已暂停） |
| 浮窗 收起 | 不动播放，仅收起浮窗 | —— | 否 | 保留（仍在播） |
| MediaHub × | dismiss → release | clear → release | 是 | 消失 |
| `closeTab` / `closeTabByNodeId` | dismiss → release | clear → release | 是 | 消失 |
| `disposeLibraryWorkspace(libraryId)` | 命中同 library 时 dismiss → release | 命中同 library 时 clear → release | 是 | 消失 |
| `disposeSessionWorkspaces()` | dismiss → release | clear → release | 是 | 消失 |
| 新源接管 | bindInline 切 key → 旧元素 release | ensureSource 换 url → audio 自然换源 | 视频是、音频否 | 旧消失/被替换 |

`FileViewerContext.closeTab(tabId)` 与 `closeTabByNodeId(nodeId)` 必须在删除 tab 前调用：

```ts
globalAudioPlayer.releaseForTab(tabId);
floatingVideoService.releaseForTab(tabId);
```

音频只在 `state.tabId === tabId` 时真正释放，因此对其他 tab 是 no-op。
视频额外有一层兜底：如果当前 `floatingVideoService.state.tabId` 已不指向目标 tab，`releaseForTab(tabId)` 仍必须释放 `global-video-elements` 中以该 tab 为 owner 的 DOM 元素，防止播放列表切集、切换多视频 tab 等路径留下无 owner 的后台 `<video>`。

`setFileUrl(..., { replaceTabId })` 在把旧 tab 替换成新 tab 前，也必须先按 `replaceTabId` 调用同一释放链。替换 tab 在用户心智上等价于关闭旧 tab 后打开新内容，不能只依赖 React viewer 卸载。

> ⚠️ `closeTabByNodeId` 内的 `releaseMediaForTab` 必须在 `setViewerState` updater **之外**调用——updater 是纯函数，StrictMode 会双调用，把副作用塞进去会重复 release。

`workspace-resource-release` 只能通过服务层接口释放 MediaHub 资源：

- 单库释放调用 `globalAudioPlayer.releaseForLibrary(libraryId)` 和 `floatingVideoService.releaseForLibrary(libraryId)`，只清命中目标资料库的出声实体。
- session 释放调用 `globalAudioPlayer.clear()` 和 `floatingVideoService.dismiss()`，清空当前会话全部出声实体。
- 释放路径不依赖 React viewer 卸载，也不直接操作 `mediaRegistry`。registry 仍由 `globalAudioPlayer` / `floatingVideoService` 自注册和注销。

### 1.5 跨路由保活

B2 在同一 tab 显式切换查看器时，也由 FileViewerContext 捕获旧阅读状态并调用同一 releaseForTab 链；不会让新增 viewer 自己注册 MediaHub。额外贡献当前不匹配媒体/归档，相关播放器 owner 保持。

离开 `/libraries/:id` 时：

- 视频：`VideoViewer` 卸载时调用 `floatingVideoService.handoffToFloating()`。服务在打开小窗期间让原视频元素保持连接，并保留播放位置与播放或暂停状态。
- 音频：`globalAudioPlayer` 不依赖 DOM，单纯继续播放，无需任何额外搬运。

回到 `/libraries/:id` 且对应 tab 重建 viewer 时：

- `mountGlobalVideoElement(key, host)` 把原视频元素挂回播放器，`floatingVideoService.bindInline()` 收回小窗。Electron 独立小窗的最新进度和播放状态同步回原元素。普通视频仍由原服务接管且来源一致时，复用现有媒体源，避免重新加载签名链接或让旧快照回退进度。
- 音频：`ensureSource` 看到同一 url 时只更新 metadata，不重建 audio。

同一工作区页签在主窗、副窗和分屏之间移动时保留播放器实例。音频单例一直由主文档持有。视频元素在同一文档使用保留状态的节点移动；跨文档时 Chromium 会重新选择媒体资源，工作区在同一次移动中设置原来的时间、倍速和播放意图。之后的手动暂停与跳转直接作用于新宿主的同一元素。原资源可能重新缓冲。[媒体元素交接](../src/features/file-viewer/services/move-workspace-surface.ts)

### 1.6 音频音量状态

- 普通 audio、ASMR 和音频归档播放器的音量唯一 owner 是 `mediaVolumePreference`，本机持久化 key 为 `omniflow:media-volume-preference:v1`。
- `globalAudioPlayer.setVolume` / `setMuted` 只更新该 preference，再由 preference 投影到单例 `<audio>`；viewer 不得维护独立音量 state 或持久化 key。
- 三种音频界面统一复用 `MediaVolumeControl`。布局可以不同，但静音、拖到零、恢复最后非零音量和百分比显示语义必须一致。
- 音乐播放条使用折叠音量控件。展开和收起只影响面板可见性，调节滑杆或按面板内的静音键才写入音量偏好。ASMR 使用行内控件。
- 音量偏好不属于 MediaRegistry entry、Viewer Session 或账号远端偏好；`clear()`、关闭 tab 和换播放源均不得重置音量。
- 当前该 preference 只投影音频；视频音量接入属于后续独立改动，接入前不得让 audio viewer 直接操作 video DOM。

音频歌词预览由当前展示歌曲驱动，进入页面即可独立读取；歌词发现与文本加载不调用 `ensureSource` / `play`，不申请播放 generation，也不注册 MediaHub。实际播放仅由既有 `globalAudioPlayer` 负责，歌词就绪与否不阻塞播放；播放开始不会重置同一首歌的歌词。

音频播放列表为每首曲目独立携带歌名、可选歌手和专辑。切歌使用目标曲目的字段，缺失的歌手或专辑不继承上一首。歌曲信息异步到达时仅更新当前音源的展示和系统媒体信息，保留播放进度。歌词文件名不充当歌手。详见[音频查看器](viewers/audio-viewer.md)。

音乐开始播放后，`globalAudioPlayer` 与预览共用[歌词读取器](../src/features/file-viewer/services/audio-lyrics.ts)。服务按音频元素的实际时间和展开页的高亮规则选句，包含同一秒内的变化。应用内条目只携带可选的 `lyricLine`。切歌、换源或释放时取消旧订阅，后台切歌根据播放列表中目标曲目的歌曲文件夹和媒体节点重新订阅。系统 `MediaMetadata` 不接收歌词，单独换句也不重设系统播放进度。

音频归档的边框进度显示仅为UI投影：使用 `useGlobalAudioPlayback` 的当前owner/source校验与服务已有 `hasStarted`，不另建“已播放”状态；元数据加载和未完成的播放请求不得触发显示，暂停后沿用服务状态保留。进度条隐藏时禁用range并退出Tab顺序；弧线鼠标seek与原生键盘range均沿用预览、提交、取消的原服务链，不因气泡视觉变化新增播放实体。

共享的控制台进度轨与填充继承所属标签的可见性，鼠标命中也以轨迹可见为前提。切离音频、ASMR 或视频标签时，旧控制台的边框进度和点击热区同步隐藏。返回后进度从当前媒体时间恢复。后台音频继续由全局播放器和 MediaHub 管理。

### 1.7 个人播放记录

[MediaActivityRecorder](../src/features/file-viewer/services/media-activity.ts) 随播放器服务持有。音频由 `globalAudioPlayer` 绑定当前曲目，视频由 `floatingVideoService` 绑定当前视频。绑定身份包括资料库、作品和实际文件节点。音频后台切歌从目标曲目的播放列表项取得身份。预览、静帧和元数据读取不启动记录。

- 以 `playing` 后实际推进的媒体时间为准。等待、跳转、错误和换源中断连续采样，墙钟只用于排除异常跳跃。进度动画、歌词和拖动预览不产生播放证据。
- 每推进 15 秒或累计 32 个区间提交一次增量，暂停、自然结束、交接及释放时补交。暂停后继续、同曲循环和小窗交接沿用同一次会话。独立视频窗接管时只采纳它报告的实际播放时钟，内嵌元素停止计时。累计推进满 3 秒可保存实际停止位置，满 30 秒计次。短片自然结束、完成和去重规则见[个人记录约定](personal-activity-cards.md#记录规则与数据归属)。
- 已暂停的页签跨窗口移动时，随本次交接传递会话号、作品和文件身份及内容版本。接收方仅在同一账号、服务、资料库、页签和媒体下复用。原版本未知时新开会话，版本不符时拒绝归入替换文件。未提交的播放区间不会带入接收窗口。
- 暂停记录和清除记录时丢弃尚未提交的旧区间。本机暂停后，设置或摘要确认同账户同库有更新的开启版本时，原音轨从当前播放位置重新计时。若只剩后台播放，暂停状态下按 30 秒间隔检查开关，不上传作品、位置或已暂停的片段。读取标记仅定位并保持暂停，后续正常播放才产生新区间。保存时间点读取实际播放器位置，位置对应库内文件，轨号或集号仅用于显示。
- [手动续播](../src/features/file-viewer/services/media-resume.ts)打开目标文件时复查个人摘要，复用同一行的在途查询。刚关闭后立即重开会短暂等候本机最后一次写入，失败或超时后允许正常打开。音乐使用歌曲卡片，ASMR 和图集视频使用作品内的文件进度。手动切换和自然连播分别处理。定位时按实际媒体时长校验，起点须早于结尾，区间终点须晚于起点且可等于文件时长。越界标记提示无法定位，保留原备注。
- 作品手动标为完成后，音轨和选集不再自动定位到完成前的位置。手动取消完成可再次使用仍有效的旧位置。清除作品记录则会删除这些位置。等待临时链接或媒体时长时，如果收到本作品的完成或清除通知，放弃尚未执行的自动定位，显式书签仍可用。

## 2. 接口面

### 2.1 `mediaRegistry`（模块单例）

```ts
import { mediaRegistry } from '@/contexts/media-registry.singleton';

mediaRegistry.register(input): MediaRegistryRegistration
mediaRegistry.subscribe(listener): () => void
mediaRegistry.getEntries(): MediaEntry[]
mediaRegistry.play(entryId)
mediaRegistry.pause(entryId)
mediaRegistry.seek(entryId, t)
mediaRegistry.previousTrack(entryId)
mediaRegistry.nextTrack(entryId)
mediaRegistry.dismiss(entryId)
```

`update(patch)` 不接受 `tabId`。tabId 变化必须 `unregister` + `register` 重建（已在两个服务中实现）。

对于资料库播放器，系统「正在播放」与应用内媒体控制中心读取同一份登记信息。应用内显示已开始播放的各项。系统每个文档只接收一个来源，优先最近开始且仍在播放的一项，全部暂停后保留最近播放的一项。清除或关闭来源时重新选择；最后一项移除后，清空系统的封面、进度和控制回调。静音封面预览和纯图片、漫画阅读不会占用系统媒体控制。

| 播放入口 | 控制中心的封面 |
|---|---|
| 单个音频文件 | 播放器没有封面，清空上一项的图片 |
| 音乐文件夹、音乐归档 | 文件夹播放器的封面、当前歌曲卡片的封面 |
| ASMR 音轨 | 当前作品指定的封面，未指定时沿用作品根目录首张图片 |
| 单个视频 | 视频中可读取的画面 |
| 视频归档、视频合集 | 当前条目的封面，分集可回退到合集封面，缺图时取视频画面 |
| 图集内播放视频 | 图集首张图片，纯视频图集取当前视频画面 |
| 网页音视频 | 网站媒体封面，缺省时依次取视频海报和网站图标 |

切项或异步封面就绪时，两个控制中心都按当前来源更新。播放、暂停和跳转作用于实际播放器。系统只注册当前队列支持的切换方向，进度包含播放倍速。应用内始终显示上一项和下一项，无法切换的方向原位禁用。

关闭资料库媒体标签时，服务先注销条目，再暂停并卸载元素或关闭小窗。这样系统可以在原文档仍有效时清空旧信息或接管其他来源。独立视频窗在 `pagehide` 清理其控制回调、元数据和进度。仅关闭小窗仍保留原标签的暂停项。

macOS 在跨文档切回无封面来源时可能沿用已关闭来源的图片。仍有来源但缺图时，仅向系统会话传递[透明图片](../src/shared/system-media-artwork.ts)覆盖旧图。应用内仍显示对应类型图标。最后一项移除时清空整份元数据。

音频开始播放后才为当前项读取封面缩略图。服务在后台保留该图，服务器不提供缩略图时使用可续期的签名链接。释放音源或切换曲目后，旧请求返回的图片不得覆盖当前封面。

切换小窗时，系统媒体信息与控制跟随实际播放文档。Electron 独立小窗自行发布，主窗口继续向应用内媒体控制中心提供同一条视频记录。主窗口同时播放音频时保留该音频的系统会话。

视频合集在独立小窗中切集时复用当前窗口。如果合集所在的工作区已经卸载，切集会先激活所属仓库和原页签，再由恢复的播放器打开目标集。音频队列由音频服务持有，后台切歌可以直接完成。

#### 内置浏览器

每个标签保留自己的 Chromium 媒体会话。系统操作由播放网页处理，应用的乐符菜单通过 `connectBrowserMedia` 登记和控制同一播放器。网页提供的标题、作者、专辑和封面优先。仅有网页标题或视频海报时，preload 可补齐媒体信息。

网页播放后入列，暂停后保留。自动播放的静音预览会被过滤。进度条使用媒体元素当前可跳转的时间范围，上一项或下一项跟随网站已登记的操作。点 × 请求暂停并移除当前播放器，列表以网页返回的实际状态为准。在网页再次播放可重新入列。

普通切库让网页继续播放，返回按钮定位原库、原窗口和原标签。主进程核对工作窗口、账号、库、标签、文档和播放器。网页换文档、标签关闭或所属库释放后，旧条目和指令随之失效。关标签时先关闭网页播放器所在的 `webContents`，再等待媒体捕获临时文件清理。[网页状态与指令](../electron/service/embeddedBrowserMedia.ts)

### 2.2 `globalAudioPlayer`（音频服务）

字段：`tabId`、`libraryId`、`sourceNodeId`、`thumbnailUrl`、`registration`、`registeredTabId`。`sourceNodeId` 是当前媒体节点的稳定投影，用于 owner viewer 重建后恢复歌曲 UI，不替代 `ownerKey + tabId + libraryId` 的所有权判断。

接口：

```ts
ensureSource(url, trackName?, options?: {
  ownerType, ownerKey, tabId, libraryId, thumbnailUrl, sourceNodeId, playbackRequestId
}): boolean
beginPlaybackRequest(): number
cancelPlaybackRequest(playbackRequestId: number): boolean
isPlaybackRequestCurrent(playbackRequestId: number): boolean
releaseForTab(tabId: string): void   // 仅当 state.tabId === tabId 时 clear()
releaseForLibrary(libraryId: number): void // 仅当 state.libraryId === libraryId 时 clear()
clear()                              // 同时取消 registry 注册
```

`syncMediaRegistry` 守门：必须 `src && tabId && hasStarted` 才进 hub，与 video 服务对齐。`useGlobalAudioPlayback` 接受 `tabId` / `libraryId` 选项，并在 `ensureSource(url, trackName?, thumbnailUrl?, sourceNodeId?, playbackRequestId?)` 中透传当前歌曲元数据。viewer 必须通过 hook 的 `isOwnedSource` 严格校验非空的 owner、tab 和 library，禁止只凭 URL 控制单例播放器，也不得把缺失的 `tabId` / `libraryId` 当作通配符。

全局播放请求 generation 也由 `globalAudioPlayer` 单例持有。所有需要先异步获取临时链接的音频入口必须在请求前调用 `beginPlaybackRequest()`，并把同一 token 传给 `ensureSource` 和 `play`；任一步发现 token 已过期都不得接管播放器或写回 viewer。组件 cleanup 通过 `cancelPlaybackRequest(token)` 只取消自己仍为最新的请求，不能覆盖其他 viewer 后发起的 token。

每次实际调用原生 `audio.play()` 还必须生成独立的 attempt revision。失效请求只有在自己仍是最新 attempt 且音源 revision 未变化时才能执行兜底暂停，避免页面、MediaHub 或系统媒体键对同一音源的后发播放被旧 Promise 回调暂停。

实时频谱同样归 `globalAudioPlayer` 管理。分析器通过单例 `<audio>` 的 `captureStream()` 读取已经解码的音轨，不按文件扩展名建立第二套播放或解码链；由于对象存储链接通常与 renderer 不同源，`globalAudioPlayer` 必须在首次设置 `src` 前把 `<audio>.crossOrigin` 固定为 `anonymous`，对应存储节点必须允许当前 renderer origin，避免媒体能播放但捕获音轨因跨域保护只输出静音。延迟出现的音轨由 `addtrack` 与有上限重试接入。`ensureSource()` 真正换源和 `clear()` 时必须释放旧分析 source、stream 引用与 `AudioContext`，避免跨歌曲复用结束音轨。分析暂不可用或频率桶为零时只返回无数据，由 UI 平滑归零，禁止伪造与真实声音无关的随机频谱；分析失败不得中断原生 `<audio>` 播放。

[音频展开页](viewers/audio-viewer.md)的「流光封面」和「黑胶唱片」共用这一分析器，分别绘制横向和环形频谱。「歌词优先」不挂载频谱画布。沉浸风格的目录树音柱在三种主题下均复用同一个分析器。每帧最多读取一次浮点频谱，画布沿用原有字节刻度，音柱按五段功率独立响应。播放主题和环境动效仅影响展示，切换时保留当前播放源、进度、歌词和 MediaHub 注册。唱片与封面只在当前展开页拥有播放源、正在播放且允许动效时同步旋转。

沉浸风格下，主窗口和文件副窗单栏展开音乐并播放时，空闲后播放控件随本窗顶栏一起淡出，主窗目录树同步淡出。各窗独立跟踪原生菜单的打开与关闭。切页过渡只保留背景色层，播放实例、MediaHub 注册、进度同步与键盘操作沿用原有生命周期。打开媒体控制器期间控件持续可见，关闭菜单后重新计算空闲时间。

### 2.3 `floatingVideoService`（视频服务）

字段：`registration`、`registeredTabId`、`hasStarted`、`hostMode`。

接口：

```ts
seek(time: number): void
requestSystemFloating(): Promise<boolean> // 请求桌面小窗
retainsPlaybackSource(tabId: string, libraryId: number | null, url: string): boolean // 挂载时核对原播放源
trimIdleDecoders(tabId: string): void // 确认回收后清理空闲元素
softClose(): void          // 暂停 + 收起浮窗 UI；元素/hub entry 保留
hide(): void               // 仅收起浮窗 UI；不暂停
releaseForTab(tabId: string): void
releaseForLibrary(libraryId: number): void
dismiss(): void            // 完全释放：pause + remove src + delete element + 取消注册
```

`hasStarted` 在 `<video>` 触发 `play` 事件时置 true；`bindInline` 切到新 key 或 `dismiss` 时回到 false。MediaHub 只显示已 `play` 过的视频，匹配旧 `useRegisterMediaEntry({ enabled: hasStartedPlaying })` 语义。

`hostMode` 表达当前视频播放权归属：

- `inline`：视频在 `VideoViewer` 的 `.video-element-host`。
- `app-floating`：视频在应用内 `FloatingMiniVideoPlayer` host。
- `document-pip`：视频在 Chromium Document Picture-in-Picture window。
- `system-window`：视频由 Electron 独立 `BrowserWindow` 按当前 URL、进度、倍速和播放状态接续，通过 IPC 同步播放、暂停与跳转。窗口可拖到应用外。

`softClose` / `hide` 都不动 `hasStarted` 也不取消注册。处于 `app-floating` 时，元素继续留在 floating host（`transform: translate(20000px, 20000px)` 移到屏外但保持 connected document）；处于 `document-pip` 时，会先把元素移回应用内 floating host 再关闭 PiP 窗口。用户回 library 时 `mountGlobalVideoElement` + `bindInline({ forceInline: true })` 把元素搬回 inline。

点击播放器小窗按钮和离开资料库都优先打开同一个 Electron 独立小窗。独立小窗打不开时尝试 Document PiP。Document PiP 缺少用户手势、返回零尺寸窗口或打开失败时，使用应用内浮窗。离库时已有桌面小窗则沿用该窗口。

Document PiP 和应用内浮窗可单击画面播放或暂停，复用各自播放按钮的命令。应用内浮窗点击标题栏返回原资料库页签，拖动标题栏只移动窗口。Electron 独立小窗使用浏览器原生视频控件。

小窗就绪时服务重新核对当前请求和视频归属。等待期间回到原播放器、切换视频或释放标签，旧请求即失效。

### 2.4 跨路由"待激活 tab"协调器

文件：`src/contexts/file-viewer-pending-activation.ts`

```ts
setPendingActivation(libraryId, tabId)    // 预留给未来外部入口的 MediaHub jump
takePendingActivation(libraryId)          // 由 FileViewerProvider 消费
subscribePendingActivation(listener)      // 同 libraryId 内多次 set 也能被 emit 触发
```

`FileViewerProvider` 接受 `libraryId` prop，在 mount 和订阅触发时取走 pending 并 setActiveTabId。同一库内 navigate 不会让 Provider 重 mount，但 emit 会驱动 effect 重新消费。

## 3. UI 入口

- **库 / 资源页原有头部工具区**：仓库页和资源页的媒体控制中心位于主工具栏最右侧，排在当前页面的工具之后。媒体列表为空时隐藏入口。资源页沿用 `ContentToolbar .toolbar-right`。
- **`MediaHubPopover`**：播放操作和移除通过 registry 调用所属播放器。「返回播放器」由当前页面按条目的资料库和标签页定位。
  - 有同步歌词的歌曲在标题下方同一行切换内容，播放时显示当前歌词，暂停时显示「音乐」。长句单行省略，悬停查看全文。无歌词时保留原有作者、专辑或媒体类型。普通弹框与浏览器上方的浮层共用该布局，切换播放状态不改变卡片高度。
  - 上一项、播放或暂停、下一项使用视频播放器的三枚圆角图标，与返回按钮固定在右侧，按钮无底色。移除按钮独立放在卡片右上角，与返回按钮的点击区域分开。标题下方显示作者、专辑或媒体类型。播放状态由按钮表达，省去状态文字。超长标题只在自己的区域来回滚动，进度更新不重启动画。开启减少动态效果时用省略号。
  - Registry 内的 `currentTime` 仍允许按秒级低频更新，避免全局广播抖动；Popover 打开时可在组件内部用 `requestAnimationFrame` 做播放中进度插值，只影响本地显示，不改变 `MediaRegistry` 的状态 owner。
- **`FloatingMiniVideoPlayer`**：在 `App.tsx` 顶层始终挂载（host ref 不被卸载），通过 `data-visible` 控制显隐：`transform: translate(20000px, 20000px)` 移到屏外但保持 connected DOM。
  - header 包含两个按钮：「收起」（IconChevronDown）→ `hide()`；「×」→ `softClose()`
  - 点击 header 主体：写入 pending activation 并 navigate 回 `/libraries/:libraryId`，触发对应 viewer 重新 mount → `bindInline` 把元素搬回 inline host → 浮窗自动收起
  - 拖拽 header 可在应用窗口内移动小窗；应用内浮窗不能越出 Electron 主窗口，真正桌面级浮窗由 Document PiP 或 Electron 系统小窗提供。
- **`VideoViewer` 桌面小窗按钮**：底部控制条的小窗按钮调用 `floatingVideoService.requestSystemFloating()`。
  - inline 区域显示海报占位 + “收回 inline”按钮；这只是 UI 占位，不是新的播放器实例。
- **库左下角设置入口**：保留原设置按钮，用户头像可放在同一侧栏容器右下角，不因 MediaHub 改造移动设置入口。
- **旧全屏系统页**：`/settings`、`/profile`、旧上传 / 回收站页面只作为迁移期兼容入口。新入口应优先使用仓库页或资源页右侧系统视图，避免路由切换影响媒体 DOM、MediaHub entry 和后台任务状态。

「最近打开」和标签结果的列表只显示视频静帧，网格中的视频缩略预览由条目临时持有。手动暂停后可从当前帧继续静音预览。预览失焦、窗口失焦、离屏、切走或播放结束时恢复初始封面，下次从头播放。离屏或切走时解绑预览媒体，静帧按[工作区预览规则](library-detail-workspace.md)保留。滚回已缓存的封面时不启动播放器。缩略预览不读写完整播放器的观看进度。完整视频查看器继续沿用本节的视频播放归属和 MediaHub 注册路径。

视频归档同样在卡片内提供静音预览，每个活动归档只保留一个正在预览的媒体。结束预览时释放媒体源。预览中的拖动属于该卡片，完整播放、后台音频与观看记录仍由各自的播放器持有。

## 4. 行为表

| 场景 | audio | video |
|---|---|---|
| 首次播放 | service 注册 entry | service 注册 entry（hasStarted=true 起） |
| viewer 卸载（同库内切 tab） | 不动 audio，继续在 hub | `parkGlobalVideoElement`，浮窗不弹 |
| 离开 `/libraries/:id` | 不动 audio，继续在 hub | 与手动按钮使用同一小窗，已打开的桌面小窗继续播放或保持暂停 |
| 视频底部小窗按钮 | —— | 按 §2.3 打开小窗，inline 显示海报和收回按钮 |
| inline 收回按钮 | —— | `mountGlobalVideoElement` + `bindInline({ forceInline: true })`，视频回到 inline |
| Document PiP 原生关闭 | —— | 暂停视频，移回应用内 floating host 并收起，hub entry 保留（已暂停） |
| Electron 系统小窗关闭 | —— | 暂停系统窗口播放，把最后进度同步回 inline/global video，hub entry 保留（已暂停） |
| 浮窗 ×（softClose） | —— | 暂停视频 + 收起浮窗；元素留 floating host，hub entry 保留（已暂停） |
| 浮窗 收起（hide） | —— | 不动播放 + 收起浮窗；元素留 floating host，hub entry 保留 |
| `closeTab(tabId)` | `releaseForTab` 触发 `clear()`，从 hub 消失 | `releaseForTab` 触发 `dismiss()`，浮窗消失 |
| MediaHub × 按钮 | `mediaRegistry.dismiss` → `globalAudioPlayer.clear` | `mediaRegistry.dismiss` → `floatingVideoService.dismiss` |
| 库内 MediaHub jump | `activateTab(tabId)` + 切回 file-viewer | 同上；视频元素由 `bindInline` 接回 inline，浮窗自动收起 |
| 新源接管 | `ensureSource(newUrl, …)` 复用同一 audio | `bindInline` 检测到 `key` 变化时 `releaseGlobalVideoElement` 旧元素 |

## 5. 修改禁忌

- ❌ **禁止**给 audio / video viewer 重新加 `useRegisterMediaEntry` 或类似 React 副作用注册。
- ❌ **禁止**让 `mediaRegistry` 重新变成"每次 Provider mount 都新建"。它必须是模块单例。
- ❌ **禁止**用 `setTimeout(0) + parkGlobalVideoElement` 处理离库 cleanup。已知会触发 Chromium 自动暂停。
- ❌ **禁止**在不通过 `closeTab` / `closeTabByNodeId` 的路径上单独删除 tab 状态——会导致音频/视频继续播但已无 owner。
- ❌ **禁止**让 `useRegisterMediaEntry` hook 接受新调用方。它只为后续移除而保留；新的"出声"接入必须走服务层自注册。
- ❌ **禁止**在 `setViewerState(updater)` 的 updater 内调用 `releaseMediaForTab` / `globalAudioPlayer.*` / `floatingVideoService.*` 等带副作用的方法——updater 是纯函数，副作用必须在 setter 之外。
- ❌ **禁止**把浮窗 × 的语义改回"完全释放"。当前是 softClose（暂停+收起），释放走的是 hub × 和 closeTab。
- ❌ **禁止**用 `display: none` 控制 `FloatingMiniVideoPlayerWrapper` 的显隐——某些浏览器会因 `<video>` 不在 layout 树中触发 pause。继续用 `transform: translate(20000px, 20000px)`。
- ❌ **禁止**在 `isLibraryWorkspaceRoute` 调用方传 `window.location.pathname`。HashRouter 下 pathname 永远是 `/`，必须传 `window.location.hash`。
- ❌ **禁止**让 `VideoViewer` 自己直接调用 `documentPictureInPicture` 或维护 PiP window。PiP / 应用内浮窗 / inline 的宿主切换必须继续收敛在 `floatingVideoService`。
- ❌ **禁止**普通 audio、ASMR 或音频归档 viewer 重新维护局部音量 state、独立 localStorage key 或另一套音量控件。

## 6. 已知缺口与 v2 候补

- 跨域 iframe 中的播放器保留 Chromium 原生系统会话。应用内条目目前覆盖主文档和同源 iframe 中可访问的音视频元素。
- 浮窗仅 video。音频离库时没有"小窗"，回到库详情后可通过原有工具区 MediaHub 完整控制（play/pause/seek/dismiss/jump）。
- 应用内浮窗收起后用户在外部点 hub play → 视频在 off-screen floating host 内继续播放（仅声）；要看见画面需 navigate 回 library 或从 inline 占位收回。这是预期行为。
- Electron 系统小窗使用新 `<video>` 元素接力播放，依赖当前视频 URL 仍可访问。若未来预签名 URL 过短导致接力失败，应在 `floatingVideoService` 里按 `nodeId/libraryId` 重新申请 fresh link，而不是让系统窗口直接复用过期 URL。
- 暂无全局产品顶栏；不要为了 MediaHub 单独新增一个顶栏。若未来要在非库路由控制音频 / 视频，应优先复用现有窗口级工具区域或重新设计跨路由工具入口。

## 7. 维护规则

出现以下任一变化时，必须同步更新本文：

- `MediaRegistryAPI` 接口或 `MediaEntry` 字段变化（含 `libraryId`）
- 新的"出声"实体（含浏览器视频接入）
- 注册 / 注销时机调整
- tab 关闭路径或 `releaseForTab` 行为变化
- 浮窗 / popover 的入口位置变化
- 浮窗按钮语义变化（softClose / hide / dismiss）
- 跨路由跳转协调器 `file-viewer-pending-activation` 的接口变化
- 单例约束变化（例如允许多视频）

音频归档自动续播的边框流星仅消费现有播放请求成功回执及自动原因，不调度下一首、不持有播放进度、不新建媒体实体。结束检测、请求仲裁与播放仍在既有链路中完成；隐藏、暂停或seek可随时丢弃视觉事件。

音频边框进度的平滑绘制只读现有`getState()`中的真实media currentTime并校验完整owner/source身份，不提高timeupdate通知频率、不写播放状态。可见且播放中才按像素速度采样4～60Hz，暂停、拖动预览、隐藏或流星期间停止；不可根据墙钟外推缓冲中的播放位置。
