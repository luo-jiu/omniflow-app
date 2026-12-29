# File Explorer 与 File Viewer 边界说明

标签栏右侧“更多标签”图标按钮常态透明无边框，悬停显示主题背景；圆角使用 `--app-radius-medium`（10px），不保留常驻底框。

Agent 的 `omniflow-library:` 引用由工作区解析并复用文件打开、树定位能力。`omniflow-local:` 引用与系统文件选择器、外部拖放共用[本机文件预览](#41-本机文件预览)。

归档卡片和 Viewer 项的「在目录树中定位」按当前资料库和目标节点 ID 请求定位。工作区恢复收起的目录树，目录树核对到根目录的父链，按需读取各级直接子项，沿目标路径展开需要查看的原始目录。目标行显示后才提交选中与滚动，右侧保留原预览。连续请求以最后一次为准，手动选择或切换资料库会取消过期定位。目标不可用时提示失败并保留原选中项。

Agent发布后的目录刷新、根目录右键刷新及折叠分支缓存失效规则见 [Agent发布与目录树同步](agent-publication-refresh.md)。刷新仍由目录树owner持有，不复制Agent或Viewer状态。

创建、复制、移动、重命名、恢复的通用事件与删除选中项清理见 [内部节点变更 UI 同步](internal-node-ui-synchronization.md)。通知必须携带账号、后端和资料库，预览改名只更新标题，不重开 tab 或释放媒体。

更新时间：2026-10-02

适用范围：`features/file-explorer`、`features/file-viewer`、`contexts/FileViewerContext.tsx`、`views/library/detail/` 中与文件树、文件打开、预览 tab、预览分发和缓存恢复相关的代码。

## 1. 概述

目录树跟随当前库的服务端版本更新。保持窗口可见时，从 CLI 或其他客户端整理文件也会更新已展开的目录与标签。需要立即核对时，可在目录树空白处右键，或点顶端加号，选择「刷新」。[跨客户端同步与缓存规则](internal-node-ui-synchronization.md)

在空白处右键可排序根目录，右键文件夹可排序其直接子项。两者均提供「排序」子菜单，包含名称升降序、创建时间和修改时间的新旧顺序。名称中的数字按数值比较，例如 2 排在 10 前。相同值沿用原顺序。排序写入当前顺序，后续上传照常追加。

同级连续选中至少两项时，菜单显示「排序所选项」。选择可以包含文件和目录，按目录里的原顺序提交 ID，只重排这几个位置。跨层或中间有未选项时隐藏此菜单。服务端在事务中复核选区；顺序或连续性已变时，提示重新选择并刷新该层。没有重试或扩大排序范围。选区的相邻行共用圆角外轮廓，悬停和操作仍以单行为单位。

B1 的目录基础菜单通过稳定的 `omniflow.node.*` 命令 ID 回传。DirectoryTree 使用宿主捕获的原节点上下文，经注册表用命令键分派。设置内置类型回传 `set-built-in-type:<类型>`，类型须属于现有枚举。归档开关、批量设置、排序和原始目录动作也使用稳定键。原生菜单、浮层菜单和快捷类型行使用同一分派逻辑，菜单名称由各呈现方按所属窗口语言读取。参见 [B1 贡献入口](plugin-system-b1-contributions.md)。

macOS 的目录树节点、根目录空白处和文件页签都使用 Electron `Menu.popup`。macOS 14 及以上在节点菜单第一层用原生 `palette` 横排最多七个标签色点，较早版本的 macOS 以原生子菜单列出这些颜色。快捷色点取自侧栏「所有标签…」上方的标签并沿用其排列顺序。原生菜单和 Overlay 共用普通操作的定义。一级操作使用 `directory-menu-action-icons.ts` 的统一细线图标。原生菜单的线条操作图标以 16×16 pt 模板图跟随系统菜单前景，Overlay 版跟随菜单项文字颜色。原生子菜单用勾选标记当前类型及归档模式。内置类型子菜单复用当前目录图标主题的闭合文件夹资产，通过共享的 `DIRECTORY_MENU_ICON_SIZE` 使用与一级操作相同的 16×16 槽位。Vite 构建时从共享 SVG 生成 1× 和 2× PNG。应用启动时载入系统色板模块。主进程按菜单需要的图标标识创建并缓存 NativeImage，选定条目后回传动作键。视口边界和浮层位置在切换到浮层菜单时计算。`DirectoryTree` 从本次打开时的条目取得命令，继续使用原节点及选区。右键选区内的任一行会固定整组选中节点，右键其他行则单选命中行。多选菜单按文件和目录共同支持的类型与命令显示，文件插件还须支持所选数量。切换资料库、账号或卸载目录树时取消当前菜单，属性和删除确认继续使用各自的 Overlay。

目录树打开菜单时从本机偏好 `app-built-in-menu-mode` 取得展示方式。快捷模式通过同一份节点快照给原生菜单和浮层传递 `built-in-type-palette`，其中包含整个选区均可使用的类型与名称。所有选中项的内置类型一致时才显示选中状态。选择图标及切换归档继续使用目录树已有的配置命令。归档的显示条件见[内置类型与归档模式](built-in-type-and-archive-mode.md#31-右键菜单)。

多选设置类型或标签作用于每一个显式选中的节点。删除和存储迁移作用于整棵子树，选中的父目录已覆盖其子项时只提交父目录。删除先确认一次，再将各个根移入回收站。迁移统一选择目标存储后提交，跨目录共享的物理对象只进入一次迁移任务。

文件标签栏复用目录菜单呈现和命令入口。针对资料库节点的标签菜单在关闭操作下提供属性、下载和适用的打开方式。目标取自右键标签的节点身份，目录树尚未载入该节点时，使用同库的节点详情。外部预览和系统标签提供关闭操作。

资料库视图的文件右键菜单用 `buildViewerNodeMenu` 编排共享操作。打开、播放或图片工具排在前面，随后按重命名、属性、定位、下载、标签、删除的顺序显示当前项支持的操作。色板和「标签…」保持相邻。删除单独放在末尾。视图负责提供目标节点与回调，菜单层保留动作键。每个操作都指定目录树的圆角 SVG，系统菜单和应用内菜单使用相同顺序。应用内菜单无论有无标签色板均使用目录树的紧凑样式。

目录树、文件页签、最近打开、标签结果和内置视图共用 `useLibraryDownload`。右键菜单统一写「下载」。页面按命中项保存原文件，单曲和单集取实际媒体节点，单本漫画按目录下载。目录树多选只处理最外层选中项，一次选择保存位置。标签页和最近列表按右键命中的单项处理。

目录树中的所有文件和目录均可下载，包含归档、合集及其上级目录。多选时同样保留全部子目录。只有目录树节点菜单使用 `directory-tree` 来源。内置视图、文件页签、标签结果和最近打开仍隐藏归档与合集的下载项，从这些入口下载普通目录时若发现嵌套归档，会在写入前停止并提示选择单项。用户取消目录选择或写入开始前离开视图时不创建文件。写入开始后可切换视图，同一批次继续使用原库与账号，切换账号或后端后停止请求后续文件。

「下载并发数」在本机保存为 `app-library-download-concurrency`。渲染进程先确定目录层级和同批文件名，再由文件队列轮流处理不同批次，取得名额后才请求原文件链接。同一窗口内获取链接与写入共用上限，主进程另外限制所有窗口同时传输的文件总数。某批次失败时停止分派该批次的新文件，等待已开始的任务结束后报告错误，其他批次继续。

Electron 的 `fs:ensure-directory` 和 `fs:download-url-to-path` 在所选目录下保留层级与空目录。主进程拒绝穿过子目录符号链接。每个文件先写独立临时目录，再用 `publishNewOutput` 保存到目标位置，遇同名文件自动追加编号。失败时清理临时文件，已完成的文件保留。

快捷色板以 `nameFromPreset` 标记尚未写入资料库的预设条目。原生菜单和应用内菜单用同一预设键按窗口语言生成名称与可访问标签。资料库已保存的标签名称原样显示，颜色、排序和动作键沿用条目数据。

左击或右击侧栏标题栏放大镜前的加号时，从实际点击位置打开目录树空白处的根菜单。键盘激活时锚定按钮左下角。选择根菜单里的「新建标签」后打开新建弹框。空白菜单将命令放在「新建文件夹」下方，16×16 的图标槽内显示 12px 红色标签圆点。系统菜单和 Overlay 共用圆点路径及颜色，系统菜单图像保留原色。

「标签…」打开完整文件标签选择器。点击快捷色点则直接处理右键命中的节点或其所在的多选范围。颜色项在全部目标已应用时显示勾选，点击按最新的节点绑定状态添加或移除。侧栏「标签」列表、标签结果页签、目录树节点和查看器共用 12px 深描边色点。目录树各层的最右一枚色点沿侧栏右缘对齐。每行最多显示三枚，较新的绑定叠在左侧上层。目录树内的名称、分组标题和标签色点均不显示悬停气泡。色点的读屏名称保留全部标签名。树的滚动区观察实际挂载的行，跟随展开动画后的行替换，按视口附近的节点批量读取标签摘要。提交后按账号、库和节点刷新对应摘要。

`ThemedDirectoryIcon` 从只读外观快照取得彩色文件夹、线条文件夹或简约线条。文件夹图标按类型和开合状态选择，归档状态由独立的名称颜色和字重表达。`ThemedFileIcon` 在现有文件图标解析之后应用简约线条的基础文件资产。图标元素直接响应外观变化，目录树继续独立维护节点语义、开合和警告。详见 [外观系统](appearance-system.md)。

图集网格、图片详情和单图预览共用工作区的文件标签摘要。右键命中有效缓存时直接展示勾选。首次读取、摘要失效或同一节点的快捷打标尚未完成时，菜单等待该节点的最新结果，最多 700ms。超时只保留「标签…」入口，避免把未知颜色显示为未选中。期间切图、切页、再次点击或窗口失焦会取消待开的菜单。

OmniFlow 当前的文件浏览主链路不是一个模块完成的，而是 3 层配合：

- `file-explorer`
  - 负责目录树、节点装载、目录变更、文件打开入口
- `file-viewer`
  - 负责预览 tab 状态、当前激活文件、viewer 分发
- `library detail`
  - 负责把“文件区”和“浏览器区”装进同一个页面工作区，并决定当前显示哪一块

这三层最重要的边界是：

- 文件树不拥有预览 tab 状态。
- 文件预览不拥有目录树结构。
- 页面工作区不直接实现文件类型分发，而是编排两者。

## 2. 模块地图

当前关键模块：

- 文件树侧边栏
  - `src/features/file-explorer/DirectorySidebar.tsx`
- [目录树入口](../src/features/file-explorer/components/directory-tree/index.tsx)装配同一棵树的交互和行展示。外部仍从原入口取得 [DirectoryTreeHandle 与页签菜单请求类型](../src/features/file-explorer/components/directory-tree/types.ts)。
  - [展开和加载](../src/features/file-explorer/components/directory-tree/hooks/useDirectoryExpansion.tsx)从原树投影可见行与索引，维护原始目录打开许可。[定位](../src/features/file-explorer/components/directory-tree/hooks/useDirectoryLocate.ts)负责逐段补齐路径和等待目标行，折叠前由入口取消过期请求。
  - [拖放会话](../src/features/file-explorer/components/directory-tree/drag/tree-drag-session.ts)保留本次拖动的选择和展开快照。[内部移动](../src/features/file-explorer/components/directory-tree/drag/tree-move.ts)与[外部上传命中](../src/features/file-explorer/components/directory-tree/drag/useTreeDropTargets.ts)各自决定何时保留或还原，文件传输仍走原有服务。
  - [菜单会话](../src/features/file-explorer/components/directory-tree/context-menu/use-directory-menu-session.ts)核对窗口请求和库范围。[命令分派](../src/features/file-explorer/components/directory-tree/context-menu/directory-menu-actions.ts)使用打开时捕获的目标。行内[改名](../src/features/file-explorer/components/directory-tree/hooks/useDirectoryRename.ts)和[标签展示](../src/features/file-explorer/components/directory-tree/DirectoryTreeLabel.tsx)仍在同一树实例上工作。
- 文件树核心 hook
  - `src/features/file-explorer/hooks/useRepositoryTree.ts`
- 文件类型身份解析
  - `src/features/file-identity/`
- 文件预览上下文
  - `src/contexts/FileViewerContext.tsx`
  - `src/contexts/file-viewer.context.ts`
  - `src/contexts/file-viewer-cache.ts`
- 文件预览 hook
  - `src/hooks/useFileViewer.ts`
- 文件分发器
  - `src/features/file-viewer/components/file-dispatcher/index.tsx`
- 页面编排
  - `src/views/library/detail/index.tsx`

## 3. 分层职责

### 3.1 File Explorer

目录树根据侧栏可用宽度和当前展开分支的最大深度计算缩进。屏幕外的已展开层级也参与计算，收起的后代退出计算。上下滚动时缩进保持稳定。宽度和展开节点相同时，各行回到相同位置。

`DirectorySidebar.tsx` 是文件树容器，负责：

- 挂接 `useRepositoryTree`
- 目录树节点的展开、双击、懒加载
- 上传成功后的节点追加
- 删除、重命名、配置变更后的树更新
- 自动导入触发的节点追加
- 右键属性弹窗的数据编排，包括目录树逻辑位置和文件物理存储位置展示
- 上传确认弹框的数据编排，包括目标目录、待上传文件摘要和可选 storage provider
- 删除二次确认弹框的数据编排；确认弹框走 overlay 子窗口，不能在侧边栏 Popconfirm 中展开

它不负责维护“预览 tab 列表”，只在文件被打开时通过 `onFileOpen(...)` 把结果交给外部页面。

右键「属性」展示节点名称、目录树图标、位置、类型、大小及本地时间。「位置」是从资料库根目录到节点自身的完整路径，如 `/音乐` 或 `/音乐/现场/录音.m4a`。文件显示后缀与 MIME，目录统计包含整个子树。图标沿用目录树的类型映射。内置类型和归档模式列在「视图与模式」。时间格式为 `YYYY年M月D HH:mm:ss`。

- 文件的「存储位置」使用节点详情中的服务与桶，保留服务地址、类型和对象键。历史记录缺少位置时显示「未记录」。后端标记 `storageBucketInferred` 的桶源于当前服务配置，在文件属性中视为未记录。文件大小也以本次详情为准，已知空文件显示「0 B」，缺少大小记录显示「未记录」。
- 文件夹属性与「迁移到其他存储」共用同一个分布视图，从 `GET /v1/libraries/:libraryId/storage-distribution?nodeId=N&groupBy=bucket` 读取文件夹子树的分桶统计。每个存储服务显示磁盘图标、文件数、容量及一根等宽的占比条，按容量从大到小排列。每根条的填充比例为该服务上的文件大小除以所有文件的总大小，计算口径保留在读屏名称中。显示的百分比最多保留一位小数，合计为 100%。同一服务下有多个桶时，在该行下列出各桶明细。
- 同一对象的多处文件引用分别计入文件分布。缺少存储位置的文件单列。总大小为零或包含大小未知的文件时，显示原因，保留文件数、已知大小和桶明细。迁移队列仍按去重后的物理对象执行。两种统计都来自数据库，打开弹框无需连接存储服务或读取文件内容。
- 文件夹属性的「包含」列出整个子树的文件数和子文件夹数，起始目录不计入。子文件夹数取自同一次聚合的 `subfolderCount`。旧服务缺少该字段时只展示已知文件数。
- 弹框先打开并展示「正在计算...」，聚合结果在原弹框内更新。空目录显示「0 个文件，0 个子文件夹」和 `0 B`，请求失败或旧服务缺少分桶字段时显示「统计暂不可用」。属性弹框最大宽度为 350 px，存储占比条高 3 px，分布较长时允许滚动。

上传确认弹框由主 renderer 读取 `/v1/storage/providers`，提供以 `/` 开头的目标逻辑路径、文件摘要和存储状态。单文件展示类型图标、文件名和大小。多文件及文件夹展示文件数、总大小和前三个文件，点「查看全部」后在限高列表里浏览。上传文件夹显示首层目录名，清单按相对路径区分同名文件。存储桶使用中圆角下拉，触发器和选项都用同一枚存储图标和文字展示健康状态，选中项单独标记。默认 provider 初始选中，后台探活更新状态时保留用户选择。

点击「上传」会在当前浮层中等待主 renderer 重新探活一次。存储不可用、探活失败或缺少可用配置时，提示显示在下拉下方，保留已选文件、目标路径和暂存来源。换桶或重试可再次检查。主进程验证通过后才关闭浮层，主 renderer 将同一批次和已确认的 provider 交给上传中心。

右键新建文件通过 `create-file` overlay 子窗口在整个客户端内居中展示文件名和单行存储桶选择，不再挂在侧栏 DOM 内，也不额外弹上传确认 overlay；主 renderer 的 `useCreateFileOverlay` 负责 provider 读取、探针订阅和实际创建，overlay 仅持有表单草稿，健康状态通过 `updateProps` 同步。创建或存储门禁失败时重新打开表单并保留名称、所选存储桶及错误提示，取消 / 关闭后停止本次订阅，切库或账号改变后取消独立浮窗并忽略迟到确认；存储桶使用紧凑单行显示，并实时订阅应用级对象存储探针状态。初次自动选择按“健康 provider > 默认 provider > 未知 provider > 失败 provider”排序；多个健康 provider 中仍优先默认项，用户手动切换后不再被后台探活刷新覆盖。上传确认不复用这套绿色优先规则，仍自动选择后端默认 provider。实际写入要求精确匹配选中的存储别名，且新鲜状态为 `ok`。状态未知或超过 1 分钟时复用资源监测 runtime 刷新一次，同一时刻的请求自动合并。

新建空文件使用专用的 `POST /api/v1/nodes/empty-file`。服务端校验用户、库、父目录、同名冲突和所选存储，按 `text/plain; charset=utf-8` 创建零字节对象，防止空 `.ts` 被推断为视频。文件、存储绑定和操作回执一同提交。确认成功后才发布树和内容通知、追加节点。目录创建、已有文档保存及其他上传入口仍使用各自协议。

- 请求始终带上 `clientOperationId`、`libraryId`、`parentId`、`name`、`ext` 与 `storageProvider`。回执不明时用同一组参数向 `POST /api/v1/nodes/empty-file/status` 核对。查询时尚无记录也可能因为原请求还在路上。只在用户再次确认并按原意图核对后，才允许沿用原操作号重试。
- 原操作结果未明或已提交但当前详情无法核对时，保留原文件名和原存储别名即可用原按钮再次查询。此时若列表加载中、读取失败、原桶离线或仅剩大小写不同的别名，本次确认只查回执，不写对象。修改名称或切换存储后仍须通过正常门禁。
- 查询和重放返回的是创建时的快照。按节点 ID 复查现状，文件已被改写、改名、移动、回收或无法核对时，不将旧结果追加到树。不能用同名文件认领操作。旧服务缺少入口、回执丢失或结果无法确认时保留资料，绝不回退到客户端建空壳、空写、软删或彻底删除。
- 同一逻辑表单内保留操作号。结束表单、关窗或重启后不自动提交或恢复，新开表单为新意图。遇到未确认结果，应先在原库刷新核对。服务端仅在签发后 24 小时内接受尚无回执的操作，已提交回执保留 7 天。

右键新建文件夹不打开弹框。主 renderer 直接用基础名“新建文件夹”和 `conflictPolicy=auto_rename` 请求后端，由后端在同级锁内返回权威的不重名名称；单个创建结果走目录树即时追加，不进入上传批量追加队列。新节点出现后立即复用现有行内重命名输入并全选名称，`Enter` 或鼠标失焦提交重命名，`Escape` 退出编辑但保留已创建目录。折叠的普通父目录会进入展开 / 懒加载链路，使新节点可见；前端不得先插入无法恢复的临时假节点，也不得只根据当前已加载兄弟节点猜测最终名称。

回收站列表会展示文件节点的物理存储位置；目录节点使用后端返回的 `storageLocations` 聚合子树内文件实际分布。前端默认只展示前两个存储位置，更多位置通过行内“更多”按钮展开。

目录树内的文件、普通文件夹、内置类型文件夹和归档文件夹均提供「复制相对路径」「复制仓库路径」「复制到...」和「移动到...」。「复制相对路径」写入以本库根目录为基准的逻辑路径，例如 `/视频/示例.mp4`。「复制仓库路径」同时写入资料库名称，例如 `win:///视频/示例.mp4`。

资料库路径选择器按[界面准入标准](ui-display-readability-baseline.md#71-已确认结论)沿用目录树的同级顺序。视频处理的保存路径与浏览器捕获的保存弹窗共用这一规则。

复制和移动共用同一目录选择器。弹框右上角复用标签页的列表／网格胶囊。列表从一级目录开始，网格按相同顺序展示当前目录的直接子项。单击选中目标，双击或按 Enter 进入目录；左箭头返回上一级。两种视图共用选区、已读取的目录和目标校验。同一行显示仓库下拉和库内路径。双击路径可原地编辑，回车后按输入展开并选中目标。输入 `win:///视频` 这样的限定路径会同时切换仓库。输入 `/` 可选择库根。

标签浏览的当前位置、键盘焦点和选区归当前标签及目录所有。列表与网格切换共用选区，拖出窗口时也随该标签交接。网格可从空白处拖动框选，Cmd/Ctrl 点选可增减项目，Shift 点选可连续选择。文件和目录卡片禁用原生拖放。路径选择器使用相同的空白框选手势，框住多项可切换视图核对；复制、移动等单目标操作需收敛到一个可用项目才可确认。

仓库下拉使用通用 `CompactSelect`。带锁仓库在名称前显示锁，下拉选项为锁预留等宽位置，仓库名左对齐。选择受保护的目标时，先查询本机授权。有授权即可浏览，否则显示「解锁以浏览」，允许预填路径。用户主动点击后才发起 macOS 系统验证，成功后展开目录并定位预填路径，仍要单独确认复制或移动。取消验证、路径不存在或读取失败时留在选择器，可修改路径或重试。跨库确认时复查源库、目标库的访问权限。目标重新上锁时收起目录，保留选中路径，解锁后需要再次确认。外部目标使用 `picker-target`，保留窗口当前仓库的授权优先级。主进程按源库和目标库选取复制、移动所需的设备凭证。

路径右侧的「新建文件夹」在当前选中目录下创建，支持库根和移动的原父目录，禁用源文件夹及其后代、多选和未解锁的目标。Enter 创建，Esc 放弃名称。创建只携带所在库的授权，使用 `strictParent: true`、`conflictPolicy: "error"`。创建成功后按回执 ID 刷新父目录并选中新目录，读回失败时提示刷新。创建是单独的写操作，之后取消复制或移动会保留新目录。服务端须先支持严格父目录检查。

文件夹操作包含整棵子树，目标不能是自身或后代。复制遇到同名由服务端自动命名，副本的内置类型、归档模式和标签按现有复制契约使用默认值。移动保留节点，只允许选择其他目录。取消选择不会提交。同库复制和移动沿用原有请求。跨库复制通过同一复制端点提交源库 `libraryId`、目标库 `targetLibraryId` 和目标目录 `parentId`。前端按目标库及目录核对回执，刷新目标库的目录树并通知打开该库的其他窗口。跨库移动通过批量移动端点提交目标库和目录。移动回执包含原节点和整棵子树 ID，源窗口据此刷新原目录并清理已迁出的预览，目标窗口刷新目标目录。文件原存储、内置类型、归档及标签关联随节点保留。

### 3.2 `useRepositoryTree`

`useRepositoryTree.ts` 当前是文件树真正的 owner，负责：

- root node id 解析
- expanded keys
- 按 repository 维度保存 `treesCache`
- snapshot 恢复与脏重建
- 懒加载子节点
- 目录节点和文件节点的树内增删改
- 文件双击打开时的文件类型解析入口与回调派发

目录树组件将当前节点的加载状态传给 Semi Tree。刷新清理折叠目录的子项后，再点展开箭头会重新读取。展开请求失败时清除加载提示，用户可以再次点击重试。

顶部「展开下一层」需要先选中可见目录。每点击一次，所选目录及其子树推进一层，按需并发读取直属子项。隐藏展开箭头的内置目录默认跳过，单独选中这类目录再点展开可打开它的原始目录。

目录树在拥有交互焦点时显示强调色选区，点击或将键盘焦点移到树外后保留选区并改用中性灰底。目录工具栏保留进入工具栏前的焦点状态。树内有选区时，顶部收起按钮递归收起选中的可见目录及其所有后代。树失焦或选区为空时，按钮递归收起整棵树。收起清除对应范围的展开状态和临时打开的原始目录。树内选区仅有文件或不可见节点时，选区范围内无目录可开合。点击目录树空白处可清除选区。选区由目录树持有。

它拥有“树结构事实”，不应该顺手拥有文件预览状态。

### 3.3 File Viewer

`FileViewerContext.tsx` 是预览状态 owner，负责：

- 当前激活文件状态 `fileState`
- 预览 tab 列表 `tabs`
- 当前激活 tab id
- 打开文件到 tab
- 激活 tab、关闭 tab、按 nodeId 关闭 tab
- 预览 reload token
- 预览 tab 排序
- 按 tab id 静默更新现存 tab 的签名 URL / content revision，不改变当前激活 tab
- 按 cache key 恢复/保存预览状态

它拥有“预览事实”，不拥有目录树数据，也不负责知道某个节点是否还在树中。

### 3.4 File Dispatcher

文件事实链决定 `fileType`，`viewerId` 表示打开方式。[内置查看器](../src/shared/viewer-contribution-id.ts) 由 BuiltInDispatcher 分发，额外可信贡献通过 registry 匹配。

多个候选时提供查看器选择与按格式关联；新贡献不会自动接管。FileViewerContext 是选择与 tab generation 的 owner，保持同一文件单 tab。贡献缺失或错误时保留原选择/恢复数据并回退内置；本机、外部 URL、媒体和归档暂不开放额外匹配。

分发器不拥有树、账号或文件事务，不在匹配时读取正文。契约、旧 key 兼容及清理见 [B2 查看器状态恢复标识](plugin-system-b2-viewers.md)。

第一方 CSV 已通过 B2 打开方式接入隔离 View，显式授权当前文件后才加载；切换工作区/撤权/关闭时释放 native view，阅读快照仍复用 Viewer Session，详见 [C2](plugin-system-c2-csv-viewer.md)。

## 4. 文件打开链路

当前文件打开链路可概括为：

```text
DirectoryTree double click
  -> useRepositoryTree.handleDoubleClick()
    -> getFileLink / file-identity resolveFileType
      -> onFileOpen(fileUrl, fileName, fileType, nodeId, options)
        -> page / file viewer context
          -> FileViewerContext.setFileUrl(...)
            -> file-dispatcher 渲染对应 viewer
```

关键点：

- 文件树负责“把节点变成可打开文件信息”。
- 打开已有文件只读取资料。文本和「最近打开」始终请求新链接。取链失败时不重试、不开空页，即使旧文本缺少存储对象也不补写空内容。普通打开沿用错误日志，预览和「最近打开」将错误交给仍有效的请求方提示。新建文件的首次初始化和用户主动保存仍由各自入口执行。见[打开回归测试](../src/features/file-explorer/hooks/useRepositoryTree.mutations.test.tsx)。
- 文件预览负责“把文件信息放进当前预览状态和 tab”。
- 文件和归档的打开流程在首屏就绪前保留预览区的主题底色。读取完成后显示正文或首屏列表，失败或空内容分别显示对应状态。
- 文件类型解析当前由 `src/features/file-identity/` 提供统一 resolver，并由 `useRepositoryTree` 在打开链路中调用，不发生在 `FileDispatcher`。

这意味着如果以后要改“文件类型怎么判”，优先改 `file-identity` 的 resolver 和打开链路传入的上下文，不要往分发器里塞更多判断。

### 4.1 本机文件预览

在仓库列表或仓库内，使用「文件 → 打开本机文件…」、macOS 的 ⌘O 或其他平台的 Ctrl+O 选择一个或多个文件。仓库列表还提供工具栏按钮和空白处右键入口，无需先进入仓库。返回列表会关闭该页的临时预览。

- 从系统拖到文件标签栏时按插入线放置，拖到正文时追加标签。仓库内的独立文件窗口同样接收。拖到分屏的一侧时在该侧打开第一个新文件，原文件另留标签，另一侧不变。
- 同一工作区以路径区分同名文件。重复打开会定位到已有窗口和分屏，批量打开优先激活第一个新增文件。跳过文件夹和不支持的项目，不递归遍历。
- 系统文件拖入本机文本编辑区会打开标签，拖动文字仍由编辑器处理。拖到资料库目录树仍走上传确认。Agent 附件区、其他可编辑输入区、嵌入网页、模态框和专用播放窗口保留各自的交互。应用内节点拖放与页签移动沿用原流程。

本机标签使用独立资源引用和空 `nodeId`。打开和编辑本机文件不上传、不写入资料库最近打开记录，也不将内容交给插件或 Agent。文件名与类型识别沿用[普通文件类型表](../src/utils/preview-file-type.ts)。图片、PDF、[XLSX 表格](viewers/file-viewer.md#xlsx-只读预览)、可解码音视频由内置查看器展示。XLSX 需读取完整工作簿，单文件上限为 128 MiB。

当前窗口通过系统选择器选取或实际拖入的可写 UTF-8 文本，在 1 MiB 以内支持[本机文本编辑](viewers/text-viewer.md#38-本机文本编辑)。Markdown 和 HTML 按源码显示。更大的文本只读，按约 128 KiB 分页，可直接跳页，分界处保留完整字符及 CRLF。仅点击路径引用不授予编辑权限。写回通过单独的 IPC 校验当前窗口与临时地址，预览协议仍只允许读取。

受信工作区通过 `file:preview-local` 打开普通文件。主进程固定只读文件句柄，返回临时 `omniflow-local-file` 地址，标签缓存只保存资源引用。读取按需分段，支持 GET、HEAD 与单段 Range，不再设置统一的 32 MiB 文件上限。PDF.js 单独请求所需区间。文件原地变更导致后续读取失效时，可刷新标签重新打开。关闭标签释放读取权限，后台仍由播放器持有的资源随播放释放。窗口销毁或主文档重载时主进程统一回收。

## 5. 树状态 owner

当前树状态主要包括：

- `selectedRepository`
- `rootNodeId`
- `expandedKeys`
- `treesCache`

每个 `DirectoryTree` 实例通过[选择逻辑](../src/features/file-explorer/components/directory-tree/hooks/useDirectorySelection.ts)持有多选结果 `selectedNodeIds` 和 Shift 范围锚点 `selectionAnchorKey`。选择事件在树容器统一委托到 `.semi-tree-option[data-key]`，点击文件名、图标或行内空白使用同一套普通点击、Shift 范围和 Cmd/Ctrl 增量选择规则。展开箭头只负责展开，不改变选区。范围按可见树的深度优先顺序计算，普通点击会清掉旧范围并重设锚点。向外通知时仍从原树解析首项和主节点，折叠隐藏的节点也可能在选区内。

`LibraryDetail` 将同一选择事件的完整 `selectedNodeIds` 只读投影给 Agent 与工具区，不能用 `primaryNode` 重建成单选。事件额外提供对应 `selectedNodeIds[0]` 的 `firstNode` 用于显示；页面将首项、主节点和 ID 数组合在同一个选区投影中，改名、移动、删除同步节点元数据。Agent 多选文件、文件夹或混选时显示“选中：第一项名称 等”，首项暂不可解析时回退“选中：多个文件”；单选保留名称。`primaryNode` 仍只用于推导当前目录（目录自身或文件父目录），清空选择后回退资料库根目录，不增加第二份选区 owner。

上述结构状态都在 `useRepositoryTree` 内维护，并按 `libraryId` 做 snapshot 缓存；节点选择状态属于当前 `DirectoryTree` 实例，不写入树结构 snapshot。

当前缓存行为：

- 正常切页时恢复树快照
- 标记 dirty 时按展开状态重建树
- 保留可见展开分支，避免切回来整树折叠
- 显式释放工作区时，`workspace-resource-release` 会按 `libraryId` 清理目录树 snapshot 和 dirty marker；session release 会全量清理。dispose 期间 `useRepositoryTree` 不再保存 snapshot，避免旧展开状态被写回。

规则：

- 树结构相关状态不要复制到页面层再维护一份。
- 页面层如果要刷新树，应通过 `DirectorySidebarHandle.refreshNodeSubtree(...)` 或 hook 暴露的方法做，而不是自己操作树数据。

## 6. 预览状态 owner

当前预览状态由 `FileViewerContext` 持有，核心规则如下：

### 6.1 Tab 标识

tab id 的规则：

- 有 `nodeId` 时，用 `node:${nodeId}`
- 否则，用 `url:${url}`

这说明当前预览 tab 更偏“同一文件单实例”模型，而不是每次点开都新建一个完全独立 tab。

### 6.2 当前激活文件

`fileState` 只是当前 active tab 的投影，不是独立 source of truth。  
真正的预览集合在 `tabs`，`fileState` 来自 active tab 推导。

规则：

- 不要一边维护 `tabs`，一边再额外维护一份平行的“当前文件对象”并手动同步。

### 6.3 预览缓存

预览状态通过 `file-viewer-cache.ts` 做内存缓存，带 `FILE_VIEWER_CACHE_MAX_ENTRIES = 12` 的上限。

这类缓存不是持久化到磁盘的业务数据，而是工作区恢复优化。  
因此：

- 可以恢复
- 不能当成长期数据来源

显式释放工作区时，`workspace-resource-release` 是预览缓存清理入口：

- 单库释放按 `accountScope + libraryId` 清 device Cold，再按 `libraryId` 清公共 Viewer Session Registry 和文件预览 tab cache；不依赖 tab cache 仍能枚举到哪些 viewer。
- session 释放会全量清理公共 registry 和文件预览 tab cache。
- 所有 Warm-capable viewer 已迁移到公共 registry，旧逐 viewer cache 与 `viewer-snapshot-release.ts` 已删除。
- registry 在释放资源时会同时移除 live registration；随后 React cleanup 不能把已释放 snapshot 写回。
- 单库释放缺少账号 scope 或 device Cold 删除失败时，内存工作区仍继续释放，但结果必须标记 Viewer Session 清理不完整并由调用页面提示 warning，不能把残留 Cold 表现成完整成功。

Text dirty draft 属于用户数据，不跟随普通 tab 关闭、资料库释放或退出登录删除。节点软删除、回收站彻底删除和清空回收站统一经过 `features/file-explorer/services/node-deletion.ts`：先尽力确定可识别的子树节点，再执行后端删除，确认成功后按当前账号批量删除 draft、所有 viewer kind 的 Warm/live 状态和 device Cold，并失效旧 writer generation。枚举失败不能阻断本可成功的后端删除；后端删除失败的节点不能提前进入关闭 tab 或本地恢复数据清理路径。回收站后代无法由普通 descendants 接口枚举时，服务会用 `deletedDescendantCount` 识别不完整结果，至少清理已知根节点并明确提示可能未完整清理。

前端释放只清工作区现场。已经同步到后端 `viewMeta` 的阅读 / 播放进度不在这里删除；如果未来要支持“清远端阅读进度”，必须另设用户确认和后端接口。

## 7. 页面工作区和文件预览的关系

`library detail` 页面负责把文件预览放进更大的工作区容器中。

它额外决定：

- 当前显示文件区还是浏览器区
- 从浏览器回到文件区时显示 `file-viewer` 还是 `search-home`
- 某些文件是否改用浏览器打开

规则：

- 页面层只负责“工作区切换”。
- `FileViewerContext` 继续负责“文件预览状态”。
- 不要把 tab 管理重新搬回 `library detail` 页面。

## 8. 高风险改动点

后续改动以下地方时，最容易把边界改乱：

1. `useRepositoryTree.handleDoubleClick`
原因：这里同时承担文件打开入口、文件类型解析和树节点行为。

2. `FileViewerContext.setFileUrl` / `updateFileTabResource`
原因：前者决定同一文件是否复用并激活 tab；后者只允许保存回调更新指定现存 tab，不能创建或激活 tab。两者不能混用。

外部文件写入使用 `file-content-events` 的账号、后端、资料库和节点范围通知，由 FileViewerProvider 重新获取链接并更新匹配 tab 的 reloadToken；旧请求、已关闭 tab 或跨账号通知不能写回。目录树刷新不承担预览内容失效。文本 viewer 负责草稿保护及条件保存，详见 `docs/viewers/text-viewer.md`。

3. `file-dispatcher`
原因：它看起来像最适合“顺手加业务判断”的地方，但实际上应该保持纯分发。

4. 目录树 snapshot / dirty rebuild
原因：恢复逻辑和运行时树状态一旦分叉，用户切回来就会觉得树“自己变了”。

5. 页面工作区与文件预览的交界
原因：一旦把工作区模式和文件预览 tab 混成一层，很快就会出现双 source of truth。

## 9. 维护规则

出现以下变化时，必须回写本文：

- 文件类型解析策略变化
- 文件树 snapshot / dirty rebuild 语义变化
- 目录树节点选择、范围锚点或行事件命中范围变化
- `FileViewerContext` 的 tab 规则变化
- 页面层开始接管更多预览状态
- 文件分发器新增新的 viewer 类型或不再只是纯分发

后续继续治理时，优先方向应该是：

- 让文件树更专注于“节点与树”
- 让文件预览更专注于“tab 与 viewer”
- 让页面继续只做“工作区编排”

## 10. 外部拖拽上传命中与高亮规则

目录树对外部拖拽上传采用“来源分类、精确命中和复用上传中心”的策略：

- 本地文件和文件夹可通过 `DataTransfer.files` 一起拖入同一目标目录。可信主窗口的 preload 通过 `webUtils.getPathForFile` 取得拖入项目的本机路径，主进程复用「上传文件夹」的遍历逻辑。每个文件使用叶子文件名和包含拖入根目录名的相对路径，整批共用一次上传确认。确认后按文件的相对路径建目录，空目录不会单独创建。
- 普通外部浏览器资源从标准 `text/html`、`text/uri-list` 和 `text/plain` 中识别图片、媒体、下载链接及常见文件后缀。单个图片类文件由 preload 确认没有磁盘路径且同次拖入有明确图片来源时，也可走[公开图片读取](chrome-image-collector.md#直接拖到桌面端)。多文件、路径读取异常、权限拒绝和取消不触发这种回退。
- 无内置浏览器标识的单张 HTTP(S) 图片先按完整地址查找当前工作区活动标签的有效拖放记录。只有明确未命中才独立匿名读取 PNG、JPEG、GIF 或 WebP，单张上限 25 MiB。此路径不继承浏览器 Cookie。带链接图片优先使用图片本身。读取成功后仍要确认上传。
- 内置浏览器来源：页面在 `dragstart` capture 阶段记录 30 秒短生命周期来源会话，并通过自定义 DataTransfer 类型携带 session id；跨 `WebContentsView` 时自定义类型丢失，main 仍可按当前活动 tab 的最新来源会话恢复。
- 内置浏览器和原有的其他资源拖入流程沿用 embedded browser partition 的 `session.fetch` 流式写入临时导入目录，继承 Cookie 并补充页面 Referer。响应文件名优先采用 `Content-Disposition`，其次采用页面建议名和 URL 文件名。
- 页内资源：`blob:` 回到原 tab 的 frame 中读取，`data:` 在 main 解码；两者单文件上限 32MB。普通 HTTP(S) 单文件上限 512MB，一次拖拽总上限 1GB，暂存失败会整体清理。
- 普通网页链接：没有 `download`、没有已知文件后缀且不是图片或媒体来源时，不进入文件上传语义。
- 命中回溯：当鼠标位于文件节点（非目录）时，仍允许把落点解析为最近可用父目录，以保持上传便利性。
- 视觉反馈：只有当鼠标真正悬停在目录节点行上时，才显示目录高亮边框。
- 非目录节点悬停：即使可回溯到父目录，也不显示父目录高亮，避免用户误判“拖拽偏移”。
- 归档目录：继续禁止外部拖拽上传，保持现有阻断提示语义。
- 目标命中：只接受指针当前实际覆盖的可见树行；行间缝隙和树外区域不沿用上一次目标，避免快速进入、离开时上传到旧目录。
- 悬停与 drop 共用 `resolveVisibleTreeNodeAtPoint`：按 `clientX / clientY` 通过当前文档的 `elementFromPoint` 命中实际树行，再从当前可见节点 key 索引取节点；先校验目录树视口范围与 DOM 归属，空白、遮挡和正在收起的旧行不成为目标。不得在父组件 layout effect 中缓存 Semi Tree 的行坐标：Semi 内部展开可能晚于该 effect 完成渲染，旧缓存会让高亮和实际上传目标同时错位。拖拽期间不逐行扫描或测量 DOM，也不维护第二份坐标缓存。
- 上传执行：暂存结果仍进入既有上传确认和 `UploadManager`，不建立第二套上传任务状态机；取消确认、上传成功或上传执行异常时按现有清理规则释放临时目录。

维护要求：

- 若后续调整“拖到子节点是否可上传到父目录”的行为，必须同时更新命中规则与高亮规则，避免交互心智分裂。

目录树拖入媒体处理的「音视频文件」页时，只向同一桌面渲染进程发布本次拖拽标识。目标在松手时一次性取得当前资料库的节点元数据，并按文件类型追加到处理清单。多选使用拖动开始时的选择顺序。清单的勾选和移除不触发节点移动或删除。详见[媒体处理工具](tools-workspace.md#10-媒体处理工具)。

## 11. 目录树单文件导出

目录树到 Finder / Explorer 的第一版导出只支持单选文件，并与树内移动复用同一个 Semi Tree
HTML5 拖拽手势：

- 文件行不增加拖拽手柄，不要求先准备或重复拖动。
- 拖拽预览直接复用当前节点的小图标与截断名称，保持透明背景，不显示应用图标、卡片背景或大尺寸缩略图；树内移动与系统导出共用同一份预览。
- `dragstart` 只附加 Chromium `DownloadURL`，不得调用 `webContents.startDrag()`。
- 树内 drop 继续由 `handleTreeDrop` 处理，目录和多选不附加系统导出声明。
- `dragstart` 写入承诺后 renderer 立即异步获取该节点的短期签名链接但不下载正文；main 的 `FileTransferDownloadUrlBroker` 通过
  `127.0.0.1` 随机端口、运行期 token 和短 TTL claim 向 Finder / Explorer 流式转发。
- renderer 不持有本地暂存路径；broker 不提前下载完整文件。右键下载继续作为稳定兜底。
- 导出文件名由 renderer 与 main 共用同一套跨平台规范化规则，替换非法字符并规避 Windows
  `CON`、`AUX`、`COM1` 等保留名称及末尾句点。
- macOS Finder 已验证 `DownloadURL` 平台能力和正式资料库单文件链路；Windows Explorer 仍需按
  `docs/frontend-validation-matrix.md` 完成手工验证。

## 12. 目录树单文件拖入内置浏览器

目录树到已打开网页继续复用第 11 节的同一个 Semi Tree HTML5 手势，不增加拖拽手柄或准备步骤：

- 门禁与桌面导出一致：只支持单选普通文件；目录、多选、归档目录和特殊节点不附加网页声明。
- `dragstart` 同时保留 `DownloadURL` 和内部 claim 声明，因此树内移动、Finder / Explorer 导出与网页投递不会切换成第二套手势。
- `dragstart` 会同步向 main 注册一次性 claim；网页只能消费一次，并且只有活动 tab 的 isolated-world 可信 drop 消息可以触发。
- 网页捕获真实 drop 坐标后，由 Electron main 等待同一 claim 的签名链接、暂存真实文件并通过 CDP 原生文件拖放交给网页。
- 暂存路径只存在于 main；文件 basename 保持原名，唯一性由独立临时子目录保证。
- 导航和关闭 tab 会取消进行中的暂存并清理已交付文件；拖拽单文件与全局保留总量上限均为 1GB，交付文件最长保留 30 分钟，正常退出同步清理。
- “已交给网页”只确认 Chromium 已完成文件 drop 投递，不确认网页业务上传成功；网页拒绝或 CDP 不可用时显示失败，不自动改走映射网站或隐藏 input。
- iframe 后续需要独立的 CDP isolated-world 坐标方案，不能复用顶层网页投递结果。
- 浏览器外壳、标签栏、地址栏、书签栏和空白主页不接受“拖入即打开”文件；需要预览时使用明确的打开命令或现有 Viewer。主 renderer 与 `WebContentsView` 保持 `navigateOnDragDrop: false`，避免未支持的文件 drop 触发 Chromium 默认导航或独立窗口。
