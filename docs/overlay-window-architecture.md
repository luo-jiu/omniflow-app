# Overlay 窗口架构与迁移规范

更新时间：2026-10-19

适用范围：`omniflow-app` 的跨 renderer 浮层子系统(overlay BrowserWindow),及其承载的弹框 / 右键菜单 / 气泡等迁移流程。

---

2026-10-13 当前契约：外部获准窗口上的无尾杆主题色圆角箭头与柔光由 main-only `window-indicator.ts` / 固定原生 helper 承接，不使用交互 `overlay BrowserWindow`。helper 采用 `.accessory`、borderless `NSPanel(.nonactivatingPanel)`、普通 `.normal` / layer 0、no-key / main 和点击穿透；不调用 `finishLaunching()`，以有界自身 AppKit 事件泵维持窗口。透明注册后复验位于目标上方，夹层须元数据完整且与整个表面无交集，再绘制并随遮挡。已知同窗 `orderChanged` 仅可清空绘制并 orderOut、复验后重排同一面板，150ms / 滚动一秒 4 次上限；身份、元数据、前台或非普通夹层异常及超限均关闭。原 main runtime 持有当前 Run 的视觉租约，1 秒心跳、2.5 秒失联关闭，同窗更新须透明复验与严格 ACK。900ms lead-in 后保留窗口，仍按原授权复验目标、owner、最新观察和能力再输入。`computer.hidePointer` 只收视觉，保留共享和观察，不放权其他动作；结束 / 取消 / 换窗 / 目标或不可恢复层级失效均有界清理，跨 Run pending 退出和未知关闭门禁仍不可绕过，迟到 exit 不解除门禁。原生箭身 / 描边 / blur 同比 0.75、可见箭身约 16pt，原整数 35×35 / 小数至多 36×36 安全表面、精确尖端、四向镜像及完整原窗包含保留。没有可见标签或拖拽轨迹；独立目标截图继续使用 desktopIndependentWindow 与 showsCursor=false，另一 helper 的 NSPanel 不自然采入，本轮不改显示器捕获。不新增 overlay 请求、renderer 执行入口或业务 owner。main 只在启动 / update 从既有可信外观缓存读取 accent.default，不走交互 overlay 订阅或新增主题 owner；静止图案不保证即时改色。聊天缩略图仅显示原 PNG，大图才使用有界内部 SVG（原 PNG image 加三个固定路径）显示 0.75、约 16px 的可信计划指针，不接受任意 SVG；Semi width / height 缩放、控件、Esc 与焦点恢复保留。上一轮圆角样式漏验比例与放大锯齿，不作为本轮通过证据，本轮范围见矩阵；外部窗口层级 / 生命周期未新验；历史 R 保留，drag 未通过。下述交互弹框接管鼠标、绑定自有主窗口，不适用于外部指示器；完整生命周期与冻结目标约束见[鼠标意图指示器](agent-computer-use.md#鼠标意图指示器2026-10-12)。

## 1. 背景与动机

2026-10-19 Computer Use 的自身目录菜单关联：请求身份仍由 `overlayWindowIpc.ts` 的 `currentRequest / queue` 唯一持有。其 main-only 只读投影包含请求代数、原 sender frame 与 host 代；Agent runtime 仅关联获准主窗当前的 `directory-context-menu`。controller 的显示恢复 spec 不成为第二套授权 owner，不新增 renderer 执行 IPC。原 sender / host 导航、崩溃、关闭及请求更新撤销旧引用；切库由目录组件既有取消生命周期处理。精确关联的 AX 观察 / 截图和一次右键的配对释放交接见[自身右键 Overlay 关联](agent-computer-use.md#自身右键-overlay-关联2026-10-19)，它不放行同 PID 其他窗口。目录菜单 ARIA 与普通点击仍由通用 ContextMenu / 原业务 owner 持有，hover 子菜单不因声明 role 就被视为已验证的 AX 打开能力。

同一 main-only access 另提供按原请求 token 精确取消的入口，复用既有 cleanup、cancel 结果、dismiss 与队列推进；它不接受 renderer 命令。Computer Use 仅在 native 对完整关联子树证明唯一最外层菜单、动作前重扫仍一致，并由 runtime / provider 再次核对租约、请求及 frame 后使用，不能只因同 PID、截断后仅一项或存在 Overlay 就调用。该入口补足当前 Chromium 宣告但不执行的 AXCancel；普通菜单选择仍由真实 AXPress 和原 renderer 业务 owner 处理。

嵌入浏览器通过 `targetWindow.contentView.addChildView(WebContentsView)` 挂载（见 [EmbeddedBrowserViewHosts.show](../electron/service/embeddedBrowserViewHosts.ts)）。`WebContentsView` 是 OS 级原生视图,绘制在 renderer DOM 之上。

这导致一个**无法靠 z-index / React portal 解决**的问题:

- 主窗口 renderer 里的 Semi `Modal` / `Popover` / `Popconfirm` / 自研浮层
- 以及 `src/utils/popup-container.ts` 的 `getAppPopupContainer()` 返回的挂点(`#app-overlay-root` / `#root` / `document.body`,全部在主窗口 `document` 内)

**只要弹框的可视区矩形与浏览器视图矩形重叠,就必然被遮。** 用户触发上传确认、右键菜单、删除二次确认等操作时,按钮被浏览器视图挡住又点不到,周围又被 mask 置灰,只能按 ESC 取消。

业内参考实现(Discord、Slack、Figma Desktop、`electron-overlay-window`)已收敛到同一答案:

> 一个**长期存在的、透明的、跟随主窗口的子 `BrowserWindow`**,配**声明式 IPC + 组件注册表**,承载所有需要覆盖原生视图的浮层。

本项目的 overlay 子系统就是这个答案的落地版本。

---

### 浏览器副窗的下载和网站信息气泡

打开气泡时，工作区提交副窗 ID、资料库 ID 和按钮在副窗视口中的位置。桌面层验证发件主 frame 和当前库，在其登记的副窗上显示透明浮层。下载和网站信息使用各自固定的气泡类型，复用窗口、主题、语言和请求生命周期。网站信息面板展示主进程提供的安全状态，Cookie 管理和设置命令由打开气泡的工作区执行。[窗口服务](../electron/service/workspaceWindowServices.ts) · [下载按钮](../src/features/embedded-browser/downloads/components/BrowserDownloadsToolbar.tsx) · [网站信息按钮](../src/features/embedded-browser/site-info/BrowserSiteInfoButton.tsx)

### 浏览器收藏位置

收藏成功后，`browser-bookmark-saved` 在星标下方展示「更改位置」。主窗和分离窗均在当前网页上方打开浮层。用户可以在同一浮层内选择书签目录，确认后由发起窗口将新建的书签移动到选定目录。浮层只接收可选的目录树和星标位置，关闭时保留已经收藏的书签。[收藏浮层](../src/views/library/detail/BrowserBookmarkSavedSurface.tsx) · [窗口服务](../electron/service/workspaceWindowServices.ts)

### 浏览器保存目录

缓存捕捉、普通下载和资源捕获的「保存资源」共用 `browser-library-picker`。捕获保存弹窗还支持本地目录，系统目录选择器挂在当前弹窗上，最终确认后由发起窗口执行保存。目录树、网格、路径和存储桶选择显示在发起窗口的透明浮层里。网页的原生视图保持挂载，弹框关闭后可以继续操作同一页面。

浮层按需向工作区读取当前资料库的根目录、展开目录和上次使用的路径。工作区只接受这次已列出的目录，使用自己的目录数据还原保存路径。缓存保存还要求工作区验证所选存储桶。每次读取或验证都绑定本次浮层和发起窗口，取消、切库或关闭窗口后丢弃迟到的结果。捕捉、合并和上传沿用原工作区的保存流程。

### 地址栏历史候选

输入、方向键、Tab 和输入法组合由原地址框处理。空白标签中的候选可以直接叠在工作区上。活动网页由原生 `WebContentsView` 显示时，工作区使用一次性票据打开透明、无焦点的子窗口。主进程按页签归属选择实际主窗或分离窗为父窗口，将候选矩形从父窗的 CSS 像素换算为屏幕坐标。面板使用独立的四角中圆角轮廓。打开和筛选候选时，书签栏和网页视口维持原有位置。

工作区持有候选数据，在子窗口内渲染列表。子窗口只覆盖候选面板附近的区域，点击候选在原标签打开网址。行尾的删除按钮由同一工作区处理，焦点仍在原地址栏。面板外的网页继续接收点击。失焦、切换标签、窗口销毁或账号解绑时释放窗口。主进程只受理工作区顶层 frame 发起的浮层请求，并复核其账号会话、标签与网页宿主。[浮层宿主](../electron/service/browserAddressPopup.ts) · [地址栏交互](../src/features/embedded-browser/components/BrowserAddressCombobox.tsx)

## 2. 架构全景

### 2.1 窗口

- overlay 是一个子 `BrowserWindow`,`parent: mainWindow`,`transparent: true`,`frame: false`,`skipTaskbar: true`,`hasShadow: false`,`focusable: true`,`show: false`(启动时不可见,第一次有 spec 才 show)
- 默认 `setIgnoreMouseEvents(true, { forward: true })` 让所有点击穿透到主窗口
- 有浮层时关穿透(接管事件),浮层关闭后恢复穿透
- bounds 跟随主窗口的 `getContentBounds()` 同步,用 `setContentBounds()`(比 `setBounds` jitter 更小)
- 主窗口生命周期事件全部显式监听(`parent` 选项跨平台行为不一致):

| 主窗口事件 | overlay 动作 |
|---|---|
| `move` / `resize` / `maximize` / `unmaximize` | `syncBoundsFromMain()`(coalesced 到下一 tick) |
| `enter-full-screen` / `leave-full-screen` | 立即 sync + 300ms 后再 sync 一次(mac 全屏动画延迟) |
| `minimize` / `hide` | overlay `hide()` |
| `restore` / `show` / `focus` | 下一 tick 检查主窗口仍可见且聚焦，有活跃浮层时恢复显示、置顶并归还焦点；不重发 spec，不重挂载表单 |
| `close`(或 closed) | `overlayController.destroy()` |
| `screen.on('display-metrics-changed')` | `syncBoundsFromMain()`(多显示器兜底) |
| `app.on('before-quit')` | `overlayController.destroy()` |

### 2.2 IPC 契约

| channel | 方向 | 类型 | payload |
|---|---|---|---|
| `overlay:open` | 主 renderer → main | `handle` | `{ requestId?, type, props }` → `Promise<result>` |
| `overlay:update` | 主 renderer → main | `handle` | `{ requestId, props }` → `Promise<boolean>` |
| `overlay:cancel` | 主 renderer → main | `handle` | `{ requestId }` → `Promise<boolean>` |
| `overlay:host:resolve` | overlay → main | `on` | `{ requestId, result }` |
| `overlay:host:dismiss` | overlay → main | `on` | `{ requestId, reason }` |
| `overlay:host:show` | main → overlay | `send` | `{ requestId, type, props }` |
| `overlay:host:update` | main → overlay | `send` | `{ requestId, props }` |
| `overlay:host:dismiss-from-main` | main → overlay | `send` | `{ requestId }` |
| `language:get` | overlay → main | `handle` | `Promise<{ locale, revision } \| null>` |
| `language:changed` | main → overlay | `send` | `{ locale, revision }` |

一次性 `openOverlay` 的 `requestId` 仍由 main 生成。需要渐进更新 props 时，`openOverlaySession` 在主 renderer 生成 UUID 并随 `overlay:open` 传入，使调用方在长 Promise 结算前可以调用 `updateProps`。main 只接受原始 sender 对当前或排队中同一请求的更新；请求结算、超时或 sender 销毁后更新返回 `false`。overlay host 对相同 `requestId` 只替换 props，不重建当前 overlay 请求。

`openOverlaySession.cancel()` 只允许原 sender 取消同一 requestId 的当前或排队请求，并将原 result 结算为 cancel；已结算或其他 sender 的请求返回 false。当前请求取消时关闭浮层并推进队列，取消排队请求不影响当前浮层。业务组件卸载或账号 / 资料库作用域失效时必须主动取消自己持有的会话。OverlayHost 按 requestId 设置组件 key：同一请求的 props 更新保留草稿，新请求重建草稿和提交锁。

`ipcMain.handle('overlay:open')` 的 handler 返回一个长 Promise，main 在收到 `overlay:host:resolve` 时 resolve 这个 Promise，作为 `invoke` 的返回值回到主 renderer。

**并发策略**:串行队列,`currentRequest` + `queue`。并发 open 调用会排队等前一个结算后才显示,不支持栈叠(MVP)。

窗口 controller 保存当前显示 spec 的身份，仅用于窗口恢复，不拥有请求结算。Cmd+Tab 返回时恢复仍未关闭的属性窗口，避免隐藏属性继续占用队列而使右键菜单无响应。dismiss、idle 和 destroy 清除该身份；异步等待 renderer ready 后必须复验身份，防止过期浮窗重新弹出。应用失焦时不抢回焦点。

**清理保障**:每个 pending 挂 `senderContents.once('destroyed', ...)` 和 10 分钟 timeout;overlay 进程崩溃时 `resetAll()` 把所有 pending reject,恢复 click-through。

### 2.3 主 renderer 侧 API

Overlay 目录菜单的基础动作已由 B1 改用稳定命令 ID，返回字段为 action 字符串；主 renderer 使用原节点上下文执行适配。旧动态模式/排序动作兼容规则见 [B1 贡献入口](plugin-system-b1-contributions.md)。

macOS 的目录树节点、根目录空白处与文件页签通过 `directory-menu:open` 和 `directory-menu:cancel` 使用系统菜单。主进程只接受主窗口顶层 frame 的请求。一级操作字段 `actionIcon` 只接受随应用发布的线条图标标识，内置目录类型图标使用原有类型与主题标识。一级 `file-label-palette` 菜单项只携带固定标识和选中预设键 `checkedPresets`。主进程为本次弹出生成一次性标识。macOS 14 及以上的 AppKit 适配器在菜单构建时识别该色板，用系统标签颜色创建横排行，并将点击转回原菜单项。选择、取消或更换菜单时解除关联。原生模块不可用时，Electron 用共享标签色点图像呈现横排。较早版本的 AppKit 以「标签颜色」子菜单列出七种颜色。任一色点图像生成失败时也使用这个带文字的系统子菜单。缺少原生菜单桥接或原生请求被拒绝时，主窗口改用 `directory-context-menu` Overlay。

内置类型菜单的图标样式接收 `material`、`outline` 和简约线条的固定标识。简约线条原版为 `minimal-light` 和 `minimal-dark`，其他样式使用 `minimal-colored-outline-`、`minimal-soft-fill-`、`minimal-full-fill-`、`minimal-inner-tint-` 前缀，后缀为 `light` 或 `dark`。主 renderer 从当前外观快照的图标选择和解析后的明暗模式取得标识。原生菜单和 Overlay 共用简约线条的固定 SVG，支持随未保存的外观预览同步选取类型图标。

原生弹出时只传主窗口和定位坐标，保持 macOS「服务」、书写工具和自动填充关闭。请求、点击和取消仍通过原顶层 frame 校验。

音乐列表、普通图片、普通 ASMR、漫画 / ASMR / 视频归档及图集内置类型复用这套原生菜单通路。各查看器用打开时的资源身份分派命令。非 macOS 或打开原生菜单失败时使用通用菜单，取消原生菜单不会弹出回退。切换资源、刷新或隐藏查看器会取消待选命令。查看器的文件标签菜单沿用目录树的原生色板请求，回退时共用同一个横排色点组件及「标签…」行。

仓库首页的卡片和空白区域复用同一原生菜单桥接。renderer 持有发起菜单的资料库身份及动作，主进程回传动作键。切换账号、返回其他页面或替换库列表后，忽略旧菜单结果。非 macOS 和原生请求失败时使用紧凑应用菜单。

M1 的目录菜单 props 增加可选 `pluginCommands: {id,title}[]`，仍只返回 action 字符串。主窗口对照捕获的列表和最新 catalog 检查，再携带原选择进入插件工具页；overlay 不提供资源 ID、写参数或执行能力。切库、账号变化或原目录组件卸载后忽略迟到菜单结果。

M2 独立插件工具页沿用原生隔离视图；宿主文件/目录选择器打开及准备、审批期间先隐藏该 view，关闭选择器或终态返回编辑时恢复布局。最终确认卡位于宿主内容区，插件没有批准 API，不得让第三方页面遮挡或替代它。其他原生浮层仍沿用既有 overlay 通路，范围见 [M2](plugin-system-m2-tool-workspaces.md)。

`src/service/overlay/overlay.api.ts` 提供类型安全的唯一入口:

```ts
import { openOverlay } from '@/service/overlay/overlay.api';

const result = await openOverlay('delete-confirm', { deleteCount, isFolder, nodeName });
// result: { type: 'confirm' } | { type: 'cancel' }
```

需要先展示再更新进度或探活结果时，使用受控会话，状态 owner 仍留在主 renderer：

```ts
const session = openOverlaySession('node-properties', loadingProps);
void loadStatistics().then((statistics) => session.updateProps(buildProps(statistics)));
const result = await session.result;
```

文件属性请求保留原始文件名、路径和存储标识。字段标签、存储统计和日期在浮层中按当前语言渲染，语言切换时沿用同一个请求和进行中的统计。

### 2.4 overlay 渲染进程结构

```
overlay.html
  ↓
src/overlay/main.tsx
  └─ OverlayLanguageBridge     (可信主窗口语言快照初始化与订阅)
     └─ OverlayThemeBridge     (可信主窗口主题快照初始化与订阅)
        └─ OverlayHost         (订阅 onShow / onDismissFromMain,查 registry,渲染)
           └─ registry.tsx    (type → component 映射)
              ├─ UploadConfirmOverlayAdapter
              ├─ DeleteConfirmOverlayAdapter
              └─ DirectoryContextMenuOverlayAdapter
```

C2 第一方 CSV 的 native view 沿用此 overlay 边界：已在真实 CSV 表格上验证文件属性弹框与遮罩覆盖、Escape 关闭。宿主窗口共享 preload 产物为 `preload.cjs`，开发启动不依赖全局 `--no-sandbox`；详情见 [C2](plugin-system-c2-csv-viewer.md)。

浮层就绪前读取所属工作区的语言快照。快照在同一个 React 根内更新翻译上下文、Semi 语言和文档 `lang`。当前请求、表单草稿和选中的存储桶继续由原组件持有。浏览器副窗的下载浮层沿用原工作区语言。浮层销毁后解除订阅。[语言快照](desktop-platform-architecture.md#完整工作区窗口)

### 上传确认

目录树通过 `openUploadConfirmOverlaySession` 打开浮层。主 renderer 冻结目标路径和待上传文件，浮层持有当前选中的存储桶，健康状态通过 `updateProps` 更新。

点击「上传」时，浮层经 `overlay:host:check-upload-provider` 请求探活。主进程校验当前浮层会话和存储桶选项，经 `overlay:check-upload-provider` 将本次请求发给所属主 renderer。主 renderer 重新检查存储，使用 `overlay:upload-provider-checked` 返回结果。主进程核对请求、校验尝试及所属窗口后，才允许结算。失败结果返回浮层并保留当前的文件清单和存储选项。探活通过后，主进程关闭浮层并返回已经验证的 provider。普通结果通道只用于取消该浮层，文件对象和实际上传保留在主 renderer。

失败结果可附 `reason`，取值为 `unverified`、`unavailable`、`target-changed` 或 `select-provider`。浮层根据 `reason` 和当前语言显示提示。原始诊断仍通过 `message` 保留，旧响应可按原有方式展示。语言切换沿用同一探活请求、存储桶选择及文件展开状态。

### 2.5 新建文件表单

目录树“新建文件”使用 `create-file` overlay，由 `useCreateFileOverlay` 在主 renderer 编排。不能把 fixed 弹框直接放进目录树：侧栏的 `backdrop-filter` 会创建 fixed containing block，结合 `overflow: hidden` 将弹框居中并裁切在侧栏内；改成主窗口 body portal 仍无法覆盖原生浏览器。

- 主 renderer 读取 provider 列表、订阅唯一资源探针 runtime，通过 `openOverlaySession.updateProps` 发送可序列化摘要与健康状态；请求关闭或作用域失效后停止订阅并忽略迟到列表结果；作用域失效同时取消独立浮窗。provider 列表读取完成后只对缺失 / 超过一分钟的探活结果请求刷新，连续创建复用新鲜结果。
- overlay adapter 仅持有文件名和存储桶草稿。健康状态更新不重置输入，不覆盖手动选择；Enter 和确认按钮使用相同的提交条件。
- 确认返回名称和存储别名，由主 renderer 管理这次创建的操作号、核对和存储门禁。原提交仍需核对时，即使原桶不可用也能通过同一按钮只查询原操作，不能借此发起新的写入。服务端一次完成空文件和存储绑定。失败保留输入，沿用消息键、公开参数和可选请求 ID 在原表单反馈。浮层按当前语言显示错误，切换语言保留文件名与存储桶草稿。
- 同一目录组件保持单飞。切库、换号或卸载时关闭浮窗，作用域失效后忽略迟到结果，禁止用新凭据继续旧请求或清理节点。已经发出的请求可能仍在执行。未确认时只核对同一操作，重放结果须复查当前详情，见[目录树创建与恢复](file-explorer-file-viewer-boundary.md)。
- 文件夹仍直接创建并进入行内重命名，不走本表单。

目录树工具栏的搜索入口使用 `directory-search` overlay。请求参数为空，关闭时只返回取消结果。搜索框水平居中，顶边距取视口高度的 27%，限制在 16px 至 300px，供独立窗口与主文档共用。搜索输入打开时自动聚焦，Esc、点击遮罩或关闭按钮结束会话。侧栏收起、切换资料库或账号时取消当前搜索。浏览器环境没有原生桥接时，在主文档渲染同一组件。关键词目前仅留在输入框中。

目录节点菜单回退到 Overlay 时，在一级横排固定七色，已应用到全部目标的颜色带勾选，悬停和聚焦时借用下方入口位置显示颜色名称。菜单按实际尺寸定位在工作区边界内，空间不足时滚动。点击色点向主窗口返回固定预设动作。系统菜单和 Overlay 的「标签…」都打开 `file-label-picker`。主窗口冻结目标库和节点选区，提供七色预设、分页选项和绑定状态。弹框提交选择草稿，主窗口核对账号与作用域后按节点提交增量变更并发布更新。侧栏点击「所有标签…」后出现的「新建标签」复用标签弹框并直接显示名称和颜色表单。缺少原生桥接时，通过主文档渲染同一选择器组件。

侧栏标签右键菜单复用原生菜单。DOM 回退使用目录树的紧凑菜单样式，菜单左边缘对齐标签行，在侧栏内显示。属性、重命名和删除确认共用 `file-label-management` overlay；浏览器环境渲染同一弹框组件。主窗口持有目标标签和资料库作用域。浮窗只返回名称草稿、删除确认或取消。切换资料库或账号时关闭会话并忽略迟到结果。

浏览器地址栏通过 `openOverlaySession('browser-downloads', props)` 打开下载气泡。主窗口发送按钮右下角相对于视口宽高的比例，以及文件名、来源主机、状态、进度等展示字段。气泡通过 `updateProps` 接收进度和锚点变化，保留列表的滚动位置和已展开的操作。点击操作返回 `{type: 'action', action, downloadId}`，由主窗口调用下载协调器执行。关闭气泡返回 `{type: 'cancel'}`。资料库目录选择器确认或取消后重新显示下载气泡。

内置浏览器显示时，工具栏的媒体中心通过 `media-hub` 原生浮层展示在网页上方。工作区窗口持有播放条目并执行浮层发回的控制操作。「我的库」和其他资料库视图使用页内弹层。[MediaHub 契约](media-hub-contract.md)

目录树的「复制到...」和「移动到...」复用主窗口的资料库目录选择器。弹框可见期间，工作区暂停嵌入浏览器和插件原生视图的展示，关闭后恢复当前视图。主窗口以账号、后端和资料库标识绑定本次选择，切换作用域或卸载时取消。

### 2.6 主题同步

主题由主窗口 ThemeContext 唯一解析，overlay 通过 `electronAppearance` 获取并订阅 main 校验后的完整快照，不再订阅 localStorage 或自行持续解析系统主题。

1. 主窗口 main frame 通过 appearance:claim 建立 epoch，再用 appearance:publish 发布单调 revision 的有限视图。
2. main 校验来源/frame、完整颜色与受限效果，缓存并广播 appearance:changed；overlay 只能读和订阅，不能发布。
3. overlay 挂载先显示内置首帧兜底，同时订阅并调用 appearance:get。事件已到达后，迟到的 get 不得覆盖；同 epoch 只接受新 revision。
4. 同一结果投影到 body CSS、AppearanceViewContext 和 styled-components。重建 overlay 重新握手；卸载清理订阅。
5. 主窗口导航清除 claim/cache，旧 epoch 回包拒绝。单一 ThemeView 不包含账号凭据、资料库或本机路径。

完整字段、应用与验证边界见 [外观系统](appearance-system.md)。首次默认值仅作加载兜底，不是第二个主题 owner。

---

## 3. 什么时候要走 overlay

### 3.1 必须走 overlay

浮层可视区**可能**与嵌入浏览器矩形重叠 → 必须走 overlay。包括但不限于:

- 所有居中或靠近视口中心的 Modal
- 文件 / 文件夹属性弹窗
- 拖拽区域在浏览器范围内的浮层(拖拽上传确认)
- 右键菜单打开在浏览器之上时
- 业务操作的确认弹框(删除、清空、批量操作等)
- 资源选择 / 目标目录选择等需要接管主视图的浮层

### 3.2 可以保留 DOM 层

明确**绝不会**覆盖浏览器区域的轻量浮层,可保留 `getAppPopupContainer()` 挂点:

- 永远位于侧边栏、标题栏等固定非浏览器区域的 Tooltip
- 下拉选择器且下拉面板在非浏览器区域内
- 状态提示类(Toast 除外,Toast 是全局,保持主 renderer)

---

## 4. 强约束(15 条,违反即不得合并)

迁移任何弹框到 overlay 之前,逐条过以下清单。**任何一条违反都必须先消除违反,再迁**。

### ① props 必须 JSON serializable

通过 IPC 结构化克隆能跨进程的值:原始类型、`Array`、纯对象、`null`。**禁止**`Date`、`Map`、`Set`、`RegExp`、class instance、`Blob`、`File`、`ArrayBuffer` 的直接传递(如必须,用字符串/base64/数字时间戳序列化)。

### ② 禁止跨进程传 File / Blob / ReactNode / function / DOM ref

- **File / Blob**:留在主 renderer 闭包,overlay 只收摘要(`{name, size, relativePath}` 等)
- **ReactNode**:不能序列化,组件内容由 overlay 侧根据 props 自行渲染
- **function / 回调**:用 result payload 返回值代替;复杂状态机用多次 `openOverlay` 拆分
- **DOM ref / HTMLElement**:主窗口的 DOM 在 overlay 里拿不到

### ③ 必须在 `src/overlay/registry.tsx` 注册 type

无注册的 type 会走 OverlayHost 的 fallback,立刻以 `{type:'cancel', reason:'unknown overlay type'}` resolve。每个 type 都需要显式注册 adapter。

### ④ 必须在 `src/service/overlay/types.ts` 定义 props 与 result 类型

更新 `OverlayPropsMap` 和 `OverlayResultMap`,确保 `openOverlay(type, props)` 有类型推断、调用方拿到的 result 有收敛的联合类型。

### ⑤ 迁移后必须删除旧 state 与旧 Modal 挂载 JSX

不留"双写":不要同时在主 renderer DOM 层再挂一个 fallback Modal。迁完就删。

### ⑥ 禁止引用主 renderer 的 React Context / Redux / Zustand store

overlay 是独立 React 树,主 renderer 的 Provider 对它不可见。需要数据 → 通过 props 传(已序列化);需要推送 → 通过 IPC。

### ⑦ Semi UI 主题依赖 `document.body[theme-mode]`

overlay 已在 `OverlayThemeBridge` 统一处理,组件**不要**自己写 `setAttribute('theme-mode', ...)` 或从外部注入 theme 值。

### ⑧ styled-components / emotion theme 必须通过 OverlayThemeBridge 注入

如果迁的组件依赖 `ThemeProvider` 提供的 theme object,应在 `OverlayThemeBridge` 内部 wrap `ThemeProvider`,不在单个组件里单独 wrap。

### ⑨ 不要用 `getPopupContainer: getAppPopupContainer`

`getAppPopupContainer()` 查询的是**主窗口** `document` 里的 `#app-overlay-root`,在 overlay 里为 null。overlay 内的 Semi 组件直接让默认挂 `document.body` 即可(overlay 自己的 body)。如需自定义容器,用 overlay 内的 DOM ref。

### ⑩ overlay 内禁止调 Toast / Notification

Semi 的 `Toast` 单例容器和主窗口独立,overlay 里调只会在 overlay 自己的透明窗口内显示(用户看不出所谓反馈)。**业务反馈走 result payload**,主 renderer 拿到结果后调 Toast。例:

```ts
// overlay 组件里 ❌ Toast.success('上传成功')
// 正确: onResolve({ type: 'confirm' })

// 主 renderer ✅
if (result.type === 'confirm') {
  Toast.info('正在准备上传队列');
  // ... 启动上传
}
```

### ⑪ 组件必须 presentational (dumb component)

只使用 React 内置 hooks(`useState` / `useEffect` / `useMemo` / `useCallback` / `useRef`)。**禁止**:`useNavigate` / `useRoute` / `useSelector` / `useDispatch` / 访问 websocket 连接单例 / 访问 HTTP 请求单例。要异步交互 → 请求数据由主 renderer 预先准备好,overlay 只展示。

### ⑫ 必须处理 onCancel(ESC / 点击外部 / 主动 dismiss)

每个迁移组件都必须在 props 里消费 `onCancel`,不能"静默"让用户无法退出。OverlayHost 默认把 ESC / unknown type fallback 映射到 `{type:'cancel'}`,组件内部的 Semi Modal 的 `onCancel` 也要接到 adapter 的 `onCancel`。

### ⑬ result 必须 JSON serializable(强调)

同 ①,但单独列出强调:result payload 会走 IPC 回到主 renderer,**禁止**函数 / class instance / Date。用字符串字段表达状态,用数字表达时间戳。

### ⑭ 禁止向 Semi UI 组件传 `getPopupContainer={undefined}`

在已验证的 `UploadConfirmModal` 迁移中,adapter 没传 `getPopupContainer`,但组件的 props 接口定义了 `getPopupContainer?: () => HTMLElement`,Semi 的 `<Modal getPopupContainer={undefined}/>` 会**静默不挂载到 DOM**(没有报错,Modal 就是不渲染)。

**规则**:

- 在 overlay 里渲染的组件,**直接删除** `getPopupContainer` prop 及其向下传递
- 让 Semi 组件的 `getPopupContainer` 用默认值(`document.body`,即 overlay 自己的 body)
- 如果确实需要自定义容器,用条件展开:`{...(container ? { getPopupContainer: container } : {})}`,而不是 `getPopupContainer={container}`

### ⑮ overlay renderer 的 React root 禁止包 `React.StrictMode`

Semi UI Modal 的内部 portal 在 StrictMode 的 dev 双挂 cleanup 中会被销毁,remount 不恢复,导致 Modal 静默不渲染(DOM 里连 `.semi-modal-wrap` 都没有)。**`src/overlay/main.tsx` 已明确不包 `React.StrictMode`,不要加回来。**

如未来引入的组件依赖其他可能与 StrictMode 冲突的库(例如某些 portal/animation 库),请在本规范补充记录并评估是否需要迁移时做兼容修改,而不是重新开启 StrictMode。

主 renderer 的 `src/main.tsx` 仍然保留 `React.StrictMode`,这条约束只作用于 overlay entry。

---

## 5. 迁移步骤(以 `UploadConfirmModal` 为标准样板)

以下是本次样板迁移的完整流程,新增弹框照抄即可。

### Step 1:评估组件是否满足第 4 节强约束

例:`UploadConfirmModal` 原 props 含 `files: UploadCandidateFile[]`,其中 `file: File` 不可序列化 → 必须先改造。

### Step 2:定义 props 与 result 类型

在 `src/service/overlay/types.ts` 追加:

```ts
export type UploadConfirmOverlayProps = {
  fileSummaries: OverlayFileSummary[];
  targetNode: OverlayTargetNode;
};

export type UploadConfirmResult =
  | { type: 'confirm' }
  | { type: 'cancel' };
```

并更新 `OverlayPropsMap` / `OverlayResultMap`。

### Step 3:改造组件 props 使其 serializable

把不可序列化字段替换为摘要/ID/base64 等可序列化形态。例:

```ts
// 原
interface UploadConfirmModalProps {
  files: UploadCandidateFile[];  // ❌ file: File 不可序列化
  ...
}

// 改造后
interface UploadConfirmModalProps {
  fileSummaries: OverlayFileSummary[];  // ✅ {name, size, relativePath}
  ...
}
```

组件内部引用同步替换(`item.file.name` → `item.name` 等)。

### Step 4:把组件注册到 overlay registry

`src/overlay/components/UploadConfirmOverlayAdapter.tsx`:

```tsx
export const UploadConfirmOverlayAdapter: React.FC<
  OverlayComponentProps<UploadConfirmOverlayProps, UploadConfirmResult>
> = ({ props, onResolve, onCancel }) => (
  <UploadConfirmModal
    visible
    fileSummaries={props.fileSummaries}
    targetNode={props.targetNode}
    onConfirm={() => onResolve({ type: 'confirm' })}
    onCancel={onCancel}
  />
);
```

`src/overlay/registry.tsx` 里追加:

```ts
export const overlayRegistry: Record<string, OverlayRegistryEntry> = {
  'upload-confirm': { component: UploadConfirmOverlayAdapter },
  // 其他迁移项...
};
```

### Step 5:替换调用方

调用点从 `<MyModal state+callbacks/>` 改为 `await openOverlay`:

```ts
// 原 hook state + JSX 渲染 + onConfirm / onCancel callback
const [modalState, setModalState] = useState({ visible: false, ... });
<MyModal visible={modalState.visible} onConfirm={handleConfirm} onCancel={handleCancel} />

// 改造后由受控会话请求业务校验
const session = openUploadConfirmOverlaySession(uploadSummary, validateProvider);
const result = await session.result;
if (result.type === 'confirm') {
  // 原 handleConfirm 的逻辑
  Toast.info('正在准备上传队列');
  void startUploadInBackground(files, targetNode, result.storageProvider);
}
// cancel 分支:什么都不做,丢弃 await 的闭包
```

**File[] 等不可序列化数据留在 `await` 的闭包里**,绝不跨进程传。

### Step 6:删除旧 state 与旧 Modal JSX

删干净,不留双写。删除后:

- hook 返回值缩减(`handleConfirm`、`handleCancel`、`modalState` 不再返回)
- 组件 JSX 里的 `<MyModal/>` 挂载删除
- 如无其他地方用,连 import 一起删

### Step 7:验证

- `npm run lint && npm run build` clean
- 按第 6 节验证 checklist 手工走一遍

---

## 6. 验证 Checklist

每次新增或迁移组件到 overlay 都要过一遍:

### 核心行为

- [ ] 打开 → overlay 显示在浏览器之上(开浏览器模式后验证,这是存在意义的根本验证)
- [ ] 确认按钮 → result resolve,主 renderer 收到正确 payload
- [ ] 取消按钮 → result `{type:'cancel'}`
- [ ] ESC 键 → 等同取消
- [ ] 点 backdrop → 等同取消(Semi Modal 的 maskClosable 属性保留即可)
- [ ] 未知 type(调错 type 字符串)→ 立即 cancel,不卡住

### 窗口生命周期

- [ ] 拖动主窗口 → overlay 跟随无明显 jitter
- [ ] 缩放主窗口 → overlay 跟随
- [ ] 最大化 / 还原 → overlay 跟随
- [ ] 全屏进/出 → overlay 正确覆盖(全屏动画结束也正确)
- [ ] 最小化 → overlay 隐藏
- [ ] 还原 → overlay 回到正确位置(若浮层还在)
- [ ] 关闭主窗口 → overlay 跟随销毁,进程不泄漏

### 多环境

- [ ] 多显示器:主窗口拖到副屏 → overlay 跟随 + bounds 正确(含不同 DPI)
- [ ] 主题切换:浅色 ↔ 深色 ↔ 跟随系统 → overlay 内组件即时换色
- [ ] 并发触发:连续两次 openOverlay → 队列顺次显示,不丢 result

### 容错

- [ ] 10 分钟不操作 → pending timeout reject(主 renderer 收到 error,可自行兜底)
- [ ] 主 renderer reload / crash → pending 清理,overlay 恢复 click-through
- [ ] overlay renderer crash → 所有 pending reject,主 renderer 收到 error

### 浏览器专属

- [ ] 浏览器未激活(文件模式)→ 弹框行为一致
- [ ] 浏览器正在播放视频(macOS + Windows)→ 弹框依然可见可点(Windows DWM + GPU overlay 场景冒烟)

---

## 7. 已知限制 & 风险

### 平台

- **macOS**:overlay 拿 focus 时主窗口会短暂失焦(标题栏变灰);关闭后 `mainWindow.focus()` 归还。属正常视觉副作用。
- **macOS 12 / 13 / 14**:`transparent + parent + setIgnoreMouseEvents` 组合在 Big Sur 早期版本有过红绿灯渲染异常的历史,Sonoma+ 已修复。测试覆盖 12/13/14 三档。
- **Windows**:`transparent` 窗口与 DWM 合成在 GPU 硬件加速 video overlay 场景下,click-through 有极小概率失效。建议迁移新浮层时做一次冒烟。
- **Linux / Wayland**:`setIgnoreMouseEvents` 的支持较新且依赖合成器实现,best effort。

### 架构边界

- MVP 只支持**串行队列**,不支持栈叠浮层。如将来需要(如 Modal 上再开右键菜单),需要扩展 OverlayHost 为栈式状态 + main 侧 currentRequest 升级为栈。
- overlay 不使用窗口级 `vibrancy`(`transparent:true` 下 macOS vibrancy 行为 undefined),视觉质感由 CSS `backdrop-filter` 决定。如未来需要更强的原生毛玻璃,要调研 `setVibrancy` 动态切换的闪烁风险。
- overlay bundle 独立打包,不要 import uploadManager、websocket 连接等"主 renderer 业务单例",否则 bundle 会膨胀且产生两套状态机。

### Bundle 卫生

- overlay entry 导入组件时,凡是**纯展示**组件可以复用;一旦组件树里偷偷 import 到业务单例(如 `uploadManager`、`apiRequest`、router),会把整个依赖图拖进 overlay bundle。迁移时用 `npm run build` + bundle analyzer 验证一下。

---

## 8. 高风险变更点

后续改动以下地方时必须额外小心,改动后回写本文:

1. `electron/service/overlayWindowController.ts` — 窗口生命周期与 bounds 同步的单点
2. `electron/service/overlayWindowIpc.ts` — IPC 契约 + pending 管理
3. `electron/preload.ts` 的 `electronOverlay` / `electronOverlayHost` 命名空间
4. `src/overlay/registry.tsx` — 新增 / 重命名 type 必须同步调用方
5. `src/service/overlay/types.ts` — 类型契约破坏性修改要全局搜索调用方

---

## 9. 维护规则

出现以下变化时必须回写本文:

- IPC channel 名、payload 结构、或 result schema 变化
- overlay 窗口生命周期规则变化(事件监听、click-through 规则、bounds 策略)
- 主题同步机制变化
- 并发策略从串行队列改为其他模式
- 新增跨窗口能力(如拖拽跨窗口、文件拖入 overlay 等)

后续扩展方向:

- `DirectoryContextMenu` 已迁移到 overlay 子窗口；后续仍可迁移 `library-context-menu`
- Tooltip / Select 下拉的条件迁移
- 栈叠支持(如需在 Modal 上再开右键菜单)
- macOS 动态 vibrancy 实验
