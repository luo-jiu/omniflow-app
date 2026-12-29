# Embedded Browser 架构说明

更新时间：2026-12-15

适用范围：`omniflow-app` 内置浏览器的 renderer UI、preload bridge、Electron main controller、资源捕捉、下载导入与缓存捕捉工具链。

## 1. 概述

OmniFlow 的 embedded browser 不是单纯的 React 组件，而是“renderer 控制台 + main process 原生浏览器视图”的组合体。

当前架构的核心原则：

- 浏览器 tab、工具栏、资源面板和交互反馈在 renderer。
- 真正的页面承载体是 Electron main 中的 `WebContentsView`。
- renderer 只能通过 preload 暴露的桥接能力驱动浏览器，不直接依赖 main 内部结构。
- 资源捕捉分为网络捕捉和深度捕捉两条链路，最终都汇总回 renderer 里的资源面板。
- 资源面板负责“发现和发起”，长时间下载、合并、转格式等重处理优先下沉到工具区。

网页音视频由沙箱 preload 观察，主进程按原账号、工作窗口、资料库和文档校验播放指令。主窗口的媒体控制中心汇总各标签，系统媒体会话由实际播放页面持有。覆盖范围、封面和释放规则见[媒体控制中心契约](media-hub-contract.md#内置浏览器)。

## 2. 模块地图

当前关键模块：

- Renderer 页面编排
  - `src/views/library/detail/index.tsx`
- Renderer 浏览器载体
  - `src/features/embedded-browser/components/EmbeddedBrowserPanel.tsx`
- Renderer 资源捕捉 hook / service
  - `src/features/embedded-browser/resources/hooks/useEmbeddedBrowserResources.ts`
  - `src/features/embedded-browser/resources/hooks/useEmbeddedBrowserCatchToolkit.ts`
  - `src/features/embedded-browser/resources/services/embedded-browser-resource.api.ts`
  - `src/features/embedded-browser/resources/services/embedded-browser-capture-rule.api.ts`
  - `src/features/embedded-browser/resources/components/EmbeddedBrowserCaptureRuleSettings.tsx`
- Renderer 下载导入 hook
  - `src/features/embedded-browser/downloads/hooks/useEmbeddedBrowserDownloadImport.ts`
- Renderer Cookie 管理
  - `src/features/embedded-browser/cookies/services/embedded-browser-cookie.api.ts`
  - `src/features/embedded-browser/cookies/components/EmbeddedBrowserCookieSettings.tsx`
- Renderer 外部工具设置
  - `src/features/embedded-browser/external-tools/services/embedded-browser-external-tool.api.ts`
  - `src/features/embedded-browser/external-tools/components/EmbeddedBrowserExternalToolSettings.tsx`
- Renderer 密码管理
  - `src/features/embedded-browser/passwords/services/embedded-browser-password.api.ts`
  - `src/features/embedded-browser/passwords/components/EmbeddedBrowserPasswordSaveBar.tsx`
  - `src/features/embedded-browser/passwords/components/EmbeddedBrowserPasswordSettings.tsx`
- Main Cookie 服务
  - `electron/service/embeddedBrowserCookieService.ts`
- Main 外部工具执行器
  - `electron/service/embeddedBrowserExternalTools.ts`
- Main 密码服务
  - `electron/service/embeddedBrowserPasswordTypes.ts`
  - `electron/service/embeddedBrowserPasswordService.ts`
  - `electron/service/embeddedBrowserCredentialPage.ts`
  - `electron/browser-credential-preload.ts`
- Preload bridge
  - `electron/preload.ts`
- IPC 注册
  - `electron/service/embeddedBrowserMainIpc.ts`
- Main controller
  - `electron/service/embeddedBrowserMainController.ts`
- Main 捕捉设置持久化
  - `electron/service/embedded-browser/integrations/capture-settings-store.ts`
- View 生命周期
  - `electron/service/embeddedBrowserViewLifecycle.ts`

建议按下面的方向理解：

```text
library detail page
  -> EmbeddedBrowserPanel / resources / downloads hooks
    -> preload: window.electronEmbeddedBrowser
      -> ipcMain handlers
        -> embeddedBrowserMainController
          -> WebContentsView / capture / download / ffmpeg / file system
```

## 3. 分层职责

### 3.1 Renderer 页面层

`src/views/library/detail/index.tsx` 是浏览器工作区的页面 owner，负责：

- 浏览器 tab 列表和激活 tab id
- 浏览器模式开关与工作区显示模式
- 地址栏输入草稿。顶部地址栏与新页中央的搜索框支持系统剪切、复制、粘贴和全选。菜单依据选区和剪贴板决定可用项，执行时再次核对窗口、页签与输入框。
- 书签栏和资源面板是否显示
- 地址栏「更多」菜单中的历史记录和浏览器设置，以及各窗口自己的内置标签
- 地址栏下载入口、下载气泡与通用目录选择器的展示。下载任务由应用级协调器持有。

它可以编排浏览器行为，但不应该直接理解 main 里的 view 生命周期细节。

工作区监听 `embedded-browser:state` 并按 tab 更新标题、网址、站点图标和临时的 `isLoading`。切到浏览器设置或其他工作区时仍接收后台标签事件。由原生加载开始、停止和失败等边界更新 `isLoading`，标题、favicon 和导航提交快照可以在加载期间更新，继续沿用当前加载态。恢复浏览器现场时仅恢复标签的常规信息，加载状态从原生视图取得。

加载反馈显示在标签的 `18px` 图标槽内，使用共享 `16px` 加载圈，减少动态效果时停转。加载结束显示站点 favicon，缺少图标或解码失败时显示透明底的线框地球。

站点图标跟随当前网页文档。主进程按顺序尝试 Electron 上报的图标，文档加载完成时也读取页面声明的图标，并以站点根目录的 `/favicon.ico` 兜底。HTTP(S) 图标由主进程使用网页的浏览器会话读取。遇到需要页面上下文的同源图标时，在当前文档内重试，并用仅在该请求期间有效的标记将其排除在资源捕获之外。正文使用相同图片时仍按原捕获规则处理。Chromium 解码成功后才把缩略 PNG 发给页签并写入缓存。跨文档导航显式清空旧图，迟到的结果按导航和页签实例丢弃。主窗和拆出的浏览器窗口共用这条链路。

应用文档中的网页链接由当前 `LibraryDetail` 的 `openWebUrl` 追加并激活新 browser tab，原文件/Agent 工作区现场不清空。子 viewer 经 `LibraryWorkspaceControlsContext` 请求打开，不创建另一份 tab owner。主窗口另由 `mainWindowNavigation` 拦截 renderer 发起的非应用文档导航、主 frame 重定向及新窗口请求，仅将 HTTP(S) 地址经 `app:open-web-url` / preload `electronEmbeddedBrowser.onOpenWebUrl` 投影给同一页面回调；renderer 的 `embedded-browser-navigation` service 校验并管理订阅，离开页面时解除。没有当前资料库接收者时仍阻止原导航，不创建无归属网页窗口。应用自身文档重载及 HashRouter 保留；该兜底仅作用于主窗口，不改变浏览器 `WebContentsView` 的站内导航或弹窗策略。

### 3.2 Renderer 浏览器载体

`EmbeddedBrowserPanel.tsx` 的职责很专一：

- 提供一个 DOM host 作为原生 view 的 bounds 参考。
- 根据 `activeTabId/currentUrl/pendingFileOpen/suspendForLibraryPicker` 决定当前面板处于：
  - `idle`
  - `blank`
  - `attached`
- 监听当前 tab 的错误，继续展示失败提示和下载交接提示。打开或刷新网页期间，正文区显示主题底色。
- 通过 host 所在窗口的 `ResizeObserver` 和 `requestAnimationFrame` 将网页区域同步给 main 的 `setBounds`。副窗展开、拖宽和收起资源侧栏都使用副窗的布局时钟。
- 空白页使用 DOM 搜索框，激活其页签时登记归属。面板停用或卸载时通过 `deactivate(host)` 移除该窗挂载的视图。

它不负责维护 tab 列表，也不负责资源列表。

### 3.3 Renderer 业务域

资源和下载各自有独立 hook：

- `useEmbeddedBrowserResources`
  - 订阅资源事件
  - 按 `tabId` 维护资源快照
  - 启动 / 停止 / 清空 / 深度捕捉
- `useEmbeddedBrowserCatchToolkit`
  - 管理当前页缓存捕捉状态
  - 拉取捕捉诊断信息
  - 执行清缓存、指定播放器重播、保存、合并和自动导出
- `useEmbeddedBrowserDownloadImport`
  - 订阅应用级下载快照，按任务 ID 选择目录、取消、存入资料库或另存本机
  - 上传由共享上传中心执行，下载气泡显示同一批次的进度和提交结果

当前资源面板与工具区的协作补充：

- 资源面板将勾选的文件追加到本窗音视频处理清单。目录树可向同一清单拖入资料库文件。执行时，网页输入按 window、tab 和 resource ID 解析，资料库输入按库与节点获取临时链接并独立读取。清单只将本次勾选交给处理器。目录树右键和页内文件选择器均可将资料库文件送入「媒体处理」的音视频清单，勾选单个视频可提取或压缩。
- 浏览器设置页里的“捕获规则”也归资源域负责；renderer 只管理规则草稿和保存动作，真正的过滤判定仍在 main。
- 浏览器设置页里的“外部工具”也归资源域负责；renderer 只管理 aria2 / 命令模板 / URL 协议的配置草稿，真正的执行仍在 main。URL 协议可选择对模板冒号后的完整载荷做 UTF-8 Base64 编码，以兼容 Cat Catch 的 `m3u8dl` 协议模式，默认保持明文。
- 外部工具当前有两处入口：资源卡可直接转发原始资源；工具区执行面板也可把当前 HLS / MPD / 直接资源上下文发送给已启用工具，但暂不扩展成新的“结果出口”模式。
- Cookie、密码、捕获规则和外部工具设置共享应用语言。语言变化就地更新操作、反馈、读屏名称、数量和 Cookie 过期时间。捕获规则按内置规则 ID 选择显示名称，保存仍使用原规则。用户填写的名称、规则表达式、URL、命令模板和凭据使用原值。加载效果独立于语言，保留未保存的规则和工具草稿。
- 密码查看在 renderer 服务适配层将旧系统身份验证取消消息转换为 `cancelled`，界面按状态处理。测试用隔离桥接夹具覆盖 Cookie 详情与删除、密码取消与查看、捕获规则校验与保存、外部工具草稿和保存。机器身份验证对话框和系统 URL/命令执行需用目标平台单独验收。
- HLS manifest 解析后，可以把“下载计划”送到工具区。
- 捕获侧栏可一次将一份或多份 MPD 加入 DASH 播放清单。每行可以直接保存，默认使用最高码率的视频轨和音轨。展开行可为该清单改选轨道，查看对应分片；含视频的清单也可选择不附加独立音轨。main 下载所选轨道的初始化段和媒体分片，再由 FFmpeg 合并。
- DASH 计划下载已由 main 侧 `DashTaskExecutor` 统一执行：分片和 SegmentBase SIDX index range 只能通过当前 tab 捕获的 opaque resource authority 取回；带有限当前窗口的 dynamic snapshot、单文件 SegmentBase、有限 timeline、SegmentList range 和合成 SIDX expansion 可进入同一输出 adapter。`processing/dash-live-task.ts` 提供 main-owned 的注入式 dynamic snapshot refresh/dedupe 生命周期，`processing/dash-live-adapter.ts` 在 main 侧以 8 MiB 上限读取 MPD、拒绝 DTD/ENTITY 并转换为纯 AST/计划；`processing/dash-task.ts#appendDashRepresentationSegments` 只追加新 Representation 分片，`dash-live-session-owner.ts` 持有 session、task snapshot 和 tab/view/退出清理。DASH live start/stop/discard 已通过独立 IPC/preload bridge 暴露，但当前没有 renderer UI，且持续输出仍需真实 MPD/ffprobe 证据。DASH live 的 MPD URL 必须与被兑换的 captured resource URL 完全一致，否则在首次请求前拒绝，不允许退回无 authority 的 browser-session fetch。DRM、parser unsupported reason、空 dynamic window、非法 byte range 和未支持的多 Period 计划会在网络请求或保存对话框前拒绝。
- DASH 静态下载及直播追加在整条轨道的分片均为 HTTP(S)、都有明确字节范围时，按清单顺序计算各片在轨道文件内的位置。校验响应范围、长度和实际写入量，直接定位写入，省去单独保存各分片再回读的步骤。失败时删除本次静态临时文件或将直播轨道截回追加前的长度。范围不足时仍顺序拼接暂存分片。音视频轨道与最终合并产物仍需本地空间。
- DASH 静态计划的 `DashTaskExecutor` 输出由 `publishStagedOutput` 写入 main-only owner-scoped lease，轨道下载和 ffmpeg 合并成功后才 claim 并发布到用户目标；失败或取消会释放 lease，不覆盖已有目标文件。该路径保留 renderer 原有最终 `outputPath` 响应，DASH live recorder 的工作目录和 stop/export 仍由 live session owner 单独管理。
- 工具区通过现有 `embedded-browser:dash-task` 接收计划下载的计数和阶段。主进程按标签与任务 ID 发布进度，两条轨道都解析完后才给出总数，每个初始化段或媒体段写盘成功后计入完成数。界面收到输出响应并完成本地保存或资料库交付后显示成功。
- DASH live 停止后的冻结轨道合并也经过同一 `publishStagedOutput` lease，只有 ffmpeg 成功并完成 claim 后才结束 live session、删除 recorder workdir；轮询期间的 active recorder workdir 由 live session owner 单独管理并按 tab/view/退出生命周期清理。固定 Cat Catch 不持久化 active recorder，因此跨页面/跨进程续录不是当前 owner 的 parity 职责。
- 已捕获资源转码也通过 `publishStagedOutput` 先写 lease，再发布到用户目标；输出格式、保存对话框和 renderer 最终 `outputPath` 契约保持不变。转码执行现在由 `runRegisteredEmbeddedBrowserTransfer` 按 tab 登记，关闭 tab、view 销毁或 renderer 崩溃会通过共享 `AbortSignal` 终止 ffmpeg 并清理 partial output；它仍不自动进入 UploadManager handoff。
- MSE 手动音视频合并也通过 `publishStagedOutput` 保护最终用户目标，并与转码一样登记到 tab-scoped processing task；MSE 自动完成/周期保存仍写入 embedded-browser download staging root 并发布 download/import 事件，两者交付语义保持分离。
- 普通资源视图在捕获按钮下方常驻批量工具栏，列表单独滚动。全选、反选针对当前筛选结果的所有分页及折叠分组，依赖勾选项的操作随选择启用。「复制」按行复制所选资源的网址。详情中的「保存」只保存当前一条，即使它未勾选。工具栏「保存」使用打开弹窗时勾选的整批资源。两个入口都在发起操作的窗口弹出「保存资源」，并沿用打开时的清晰度和音轨。弹窗沿用视频处理页的保存位置控件，显示上次确认的目标。「保存位置」独占首行，下方排列「本地／资料库」和路径，窄窗下路径可另起一行。选择本地时可更换目录。选择资料库时，在路径下方通过独立的「存储桶」下拉框选桶，目录选择器只选择目录。目标按账号、后端和资料库分别记忆。确认后，这一批勾选的资源共用目标，各自保存。取消弹窗会丢弃本次更改。对于网络 MPD，两个「保存」入口都保存原始清单文件。要输出音视频文件，可点该行的「处理」进入 DASH 工具页选择轨道。
- 行内「处理」直接将当前这一条送入对应工具，与工具栏的勾选范围独立。工具栏「处理已选」按整批勾选内容打开同一工具。勾选一份或多份 M3U8 后，侧栏按列表顺序解析清单，连同各自选定的清晰度和音轨一起送入 HLS 页。个别清单读取失败时显示失败数量和文件名，成功项照常进入工作区。HLS 工具按来源标签和资源 ID 保留独立任务，播放清单各行订阅自己的进度。展开行只影响下方详情，收起和切换不会打断其他下载或封装。单选或多选 MPD 打开 DASH 列表。每行独立显示进度，点击保存时固定目录和存储桶，并发保存到同一本机目录时，同名输出自动添加序号。一条或多条音视频进入音视频处理列表。不同类型混选时，工具栏给出原因，仍可批量保存。
- 浏览器顶栏下载列表按任务 ID 显示保存进度。直接文件显示字节数，HLS 显示已完成分片数和封装阶段。可重试的 HLS 任务按原目标补下失败分片。资料库目标可使用下述流式入库，也可在成品暂存后上传。取得文件节点回执后才显示「已存入资料库」。明确失败且保留了暂存成品时可以重试。
- 对网络捕获的 HLS 点播清单，资源卡、批量「保存」和工作台均生成可播放的 MP4。本机批量保存遇到同名文件时自动在文件名后加序号。主进程用根清单的捕获 ID 重新读取清单，默认按分辨率的像素数选择变体，分辨率相同或各变体均未声明分辨率时取最高码率，并按该变体声明的音轨组选取 DEFAULT、AUTOSELECT 或第一条音轨。无 URI 的音轨随视频传输。显式选择的子清单必须属于实际返回的主清单，跨 URL 请求不会继承父清单的凭证。
- 展开后的保存、复制及验证操作在详情底部直接显示，按侧栏宽度换行。HTTP HLS 的「另存原始清单」通过系统保存框保存原始响应字节。「复制 curl」及已启用的外部工具与「保存」同排。媒体清单含 AES-128 加密分片时，最后一个按钮为「验证 key」，结果显示在按钮下方。
- HLS 点播开始时保存资料库、文件夹和暂存目录。切换工具再回来补片仍然使用原任务的目标。主进程清理失败任务时按标签页和请求 ID 通知原窗口释放暂存目录。文件进入上传队列后，由上传中心处理后续导入重试。
- 标签页所属工作区通过只读 IPC `embedded-browser:resource:inspect-hls-selection` 查询当前所选媒体清单的直播状态。主清单可以同时列出点播或直播变体，只有所选媒体清单的结束标志决定保存或录制入口。复用音视频的直播可直接录制。独立音轨直播默认同时录制所选视频和同组音频，一次停止生成有声 MP4；也可显式选「仅录视频」或「仅录音频」。双轨会在传输前检测 FFmpeg、FFprobe，在停止时一起刷新并冻结两条清单。导出前核对分片连续性、媒体包的实际起止和可用的节目时钟，保留编码引入的轻微起始偏移。无法确认时间对齐时提示取消或分轨录制。
- 点播保存和录制在传输分片前检测 FFmpeg。点播分片先在当前任务的工作目录里完整落盘，再将本地清单封装进暂存文件，成功发布到最终目标后才报告完成。单轨和双轨都能在当前标签页内保留网络失败的分片编号，重试时复用已有分片。批量保存的任务可从浏览器下载列表重试。关闭标签页或退出应用会清理会话。
- blob / 页内内存 manifest：走 Electron main 本地 downloader，先生成 local workdir 和 rewritten local playlist，再交给 `ffmpeg`；wrapper 只有在进程零退出且目标文件存在、为普通文件并且非空时才报告成功。自动化在本机存在 ffmpeg/ffprobe 时生成极小 clear/AES-128 AAC HLS，以及 AES-128 加密 fMP4/H264 视频与独立 AES-128/AAC 音轨，验证单轨输出和双轨合并均得到带预期流、正时长的 MP4；二进制缺失的平台明确 skip 该 integration。
- master variant 列表按固定 hls.js 1.6.16 的 `parseMasterPlaylist -> MANIFEST_PARSED data.levels` 生成：`EXT-X-I-FRAME-STREAM-INF` 不进入可选普通 level；只要存在至少一个全部 codec 可识别的普通 level，就剔除混入未知 codec 的 level；没有普通 level 的 master 直接拒绝。若所有普通 level 都只含未知 codec，pure parser 会保留它们交给 ffmpeg 边界尝试，而不把 renderer 的 MediaSource 支持结果当作 main 执行权限。
- 同一 level identity（`PATHWAY-ID / BANDWIDTH / RESOLUTION / FRAME-RATE / CODECS / VIDEO-RANGE / HDCP-LEVEL`）和同一解析后 URI 被重复声明时，pure parser 只保留一个 variant；即使重复 URI 被其他 URI 隔开，也会按首次出现顺序去重合并全部 AUDIO/SUBTITLES group。兼容单值字段继续指向首组，plan 同时携带完整 group 数组；工具区的音轨/字幕过滤、当前组展示和候选高亮都消费完整集合。固定 hls.js 的 `MANIFEST_LOADED` 会保留跨 URI 声明并为无显式 pathway 的项生成 synthetic pathway，但 Cat Catch 实际生成选择项所消费的 `MANIFEST_PARSED` 只暴露首 URI；显式相同 `PATHWAY-ID` 时还会把后续 URI 的 group 挂到首 URI。OmniFlow 为避免数据损失，保留每个 identity/URI 为独立可选项，不赋予它们 fallback 顺序或 failover 语义。
- master rendition 列表对应 Cat Catch `MANIFEST_PARSED` 的 `audioTracks + subtitleTracks`，只接受大小写精确的 `TYPE=AUDIO` / `TYPE=SUBTITLES`。CLOSED-CAPTIONS、未知、缺失或小写 TYPE 不进入工具区选择，也不能借 captured master 获得 child authority；合法无 URI 音轨保留空 URL，缺失 NAME 回退 LANGUAGE，缺失 DEFAULT/AUTOSELECT/FORCED 归一为 `false`，与固定 `parseMasterPlaylistMedia` 输出一致。
- master `EXT-X-SESSION-KEY` 不作为下载 key 传播给 variant/rendition 或 child fragment。固定 Cat Catch 只用默认 `emeEnabled=false` 创建 hls.js，且下载页的 `MANIFEST_PARSED` / `LEVEL_LOADED -> parseTs` 不读取 `sessionKeys`；因此 pure parser 只执行该标签 quoted/hex attribute 的有序变量替换，以保留上游 master parsing error，随后明确丢弃 session key。child 只有自身声明 `EXT-X-KEY` 才进入 fragment key state。
- `EXT-X-KEY` 按 Cat Catch 固定的 full EME hls.js build 处理：full-segment `AES-128/AES-256/AES-256-CTR`、identity `SAMPLE-AES` 及 FairPlay/Widevine/PlayReady/ClearKey 的样本级方法进入 key state；不支持或大小写无效的方法不覆盖前值，`METHOD=NONE` 清空全部格式。不同 KEYFORMAT 作为同组备选并继承，identity 优先、单个非 identity 可直接形成 decryptdata，多个非 identity 未选择 key system 时只保留 encrypted 状态；显式 IV 按固定 `AttrList.hexadecimalInteger` 转为字节，保留其奇数位左补零和无效 `parseInt` 写入 `Uint8Array` 后归零的经验行为，再序列化为小写十六进制 DTO；缺省或空 IV 的 full-segment key 按 media sequence（MAP 为 0）派生并把 effective KEYFORMAT 归一为 identity。
- HLS manifest 解析的 main-owned inspection、静态双轨本地计划的 master/child playlist，以及 live recorder 的首次 manifest 请求，在普通 HTTP 响应失败时会按 Cat Catch 经验分支仅再请求一次同 URL，并设置 `cache: force-cache`；该回退继续使用 opaque resource authority 恢复 main-owned headers，不接受 renderer 自定义凭据。无响应的网络异常、MPD、分片和后续直播轮询都不会触发这一分支。
- LL-HLS 的 `EXT-X-PART` / `PART-INF` 不独立进入 Cat Catch 等价下载分片列表：固定版 hls.js 把 PART 保存在 `LevelDetails.partList`，Cat Catch `parseTs` 只复制 `LevelDetails.fragments`，所以兼容 DTO 的 `partCount` 仍为 `0`。但 parser 会先把每个 PART duration 累加到当前 fragment：常规顺序下随后完整 `EXTINF` 会覆盖该值；若 URI 在 EXTINF 前出现，累加值成为实际 fragment duration；若 PART duration 非有限，紧随 URI 不会物化，直到下一条有效 EXTINF 恢复。pure parser 必须保留这层 duration/URL/sequence 影响，同时不能把 PART URL 当下载分片。
- 正数 `EXT-X-SKIP:SKIPPED-SEGMENTS` 不进入下载计划。固定版 hls.js 会先把 skipped 项表示成 `null` fragment，再向外触发 `LEVEL_LOADED`；Cat Catch 的外部 listener 在内部 delta merge 之前执行，`parseTs` 直接读取 `fragment.url`，因此该路径本身不能形成有效下载列表。同步 facade 抛稳定错误，避免当前手写 parser 忽略 SKIP 后从错误 media sequence 下载；非法或 `0` skip 仍保留显式分片，重复正数 SKIP 的结构错误优先。若未来支持 delta，必须以有前序 snapshot 的完整 merge fixture 单独迁移，不能把 sequence 偏移当成 merge。
- HLS `BYTERANGE` 必须保留固定 hls.js 的不同前序关系：媒体分片省略 offset 时使用紧邻前一个 fragment 的 range end，即使 URI 已切换；MAP 自身 BYTERANGE 省略 offset 时从 `0` 开始，不接收 previous fragment。另有一个下载相关例外：尚无正时长 `EXTINF` 且 MAP 自身没有非空 BYTERANGE 时，紧邻并位于 `EXT-X-MAP` 前的独立 BYTERANGE 会同时绑定 init segment 和下一 media fragment；该独立 range 省略 offset 时同样继承 previous fragment end。正时长 `EXTINF` 后出现的 MAP 不接收该 media range。显式 length/offset 按固定 `parseInt` 接受合法整数前缀；非正 length、NaN 或负 offset 会在计划创建前稳定拒绝，不能退化成无 `Range` 的整资源下载。不能把这些关系统一成按资源 URL 累计器。
- 缺失、空或纯空白 `URI` 的 `EXT-X-MAP` 不得进入下载计划，也不得继续沿用上一张 MAP。固定 hls.js 对前两者创建 `url=""` 的新 init segment，纯空白 URI 则解析成 playlist URL；Cat Catch 随后会把扩展页面或 manifest 内容当初始化字节。同步 parser 把这些不可执行终态收敛为稳定错误，main downloader 不接触对应错误 URL。
- HLS segment URI 经 `EXT-X-DEFINE` 变量替换后为空时不得被静默丢弃。固定 hls.js 会保留位于中间的 `url=""` fragment，并让它占用 duration、sequence 和 key/MAP context；Cat Catch 随后把空 URL 交给下载器。pure parser 接受稳定拒绝差异并在计划形成前报错，避免遗漏分片后把所有后续 sequence 与隐式 IV 前移。
- HLS URL 在 plan 中保存最终可请求的 WHATWG canonical URL，而不是机械保留固定 hls.js `url-toolkit` 的中间字符串。Cat Catch 的 raw URL 可包含空格、编码 `..`、反斜杠或越过 origin root 的 parent traversal，但后续浏览器 `fetch` 会再次 canonicalize；OmniFlow 提前得到同一有效网络目标，使 main 能以精确 URL 命中当前 tab 已捕获资源并恢复 Cookie/Authorization。raw 字符串不同是明确的平台差异，网络目标和 authority 边界必须有 fixture/integration 保护。
- full-segment `AES-128/AES-256/AES-256-CTR` key 没有显式 `IV` 时，固定 hls.js 会为每个 media fragment 使用原始 media sequence 的 16-byte big-endian IV，而 `EXT-X-MAP` init segment 使用 sequence zero；MAP 捕获其声明时的 key context，不能被随后 media segment 的 key 覆盖。pure parser 会把两类有效 IV 和独立 key 固化到 DTO。AES-128 media 与普通加密 MAP 继续在 rewritten playlist 中按 `MAP key -> EXT-X-MAP -> media key -> EXTINF` 的播放顺序交给 ffmpeg。CBC 加密 MAP 带 BYTERANGE 时是窄例外：固定 hls.js 按未加密 length 向 16-byte block 补齐请求，非零 offset 还向前取一个 ciphertext block 并用它重置 IV；本地 task 对 AES-128/AES-256 执行同一 range/IV 语义、写出精确明文长度的 clear MAP，并移除已消费的 MAP key state。`1..15` 的非零 offset 无法提供完整前块，稳定拒绝而不夹成 offset zero。ffmpeg HLS demuxer 不识别 AES-256 METHOD，因此其余 AES-256 CBC/CTR 的 32-byte key、16-byte IV、加密 MAP 和 media bytes 也在本地工作目录阶段按固定 hls.js Web Crypto 模式解密。真实 ffmpeg/ffprobe 门禁覆盖 AES-128 的显式/隐式 IV、AES-256 CBC/CTR AAC，以及 AES-128 加密 fMP4/H264 视频与独立 AES-128/AAC 音轨双轨合并。
- 固定版 hls.js 在 media playlist 没有完整 fragment 时发出 `levelEmptyError / No Segments found in Playlist`，Cat Catch 因而不会进入 `LEVEL_LOADED -> parseTs`。同步 parser 对空 playlist 和仅含 PART 的 snapshot 抛同一错误，不再生成一个看似可执行的空下载计划；含 variant 的 master playlist 不受此限制。
- 固定 `M3U8Parser.isMediaPlaylist` 只要发现 `EXTINF` 或 `EXT-X-TARGETDURATION` 就选择 media parser；此后混入的 `EXT-X-STREAM-INF` / `EXT-X-MEDIA` 只走 level fallback，不能生成 variant/rendition 或吞掉下一条媒体 URI。pure parser 同样在模式判定后隔离 master-only 分支，Cat Catch `parseTs` 实际会消费的零时长 URI 仍保留 sequence、MAP、key 和 implicit IV。
- 同一模式选择的反向边界也必须保留：未命中 media syntax 的 master 只解析 `DEFINE`、`SESSION-KEY`、`STREAM-INF`、`MEDIA` 及其 variant URI；混入的 `KEY/MAP/BYTERANGE` 等 media-only 标签和未绑定 variant 的游离 URI 不能进入 fragment、key、MAP 或 range 状态。没有普通 level 的 master 继续报 `no levels found in manifest`，不能把游离 URI 降级为零时长下载项。
- 固定版 hls.js 也会在 media playlist 缺少 `#EXTM3U` 或 `TARGETDURATION`、重复 `TARGETDURATION` / `PLAYLIST-TYPE` / `VERSION` / `ENDLIST` / `SERVER-CONTROL` / 有效 `PART-INF`，以及在首个 fragment 后声明 `MEDIA-SEQUENCE` / `DISCONTINUITY-SEQUENCE` 时发出 `levelParsingError`，同样不会进入 `parseTs`。`PART-INF` 复刻其 truthy `partTarget` 经验边界：前值为 `0` 或非法值时，随后有效标签仍被接受。同步 parser 在计划创建前抛出相同 reason；同步 facade 没有复制 hls.js 的 evented loader 状态机，也不把仅用于播放 reload 的 SERVER-CONTROL 状态扩展进下载 DTO。
- 固定版 hls.js 的带值标签正则要求标签名后立即出现冒号。pure parser 对 `STREAM-INF/MEDIA-SEQUENCE/TARGETDURATION/PLAYLIST-TYPE/KEY/MAP/BYTERANGE/DISCONTINUITY-SEQUENCE/EXTINF` 保持同一分发边界；带相似前缀的未知扩展标签不能改变 variant、sequence、key、MAP 或 range。无值标签使用另一条未要求名称终止的上游正则：`DISCONTINUITY-FOO` 仍增加 cc，`ENDLIST-FOO` 仍结束 live；重复伪前缀的 singleton error 只记录正则实际命中的规范标签名。manifest 与 download plan 必须保留这层前缀行为。
- 固定 media-playlist slow regex 的带值分支还要求冒号后至少有一个字符。裸 `MAP:` / `BYTERANGE:` / `PLAYLIST-TYPE:` 只进入 fallback，不能清除既有 init/range/type；裸 `DEFINE:` 也不能创建名为 `undefined` 的变量。该字符可以只是 whitespace，因此 parser 必须保留行尾再决定分支：空格 payload 会进入 MAP/range/DEFINE/PART-INF/SERVER-CONTROL/PLAYLIST-TYPE 语义，不能被预先 `trim()` 成裸标签；属性值仍由各自 AttrList 规则归一化。由此产生的空 MAP 和非法 Range 继续执行既有稳定拒绝，避免 Cat Catch 原路径抓取扩展页/manifest init bytes 或构造不可执行 `Range`；其余变量替换和重复 singleton 错误顺序与固定上游一致。
- `MEDIA-SEQUENCE/TARGETDURATION/VERSION/DISCONTINUITY-SEQUENCE` 的固定整数分支只匹配冒号后可选普通空格及数字首 token；`+/-` 开头的值不会因 JavaScript `parseInt` 能解析就进入该分支，数字后的文本仍保留整数前缀语义。未命中整数分支的 `DISCONTINUITY-SEQUENCE` 会被固定无值正则的 `DISCONTINUITY` 前缀接住，所以 pure parser 分开维护 initial discontinuity sequence 与 current cc，合法后续 sequence 可以覆盖此前 fallback increment。
- `EXTINF` 使用固定 fast regex 的无符号 decimal-prefix 行为，不能用宽松 `Number/parseFloat` 代替。合法 `.5` 保留为半秒；signed、指数、十六进制或数字尾随文本的 remainder 会被固定 URI 分支回扫成额外分片，随后真实 URI 再形成零时长分片。超长纯十进制产生非有限 duration 后，URI 保持不物化且空 duration 不重置该状态，直到有效 duration 才恢复。Cat Catch `parseTs` 会下载实际物化项，因此 manifest 和 plan 必须同时保留其 URL、sequence、implicit IV 与总时长影响。
- HLS 清单切行必须与固定 fast parser 一致接受 `CR`、`LF` 和 `CRLF`。不能用只覆盖 `\r?\n` 的预处理提前拒绝纯 CR 清单；三种行边界进入相同 parser 和 plan owner。
- HLS 行首也不能统一 `trimStart()`：固定 fast regex 在 `#` 前紧邻 ASCII 空格时先命中 URI alternative，把整行标签文本作为零时长 fragment；只有 tab 等不会被该 alternative 消费的缩进才继续命中 tag。这个顺序会改变 media sequence、URL 和 AES implicit IV，且空格前缀的 `EXTM3U` 必须继续拒绝。
- master playlist 中一个 `EXT-X-STREAM-INF` 到其 URI 之间的 `#` 行属于固定 pending regex：后续 `STREAM-INF` 或 `DEFINE` 不能反向覆盖首 variant 或创建变量；`EXT-X-MEDIA` 仍由上游在首轮变量收集完成后的独立 media scan 投影，因此允许引用后置 `DEFINE`。逐行 port 必须显式保留这两个不同扫描边界。
- master AUDIO/SUBTITLES rendition 的 `DEFAULT/AUTOSELECT/FORCED` 直接复刻固定 `AttrList.bool`：仅精确大写 `YES` 为 true，`yes/YeS` 等非规范值保持 false，不能用不区分大小写的通用布尔 helper 改变音轨选择语义。
- 固定 `AttrList.parseAttrList` 只 trim attribute 名称，不 trim 未加引号的 value；pure parser 必须把原始 tag payload 交给同一正则边界。`METHOD=AES-128 ` / `METHOD=NONE ` 因此保持不受支持且不能错误替换或清除当前 key，`DEFAULT=YES ` / `AUTOSELECT= YES` 保持 false，带尾空格的 rendition `TYPE` 也不能被悄悄提升为有效 AUDIO/SUBTITLES。quoted value 的内部空格继续属于值本身。
- master variant 的 typed quality 字段直接复刻固定 `AttrList.decimalInteger/optionalFloat`：BANDWIDTH 与 AVERAGE-BANDWIDTH 用 radix 10 `parseInt` 并对超大正整数归一为 Infinity，FRAME-RATE 用 `parseFloat`；原始 RESOLUTION 与全部 `rawAttributes` 不做这层 typed 改写，工具区排序/标签和上游原始属性因此各有明确来源。
- HLS 工作区每次接收新清单时，「替换分片请求参数」输入框初始为空。留空、只输入空白或清空输入都会保留各媒体分片的原 URL 和已有签名。输入非空值后，工作区去除首尾空白并用该值替换分片的查询串。点播主轨、独立音轨和直播每轮清单快照共用此规则，密钥与初始化段（MAP）始终使用清单提供的 URL。静态主清单由主进程按所选清晰度和音轨建立本地计划。音视频双轨分别使用隔离的工作目录，共享任务取消，任一轨失败时先取消并等待另一轨。
- HLS 跨 main/preload/renderer 的 DTO 由 `embedded-browser/contracts/hls.ts` 唯一定义，纯 parser 与 plan projection 分别由 `cat-catch-port/hls/parser.ts` 和 `plan.ts` 持有。main、preload、renderer 与测试都直接 import target contract/port；旧 renderer model 已随 `hls-engine` 原子 cutover 删除。
- HLS 本地 key/map/segment 下载、playlist 重写和 local -> ffmpeg 阶段序列由 `embedded-browser/processing/hls-task.ts#HlsTaskExecutor` 持有，首次计划与失败分片 retry 共用同一 executor；直播 poll/cumulative plan 由同目录 `HlsLiveTask` 持有。controller 继续负责 authority、保存路径、session、IPC 响应和产品日志；它通过注入的 ffmpeg adapter 执行输出，不在 target core 中泄漏 Electron UI。旧顶层 downloader/recorder compatibility export 已随 `hls-engine` cutover 删除。
- HLS 分片下载器会在每个失败 attempt 上从同一 fragment 重新生成请求，因此 `BYTERANGE` 的 `Range` 在重试中保持不变。Cat Catch 使用递增延迟重试，OmniFlow 当前使用有界立即重排队；取消会原子切换 aborted 终态、清空待重试队列并中止正在执行的 retry，取消后不得进入 processor、completed 或有序写出。
- HLS/DASH 平台写盘通过 `TransferEngine` 的异步 buffer sink 进入同一个 worker 终态：sink 未完成时该 worker 不领取下一分片，成功字节不再留在 ordered buffer；sink failure 单独上报并进入 failed 终态，不消耗自动网络 retry。HLS 按独立 segment 直接写盘并清理失败 partial；DASH 按独立 part 写盘后以固定 1 MiB 缓冲顺序拼接，live append 在拼接失败或取消时回滚原文件长度。这样 pending write 数最多等于 thread，首片慢或乱序完成不会再让 Promise/closure 持有全部后续分片。
- HLS parser 已按固定 hls.js 1.6.16 支持 `EXT-X-DEFINE` 的 `NAME/VALUE`、playlist URL `QUERYPARAM`、master 到 media 的显式 `IMPORT`，并在 URI line、quoted-string 与 hexadecimal attribute 中做单次替换；重复定义、缺失 query/import/reference 只保留并抛出第一条等价 parsing error。工具区显式解析 master child 时会传递 master variable list；live recorder 在首次 child 请求前通过原始 opaque resource id 从 main-owned captured master 校验 selected child 归属，并缓存变量列表供后续轮询，media parser 仍只消费显式 `IMPORT`。parent resolver 与 manifest/segment 请求共用 recorder AbortSignal；live-start IPC 不接受 renderer headers、pageUrl 或变量值，无法兑换 source authority 时直接拒绝。
- 如果用户在工具区填写了手动 AES-128 key，也会切到本地 downloader 主链，由 Electron main 写本地 key 文件后重写 playlist。生产解密只由随后同一个可取消 ffmpeg 进程负责，不再叠加一轮 JavaScript decrypt；条件式真实二进制测试已生成 AES-128 encrypted HLS，并经本地 downloader、生产 wrapper 和 ffprobe 验证为 MP4/AAC/正时长输出。
- ffmpeg 对 HLS manifest 的 protocol whitelist 与 `allowed_extensions=ALL` 是 input-scoped 选项；双轨合并必须在 video/audio 两个 `-i` 前分别声明，不能假设第一轨策略会传播到第二轨。参数合同和真实加密双轨输出测试共同保护该边界。
- `processing/task-registry.ts#ProcessingTaskRegistry` 是 main-side 活动任务登记与退出等待 owner；`processing/ffmpeg-executor.ts#FfmpegTaskExecutor` 通过它登记每个 ffmpeg 进程，外部命令、native `will-download` session、普通直接/捕获资源流式下载、手动 local-save/MSE resource export、自动/周期/工具触发的 MSE output，以及 HLS/DASH session owner 的 active task 都在真实终态前保持登记。HLS/DASH 分片统一由 `cat-catch-port/processing/transfer-engine.ts#TransferEngine` 接受单一外部 `AbortSignal`、执行并发/Range/retry/队列取消和有序输出；旧 `embeddedBrowserFragmentDownloader` 已删除。HLS manifest/track、HLS 计划下载、DASH local-file merge、MSE merge、captured-resource transcode 和 media-tool operation 均通过共享 executor 执行，统一处理 `-progress` 输出、AbortSignal、跨平台 process-tree 终止、失败 partial output 清理及零退出后的非空文件校验；普通直接/捕获、手动 local-save/MSE resource export、HLS/MPD 直拉、HLS 计划下载和 DASH 静态计划由 `StreamingTransfer`、`publishEmbeddedBrowserExtractedResource`、共享 manifest runner、`HlsTaskExecutor` 或 `DashTaskExecutor` 写入 owner-scoped `StagedOutputLeaseStore`，通过 `publishStagedOutput` 在处理完成后一次性发布到用户目标，MSE 自动 output 由 `stageMseDownloadResource` 写入 download staging 并在事件交付失败时清理，native 下载通过 `NativeDownloadSession` 负责 staging、进度、取消和终态清理。完成事件同时写入 main-side `DownloadHandoffStore`，renderer 通过只读 replay IPC 在 listener 重挂载或 app 重启后重新取得仍存在的 staging 文件，成功交付/主动丢弃后确认移除 journal 条目；浏览器初始化时会按 24 小时 TTL 清理 download staging root 中上次运行遗留的文件。controller `dispose()` 会先取消并等待 registry 中的 tab-scoped output，再释放 capture/MSE/session owner；应用退出时 `main.ts` 随后调用 registry `dispose()` 收口剩余全局任务。隔离真实 Electron smoke 已证明 native `DownloadItem`、普通 streaming output、file-backed MSE output、MSE 双轨 merge、HLS/DASH 静态协议传输和一条 production FFmpeg staged output 的按 tab 用户取消：每个 filter 只命中目标 task；FFmpeg signal 传播到真实进程并等待 process tree，MSE merge 在两个 HTTP 轨道都开始传输后中断，HLS/DASH 在传输中止后跳过 merge，最终 target、partial、lease、workdir/part 与 registry 均清理。调用点审计还确认 manifest 单/双轨、HLS 本地轨、DASH 单/双轨、HLS/DASH live stop/export、MSE merge/transcode 都从 tab-scoped owner 取得并透传同一 signal；wrapper 定向 contract 与共享 executor 真实宿主证据共同闭合 FFmpeg 生命周期，不再按每个薄 wrapper 复制 smoke。media-tool 没有用户取消入口，但 executor 的 `kind=ffmpeg` 登记仍保证应用退出收口，它不属于 Cat Catch parity。UploadManager handoff/delivery terminal 的真实资料库确认和完整应用级 crash recovery 仍是 output-integration 的开放边界；系统保存对话框中的“取消”是独立交互验收，不由 task registry 证据替代。active HLS/DASH 录制跨进程续跑不是固定上游能力，未来若产品需要只能作为独立增强设计。

宿主取消证据补充：`ProcessingTaskRegistry.run` 现在持有普通 AbortSignal output 的共享 registration/settled/release 生命周期，controller 不再内置重复 helper。同一隔离 Electron smoke 通过慢速 HTTP、`StreamingTransfer` 与 `publishStagedOutput` 在取消前实际写出 65,536 bytes，随后按 tab 只取消一个 streaming task，并确认目标文件、流式 partial、磁盘/内存 lease 和 registry 全部清理；file-backed MSE 在 256 MiB source 的 partial copy 阶段中断且不发 completion；HLS/DASH 又分别通过 production session owner 和 task executor 在慢速分片传输 65,536 bytes 后取消，确认 AbortError、merge 未调用以及 target、lease、workdir、DASH part 和 registry 清理；真实 FFmpeg 在写出 32 bytes partial 后取消 outer task，确认 process tree 收口；production MSE 双轨 merge 则用两个真实 fragmented MP4 慢速输入，在视频 `30,720` bytes、音频 `512` bytes 后取消并清理 staged output；native `DownloadItem` 取消证据也保持通过。FFmpeg 不可发现时相关 smoke 明确报告 `supported=false`。因此上段开放边界现在特指系统保存框、资料库、完整登录态应用与 Windows，不包含已经覆盖的 native、普通 streaming、file-backed MSE、MSE merge、HLS/DASH 静态传输、共享 FFmpeg staged output 或已审计的薄 wrapper。

- 直播任务由来源标签页持有。切换工具后，回到原清单仍能停止并交付至录制开始时选定的目录。停止时若缺片，仅补尚未写入的分片；补片或封装失败保留冻结数据，重试成功后才发布最终文件。用户取消、来源页面导航/关闭、视图销毁或应用退出会取消并清理源录制会话。
- 工具区也可直接发起 HLS key 验证；候选会合并 manifest key URL、当前 tab 已捕获 key 资源和工具区手动输入 key。
- 工作区检查主清单时，主进程用当前资源的读取权限解析选中的媒体清单及关联音轨，一次返回时长、直播状态和分片显示数据。分片行只含序号、媒体序列号、时长和展示名，轨道用不透明标识关联下载事件。直接媒体清单从已有计划生成同样的列表。
- 点播任务的分片状态按主轨、独立音轨的执行顺序压缩，快照同时保存各轨的起始索引、媒体序列号和片数。工作区按当前清单和下载范围匹配，切换清晰度、音轨或重开工具后，只有匹配的行会显示逐片结果。用户可从表内重试单片或全部失败片。单行操作按当前轨道和源分片索引映射到原任务，批量操作覆盖原任务中仍然失败的分片。两者都复用同一工作目录和输出目标，成功的分片保留到整份清单补齐后再封装。
- staged output 发布到已有目标时先尝试同文件系统原子 `rename`；Windows 或其他不允许覆盖的场景使用同目录临时备份，替换失败会恢复旧目标，跨设备复制路径复用同一回滚逻辑，避免交付失败造成用户已有文件丢失。
- 当前 `master playlist + 手动 key` 已要求先明确选择具体 variant，再回到现有本地主链。
- main 侧会给每次 HLS 执行阶段事件分配单调 `revision`，先写入有界安全投影再回推 renderer；工具区先订阅实时事件，再通过只读 IPC 获取当前 tab 的 snapshot，只接受当前 manifest、variant 或 rendition 且 revision 更新的投影。snapshot 是 main 任务真相的恢复视图，不是 renderer 的第二份任务 owner。
- MSE 深度捕捉当前已补第一版增量写盘：`cat-catch-port/mse/runtime.ts` 在 `appendBuffer` 累积超过阈值后由 `capture/adapters/mse-page.ts` 通过 tokenized probe relay 把 chunk flush 给 main，`processing/mse-spool.ts#MseSpoolStore` 以 per-track queue、单轨/总量预算和 TTL 落到 temp spool file；后续 `save / merge / transcode` 以及 MSE 下载动作优先逐轨读取 file-backed 资源，而不是再次整段 base64 提取。自动下载会在 main 侧优先合并音视频，使用 tab-scoped `mse-download` task 和共享 AbortSignal，随后通过 `processing/mse-download-output.ts#stageMseDownloadResource` 写入现有 embedded-browser download staging root；写入、取消或完成事件交付失败时清理 owned file，成功后发布完成事件并登记到 `processing/download-handoff-store.ts#DownloadHandoffStore`。暂存文件随后进入第 5.3 节的下载列表，由用户决定存入资料库或另存到本机。页面导航、view/process 销毁、tab close 和 controller dispose 会清理 spool。浏览器初始化还会回收超过 24 小时的 download staging 遗留文件。条件式真实 fragmented-MP4 双轨 ffmpeg/ffprobe fixture 已验证 output merge，失败会清理 partial output，零退出也要求非空文件，flush 与最终 drain 也统一了初始化头裁剪；显式大媒体 smoke 已通过同一 production merge/transcode owner 验证大于 128 MiB 的合并与大于 192 MiB 的解码输入。捕捉暂存的进程退出回收与入库验证见第 5.7 节。其他输出链的完整重启恢复、固定上游 parity 与外部网站播放器仍需分别验证。

当前恢复边界补充：`DownloadHandoffStore.ensureReady()` 会在 renderer 第一次 replay 前剔除过期、缺失或越界 journal 记录并持久化结果；`StagedOutputLeaseStore.ensureReady()` 由 session 初始化主动触发，正常退出再由 controller `dispose()` 释放进程内 lease。两类软件启动/退出恢复已经接线，隔离 Electron 中的 renderer crash/replacement smoke 也已通过；完整登录态应用与跨平台宿主仍需验证。Lease path 和 claim token 只在 main 内用于原子发布；renderer 继续只消费最终路径或 download handoff，不新增 lease IPC。

真实宿主证据补充：`npm run cat-catch:smoke-host` 在隔离 macOS Electron 30.5.1 进程中先让真实 embedded `WebContentsView` 页面发起带 partition session Cookie 与 Authorization 的 loopback 媒体请求，production capture runtime 捕捉真实 session `webRequest`，renderer 只投影 `hasCookie/hasAuthorization` 而不含 header 值，main 再通过 opaque resource ID 兑换两项凭据并重放相同 46 bytes；随后启动慢速 64 MiB native `DownloadItem`，通过 production task registry 按 tab 取消并验证单任务命中、`cancelled` 终态、partial staging 删除和登记释放，再完成正常 native download、main handoff 持久化、renderer 强制终止、replacement renderer replay、生产文件 IPC 保存和 staging/journal 终态清理。`npm run cat-catch:smoke-large-host` 以流式生成的 64 MiB 确定性正常响应重复同一链，服务端不构造完整 fixture Buffer，staging 与最终输出都以文件大小和流式 SHA-256 验证。`npm run cat-catch:smoke-save-dialog` 还在 macOS 真实系统保存框中先取消、再确认隔离临时目标，随后继续走 production `fs:save-staged-download-file`，验证同字节输出、staging 与 journal 清理。三条命令验证 production boundary 的真实 Electron 页面捕捉、Cookie/Authorization authority、native registry 用户取消、crash/replay、bounded 大文件交付和 macOS 系统保存框，但不加载外部网站真实登录流程或完整 OmniFlow 登录态窗口，也不操作资料库或执行更长墙钟。

真实页面 probe 证据补充：同一 `cat-catch:smoke-host` 和 64 MiB 档通过 production document-start/current-document 注入入口，在真实 Chromium `WebContentsView` 中锁定 Deep `fetch`、inline script、`TextDecoder` 三条经验分支，以及真实 `MediaSource -> H.264 SourceBuffer -> appendBuffer` 的 4 bytes MSE 捕捉；document token 路由后的 main 投影分别保持 media/manifest/MSE kind。这里关闭的是隔离真实浏览器引擎中的 probe 安装和基础页面行为证据；文档其余位置的“真实页面”缺口现在特指外部网站、真实播放器状态与完整登录流程，不能用 loopback fixture 冒充。

Cat Catch 下载 fallback 平台边界：固定上游 `js/polyfill.js` 在缺失 `chrome.downloads` 时只执行无法监听终态、另存为或失败的 anchor click；`background.js` 的 error fallback 只针对右键 image-save，并打开带 referer 的隐藏 `downloader.html`，依赖扩展 tab/session/auto-close。Electron 不复制这套隐藏窗口状态机：native `DownloadItem` 由 main-owned `NativeDownloadSession` 收口，受保护资源的重试由当前 tab opaque authority 与 embedded session 执行，native failure 保留明确终态而不自动双写。该项按 capability map 的 `platform-substitute` 关闭，不再列为 output-integration 开放边界。

协议资源预算证据补充：`npm run cat-catch:smoke-protocol-multi-gib` 复用 HLS/DASH production task，让两条链分别处理 `256 x 4 MiB`，总计 2 GiB；macOS 运行 `19/19` 通过，整个 Vitest 进程峰值 RSS 为 `225,099,776` bytes、无 swap，临时目录全部清理。该证据只关闭多 GiB 协议分片写盘预算，不替代真实媒体有效性、ffmpeg 解码/合并、完整宿主或长墙钟。

FFmpeg 资源预算证据补充：`npm run cat-catch:smoke-ffmpeg-large` 通过 `mergeEmbeddedBrowserResourceTracks` 合并大于 128 MiB 的 H.264/AAC，并通过 `transcodeEmbeddedBrowserResource` 把大于 192 MiB 的 PCM 解码、编码为 MP3；FFprobe 验证流、时长和输出。macOS 测试耗时 5.78 秒，整次命令峰值 RSS 为 `125,829,120` bytes、无 swap，临时目录全部清理。该证据关闭本地 production merge/transcode 的大媒体预算，不替代真实网站、完整登录态或跨平台宿主。

直播连续性证据补充：HLS/DASH live 各自通过 32 个重叠 manifest/snapshot 窗口验证累计去重、单调交付和停止后的 timer 清理；HLS 还验证了真实本地 downloader 生成的 34 个唯一分片、规范化 playlist 和首尾字节。`npm run cat-catch:smoke-live-wall-clock` 另以真实 timer 同时运行 production `HlsLiveTask` 与 `DashLiveTask + appendDashRepresentationSegments`；2026-08-30 的 5 分钟 macOS 正式档得到 HLS 201 个唯一分片、DASH 301 个唯一分片，stop 后无续轮询，输出和 part 清理正确，整进程峰值 RSS `138,690,560` bytes、无 swap。该结果关闭 bounded 5 分钟 production live 墙钟证据，不替代真实网站、完整应用、跨平台或更长夜间运行。应用进程重启后继续 active 录制不属于固定 Cat Catch parity；未来若引入 durable recorder，需要独立定义持久化、凭据、workdir、幂等和清理边界。

公开网络媒体证据补充：`npm run cat-catch:smoke-real-media` 同时覆盖公开 HLS 与 DASH。HLS 使用 Mux 测试流，production parser/plan 从 master 选择最低码率 `320x184` variant，下载前 3 个真实 TS、重写本地 playlist，再由 production FFmpeg 输出 `864,407` bytes、`30.000181s` 的 H.264/AAC MP4。DASH 使用 Akamai 静态 MPD，production XML adapter/parser 选择最低码率 `320x180` H.264 视频与 `64k` AAC 音频，下载每轨 init 和前 3 个真实媒体分片，再由 production task/merge 输出 `411,257` bytes、`12.032s` 的 H.264/AAC MP4。2026-08-30 的 macOS 运行中 11 个媒体 URL 均只请求一次，FFprobe 和临时目录清理通过，整进程峰值 RSS `139,296,768` bytes、无 swap。该结果关闭公开真实 HLS/DASH 从 parser 到 output validation 的网络媒体证据；真实 Electron 页面捕捉与 Cookie/Authorization opaque authority 已由 host smoke 覆盖，外部网站真实登录流程和完整应用交付仍需各自宿主证据。

这些 hook 应继续通过 `services/*.api.ts` 调 preload bridge，不要直接在 hook 或组件里散落原始 bridge 调用。

file-backed MSE 输出此前虽然在 tab-scoped `mse-download` task 内，但底层 `copyFile` 不能响应 AbortSignal，取消会等待整份 spool 文件复制完才清理。`embeddedBrowserResourceFileSaveService.ts#saveEmbeddedBrowserExtractedResourceFile` 现在以 signal-aware stream pipeline 复制 file-backed 资源，base64 写入也接收同一 signal；自动 MSE staging 与手动资源导出都透传当前 tab signal。256 MiB 定向测试以及默认/64 MiB 两档真实 Electron smoke 都在 partial copy 出现后取消，并验证 AbortError、单任务命中、不发 completion 和 partial staging 清理。该证据只关闭 file-backed writer；MSE 双轨 merge 与 HLS/DASH 静态协议传输已有上文独立宿主证据，其他 FFmpeg wrapper 由 signal/owner contract 与共享 executor 证据覆盖。

### 3.4 Preload / IPC / Main

`electron/preload.ts` 当前提供以下嵌入浏览器相关桥接：

- 页面和 tab 控制
- 下载事件和资源事件订阅
- 资源捕捉、缓存捕捉、预览、导出、合并、manifest 下载
- 资源捕捉规则管理（读取、更新、恢复默认）
- 外部工具管理（读取设置、更新设置、恢复默认、列出已启用工具、执行分发）
- Cookie 管理（查询、删除单条、按域名删除、全部清除）
- 密码管理（列表、解密查看、保存凭据、删除、站点例外、凭据捕获事件）

`embeddedBrowserMainIpc.ts` 只负责 channel 到 handler 的转发，不承担业务规则。

浏览器导航状态继续经 `embedded-browser:state` 推送，但主进程暂时注释 `[embedded-browser:main]` 的完整 payload 日志，避免频繁输出包含大段 `iconUrl` 的对象拖慢开发终端。异常与失败日志仍由原有 runtime logger 记录。

[主控制器](../electron/service/embeddedBrowserMainController.ts) 组装当前实例的操作，保持应用启动、按库关闭和退出的顺序。具体状态随以下模块创建和释放。

| 修改目标 | 所有者与边界 |
| --- | --- |
| 页签、视图、归属 | [TabViews](../electron/service/embeddedBrowserTabViews.ts) 持有页签对应的原生视图、历史记录器和弹窗，沿用 TabOwners 与 ViewHosts 区分原工作区和显示窗口。[Navigation](../electron/service/embeddedBrowserNavigation.ts) 管理打开、导航与重新载入，映射文件仍由 OpenFileFlow 按版本交付。 |
| 会话与网页权限 | [SessionBridge](../electron/service/embeddedBrowserSessionBridge.ts) 每个控制器只设置一次浏览器会话，保存来源决策。[IPC](../electron/service/embeddedBrowserMainIpc.ts) 先核对发件窗口、主 frame 及各通道要求的页签归属。 |
| 捕捉和缓冲 | [CaptureBridge](../electron/service/embeddedBrowserCaptureBridge.ts) 连接探针和受控读取。[模式切换](../electron/service/embedded-browser/orchestration/capture-modes.ts) 逐页签串行切换。[MSE 队列](../electron/service/embedded-browser/orchestration/mse-queues.ts) 分开处理追加与导出，导出只等待已接收的写入。 |
| 文件交付 | [下载交接](../electron/service/embedded-browser/orchestration/browser-downloads.ts) 核对来源窗口与账号。[捕捉保存](../electron/service/embedded-browser/orchestration/capture-save.ts) 保有在途交付和上传，已交接、暂停待补片与失败释放分开处理。[缓冲导出](../electron/service/embedded-browser/orchestration/buffered-export.ts) 核对原视图与交付回执。 |
| 清单任务 | [HLS](../electron/service/embedded-browser/orchestration/hls-operations.ts) 持有快速保存、计划、补片与录制操作。[DASH](../electron/service/embedded-browser/orchestration/dash-operations.ts) 分开维护清单计划和录制。二者分别使用原有会话与宿主生命周期，进度回到任务所属页签的原库。 |

退出时先停止页签相关任务，再释放捕捉运行时。等待控制与保存队列后关闭 MSE 暂存，分别清理拖入文件和映射文件。下载交接写回、播放器与预览计时器、输出租约和已启动的协议清理按原顺序收尾。跨窗口空白页签、设置与按库关闭的装配回归见[主控制器测试](../electron/service/embeddedBrowserMainController.test.ts)。

清单处理保留以下规则。
- HLS 本地计划下载：`plan -> main-owned/embedded-session fetch -> local workdir -> local playlist -> ffmpeg -> staged output lease -> final output`
- HLS live 录制：`轮询 media playlist -> main-owned/embedded-session fetch 增量补分片 -> 手动停止 -> ffmpeg 导出`；放弃或宿主终态通过 recorder-owned abort 中止 manifest/segment 请求。
- HLS 分片查询参数在解析清单后应用。底层计划变换接收 `null` 时保留原 URL，接收 `''` 时移除查询串，接收非空字符串时替换查询串。工作区把留空的输入映射为保留原 URL，主清单下载与直播录制通过 IPC 提交的可选 `segmentQuery` 值为 `undefined`。兼容调用方仍可显式传入空字符串以移除查询串。主进程的任务日志和事件投影均省略参数值。
- HLS 任务投影：main 记录有界最新状态并提供只读 snapshot；renderer 不提交 revision、凭据或任务状态。

## 4. 核心概念

### 4.1 Tab 与 View

这里有两层状态：

- renderer tab
  - 页面里维护的 tab 元数据：`id/title/url/canGoBack/canGoForward/...`
- main view
  - `tabId` 对应的 `WebContentsView`

它们不是同一层对象。renderer 只能维护“投影”，真正的页面内容、session 和浏览器生命周期在 main。

### 4.2 激活中的 view

每个完整工作窗口独立管理网页页签、浏览器模式和本次会话的资料库现场。两个完整窗口进入同一资料库时各有一份 renderer 内存缓存和独立的新页签 ID。同一完整窗口离开再进入资料库，可以恢复网页列表、活动页与网址。关闭窗口或退出应用后，这份内存缓存随 renderer 释放。

同一工作区里的轻量浏览器窗由原 renderer 渲染。网页页签可在栏内排序，纵向移动一个页签高度即可拖出。单页副窗支持直接横向拖动页签。指针进入同一工作区的另一条浏览器页签栏时，目标窗即时抬升并接收页签。整栏都能吸附，即使其他窗口的正文遮住它也能合回。同一次按住可以反复拆合。工具栏空白处可拖动整个窗口。副窗有独立的活动页、地址栏、导航和新建入口。完整窗口与副窗共用地址栏操作区。收藏、下载和资源捕获可直接点击，最右侧的竖三点「更多」菜单提供「历史记录」和「浏览器设置」。主进程校验工作区及分离窗口归属后，用系统菜单展示这两个固定命令。菜单覆盖原生网页，命令名称左侧分别显示历史记录的回转时钟和浏览器设置的齿轮。收藏使用当前页网址，提交前复核服务器上的匹配项。设置在点击的窗口中打开，重复点击会选中本窗已有的设置页签。设置分区随页签拆合。[网页页签栏](../src/views/library/detail/BrowserTabRail.tsx) · [轻量浏览器窗](../src/views/library/detail/AuxiliaryBrowserWindow.tsx)

主窗和分离窗共用[导航面板](../src/views/library/detail/BrowserNavigationBar.tsx)。新标签页在地址栏下方显示单行书签，地址框独立铺底。沉浸风格下，新标签页、历史记录和浏览器设置透出整窗背景。导航面板沿用侧栏的半透明材质。两种风格下，当前网页页签的下沿都向两侧弯出，与导航面板同色相连。历史记录和设置没有导航栏，当前页签保留四角圆弧。

沉浸风格打开网页后，导航栏与网页外沿对齐，衔接处为 1px 直线。默认黑白背景下，网页两侧和底部沿圆角绘制 1px 外描边，导航栏内的控件和网页视口保持原位。网页底部留出 6px，外侧两角半径为 14px。打开抓取侧栏时，右下圆角由侧栏所在的容器负责。[网页面板](../src/features/embedded-browser/components/EmbeddedBrowserPanel.tsx)随宿主矩形同步实际下圆角，主进程按窗口缩放换算。[原生视图宿主](../electron/service/embeddedBrowserViewHosts.ts)将裁剪层上移一个圆角半径，网页视口仍与宿主等大，首行和地址栏的点击区域都保持完整。

书签和「更多书签」悬停或展开时用胶囊底色，菜单及子菜单用中圆角。完整工作窗口与它拆出的窗口共用账号书签树和图标。各窗口按书签按钮的实际宽度从左到右排列，放不下的书签按原顺序收进右端黄色文件夹「更多书签」。普通书签文件夹沿用目录树的图标样式。窗口拉宽后，能放下的书签回到栏内。书签文件夹和右键菜单在本窗展开，点击书签会在本窗的活动页打开网址，进入网页后收起书签栏。[书签栏](../src/views/library/detail/BrowserBookmarkBar.tsx)

书签菜单始终展现在本窗的书签栏下方，超高时各层独立滚动。子菜单外层只负责定位，由菜单本身绘制一层底色、圆角边框和阴影。子菜单跟随文件夹行，窄窗优先向空间较大的一侧展开。鼠标斜穿相邻行进入子菜单、取消系统右键菜单时保留展开路径。停在同级其他项上才切换分支。[书签弹层](../src/views/library/detail/BookmarkMenuPopup.tsx)

网页书签优先显示该账号缓存的图标。缺图时，进入可见范围的书签才排队取图，滚动到后面的条目也会加载。站点图标无法取得时显示线框地球。

书签栏、子菜单和管理器中的书签共用当前窗口的系统右键菜单。书签操作连续排列，「删除」始终在末尾。管理器按目录展示书签，支持拖入文件夹、拖回上级和同级排序。编辑器显示完整归属路径，选择目录后点「保存」才提交编辑。收藏当前网页时，地址栏右侧给出「更改位置」入口，确认后直接移动刚创建的书签。两处共用只选目录的位置选择器。[书签管理和编辑](../src/views/library/detail/BrowserBookmarkManagement.tsx) · [书签目录选择器](../src/views/library/detail/BookmarkFolderBrowser.tsx)

书签弹框挂载在发起操作的窗口内。管理器最大宽度为 1040px，列表最多同时显示 24 行，图标视图使用同一块拖拽区域。较小窗口按可用空间收缩，长列表在导航栏下方滚动。编辑器打开位置选择器时，两个原生 `<dialog>` 按打开顺序叠放，关闭选择器会回到原编辑表单。[书签弹框](../src/views/library/detail/BookmarkDialog.tsx)

每个展示窗口同一时间挂载一个活动网页。主进程按窗口记录视口边界和已挂载视图，按页签 ID 记录创建它的完整工作窗口。拖动时把原有 `WebContentsView` 挂到目标窗口，网页中的表单、历史和当前文档随之保留。来源窗口选中自己的相邻页。关闭轻量窗会关闭该窗中的所有网页。[原生视图宿主](../electron/service/embeddedBrowserViewHosts.ts) · [网页归属](../electron/service/embeddedBrowserTabOwners.ts)

### 4.3 资源捕捉快照

捕获面板复制链接、命令和下载计划时使用所在窗口的剪贴板。捕获、设置和媒体处理的反馈显示在发起操作的窗口，异步操作完成时也遵循这一归属。[窗口反馈](../src/features/embedded-browser/components/BrowserWindowFeedbackProvider.tsx)

资源面板的数据也有分层：

- 网络和 probe 捕捉事件由 main 发回 renderer
- 捕获记录按首次发现顺序追加。现有轨道的字节数与完成状态原位更新，重新打开侧栏或同步快照也沿用同一顺序。播放器按首次出现分组，清单保留已知分辨率优先，同档按首次发现排列。对同一完整清单 URL 的授权查询单独取最近的匹配记录。
- 在发回 renderer 前，main 会先经过统一的规则过滤：域名黑白名单、regex 规则、扩展名与 MIME 白名单
- 默认捕捉规则会识别常见媒体、manifest、key、图片和字幕 / 歌词资源；字幕 / 歌词包含 `vtt/srt/ass/ssa/ttml/lrc/qrc/krc/yrc/trc/ksc/sbv/dfxp/smi/sami/scc/stl/sub/idx/sup/lyric/lyrics/webvtt` 等扩展名，并覆盖常见 VTT、SRT、ASS、SSA、SubRip、TTML MIME
- renderer 里的 `useEmbeddedBrowserResources` 再按 `tabId` 聚合成 snapshot
- 当前页面资源面板只读“活动 tab 的快照”
- 普通捕获及深搜开启时，隔离的 preload 观察主文档和同源子页面内的音视频元素、子 `source` 和字幕 `track`。网络项依据完整地址分到对应播放器。已解析的 HLS、DASH 清单可把归属传给其中列出的子清单、分片、字幕、密钥及初始化段。同址共用、仅有 blob 地址或缺少可核对关系的请求进入公共资源。切换源或删除元素会更新现有条目的归属，新文档独立计算。
- 侧栏默认展示所有播放器。点选网页音视频或使用侧栏下拉即可单看一组；全选、反选、保存和处理作用于当前组和筛选范围。没有可归属条目时沿用类型列表。
- 浏览器已确认用于音视频播放的无后缀响应可按音视频捕获设置收录，即使服务器只返回通用二进制 MIME。手动保存直链时，主进程可为原地址重放已确认无正文的 POST。预览和后台探测不重放 POST，要求保留 POST 的重定向终止。
- 深搜按页面基准地址解析脚本中的显式相对媒体链接，按实际格式区分音视频与清单。GET 响应中的 DASH XML 按清单地址记录。POST 返回的 DASH XML 保留原文，分片按该响应的最终地址解析。fetch 探测读取独立响应分支，识别常见媒体文件头后就停止探测。文本探测上限为 16 MiB，只解析完整文本。
- 深搜启动时，网页可以立即按原地址创建 Dedicated Worker。Worker 发给页面的消息可以补录媒体 URL。创建记录与同页成功加载计时对上，或页面收到该 Worker 的消息后，深搜还会从同源 HTTP 缓存扫描脚本里声明的媒体地址。扫描限 512 KiB，仅接受 JavaScript，遇到缓存未命中、重定向或页面受 Service Worker 控制时跳过。关闭深搜会取消读取并解绑监听。仅在早启 Worker 内计算、从未发给页面或请求的地址仍可能无法发现。
- 普通资源列表展示当前标签的网络与深搜发现。播放清单优先，其次是缓存轨道、普通音视频文件和媒体分片。密钥、初始化段及其他网页资源排在这些分组之后。播放清单、音视频、媒体分片、密钥和初始化段默认展开。「网页图片」和「其他资源」默认显示折叠的组名及数量。新条目到达时沿用用户手动开合的状态，折叠保留勾选。
- 相邻分组用上下留白分隔。组名和数量靠左，展开箭头在组头最右侧。点击组头可展开或收起，分页按钮独立响应。资源行紧凑排列，使用中圆角和交替底色。第一行在文件名后显示已知清晰度。可见的 M3U8 和 MPD 从根清单读取视频档位，多档显示为「1080p…」一类的摘要，单档只显示清晰度。同一清晰度的多条线路只计一档。名称或路径标明画质时，行内可直接显示。网络 HLS 或视频直链缺少尺寸时，资源行进入可视区便排队取少量媒体数据，优先从 MP4 视频轨头读取尺寸，其他可识别的样本交给本机 ffprobe。主进程按来源页签和捕获记录取样。列表离开可视区会取消尚未完成的取样；展开详情后，播放器读到的实际尺寸也会回填到该行。第二行的格式和来源靠左，可处理项的「处理」紧邻右侧「详情」。所有侧栏宽度都使用单列详情，依次显示资源信息、可换行的完整 URL、预览和底部操作。单独展开支持预览的条目时自动加载，批量展开仅显示捕获信息。
- 普通 HTTP(S) 音视频使用捕获的原始 URL。没有记录来源请求上下文时，行内媒体元素直接加载该地址。有上下文的网络音视频由主进程按标签、文档和资源 ID 核对授权，在来源浏览器会话中读取同一资源。播放器通过临时本机地址取得所需字节，拖动时使用本次播放请求的 Range。来源凭据保留在主进程，重定向仅沿用播放范围。收起、切换条目或离开文档会释放预览会话。
- 音视频加载期间显示状态。视频有首帧后显示画面和控件，普通媒体中的纯音轨读到可播放数据后显示音频控件，用户点击后开始播放。来源站拒绝访问或格式无法解码时在原位显示失败。已展开条目的来源授权失效时，提示回到原页面重新播放。资源详情中的 HTTP 状态来自原捕获请求。
- HTTP(S) 图片同样直接加载原始 URL。HLS 使用已有预览会话与所选清晰度、音轨。字幕按纯文本读取，页面持有的 Blob 在来源文档授权范围内读取。后两者须在 4 MiB 内读取完整内容，超限时在原位提示无法预览。
- TS 分片默认隐藏。更多操作中可分别切换图片和 TS 的可见性，沿用已保存的显示偏好。图片开关按捕获类型判断，同一图片后缀的播放清单及音视频仍遵循各自的展示规则。分片仍按原始 URL 在主进程匹配捕获请求，供 HLS 预览和下载使用。用户在更多操作中启用列表筛选。右侧栏的缓存视图独立展示当前文档的播放器缓冲轨道。
- 资源面板的筛选正则和“筛除同名同大小”开关是 renderer 本地偏好，分别持久化在 `embedded-browser:resource-filter-regex` 和 `embedded-browser:resource-dedupe-same-name`，不改变 main 侧捕捉快照

#### 页面运行时歌词提取经验

`.qrc/.lrc` 捕获只覆盖真实网络资源或脚本 URL。QQ 音乐这类页面有时不会暴露独立歌词文件，而是把歌词渲染到 DOM：`#qrc_ctn p` 只包含显示文本和当前行 `class`，时间轴不在 DOM 属性里。

已验证的 QQ 音乐播放器结构：

- 从 `#qrc_ctn` 反查 React 父组件，可拿到运行时组件实例。
- `comp.lyricData.lyricList` 是原歌词，`comp.lyricData.transList` 是翻译 / 音译歌词。
- 单行结构为 `{ interval, context }`，`interval` 是秒，`context` 可能是 React element。

调试时可在页面 Console 执行：

```js
function findReactComponentFromDom(dom, predicate) {
  const key = Object.keys(dom).find((value) => (
    value.startsWith('__reactFiber$')
    || value.startsWith('__reactInternalInstance$')
  ))
  let fiber = key ? dom[key] : null
  for (let index = 0; fiber && index < 100; index += 1) {
    const node = fiber.stateNode
    if (node && typeof node === 'object' && predicate(node)) {
      return node
    }
    fiber = fiber.return
  }
  return null
}

function lyricText(context) {
  if (typeof context === 'string') return context
  const html = context?.props?.dangerouslySetInnerHTML?.__html
  if (typeof html === 'string') {
    const div = document.createElement('div')
    div.innerHTML = html
    return div.innerText
  }
  const children = context?.props?.children
  if (typeof children === 'string') return children
  if (Array.isArray(children)) return children.join('')
  return ''
}

function toLrc(rows = []) {
  const pad = (value, width = 2) => String(Math.floor(value)).padStart(width, '0')
  return rows.map((row) => {
    const time = Number(row.interval || 0)
    const min = Math.floor(time / 60)
    const sec = Math.floor(time % 60)
    const cs = Math.floor((time - Math.floor(time)) * 100)
    return `[${pad(min)}:${pad(sec)}.${pad(cs)}]${lyricText(row.context)}`
  }).join('\n')
}

const comp = findReactComponentFromDom(
  document.querySelector('#qrc_ctn'),
  (node) => node.lyricData || node.state?.lyric,
)

copy(toLrc(comp?.lyricData?.lyricList || comp?.state?.lyric || []))
```

这属于页面运行时提取经验，不是全站通用规则；后续如果产品化，应作为“提取页面歌词 / 字幕”能力处理，不混入网络资源捕获规则。

### 4.4 缓存捕捉工具态

捕捉完成时，顶部会话摘要整体使用主题的成功背景色，覆盖完成状态、缓存大小、流数和标题。轨道列表从摘要下方开始，状态切换时位置保持稳定。

缓存侧栏从上到下显示会话状态、按播放器分组的轨道和保存入口、播放控制。导出选项、文件命名和诊断各自折叠。轨道按首次发现顺序保留位置，连续追加只更新原行的数据。同组各有一条音轨和视频轨时可直接合并；有备选轨道时，先在对应组内选择。轨道行显示缓存大小及容器、编码，悬停编码可查完整 MIME。单轨和合并结果均可下载或选择资料库目录保存。

缓存工具的选项和诊断来自来源文档的探针，资源、轨道及可保存字节由主进程按标签页维护。侧栏只在查看缓存会话时查询工具状态；查询本身不会安装探针。页面选项包括：

- `autoSeekToBufferedEnd`
- `autoDownloadOnComplete`
- `clearCacheOnComplete`
- `restartAlwaysFromBeginning`
- `trimExtraMediaHeaders`
- 文件名规则与诊断信息

### FFmpeg 检测与安装

「媒体处理」的三个页签共享 FFmpeg 检测与安装服务。打开页面或点重新检测时，检查显式配置、应用资源目录、系统常见安装位置和应用进程的 PATH。实际执行 `-version` 并核对程序名称后才确认可用。FFmpeg 版本显示在页面上，悬停可查看路径和 FFprobe 版本。单独安装 FFmpeg 时仍可处理媒体文件，独立音视频直播合录还需 FFprobe 来核对时间轴。单纯发现网址、列出清单和捕获缓冲区可以在尚未安装 FFmpeg 时使用。

在安装了标准路径 Homebrew 的 macOS 或 Linux 上，用户点击安装后，主进程执行固定的 `brew install ffmpeg`。同一时刻只有一个安装任务，完成后重新检测。其他环境提供官方下载页，安装好后可点击重新检测。检测和打开工具页面本身不会安装软件。[Homebrew 软件包](https://formulae.brew.sh/formula/ffmpeg) · [FFmpeg 下载](https://ffmpeg.org/download.html)

「媒体处理」可在页内选择当前资料库的音视频，也可从目录树右键打开。选中文件后可指定本地目录或目标资料库目录，并使用该文件适用的处理操作。工具生成的媒体入队后，上传中心持有暂存文件直至重试成功、取消或移除失败记录。如果成品已生成但上传任务未能建立，应用保留文件，并在系统文件管理器中定位它，供用户取回。

## 5. 关键链路

### 5.1 导航链路

链路如下：

```text
library detail submit / click
  -> EmbeddedBrowserPanel.navigate()
    -> preload navigate(tabId, url)
      -> main controller loadURL()
        -> WebContentsView lifecycle events
          -> embedded-browser:state
            -> renderer 更新 tab 投影和地址栏
```

关键点：

- 地址栏和 tab URL 的 source of truth 在页面层，不在 `EmbeddedBrowserPanel`。
- `EmbeddedBrowserPanel` 只负责把“当前应该显示哪个 tab、应该打开什么 URL”转给 main。
- 真正导航结果以后续 `state` 事件为准。
- 网页中的 `target="_blank"` 链接、搜索表单和普通 `window.open` 在来源窗口新建标签。前台请求选中新标签，后台请求保留当前选择。显式要求独立窗口的请求（如带尺寸的登录弹窗）沿用沙箱子窗，标题显示来源。关闭或替换原文档时清理其子窗，独立标签仍可使用。
- 主进程按 Chromium 的 `disposition` 分流。标签通过 `createWindow` 接管原始 `WebContents` 并注册为受管网页视图，保留空白页后跳转、命名复用、POST、`opener` 和 `postMessage`。每个活动来源每秒最多新建 8 个标签，登录子窗保留独立的数量上限。[网页新开请求](../electron/service/embeddedBrowserPopups.ts)
- 主进程通过 `embedded-browser:page-tab` 向所属工作区发送开关事件。页面按来源标签定位窗口，登记已打开的视图，避免重复导航。来源消失时回收孤立视图，网页脚本关页时只移除对应标签。[事件契约](../src/shared/browser-page-tab.ts) · [标签放置](../src/views/library/detail/browser-tabs.ts)
- 同一窗口的网页、历史记录和设置页签等宽。空间不足时从 174px 一起收窄，间距从 5px 缩至 2px。窄页签中，悬停图标或用键盘聚焦关闭按钮时，× 原位替换图标。点击周围留白可切换，按住图标仍可拖动。标题隐藏后继续收窄至 20px，保留 18px 图标、完整悬停标题和读屏名称。滚动时为右侧加号留出空间。横向滚动条在页签上方占用 6px，避开关闭按钮和页签连接处。[浏览器标签栏](../src/views/library/detail/BrowserTabRail.tsx)
- Google 拒绝内置浏览器登录时，只有来自 `https://accounts.google.com` 的授权或错误页面显示明确的浏览器拒绝提示，才弹出「在 Chrome 中打开？」。取消或离开该页面即结束这次确认。确定后打开原网站首页，用户在 Chrome 重新发起登录。交接地址只含协议、主机和端口，授权页的参数和两个浏览器的登录会话各自保留。在其他账号错误、普通选账号页面和无响应时均不触发外部打开。[登录弹窗](../electron/service/embeddedBrowserPopups.ts) · [拒绝检测与确认](../electron/service/embeddedBrowserGoogleSignIn.ts) · [Google OAuth 嵌入式浏览器说明](https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow#authorization-errors)

#### 地址栏与网站信息

网址使用 14px 字号。浏览状态突出真实主机与端口，路径、查询和片段使用次级文字色。普通 HTTPS 地址可以省略协议和开头的 `www.`。HTTP 保留协议，其他子域与非默认端口继续显示。第一次单击选中整行简化网址；再次单击展开完整网址并在点击位置放置光标。整行复制使用完整地址。主窗与分离窗采用同一交互。[地址显示规则](../src/features/embedded-browser/components/browser-address-presentation.ts) · [地址栏](../src/features/embedded-browser/components/BrowserAddressCombobox.tsx)

地址框左侧的网站信息按钮描述当前页面。当网址草稿改为另一目标时，收起该按钮。面板可以查看连接状态、协议与加密套件，查看可用证书的主体、签发者、有效期、序列号及 SHA-256 指纹。HTTP、证书验证失败和缺少安全信息分别显示对应状态。认定安全须有 Chromium 对当前主文档的连接证据。主进程按活动标签和工作区会话提供只读快照，导航和标签归属变化会使旧结果失效。[数据契约](../src/shared/browser-site-security.ts) · [站点信息面板](../src/features/embedded-browser/site-info/BrowserSiteInfoPanel.tsx)

站点面板还可查看适用于当前网址的 Cookie 数量、此站点访问所选文件的权限，以及当前页面的标题和来源。Cookie 管理与浏览器设置在发起操作的窗口打开。通过站点面板打开 Cookie 管理时，列表按访问地址过滤，删除操作限于列出的条目。全局清理入口位于浏览器设置。浮层只接收计数。

当前主框架、加载标识和最终响应地址匹配后，主进程从该响应读取 TLS 协议与加密套件。证书链来自 Chromium 提供的证书或该主机验证时收到的证书。接收验证回执时始终调用 `callback(-3)` 交由 Chromium 判定，页面连接状态由文档自己的结果决定。匹配证书身份、签发者和有效期后才补充序列号和指纹。查看面板无需重新连接网站。加载失败时，主进程保留 Chromium 错误码，并在 Node 输出导航警告前移除网址。[证书处理](../electron/service/browserSiteCertificate.ts) · [Electron 证书验证接口](https://www.electronjs.org/docs/latest/api/session#sessetcertificateverifyprocproc)

#### 本机浏览历史

在地址栏右侧的「更多」菜单选择「历史记录」，或在浏览器内按 macOS `⌘Y`、Windows / Linux `Ctrl+H`，会在当前窗口选中已有的历史标签，首次使用时创建。选择记录会在同一窗口另开网页标签。切回历史标签时保留搜索词、页码和滚动位置。页面按本地日期分组，标题、域名和网址都可搜索。搜索框按向下键可进入列表，方向键移动，Enter 打开，Delete 或 Backspace 删除当前访问。

点击工具栏地址框或新标签页中央输入框，会展开当前账号在本资料库最近访问的最多八个不同网址。输入域名、网址或部分标题会更新候选，可以省略协议和 `www.`，网址前缀优先，其余匹配按访问时间倒序。用方向键选择候选，Tab 将选中项填入输入框，尚未选择时补全第一项。单击候选或选中后按 Enter 在当前标签打开。悬停一行时，右端显示删除按钮。方向键选中后也可按 Shift+Delete。删除会移除当前账号在本资料库截至操作时已有的该完整网址的访问，保留其他参数的网址和之后的新访问。输入框保留焦点与草稿，剩余候选按原查询补齐。直接输入搜索词并按 Enter 仍走当前搜索引擎。Esc 收起候选，输入法选词期间由输入法处理按键。

主窗和分离窗各自持有输入焦点与候选状态。新标签页的中央搜索框把历史候选直接排在输入行下方，共用外框。输入行和右侧回车按钮保持原位，空间不足时只滚动候选。点击按钮提交输入内容，键盘回车可打开高亮的候选。[新标签页](../src/features/embedded-browser/components/EmbeddedBrowserPanel.tsx) · [候选列表](../src/features/embedded-browser/components/BrowserAddressSuggestions.tsx)

顶部工具栏的胶囊形地址框下方展开独立面板，四角使用主题中圆角。面板覆盖书签栏或网页，展开、过滤和收起时均保持网页视口尺寸和滚动位置。窄窗中面板使用工具栏可用宽度，网址从域名开始显示，悬停和读屏可取得完整网址。补全查询与历史页共用主进程按账号和资料库划分的记录、保留期与本地图标。SQLite 通过包含网址与标题的索引筛选历史，只为入选的最多八行读取图标。[地址栏交互](../src/features/embedded-browser/components/BrowserAddressCombobox.tsx) · [候选查询](../electron/service/embeddedBrowserHistoryStore.ts)

- **访问来源。** 主进程只接收已归属标签的主框架提交。跨文档导航取 `did-navigate` 的最终地址和响应状态，页内导航检查 `did-navigate-in-page` 的 `isMainFrame`。同一标签连续提交同一个可重开地址时合并，之后返回该页会产生新的访问。普通页面锚点归到所在页面，路径、查询参数和 `#/`、`#!/` 路由参与地址区分。开启捕获的重载、切换标签、移窗都沿用已有访问。
- **落盘边界。** 接收成功提交的 HTTP(S) 网页，排除资料库文件映射、子框架、纯下载、失败导航和工作区内页。写入前检查 URL 的用户信息、凭据参数、OAuth 回调和带签名的临时链接。标签图标缓存写入页面和图标地址前也复用这项检查。标题与图标迟到时按访问 ID 更新。图标沿用访问期间已解码的本地 PNG，列表以线框地球补位。敏感网页的工具栏星标先在已加载的书签树里匹配。普通网页继续向服务端查询匹配结果，书签诊断省略查询参数与响应正文。
- **账号、资料库与窗口。** 主进程以服务端地址、稳定账号 ID 和资料库 ID 确定访问记录的归属。账号来自工作区会话，资料库来自该工作区主框架已提交的路由。同一账号打开同一资料库的主窗、其他完整窗口和分离窗共享历史页、地址栏建议和变更通知。切库时，原库的导航记录资格、删除凭证和未完成的查询一并失效。离开资料库后暂停读写浏览历史。已有网页继续使用原浏览器 partition。网页沙箱的 preload 没有历史接口。
- **存储与清理。** 主进程独占用户目录中的 `browser-history.sqlite3`，按访问时间及递增 ID 倒序查询，每页最多 100 条。查询只返回最近 90 天的记录，启动及运行期间每小时清理过期行。搜索按字面匹配，也可用中文片段查找百分号编码的地址。显示历史的窗口会收到变更通知并重新查询。用户可删除一次访问，也可预览最近一小时、当地今天或全部访问的条数。确认凭证绑定本次会话、时间上下界和预览时的最大 ID，实际删除数量由数据库返回。单条删除、候选删除和范围清理均限于当前账号的当前库。旧版本的访问没有资料库标记，继续按原有 90 天保留期自然过期，各库的历史页、建议与清理操作均跳过这些访问。资料库的「最近打开」继续由文件工作区维护。

入口与数据契约见[标签装配](../src/views/library/detail/browser-tabs.ts)、[历史页](../src/features/embedded-browser/history/BrowserHistoryPage.tsx)、[历史 IPC 类型](../src/shared/browser-history.ts)和[主进程历史服务](../electron/service/embeddedBrowserHistory.ts)。回归步骤见[前端验证矩阵](frontend-validation-matrix.md)。

### 5.2 Bounds 同步链路

原生 view 不在 React 树里，所以 bounds 必须单独同步：

```text
EmbeddedBrowserPanel host DOM
  -> ResizeObserver / window resize
    -> preload setBounds(bounds)
      -> main controller set active view bounds
```

规则：

- 所有宿主尺寸同步都应通过 host rect 推导。
- 不要在页面层硬编码原生 view 的像素位置。

### 5.3 下载导入链路

普通网页附件由原浏览器会话接收，主进程通过 `NativeDownloadSession` 写入本机暂存，并发布开始、字节进度和终态。地址栏右侧的下载按钮显示活动状态。点击按钮后，下载列表沿按钮右缘向下弹出。桌面版在透明 Overlay 子窗口中展示气泡，网页继续显示在原位置，资源捕获面板可以同时保留。窗口缩小时，气泡收窄，超长列表在卡片内滚动。副窗使用自己文档内的按钮坐标。主进程按发件工作区和资料库校验已登记的副窗，给该副窗创建专属下载 Overlay。窗口之间共享下载任务，在各自窗口打开、关闭列表及选择保存目录。

- 「存入资料库」打开 `LibraryNodePickerModal` 的目录模式。选择器显示在当前窗口的透明浮层中，下面的网页继续渲染。确认或取消选择后回到下载气泡。在账号、服务端和资料库范围内记住上次确认的目录。
- 选择器打开时随界面语言更新标题和操作名称，已选目录与路径保持原值。Win `/测试` 的双语桌面验收已确认英文提交将下载任务推进至 `importing` 并记录同一目录 ID。验收期间尚未收到上传回执，CLI 未找到导入节点。
- 可以在下载期间选择目标。确认后记录资料库、目录和文件名，在下载结束前可以更改目录或取消自动存入。下载完成时，应用级协调器将已选目标的文件加入 UploadManager。还没选目录的文件进入「待保存」，用户可以稍后处理或通过系统保存框另存到本机。
- 列表按 downloadId 操作。明确入库失败可以复用暂存文件重试。提交结果待核实需保留暂存，防止重复创建节点。上传成功后通过回执中的节点 ID 定位。
- 点击气泡外或按 Esc 收起列表。用户可以切换工作区、关闭来源标签，普通下载仍继续接收。列表支持单独取消进行中的普通下载。依赖网页的捕获及分片处理遵循各自的生命周期。
- 活动下载快照来自主进程当前会话。已完成待交付文件可在 24 小时暂存期内恢复。应用重启后，列表保留已中断的下载记录，并区分暂存过期、文件缺失和需要核对的入库结果。

#### 捕获文件直接存入资料库

在捕获面板直接选择资料库和存储桶时，普通 HTTP(S) 文件可边下载边上传。主进程复用已有请求上下文，请求使用 `no-store`。普通网页下载、拖拽导入、网页内生成的文件、保存到本地和未启用流式入库的媒体任务仍按各自流程写入磁盘。

- [文件交付](../electron/service/embedded-browser/processing/capture-delivery.ts)对未压缩、已知长度的 HTTP 200 和完整的 206 响应直接传输。源站未提供长度时，尝试从共享预算借用一块最多 16 MiB 的缓冲，所有窗口用于探测的总量不超过 32 MiB。小文件直接使用已读数据。超限时把已读前缀和剩余响应接到同一暂存文件，无需重新下载。内存不足、缓冲有排队或响应带压缩编码时直接暂存。
- [响应范围检查](../electron/service/embedded-browser/processing/capture-range-source.ts)同时用于捕获文件入库和本地保存。分段响应必须从头开始且总长度确定。遇到部分响应或读取中断，只允许持有强 ETag 的 GET 继续请求。每次校验最终 URL、强 ETag、总长度和连续偏移，最多恢复两次读取中断。重定向到 CDN 时保留主进程根据已读字节生成的 Range，原始站点的请求头仍然只发给首跳。内容变更、偏移错位或返回空文件时停止发布。

- 点击保存、开始接收和队列启动时核对账号与服务端。主进程的 `CaptureUploads` 持有响应流。仅向原工作区发送一次可接收通知，活动快照和恢复日志不重放该通知。上传中心负责创建会话、分批签名、续约、校验回执和完成入库。主进程校验所属窗口、账号、上传会话、片号和偏移，直接向预签名地址 PUT。源站请求头和内容不随分片经过界面进程。
- 纯文件批次最多同时请求 4 个源。每条流按序读取，最多占用两块缓冲，上传上一片时可读取下一片。所有窗口共用先进先出的缓冲池。浏览器设置的「性能」可手动调节上限，自动模式按物理内存的 1/128 就近取整到 16 MiB，范围 64–512 MiB。该上限只控制分片缓冲，不含 Electron、网络栈及其他任务的开销。最后一条流结束时释放空闲块引用。降低上限不会强制回收正在发送的块。
- 内存紧张时全局只放行一块，最大 16 MiB。单片超过当前预算时，按实际写入进度循环使用最多 1 MiB 的缓冲。完整缓冲的分片在临时故障时最多重试两次。无法重放的分片失败时终止任务，避免部分数据作为完整文件发布。最后一片必须核对响应实际结束位置。
- 任务在原账号的上传队列里等待空位期间，由原工作区每分钟确认一次。首批签名送达后，排队确认即失效。连续 5 分钟没有收到排队确认或下一批签名、读取源数据停滞超过 90 秒、关闭来源标签或主动取消，都会结束传输。提交前先停止在途 PUT 再清理上传会话。提交后若响应不明确则按操作 ID 查询结果，仍不能确认时提示核对目标目录。流式任务没有可用于重启续传、重试或另存的完整本机文件。控制流程详见[直传架构](upload-direct-architecture.md)。

#### M3U8 点播流式入库

捕获面板选择「存入资料库」后，先解析播放列表和音轨，再按「浏览器设置 → 性能 → M3U8 视频入库」决定交付方式。默认「智能」尝试单播放列表点播，也尝试视频和独立音轨均含初始化段的 fMP4 点播。「优先节省磁盘」还会尝试 TS 等独立音轨组合，并在缓冲预算内申请更大的输入空间。「兼容」保留本地暂存和常规 MP4 封装。直播仍从录制入口处理，保存到本地、DASH 和独立媒体工具保留各自流程。

- [入库策略](../electron/service/embedded-browser/processing/hls-library-upload.ts)比较独立音视频的首尾时间，允许 0.25 秒的边界误差。若两轨首片均带节目时间，计入起点差值，否则按相同起点比较总时长。两轨分片数和序号可以不同。时间明显错开、预算紧张或格式不适用时，直接走本地暂存。明确指定的音频组缺失时停止处理。流式和本地封装均检查已映射的输出轨道是否有数据包。无音轨的视频和纯音频可以正常保存。
- [输入检查](../electron/service/embedded-browser/processing/hls-stream-input.ts)筛选连续、完整的媒体分片。主进程复用捕获请求上下文，按轨顺序读取，支持 TS、带初始化段的 fMP4、受支持的字节范围及 AES-128。遇到不连续、初始化段变化、手动密钥、分片超过容量等情况，转回原有本地处理流程。
- [管道转封装](../electron/service/embedded-browser/processing/hls-stream.ts)按需启动。FFmpeg 仅从管道读取媒体并复制音视频流，向标准输出写分段 MP4，文件名仍为 .mp4。上传变慢时暂停读取，直到有空余缓冲。只有输入、输出及 FFmpeg 退出状态都成功才接受文件尾。若下游软件需要常规 MP4，请使用「兼容」。
- [流式交付](../electron/service/embedded-browser/processing/capture-stream-upload.ts)在原工作区逐片领取签名，回传长度、ETag 和末片标志。服务端明确不支持流式会话、分片超出可用空间或管道无法处理输入格式时，先结束当前上传会话，再对同一任务从头暂存一次。工具栏下载面板及捕获侧栏在切换时标明本地暂存。网站拒绝访问、请求重试耗尽、空轨、取消、存储 PUT 失败和提交结果不明均不触发自动重下。捕获文件即使改为暂存，也要严格校验原定目标目录，目录失效时不得落入库根。下载进度与入库结果分别展示，收到节点回执后才确认入库。会话协议见[直传架构](upload-direct-architecture.md)。
- 回归时分别检查单播放列表、分离音轨、兼容模式和旧服务端。使用超过一个上传分片的点播样例，核对请求与 PUT 顺序、完整解码及音轨、取消后的清理和最终节点数量。

### 5.4 资源捕捉链路

每个浏览器窗口独立显示捕获侧栏，当前页签 ID 决定资源列表。侧栏展开或拖宽会缩小本窗网页的原生视图。轻量窗口中从捕获资源打开媒体处理或 HLS、DASH 任务时，处理工具在本窗展开，可用左上角返回原网页。

资源捕捉分两类：

#### YouTube 缓存轨道

开启「缓存捕捉」后，页面通过 fetch 或 XHR 收到的 UMP 媒体响应按视频及格式拆轨。侧栏按轨显示已收分片数，播放器声明末段时一并显示总数。重复片段只记一次，乱序片段先暂存，连续后写盘。只有初始化段与全部媒体段连续且写盘成功时才开放该轨的保存，两条完整音视频轨可交给 FFmpeg 合并。[分片解码](../electron/service/embedded-browser/cat-catch-port/ump/decoder.ts) · [缓存捕捉](../electron/service/embedded-browser/capture/adapters/ump-page.ts)

#### 网络捕捉

- 由 main 侧的浏览器网络能力记录
- 在捕获规则的扩展名和 MIME 列表中可附加大小条件，例如 `mp4 >= 1 MB`、`video/* ~ 1-8 MB`。按已知文件总长比较，范围两端都包含。206 优先取 Content-Range 中的总长，大小未知时仍可发现。正在录制的轨道按已收字节展示进度。
- 以 `embedded-browser:resource-state-change` 事件推回 renderer
- 对同一标签页手选的两个 HTTP(S) M4S，侧栏传两个捕获资源 ID。主进程按各自原请求上下文重新取完整文件，省略播放器使用的 Range。若服务器返回 206，则校验起止位置、总长和收到的字节数。FFprobe 从两个本地文件各核对媒体流与实际样本，确认一音一视频后才交给 FFmpeg 封装。工作区可将封装结果保存到本机或导入所选资料库目录。
- 使用原标签页会话重新请求捕获资源时，按 Chromium 的默认引用来源策略处理已捕获的 Referer。同源可保留页面路径和查询参数，跨源只发送来源，HTTPS 降级至 HTTP 时省略。浏览器若仍然拦截读取轨道，合并操作提示源请求受阻，并清理本次暂存输入。

全面迁移中的 network chain 已由 production controller 实例化 `EmbeddedBrowserCaptureRuntime`，它组合唯一 `ElectronNetworkCaptureAdapter`、每个 view 唯一 `ElectronPageProbeEventAdapter`、`PageProbeCaptureAdapter`、Cat Catch/OmniFlow 分层 policy、main-only context vault、revisioned `ResourceStateStore`、安全跨进程合同、`EmbeddedBrowserLifecycle`、main-only resource access consumer 和 bounded inspection。lifecycle 在开启缓存或深度搜索时签发相应的页面探针入口；console transport 分别持有当前文档和预签的下一 navigation generation 随机 token，document-start token 只有在预期 binding 变为当前 owner 后才被提升，上一文档 token 随即失效，每条消息仍会复核 binding。普通无 key discovery 由 main 派生 stable key，MSE flush/reset 保持独立控制路径；需要操作 probe/MSE 私有 page key 时，main 只能用 opaque `tabId/resourceId` 解析，并再次校验当前 incarnation、navigation、page origin 与 WebContents owner，renderer 永远不接触该 key。产品 policy 显式补充 image/key/document/expanded-subtitle，不能覆盖 Cat Catch regex blacklist；现有持久化 extension/MIME/regex/domain 设置由 `capture-settings-store` 保持原 JSON/schema 行为，编译后可在不替换 `webRequest` listener 的情况下原地更新。access consumer 的 transport 必须由 production adapter 注入并绑定到捕捉 tab 的 Electron session，不能回退到主进程全局 `fetch`。资源状态事件、opaque inspection、普通资源下载、probe open/export/read 和 external-tool dispatch 已接入 production IPC/preload/renderer；已捕获 URL 的页面拖拽暂存也通过当前 tab 的 opaque `resourceId` 进入 main authority，data/blob、未捕获资源和多资源 fallback 仍使用受限平台 adapter；HLS direct/track 只接受当前 tab 的精确 opaque resource authority，HLS/DASH 计划下载的已捕获 URL 也会由 main 按当前 tab/URL 解析 authority 并注入本地 downloader，未捕获计划 URL 回退到 embedded session；HLS live 的 selected child 会先经 captured source authority 校验，随后只有 main 解析出的未捕获 key/map/media URL 才回退到 embedded session。DASH 直拉、计划 shape、派生字幕 URL 和旧 catch toolkit 分属后续 unit。network-capture 原子切换已删除旧 bridge/state/classifier/main header DTO，禁止再注册第二套 `webRequest` listener；逐项状态以 Cat Catch capability map 为准。

#### 深度捕捉

- 页面开启 deep capture
- main 安装 probe 并在需要时 reload
- probe 通过 console payload / page action 输出资源和缓存工具状态
- main 解析并汇总回 renderer

当前事实：Deep 已通过唯一 production document factory 原子切换到固定 Cat Catch target。generated manifest/media 资源经随机 document token、`ElectronPageProbeEventAdapter` 和 `PageProbeCaptureAdapter` 写入 main `ResourceStateStore`，toolkit get/update 由 page-origin owner 持有并只向独立 MSE actions 同步运行投影。MSE page/runtime/spool 也已形成唯一 production chain；自动完成动作已收敛到 main staging + download completion/import contract，renderer 不再重复弹出保存流程。条件式真实 fragmented-MP4 双轨 ffmpeg/ffprobe output、production merge/transcode 大媒体预算、runtime/spool/relay 和 production probe characterization 已有证据，`mse-runtime` 初次迁移 unit 已关闭；捕捉入库与暂存清理见第 5.7 节。固定上游 parity、外部网站真实登录与播放器、其余下载导入路径的重启恢复仍需补测。重构状态和验收以 `docs/cat-catch-full-migration-execution-plan.md` 为准。

renderer 的资源列表不应该关心“这个资源是来自网络还是来自 probe 的哪一种 hook”，只关心统一的捕捉模型。

### 5.5 页面资源拖入目录树

内置浏览器页面资源拖到目录树不依赖落点 renderer 单独猜测 URL，而是使用两路信息合并：

```text
页面 dragstart capture
  -> page drag source script 记录 tab / page / element / URL
    -> console payload 写入 main 的 30 秒来源会话，并按当前 tab/URL 绑定 opaque resourceId（若已捕获）
    -> DataTransfer 同时携带 session id 作为精确关联

目录树 drop
  -> renderer 解析 session id 与标准 DataTransfer 兜底
    -> preload page-drag:stage
        -> main 兑现来源会话
          -> 已捕获 HTTP(S) 走 main-owned resource authority；其余走 embedded browser session.fetch / 页内 blob 读取 / data 解码
          -> 受控临时目录
            -> 现有上传确认与 UploadManager
```

边界规则：

- 页面脚本只记录当前被拖元素的资源元数据，不记录输入内容或大块 HTML。
- 普通链接只有声明 `download` 或 URL 具有已知文件后缀时才进入文件语义。
- 已捕获 HTTP(S) 暂存由 `ResourceStateStore/Vault` 恢复原始请求上下文，并通过 embedded browser partition Cookie 补充目标 URL 的会话凭据；未捕获 HTTP(S) 仍走受限 session fallback；`blob:` 必须回到原 tab frame，页面关闭或资源失效时明确失败。
- main 拥有来源会话、下载、限额和陈旧临时目录清理；目录树不直接下载资源，也不新增上传状态机。
- 目录树等待网页资源超过 300ms 才显示读取提示。提示可手动关闭，默认 6 秒后淡出，关闭提示不影响读取。读取结束或工作区切换时，每次拖拽只清理自己的提示。切换后迟到的暂存文件会清理，不会在新工作区弹出确认。
- main 等待 HTTP 响应或页内 blob 结果最多 30 秒。响应体每收到一块数据就重置 30 秒计时，避免中断持续传输的大文件。读取停滞时本批暂存失败并清理临时目录。
- 网页拖拽暂存后的文件在上传提交阶段由后端处理重名，保留原文件，按 `图片 (1).jpg`、`图片 (2).jpg` 分配可用文件名。成功提示使用后端返回的实际名称。上传失败时提示包含文件名和原因。
- 关闭 tab 和 `closeAll()` 会清理对应来源会话，防止旧 tab 的拖拽来源被下一次操作复用。
- 当前代码已接入；macOS 已使用非第一个资料库验证真实图片可从内置浏览器拖入目录树，且上传后的文件内容完整。普通网页或搜索结果拖出 `text/html` 时会按非文件内容拒绝；Windows 与其他边界场景仍待验证。

### 5.6 目录树文件拖入网页

目录树单个普通文件可以在原有 Semi Tree 拖拽手势中交给已打开的网页：

```text
目录树 dragstart
  -> 保留 DownloadURL，继续支持树内移动与 Finder / Explorer 导出
  -> 附加一次性 claim id、文件名和 MIME
    -> 网页 drop capture 记录真实落点
      -> main 等待 renderer 解析资料库签名链接
        -> 受控临时目录保留原始 basename
          -> CDP Input.dispatchDragEvent 交付真实 File
```

边界规则：

- 只为单选普通文件附加网页拖拽声明；文件夹、多选、归档目录和特殊节点不支持。
- renderer 与网页只接触一次性 claim 元数据，不接触签名 URL或本地临时路径。
- 目录树在 `dragstart` 同步向 main 注册 claim；网页投递只能消费一次已注册 claim，不接受随机 ID 或重放。
- 网页 drop 脚本运行在独立 isolated world，要求浏览器生成的可信事件和每个 view 独有的随机 nonce；第三方网页的普通脚本与 console 输出不能直接触发 main 暂存。
- 网页 drop 脚本只拦截 OmniFlow 自定义类型；CDP 重放的真实文件事件继续交给网页原有 drop handler。
- 合成 `dragOver` 后会读取页面是否按 Chromium 标准调用 `preventDefault()`；未接受时发送 `dragCancel` 并报告失败，不派发 `drop`。
- 只接受当前活动 tab 的请求；同一 tab 的新请求会取消上一个未完成请求。
- 拖拽单文件与当前进程已交付文件总量上限均为 1GB；该限制不改变原有“映射网站打开文件”链路。
- 已交付文件保留到该 tab 下次主文档导航、关闭或最长 30 分钟，避免网页异步读取 `File` 时路径过早失效。
- 正常退出同步清理当前进程暂存；崩溃残留由下次启动的 24 小时陈旧扫描回收。
- renderer 的成功提示只表示“已将文件交给网页”，不代表网页或远端服务已经上传成功。
- 已加载的 HTTP(S) 页面只承担网页上传语义；浏览器外壳、标签栏和空白主页不接收文件打开 drop，网页拒绝 drop 时也不自动降级成打开文件。
- 当前 iframe 上传区不支持，避免在无法建立隔离世界与可靠顶层坐标时猜测投递；CDP debugger 被 DevTools 占用时也无法保证投递。Windows 仍需实机验证。

### 5.7 缓存捕捉与合并链路

主窗口和独立浏览器窗口的「存入资料库」都在发起窗口的透明浮层中选择目录和存储桶。弹框接管鼠标和键盘，原网页持续显示，播放器和缓存捕捉保持在原标签中。优先显示探活成功的桶，用户可以改选。确认时重新探活，连接失败会保留弹窗和目录，用户可换桶或重试。

探活通过后，main 用当前标签的资源标识导出单轨，或用 FFmpeg 合并同一媒体源的音视频，写入独立的导入暂存目录。上传任务携带确认过的存储桶别名、资料库和父目录，同名文件自动重命名。侧栏显示整理或合并、上传以及最终保存位置，失败原因也保留在侧栏。上传中心可使用同一暂存文件和存储桶重试，删除或取消任务会释放暂存。仅在上传成功后才按已导出轨道的版本执行「保存成功后清理」。捕捉期间新增的数据和仅导出最后一段时的原始缓存均保留。

缓存捕捉会在本机临时保存轨道、FFmpeg 工作文件和等待入库的成品。原始轨道归网页标签管理。入库成品归持有上传队列的工作区窗口管理，关闭来源网页后仍可重试上传。若文件已生成但未能加入队列，可以在系统文件管理器中取回，也可在设置里清理。持有队列的窗口关闭或重载时会释放这些暂存。

新建的暂存目录记录了所属应用进程。应用异常退出后，下次初始化会尝试清理已确认退出进程的目录。浏览器设置的「资源与下载 → 捕捉临时文件」显示闲置目录数和占用，可重新扫描和手动清理。仍在捕捉、合并、上传或等待上传重试的文件受保护。共享导入暂存和早期版本的工作目录缺少可靠的归属信息，设置提供大小和文件管理器入口，由用户核对后删除。

主进程跟踪每轨的待写分块。写入尚未确认时，侧栏等待确认完成。单轨或总暂存超限、磁盘写满和写入异常都会将对应轨道置为失败，并显示已落盘字节。后续追加或播放器结束事件保留该错误，涉及失败轨的保存和合并停止；其他轨可以继续保存。清理失败轨后可重新捕捉。

资源捕获侧栏顶部的「查看缓存」显示当前标签页已捕获的音视频轨道数。用户可以随时进入缓存列表并返回，网页和捕捉状态保持原样。

缓存捕捉按同一页面内的 MediaSource 区分播放器。停止捕捉后页面继续播放，侧栏保留已收的轨道用于保存。捕捉从启用时开始，先前已经交给播放器的字节需要刷新重播。连续追加使用最大 512 KiB 的中继分包，主进程按顺序重组。保存读取指定版本的磁盘前缀和内存尾部；只有成功交付且版本仍匹配的轨道才能按用户选项清理。周期保存以可解码边界独立切分，无法确认时保留累计快照。

YouTube 播放器通过 fetch 或 XHR 收到 UMP/SABR 响应时，缓存捕捉按视频归组，按 itag、版本和轨道标签区分音视频。每次响应独立解析头部，跨响应按序去重，将连续前缀交给同一个磁盘暂存流程。只有初始化段和第 1 片至声明末片全部写入后才开放该轨保存。跳播留下的缺片显示为部分进度，重新播放时可继续补齐。待排序片段超额或末片编号冲突时释放该轨挂起的片段，其他轨继续捕捉。

首次开启缓存捕捉若触发重载，主进程等导航完成后才选择播放器，并读取该站点记住的自动跳转偏好。若重载取消且原页继续播放，则在原页选择。唯一可见播放器正在加载首帧或恢复播放位置时，会等它就绪。锁定正在播放的视频后立即检查当前连续缓冲段，后续随播放和缓冲更新向前跳转。

页面适配器负责播放器、临时静音及原有播放状态，主进程按标签页串行处理各 frame 的可见候选、显式点选和重播。页面状态变化只提示重新读取候选；主进程核对目标文档后才下发控制。取消、停用与文档变化会释放相应控制。导出仍由 MediaSource 分组及轨道版本决定，只导出末段通过读取不可变快照的字节范围实现。[播放目标与导出范围](cat-catch-full-migration-execution-plan.md#132-从网页播放取得缓存)

网络捕获额外接收顶层文档及其同源 iframe 实际通过 Service Worker 取得的资源计时记录。主进程按文档和标签页归属展示逻辑 URL。只有链接时，界面提供复制并标明限制。Worker 自行发出的内部请求没有可靠的标签页归属。

缓存捕捉工具链路：

```text
renderer catch toolkit action
  -> preload catch-toolkit api
    -> main controller 在 frame 中执行 page action script
      -> page-side probe runtime 处理 MSE / catch state
        -> 需要时 read/export/save/merge
```

主线能力：

- 清理当前页缓存
- 所选播放器从头播放，保留已捕捉轨道
- 直接导出捕捉流
- 读取捕捉流内容
- 调 `ffmpeg` 合并音视频
- 合并 / 转格式支持 renderer 传 `useSystemSaveDialog=false` 与 `outputDirectoryPath`，由 main 直接生成输出路径（不弹系统保存框）
- 清理 embedded browser 会话缓存并 `reloadIgnoringCache`，用于排查页面从 HTTP cache / Cache Storage / Service Worker 复用旧媒体导致网络层不再触发的问题
- 重置当前网页会清理当前站点的 Cache Storage、Service Worker 和 IndexedDB，销毁并重建当前 tab 的 `WebContentsView`，再加载同一个 URL。该操作保留 cookie，可能清掉站点播放器内部缓存状态。

规则：

- renderer 不直接假设页面里只有一个 frame。
- main controller 会优先在 frame 列表里执行 page action，再汇总结果。

### 5.8 密码管理链路

第三方网页使用独立的沙箱 preload 识别登录表单。main 按 WebContents、当前顶层文档和精确来源校验请求。首次保存和改密均由所属工作区确认，多账号切换由当前文档回执。设置页可单独请求解密，在 macOS 上须通过系统身份验证。

密码来源、兼容旧条目、Cookie 删除范围、规则优先级、下载器回执和回归步骤集中记录在[浏览器设置功能契约与验收](embedded-browser-settings.md)。

### 5.9 DevTools 与网页缩放

embedded browser 的 DevTools 和页面缩放由真实 `WebContentsView.webContents` 执行，不缩放 OmniFlow renderer 外壳。

快捷键规则：

- macOS：`Cmd+Option+I` 打开 / 关闭活动网页 DevTools，`Cmd++/-/0` 缩放 / 重置网页。
- Windows / Linux：`F12` 或 `Ctrl+Shift+I` 打开 / 关闭 DevTools，`Ctrl++/-/0` 缩放 / 重置网页。
- 网页获得焦点时，快捷键由该 view 直接处理；地址栏或工具栏获得焦点且活动 view 仍挂载时，主窗口把同一指令转发给活动 view。
- 右键菜单保留剪切 / 复制 / 粘贴等可用编辑动作，并提供稳定的“检查”元素入口。

DevTools 使用 Electron 内置 Chromium DevTools frontend，默认停靠在当前网页右侧；用户可继续通过 DevTools 的停靠菜单切换到左侧、底部或独立窗口。焦点位于 DevTools 内时，同一组 DevTools 快捷键仍可关闭面板。受 Electron 的 inspected page 与 DevTools frontend 分属不同 `WebContents` 影响，DevTools 左上角原生元素选择器在当前 docked `WebContentsView` 组合中不能作为可靠能力保证；需要定位页面元素时，以网页右键“检查”为当前受支持入口。若后续需要稳定的跨 view 点选流程，应单独实现 OmniFlow 元素选择器，不向 Chromium DevTools 私有 DOM 注入补丁。

DevTools 会替换 `webContents.debugger` 当前的 CDP 连接；因此 DevTools 打开期间，deep capture 的 document-start probe 和依赖 CDP 的文件输入设置可能暂时不可用。DevTools 关闭后，view lifecycle 会自动恢复已开启的 deep-capture probe；调试期间需要完整 document-start 捕捉时，应先关闭 DevTools 再刷新页面。

## 6. 生命周期规则

### 后台网页省内存

完整工作区通过 `electronEmbeddedBrowser.setMemorySaver(settings, visibleTabs)` 上报[网页设置](embedded-browser-settings.md#性能)及主窗、分离窗和分屏的可见 ID。`embedded-browser:memory-saver:set` 仅允许可信工作区主框架调用。主进程 [EmbeddedBrowserMemorySaver](../electron/service/embeddedBrowserMemorySaver.ts) 按发件窗口管理策略，核对标签原始归属、当前账号会话、资料库和视图。切库撤销旧策略及在途检查，返回原库后重新下发休眠标记。

- **候选页。** 原生视图已挂载或页面仍在可见选区内都受保护，临时摘下视图不会触发释放。启用且有后台候选时，每 30 秒轮查最多 8 页。排除常驻站点、正在加载或写入的页面，以及有子框架、弹窗、`opener` 关联、DevTools 或调试器连接的页面。
- **导航和权限。** [网络监听](../electron/service/embedded-browser/capture/adapters/electron-network.ts)只向回收逻辑报告请求标识和活动类型。当前主文档须有 GET 响应。主框架发起 POST 等写请求、SPA 同文档导航改变路径或查询参数、请求 `fileSystem` 权限或受限路径访问，都会保护该 `WebContents` 直至销毁。后退或拒绝授权不解除保护。只变更网址片段可继续检查。
- **媒体和任务。** 正在出声、被采集或已登记播放器的页面，以及涉及文件交付、拖入、预览、下载、保存或处理任务的页面都受保护。开启或切换捕捉模式时保留原页。停止捕捉后，只要还有普通资源或 MSE 轨道就继续保留。清空普通列表不会清除轨道。
- **关闭前检查。** [隔离 preload](../electron/browser-memory-activity.ts) 遇到离线、真实编辑事件、表单值偏离默认值、全屏、画中画、媒体流或播放未结束且已有进度等情况会拒绝。只回传主文档滚动坐标或空值。主进程校验原主框架和一次性令牌，再次核对归属及保护条件。超过 1.5 秒、导航或重新可见即放弃。
- **关闭与新导航。** `close({ waitForBeforeUnload: true })` 允许页面阻止离开。若被阻止，停止对该视图的自动回收。原生页面销毁后才发送 `idle / memory-release`，逻辑标签保留。等待关闭期间，最后一次显式导航取代旧快照。关闭完成或被阻止后，仍挂载的标签在清理回调结束后执行该导航，否则留待下次激活。
- **按需恢复。** [内存快照](../electron/service/embeddedBrowserPageResume.ts)只含最多 64 条有效 HTTP(S) 地址与标题、活动索引、缩放和主文档滚动位置。任一地址超过 2048 字符或历史不合格时保留原页，每条标题最多保留 512 字符。不保存 Chromium `pageState`、表单值或 JS 堆。切回时在新视图上先调用 `navigationHistory.restore`，仅当恢复调用失败且尚未开始加载、网址仍为空时才直接加载原网址。成功加载且网址一致才恢复缩放和滚动，滚动最多补偿 3 秒，用户交互即停止。显式新导航、关闭标签或释放工作区会清除旧快照。

**标签悬停。** [网页提示](../src/features/embedded-browser/components/BrowserTabHint.tsx)在指针停留 400 毫秒后按需调用 `electronEmbeddedBrowser.getPagePrivateBytes(tabId)`。加载中和已休眠时不取样。即使关闭自动回收，已加载网页仍可查询。`embedded-browser:page-private-bytes` 经 `tabRequest` 校验工作区和标签归属，只向现有 HTTP(S) 页的顶层隔离 preload 发请求，不向网站暴露接口，不创建或唤醒页面，也不重置闲置计时。

同页并发查询合并，不轮询。主进程核对原视图、主框架及一次性令牌，导航、切库、关闭、销毁或 1 秒超时后丢弃结果。不可用时接口返回 `null`。读数取 `process.getProcessMemoryInfo().private`，由 KiB 乘 1024 转成字节，界面按 MiB 或 GiB 展示。Chromium 可让多个页面共享渲染进程，不能将各标签的进程私有内存相加。

生产构建后运行 `node tools/browser-history-smoke/run.mjs --memory-saver`。脚本只推进隔离主进程的单调时钟，保留原生检查定时器，验证编辑及脚本回填草稿保护、切库、悬停读数、休眠不唤醒和重建后的缩放、滚动与前进后退。

### 6.1 面板停用规则

以下情况必须 `deactivate()`：

- 用户通过工作区文件复制或移动操作选择资料库目标目录时，`suspendForLibraryPicker` 为 true
- `panelMode = idle`
- 组件卸载

各展示面板向主进程报告所属窗口文档内的 CSS 坐标。副窗的 `openTab`、`activateTab`、`openMappedFile`、`navigate`、`setBounds` 和 `deactivate` 由完整工作窗口的 preload 发送，并携带副窗 ID 和资料库 ID。主进程校验该副窗在发件工作窗口和资料库下的登记。省略宿主参数时，操作发件工作窗口。

同一工作区记录哪些页签已发起本次网页或映射文件的打开。面板重新挂载、网页跨窗或工作区文件复制、移动的目录选择器关闭时，面板通过 `activateTab(tabId, host)` 恢复原生视图。单次文件交付和下载导航只在初次打开时派发。

每个主控制器用一个 [EmbeddedBrowserOpenFileFlow](../electron/service/embeddedBrowserOpenFileFlow.ts) 管理映射文件的打开版本、待交付和已绑定路径。重开或关页先令旧版本失效再释放文件。注入返回后只有原待交付项仍属于该页签时才能接管路径。退出时同步去重清理并永久失效，迟到的暂存结果只释放自己的文件。网页拖入文件由独立存储管理。

这条规则非常重要，因为它保证：

- 原生 view 不会在看不见时继续挂在窗口里
- 文件模式和搜索模式不会被浏览器 view 覆盖

### 6.2 资源捕获的启停与作用域

普通网络捕获、缓存捕捉、深度搜索由主进程按标签独立控制。在已打开的 HTTP(S) 网页点击「开启捕获」，主进程先启用网络监听，再走地址栏刷新流程重载一次，使只在网页初始化时请求的播放清单也能进入列表。空白标签提前开启后从首次导航开始监听。若正在等待新网页的首个响应，则继续该次导航。重复开启、停止和切换侧栏均沿用当前文档。

缓存捕捉进行中、当前页还留有缓存轨道，或持有 HLS / DASH 下载、直播录制或 HLS 重试文件时，开启网络捕获会保留现场，继续接收后续请求。首次开启缓存捕捉会安装文档启动探针，已有轨道时在同一文档恢复。深搜开关作用于当前文档。「刷新并深搜」先注册下一文档的启动探针，再普通刷新一次。当前页持有缓存轨或正在处理任务时会保留现场。普通列表清空只移除发现记录，清理缓存和从头播放分别触发。离开来源文档前需要保存所需轨道。

### 6.3 关闭 tab 规则

页面关闭 tab 时，需要同步处理：

- renderer tab 列表移除
- 当前激活 tab fallback
- 地址栏内容 fallback
- pending file open 清理
- main 中真实 view 关闭

不要只删 renderer tab，而忘了 main 的 view。

右键释放仓库时，`workspace-resource-release` 使用 `closeLibrary(libraryId)` 通知主进程按来源窗口与仓库关闭网页，包括已经摘下的视图。

### 6.4 工作区释放规则

embedded browser 的真实资源在 Electron main，不能依赖 React 组件卸载自然消失。

当前释放约定：

- 同一窗口切库或回仓库列表时，主进程摘下原生视图。返回原库通过访问检查后，仍存活的页面接回原视图，保留表单、滚动位置和导航栈。已休眠的页签按[后台网页省内存](#后台网页省内存)规则恢复。空白起始页由 renderer 展示。此现场限于当前窗口和应用会话。
- 捕获面板按库及页签保留勾选、展开项、清晰度选择、分组与列表滚动位置。关闭页签、释放仓库和登录会话结束会清理各自范围的数据。
- 单库释放和重新上锁时，主进程根据页签归属关闭该库的视图及相关任务。显式释放同时清理该库的工作区状态。
- session 释放时，`workspace-resource-release` 调用 `closeAll()` 全量关闭所有 `WebContentsView`，用于主动退出登录和 401 登录失效。
- 释放过程中如果关闭某个 view 失败，前端 cache 仍应继续清理，并用 warning 记录未确认关闭的 view；登录或仓库释放流程不能因为单个 view close 失败而卡住。

网页的原生归属由主进程 `EmbeddedBrowserTabOwners` 管理。后台网页的任务回执归原库，当前工作区的历史与捕获查询按当前仓库授权。

## 7. 高风险变更点

后续改动以下地方时，必须额外小心：

1. `EmbeddedBrowserPanel.tsx`
原因：这里同时管理 bounds、attach/deactivate、状态订阅和空白页行为。

2. `embeddedBrowserMainController.ts`
这里连接页签、视图、捕捉和下载。修改生命周期前，分别核对换文档、视图销毁、渲染进程退出、关页与应用退出，保持各自的取消与等待顺序。

3. `electron/preload.ts`
原因：bridge 一旦发散，renderer 很快会绕过 service 层直接依赖原始 API。

4. `useEmbeddedBrowserResources` / `useEmbeddedBrowserCatchToolkit`
原因：这两层如果重复缓存或重建 source of truth，会把资源列表和页面真实状态搞成双源。

5. 下载导入与上传中心的衔接
原因：当前下载导入是复用上传体系，如果擅自拆开，很容易产生重复状态机和清理遗漏。

6. `useHlsDownloadTask`
原因：必须保持“先订阅、后 snapshot、按 revision 去旧”的恢复顺序；普通 main-owned 任务可通过投影恢复，但直播在输出交付目标尚未 application-scope 前仍须随工具卸载 discard，不能只恢复 UI 而丢失资料库交付。

## 8. 维护规则

出现以下变化时，必须回写本文：

- tab / view attach 规则变化
- preload 暴露面变化
- resource / download / state 事件 payload 变化
- deep capture 是否仍需要刷新页面的语义变化
- MSE 合并、manifest 下载、下载导入链路变化
- 页面拖拽来源会话、资源暂存与目录树导入链路变化
- 目录树文件到网页的 claim、暂存、CDP 交付与清理规则变化

如果未来 embedded browser 继续扩展，优先方向应该是：

- 把 renderer 侧桥接调用继续收敛到 service
- 把复杂能力文档化，而不是让页面组件直接知道更多 main 细节
- 把 tab 生命周期、资源捕捉和下载导入继续保持为 3 条边界清晰的链路
