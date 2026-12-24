# 桌面平台适配架构

更新时间：2026-12-15

适用范围：`omniflow-app` 的 macOS、Windows 和 Linux 宿主差异，包含主窗口配置、renderer 平台识别、标题栏安全区、平台专属系统能力及分平台构建验证。

## 应用图标

macOS 的 Dock 和 Windows 的窗口图标在启动时按系统外观选择日间或夜间版，运行期间随系统切换。Windows 使用系统界面的明暗设置。应用内的配色偏好仅控制界面。Finder 中的应用、Windows 安装包和快捷方式、Linux 启动器使用日间版作为默认图标。

图标原稿分为[日间版](assets/app-icon/日间版-窄边.png)和[夜间版](assets/app-icon/夜间版-窄边.png)。两版的麦金文件夹、水纹和水滴最宽处都约占纸面宽度的 82%，切换浅色与靛蓝纸底时，主体大小和位置保持一致。

制作成品时，从每份满版原稿生成多尺寸 ICNS，用 AppKit 按 512 点、2 倍分辨率导出带圆角、细亮边和透明留白的 PNG。日间和夜间 PNG 分别位于 `build/icons/icon.png` 和 `build/icons/icon-dark.png`，打包时复制到应用资源目录的 `icons/`，供运行中的应用直接显示。macOS 安装包单独使用日间满版 `build/icons/icon-macos.icns`，由 Finder 绘制系统外沿。验收时可将应用界面固定为浅色，核对系统外观切换前后的 Dock 图标，并在 Finder 检查应用包图标的大小与留白。

## 系统内存信号

[system-memory.ts](../electron/system-memory.ts) 读取 Electron 的 KiB 样本。Linux 使用 available，macOS 使用 free + purgeable，Windows 使用 free。余量同时低于物理内存的 5% 和 1 GiB 时缩短后台等待时间。数据缺失或读取失败时使用正常时长。工作区 preload 只提供 `electronWorkspaceTabWindows.isSystemMemoryLow()` 布尔信号，网页策略在主进程检查。该信号不代表单个页签的占用，也不会越过恢复与媒体保护条件。

## 完整工作区窗口

「窗口 → 新建工作区窗口」（⌘N / Ctrl+N）打开仓库列表。「在新窗口中打开」从仓库菜单直接进入所选仓库，沿用仓库的系统验证。每个完整窗口有独立的顶层文档、目录树、文件与网页页签、浮层队列及原生视频窗口。设备授权由 Electron 主进程按账号和资料库管理，锁定事件发给每个登记窗口。退出应用会回收全部窗口。[窗口入口](../electron/main.ts) · [窗口服务](../electron/service/workspaceWindowServices.ts)

关闭完整窗口时关闭其本地页签；已经拖出的副窗继续使用原查看器。还有副窗或正在执行的上传时，宿主隐藏，最后一个副窗与上传结束后回收宿主。每个上传批次在发起窗口执行一次，提交后的节点变化通过同库通知与后端修订号同步。[目录变更同步](internal-node-ui-synchronization.md)

每个完整窗口的 renderer 将有效语言投影给本窗宿主。`language:publish` 仅接受登记的完整窗口顶层应用文档和受支持的语言标签。宿主为本窗口分配递增版本，向所属浮层和独立视频窗发送 `language:changed`。子窗用 `language:get` 读取初始快照，preload 忽略较早的版本。账号偏好的写入队列和进行中选择由主进程持有。同会话的完整窗口经 `account-preferences:bind` 读取快照并订阅状态，只有已登记的可信顶层文档可写。窗口关闭清理其订阅，队列继续处理已接受的保存。[语言规则](internationalization.md#语言的生效顺序) · [账号偏好协调](../electron/service/accountPreferences.ts) · [宿主接线](../electron/service/workspaceLanguage.ts)

## 资料库工作区副窗口

页签副窗由可信主窗口页面申请。主进程验证发送窗口、顶层 frame、应用文档地址和资料库路由，签发一次性窗口名，只允许该窗口名打开同源的空文档。窗口控件、放置、激活、关闭由 Electron 管理，页签、查看器与草稿归原工作区管理。每个工作区原生动作只查发起工作区的副窗登记表。工作区离库、renderer 终止或库授权撤销会清理相关副窗。[宿主实现](../electron/service/workspaceTabWindows.ts) · [页签交互](workspace-tab-windows-and-split-view.md)

文件或浏览器副窗的 React portal 继承所属工作区的翻译上下文。副窗创建时复制主文档的 `lang`，之后通过既有文档属性同步接收变化。[副窗文档](../src/features/workspace-tabs/auxiliary-document.ts)

macOS 使用应用现有的内嵌红绿灯，Windows 使用标题栏覆盖层。移动窗的坐标单位为屏幕逻辑像素。鼠标按住期间，临时副窗可以在后台显示并让鼠标事件穿透。已经合入其他窗口的单页来源窗可暂时完全隐去并保持输入捕获。松手后，最终接收页签的窗口获得焦点。右键原生菜单仍验证主窗口发起者，并使用登记副窗的内容坐标。查看器缩放快捷键带上所属窗口编号。

macOS 页签副窗结合 `hiddenInset` 与 `enableLargerThanScreen`，可以跨越上下两屏的工作区边界，系统窗口按钮仍由 AppKit 绘制。传给 `setPosition` 的两个坐标使用有符号整数，取整产生的 `-0` 统一为 `0`。主屏上方与左侧显示器使用的负坐标会保留。

副窗跨越不同缩放比例的屏幕时，AppKit 可能在 `setPosition` 返回后再次调整窗口。宿主记录页签拖动请求的最新位置，合并原生 `move` 通知，并在微任务中有限次校正。拖动以独立浮窗结束时，`drop` 携带鼠标的全局逻辑坐标。macOS 据此确定目标屏，以最后请求的原点和当前窗口大小判断窗口归属。若归属与目标屏不同，或窗口顶部、鼠标抓点越出目标屏的可用区域，宿主将原大小的副窗移入该屏的可用区域。窗口大于可用区域时优先保住相应轴的起始边。最终位置保留 100ms 以处理延迟通知。合回、Esc 和普通聚焦沿用各自动作，已全屏的副窗由系统管理位置。副窗隐藏或用户开始移动、调整窗口大小时，宿主立即交还位置控制权。[跨屏窗口移动](../electron/service/workspaceTabMotion.ts)

主进程在窗口显示、隐藏、最小化、恢复、置顶、聚焦和进出全屏时更新工作窗口层序，并将变化通知所属工作区。拖动按这个层序命中最前面的可见窗口。副窗保留自己系统窗口的全屏状态，按本窗状态预留红绿灯或标题栏按钮空间。[原生窗口事件](../electron/service/workspaceTabWindows.ts)

## Agent 电脑操作的平台边界

本阶段于 2026-10-16 收口为 macOS 开发预览；后续遇明显问题再复现与调整，不继续扩展软件测试批次。当前完整契约见[应用窗口操作](agent-computer-use.md)，验收 / 待观察项见[验证矩阵](frontend-validation-matrix.md)，参考实现的静态依据见[Codex 原生研究](agent-computer-cursor-codex-research.md)。Windows / Linux、发行包及任意软件兼容不能由本机结果推定。

平台实现由 `electron/platform/computer-use/` 持有，不依赖 Agent Session / Run / UI：纯动作与菜单契约在 `src/shared/computer-use/`，`index.ts` 提供 facade；Swift helper 持有窗口 / libproc 启动身份、AX、捕获、输入和光标。`electron/service/agent/computer/` 唯一持有 Run 共享 / 观察 / seal / 结算，renderer 没有通用桌面输入 preload 或 IPC。八项可信内置 Tool 复用原 prepare / 授权 / broker；hidePointer 仅清当前 Run 视觉，其余七项沿原动作契约。

观察以冻结单窗为界，AX 根按 PID / 原生 CGWindowID 精确关联，窗口同尺寸重叠不再依赖几何猜测。AX-first、按需截图、有界摘要和局部 AX 沿原身份复验；摘要截断不授操作、也没有隐藏完整树。macOS 14+ 的 ScreenCaptureKit 只捕获获准窗口；macOS 14.2+ 同屏完整目标可用精确目标 + 自有光标两窗白名单单帧，跨屏 / 屏外兼容为一次目标捕获加可信光标像素合成，仍非原子。不采整屏、额外 child windows、物理光标或音频；模型 / 会话 / 缩略图 / 大图统一使用唯一 canonical PNG，不再由 renderer 重画新光标。进程启动身份使用 libproc，开发启动链 TCC 归属须独立验证。

语义 `computer.click / setText / scroll` 使用 AXPress、已确认文本属性和真实 AX 滚动动作。TextEdit 的严格文本 identifier 与页子按钮是有限独立路线，不扩大成通用网页 / canvas 支持。`computer.input` 的 click / rightClick / doubleClick / drag / shortcut / typeText / scroll 七操作使用私有 window-local setter、明确窗口编号及每事件唯一公开 `CGEventPostToPid`；无全局 HID、warp、MouseMoved primer 或失败补发。generic `directed-v1` 核对实际 GUI bundle / executable、精确窗口、receiver 和临时表面，不限旧 TextEdit 精确版本名单；它只表示可尝试。generic 指针不因未知键盘父链单独撤权，键盘仍需精确原窗 / 非安全焦点，文字全序列冻结具体控件。generic 四种鼠标动作使用 combinedSessionState，旧 profile、文字 / 快捷键 / 滚轮保留 private source；物理冲突守卫独立读取 hidSystemState。

七种 generic 输入共用 `window-input-session.ts` / `macos-window-input-session.swift` 持久租约及同一焦点 owner 发送进程，旧 TextEdit / 夹具保留 one-shot，交接前等待全部旧 owner 可信清理和真实退出。`macos-window-input-focus.swift` 持有懒创建焦点 owner，`macos-window-input-focus-taps.swift` 管独立 RunLoop 与动态符号；新合成焦点限已证 arm64 普通应用 / 前台及可确认辅助进程，首条键盘不会额外建立 synthetic focus。JSONL 协议2分别结算焦点副作用、鼠标配对释放和真实退出；ready 后关闭须可信 stopped + exit，unconfirmed 跨新观察 / 新 Run 阻断本 main 新输入，不能用 kill、视觉关闭或迟到成功洗白。有界 fd3 反馈仅驱动视觉，取消 / 损坏 / 背压不影响唯一配对释放和 stdout 终态。预算和完整约束见[后台定向输入](agent-computer-use.md#后台定向输入2026-10-12)。

光标 `window-indicator.ts` / `macos-window-indicator.swift` 仍由原 Run 视觉租约持有：nonactivating NSPanel、no-key/main、穿透，约35/36pt实际小窗逐帧绘制短距弹簧 / 长距有界 Bézier、0.7按压及真实 posted 拖拽。普通静止 / 移动 / 拖拽 / App active / 淡出均按目标当前 layer 相对排序，其他应用与同应用另一窗自然遮挡；只有精确绑定且仍有效的 menuSurface 用102。旧菜单102像素撤销后不能作为普通可见过渡，snapshot普通层须等于已同步目标。不把Codex的pet入场条件泛化为普通移动，不因视觉跟随延长旧输入观察。正常hide / completed淡出、异常立即清理，只有真实exit确认closed；未知清理门禁保持。具体几何、时限和截图限制见[光标契约](agent-computer-use.md#鼠标意图指示器2026-10-12)。

菜单由 `window-menu.ts` / `macos-window-menu.swift` 独立持续会话持有，RunShare 唯一拥有；菜单AX根可通过当前同应用通知独立于普通窗，父子链 / 代数 / 原生对象复验。只有精确证明的菜单表面加入主窗的受控截图 union；普通捕获复用同 Run / 同窗活跃 menu lease，仍只采原窗及获准普通光标，不复用菜单扩边。菜单能力、视觉表面和输入授权分开；空菜单 partial 不证明关闭，helper退出不证明菜单已关。详见[菜单契约](agent-computer-use.md#应用菜单与多级菜单2026-10-15)。

macOS 目录树优先使用 Electron 主窗口的原生上下文菜单。目录菜单回退到 Overlay 时，`agent-computer-overlay.ts` 读取 Overlay IPC 原请求 owner 的 main-only 投影，将当前精确子窗冻结为菜单 helper 的第二 AX 根；请求 / frame / host 代或几何变化撤销。一次右键仅在正常 down 后允许该隐藏子窗的精确焦点交接以完成原配对 up，native 回执仍需 main 的新 promotion 复验，不泛化同 PID 授权。截图只加这一关联 surface，菜单真实 AX bounds 与全窗透明 surface 分开；普通输入与菜单光标层序没有因此扩权。当前 Chromium 未处理自定义菜单的 AXCancel，取消须经完整关联子树及动作前唯一性证明，再由原请求 token 的 owner 确认；准备证明不算派发。详见[自身菜单关联](agent-computer-use.md#自身右键-overlay-关联2026-10-19)。

macOS 14 及以上的目录树和查看器文件标签行共用 AppKit 横向色板菜单。色点按侧栏快捷标签的顺序展示，接受 1～7 个预设或自建标签。主进程校验动作标识、名称、十六进制颜色和勾选状态，把每个色点的填充色与描边色传给本次 AppKit 色板。每个色点使用单独的菜单项及原生按钮视图，复用系统菜单的键盘焦点。鼠标悬停跟随按钮内的圆形范围，离开后清除放大及加号或移除符号。主进程在注册菜单 IPC 时提前加载随包的 Node-API 模块。首次载入原生模块的耗时发生在窗口创建前。其作用域限于当前请求标记的色板，操作仍由原菜单选区执行。原生菜单回退时使用同一顺序、名称和颜色。开发与构建通过 `tools/prepare-file-label-menu.mjs` 分别编译 arm64、x86_64，使用 Xcode 命令行工具及当前 Node 安装的头文件。打包时按目标架构将模块放入 `Contents/Resources/file-label-menu/file-label-menu.node` 并纳入签名。通用包按常规流程合并两个薄架构。`tools/ripgrep-universal.test.ts` 通过真实打包合并器验证资源路径和产物的双架构，并检查签名配置。

目录树开启「内置类型快捷菜单」时，AppKit 将类型图标行和标签色点行放在相同的七列上。空列只占布局空间，点击、键盘与辅助功能均以实际条目为准。原生类型行不可用时由 Overlay 显示同样的布局。

OmniFlow 自有 Agent 输入 / 对话区另走有限第一方 owner 桥，复用 React 草稿 / 滚动 owner，固定可信 mainFrame 注册与回执，不用任意 selector、脚本、CDP 或系统键鼠。可见工作区、active Run 与获准自有目标观察共用 WebContents 绘制引用计数，临时关闭该窗 backgroundThrottling，最后引用归零有250ms收尾；导航 / crash / owner释放清理，不改全局默认或第三方App，不保证 compositor 最后帧。固定 `--parent-activity` 诊断只读布尔活动状态，不授能力。

限定内部 Agent 已验证 AppKit 混合输入、Unicode / 像素滚轮和部分真实软件闭环；WebStorm已有结构面板往返，仍含unknown与目标成为前台的兼容限制。最新层级修正后 AppKit 的四次输入及规范图回归成功，但 focusCleanup=unconfirmed；连续桌面帧遮挡尚未确认，不以单窗截图或较早released的Run覆盖。当前173项专项、全量lint / 6206项测试 / build通过不替代这些实机边界。后续复现遵守测试启动器单实例 / 进程总量 / 父退出 / 总时限监督，复用已有开发入口，禁止递归启动；不为排查偶发问题自动扩大功能范围。

2026-10-19 补上 generic 真实前台路线，包含 OmniFlow 自身窗口：精确 AXFocusedWindow 必须等于获准窗口，每事件复验原前台与窗口；前台鼠标也检测当前按下的普通键。该路线不附 Command、不创建合成焦点 owner / tap；已有后台 owner 只有在真实焦点与 tracker 收敛、无 pending reroute / 临时恢复 / 释放失败时才可复用，不改写状态放行。旧固定 profile 仍限后台，原配对释放和未知清理门禁保留。依据、兼容范围与实机结果见[前台自控](agent-computer-use.md#前台窗口与操作自身2026-10-19)。

## 1. 当前结论

Omniflow 继续保持一个 Electron 项目。页面、业务状态、HTTP、IPC 契约、文件树、viewer、上传和内置浏览器默认跨平台共享；只有依赖操作系统窗口或本地系统能力的代码进入平台目录。

当前目录边界：

```text
electron/platform/
  index.ts                 main 侧平台策略入口
  types.ts                 主窗口平台配置类型
  processTree.ts           受控本地进程的跨平台终止策略
  mediaExecutable.ts       ffprobe 等媒体可执行文件的跨平台绝对路径解析
  macos/mainWindow.ts      macOS 主窗口策略
  windows/mainWindow.ts    Windows 主窗口策略

src/platform/
  index.ts                 renderer 平台入口
  runtime.ts               bridge 读取、浏览器 fallback、DOM 标记
  types.ts                 renderer 平台类型
```

不要在 `views`、`features` 或通用组件中继续散落 `process.platform`、user agent 判断或硬编码系统路径。业务调用方需要平台事实时，统一从 `src/platform` 读取；Electron main 的窗口策略统一从 `electron/platform` 进入。

## 2. 平台契约

preload 在 `window.electronWindow.platform` 暴露只读宿主值：

- `darwin`
- `win32`
- `linux`
- `unknown`

renderer 的 `getDesktopPlatform()` 将其归一为：

- `macos`
- `windows`
- `linux`
- `unknown`

应用启动时 `installDesktopPlatformDomState()` 会把归一值写到 `document.documentElement[data-platform]`。标题栏安全区和平台观感应优先使用这个稳定 DOM 标记，不要让每个 styled component 自己探测平台。

非 Electron 预览环境缺少 preload bridge 时，renderer 允许根据 `navigator.userAgent` 做 best-effort fallback。该 fallback 只服务预览和开发，不作为宿主能力授权依据。

## 3. 主窗口策略

macOS原生全屏时，目录树开关从窗口态的left=84px收回到10px，标题栏drag/no-drag区域与侧栏收起时的工具栏安全留白同步缩小；退出全屏恢复原值。使用BrowserWindow的enter-full-screen/leave-full-screen事件经`window-full-screen-changed`投影，不由窗口尺寸或DOM媒体全屏推断。视频 viewer 使用的是 Chromium HTML fullscreen，主进程另行监听webContents的enter-html-full-screen/leave-html-full-screen事件，并在进入/退出后恢复透明窗口 backing，避免退出视频全屏后目录树露出黑底。preload提供只读getFullScreen/onFullScreenChange，初始读取`window-get-full-screen`仅允许主窗口主frame，重新加载时也能恢复全屏布局。`src/platform/runtime.ts`统一写入`html[data-window-fullscreen]`，晚到的初始读取不能覆盖新事件；HMR释放订阅。Windows原有安全区和macOS毛玻璃背景保持原策略。

覆盖标题栏拖动区域的交互浮层须在浮层根显式设置 `-webkit-app-region: no-drag`；提高 `z-index` 不能替代原生拖动命中配置。Agent 共用大图预览采用此规则，让位于工具栏区域的关闭按钮沿原关闭入口响应，不修改底层工具栏的拖窗能力。

当前主窗口平台事实：

| 平台 | 标题栏 | 平台效果 | 窗口控制 |
| --- | --- | --- | --- |
| macOS | `hiddenInset` | `sidebar` vibrancy | 左侧系统红绿灯的基础位置，macOS 26 及以上使用 `{ x: 14, y: 12 }`，其余支持版本使用 `{ x: 14, y: 11 }` |
| Windows | `hidden` + `titleBarOverlay` | renderer 侧栏使用不透明主题背景 | 系统窗口按钮叠入首行工具栏右侧，不显示独立标题和应用名 |
| Linux / 其他 | `default` | 无额外效果 | 系统默认窗口框架 |

`electron/main.ts` 继续拥有 BrowserWindow 生命周期、窗口状态持久化、overlay 同步和应用退出语义；`electron/platform` 提供平台窗口选项，负责初始化和原生窗口按钮定位。

视频独立小窗加载应用自带的 `system-video.html`。开发版走主窗口的开发服务地址，打包版加载本地文件，使小窗在和主窗口同类的文档环境中加载视频。小窗最多等待 3 秒的 preload 就绪回执，加载失败、崩溃或提前关闭时结束请求，让视频服务回退到应用内浮窗。顶部左侧的红色按钮负责关闭，按钮以外的标题条可用于拖动窗口。

小窗初始化时包含所属工作区语言下的默认标题和关闭按钮名称。主进程在语言变化时通过 `system-video-window:host:copy` 更新这两项。提供文件名时，窗口标题使用原名。播放进度和声音由原有视频 IPC 继续同步。

Electron 43.8.12 的官方 macOS 运行时链接 macOS 26.5 SDK，最低运行版本为 macOS 12。macOS 26 及以上由 AppKit 绘制新版红绿灯。原生按钮圆心、目录树开关和主工具栏图标共用 38px 工具行的中心线。主窗按[界面风格](../src/shells/registry.ts)的 `toolbarInset` 同步下移，沉浸模式中心为 y=25px，经典模式和独立标签窗口保留 y=19px。首次显示采用默认风格，随后仅在首次收到有效外观快照或切换风格时更新所属主窗，预览和取消预览沿用同一流程。侧栏收起时，新版绿灯圆心、目录树开关及第一组模式按钮按 31px 的中心间距排列。目录树开关的左边距同时决定标题栏拖动区域和工具栏安全留白。macOS 在内容区之后放置与开关同尺寸的 `no-drag` 元素，按 Electron 收集区域的顺序从拖窗区域扣除开关热区。该元素固定在开关的位置，指针事件仍交给按钮，键盘顺序沿用按钮在文档中的原有位置。

主窗口启用vibrancy时，`mainWindowBackground`保持透明底色`#00000000`，MainLayout与body也保持透明，让目录树原有半透明背景透出macOS毛玻璃。禁止为掩盖快速resize露底而给整个页面外壳或vibrancy窗口填充不透明聊天背景；经典风格的实色`--app-bg`由右侧ContentArea和AgentRoot负责。沉浸风格在工作区内绘制背景和浮动侧栏，保留原生毛玻璃。未启用vibrancy的平台才使用与renderer一致的底色：暗色`#1e1e1e`、亮色`#f5f5f0`，Windows继续使用原有MainLayout实色。底色跟随nativeTheme更新，窗口关闭时清理监听；独立overlay仍透明。不承诺仅靠CSS消除macOS原生resize未绘制帧，保留目录树毛玻璃优先。

A1 自定义配色由主窗口可信快照投影到非 vibrancy 窗口底色；mainWindowBackground 缓存该有限颜色投影，nativeTheme 更新时不会重新覆盖成硬编码默认色。vibrancy 主窗口与 overlay 保持透明。来源与 IPC 规则见 [外观系统](appearance-system.md)。

经典风格的 macOS 目录树保留原生 `sidebar` vibrancy 和 `18px` 模糊。亮色叠加 `84%` 的 `surface.panel`，暗色叠加 `72%` 的 `surface.sidebar`。材质由 `DetailWrapper::before` 单层绘制，仅向右延伸最多 `12px` 承托主内容两个圆角。Windows 使用主题实色回退。材质边界见 [工作区布局](library-detail-workspace.md#48-侧栏材质与主内容圆角)。验证时在真实 macOS 窗口观察侧栏合成效果及收起、展开时的圆角接缝。

Windows 的 `titleBarOverlay` 策略收敛在 `electron/platform/windows/mainWindow.ts`：标题栏透明，最小化、最大化和关闭仍由 Windows 原生绘制，符号色跟随 `nativeTheme`。首行工具栏使用 Window Controls Overlay 提供的 `titlebar-area-*` CSS 环境变量计算右侧安全区，不能用固定 padding 覆盖不同 DPI；不支持环境变量时才回退到三枚标准 caption button 的宽度。

Windows 不模拟 macOS vibrancy。经典风格的目录树侧栏和主内容圆角背板通过 `data-platform="windows"` 使用不透明的 `--app-bg-sidebar`，亮暗主题分别继承自己的实色 token，避免圆角露出 BrowserWindow 默认白底。侧栏折叠按钮位于左上角并显式使用 `no-drag`，其余顶部空白仍可拖动窗口。文件模式的刷新按钮位于“工具”和“网页”入口之间；浏览器模式继续使用地址栏左侧的网页刷新按钮。

## 4. 平台能力归属

适合进入平台层：

- 标题栏、红绿灯、Windows caption buttons、vibrancy、Mica
- Chrome 等本地应用的系统路径发现
- Touch ID、Windows 凭据或系统身份验证
- taskbar、dock、系统菜单和平台通知
- 随包可执行文件路径，例如 `ffmpeg.exe`

继续保持共享：

- API / IPC payload 和错误语义
- React 页面及业务状态 owner
- 文件树、预览器、上传任务和 embedded browser 生命周期
- 跨平台文件路径拼接、系统对话框和 `app.getPath()` 能覆盖的目录

资料库下载的并发数保存在本机。完整应用窗口通过 preload 的 `setDownloadConcurrency` 将当前值传给 `fs:set-download-concurrency`。主进程只接受已登记窗口的可信顶层文档和 1 至 10 的整数，默认值为 3。所有窗口的 `fs:download-url-to-path` 共用主进程的文件传输上限。下调时允许正在传输的文件完成。浏览器下载、预览和上传各自保持原有调度。

平台能力如果需要跨 preload 暴露，先更新本专题和 `electron/electron-env.d.ts`，再提供 renderer service；页面不得直接新增原始 IPC channel。

工作区页签通过[窗口服务](../src/service/workspace-tab-windows.ts)调用只读的 `electronWorkspaceTabWindows.getRendererPrivateBytes()`。[preload](../electron/preload.ts) 读取当前渲染进程的 [`ProcessMemoryInfo.private`](https://www.electronjs.org/docs/latest/api/structures/process-memory-info)，将 KiB 换算为字节。该值涵盖同一进程中的所有页签和界面，无法拆分到单个页签。接口不接受进程号，读取失败或数值无效时返回 `null`。

macOS 的 CLI 仓库授权通过当前用户私有目录内的 Unix socket 交付。主窗口绑定当前登录身份，卡片通过 `electronLibraryAccess` 读取或结束 CLI 授权。renderer 只接收会话状态变化。主进程核对已配置的 API 地址、登录账号及服务端的仓库摘要，用户同意后由已登记的 Keychain 密钥签署独立的 `cli-session` 挑战。服务端和 CLI 必须同时支持此操作。交互及过期规则见[仓库访问锁](library-detail-workspace.md#仓库访问锁)。

固定媒体 Tool 的受控本地进程生命周期继续由共享 `electron/service/agent/agent-local-process-runner.ts` 持有，不按平台复制 Tool 或任务状态。Runner 只把“如何请求结束受管进程组 / 进程树”委托给 `electron/platform/processTree.ts`：macOS / Linux 终止独立进程组，Windows 使用系统 `taskkill.exe /T` 并在不可用时退回直接终止子进程。该能力没有 preload / IPC 暴露，也不是任意 Shell 入口；raw Shell 走独立的 Provider、Process Supervisor、Runtime 与权限链。当前媒体 fallback 也不构成任意宿主命令不可逃逸的证明。

### 4.1 Agent Shell 目标平台边界

当前应用启动时会探测平台 Provider；只有 macOS 系统 Zsh 的 `executionReady` 为真时动态注册 `shell.run@1`，Linux Bash 与 Windows PowerShell 继续保持不可执行且不注册。共享 Tool / Run / ToolRun 不按平台复制，解释器、方言分析、编码、启动参数和受管进程生命周期交给平台 Provider；Provider 仍以绝对 executable + argv、`shell: false` 启动，模型和 renderer 不能选择任意可执行路径。

macOS 开发预览中，`cwd` 仍只能是 Run 工作区逻辑路径，但受支持只读命令可以直接引用用户明确给出的宿主绝对路径。`ask / auto` 对这类外部路径读取进入确认，`full-access` 在 Analyzer 完整理解命令时直接执行；Shell 的 `~` 固定指向 Run 虚拟 home，不是宿主 Home。只读查看不先 `file.stage`，需要工作副本、修改或转码时才暂存，原样上传仍使用 `file.upload`。

Windows 的 `taskkill.exe /T` 失败后直接终止子进程，足以作为当前固定媒体子进程的保守兜底，但不足以证明 raw Shell 的任意孙进程已经清理。Shell V1 在 Windows 上必须使用 Job Object 或等价可验证 supervisor；否则取消只能报告 `termination_incomplete`，不能宣称双平台完成。当前 Shell 实现事实见 `docs/built-in-agent-shell-architecture.md`，宿主机迁移目标见 `docs/built-in-agent-host-execution-contract.md`。

### 4.2 QQMusicMac 本地歌词

QQ 音乐歌词缓存是明确的 macOS 专属宿主能力，但共享业务页面不复制成 macOS 版本：

- Electron main 使用 `process.platform === 'darwin'` 作为能力授权，并只读打开 QQMusicMac 的曲库/cache SQLite。
- `window.electronQQMusicLyrics.status()` 向共享 renderer 返回 `supported`、数据库存在性和读取错误。macOS 拒绝容器读取时，通过同一 bridge 的 `requestCacheAccess()` 让用户在系统目录选择器内确认 QQMusicMac 缓存目录。Windows / Linux 页面使用同一组件显示不支持状态。
- 系统路径只在 `electron/service/qqMusicLyricsService.ts` 中解析，renderer 不读取 `process.platform`、user agent 或硬编码 `~/Library/Containers`。
- `search/preview` IPC 仅允许主窗口 main frame。数据库缺失、缓存缺失、plist/QRC 解码失败使用稳定错误码，不以空数组或空 XML 伪装成功。
- 解密和预览是本机只读流程；最终 `.qrc.xml` 保存仍属于共享资料库上传能力，不是平台层或 Go 后端的本地访问职责。

完整契约见 `docs/qqmusic-lyrics-tool.md`。

### 4.3 Agent 随包 ripgrep

macOS 的 `lipo -verify_arch` 对 arm64 与 x86_64 分别调用，兼容一次只接受一个架构参数的 Command Line Tools。两次校验均成功后才发布 universal 资源。

`electron/platform/ripgrepExecutable.ts` 唯一解析 main 私有 rg 路径，不向 renderer / 模型暴露可执行选择。开发资源位于 `build/native/ripgrep/`，打包资源位于 `process.resourcesPath/ripgrep/rg[.exe]`、ASAR 外；不依赖 PATH、Shell 或其他应用。资源缺失返回明确不可用，由上层维持 literal / 目录 JS 兼容与 regex 失败语义。

构建依赖 `@vscode/ripgrep` 精确固定 1.18.0（rg 15.0.0），其可选平台包的全部 tarball / SHA-512 由 package-lock 固定。`predev / prebuild` 与 electron-builder `beforeBuild` 调用 `tools/prepare-ripgrep.cjs`；只在开发 / 构建阶段下载锁定 npm 归档，验证完整性及 name / version / OS / CPU，再提取固定普通 binary、LICENSE 和 metadata，不运行包脚本。已制备资源按版本、归档 integrity 及实际内容 hash 复验后复用；运行应用时不联网补装。

macOS 构建在本机用系统 lipo 将官方 arm64 / x64 binary 合并并验证两片，两个架构的应用都复制同一 `darwin-universal` 输出，不把宿主 arm64 optional 包视为 universal。Windows / Linux 按目标 arch 制备独立目录。`prepare-desktop-native.cjs` 接在原 SQLite hook 前，归一化 builder 的字符串 / 数字 arch，保留 SQLite 的 N-API 制备与 `false` skip-rebuild 结果。资源与 LICENSE 通过各平台 extraResources 复制；mac rg 纳入 `mac.binaries`，沿用[个人签名流程](local-macos-signing-and-release.md)。缺目标 lock、归档损坏或 universal 架构校验失败直接阻断构建。

rg 与既有 `omniflow-click` helper 都在各架构 app 组装前预合并为 universal，两个 app 内的对应资源字节相同。`@electron/universal` 默认拒绝相同 Mach-O，因此 `mac.x64ArchFiles` 只用精确 brace 列表 `Contents/Resources/{ripgrep/rg,computer-use/omniflow-click}` 允许跳过重复 lipo。该配置名来自依赖，并非允许这两份程序仅带 x64；两者仍必须含 arm64 / x86_64，两路径之外的相同 Mach-O 继续拒绝。

2026-10-21：macOS 真实 rg 版本、双架构 lipo、PATH 清空的结构化 grep、实际 app.asar 外资源布局和损坏 / 缺失 / hook 顺序测试通过。`tools/ripgrep-universal.test.ts` 使用真实 `@electron/universal.makeUniversalApp` 合并最小 app 夹具：无规则拒绝、仅 rg 规则仍拒 helper、完整精确规则成功；合并后两份资源仍与输入同字节且含两片，rg 在空 PATH 下可执行，另加的无关相同 Mach-O 仍拒绝。helper 只检查字节与架构，没有执行 GUI 能力。Windows x64、Linux x64 / arm64 仅完成归档校验和资源制备，未执行跨平台 binary。未生成完整签名发行包，不能把最小合并夹具视为发行验收。完整搜索契约见[文件与正文搜索](agent-file-search.md)。

### 4.4 可取消的二进制读取

[preload](../electron/preload.ts) 的 `electronAPI.fetchBinary(url, options)` 调用 [`http:fetch-binary`](../electron/ipc/http.ts)，返回 `status`、`headers`、`base64`、`receivedBytes` 和 `truncated`。指定正数 `maxBytes` 后，超限时只返回限额内的字节并标记截断。未传 `requestId` 的调用沿用原有选项，不占用可取消读取的名额。

- 请求写入端的 `close` 可能早于收到响应。以响应流的 `end` 作为正文完成信号，提前关闭、取消或异常都不能当作完整正文。
- 传入新生成的 UUID v4 作为 `requestId` 时，只允许无请求体的 GET。[主进程登记表](../electron/ipc/binary-read-registry.ts)核对已登记工作区窗口、当前顶层帧和去掉 URL 片段后的应用文档地址。每个 `WebContents` 最多同时登记 [3 个请求](../src/shared/binary-fetch.ts)，重复 ID 和超额请求在联网前拒绝。超时默认 60 秒，可调短。资料库解锁凭证沿用访问锁规则，附带凭证时禁止重定向。
- `electronAPI.fetchBinaryAbort(requestId)` 调用 `http:fetch-binary:abort`。只有发起请求的窗口和顶层帧能取消该请求，命中返回 `true`，其余返回 `false`。取消时主进程中止传输，原读取以 `null` 结束，preload 将其转为 `AbortError`。传输超时或意外中断会使读取失败。
- [工作区文档释放](../electron/service/workspaceLibraryRoute.ts)时统一取消该窗口已登记的在途读取，包括切换资料库、刷新或更换顶层文档、销毁窗口和渲染进程退出。同一资料库内的同文档导航保留请求。每次结束都释放缓存块和计时器，最后一个登记请求结束时移除窗口监听。

## 5. Renderer 演进准则

Renderer 平台适配按差异强度逐级处理，不能一开始就复制页面：

1. 颜色、背景、圆角、间距和安全区等纯视觉差异，继续通过根节点 `data-platform` 和共享 CSS token 处理。
2. 少量结构差异由共享页面读取 `src/platform` 的稳定平台事实，只让平台决定组件位置或是否展示；按钮行为、业务状态和事件处理保持单一实现。
3. 当同一窗口安全区或标题栏结构在两个以上页面重复，或一个共享页面出现三个以上平台 JSX 分支时，再建立 `src/platform/window-frame/`，抽取共享的窗口壳组件和布局 token。
4. 只有依赖 Electron / 操作系统 API 的能力才进入 `electron/platform/<os>/`。共享窗口生命周期、IPC 契约和业务 service 不按平台复制。

当前 `--windows-caption-controls-width` 由 `MainLayout` 统一计算，具体工具栏只消费该安全区 token；文件模式刷新按钮仍是同一份交互实现，仅在 Windows 与其他平台使用不同放置位置。现阶段没有第二套窗口壳，也没有重复的平台业务实现，因此不新增空目录或 capability 配置系统。

### 5.1 当前架构审查结论

2026-08-19 对 macOS / Windows 共存结构完成一次专项 review，当前结论如下：

- 未发现需要阻止合并的分层、状态双源、生命周期或 Electron 边界问题。
- `electron/platform` 的主进程宿主策略与 `src/platform` 的 renderer 平台事实职责清楚，继续保持现状。
- Windows 窗口按钮安全区由 `MainLayout` 单点计算，页面只消费 token；暂不需要新增窗口壳目录。
- 当前唯一的平台 JSX 布局选择是文件刷新按钮的位置，按钮行为和状态仍为单一实现，不构成分平台业务复制。
- macOS 规则均由 `data-platform="windows"` 或 main 侧 `win32` 分支隔离，静态检查未发现 macOS 行为改变。
- 残余风险是尚未在真实 Windows 上验证不同 DPI、最大化 / 还原、主题切换、窗口拖动和 caption buttons 点击命中；这些项目必须在 Windows 提测时完成。

后续 review 应先对照本节判断新增差异是否已经达到第 3 条的抽取阈值，而不是仅因新增一个平台判断就拆分目录。

禁止以下演进方式：

- 新建 `views/windows`、`views/macos` 或分平台复制整个 feature。
- 为了消除一个布尔判断，把单个布局选择设计成全局 capability 表。
- 页面自行读取 user agent、`process.platform` 或原始 preload 字段。
- 把 Windows 标题栏尺寸写成多个页面各自维护的固定 padding。

## 6. 构建与验证

每次运行 `npm run dev`，Vite 将 Electron 主进程、preload 和 worker 写入项目内的 `.cache/electron-dev/<Vite 进程号>/`。桌面启动器按进程号加载同一套产物，各开发服务使用独立目录，正常退出时清理自己的目录。开发窗口从项目根目录读取图标和内置插件。生产构建、安装包及直接加载构建产物的冒烟测试继续使用 `dist-electron/`，与已启动的开发窗口使用不同的 Electron 入口。`predev` 和 `prebuild` 仍会写入相同的[内置插件产物](../tools/plugin-isolation/prepare-first-party.mjs)，避免同时执行这两个准备步骤。[Vite 配置](../vite.config.ts) · [本地启动器](../desktop-main.mjs)


日常编译验证入口：

```bash
npm run build
```

该命令不调用 `electron-builder`，不会触发 macOS 代码签名。生成平台安装包时使用：

```bash
npm run build:mac
npm run build:win
```

`build:mac` 是底层打包入口，要求签名钥匙串已经解锁。正式 macOS 发版统一使用 `npm run release:mac -- <version> [--publish]`，不要把日常编译验证和签名打包混在一起。

macOS 可以生成 Windows NSIS 产物，但交叉打包不能替代 Windows 运行验证。Windows 相关改动至少需要在 Windows 10/11 或 Windows 11 ARM 虚拟机中验证：

- 安装、启动、退出和覆盖安装
- 最小化、最大化、还原、关闭和拖动窗口
- 100%、125%、150% DPI
- 亮色、暗色和跟随系统
- 内置浏览器 `WebContentsView` bounds
- overlay 在最大化、多屏和视频硬件加速场景下的覆盖与点击
- 文件选择、保存、下载目录和本地可执行文件发现

Windows 正式发布还需要在 x64 Windows 上做最终冒烟，并配置代码签名，不能只以虚拟机或 macOS 交叉构建成功作为发布结论。

macOS 应用内更新的状态 owner、更新源、签名要求与本地验证流程见 `docs/desktop-auto-update.md`。自动更新属于共享 Electron 能力，平台层只承载签名、安装器和目标产物等真实平台差异。

## 7. 维护规则

出现以下变化时必须更新本文：

- 新增平台目录、平台 bridge 字段或平台专属宿主能力
- 修改 macOS / Windows 标题栏和安全区策略
- 修改分平台构建、签名、安装或发布方式
- 平台差异开始影响共享业务契约

平台目录只收纳真实系统差异。不要为了目录对称提前复制共享模块，也不要创建 macOS / Windows 两套业务实现。

## 第一方插件开发运行（C2）

macOS 第一方 CSV 已接入独立 sandboxed WebContentsView。开发启动显式移除 vite-plugin-electron 默认 `--no-sandbox`；主窗口/overlay/系统视频窗口共用的 preload 改为明确的 CommonJS `dist-electron/preload.cjs`，专用插件 preload 要求 `process.sandboxed`。未扩大 Windows/Linux 插件支持声明；完整验证范围见 [C2](plugin-system-c2-csv-viewer.md)。

D1 增加 macOS 本地插件管理：私有 ZIP staging、版本 index、固定四个 session 槽位清理后复用、文件选择拦截、运行资源观测和恢复模式。安全启动支持 `OMNIFLOW_DISABLE_THIRD_PARTY=1` 或 `--disable-third-party-plugins`；不依赖第三方执行提供管理/恢复。平台限制与证据见 [D1](plugin-system-d1-management.md)。
