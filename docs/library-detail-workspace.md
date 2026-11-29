# Library Detail 工作区状态说明

macOS原生全屏时，左上角目录树开关使用10px左边距，退出后恢复红绿灯预留位。CSS消费平台层的`data-window-fullscreen`，同时更新开关、拖拽热区和侧栏折叠后的工具栏安全留白；页面不保存第二份全屏状态。IPC与生命周期见 [桌面平台](desktop-platform-architecture.md)。

更新时间：2026-10-14

适用范围：`src/views/library/detail/` 页面中的工作区显示模式、浏览器 tab、搜索模式、地址栏、缓存恢复，以及和文件预览/内置浏览器之间的切换逻辑。

## 1. 概述

`library detail` 不是一个单一页面，而是一个“页面级工作区容器”。  
它同时承载：

- 文件树侧栏
- 文件预览
- 内置 Agent 默认工作区（内部兼容状态名为 `search-home`）
- 内置浏览器
- 浏览器地址栏的下载按钮向下弹出气泡，与资源捕获面板独立开合。选择资料库目标时使用通用目录树选择器。任务归属与恢复见[浏览器下载链路](embedded-browser-architecture.md#53-下载导入链路)。
- 系统工作区视图（设置、个人主页、上传中心、回收站等）

因此这页最重要的不是某个局部组件，而是“工作区状态 owner”。  
当前这份 owner 仍然应该留在页面层，不要拆散到多个 feature 里各自保存一份。

## 2. 当前状态模型

工作区持久化模型定义在：

- `src/features/library-workspace/workspace-state.ts`

旧路径 `src/views/library/detail/workspace-state.ts` 只保留 re-export 兼容，不再作为新增调用方的依赖入口。

当前核心字段：

- `activeBrowserTabId`
- `browserInput`
- `browserModeOpen`
- `browserTabs`
- `searchDraft`
- `searchMode`
- `workspaceDisplayMode`

当前 `workspaceDisplayMode` 有 5 种：

- `search-home`
- `file-viewer`
- `browser`
- `tools`
- `system`

这个模型是页面级 source of truth，不是通用组件状态。

显式释放工作区由 `src/features/workspace-resource-release/` 统一处理：

- 普通离开资料库详情页时继续保存现场。
- 右键释放仓库、删除仓库成功、后续退出登录 / 401 登录失效等显式 dispose 路径不保存现场。
- dispose 期间 `library detail` cleanup 会跳过 `saveLibraryDetailWorkspaceState`，避免清理后又写回旧状态。

### 2.1 显式释放范围

工作区释放分两层：

- `disposeLibraryWorkspace(libraryId)`：释放单个资料库的前端工作区现场，用于仓库右键释放和删除仓库成功后的本地清理。
- `disposeSessionWorkspaces()`：释放当前登录会话内所有前端工作区现场，用于主动退出登录和 401 登录失效。

单库释放会清理目标资料库的 `library detail` workspace cache、文件预览 tab cache、目录树 snapshot / dirty marker、系统工作区临时状态、工具区 workspace state、pending media activation、目标资料库登记过的 embedded browser view，以及命中该 `libraryId` 的 MediaHub 音视频实体。session 释放会对上述前端工作区资源做全量清理，并通过 embedded browser 的 `closeAll()` 兜底关闭所有原生 view。

显式释放不清理以下内容：

- 后端节点、对象存储文件、数据库记录。
- 已同步到后端 `viewMeta` 的阅读 / 播放进度。
- 主题、语言、浏览器规则、cookie、密码、外部工具配置等用户偏好或隐私策略另管的数据。
- 上传中心、迁移中心的历史任务记录。

所有会在卸载 cleanup 中保存现场的模块，都必须在写入前检查 `workspace-resource-release` 的 dispose marker。marker 只用于阻止释放过程中的旧状态回写，释放结束后会在下一轮事件循环移除，普通切页仍应恢复现场。

## 3. 状态 owner 规则

### 3.1 页面层 owner

下面这些状态的 owner 都在 `src/views/library/detail/index.tsx`：

- 浏览器 tab 列表
- 当前激活的浏览器 tab
- 浏览器地址栏输入
- 搜索模式与搜索草稿
- 当前工作区显示模式
- 浏览器资源面板展开与宽度
- 书签栏展开与管理 UI
- 浏览器设置入口与 settings 标签页显示
- pending browser file open
- 送入工具区的媒体处理请求（普通资源 / HLS 计划）
- 从文件菜单送入工具区的插件命令打开请求（命令 ID 与捕获的节点 ID）；执行记录仍归 main，不放进页面缓存
- 系统工作区当前视图与关闭后返回模式

规则：

- 这些状态可以分给子组件消费，但不要把写入权分散出去。
- 子组件若需要改变模式、tab、地址栏，应通过页面层回调完成。

### 3.2 子组件职责

当前主要子组件职责：

- `DirectorySidebar`
  - 文件树与选择入口
  - 将当前资料库根节点 ID 独立投影给页面 owner；该投影不依赖用户先选择目录，供工具区保存目标和 Agent 上下文回退使用
- `AgentWorkspace`
  - 当前 `search-home` 的实际内容，持有 Agent 页面编排并消费 main 的会话投影
- `SearchWorkspace`
  - 旧搜索主页组件，当前 `search-home` 不再渲染它；保留文件不代表仍是工作区事实
- `EmbeddedBrowserPanel`
  - 浏览器显示载体，不拥有 tab 列表
- `EmbeddedBrowserResourcePanel`
  - 当前 active tab 的资源捕捉面板

其中最容易误判的是 `EmbeddedBrowserPanel`。  
它看起来像“浏览器组件”，但它不是 tab state owner，它只是“当前激活浏览器 tab 的承载面板”。

## 4. 显示模式规则

### 4.1 `search-home`

文件和系统视图共用的标签栏在 `file-viewer`、`system` 工作区显示；设置等系统视图没有文件 tab 时也保留自己的 tab。Agent、工具工作区不显示该标签栏，也不保留占位；暂不提供设置开关。隐藏标签栏不关闭已打开文件或系统 tab，不清空 tab 顺序或 Viewer 状态，返回文件或系统工作区后继续显示已有标签。工具工作区也不显示文件刷新按钮。

Agent模式的主工具栏隐藏刷新、长期记忆和新建入口，不再提供会话操作的DOM slot。300px会话目录支持单层组、按组分页；底部提供“会话管理”、带图标的“新建会话”“归档”和一个长期记忆图标。事件、busy条件与sessions/archives/memories管理模式仍归AgentWorkspace；LibraryDetail不保存会话状态副本。分组、归档与权限由本机main/SQLite持有，详见 [本机会话组与访问](agent-session-groups-and-access.md)。

表示当前显示内置 Agent 默认工作区，不显示文件预览、工具区、系统视图或浏览器页面。`search-home` 是兼容状态名，不得据此重新接回旧 `SearchWorkspace`，也不得新增并行的 `agent-home` 模式。

首次进入后，Agent 由 `RetainedWorkspacePane` 保留在同库工作区中；离开 `search-home` 只隐藏并设为 inert，返回沿用会话目录、输入草稿和滚动现场，不重播挂载动画。边界以 backend/account/library 为 key，离库或换身份仍卸载；可见性仅通过 UI Context 投影，不复制 Agent 会话。隐藏浮层与暂停视觉热路径的规则见 [Agent UI 契约](built-in-agent-ui-contract.md)。

进入 Agent 或从文件模式、管理视图返回后，会话目录在绘制前同步测量工作区宽度，直接显示常驻面板或折叠气泡。目录、聊天列、输入区和索引的布局过渡在首个可见帧稳定后启用。隐藏或卸载时取消待开启的过渡。

典型进入路径：

- 页面初始无 active file / 无 browser
- 点击主内容头部的主页 / 网格按钮
- 文件或系统模式在没有可恢复目标时回到默认 Agent 工作区

现有 `showSearchHome`、`searchMode` 和“搜索主页”tooltip 等名称属于旧兼容命名；修改相关 UI 时可以收敛显示文案，但不能改变 `search-home` 作为当前 Agent 落点的状态语义。

### 4.2 `file-viewer`

表示当前以文件预览为主工作区。

典型进入路径：

- 用户在目录树中打开文件
- 浏览器模式关闭后，若仍有活动文件，则 fallback 到 `file-viewer`

### 4.3 `browser`

表示当前工作区显示内置浏览器。

进入条件通常同时满足：

- `browserModeOpen = true`
- 有有效浏览器 tab，或正在创建浏览器 tab

页面里有一条保护规则：

- 如果 `browserModeOpen = false`，但 `workspaceDisplayMode` 仍是 `browser`，会自动 fallback 到：
  - 有 active file 时：`file-viewer`
  - 否则：`search-home`

这条规则保证“显示模式”不会比“浏览器真实开关”更激进。

### 4.4 `tools`

表示当前工作区显示工具区。

当前特点：

- 目录树继续保留在页面左侧
- 右侧主工作区切换为工具容器
- 工具自身的草稿和业务状态不回写页面层

当前工具包括：

- `AI 服务配置`
- `QQ 音乐歌词`
- `AI 字幕翻译`
- `媒体文件处理`
- `资源捕获处理`
- `插件工具`（手动执行已安装命令，详见 [M1](plugin-system-m1-manual-commands.md)）
- 已安装插件的独立工具页面（动态贡献、受控来源和目标、隔离业务交互，详见 [M2](plugin-system-m2-tool-workspaces.md)）；页面级 owner 不保存其原生实例或执行状态。

当前浏览器资源面板与工具区的分工：

- 资源面板负责：
  - 发现资源
  - 筛选资源
  - 解析 manifest
  - 复制下载计划
  - 把普通媒体资源或 HLS 计划送到工具区
- 工具区负责：
  - 长时间下载
  - 合并
  - 转格式
  - 保存到本地 / 内部

更详细的工具区规则见：

- `docs/tools-workspace.md`

### 4.5 `system`

表示当前工作区显示系统视图。第一版用于把设置、个人主页、上传中心、回收站、资源监测等入口放回资料库详情页右侧主内容区，避免全屏覆盖打断目录树、文件 tab、浏览器 tab 和后台媒体播放。

当前规则：

- 系统视图只在 `library detail` 右侧主内容区显示，左侧目录树继续保留。
- 系统视图按类型唯一；再次打开同一视图时聚焦已有 tab，打开不同系统视图时可以和普通文件 tab 并存在同一条工作区 tab 栏里，且支持和普通文件 tab 混排拖拽。
- 系统 tab 只和文件 tab 共用视觉容器，不进入 `FileViewerContext`，也不进入浏览器 tab 列表；系统视图状态仍由 `library detail` 页面层持有。
- 顶部第二个资源库 / 文件导航图标在 `file-viewer` 和 `system` 模式下均为选中态，与共享标签栏的归属保持一致；从 Agent、工具或浏览器打开设置等系统 tab 时，同步切换导航高亮。该高亮由显示模式直接推导，不新增状态源。
- 工作区 tab 的视觉顺序由 `library detail` 页面层统一维护；新打开的文件 tab 和系统 tab 都追加到最右侧，不能让文件 tab 与系统 tab 各自按不同默认分组插入。
- 拖拽中的空槽顺序由标签栏临时投影，只有浮层中心落在栏内才会调整顺序。栏外松手时浮层滑回原槽。栏内落位后向页面提交一次新顺序，文件标签跨过系统标签时也按落位后的文件相对顺序同步预览列表。
- 右键文件或系统标签依次显示「关闭」「关闭其他标签」「关闭全部标签」，栏内空白处仅显示「关闭全部标签」。批量关闭覆盖同一栏的文件和系统标签，文件逐项走原预览关闭入口以释放各自媒体和会话。关闭其他标签后激活右键指向的标签。
- 关闭 system tab 或点击系统视图内部关闭按钮后，优先回到打开前的工作区模式；来源不可用时按现有 fallback 回到文件模式或 Agent 默认工作区。
- 第一版不持久化 `systemWorkspaceTabs` / `activeSystemWorkspaceView`；刷新 / 重启后不会自动恢复到设置或上传视图。
- 切到文件、Agent 默认工作区或工具区时，已打开的系统 tab 不会被自动清空；用户需要通过 tab 的 `x` 或视图内部关闭按钮显式关闭。
- 浏览器模式仍使用浏览器自己的 tab 栏；切回文件 / 系统工作区后，普通文件 tab 和系统 tab 会重新显示在同一条工作区 tab 栏里。

入口规则：

- 资料库详情页左下设置按钮打开 `settings` system view。
- 资料库详情页右下头像打开 `profile` system view，并跟随目录树宽度停留在侧栏右下角。
- 个人主页直接展示头像和账号表单，不显示共享的「主页 / 管理头像、昵称和账号安全」头部及其分隔线，也不保留头部占位；工作区 tab 标题保持不变。密码项是单行操作入口，左侧标签与右侧「修改密码」按钮垂直居中，不预留输入框空位；旧密码、新密码仍在点击后出现的弹窗内填写。
- 上传中心和回收站按钮打开对应 system view；上传复用上传中心任务模块，回收站按当前资料库加载和操作。
- 资源监测打开 `resource-monitor` system view；资料库详情页会按当前 `libraryId` 展示单资料库物理存储分布快照、资源细分仪表盘和可见 / 回收站 / 孤儿对象占用细分；只读资源探针按 provider / 基础设施级别展示，不按资料库过滤；可显式记录一条历史样本，可跳转到存储设置、迁移任务，且可跳转到当前资料库回收站。
- 设置页里的标签管理、存储管理、浏览器打开映射是 `settings` tab 内部页面；进入后 tab 仍显示设置，内部返回箭头回到设置首页。
- 外观分类中的「主题预览」在同一设置 tab 内按需打开，仓库首页设置也共用；内部「返回外观设置」恢复外观分类。预览临时状态由原主题事务持有，恢复/返回/卸载取消自身预览，不写入已保存外观；进入预览离开外观编辑区，未保存修改按原离页规则取消。
- 设置首页采用左侧分类导航与右侧连续滚动内容，分为外观、通用、文件与存储、浏览器、插件、关于与更新。导航宽 140px，与正文相隔 24px，作为整体居中；正文宽度下限 600px、上限 860px。目录树拉宽或窗口缩窄后，正文到达下限即在右侧内容容器内横向滚动，不能继续挤压表单，也不撑大整个工作区；分类导航保持固定。分类按钮最小高度 32px、行间距 2px，保持 14px 字号。导航与正文共用工作区背景，不设独立侧栏底色；中间使用主题边框色的 1px 竖向分隔线，上下留白，导航按钮距线保留 12px。内容滚动条仍在工作区右缘。点击分类只滚动右侧容器，所有分类始终挂载；手动滚动同步高亮，不翻页或重建外观预览。设置视图不再显示额外的图标、标题和说明头部，左导航不随内容滚动。末尾按内容自然结束，仅留 24px 底部间距，不为分类置顶撑满一屏。分类位置是设置组件内的临时 UI 状态，进入内部管理页后返回该分类，不新增持久化或设置事实 owner。
- 仓库首页与资料库内设置共用上述内容组件，设置首页外层均填满可用空间，右侧单独滚动；窄容器下控件换行。管理详情页沿用现有布局，旧 `/settings` 兼容路由不扩展本轮新布局。
- 插件管理页本身不创建滚动容器：资料库内由 `SystemWorkspaceBody` 的设置模式滚动，仓库首页由 `LibrarySystemFrame[data-size='settings']` 滚动；这两个宿主容器都复用 `workspaceScrollbarStyles`，使插件管理与设置/主题预览使用相同的滚动条颜色。不要只给内部非滚动 `Page` 加样式而遗漏实际滚动层。
- 旧 `/settings`、`/profile`、`/upload-center`、`/libraries/:id/recycle-bin` 等路由继续存在，直到新视图稳定后再评估移除。

### 4.5.1 Legacy 全屏页面

旧全屏页面处于兼容状态，不再作为新功能的首选入口。它们保留的目的只是迁移期兼容旧路由、调试路径和少量直接访问场景；后续不要继续在这些页面上扩展新的主要交互。

当前标记为 legacy 的页面：

| 旧路由 / 旧入口 | 当前推荐入口 | 备注 |
| --- | --- | --- |
| `/settings` | 资料库详情页 `settings` system tab；仓库页右侧设置视图 | 旧设置页只作兼容。 |
| `/profile` | 目录树 / 仓库侧栏右下头像打开个人主页视图 | 个人主页内容应保持 workspace-native，不再依赖全屏 shell。 |
| `/upload-center`、`/transfer-center?tab=upload` | 资料库详情页 `uploads` system tab | 上传任务状态仍归上传中心模块，视图只是新的展示宿主。 |
| `/libraries/:id/recycle-bin` | 资料库详情页 `recycle-bin` system tab | 回收站必须携带当前 `libraryId`。 |
| `/settings/tags` | `settings` tab 内部标签管理页 | 从设置、ASMR、视频、音频、漫画等入口进入时都应带上下文落到同一套内容。 |
| `/settings/storage` | `settings` tab 内部存储管理页 | 后续和物理位置迁移、存储任务联动。 |
| `/settings/browser-file-mappings` | `settings` tab 内部浏览器打开映射页 | 不再作为独立全屏管理页扩展。 |
| 资源监测 | 仓库页 / 资料库页 `resource-monitor` system tab | 只读观察入口，不作为存储配置入口。 |

历史问题：

- 全屏路由会让用户离开当前资料库，目录树、当前文件、当前浏览器 tab 的上下文都被遮掉。
- 路由切换更容易影响视频 / 音频生命周期，过去多次出现打开设置、上传、回收站后媒体被暂停或回退小窗的问题。
- 上传、回收站、设置、标签等页面各自维护头部、安全区、宽度、缩放和弹框层级，导致同类问题需要反复补丁式修复。
- Electron BrowserView、弹框、toast、右键菜单和全屏 overlay 的层级关系更难稳定。
- 仓库页和资源页的系统入口位置不一致，设置、头像、上传、回收站在视觉上来回跳，增加了使用负担。

当前规则：

- 资源页系统任务进入 `library detail` 的 `system` 工作区，使用和普通文件 tab 共用视觉容器的 system tab。
- 仓库页系统任务进入仓库页右侧系统宿主，标题从“我的库”切到对应视图。
- 点击目录树 / 仓库侧栏的业务区域时，可以退出当前系统视图回到资源或仓库内容。
- legacy 路由删除前只保证不破坏旧访问，不再承接新的主路径能力。
- 等新宿主稳定一个周期后，再统一删除旧 route、旧 shell 和只为全屏页存在的样式补丁。

### 4.6 主内容头部模式按钮

资料库右侧主内容在亮色使用 `surface.panel`，暗色使用 `surface.app` 混合 20% 黑色。主工具栏在该底色上混合 `text.primary`，亮色为 8%，暗色为 16%，在两种模式下均与目录树材质拉开明度。文件与系统视图的标签栏底色跟随内容区，横向溢出的一侧以相同底色渐隐。内置文本编辑器激活时，标签栏、边缘渐隐与文本视图共同使用 `editor.background`。标签栏和内置浏览器地址栏均使用 1px 底边，颜色取 `border.default` 的 75% 不透明度。

主内容头部按钮只表达页面级工作区模式，不单独创造第二份状态：

- Agent 主页按钮在 `workspaceDisplayMode = search-home` 时高亮。
- 文件按钮只在 `workspaceDisplayMode = file-viewer` 时高亮；如果没有活动文件 tab，它会禁用，避免和 Agent 默认工作区产生同页但双入口的歧义。
- 归档返回按钮会替代文件按钮位置，但只保留绿色返回箭头，不复用模式按钮的 active 背景。
- 工具按钮在 `workspaceDisplayMode = tools` 时高亮。
- 浏览器入口进入浏览器后会被浏览器 tab 栏替代，不做常驻高亮。
- 系统视图进入后不再单独创建第二条 system tab 栏；同类 tab 唯一，不同系统视图和普通文件 tab 共用工作区 tab 栏，可混排拖拽，也可通过 `x` 关闭当前 tab。

### 4.7 主内容头部右侧：媒体控制中心

工具栏右侧（刷新按钮左侧）的乐符按钮是页面级"媒体控制中心"入口：

- 仅当 `MediaRegistry` 中存在已注册（即至少播放过一次的）audio / video entry 时才出现，空态隐藏。
- 进入浏览器模式后仍保留媒体控制入口；已播放的文件媒体不会因为切换到浏览器而暂停，后续浏览器内媒体接入时也走同一个控制中心入口。
- `file-viewer` 工作区在切到浏览器 / 搜索 / 工具区时只隐藏、不卸载；隐藏时会向 viewer 传递 `active=false`，让非前台快捷键和局部 portal 浮层收起，同时保留正在播放的 video DOM、audio viewer 注册关系和 `MediaRegistry` entry。
- `library detail` 通过 `LibraryWorkspaceControlsContext` 向 viewer 暴露极窄的页面级控制能力：视频宽屏模式临时折叠 / 恢复目录树，以及通过 `openWebUrl` 请求在内置浏览器新标签打开网页链接。目录树和浏览器标签仍由页面 owner 管理，viewer 不直接持有或持久化这些状态。
- 点击弹出 `MediaHubPopover`，列出当前所有注册项；每条支持 play/pause、点击进度条 seek、播放进度与时长展示、通过专门按钮跳到对应 tab，以及通过 `x` 按钮结束并移出媒体控制中心。
- "跳到 tab" 路径：点击行内跳转按钮后调用 `useFileViewer().activateTab(tabId)`，再调 `openFileWorkspace()` 切回 file-viewer 模式。
- "移除" 路径：不关闭文件 tab；audio / asmr 会清空 `globalAudioPlayer`，video 会 pause 并退出本次媒体注册，下次在原 tab 里播放会重新注册。
- 不再保留旧的"顶部 GlobalAudioMiniBar"——audio 跨 tab 不再叠加额外 UI。
- 不再保留"video tab 失活自动 pause"和"audio play 自动暂停 video"的互斥；多个视频可并行，音频可与视频并行。音频底座仍是单例 `<audio>`，所以同时播多首音频仍受单例限制（属预期范围）。

### 4.8 侧栏材质与主内容圆角

`DetailWrapper` 保持透明，右侧 `ContentArea` 将应用与 Semi 的页面背景统一投影到资料库底色，并裁切左上、左下圆角。侧栏材质由 `DetailWrapper::before` 单层绘制，覆盖实际侧栏宽度，并向右延伸一个圆角半径（最多 `12px`），承托两个圆角外的缺口；不能只画到分栏边界，否则会直接露出与侧栏不同的原生窗口底层。不得用整个页面外壳的不透明背景掩盖该缺口。

`ContentArea` 沿外轮廓使用 `border.strong` 绘制描边，常态为 0.5px，在分栏 6px 热区悬停或拖动时为 2px。两种粗细共用圆角并跟随目录树开合。描边只参与绘制，窗口边缘由外壳裁切，内容尺寸、分栏热区和原生网页视图的边界由原布局决定。目录树底部的个人头像直径为 26px，与底部图标按钮居中对齐。

背板、侧栏与圆角共用从目标宽度和最大宽度推导的静态 CSS 变量；各自在局部 width / border-radius 上以相同持续时间及曲线过渡，收起为 `0` 时背板和圆角同时归零，不新增宽度状态或逐帧 DOM 测量。不得在工作区祖先动画一个会被整片内容继承的变量，避免长会话与保留 Viewer 每帧样式失效。侧栏保留裁切和堆叠边界，主内容按绘制顺序覆盖背板，背板不接受指针事件。macOS 保留原生 vibrancy 与 `18px` 模糊，亮色叠加 `84%` 的 `surface.panel`，暗色叠加 `72%` 的 `surface.sidebar`。Windows 的非透明亮色回退将 `surface.sidebar` 混合 `82%` 的 `surface.panel`，暗色取 `surface.sidebar`。

修改这层布局时，核对亮暗主题、展开/收起、拖拽到最小/最大宽度、受限宽度恢复、原生全屏退出，以及 Agent、文件、工具、系统与浏览器工作区的交界处。

## 5. 浏览器 tab 规则

### 5.1 tab 模型

当前浏览器 tab 是页面内的轻量模型，字段包括：

- `id`
- `title`
- `url`
- `canGoBack`
- `canGoForward`
- `iconUrl`
- `iconSourceUrl`

它是 renderer 侧投影，不是 main 里的真实 view。

### 5.2 创建 tab

当前创建新 tab 的标准动作会同时做：

- 新增一个空 tab
- `setActiveBrowserTabId`
- `setBrowserModeOpen(true)`
- `setWorkspaceDisplayMode('browser')`
- `setBrowserInput('')`
- `setSearchMode('web')`
- 调 `window.electronEmbeddedBrowser.openTab(next.id)`

这说明“开 tab”本身就是一个页面级复合动作，不要把它拆成多个分散更新。

空 tab 没有真实网页 URL，刷新时应视为重新加载浏览器主页：保留浏览器工作区，清空地址栏草稿，显示书签栏和空页主题，不触发原生 `webContents.reload()`。

### 5.3 激活 tab

激活 tab 时，页面会同步更新：

- `activeBrowserTabId`
- `browserModeOpen`
- `workspaceDisplayMode`
- `bookmarkBarVisible`
- `browserInput`

并调用：

- `window.electronEmbeddedBrowser.activateTab(tabId)`

因此“切换激活 tab”不是只改一个 id，而是一次页面工作区上下文切换。

地址栏焦点不属于工作区状态同步的一部分。激活 tab、后退、前进、刷新或导航事件都不得主动 focus / select 地址栏；只有用户点击地址栏或空白页输入框时才进入编辑。导航期间的 loading URL 只更新 tab 投影，地址栏只在当前 active tab 收到 `ready` 状态时同步最终 URL，避免重定向或临时长 URL 在输入框里闪烁。

### 5.4 关闭 tab

关闭 tab 时当前逻辑会同步处理：

- 从 `browserTabs` 中移除
- 关闭活动 tab 时激活剩余的最后一个 tab
- 关闭最后一个 tab 时复用首次进入浏览器的空白页，显示书签栏并清空地址栏
- 更新 `activeBrowserTabId`
- 更新 `browserInput`
- 更新 `browserModeOpen`
- 更新 `bookmarkBarVisible`
- 清理 `pendingBrowserFileOpenByTabId`
- 调 main 关闭旧的真实 tab

规则：

- 不能只删数组项。
- 关闭行为必须同时处理 renderer 投影和 main 真实资源。

### 5.5 书签栏菜单与图标

书签栏文件夹和“更多书签”使用通用 `ContextMenu`，但会额外挂 `bookmark-folder-context-menu` class。
这类菜单的宽度应保持为受控展开：比基础菜单略宽，长标题用省略号截断；二级目录继承同一限制，避免 hover 后被长书签完整撑开。

浏览器 tab 和书签栏 favicon 在 renderer 里只直接渲染当前 CSP 允许的地址，例如 `data:`、`blob:`、同源或本地地址。
远程 favicon 需要先通过 embedded browser 主进程解析成 `data:image/...` 后再显示；解析完成前使用 fallback 图标，避免 renderer 直接触发 `img-src` CSP 拒绝。

## 6. 搜索与浏览器的关系

### 6.1 `searchMode`

当前搜索模式至少有：

- `files`
- `web`

它决定搜索框提交后，结果是进入文件搜索还是进入浏览器导航。

### 6.2 web 搜索提交

当 `searchMode = web` 时，搜索提交会：

- 确保存在一个 browser tab
- 打开浏览器模式
- 把工作区切到 `browser`
- 把输入内容交给浏览器地址栏处理

也就是说，`searchMode = web` 不是单纯的 UI 筛选项，它会改变整个工作区行为。

### 6.3 文件工作区返回

`openFileWorkspace()` 的行为是：

- `setBrowserModeOpen(false)`
- `deactivate()` 原生浏览器 view
- 无论是否存在active file，都切到`file-viewer`；无文件时复用AppMain的WelcomeView空态，有文件时继续已有预览。
- 顶部文件夹入口始终可点击，常态不因缺少文件tab而置灰，激活文件模式后才使用选中色；浏览器模式下的同一入口遵循相同行为。从文件空态打开并关闭系统视图时也返回文件空态，不跳回Agent。

这说明“回到文件区”本质上是工作区级切换，而不是只把浏览器组件隐藏掉。

## 7. 持久化与恢复

### 7.1 页面工作区缓存

当前工作区状态按资源库维度缓存：

- cache key: `library:${libraryId}`

行为规则：

- 进入页面时读取缓存，作为初始状态
- 关键状态变化后持续写回缓存
- 页面卸载时再次保存最新状态

被缓存的字段是：

- `activeBrowserTabId`
- `browserInput`
- `browserModeOpen`
- `browserTabs`
- `searchDraft`
- `searchMode`
- `workspaceDisplayMode`

### 7.2 非工作区字段的本地持久化

另有一些 UI 偏好单独存在 `localStorage`：

- 左侧栏宽度（默认 `250px`、最小 `240px`；macOS 折叠按钮常驻红绿灯右侧，Windows 则占用内容区左上角的红灯横向位置并保留独立可点击热区；当前显示宽度动画到 0 后，主内容头部按钮向左合流；合流动画由工具栏局部、不继承的 CSS 宽度变量驱动，第一行碰到折叠按钮后停住，URL 行和书签栏继续同速收拢；嵌入式浏览器原生 view 在同一动画窗口内逐帧同步 bounds，避免网页层抢跑；折叠不覆盖已保存的展开宽度；边界中心 `6px` 分隔线拖动时只按动画帧写 CSS 宽度，松手才提交页面状态与持久化，避免目录树拖动重渲染整个工作区）
- 浏览器资源面板宽度

这些状态不是工作区业务事实，更接近用户布局偏好，因此与 `workspace-state.ts` 分开是合理的。

目录树顶部右侧的搜索、展开下一层和收起按钮随侧栏共用可视宽度。按钮组与主工具栏共用 38px 行高、图标按钮样式和垂直中心线。标题栏采用独立的弹性拖窗留白，拖窗区域到按钮组左缘结束。按钮组随右边框移动，距分栏边缘保留 11px。侧栏收起后隐藏按钮，重新展开到位后恢复。收起提示随目录树焦点和选区显示当前范围。搜索框在主窗口上方水平居中，桌面端通过独立 Overlay 覆盖工作区。

工作区按当前库 ID 从资料库详情接口读取库名，显示在目录树滚动区的第一行靠左位置，与「标签」共用 13px 标题样式。库名、目录节点和标签共用纵向滚动区域。

「标签」区紧接目录树最后一行，纵向单列，标签名称沿用标题字号。点击「所有标签…」在同一列显示其余标签，接近列表底部时自动续页。续页失败后保留已显示的标签并结束本轮分页。点击标签在右侧打开共用工作区页签，页签图标为当前标签的 12px 色点，与左侧「标签」列表同尺寸，标题为标签名称。切换标签复用该页签，保留左侧目录树展开和选区。列表和紧凑网格按账号、后端和资料库记忆视图。所有标签结果网格共用本机尺寸偏好。当前网格使用 Cmd/Ctrl 加减键在 60、76、96、128、176、240px 六档预览尺寸之间切换，Cmd/Ctrl+0 恢复 60px。图标尺寸随档位调整。列宽比预览尺寸多 36px，卡片从左侧开始排布，行列间距为 7px。窄于单列时列宽随容器收缩。桌面端沿用查看器快捷键事件，应用保持 100% 页面缩放。根结果按标签 ID 和名称关键字分页。列表用折叠箭头原地展开普通目录、内置目录和归档，按需读取真实子项。列表中点击普通目录进入下一层，点击内置目录或可预览文件名称打开对应查看器。网格在透明表面按原比例显示图片缩略图，支持的纯文本与 CSV、TSV 显示实际内容的微型预览。PDF 在靠近视口时渲染第一页，缩略图最多 288×384 像素。文件大小已知时限 4 MiB，大小未知时限 1 MiB。超过限制、加密或读取失败时显示 PDF 图标，点击可打开完整预览。支持浏览器解码的常见视频显示首帧，使用与播放器同一套圆角轮廓的播放及暂停图标，单击在卡片中静音播放或暂停。卡片、窗口或工作区失焦，以及卡片滚出视口时暂停。预览随可见范围按需读取。文件夹、归档及其他缺少预览的文件使用随档位缩放的类型图标，默认 34px。色点在文件名前，名称过长时单行省略。右键「打开」可进入原有查看器，非视频文件也可单击打开。网格中单击文件夹选中，双击进入下一层。列表和网格的工具栏共用面包屑，进入目录后显示标签色点和实际走过的目录名。点击色点返回标签根页时清空顶部路径，恢复根页的筛选、展开、选区和滚动位置。目录树等入口修改标签后，若本次浏览由失去当前标签的节点进入，则确认绑定变更后退回标签根页，并从根结果中去掉该节点。各路径按钮的悬停和焦点状态使用中圆角。目录内点路径上的目录名，可回到上层或重新进入已访问的下层，并恢复该层浏览状态。进入另一分支时更新后续路径。浏览位置由标签页持有，资料库路由保持当前页。内置目录的右键「打开原始目录」在列表与网格中都可进入目录。切回标签页签可继续浏览当前目录。「在目录树中定位」展开并选中节点，「移除此标签」更新当前绑定。

## 8. 和浏览器资源面板的关系

浏览器资源面板当前是“浏览器工作区的附属面板”，但它自己的显示宽度和展开状态是页面层管理的。

目录树、浏览器资源面板、工具导航和工具内部局部分隔线通过带 token 的文档拖拽会话协调 cursor 与 user-select。每个 owner 只释放自己的 token；调用目录树快速折叠、切换工作区或卸载某个工具时，不得直接清空其他分隔线仍在使用的全局拖拽样式。

Agent 模式额外限制目录树最大宽度，为右侧工作区保留至少784px；左气泡模式的最窄预算为640px聊天栏、52px索引区、72px左气泡区、12px右边距及8px滚动条。页面owner通过ResizeObserver读取实际DetailWrapper宽度，在进入Agent、窗口改变和恢复已保存目录宽度时重新限制可见宽度；不按整个窗口的80%单独决定Agent布局。拖动仍只按动画帧预览CSS宽度，使用缓存的上限，不逐帧扫描DOM或重渲染整页；松手先取消待执行帧并同步写入最终预览宽度，再提交状态及保存用户调整，避免最后一帧被清理丢失。SidePanel的CSS max-width同时执行该上限，防止恢复动画的旧宽度暂时挤压正文。响应式限制不覆盖保存的展开偏好，空间不足以同时容纳240px目录树和Agent时暂时隐藏目录树，空间恢复后可恢复原宽度；其他工作区继续使用原80%上限和实际容器边界。

主目录树展开/折叠直接执行180ms、linear的局部width动效，树宽、背板、工具栏局部宽度和内容圆角共用该时长与曲线；会话目录的独立停靠曲线不受影响。页面原有`sidePanelCollapsed`仍是唯一折叠意图，不再等待Agent会话目录退场或回传完成token。`useSidePanelMotion`仅等待SidePanel自身`width`过渡的Web Animations finished，并在完成或取消后复查替代过渡，为Composer测高、会话目录尺寸发布和临时拖拽清理提供pending投影。树过渡期间向Agent提供最终可用宽度：折叠时为完整DetailWrapper宽度，展开时扣除受限的目录树宽度。普通宽度调整由React提交开始CSS过渡，避免提前写DOM使渲染消耗动画首帧；pending由当前目标与已完成投影直接推导，避免额外触发整页状态更新后才进入等待。文件、浏览器、工具和系统工作区沿用原有树开合路径。

AgentWorkspace默认选择右侧会话目录，用户通过头部拖拽或ArrowLeft/ArrowRight改变选侧；主目录树展开与折叠均允许选侧，开合不重置选择、不自动打开浮框。左框自左侧基线向右拖离至少150px可移右，右框自右侧基线向左拖离至少150px可回左，短拖吸附回原侧；目标侧空间不足也保留选择并显示该侧气泡。同库保留工作区期间选择持续保留，离库或换身份随实例清理。左侧常驻至少需要1048px工作区宽度，低于该阈值显示左气泡；右侧宽于1246px才常驻，否则显示右气泡。拖动过程中不改变聊天、Composer或索引占位；移右后索引回到工作区左边，左侧常驻时右移324px，左气泡时右移72px。占位直接消费同一data-docked-left/data-compact投影，不新增索引状态。

双向交接保留两侧目录DOM和共用会话投影：源框立即隐藏并设置aria-hidden/inert，可见的目标框先接管实际松手坐标、top、height和列表scrollTop，下一requestAnimationFrame才开始吸附；右框恢复右边距12px及480px高度，左侧常驻框恢复左/上边距12px及铺满高度。拖拽交接的目标侧为气泡模式时保留打开浮框，关闭后才显示同侧气泡；单纯空间变化使常驻框进入气泡模式时自动收起并保留选侧。焦点交给可见目标框标题。两侧气泡打开的浮框均为480px高，溢出在列表内部滚动。水平吸附440ms，独立停靠时top和height沿用374ms布局过渡；主目录树width过渡期间只保留会话目录的transform、opacity与visibility过渡，top和height直接应用。目录树过渡期间或工作区隐藏时禁止新发起目录头部拖动及停靠，清除临时交接；反向、关闭、响应式模式变化和卸载均取消待执行帧，避免过期位置或焦点恢复。左气泡给左侧预留72px、右侧保留12px，索引到正文的安全inset固定为52px，按8px滚动条预算时保留44px索引及两侧各4px间隔，更宽滚动条按实际测量收敛正文位置；其他模式保持64px inset，正文下限640px和工作区下限784px不变。完整目录交互见[Agent UI契约](built-in-agent-ui-contract.md#91-composer-与模型选择)。

工具栏的局部 `--toolbar-side-panel-width` 注册为 `inherits:false`，与树宽使用相同的目标、时长和曲线，保留按钮到达标题栏安全区即停止合流的轨迹；原生全屏切换的安全区常量立即生效，不参与 padding 过渡。Agent 时间线按规范输入引用 memo，页面文件打开/目录刷新回调保持稳定，避免每次动画阶段提交重新构造整段工具与聊天内容；数据、审批/交互 busy 状态、回调或内部展开变化仍正常更新。正文与Composer列宽直接在width及居中margin中使用同一`agentColumnWidth`表达式，含100cqw的宽度不经可继承CSS变量传递给整段内容。

正文与Composer平时只过渡左右padding，主目录树width过渡期间取消该padding过渡，避免与树宽同时启动几何过渡。Composer测量暂停条件包含树动画和目录树手动拖宽；暂停时宽度驱动的自动测高在读取clientWidth前返回，`useAgentComposerDockMetrics`在读取浮层高度与滚动条宽度前返回，结束或取消后补测。Composer测量仅在工作区可见且非管理模式时启用，重新显示后补测；真实草稿编辑及管理页返回仍即时测高。手动拖宽只暂停Composer测量，会话目录继续发布响应式模式与占位，不能冻结为拖动前的宽度。

树过渡期间，页面提供最终工作区宽度供Agent预判所选侧的常驻框或气泡模式；ResizeObserver仍持续更新局部几何ref，目录树过渡期间只暂停React尺寸投影，结束后重新测量一次。阶段结束首个提交使用最新几何ref，避免撤销最终宽度投影时因冻结旧尺寸反切模式；拖动夹紧及吸附始终使用实时几何。窄窗布局切换期间正文/Composer保留640px下限，放不进当前占位时锚定真实右边界，保证右侧正文及发送区不被裁切；空间足够时继续居中。

当前规则：

- 资源面板只在浏览器工作区中有意义
- 面板的显示宽度按 library 维度持久化
- 面板进入浏览器工作区时默认折叠，是否展开只保留当前页面运行时状态

这说明它属于“页面布局状态”，不是 `embedded-browser` feature 自己的全局状态。

## 9. 高风险改动点

后续改动以下地方时，必须额外小心：

1. `workspaceDisplayMode` 和 `browserModeOpen` 的关系
原因：这两个字段相关但不等价，最容易改出互相打架。

2. `browserTabs / activeBrowserTabId / browserInput` 的组合更新
原因：这三者在 tab 创建、激活、关闭时必须同步，不适合拆成分散副作用。

3. 缓存恢复逻辑
原因：一旦恢复逻辑和运行时规则不一致，很容易出现“页面一进来状态就飘”。

4. `pendingBrowserFileOpenByTabId`
原因：这是页面层和浏览器打开文件流程的衔接状态，清理不完整会把旧请求带到新 tab。

5. 资源面板布局状态
原因：这是工作区布局偏好，不要混进业务状态 owner。

## 10. 维护规则

出现以下变化时，必须回写本文：

- 新增或删除工作区显示模式
- `searchMode` 语义变化
- 浏览器 tab 创建/激活/关闭规则变化
- 工作区缓存字段变化
- 浏览器资源面板归属变化
- `library detail` 被进一步拆分出新的页面级状态 owner
- `MediaRegistry` 注册者变化（新增 viewer 类型、变更 entry 标识或行为语义）

## 11. MediaRegistry 状态 owner

媒体控制中心使用一个独立的 renderer-only 注册表 `MediaRegistry`：

- Provider：`src/contexts/MediaRegistryContext.tsx`，挂在 `FileViewerProvider` 内层，作用域与一次 library detail 进入对齐。
- Context value 与类型：`src/contexts/media-registry.context.ts`。
- 消费 hook：`src/hooks/useMediaRegistry.ts` 暴露 `useMediaRegistry()`、`useMediaEntries()`、`useRegisterMediaEntry()`。
- 当前注册者：
  - 统一音频 viewer（裸音频、普通音乐文件夹和音频归档，`kind: 'audio'`，仅在 owns globalAudioPlayer 且 `hasStarted` 时注册）
  - `asmr-viewer`（`kind: 'audio'`，同上但 ownerType 为 `'asmr'`）
  - `video-viewer`（`kind: 'video'`，本 tab `<video>` 至少播放过一次后注册）
- entry 关键字段：`entryId`（`<kind>:<tabId>` 格式）、`tabId`（用于跳转）、`title`、`isPlaying`、`currentTime`、`duration`。
- 注册表还保存每个 entry 的 `play` / `pause` / `seek(time)` / `dismiss()` 回调；这些控制回调只存在于 registry 内部，不进入可订阅快照。
- `useRegisterMediaEntry` 会把 `currentTime` / `duration` 归一到整秒再更新注册表，避免 audio/video 高频 `timeupdate` 造成页面级广播抖动。
- 注册表只持有索引和回调，不持有 `<audio>` / `<video>` 元素本身。
- 每个 viewer 必须在挂载且"曾播放"后才注册，关闭 viewer / unmount / 用户点击媒体行 `x` 时清理。
- 浏览器内嵌页面（main 进程的 `WebContentsView`）的媒体不在本 registry 范围内。

`globalAudioPlayer` 同时接入浏览器 `navigator.mediaSession`：

- 作用范围只覆盖 audio / asmr 这条全局音频播放器，不覆盖多实例 video，也不覆盖 embedded browser 内网页媒体。
- 系统媒体信息里的标题来自 `globalAudioPlayer.trackName`，普通音频由文件名推导，ASMR 由当前播放节点显示名推导。
- 系统媒体键 / macOS Now Playing 支持 play、pause、seekforward、seekbackward、seekto；进度通过 `setPositionState` 按秒同步。
- `globalAudioPlayer.clear()` 会清空 MediaSession metadata 和 playbackState，避免系统媒体控制器保留过期条目。

后续如果继续治理这页，优先方向应该是：

- 固定“哪些状态是页面 owner，哪些只是子组件消费”
- 把浏览器、文件预览、Agent 默认工作区之间的切换规则继续显式化
- 避免把页面级复合动作拆成多个互相不知道对方的局部 `setState`
