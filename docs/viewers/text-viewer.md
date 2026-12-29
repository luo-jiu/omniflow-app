# Text Viewer 说明

更新时间：2026-12-21
适用范围：`src/features/file-viewer/components/text-viewer/` 下的文本预览、编辑、保存和另存为链路。

## 1. 概述

`text-viewer` 基于 CodeMirror 渲染和编辑文本。资料库文件使用节点版本和草稿恢复机制。通过系统选择器或外部拖放打开的[本机文本](#38-本机文本编辑)使用独立的保存和关闭流程。

它当前承担：

- 按文件名扩展名选择基础语法高亮
- 加载后维护编辑内容和 dirty 状态
- 使用公共 Viewer Session Registry 恢复选区、顶部行、滚动、字号、缩进宽度和换行
- 使用 IndexedDB DraftStore 持久化未保存正文，并显式处理恢复/放弃与 revision 冲突
- 支持编辑器内快捷键字号缩放、自动换行、保存、另存为和下载
- 保存先核对读取时的正文 SHA-256，再通过带 expectedStorageKey 的条件 API 更新内容，版本冲突保留草稿并刷新远端资源；旧后端不支持条件端点时不退回无条件覆盖
- 另存为先弹出文件名确认，再通过 Electron 暂存文本文件并走现有上传创建节点链路
- 下载通过系统保存窗口将当前编辑器正文写到本地，不依赖对象存储签名链接的浏览器下载行为
- 保存成功后刷新目录树和当前 tab 的文件链接，但不 reload 当前 viewer

它不是文件打开链路 owner，也不是后端节点存储 owner。

## 2. 当前结构

- `index.tsx`
  - CodeMirror 配置、文件加载、编辑状态、保存/另存为和快捷键
- `language.ts`
  - 文本编辑器语言识别、CodeMirror 语法扩展注册和语言标签
- `text-viewer-session.ts`
  - UI snapshot schema、反序列化校验和正文 SHA-256 revision
- `text-viewer-save.ts`
  - 保存完成后的草稿状态与用户反馈判定
- `text-viewer-local-save.ts`
  - 系统保存窗口 filters 与当前编辑正文的本地写盘链路
- `style.ts`
  - 编辑区、底部状态栏、另存为弹窗、dirty 标记和操作按钮样式

## 3. 关键链路

### 3.0 语法高亮

A1 外观接入后，TextViewer 从 AppearanceViewContext 消费主 owner 的颜色快照，通过 CodeMirror 的 theme 属性应用背景、gutter、光标、选择、当前行和语法色；不在普通 extensions 中与默认 dark/light theme 竞争优先级。字体、文档、Session 和 DraftStore 边界不变。见 [外观系统](../appearance-system.md)。

语言注册实现已下沉到 `src/components/code/language.ts`，本目录 `language.ts` 保留兼容导出。文档编辑器继续消费同一个 resolveTextEditorLanguage；Agent 代码围栏通过 resolveCodeFenceLanguage 复用标签、Lezer 和 legacy grammar。聊天只使用解析器生成受控文本 token，不挂载文档编辑器，也不接入文件保存链路。

`text-viewer` 当前继续使用 CodeMirror 6，不引入富文本编辑模型。语法高亮分三层：

[个人位置](README.md#个人阅读位置和手动标记)记录 CodeMirror 的可见行，Markdown 记录正文块的源码行和所在标题。列表可定位到具体条目和嵌套子项，表格可定位到具体行。预览中选取的摘录和在源码中保存的行号都能回到对应位置。预览跳转和首行记录共用当前滚动区的 `scroll-padding-top`。有标签遮挡时，目标块放在可读区上沿下方 8px，取首行也跳过这段上一行残片。无遮挡时从视口上沿开始。保留滚动时的顶部渐隐。

选中文本再点击底栏书签可保留摘录，最多保存 4000 个 Unicode 字符。自动记录不会携带选区文本。尚未保存的修改、待处理的草稿与本机文件均不写入个人记录或标记。恢复锚点时会验证原件和行号。

服务器确认覆盖保存后，当前标签页立即刷新该文件的个人摘要，并为新版本开启阅读会话。即使暂时无法刷新文件链接，后续阅读记录和新增标记也按已保存的新版本校验。

Markdown 默认进入渲染模式；底部使用单个图标按钮在渲染与 CodeMirror 源码之间切换。渲染模式显示 Eye，源码模式显示 Code2，颜色区分当前模式，不改变正文、草稿或保存状态。

Markdown 的显式链接、自动链接及 GFM 裸 URL 统一取消原生导航，HTTP(S) 地址通过 `LibraryWorkspaceControlsContext.openWebUrl` 交给当前资料库工作区，新建并激活内置浏览器标签。普通点击、Cmd/Ctrl 点击、中键和键盘激活共用该入口，原文件 tab、正文和草稿继续保留。协议相对地址按 HTTPS 打开；相对文件路径、片段链接和其他协议不交给应用壳或系统处理，避免覆盖 HashRouter 或触发本机能力。链接不使用系统外部浏览器，也不在 viewer 中维护浏览器标签。

- 官方 Lezer parser：用于 JavaScript / TypeScript / JSON / Markdown / HTML / CSS / XML / Python / Go / Rust / Java / C/C++ / SQL / YAML / PHP 等主流代码文件。
- `@codemirror/legacy-modes` stream parser：用于 Shell / PowerShell / Dockerfile / TOML / Ruby / Perl / Lua / diff / nginx / protobuf / Swift / R / CMake / Kotlin / SCSS / Sass / Less / Stylus 等轻量兼容场景。
- 纯文本：用于 txt / log / csv / tsv / subtitle / ignore 文件等不适合强行套 parser 的内容。

语言注册集中在 `language.ts`，`index.tsx` 只消费 `resolveTextEditorLanguage(fileName)` 返回的 `label`、`source` 和 CodeMirror `extension`。后续新增高亮能力时，优先改 `language.ts` 和 `src/utils/preview-file-type.ts`，不要把扩展名判断重新塞回 viewer 主组件。

文件进入 text viewer 的前置判断仍由文件打开链路完成，核心位置是 `src/utils/preview-file-type.ts`。如果新增一种可编辑文本格式，必须同时确认：

1. `preview-file-type.ts` 会把它识别为 `text`。
2. `language.ts` 能给它合适的高亮，或明确作为纯文本降级。
3. `docs/viewers/text-viewer.md` 中的高亮分层仍准确。

### 3.1 加载

正文和草稿恢复检查期间，编辑区只占据原有尺寸。底栏位置固定，依赖正文的操作保持禁用。检查完成后，正文与对应的草稿恢复提示一起显示。

`text-viewer` 收到 `url + reloadToken` 后通过 `readTextDocument` 复用宿主 `fetchBinary` 读取原始字节。保存前的 revision 核对使用同一解码规则。普通 `http:fetch` 会自动解析 JSON，不能用于文件正文，否则对象会变成 `[object Object]`、数组和大整数会失真，原有缩进与换行也会丢失。文本读取保留 BOM，遇到截断或无效 UTF-8 则失败。签名 URL 不作为 session 或 draft identity，稳定身份来自账号 scope、`libraryId` 和 `nodeId`。

首读和保存前的正文校验共用[读取队列](../../src/service/request/read-text-resource.ts)。每个工作区窗口最多同时处理 3 份远端正文，从发起 GET 到解码结束都占用名额。后续请求按顺序等待，排队时不下载文件。内联 `data:text/plain;` 正文直接进入解码流程。

- 主进程为每个带 `requestId` 的正文 GET 设置 60 秒超时。渲染进程等待 IPC 回应最多 65 秒。HTTP 206、截断和中途断流均视为读取失败。
- Base64 正文达到 512 KiB 时，最多同时运行 2 个临时 Worker，负责解码和按需计算 SHA-256。每个 Worker 启动后最多等待 60 秒，完成、取消或超时后立即终止。无法创建或加载 Worker 时，在渲染进程复用同一解码器。
- 关闭标签或换源会移除排队任务、中止在途 GET 或终止正在解码的 Worker。切换资料库、刷新工作区、窗口销毁或渲染进程退出时，主进程也会清理该文档的在途请求。普通切换标签不取消读取。

外部写入通过 FileViewerProvider 更新现存 tab 的链接及 reloadToken，不创建或切换 tab。刷新前必须先 flush 当前内存草稿；失败则保留缓冲区并停止刷新。成功后按新正文 revision 与已保存草稿比较；无本地修改时直接同步最新正文，有真实草稿时在对应文档内显示恢复条，不弹全局恢复 Modal。恢复条保留“恢复草稿 / 使用最新文件”选择，支持只读切换查看两个版本，以及下载或另存为当前查看版本，不阻塞其他文档或 Agent。选择恢复前不允许编辑或保存覆盖；选择恢复也不会自动提交，只有用户再次保存才更新文件。

节点详情暂时没有可靠服务端内容版本时，首次加载的原始正文会计算 SHA-256 作为 draft baseline。存在 draft 时不能静默替换正文：baseline 相同仍要求用户选择恢复或使用当前文件，baseline 不同则显示内容冲突提示。draft 与远端正文完全相同时视为保存后清理中断的残留，可以直接删除。

CodeMirror 的 `basicSetup` 使用模块级稳定配置对象。普通 active tab 变化可以触发 React rerender，但不能因此让 `@uiw/react-codemirror` 误判基础扩展发生变化并执行 reconfigure；否则编辑器滚动位置会回到顶部。

语言切换用 CodeMirror 的独立 compartment 更新查找、替换、跳行、折叠和读屏提示。保留 EditorState 的正文、选区、撤销历史和搜索状态。CodeMirror 重绘搜索面板时，恢复编辑区的滚动锚点、当前搜索控件及其输入和选区。另存为使用原有文件名，原生保存窗口的文件类型过滤器随应用语言显示。

`AppMain` 的 keep-alive 渲染顺序同样必须稳定。切换 active tab 只改变可见性，不能把已挂载 tab 移到 DOM 列表末尾；最近使用顺序与 React 渲染顺序必须分开维护。

这里不要随意给对象存储签名 URL 加 `cache: 'no-store'` 等额外 fetch 选项；某些签名 URL 对请求形态比较敏感，改请求选项可能导致文件加载失败。

### 3.2 编辑状态

编辑内容同时写入：

- React state：驱动 CodeMirror 的 `value`
- `contentRef`：让保存回调拿到最新内容

两者必须保持同步。只更新 ref 会导致 CodeMirror 仍受旧 state 控制，保存或重渲染后用户看到的内容回退。

dirty 以当前正文是否等于最近读取或保存成功的基线正文判断；Undo 回基线会恢复 clean，并清除已落盘的旧草稿。CodeMirror 的 `doc.toString()` 将 CRLF / CR 规范成 LF，dirty 基线预先使用相同表示，避免撤销回原文后出现假草稿；恢复读取时仅换行表示不同的残留草稿同样可清理。原始正文 SHA-256 仍按读取结果计算，clean 的普通保存入口直接返回，避免快捷键无意义改写原文件；这不新增编辑后保留原换行符的能力。每次真实输入都会把 draft 标记为尚未安全落盘，并在 700ms 后更新 IndexedDB；tab 失活、组件卸载和 `pagehide` 会立即尽力 flush。写入失败时 dirty 状态保持，adapter 继续投影 `dirty` pin reason，并提示用户及时保存，不能把失败当成已持久化。异步 flush 会追上等待期间的新输入，只有当前正文版本真正落盘才标记草稿已持久化。正文仍有未保存修改时继续保留编辑器。旧资源 flush 使用原文档身份，不使用新 props 的资源身份。初次草稿读取及未选择的恢复状态禁止 clean flush 删除存量草稿，查看版本也不会重写存量草稿。

### 3.3 保存

当前保存链路使用专用内容更新接口：

1. 读取当前节点详情，核对文件身份和远端正文 SHA-256。关闭标签或换源时取消这次只读校验。已发出的节点详情或签名链接请求返回后，先检查取消信号再继续。
2. 校验通过后调用 `PUT /api/v1/nodes/:nodeId/content/conditional`，请求体包含 `libraryId`、`content`、`expectedStorageKey` 和可选 `contentType` / `storageProvider`。已发出的条件写入继续等待服务端结果。
3. 后端生成新的对象存储内容，并替换当前文件节点的 storage 绑定。
4. 保留节点 ID、文件名和目录位置不变。
5. 刷新目录树和当前 tab 的文件链接，但不触发 `reloadActiveTab`。

编辑器仅在[原始回执](../../src/features/file-explorer/services/text-save-receipt.ts)确认后通知其他窗口并更新保存基线。条件写入要求 HTTP 200、成功码、同库同文件、有效的新存储绑定及匹配的 UTF-8 字节数。零字节可省略大小。核对身份使用节点 ID 和资料库 ID，不依赖文件名或路径未变。提交前版本冲突按 409 处理。提交后回读失败或读到另一对象键时，支持该核对的服务端返回 500。此时与回执缺失或异常一样保留草稿，不自动重写。

右键新建空文件由[目录树创建流程](../file-explorer-file-viewer-boundary.md)选择存储位置，请求服务端一并创建节点、零字节对象绑定与操作回执。首次创建固定使用 `text/plain; charset=utf-8`，避免 `.ts` 被推断为视频。创建结果不明时核对原操作，客户端不再补写空内容或删除节点。这里的已有文本保存与另存为仍走各自入口。

保存时不应该重置当前 viewer 的局部阅读状态，例如选区、滚动、字号和自动换行。关闭再打开仍可在当前 auth runtime 内从 Warm snapshot 恢复这些状态；一次保存动作不能把正在编辑的界面当成重新进入。

保存成功后清除已提交 draft，并以已保存正文的新 SHA-256 作为后续编辑 baseline。如果保存请求进行期间用户继续输入，成功回调不能把编辑器回退到请求开始时的正文；新输入继续按已提交正文重新判断 dirty，并立即写成基于新 baseline 的 draft；即使请求期间 Undo 回请求前的旧基线，也仍保留为相对于已提交正文的未保存修改。返回已提交正文则恢复 clean。旧资源或旧加载代的迟到保存回执不改写当前文档的基线。

保存后的签名 URL 只能通过 `FileViewerContext.updateFileTabResource(tabId, ...)` 静默更新发起保存的现存 tab。该入口不改变 `activeTabId`，目标 tab 已关闭或 node identity 不匹配时直接 no-op；旧保存回调不能调用 `setFileUrl` 重新激活或创建 tab。保存期间后续编辑的 draft flush 返回失败时，只能提示“文件已保存但草稿尚未写入”，不能声称修改已经保留。

文件写入成功后，旧签名链接可能仍指向上一个对象。若申请新链接失败或返回空值，`savedLinkPendingRef` 让当前缓冲区保持 `busy`，避免休眠后从旧链接读回过期正文。后续保存取得可用链接或成功重新加载正文后解除这项保护。

不要把普通保存重新改成 `uploadLocalPathAndCreateNode + conflictPolicy: 'replace'`。那条链路只适合兼容上传替换，不适合作为编辑器保存的主路径。

### 3.4 另存为与下载

另存为继续在当前文件的资料库目录创建新节点。点击按钮或在编辑器聚焦时按 `Cmd/Ctrl+Shift+S` 后，先打开紧凑名称弹窗；确认后使用 Electron 暂存当前编辑正文，并以 `conflictPolicy: 'auto_rename'` 上传，名称冲突时由后端创建自动重命名副本。

[另存为表单](../../src/features/file-viewer/components/text-viewer/text-viewer-save-as.ts)固定源节点、库、账号会话和后端。一次提交固定正文和操作号，暂存文件由发起方在结束时清理。完成结果未明时，保留名称、正文摘要、父目录和原操作信息。同一表单内以相同名称和正文重试时只查原号，查无记录或超时都不再上传。改名或改正文视作新请求，改回原请求仍先核对。关闭、失活、切换资源或重启后不保留表单历史。重新打开前应先核对目录。已确认提交的同库同账号操作在切换资源时沿用发起时的正文，旧结果不清理新资源草稿。

保存入口在异步请求前捕获正文快照，并以同步 in-flight 门禁防止同一事件周期重复提交。普通保存与另存为共享门禁；下载独立防重入。正文加载中、加载失败或 viewer 非活跃时不能提交；草稿待恢复时可导出或另存为当前只读查看的版本，普通保存须先明确恢复或放弃；另存为弹窗在切换资源/活跃状态时关闭，每个实例使用独立输入框ID。旧资源保存的迟到回执不改写当前资源的草稿/dirty状态。

2026-09-09 补充组件回归：异步元数据等待期间切换文件仍保存原正文，同周期双提交只上传一次，非活跃弹窗关闭，加载期间禁止另存为/下载。win（ID 3）的合成文本已做暗色状态栏和名称弹窗只读检查，未在本轮执行真实上传或下载写盘。

下载是本地导出，不创建资料库节点。点击后必须调用 `saveDownloadFile` 打开系统保存窗口，再通过 `writeTextFile` 写入当前编辑正文。不能继续依赖 `<a download>` 直接访问对象存储签名链接：Electron 的外链处理和跨域响应可能让点击没有可见结果，而且旧链接内容也不一定包含尚未保存的编辑。

### 3.5 编辑区滚动条

沉浸风格的单栏编辑器和底部状态栏共用一个 14px 圆角面板。面板与窗口边缘、目录树和上方标签栏的间距均为 6px，底边与目录树对齐。编辑器在面板内滚动。分屏沿用窗格边框，Markdown 阅读模式保留顶部渐隐。

CodeMirror 的实际横纵滚动容器是 `.cm-scroller`。Text Viewer 在该容器上使用 `8px` 细滚动条、透明轨道和全局 `--app-scrollbar-*` 主题 token，并显式清除横纵滚动条交汇区背景。

滚动条样式保持在 `style.ts` 的 Text Viewer 作用域内，不添加全局 CodeMirror 或全局元素选择器，避免影响 PDF、漫画、图集等具有独立滚动模型的 viewer。

行号右对齐，至少预留两位宽度，数字前只留空白。CodeMirror 按全文总行数计算列宽，到 100、1000 行时各扩宽一位，删减行数时同步收窄。正文上下留白放在 `.cm-content` 内，行号栏右侧的 1px 分隔线从编辑区顶边连到底部状态栏。分隔线使用 `--app-border`，随宿主主题变化，关闭自身的颜色过渡。

光标换行时，正文、行号和折叠栏同步切换当前行高亮。三处都跳过全局背景色过渡，上一行立即恢复底色。

折叠栏和目录树使用同规格的 10px 圆角箭头与 22px 宽热区。折叠后箭头朝右，展开时朝下。文本查看器通过模块级 `foldGutter` 的 `markerDOM` 绘制，复用 CodeMirror 的折叠状态、点击处理和快捷键。

### 3.6 底部操作区

- 单行状态栏高 36px，操作按钮保留 28px 点击区。沉浸单栏宽度不足时，状态信息在按钮下方换行。
- 底部只显示当前字号数字，不提供加减按钮。桌面端的 `Cmd/Ctrl +`、`Cmd/Ctrl -` 和 `Cmd/Ctrl 0` 由 Electron main 固定应用壳缩放后，通过 `onViewerZoomShortcut` bridge 投影给当前活动 Text Viewer；非 Electron 预览环境保留 CodeMirror keymap 作为 fallback。
- Text Viewer 必须用 `active` 状态保护 zoom bridge 回调，避免同一库中后台保留的文本 tab 同步改变字号。快捷键只改变活动文档字号，不改变应用页面缩放。
- 状态栏在操作按钮前显示当前光标 `行:列`、`缩进 4 / 缩进 2`、`LF / CRLF / CR`、`UTF-8` 和字号；不显示翻译入口。缩进默认 4 空格，点击在 4 与 2 之间循环切换，同时配置 CodeMirror 的缩进单位与 Tab 显示宽度，影响后续 Tab、自动缩进及选区缩进，不改写已有正文或改变 dirty 状态。缩进按钮复用共享 hover、禁用和键盘焦点样式，保留 28px 热区。光标只在 CodeMirror 选区或正文变化时更新，换行符只在加载 / 草稿恢复时扫描正文，普通输入不能反复全量扫描大文本。
- 不在底部提供自动换行按钮；已有 session 中的自动换行状态仍按原 schema 恢复，避免局部 UI 调整破坏历史现场。
- 保存、另存为和下载使用 `16px / 1.25px` 的圆角线条图标。另存为和下载复用目录菜单的文件加号与下载路径，保存使用同规格的软盘轮廓。按钮保留 `28px × 28px` 点击区，悬停显示中圆角中性背景。
- 三个图标提示统一使用浏览器原生 `title`。可访问名称、文档状态、草稿操作和另存为提示使用当前语言。
- 保存仍是主操作，并继续受 dirty / saving 状态控制；另存为和下载只改变呈现形式，不改变原有业务链路。

### 3.7 Session 与 DraftStore

同一标签分别保存源码与 Markdown 预览位置。隐藏前捕获几何现场，切回时恢复。未保存编辑、未完成的草稿写入和待确认的恢复提示都阻止后台回收，即使本地草稿已落盘也不会主动销毁仍在编辑的缓冲区。见[文件标签省内存模式](viewer-session-state.md#51-hot已挂载实例)。

Text 的两类恢复数据必须分开：

- Warm snapshot 只保存 `selectionAnchor`、`selectionHead`、`topLine`、行内偏移、横纵滚动、字号、`indentSize` 和换行，不保存正文。缩进宽度按文件恢复；旧 snapshot 缺少该字段或值无效时使用 4，保持 schema 1 兼容。
- dirty content 只写 `ViewerDraftStore`。DraftStore 每个 resource slot 保留最新一份草稿，draft key 内保留其内容 revision，用于判断重新打开时是否冲突。

DraftStore 使用 IndexedDB，默认单草稿上限 5 MiB、单账号上限 50 MiB、保留 30 天。普通关闭 tab、资料库释放、退出登录和异常退出采用 hot-exit 语义，只卸载运行实例，不删除已落盘 draft；同一账号重新登录仍能恢复，其他账号因 key 隔离无法读取。用户明确选择“使用最新文件”、保存成功或确认删除节点后才清除对应 draft。软删除、彻底删除和清空回收站统一通过 `file-explorer/services/node-deletion.ts` 收口；只有后端删除成功后才清 draft 并提升资源写入 generation，使旧 Text 组件的延迟 cleanup 不能把已删除 draft 写回。

多个完整工作窗口可以查看同一文本。首个打开的编辑器通过 Web Locks 独占该资源的草稿槽。同一窗口重新挂载文本时，新编辑器等待旧实例完成草稿写入并释放编辑权，再检查占用；等待期间保持只读，界面不显示跨窗接手提示。其他窗口只读，可通过「在此窗口编辑」接手；原窗口有未保存修改、正在保存或正在恢复草稿时，先在原窗口完成操作。释放编辑权前等待待写入草稿落盘。持有方意外退出时，浏览器释放锁，其他窗口自动取得编辑权并读取最近一次已落盘的草稿。恢复仍经过原有的版本核对。跨窗口通知只传节点 ID，草稿正文保存在本机 IndexedDB。

主动登出或收到其他窗口切换登录账号的通知时，窗口在释放工作区或重载前尝试写入本账号的文本草稿。普通关闭和崩溃继续沿用上述 hot-exit 行为。

当前 `viewerSessionPolicies.text` 声明 Warm memory、Cold device、保留阅读位置和 `hasDraft=true`。可淘汰的阅读现场与独立 DraftStore 分开保存。

### 3.8 本机文本编辑

在[本机文件预览](../file-explorer-file-viewer-boundary.md#41-本机文件预览)中，用户选择或拖入的可写 UTF-8 普通文本可直接编辑。Markdown 和 HTML 按源码显示。文件标签上的圆点表示有未保存的修改，撤销回已保存版本会清除圆点。按 `Cmd/Ctrl+S` 或点击底栏保存才写回原文件。按 `Cmd/Ctrl+Shift+S` 可通过系统选择器保存副本，当前标签仍指向原件，原件的未保存状态保留。

- [本机文本服务](../../electron/service/local-file-preview-text.ts)核对窗口授权、文件身份、版本和原始字节。写入同目录临时文件后替换原件，保留 UTF-8 BOM、常用换行格式和普通 POSIX 权限。外部程序修改、替换或删除原件时会中止保存。此时可保留编辑内容另存副本，或放弃修改后刷新。原地编辑和副本的大小限制见[共享声明](../../src/shared/local-file-preview.ts)。只读文件、符号链接及多硬链接文件不直接替换。
- [本机编辑器](../../src/features/file-viewer/components/text-viewer/use-local-text-edit.tsx)按提交时的正文更新基线，保存期间新输入仍标为未保存。正文只保留在编辑器内存，既不上传，也不进入资料库的 IndexedDB 草稿。突发崩溃、强制退出或会话强制失效时，未保存内容可能丢失。
- [关闭检查](../../src/features/file-viewer/services/local-text-edits.ts)在关闭、刷新、主动离开工作区或退出时提供保存、不保存和取消。批量关闭时先收集选择，全部确认后再丢弃对应修改。中途取消不会清除先前选择不保存的内容，已经主动保存的文件不会回滚。

## 4. 边界

`text-viewer` 负责：

- 文本内容加载和编辑
- 编辑态、dirty 态和保存按钮状态
- Text session adapter、payload codec 和草稿恢复选择
- 保存后的目录树刷新通知
- 当前 tab 文件链接刷新

它不负责：

- 决定一个文件是否是文本文件
- 管理文件预览 tab 生命周期
- 在普通 workspace/session release 时删除持久草稿
- 定义后端节点覆盖规则
- 绕过主进程文件授权或资料库 API 直接写入存储

相关边界优先看：

- `src/utils/preview-file-type.ts`
- `src/features/file-viewer/components/file-dispatcher/index.tsx`
- `src/contexts/FileViewerContext.tsx`
- `src/features/file-explorer/services/file.api.ts`

## 5. 依赖边界

CodeMirror 相关依赖必须显式写在 `package.json`，不能依赖本地 `node_modules` 中偶然存在的 extraneous 包。

当前 text viewer 使用的关键依赖包括：

- `@uiw/react-codemirror`
- `@codemirror/view`
- `@codemirror/state`
- `@codemirror/language`
- `@codemirror/lang-*`
- `@codemirror/legacy-modes`
- `@fontsource/jetbrains-mono`

不要为了只读高亮引入 Shiki / highlight.js 作为编辑器主链路。它们更适合渲染代码块或静态预览；当前目标是普通可编辑文本编辑器，CodeMirror extension 才是主边界。

## 6. 验证方式

涉及 text viewer 高亮或编辑链路时，至少验证：

- 打开 `.ts` / `.md` / `.json` / `.py` 中至少一种官方 parser 文件，确认有高亮且可编辑。
- 打开 `.sh` / `Dockerfile` / `.toml` / `.diff` 中至少一种 legacy parser 文件，确认有高亮且可编辑。
- 打开 `.txt` / `.log` 等纯文本文件，确认不会白屏且仍可保存。
- Markdown 显式链接、裸 URL、自动链接分别点击后在内置浏览器新标签打开；验证 Cmd/Ctrl 点击、中键及键盘激活，关闭网页后返回原文件且未保存正文仍在。片段、相对文件路径及非 HTTP(S) 链接不能改变应用路由。
- 默认显示“缩进 4”；连续点击切换 4 → 2 → 4，Tab、回车自动缩进与选区缩进同步生效，切换本身不改写正文或标记 dirty；切 tab、关闭重开后按文件恢复选定宽度，其他文本文件保持独立。
- 编辑器聚焦时验证 `Cmd/Ctrl +`、`Cmd/Ctrl -`、`Cmd/Ctrl 0` 只改变文档字号，应用其他区域尺寸不变。
- `Cmd/Ctrl+S` 保存后 dirty 标记清除，目录树刷新，当前 tab 不丢失。
- 在长文本中设置光标/选区、滚到中段并调整字号/换行，切 tab、切工作区及真卸载后恢复现场。
- 编辑后等待 debounce，再关闭 tab、切资料库或重启应用；重新打开必须在文档内显示恢复选择，选择恢复后正文与 dirty 状态正确；后台文档不能出现全局恢复弹框。
- 修改远端正文后重新打开旧 draft，必须在文档内显示冲突提示；查看两个版本与导出不改写草稿，选择使用最新文件会清草稿，选择恢复不会静默保存覆盖。
- 分别用 LF / CRLF / CR 正文输入后 Undo 回基线，保存按钮禁用并清理旧 draft，普通保存快捷键不改写 clean 文件；初次 draft 读取未完成时卸载不能删除存量 draft。
- 保存请求期间继续输入，保存成功后新输入仍保留为 dirty draft，编辑器正文不回退。
- 保存请求期间切到其他 tab 时不被强制切回；关闭原 tab 时保存回调不会重新创建它。
- 模拟 IndexedDB 容量/不可用错误时显示持久化失败，dirty 状态不消失。
- 保存期间后续编辑的 draft flush 失败时，只提示文件本身已保存，不显示“后续修改已保留为草稿”。
- 底部状态栏显示准确的光标行列、换行符、UTF-8 和字号，不显示翻译图标、制表符控制或自动换行按钮；大文本输入时不因状态项触发逐字全量扫描。
- 保存、另存为和下载图标使用原生提示；验证禁用态、loading 态、中圆角 hover 和点击行为。另存为弹出名称确认并在当前资料库目录创建副本，下载弹出系统保存窗口且写入当前编辑正文。
- 在长行和多行文本中分别触发横向、纵向滚动条，确认滚动条轨道和右下角交汇区透明，滑块在亮色和暗色主题下可辨认。
- 亮色和暗色主题下 gutter、正文、选区和底部工具栏可读。

常规代码变更仍按 `docs/frontend-validation-matrix.md` 执行 `npm run lint`、`npm test` 和 `npm run build`。

早期真实样本已在 Electron 的 `win` 测试库完成跨应用重启恢复、revision 冲突两种选择、保存后草稿清理、保存期间继续编辑、保存期间切换 tab 和关闭原 tab 验收。IndexedDB 容量/不可用故障仍由单元测试与错误分支覆盖，不作为日常手工样本前置条件。

2026-10-21：恢复条、Undo clean、异步 flush 与保存中继续输入/Undo 的组件回归已通过；本轮新恢复条的 Electron 亮暗主题与后台 Agent 写入实机路径尚待验证，不沿用早期 Modal 验收结论。
