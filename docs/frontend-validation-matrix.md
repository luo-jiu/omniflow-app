# 前端验证矩阵

先查[通用基线](#2-通用基线)，再选本次受影响的操作。带日期的条目记录当时环境、样本和结果，旧命令与单次免测决定不延续到新任务。

- [路由](#31-路由--页面编排) · [工作区](#32-library-detail-工作区) · [目录树](#33-文件树--file-explorer) · [预览](#34-文件预览--file-viewer) · [上传](#35-上传中心) · [标签](#通用文件标签2026-11-29)
- [浏览器](#36-embedded-browser-基础生命周期) · [资源捕捉](#37-资源捕捉--catch-toolkit) · [下载导入](#38-浏览器下载导入) · [IPC 与请求](#39-ipc--preload--请求层) · [主题与浮层](#310-主题--布局--浮层) · [自动更新](#311-桌面自动更新) · [窗口壳](#312-桌面平台--窗口壳) · [国际化](#国际化)
- [AI 服务](#313-ai-服务) · [内置 Agent](#314-内置-agent) · [歌词](#315-qq-音乐歌词工具) · [插件命令](#手动插件命令m1) · [插件工作区](#插件独立工具工作区m2)

## 文件与网页省内存模式（2026-12-15）

在 macOS、Electron 43.8.12 上使用生产构建、临时用户目录、本机合成服务和第二个 Win 库。未使用个人资料库、账号或登录中的网页。模拟经过的闲置时间，实际挂载、卸载、输入和原生进程操作由桌面应用执行。

- `node tools/library-open-smoke/run.mjs --runs 3 --delay-ms 50 --memory-saver` 先在正文传输途中关页，服务端确认连接中止，重开后能正确读取大文件中的中文。随后关闭省内存模式，打开 Markdown、编辑器和前台文本。模拟闲置 61 分钟后切回均衡。确认仅阅读页被卸载，悬停不唤醒，未保存的中文输入仍在，切回到原来的 341 px。
- 另开 14 个相近大小的 Markdown 文件，依次切换关闭、适中、均衡、最大限度，保留的查看器分别为 14、12、8、4 个，页签始终为 14 个。关闭模式后再闲置一小时，仍保留这 4 个。故意延迟设备进度读取，60 页 PDF 在后台收到第 48 页的记录。直接切回和回收后重开均回到第 48 页。
- 低内存模拟只替换隔离副本的系统可用内存读数并推进单调时钟。均衡模式下，后台文件在第 32 秒仍挂载，第 68 秒已释放。网页在第 4.2 分钟仍存活，第 5 分钟已释放。两个场景的前台页都保留。另用本机 HTTP 服务在传输正文时断开连接，编辑器显示加载失败，未打开残缺正文。
- `node tools/browser-history-smoke/run.mjs --memory-saver` 启用真实的后台检查定时器。闲置 46 分钟后普通网页释放，前台页、真实输入和脚本回填的草稿均保留。重新选中时检查新的 WebContents、原标签 ID、110% 缩放、滚动位置及前进后退。
- `node tools/browser-history-smoke/run.mjs --library-scope` 核对切库和重启隔离。`npm run cat-catch:smoke-host` 核对原生资源捕捉、取消与清理。另测 POST 导航、beforeunload、视频流、子框架、网页新标签多轮休眠与关页。简中浅色和英文深色分别修改网页模式、保活网站和文件模式，确认互不覆盖。
- 资料库 602 → 603 → 602 往返后，网页休眠标记仍归原库。独立窗口中悬停提示位于原生网页上方，性能菜单的四个选项只出现在本窗，外点关闭、再次打开及选档正常。
- 简中浅色和英文深色下，主窗的文件和网页菜单、分离窗的网页菜单均只在展开后显示各档说明和均衡推荐标识，无固定时长或文字截断。简中紫罗兰深色下，主窗两处菜单支持方向键选档、回车确认和 Esc 取消。
- 音视频样本包含两段音频和两段视频。闲置的两个隐藏视频元素都已释放，切回后在 18.75 秒处保持暂停。重启工作区后延迟返回设备记录，视频元数据先到，仍能恢复到 18.75 秒。播放和暂停会话保留，未自动切歌。签名链接在休眠中到期的图片切回后换用新地址。

另以相同的混合目录、图集和 Markdown 复测设置开关。简中浅色下，新旧构建各启动三次，每次连续打开和关闭设置五轮。点击到首个反映切换结果的动画帧，中位数从 22.2 ms 降到 14.2 ms（打开），从 31.6 ms 降到 14.7 ms（关闭），不含屏幕合成。每次点击后 430 ms 内的主线程任务耗时中位数分别从 49、56 ms 降到 37、35 ms。英文深色也复验了切换。两种语言下 Markdown 从加载首帧起均保留 75 px 顶部渐隐。

以下为同机交替运行改动前后构建各三次的中位数。依次打开图集、Markdown、文本、图片、PDF 等混合文件，记录**共享工作区渲染进程的私有内存**，单位 MiB。最后一个标签是 PDF。

| 取样点 | 改动前 | 改动后 |
| --- | ---: | ---: |
| 打开文件前 | 111.80 | 112.58 |
| 10 个标签 | 294.61 | 198.77 |
| 20 个标签 | 328.89 | 221.63 |
| 30 个标签 | 330.78 | 230.59 |
| 30 个标签，闲置 610 秒 | 330.92 | 227.31 |
| 测试端额外触发一次 GC 后 | 174.22 | 152.75 |

三轮均保留 30 个标签。新版闲置后 PDF 画布从 18 个降到 9 个，Markdown 和图集分别恢复到原来的 324 px 和 184 px。GC 仅用于比较残留占用，产品不强制 GC。此读数不含主进程、GPU 和网页进程。

另一次打开 6 个本机合成网页，每页触碰 12 MiB 内存。均衡模式下第 44 分钟仍有 6 个页面，第 46 分钟只剩前台页面。按原生 PID 去重后的网页进程工作集合计从约 606 MiB 降到 101 MiB，切回一个后台页后有 2 个页面。这组工作集不能与文件渲染进程私有内存相加。以上样本不代表所有网站与设备的收益。未在 Windows、Linux 实机验证。

## 仓库列表到工作区首屏

CLI 会话授权的隔离验收使用带访问锁的合成仓库、真实 Go HTTP 路由、构建出的 `of` 与桌面 Unix socket。取消确认时没有签名。确认后在同一会话连续查询两次树版本，另起普通 CLI 仍收到 423。分别从终端退出和从桌面结束授权，两次均用原授权复查到 423。该验收使用临时 P-256 签名密钥模拟系统验证。独立 Electron 窗口另行验证了命令展示、已授权状态和结束授权的按钮。

在真实 Electron 生产构建中，用独立用户目录和本机合成服务启动。双击列表中的第二个 Win 库，以首个可见根目录行能被鼠标命中的第一帧为终点。连续展开两级并打开嵌套内容，退回列表，再进入同库，检查原来的两级目录已展开且可继续操作。每个构建、每种 API 延迟使用五个新进程和新配置，同一轮的两次进入共享 renderer。操作系统文件缓存沿用本机状态。

| macOS arm64，五轮中位数 | 冷开，优化前 → 后 | 暖开，优化前 → 后 |
| --- | ---: | ---: |
| 每次 API 响应增加 50 ms | 295 → 210 ms | 118 → 62 ms |
| 本机 API 不增加延迟 | 81 → 53 ms | 11 → 10 ms |

在前端项目根目录运行以下命令。默认使用当前生产构建，也可以用 `--app /path/to/build` 指向另一份带有 `dist` 和 `dist-electron` 的应用目录。每次运行会输出各轮的计时、权限查询次数及临时结果目录。

```sh
node tools/library-open-smoke/run.mjs --runs 5 --delay-ms 50
node tools/library-open-smoke/run.mjs --runs 5 --delay-ms 0
```

两种延迟下的二十次优化后进入均仅查询一次权限，优化前每次均连续查询两次。进入详情新增的静态 JavaScript 从约 3.83 MB 降至 1.60 MB。暖开应恢复两级目录，同时继续检查树版本。根 ID、子项、版本和标签请求可通过夹具的 API 时间线核对。服务端五万节点的根查询基准另见 Go 后端交接文档，端到端表格使用合成 API。

另在同一隔离环境核对下列回归路径。

- 让访问状态接口返回 503，双击后列表保留并提示错误。锁库深链和返回已锁库的历史项都需重新查权限。模拟取消系统验证后应留在列表，上述拒绝阶段均无详情、根 ID 和子项请求。
- 在 Win 展开两级，切到第三个合成库确认只显示该库内容，再回 Win 继续打开嵌套项。
- 通过实际树行打开文本文件，确认编辑器正文可读。再打开 Agent 面板、返回原文，确认输入区和目录仍可用。临时阻断 Agent 模块，确认当前目录可点击且其他文件仍可编辑。恢复模块、主动重新加载工作区后能打开 Agent 并恢复刚写的文本草稿。组件回归另覆盖延迟载入 PDF 和草稿写入失败。
- 实测平台为 macOS arm64，Electron 43.8.12。系统验证取消在原生插件边界模拟，真实 Touch ID、Windows、Linux 及远程对象存储另行验证。

## 国际化

日常开发按[国际化交付要求](internationalization.md#日常开发的交付要求)在各支持语言下验证本次改动涉及的界面和操作。存量迁移按[英语版派工与验收](internationalization-rollout.md)核对分离窗口、原生菜单、读屏名称和数据兼容。发布记录需区分真实桌面结果与模拟测试结果。

`npm run i18n:check` 随 `npm run build` 执行。语言包检查覆盖重复键、双语键集合、ICU 语法和参数类型。源码检查对照存量基线识别新增的 JSX 文本、可访问名称、部分菜单项和 Toast 文案。迁移后运行 `npm run i18n:check -- --prune-baseline` 移除已消化的候选。原生及 CSS 等入口继续按派工清单实际走查。

## 内置浏览器网页新标签

在主窗与分离窗分别点击 `target="_blank"` 链接、提交搜索表单和调用普通 `window.open`。结果应在来源窗口新开一个标签，原页仍在。核对单次 GET、阻止默认行为后的零请求、后台打开、先开空白页再跳转、同名复用、POST 内容、消息传递与脚本关页。显式请求独立窗口的登录流程应保留子窗。

2026-12-13 在 macOS Electron 的隔离 Win 测试库中，简中主窗已走通以上流程。普通链接和新标签内的下一次点击各发起一次 GET，取消点击时为零。⌘ 点击保留原标签选中，关掉来源标签后已打开的网页仍可用。

同日在未登录的 B 站公开首页输入「音乐」并点击搜索。结果页进入同一工作区的活动标签，标签数从 1 变为 2，窗口数保持 1。未使用个人收藏页或真实登录会话。

500px 英文分离窗用本地网页复验普通链接、脚本新开、空白后跳转、搜索、连续新开、取消点击和 ⌘ 后台打开。新标签均留在分离窗。横向滚动后，活动标签关闭按钮与加号相距约 18px，点击关闭只移除该标签。未在 Windows、Linux 或真实第三方账号上复测。

## 内置浏览器第三方登录

macOS Electron 43.8.12 使用独立会话和本地跨来源网页验证。显式登录子窗可以向原网站发送消息，原文档关闭或跳转会回收子窗。使用隔离 Google 来源页面验证中英文拒绝提示，取消和离开页面后的过期确认均未调起 Chrome，确定只交付一次原站首页。正常选账号页和其他来源的同样文字均未触发提示。此验证未使用真实 Google 账号，Windows 和 Linux 的 Chrome 调起仅覆盖自动化用例。

## 我的标记与个人记录开关

2026-12-29 在 macOS 的 Electron 43.8.12 生产构建运行 `node tools/library-open-smoke/run.mjs --runs 1 --delay-ms 50 --activity-marks --detached-workspace`。使用隔离配置、合成服务和列表中的第二个 Win 库，以下检查通过。

- 在目录树中 Shift 多选两个文件，两次点击「我的标记」只打开一个页签。折叠首组，滚动 74px 后打开 Markdown 标记。2.4 秒后首行仍是第 101 行，已有的第 13 行进度未覆盖定位，服务未收到新的阅读事件。
- 点击阅读器的「本作品的标记」，只读到当前文档的一组标记。分别跳到长列表第 180 项和表格第 180 行。按实际标签下沿和指针命中检查可读性。标签下沿在 81px，段落上沿 89.24px，列表和表格目标上沿均为 88.99px，顶部渐隐仍在。再从弹层选择第二条，原页签跳到第 155 行。单击书签图标，服务收到第 155 行的新标记。
- 返回后多选、折叠和滚动位置均保留，列表出现新标记。编辑第一条标记的备注后关闭页签，在设置中暂停、继续记录，再确认清除本库的自动记录。重开「我的标记」能读到修改后的备注。删除这一条后，同一作品的第二条标记和另一作品的标记仍在。
- 将设置页滚动到 160px 并拖到副窗，复核记录开关仍开启、滚动位置不变。主窗与副窗按各自工具栏高度核对渐隐遮罩、底色、导航和页签命中。沉浸主窗有 6px 的额外留白。复制 CSSOM 时同一条规则里单独覆盖背景附着方式会丢失包含变量的背景声明，两条声明需分开。

隔离组件窗口另测有遮挡和无遮挡的 Markdown 及源码模式。拖动滚动条、使用滚轮和 PageDown 稳定停留后各记录一次。生产窗口的合成 PDF 从标记打开第 13 页，画布顶部为 95.38px，保存仍为第 13 页。停留 2.45 秒未产生事件，翻页停留后只记录第 14 页。

另在隔离 Electron 窗口用合成接口核对浅色中文和深色英文，覆盖 310px 窄栏、时间点改区间、终点早于起点、分页和读取失败后隐藏旧内容。窄窗内图片工具条的添加和展开按钮独立命中，弹层可用 Esc 关闭。

用 18 组样例核对 800px 和 310px 窗口。ASMR、漫画、视频分组显示 36px 小封面，PDF、坏图和不支持的缩略图显示类型图标。滚动到底部再返回时复用已加载的小图，同一封面节点的更新时间改变后重新加载，撤销访问后旧图和组名一起消失。未发出原图请求。以上检查不覆盖真实服务的持久化和跨设备同步。

另用隔离 Electron 组件窗口核对两个视频页签。左侧播放第 1 集，右侧点开第 2 集的标记并延迟 950 ms 加载。左侧持续播放且未请求换集，右侧暂停在 3.5 秒。单独从第 1 集播放器内的标记弹层打开同一目标时，只发起一次换集，仍停在 3.5 秒。窗口内使用实际查看器、标记页及跳转逻辑，文件打开回调由样例接管，未覆盖原生拆窗与合并竞态。

同一账号、同库的两个模拟客户端独立运行记录模块。A 播放中暂停记录，B 恢复记录，A 重查设置后连续播放 80 秒产生 5 次检查点，暂停播放再播 32 秒后共 8 次。所有新片段均从恢复确认后开始。另测仅有后台播放、可见摘要刷新与过期回复，不依赖切歌来恢复记录。

## 工作区多窗口与分屏

沉浸音乐页的跨窗验证使用隔离样例和 Electron 窗口。检查主窗与文件副窗的三种播放主题都铺到顶栏，宽窄窗口的彩胶均从右上角露出。反复切页、收起、切歌和换主题时观察背景中间色，快速切回时过渡应从当前颜色继续。再检查副窗闲置和唤醒、合回主窗、分屏与恢复单栏，系统减少动态效果时背景直接切换。详见[音频查看器](viewers/audio-viewer.md)。

2026-12-22 在 macOS 的中英文 Electron 生产构建中，使用隔离配置和合成服务的第二个库验证右键刷新。通过窗口鼠标事件触发菜单，调用原生菜单项的点击回调，未验收原生菜单的外观或独立副窗。

- 从「最近打开」首页、最近页签和标签结果的空白处或已有页签刷新，核对相应的节点查询和标签搜索。右击文件条目时保留条目菜单。
- 打开两个视频归档，右击后台页签刷新，前台页签保持可见。合并分屏后依次右击左右空白处和组合页签，每次只有目标一侧重新请求归档列表。
- 打开视频并回到「最近打开」，检查网格在列表之前，乐符位于工具栏最右侧，可打开媒体控制中心。
- 在「最近打开」网格和列表中，从侧栏标签或项目数拖向文件名及文档缩略图，检查没有原生文字高亮。再核对单击选项、Shift 连选、网格框选，以及重命名输入框和文档正文的文字选择。

2026-12-15 在 macOS、Electron 43.8.12 生产构建上使用隔离用户目录和本机合成服务的第二个 Win 库。

- `node tools/library-open-smoke/run.mjs --runs 1 --detached-workspace` 从设置正文滚动 160px 的位置拖出页签。对比两窗底色、贯穿两行的渐隐、左侧导航位置、标签命中和正文滚动位置。
- 另测浅色中文和深色英文的图集、Markdown 和设置。两窗单栏渐隐均为 75px，滚动区顶端为 0，设置首节和导航在常规宽度下距顶部 99px，窄窗下为 95px。分屏后正文从 75px 开始，取消合并恢复渐隐。浏览器副窗的当前页签和地址栏同色，地址框高 32px，不应用文件渐隐。
- 在副窗设置里切换明暗和紫罗兰、海蓝配色，两个文档都有过渡动画，结束后工作区颜色一致。未在 Windows 或 Linux 上实测。

2026-12-02 在 macOS 隔离的 Electron 生产客户端，用 Win 库的音乐与图集验证分隔线。在 1150px 宽的内容区连续拖动 120 次、每次 1px，旧版通常只移动 11 次，每步约 11.35px。新版三轮均移动 120 次，步幅 1px，分隔线两次可见移动之间的时间 P95 从约 200ms 降至 17–18ms。另以 68 次、每次 3px 快拖，三轮均准确移动 204px。图集在拖动中实时重新排列，四张缩略图保持 320px 解码尺寸。

用双 Markdown 页验证同一分屏组件，拖动过程中工作区布局提交为零，松手提交一次。恢复等宽后，优化前后 Retina 截图逐像素一致。测试另覆盖热区边缘起拖、触摸取消、意外失去指针捕获后再次拖动、方向键调宽与双击复位。

在 macOS 分别打开 Win 和演示仓库，再从 Win 拖出网页。检查两个完整窗口和副窗各自显示原来的网页。副窗地址框与两侧按钮的中心应对齐。展开资源捕获时网页缩窄，收起后原生网页宽度应恢复到当前窗口的内容宽度。打开下载列表、取消选择保存目录或进入浏览器设置后返回，网页中已输入的文字应保留。依次关闭 Win 完整窗口和最后一个副窗，演示仓库应仍可操作。

在 macOS 的独立用户目录启动完整客户端，使用非首个 Win 库验证。仓库菜单能同时打开两棵独立目录树，原窗在已展开目录中改名后，另一窗约 0.1 秒显示新名。另一窗的文件属性展示对应节点。关闭发起窗口后，已拆出的 Markdown 与第二个完整窗口继续使用；关闭最后的文件副窗后，原 renderer 被释放。浏览器用本机 HTTP 页验证，一次按住连续拆合后输入、历史和原生 WebContents 身份保留。从网页按 ⌘N 可以打开完整窗口，两个同库工作区能独立关闭网页。

在两个同库完整工作区间拖动普通文件及标签结果，松手前可见接收页名；将一组标签分屏拖入对方已拆出的文件窗后，两侧与分隔线仍在。带未保存输入的文件会提示先处理草稿，原页及输入保留。刚输入文字就关闭完整窗口，在另一窗口重新打开能从草稿恢复最后的输入。关闭最后一个网页窗口时，延迟返回的网站图标也能正常收尾。

macOS 桌面端在非首个测试库通过真实目录树打开文本文件，以自动化鼠标输入验证。页签高 30px，斜拖到纵向 29px 继续留在原栏，达到 30px 时副窗在松手前展示原编辑器。同一次按下多次吸附、再次拆出并合回，原 CodeMirror DOM 实例和最终页签顺序正确。同栏拖动时按 Esc，文件顺序恢复且缓存保持原值。松手完成排序后，退到库列表再进入，文件顺序和提交时一致。

通过原生页签菜单分屏、从右侧选择文件、交换两侧，再从目录树打开第三个文件。原右页回到普通页签，取消合并后顺序正确。组合页签带未保存的文本拖入副窗，再从副窗按住合回，保留了左右查看器和未保存文字。副窗之间吸附后，关闭含两页的副窗只移除这两页。最小化与隐藏窗口会退出命中范围，副窗进出全屏时工具栏正确避让系统窗口按钮。

真实 Electron 实验另行验证了翻到第二页的 CSV 原生视图随窗移动，以及视频在多次拆合后保留播放进度与倍速。

macOS 上下排列的物理双屏通过跨屏拖动验证，上方外屏为 1×，下方内屏为 2×。向正式页签栏回放指针输入，从主窗拆出和从单页副窗再次起拖，均覆盖接缝两侧停留、小幅反向移动、深入上屏和回到中线即时合并。逐点对比目标和实际窗口位置，同时从 WindowServer 独立采样。物理鼠标与触控板的手感、Windows/Linux 真机仍需复验。[多窗口与分屏](workspace-tab-windows-and-split-view.md)

同一组双屏用定向指针输入验证了六个松手位置。鼠标刚过接缝进入上屏、或已经上移 230 个逻辑像素而窗口主体仍在下屏时，副窗收进上屏。鼠标刚回到下屏时，标题栏落在下屏菜单栏下方。主体和页签已经可以在上屏操作的两个落点保持原位，上屏顶部的落点避开了菜单栏。每次均从松手后的实际页签位置再次拖动并合回主窗。此次覆盖普通桌面的双屏布局，macOS 独立全屏空间中的可见性与焦点待实测。

在 Win 测试库将 Markdown 与文本文件组成分屏，核对关闭按钮紧跟各自名称，两个图标、名称、按钮与分隔线垂直居中。主窗关闭右页后，左页原位恢复。将组合拖入副窗再关闭左页，右侧编辑器仍在副窗。主窗内容区与新副窗的实测尺寸均为 1150 × 859 个逻辑像素。另在 400px 宽的窗口验证了两侧长文件名分别省略和键盘关闭，在 macOS 双屏验证了侧栏宽度变化、125% 页面缩放及手动调整副窗后的再次拖动。

在 macOS 将 Win 库的「音乐」页签拖成副窗，顶部仅显示右侧的搜索和刷新。实际输入歌名可筛选当前歌单，刷新按钮距窗口右边缘 11 个逻辑像素，中间留白属于窗口拖动区。

## 上下文改动阶段提交（2026-11-02）

将工作区剩余的上下文比例展示、模型窗口目录匹配、两条摘要路径预算约束、稳定提示前缀及配套测试 / 研究文档一并提交。提交前逐项核对 2,035 份非 Markdown 源码 / 配置，与 2026-10-28 已完成全量 lint、7,287 项测试和隔离 build 的版本完全一致；本轮沿用这些验证结果和各节注明的实机证据，未重新运行全量检查或真实模型评测。历史“留在工作区 / 未纳入”描述仍指当时提交边界。本次阶段提交不意味着新版压缩算法、872k 配置入口或真实模型对照已经完成，剩余边界见[上下文研究](agent-context-compaction-research.md)。

## Fast 选中区间动效（2026-10-28）

开启 Fast 后各档位均在滑块左侧已选范围显示粒子，右侧保留未选档位圆点。画布保持轨道全宽，粒子和圆点通过互补裁切与滑块一起过渡；拖动预览不重新挂载画布。Fast 关闭时低档恢复普通填充、最高档恢复星空。本规则替代 2026-10-27 的“仅最高档允许 Fast 动画”。

全量 lint、561 文件 / **7,287 项测试**（3 文件 / 7 项沿用跳过）、隔离 build 与 diff 检查通过；2,035 份非 Markdown 源码 / 配置与工作区指纹一致。已有控件用例更新，并验证 Fast 预览跨最高档、自动、低档及取消时仅挂载一次效果，隐藏后释放。macOS 现有 Electron、非首个 **win / library 3** 实测高档 Fast 左侧粒子和右侧两个圆点，拖至低档收窄效果、恢复更多右侧圆点；关闭 Fast 恢复普通圆点，再回最大档恢复星空。最终恢复本次原最大档 / Fast 关闭，未发送模型请求或修改资料库正文。日志、源码清单和截图位于 `$HOME/.codex/artifacts/omniflow-fast-selection-20261028/`。未新增亮色主题、系统减少动效及其他平台手验。

2026-11-02 提交前核对：工作区全部 2,035 份非 Markdown 源码 / 配置仍与上述全量验证版本一致，因此沿用该次 lint、全量测试、build 和实机证据；本次只提交组件及相关契约。独立暂存树额外通过 TypeScript 检查与 3 文件 / 40 项组件测试，未纳入上下文计量、窗口预算和压缩改动。日志位于 `$HOME/.codex/artifacts/omniflow-fast-selection-commit-20261102/`。

## 模型选择组件独立提交验证（2026-10-27）

本次只提交模型选择浮层、推理滑杆与星空、Fast 实心开关及真实请求接线，并包含它们依赖的本地推理 / 服务档位目录、模型发现缓存、能力 IPC、Agent / 字幕偏好和持久化。上下文比例展示、窗口预算新规则、摘要压缩与稳定提示前缀继续留在工作区，不纳入本次提交。

将暂存树导出到隔离源码目录后，全量 `npm run lint`、`npm test -- --maxWorkers=2 --minWorkers=1`（**560 文件 / 7,240 项通过，3 文件 / 7 项沿用跳过**）、`npm run build` 和暂存 diff 检查通过。2,033 份非 Markdown 源码 / 配置与暂存内容逐项 SHA256 一致；未覆盖现有开发窗口产物。源码清单、暂存树标识和日志保存在 `$HOME/.codex/artifacts/omniflow-model-picker-commit-20261027/`，验证不依赖仍未提交的上下文改动。

组件视觉沿用同日、相同组件源码的 macOS 非首个 **win / library 3** 手验：`gpt-6-astra / 高` 开启 Fast 无粒子且闪电实心，切最大显示粒子，回高档清除粒子；结束时恢复原高档 / Fast 关闭。截图保存在 `$HOME/.codex/artifacts/omniflow-fast-visual-20261027/`。本次提交拆分未重做 GUI，也未发送真实模型请求或修改资料库正文；真实供应商加速效果、费用、系统减少动效及其他平台仍未新增手验。

## Fast 动画档位与实心图标（2026-10-27）

共享滑杆仅在当前模型的最高受支持档位挂载效果层，包括拖动预览；离开该档位立即卸载并清理动画。低于最高档时 Fast 开关与请求仍独立生效，开启态闪电用强调色实心填充，关闭态保留描边。已有组件与滑杆用例同步覆盖新显示规则、gpt-5.5 的 xhigh 最高档以及预览取消。

全量 lint、561 文件 / 7,286 项测试（3 文件 / 7 项沿用跳过）、隔离 build 与 diff 检查通过；2,035 份非 Markdown 源码 / 配置与工作区指纹一致。macOS 现有窗口、非首个 **win / library 3** 实测 `gpt-6-astra`：高档开启 Fast 无粒子且闪电实心，切到最大显示粒子，回高档清除粒子；最终恢复原高档 / Fast 关闭。没有发送模型请求或修改资料库正文。日志、源码清单及截图在 `$HOME/.codex/artifacts/omniflow-fast-visual-20261027/`。未新增亮色主题、系统减少动效和其他平台手验。

## 自定义 OpenAI 连接的 Fast 能力修正（2026-10-23）

取消首版官方域名门槛，Fast 档位并入共享模型目录。11 项 `service_tiers` 与固定 Codex SHA `d6817454d76885e9d0e118bbf82e507aed6f715a` 逐项一致：9 项含 `priority`，两项 daybreak 为空。已知精确型号在自定义地址、无目录、ID-only 或过期目录下使用内置能力；新鲜合法远端字段优先，包括显式空数组 / default 否决。未知型号仍须新鲜远端声明，不扩大到其他 Provider 或模糊别名。

8 文件 / 267 项定向回归、TypeScript、全量 lint 和隔离 build 通过。全量测试首次为 560 文件 / 7,285 项通过、1 项失败、3 文件 / 7 项沿用跳过；唯一失败是旧目录字段白名单未包含新增 `service_tiers`。更新该断言与名称后，该文件 39 项和定向 ESLint 复验通过，未再次跑全量。隔离构建的 2,035 份非 Markdown 源码 / 配置与构建时工作区一致；之后仅调整上述测试断言和文档，生产代码未变化。独立代码复核未发现问题，日志、目录对比、源码清单及截图在 `$HOME/.codex/artifacts/omniflow-fast-capability-20261023/`。

- 真实 client completion / stream、Agent Orchestrator、capability IPC → 字幕 batch 回归覆盖自定义连接的实际请求体。显式开启发 priority / fast，关闭且支持发 default，旧调用不带字段；远端否决、过期回退、凭据隔离和任务内冻结均保留。
- macOS 复用现有 Electron 窗口，非首个 **win / library 3**、“上下文用量显示验收检查”会话，当前 `gpt-6-astra / 最大` 实际出现左上角加速按钮。开启后 AX 状态为 1，关闭后为 0，已恢复原关闭偏好；原模型和推理档位保留。无新模型请求、资料库正文改动或新增 Electron 实例。

本轮验证的是能力显示、开关和请求接线；未验收真实供应商的加速效果、费用或响应实际 service tier。未新增 Windows / Linux、签名发行包、字幕真实网络请求或系统减少动效手验。与 Codex 的目录加载 / 远端覆盖差异见 [Fast 请求边界](ai-service-architecture.md#62-fast-请求边界)。

## 模型选择浮层、星空与 Fast（2026-10-23）

同日后续调整：浮层默认与触发按钮中轴对齐，边缘仍保留 12px 安全区；圆球与填充采用 160ms 缓出，系统减少动效时关闭过渡。已有定位与组件接线测试同步更新，三个文件 38 项通过。独立真实组件在 1280px 浏览器中测得按钮与浮层中心均为 x=640；Home / End 双向采样各 32 帧，圆球有连续中间位置并在约 160ms 到达目标。macOS 现有 win / library 3 窗口确认最终居中位置，保留原最大档，无新模型请求或资料库正文改动。新增截图和逐帧数据保存在 `$HOME/.codex/artifacts/omniflow-model-picker-align-20261023/`；临时夹具已移出项目，浏览器 tab 已关闭。系统级减少动效仍未新增手验。

上述居中与动效调整后，重新完成全量 lint、测试（561 文件 / 7,274 项通过，3 文件 / 7 项沿用跳过）和隔离 `npm run build`；2,035 份非 Markdown 源码 / 配置 SHA256 与工作区一致，diff 检查通过。日志及构建清单同在 `omniflow-model-picker-align-20261023` 证据目录。

首版全量 `npm run lint`、`npm test`（**561 文件 / 7,274 项通过**，3 文件 / 7 项沿用跳过）、`npm run theme:audit` 通过。首版全量测试后仅调整最高档标题与 Fast 高亮的主题混色，相关 UI 三文件 38 项复验通过；当时浮层定位独立复核未发现问题，两个文件 26 项通过。首版 `npm run build` 在隔离源码副本完成，2,035 份非 Markdown 源码 / 配置 SHA256 与当时工作区完全一致，未覆盖已有开发窗口产物。构建日志、源码清单和实机截图保存在本机 `$HOME/.codex/artifacts/omniflow-model-picker-20261023/`；此前临时夹具与部分临时日志已不可用，不作为仍可获取的附件。

- 自动化覆盖真实 capability IPC、连接 / 凭据 / 模型隔离、五分钟成功目录与显式刷新、Fast 开关到 Agent / 字幕 owner 的接线、main 请求校验、Provider 参数、Agent 续轮 / 协议回退、字幕 RunSession 冻结及 SQLite 新旧字段恢复。显式开启但能力不足拒绝发请求，显式关闭与未传偏好分别保留约定语义；辅助摘要、压缩和标题继续省略服务档位。
- macOS 沿用现有 Electron 开发窗口，仅在非首个 **win / library 3** 的“上下文用量显示验收检查”会话操作：单层设置 / 模型列表切换、加载真实目录、最高档普通星空、拖动松手保存、键盘 End / Enter 与焦点恢复通过。切低档使旧上下文快照失效，恢复最大档后显示原 **6% = 18,324 / 272,000** 快照。最终保留最大档；没有发送新的模型请求或修改资料库正文。
- 首版自定义连接的成功模型目录未声明 Fast 能力，因此真实界面隐藏开关；这是当时误加域名门槛的行为，已由同日 Fast 能力修正替代，不能作为当前正确性结论。该次未发真实 Fast 服务请求。
- 独立浏览器夹具挂载实际组件，使用合成支持能力而不访问 Provider：真实 WebGL 正常、普通星空帧有变化，Fast 开 / 关及进出过渡正常，低档 Fast 不出现紫色场；切模型归自动、同层返回、键盘操作、明暗主题与 240px 窄视口 12px 边界通过。显式 reducedMotion prop 下为静态色场且无白点。临时页面已移出项目，测试 tab 已关闭，viewport 已恢复。

未验收真实供应商 Fast 的速度、费用与响应实际 service tier，也未新增字幕真实网络 Fast 请求、系统级减少动效手验、Windows / Linux 或签名发行包验证。requested / effective Fast 记录的是请求意图，不是响应实际档位。此轮不关闭长上下文、压缩算法或真实模型对照的待验项；视觉来源、能力门槛与生命周期契约见 [AI 服务架构](ai-service-architecture.md#61-模型与推理选择器2026-10-23)。

## 本地推理档位与模型菜单缓存（2026-10-23）

本轮全量 `npm run lint`、`npm test -- --maxWorkers=2 --minWorkers=1`（**552 文件 / 7,208 项通过**，3 文件 / 7 项沿用跳过）、隔离源码副本 `npm run build` 与 diff 检查通过。首次构建发现新增测试多余的 React import，删除后重跑该文件 4 项测试及 lint，再完成构建；最终 1,932 份源码 / 配置 SHA256 与工作区一致。日志、清单、SQLite 安全投影和截图位于 `/var/folders/qc/4fq5k26d4xx_lrz7tb0y5nh80000gn/T/omniflow-reasoning-final-hax5r2gr/`，未覆盖开发窗口构建产物。

- 固定 SHA 的 11 项窗口与单 Agent 推理档位迁至 `src/shared/ai-model-catalog.json`。逐项对照上游，过滤 Ultra；OpenAI 精确 ID 可立即显示 xhigh / max，gpt-5.5 止于 xhigh，非匹配服务 / 别名 / 日期型号仍保留旧档位。窗口继续要求当前连接目录确实列出模型，不因本地档位匹配放宽。
- 覆盖共享菜单不为推理选项发起模型请求、切模型归自动、服务加载期间保留已有偏好、刷新时保留已知列表，以及 Agent / 字幕父层与菜单的迟到响应隔离。普通列表读取复用五分钟成功缓存并合并在途请求，过期后重取；显式 forceRefresh、失败可重试、旧响应不覆盖新结果与凭据隔离均有真实 client 接线。
- xhigh / max 经过普通 AI client 与 Agent Orchestrator 进入 Provider 请求；请求档位与实际档位分开持久化，覆盖旧表迁移、旧 Run、关闭重开、真实降档仍显示比例及真实用户切档失效。独立 review 未发现问题，定向 12 文件 / 136 项通过；独立定向筛选跳过的 270 项已包含在本轮全量测试。
- macOS 复用现有窗口，在非首个 **win / library 3** 的“上下文用量显示验收检查”会话验收。菜单显示自动、低、中、高、极高、最大，无 Ultra；切换最大后旧快照失效。首次 Max 无工具短请求完成，未先取得连接目录时保持 fallback 128k；随后通过真实菜单加载可用模型，再次 Max 短请求完成，显示 **6% = 18,324 / 272,000**、回答预留 16,000、工具预留 2,048。刷新后 Max 偏好和快照保持一致，菜单及底栏无重叠。SQLite 两次均 `completed`、requested / effective 均 `max`、ToolRun 为 0；未读写资料库正文。

真实验证只覆盖当前连接的 gpt-6.1-sol Max 短请求，不证明中转底层模型身份或全部型号档位可用。亮色 / 窄窗口 / Windows / Linux 与其他 Provider 未新增实机验证。没有实现 Ultra / 子代理、872k 用户配置入口或新版压缩算法；长上下文与缓存成本对照仍未验收。

## Agent 静态窗口表、共享模型目录与稳定提示前缀（2026-10-23）

全量 `npm run lint`、`npm test`（**550 文件 / 7,152 项通过**，3 文件 / 7 项沿用跳过）、隔离源码副本 `npm run build` 通过。最终源码 / 配置清单共 1,924 份；日志、清单、截图及 AX 证据保存在 `/var/folders/qc/4fq5k26d4xx_lrz7tb0y5nh80000gn/T/omniflow-context-final-chm6xgpn/`。构建没有覆盖正在运行的开发产物；文档在门禁结束后补充本节记录。

- 随包窗口表的 11 条 ID / 默认 / 最大值逐项核对固定 Codex SHA；自动化覆盖 OpenAI 服务商、当前连接目录与精确 ID 三项条件、ID-only 列表、大小写 / 日期 / 别名拒绝套表、远端 / 默认回退及最大值截顶。独立对照 720 组输入，窗口数据分离未改变原执行适配。
- 模型菜单与 Agent 共用 AI 服务层的白名单成功目录。真实 `listActiveAIServiceModels → agentModelCatalog.get` 接线断言只发一次 GET 并解析 272k；覆盖连接隔离、32 个成功快照上限、合法空目录、畸形 200 的 30 秒冷却、UI 刷新失败继续报错、失败与旧成功晚到、淘汰后旧响应不复活。独立复验相关 6 文件 / 71 项通过，未发现残留问题。
- 稳定提示前移、动态目录 / 选区后置，以 OpenAI / Claude、工具 / 无工具的实际 Provider 序列化验证前缀；模型 / tools / Skill 变化不伪装成相同请求，原正文、权限语义和输入对象保留。此证据只证明前缀结构，不证明服务端缓存命中或省费。
- macOS 沿用已有开发窗口、非首个 **win / library 3**、`gpt-6.1-sol / 高` 与原“上下文用量显示验收检查”会话。修复前菜单成功列出模型，但另一次 Agent 目录发现没有可用身份，短请求落到 **14% = 18,177 / 128,000** 默认预算；没有日志证明该次一定是 3 秒超时。共享缓存修复后，再从真实菜单读取列表并发送一条禁止工具 / 文件操作的短请求，完成后显示 **6% = 18,222 / 272,000**、窗口来源“内置目录默认值”、回答预留 16,000、工具预留 2,048，刷新后数值与来源保持一致。圆环和单个百分比无重叠，未读写资料库正文。

872k 用户配置入口与真实最大容量测试未实施；本轮不默认扩大窗口。亮色 / 窄窗口 / Windows / Linux 未新增手验。完整工作前缀摘要、新压缩算法、真实缓存收益和长上下文模型对照仍未验收；已知兼容网关较小窗口约束仍见[研究文档](agent-context-compaction-research.md)。下节同日比例与摘要预算的历史证据范围保持不变。

## Agent 上下文比例与摘要预算（2026-10-23）

全量 `npm run lint`、`npm test`（**548 文件 / 7,111 项通过**，3 文件 / 7 项沿用跳过）、`npm run build` 通过。构建在隔离源码副本执行，1,920 份源码 / 配置 SHA256 与工作区一致，未覆盖已有开发窗口产物。日志、源码清单和截图位于 `/tmp/omniflow-context-qa-20261023/`；独立最终 review 未发现新增可复现回归。

- 比例使用 main 的当前输入快照 / 该 Run 冻结窗口，不使用累计消费。自动化覆盖不足 1%、超窗、未知值、fallback 来源、最新 Run 尚未计量、会话 / 模型 / 推理强度 / 配置切换失效，以及 Workspace 到控件的实际接线。
- 两条摘要路径的候选与实际请求共用有效输入预算及输出上限；覆盖中文、转义字符、孤立 surrogate、上一摘要上界、最多 4 批和失败原子性。真实 Orchestrator 覆盖小于 2,048 的输出预留，以及 raw window 可放但有效比例 / 实测校正后不可放的请求：不发送超预算摘要、不执行第二工具、原回执仍保留。派生摘要规范化不改原始 transcript 或合法 emoji。
- macOS 复用已有开发窗口、非首个 **win / library 3**，暗色实测：旧会话恢复 **17% = 22,696 / 128,000**；新空会话显示未知。新建“上下文用量显示验收检查”，`gpt-6.1-sol / 高` 真实短请求只回复指定文字，结束后显示 **6% = 18,130 / 272,000**；刷新后会话、数值和来源一致。模型选择器左侧圆环与单个百分比无重叠。验收请求明确禁止工具和文件操作。

亮色、窄窗口和其他平台尚未手验；本轮短请求不能证明 272k / 872k 的实际容量，也不能替代真实长上下文、多次压缩或新版算法的模型对照。已知型号目录优先可能忽略代理更小的窗口限制，仍是[研究文档](agent-context-compaction-research.md)中明确的后续事项。

## Agent 无数字上下文补丁第一批（2026-10-22）

**第一批工程验收通过，第二批真实模型对照仍未执行。** 首次验收未通过的长行阻塞、无账本误报提交、no-op 取消丢回执三项反例已独立复验关闭。后续复验发现的 renderer 入口取消额外等待 30 秒也已修复：只在文件 adapter 之前的入口取消 / 首次权限复验失败时返回失败、未提交回执，沿现有 completion 链结束等待；执行后的异常和已形成 no-op 仍按原结算规则处理。以下历史门禁与 GUI smoke 的证据保持原范围。

最终全量 `npm run lint`、`npm test -- --maxWorkers=2 --minWorkers=1`（**547 文件 / 7,091 项通过**，3 文件 / 7 项沿用跳过）、`npm run build`、`git diff --check` 通过，日志 `/tmp/omniflow-file-preflight-close-km6r5A/{lint,tests,build}.log`。构建使用与当前实现及测试字节一致的隔离源码副本，避免覆盖运行中的开发窗口产物。真实 executor → API → Broker 回归覆盖 write / patch 的入口取消、权限复验中取消和权限拒绝：不推进测试时钟即可结束、零文件访问 / 提交、零残留 timer；hook 验证取消后仍发送回执。生产 Orchestrator、真实访问 guard 与内存 SQLite 另验证停止后立刻发送下一条消息，先等旧 Run 收口，再于不足 1 秒的测试时钟内完成下一 Run，终态保持 cancelled / completed。修复前 executor 的隔离负面对照如期失败；adapter 异常与非文件工具错误不会被误判为未提交。独立代码复核未发现问题。

2026-10-22 阶段提交前再次核对最终源码：lint、547 文件 / 7,091 项测试（沿用 7 项跳过）、隔离副本 build 及 diff 检查通过，日志与源码指纹保存在 `/tmp/omniflow-phase-commit-vr8wj99p/`。提交前比对 1,759 份源码 / 配置指纹一致；补丁引擎单独暂存树另经 TypeScript 与 124 项共享补丁测试，确认不依赖后续接入提交才能编译。代码按链接导航、滚动条、补丁引擎、工具与回执接入分批提交，契约与验收记录单独提交；本次没有新增 GUI 或真实模型验收结论。

前轮全量 `npm run lint`、`npm test -- --maxWorkers=2 --minWorkers=1`（**547 文件 / 7,080 项通过**，3 文件 / 7 项沿用跳过）、`npm run build`、`git diff --check` 通过。日志 `/tmp/omniflow-context-reaccept-{lint,tests,build}-20261022.log`，原脚本结果 `/tmp/omniflow-context-reaccept-{regex,integration}-20261022.log`。新增 54 项回归包含：

- 以当前源码重新打包原 context 复现依赖，未改原复现脚本；60,000 空格后接非空白从约 1.49 秒降为约 8ms 返回 mismatch，50ms 取消 timer 在约 51ms 触发（本机并行门禁下单次观测，不作性能保证）。长空白尾部、精确长行比较、UTF-8 分块边界、扫描预算、真实 timer 取消和让出后 deadline 回归通过。
- 原集成脚本的缺账本查询保持 `commit_unknown / journalStatus=unknown / retryAllowed=false / node=null`。缺 reader、reader 异常、未知工具，以及真实双 Session SQLite 关闭重开后查旧 operationId / ToolRun ID 均不探节点、不升级提交态；已有节点操作兼容核对不改封存回执。
- 原 host close 注入取消保留 `ok=true / unchanged / uncommitted`，`mutationHooks=0`、正文 `old\n`。真实两工具的停止 / 超时路径均保留 inode / mtime / 字节、零 journal / Diff；取消后经 SQLite 关闭重开、生产 journal 与注册 verify 仍为未提交。
- 补齐真实 Registry→main Broker→renderer Broker→生产 library adapter→completion→main 的停止 / 超时链，及生产 orchestrator 两工具生成 no-op 后停止、再回传 IPC 的接线；Run 保持 cancelled、ToolRun completed/uncommitted、零文件变更记录。规范回执必须匹配执行 ID、冻结的 revision / expectedRevision；create、错版本、普通 / 无效回执不能绕过取消。30 秒封存后迟到 no-op 不复活，等待期间不授予新的访问或提交能力。

上述复验仅使用合成 library 3 上下文、临时 SQLite / 私有快照和隔离 host 目录，未修改真实资料库正文。入口取消竞争以生产模块和 hook 的确定性注入验证，本轮未重做 GUI；先前非首 win / 本机 MinIO 与草稿 / Diff 的证据如下。正式模型配置、manifest、预算仍未冻结，不能据此宣布第二批或成功率收益通过。

`file.patch@2 / context-v1` 已接入共享引擎、library / host adapter、main 授权快照重算与真实 Registry / 双 Provider。保留旧 unified 严格语义；新增读取原字节元数据、显式 EOF 策略、唯一上下文定位与结构化恢复诊断。正文 32,000、完整 JSON 64,000 UTF-16 units，源 / 结果各 8 MiB；增量扫描可取消并受工作量 / deadline 约束。

全量 `npm run lint`、`npm test -- --maxWorkers=2 --minWorkers=1`（**547 文件 / 7,026 项通过**，3 文件 / 7 项沿用跳过）、`npm run build` 通过。日志 `/tmp/omniflow-context-patch-{lint,tests,build}-final-20261022.log`。没有上调上下文窗口或删工具；生产估算器核对 read / patch Tool 与完整文件路由较基线合计净减 26 tokens，32k 至少保留 1,024 tokens 的任务余量回归通过。

确定性证据包括 19 组共享字节 fixtures 经双 adapter，真实 Registry / Provider / Broker、ToolRun SQLite 关闭重开、operationId / ToolRun 双查及 `operation.verify`。no-op 成功但未提交、不创建变更记录；冲突 / 非法 / 缺失提交态不按 ok 或 completed 升级。失败 / 取消 / 中断后的明确已提交回执仍显示“已保存”，执行失败原因保留。独立复核发现并修复 CR / LF 拼接吞空行、在途快照准备跨取消时漏结算 lease、UI 终态漏消费提交态三项问题；取消超过 Broker 收口期限后，迟到准备仅释放真实快照 lease，不改已封存 ToolRun。

macOS 复用已有开发窗口、非首个 **win / library 3** 与本机 MinIO，gpt-6.1-sol 高、询问访问，专用会话 `cf5ef2ad-b361-4312-8203-510502c03888`：

- 仅新建 `/agent-context-patch-qa-20261022-wnMh2Z.txt`，精确保存 `alpha\nbeta\n`；读回得到 UTF-8、无 BOM、LF、尾换行 true、11 bytes。
- 编辑器加入 `draft-only\n` 且不保存，回 Agent 无全局恢复弹框。新一轮读回仍是保存的两行；真实 context-v1 补丁 `beta → gamma` 一次成功，读回 `alpha\ngamma\n`、12 bytes。
- 实际执行 `-gamma/+gamma` no-op，UI 显示“未修改”；SQLite 规范 ToolRun 为 completed / ok=true、两提交态均 uncommitted、前后 revision 相同。真实 `operation.verify(operationId)` 返回 `not_committed / journalStatus=uncommitted / outcome=unchanged`。该 operationId 没有文件变更记录，会话仅有新建和真实替换两项记录。
- “改动 1”独立入口显示 `-beta / +gamma`；返回文件模式只有文档内恢复条。最新正文为 `alpha/gamma`，只读草稿仍为 `alpha/beta/draft-only`；没有恢复、保存或丢弃草稿。私有 before / after 快照经独立只读核对，精确等于对应字节。
- 同一会话另以 `scope=host` 对本轮隔离临时目录 `omniflow-context-patch-qa-20261022.*` 的 `host.txt` 完成 read → context-v1 patch → read。审批展示完整规范路径，真实磁盘独立核对为 `alpha\ngamma\n`、12 bytes，SHA-256 与 library after 一致；“改动 1”显示“本机 · 已提交”及 `-beta / +gamma`。没有使用 Shell、stage 或 publish，host 的 mode / owner 与外部写者竞争限制仍按原契约报告。三轮 Run 均 completed，保留合成文件、草稿和会话供复核。

本节实机是指定新格式和操作的合成 smoke，不是模型自主选路或成功率对照。正式多模型对照的 manifest、实际配置、费用预算和 1,728 次任务尚未冻结或执行，第二批保持未验收。Windows/Linux、完整签名发行包与真实存储故障注入未手验。

## Markdown 链接与主窗口导航（2026-10-22）

Markdown 显式链接、自动链接和 GFM 裸 URL 统一取消默认导航，由当前资料库的页面 owner 新建内置浏览器标签。主窗口同步拦截非应用文档导航、主 frame 重定向和新窗口请求，仅将 HTTP(S) URL 投影给同一入口；非网页协议及无当前资料库接收者时保持阻止。应用自身重载和 HashRouter、第三方浏览器 view 的现有导航行为不变。

全量 `npm run lint`、`npm test -- --maxWorkers=2 --minWorkers=1`（**541 文件 / 6,759 项通过**，3 文件 / 7 项沿用跳过）、`npm run build` 通过。新增31项回归覆盖真实 Markdown 渲染的三种链接、键盘 / Cmd / Ctrl / 中键、相对 / 片段 / 非网页协议阻止、主窗导航 / redirect / popup、可信文档与销毁清理、preload订阅及service校验。独立review未发现未解决问题。日志 `/tmp/omniflow-web-links-{lint,tests,build}.log`。

macOS 开发版、非首个 **win / ID3**、本机 MinIO，实测现有 `/文档/page.md` 裸 URL 普通点击后进入内置浏览器，应用目录树和工具栏保留，关闭网页标签返回原文件。源码临时添加合成链接与标记（未保存），Cmd点击及中键分别打开网页标签；关闭后标记和dirty状态仍在。随后只移除本轮前缀，保存按钮恢复禁用，返回原Markdown预览，全程未保存或修改资料库正文。主窗口遗漏导航 / window.open 兜底、Ctrl / 键盘激活以自动化为证；Windows/Linux及签名发行包未手验。

## 文件与 Agent 改动提交前 Review（2026-10-21）

对编辑器、内外文件工具与搜索、写入快照与 Diff、会话权限、多选和 Shell 链路进行分工 review，发现并修复两项 P2：条件 GET 等待期间缓存 TTL / 配额淘汰会清空读取所需字节，现由该读取持有独立引用并保留前后授权复验；无效 Diff 请求可能在元数据注册前启动无人接收的 Promise，现先校验请求与 frame，再启动执行和监听。回归覆盖两类淘汰竞争、异常请求、序列化失败和缺失 frame；复审未发现未解决问题。

最终全量 `npm run lint`、`npm test -- --maxWorkers=2 --minWorkers=1`（**537 文件 / 6,728 项通过**，3 文件 / 7 项沿用跳过）、`npm run build` 通过。构建发现的新异常入参测试类型断言已修正；随后相关 2 文件 / 14 项回归、定向 ESLint 和完整构建再次通过，仅该测试类型断言与文件末尾空行调整发生在全量测试之后。分批暂存均检查 `git diff --cached --check`，混合功能文件另检查暂存 TypeScript 语法。日志 `/tmp/omniflow-review-commit-{lint,tests,build,diff-regression}.log`。

本轮未新增 GUI 验证；交互沿用下列同次开发、非首个 win / ID3 资料库的已有实机证据。本轮两个修复的竞争与异常路径以自动化为证；Windows/Linux、完整签名发行包及各专题已注明的视觉边界仍未验收。后端无改动，本地按功能分批提交。

## Agent 原文件编译验证（2026-10-21）

资料库原文件交给本机 CLI 时，默认指导为原始字节 `file.stage -> shell.run(run-workspace)`，不再因同时提供 `file.write` 或缺少 `file.publish` 而省略路线；模型按实际 `logicalPath` 引用输入，辅助测试与临时构建结果写 `work / tmp`，纯验证不发布。本机真实项目仍可 host 直接处理。Tool 描述中的跨工具建议以本轮提供对应能力为前提。

未解析命令使用独立精确 `executionIdentity` 进入现有权限策略，不伪造完整 `analysisIdentity / authorizationIdentity` 或持久规则资格。回归覆盖 unknown CLI、编译结果运行、动态/损坏语法与分析器故障在 ask/auto/full-access 下的决策，不可变 deny 优先、已知安全 auto 不变；缺失/损坏/篡改执行身份，以及命令、Provider、环境、workspace 内容漂移在 lease / preflight 拒绝。assessment 与 public action 共用既有归一化函数，合法引号内首尾空格不再导致 lease 误拒绝；完整命令原文继续参与身份，空格篡改仍改变身份。

真实链路回归使用含 CRLF、中文及末尾换行的源码、真实资料库 `name/ext` 分字段形态，通过正式 stage 暂存两次，使用同名后缀后的实际路径，从默认 work 编译并运行辅助入口；核对来源字节、SHA-256、input 不变及产物不入库。runtime 从 Workspace Store 获取当前 generation，连续 stage/publish 不沿用最初创建版本；扩展名、已含后缀、大小写、下载前后 ext 漂移和已释放 workspace 另有回归。集成只模拟 renderer authority/下载来源，实际执行本机 Zsh / Clang，不等同真实资料库或模型自主选路。

macOS 已有开发窗口、非第一个 **win / ID3**、本机 MinIO、gpt-6.1-sol 高、既有完全访问会话 `6db1de24-f01b-4691-856c-51a569d5d038` 实测：自然请求未指定工具，Run `a3c6099a-d873-4534-bcdd-fc8db7d4f144` 自主选择 `file.stat -> file.stage -> shell.run(run-workspace, cwd=work)`，原字节直接编译、独立测试入口 include 原输入，C++17 与 10 组用例通过。未调用 file.write/patch/publish，Shell 仅在 work 生成测试入口和构建结果。

实机同时发现暂存丢扩展名，修复后 Run `36921d9c-6e61-4830-8573-089fe187accc` 再次完成相同链路：返回 `main.cpp / input/main.cpp`，922 bytes、`sha256:3f46c867061a5c8fabee52fafe4e54d57ac57be514b5f2c5b6585c7da284d67c` 与修复前一致。直接以 `.cpp` 编译，无需额外指定语言；Apple Clang 21.0.0、C++17、`-Wall -Wextra -pedantic` 无警告/错误，ASan/UBSan 下 10/10 用例通过，未修改或回写资料库。规范 ToolRun、Shell 实际命令/输出与界面终态分别核对，两轮均 completed。

自动化：全量 `npm run lint`、`npm test -- --maxWorkers=2 --minWorkers=1`（**537 文件 / 6,719 项通过**，3 文件 / 7 项沿用跳过）通过；最终测试 union 类型收窄后，相关 46 项回归、ESLint、全项目 `tsc --noEmit`、`npm run build` 和 `git diff --check` 通过，生产代码未再变化。日志 `/tmp/omniflow-agent-original-compile-{lint-final,tests-final,build}.log`。owner-bound grep 分发测试已显式隔离 rg 探测并在 finally 先 shutdown，再关闭 SQLite；真实 rg 子进程覆盖保留，未扩大等待超时或修改生产读取逻辑。

独立 review 发现并修复上述空白参数身份问题，最终复审未发现未解决问题。只验 macOS 开发环境；询问访问策略边界以自动化为证，Windows/Linux、完整发行包和多文件工程依赖解析未手验。本轮未新增弹框、权限档位或持久授权规则。

## Agent 目录树多选上下文（2026-10-21）

目录树沿用当前可见节点的 Shift 首尾范围及 Cmd/Ctrl 增减选择，页面把完整选区只读传给 Agent；多选文件、文件夹或混选显示“选中：第一项名称 等”，名称与“等”之间保留一个空格。首项对应 `selectedNodeIds[0]`，不使用最后一个主节点冒充；取消首项后剩余第一项接替显示。单选保留完整文件名或目录名，取消最后一项后回到资料库根目录。选区只在下一次发送/继续时进入新 Run，不修改既有 Run 快照。

回归覆盖 Shift 连续混选、Cmd 离散混选/取消、普通单击回单选、主节点不变时选区即时更新、旧上下文不被改写及当前目录回退；另验证大于 200 项完整 ID 保留、20 项详情查询仍有界、部分详情不能冒充完整选区，以及超预算选区在创建会话/Run和调用模型前失败。单文件工具在多选缺少目标时不擅取第一项，也不先弹错项授权；显式目标和单选默认目标继续可用。

全量 `npm test -- --maxWorkers=2 --minWorkers=1` **536 文件 / 6,675 项通过**，3 文件 / 7 项沿用跳过。最后追加媒体保存到本机的缺来源分支后，授权文件 **59 项回归通过**；该分支在任何读取和审批前失败，独立复核未发现问题。`npm run lint`、`npm run build` 和 `git diff --check` 通过，日志 `/tmp/omniflow-agent-multiselect-{lint,tests,build,access-tests}.log`。首轮全量使用旧成功夹具时，大选区触发其 32k 测试模型预算，已仅将完整 1000 ID 成功用例改用 128k 测试窗口；50,000 ID 超预算拒绝用例保留默认 32k，生产预算没有放宽。

macOS 已有开发窗口、非第一个 win / ID 3、暗色实测：在既有合成文件上 Shift 连选后，Cmd 加入文件夹及不相邻文件，目录树高亮与“选中：多个文件”同步；Cmd 取消已有项不影响剩余选区，退为单项后恢复文件名，取消最后一项显示“选中：资料库根目录”。没有新建文件或发送模型请求。亮色、最窄布局与 Windows/Linux 原生修饰键未手验，完整发送上下文和预算边界以自动化回归为证。

同日标签改为“第一项名称 等”：首项与主节点分开只读投影，保留原选区顺序和当前目录；文件名过长时只截断文字，后缀单独保留。原 Workspace 回归已更新为首项名称、目录名称及首项取消后的替换；macOS 同一 win 资料库实看文件多选与首项取消后名称更新通过。最终 `lint`、全量测试（**536 文件 / 6,676 项通过**，3 文件 / 7 项沿用跳过）、`build` 与 diff 检查通过，日志 `/tmp/omniflow-agent-selection-label-{lint,tests,build}.log`。亮色和实际名称截断布局未手验；侧栏拖动未消费，不作为窄栏验证证据。

## Agent 权限随时切换、下一轮生效（2026-10-21）

权限菜单仅有“询问访问 / 完全访问”，不增加说明或确认弹框。运行/待审批/待输入期间可保存设置，当前 Run 继续使用冻结权限；下一次发送或继续创建的 Run 读取新值。组选中和移组默认询问，组设置只编辑名称；旧 Session 的 group 编码按 ask 兼容读取，历史 Run 的 group 快照不改写。契约见[会话组与权限](agent-session-groups-and-access.md)。

最终门禁：`npm run lint`、`npm test -- --maxWorkers=2 --minWorkers=1`（**536 文件 / 6,653 项通过**，3 文件 / 7 项沿用跳过）、`npm run build` 全通过。日志为 `/tmp/omniflow-agent-permissions-simple-{lint,tests,build}.log`。首次默认并发全量有两项无 GUI Swift harness 编译超时，限制两 worker 后完整重跑通过；未修改原生实现或跳过失败用例。

回归覆盖运行中双向切换/当前审批不自动解卡/当前后续工具权限不变/下一 Run 生效、启动已读元数据尚未创建 Run 的竞态、四种活动状态的 SQLite 条件门禁、旧 trigger 真库重开替换、旧 group Session 兼容与历史 Run 保真、保存不取消自动标题、UI 保存期间停止和第一方电脑控件可用、保存失败重试以及 A→B→A 迟到成功/失败/finally 隔离。组重命名保留原目录元数据，新组为空目录/read。独立只读 review 未发现问题。

macOS 已有开发版、win（ID 3）限定验收：合成交互等待期间真实保存权限后任务仍等待、停止入口仍可用；最终两档界面实看无 group 选项及新增提示，Escape 关闭后原交互可提交并完成。Session `47013d19-52e5-4a75-b55a-94fc0cf047e9` 的下一轮 `3dff7a65-2057-4725-9679-a0ccd83a4e99` 正常 completed，只调用 interaction.request；只读查 SQLite 确认新 Run mode=ask，旧 Run 的 group 审计仍保留。组设置实看仅组名/删除/取消/保存，随后关闭并恢复原文件工具会话。内置 Agent 未读写资料库或本机文件，未调用 Shell/电脑工具；前两次验收因本轮开发 main 重载取消，不计作功能失败或完成证据。

本轮未手验亮色/最窄布局及跨平台；ask/full 双向真实工具策略以自动化回归为证，不把两档菜单可见等同于实机完整授权测试。

## Agent 内外文件工具与独立 Diff（2026-10-21）

当前实现与后续边界见[统一文件工具调研](agent-unified-file-tools-research.md)。模型共用 `file.*` 与 `scope=library|host`，新增两端 saved `file.write/patch`、共同 rg 快照匹配与独立历史 Diff；TextViewer 全局草稿 Modal 改为文档内恢复条，dirty 按保存基线计算。默认缩进 4、点击 4↔2 保留。

首批自动化：`npm run lint`、`npm test`（**524 文件 / 6,570 项通过**，3 文件 / 7 项沿用跳过）及 `npm run build` 全部通过。构建含 TypeScript、renderer、Electron main 与 preload；Vite 仍有大 chunk 提示，未作为本次文件能力回归处理。日志为 `/tmp/omniflow-agent-{lint,tests,build}-final.log`。本轮追加后的最终门禁见下方续批记录。

自动化覆盖两 scope 版本条件与严格 patch、BOM / CRLF / EOF、host 身份复验与取消、library main prepare 校验、伪造 broker 注册拒绝、提交未知与迟到回执、SQLite 快照配额 / TTL / outbox / 会话级联清理、只读 IPC 归属、rg 真进程与 fallback / regex 不可用、搜索游标和完整度、32k 模型上下文预算、patch 保存展示 / 目录刷新隔离，以及编辑器异步保存和草稿保护。具体测试不代表所有平台或真实故障注入通过。

实机使用已有 macOS 开发版、第三个 **win / ID 3** 资料库与本机 MinIO，gpt-6.1-sol 高、询问访问；仅操作本轮合成文件 `/agent-unified-files-qa-20261021.txt`，未调用 Shell、未读取用户其他文件。会话“文件工具新建读取与修改验收”完成以下主链：

- `file.write` 新建 `alpha\nbeta\n`，读取后用 `file.patch` 改为 `alpha\ngamma\n` 并读回；过程折叠后“改动 1”仍可进入。净 Diff 为新建最终正文，单操作 Diff 为 `beta → gamma`。
- 编辑器默认缩进 4，点击切 2、再次点击回 4；输入后 dirty，Cmd+Z 回到基线后保存禁用、dirty 消失。
- 人工加入第三行 `local-draft-only` 并保持未保存，切回 Agent 无全局草稿弹框。Agent 实际读取 2 行保存版本，再 patch `gamma → delta` 并读回 2 行；人工草稿没有进入 Agent 保存正文。
- 返回文件模式只出现文档内恢复条：最新版本为 `alpha/delta`，只读草稿为 `alpha/gamma/local-draft-only`；采用最新后恢复条消失、正文 clean。只处理了本轮合成草稿。
- 第二轮独立 Diff 正确显示 `gamma → delta`；首轮历史 Diff 仍保持 `beta → gamma`。暗色下新增 / 删除文字和长文件路径可辨，目录树拉宽及当前最小窗口下刷新 / 返回和横向滚动可用，随后恢复窗口与目录宽度。

首批未手验：亮色主题、560px 以下 Diff 紧凑分支、Windows / Linux、host 的真实模型写入、新 regex / include / exclude 的桌面链、真实网络中断 / 撤权 / 重启 / 并发写故障及性能 benchmark。续批新增证据如下；保留合成文件和会话供复核，不永久删除资料。

### 路径、性能与后台 Diff 续批

已接入相对 path / basePath 的统一 resolver：library 默认当前目录，host 必须有显式基目录，审批前固定目标；保留全库 file.search 与当前目录 file.list 的原缺省语义。执行规范输入与模型原始参数分开，避免改写已预算历史；原始和规范输入都检查敏感信息，覆盖被删除 basePath 中的敏感字段。原 32k 模型窗口门禁保留。

host 文件候选改为固定随包 rg 原生枚举，file.search 的 Glob / keyword 在元数据前筛选、最多 8 并发读取元数据；grep include/exclude 在候选元数据后、正文前筛选，每次扫描上限 50 文件。library 在原 16 项 / 16 MiB / 60 秒 / Run owner 中复用 decoded 文本与行数组，每页仍做权限、条件 GET 与 hash 复验。目录续页仍 live 重新枚举，不宣称有目录缓存、正文流式扫描或全文索引。

Diff 计算迁入独立 Worker Thread，取消等待真实退出；默认 200 行 / 32 Ki UTF-16 units 每页，最多 500 行，页面只渲染当前页。游标绑定归属 / 历史版本 / 比较模式 / 页大小，有界 60 秒缓存；切范围 / 文件 / 关闭取消旧请求。空 patch 且计算受限明确提示，不能显示“没有净差异”。

最终自动化：**`npm run lint`、`npm test`（534 文件 / 6,632 项通过，3 文件 / 7 项沿用跳过）和 `npm run build` 全部通过**；日志 `/tmp/omniflow-agent-ui-reopen-final-{lint,tests,build}.log`。另直接启动最终产物 `dist-electron/agent-file-diff-worker.js`，300 行→300 行中文修改得到 603 行 / 4 页，无截断；取消 / 超时 / store 不阻塞 / 过期游标 / 迟到响应由真实 worker 集成与组件测试覆盖。

随包搜索资源固定为 `@vscode/ripgrep 1.18.0` / rg 15.0.0。`node tools/prepare-ripgrep.cjs` 制备成功，lipo 确认 x86_64 + arm64；真实 app.asar 夹具中，执行文件位于 `Resources/ripgrep`、PATH 为空仍能执行 Unicode regex。真实 `registry.execute('file.grep')` 在 PATH 为空时验证 host / regex / include / exclude / 隐藏文件。锁定 tarball、SHA-512、许可证、构建 hook 及失败不发布由测试覆盖；Windows x64、Linux x64 / arm64 归档制备已校验，但没有在这些平台执行，也没有完成完整发行包签名验收。

最终打包复核修正 `@electron/universal` 对相同 Mach-O 的拒绝：rg 与原生 helper 已预合并双片，`mac.x64ArchFiles` 精确允许 `Contents/Resources/{ripgrep/rg,computer-use/omniflow-click}` 跳过重复合并。真实 merger 回归直接读取 builder 配置，验证无规则失败、仅 rg 规则仍拒 helper、完整规则合并成功；两份资源保持原字节与 arm64 / x86_64，rg 在空 PATH 执行 Unicode regex，无关同字节 Mach-O 仍拒绝。helper 未执行，不启动 GUI；最小 app 合并夹具不等于完整签名发行包验收。

macOS warm FS 合成 benchmark（随包 rg 默认路径）：2,010 文件 / 100 目录、10 个 Glob 命中，平均 25.9453→11.3943 ms，约 2.28 倍；应用 describe 次数 2,111→11，不含根复验和 rg 内部 I/O，不能称总 syscall 数。1.5 MB / 50,000 行混合 UTF-8 / CRLF 的重复页 hash+decode+split 为 4.3335 ms，hash+decoded 复用为 0.4435 ms，约 9.77 倍；仅 CPU 热页，不含网络和权限复验。复现命令 `npx vitest bench --run electron/service/agent/agent-file-performance.bench.ts`。

实机沿用 macOS 开发版、第三个 win / ID3、本机 MinIO、原会话“文件工具新建读取与修改验收”。仅新增隔离临时目录 `omniflow-agent-files-followup-*` 的合成文件：本机相对 path/basePath 的读取审批显示正确规范路径，read→patch 第二行 beta→gamma→read 成功，独立核对磁盘为 `alpha\ngamma\n`，“改动 1”入口出现。首轮 regex 因 App 无 PATH rg 明确失败，随后补齐上述随包资源及空 PATH 实际工具验证。

桌面曾在 library 相对只读审批时锁屏，该次 Run 被停止。用户解锁后复用同一开发窗口、win / ID3、本机 MinIO 和原会话补验，未重放已经完成的写入、未操作第一个资料库：

- 真实 Agent 携带 regex / include / exclude 参数搜索同一合成目录，完整结束、无 skipped，只匹配 `nested/中文.txt` 第 2 行 `beta-42`；随后以 library、basePath=/、相对 path 读取库内合成文件，得到 2 行 `alpha/delta`。首轮缺 rg 的失败不再代表当前运行结果。
- 本机 `paging.txt` 先读取 revision，再由 `file.write` 将 240 行 before 完整替换为 240 行 after 并读回；独立读取磁盘确认精确等于 `after\n` 重复 240 次、1,440 bytes、末尾换行保留。未使用 Shell，也未修改其他文件。
- 该记录的真实 host Diff 共 483 行，三页依次为 1–200、201–400、401–483；首页上一页与末页下一页禁用，正文按页替换。旧 `target.txt` 历史 Diff 仍为 beta→gamma。保持打开时续页过期明确报错，点击“返回首屏”能恢复。
- 实机发现后页关闭后重新打开沿用旧 cursor，过期时直接报错。已修复两个入口（“返回对话”及再次点击“改动”）统一清除页码、旧正文和错误；复验第三 / 第二页关闭再打开均回第 1 页，关闭后面板消失，焦点回到原入口。迟到结果隔离和 AbortSignal 取消由强化的组件回归覆盖；此处不将可见关闭结果冒充线程实际退出证据。
- 亮色及暗色下核对新增 / 删除文字、路径、页码和禁用控件；最小允许窗口下独立 Diff 滚动与分页可用。验收后恢复原“跟随系统”主题、窗口大小和目录树宽度。没有触发全局草稿弹框。

仍未手验 560px 以下紧凑分支、长行分段、真实加载途中关闭 / 切文件的竞态、Windows / Linux、网络故障 / 撤权 / 重启 / 并发写。完整签名发行包仍未生成；未以自动化或最小 app 夹具替代这些验收。

当前只读 / 写 **saved**，不读编辑器未保存 buffer；成功写入会持久化，unknown 不等于已保存。Diff 仅记录结构化 write / patch；host 只单次，library 净 Diff 仅在同 Run 的已确认连续版本链上成立。resourceRef、共享 working / DocumentSession、持久项目根及全文索引仍未实现。

## 自身右键 Overlay 修复验证（2026-10-19）

修复范围与权限边界见[自身菜单关联](agent-computer-use.md#自身右键-overlay-关联2026-10-19)。仅复用已有开发 Vite / Electron，Win / ID3、本机 MinIO、gpt-6.1-sol high / 完全访问；不执行删除或重命名，不新起 GUI 夹具，不提交。

自动化阶段：全量 lint、TypeScript、`npm test` **513 文件 / 6381 项通过**（3 文件 / 7 项沿用跳过）及 `npm run build` 通过，arm64 / x86_64 universal helper 已重建。日志 `/tmp/omniflow-overlay-{lint,typecheck,all-tests,build,native-build}-20261019.log`。覆盖精确关联窗口协议、一次右键收尾、非关联拒绝、请求更新 / 导航 / host 替换撤销、截图期间换请求丢图、成功选择合法关闭菜单，以及原生释放；独立只读 review 未发现确定阻断。二级 hover 菜单与实际软件消费不由这些测试证明。

首轮真实 Composer `SELF_MENU_OVERLAY_20261019`：Session `42ab8f14-72cf-4f97-a473-2eedd8a07b02` / Run `0aae3697-973a-4b20-9aca-e7572b3d51b2`，21:16:09.500～21:17:02.672。右键确实打开“xxx.txt”的 React Overlay；父 CUA 观察到真实 AXMenu（含 Cancel）及重命名、属性、下载等业务项。但内部 Agent rightClick 仍 unknown / release confirmed，菜单观察仍只有六项菜单栏等入口、partial、no_menu；**本轮没有通过修复验收**。native helper30718 走 safe 路线，在 down 后 beforeStep / completedStepCount=1 以 target_changed 中断，补原绑定 up；不能把两事件写成正常完整序列，清理最后 released。菜单helper30806 仍 menus=0，当时尚未分类关联失效位置；未重放右键、未选择业务项。证据 `/tmp/omniflow-overlay-e2e-20261019/first-{run,tools}.json`，不能以用户正常切回应用解释观察缺口或将屏幕菜单出现等同工具成功。

诊断轮 `SELF_MENU_DIAG_20261019` / Run `65bbb2e7-8d7b-4f02-8aa4-cd194e80d0e3`，21:27:49.966～21:28:27.850，同一 Session。右键仍 unknown / release confirmed，helper35655 在 safe 路线 down 后 target_changed；菜单helper35763 的 chain=3 / menus=0。main 的有界临时诊断证明 prepareCompletion、current 及 valid 全部通过，主窗722 / Overlay723 的原生编号、frame、bounds、owner 及新 promotion 均匹配，排除本轮 provider guard 拒绝。只读 AX 元数据进一步定位：Overlay 的 AXWindow→四层 AXGroup→AXWebArea 路径中，WebArea.AXParent 直接指向精确 Overlay AXWindow，严格父链因此提前剪枝。已按专题补精确 Chromium 桥及56项专项，临时 main/provider 日志接线已移除；下一轮须验证内部 Agent 实际菜单图片及取消，不能以纯协议通过代替。证据同目录 `diag-{run,tools}.json` 与 `/tmp/omniflow-associated-ax-metadata-20261019.json`。

Chromium 桥实测 `SELF_MENU_BRIDGE_20261019` / Run `16beef77-b54a-4dc0-869a-384d1876411d`，21:40:15.378～21:41:55.216，同一 Session。菜单 helper42778 已读到15项 / 1菜单，包括8个业务菜单项；`scope=menu / both` 的 canonical PNG `01f1ecb7-35d7-4c31-b54c-a7f49176c4fc`（2048×1291、menuCapture=included）实含“xxx.txt”菜单，观察缺口通过。右键 helper42716 仍 unknown / release confirmed，新增固定诊断精确命中 `targetCheck=foreground / postedEventCount=1 / completionBound=true / completionPhase=true`，原前台828变为目标38646；因此是菜单正常show/focus使应用升前台后先触发前台守卫，尚未进入焦点交接例外。该证据不能归因用户切窗；收尾13ms后focusCleanup=released。

本轮cancel仅返回AX动作dispatched / committed，后置菜单AX仍15项 / 1菜单，父CUA独立确认Overlay仍显示，**取消尚未通过**。后置普通主窗图按契约不采Overlay，不能拿其缺少菜单证明关闭。对应 Electron30.5.1 / Chromium124.0.6367.243源码会对菜单宣告AXCancel，但`accessibilityPerformAction`无Cancel分支，不产生Escape或DOM取消事件；仅加React监听不能修复。后续补精确owner取消须有native最外层关联菜单私有证明，再复用原请求token取消，不能根据标签或“存在关联”直接关闭。该轮证据同目录 `bridge-*`，包括规范图片、回执、固定原生日志与修正后的findings；不会把AX回执成功冒充业务效果。

后续实现已补原请求 token 的 owner 取消，以及正常右键 down 后目标自身升前台时的精确窗口交接收尾。独立 review 另发现截断扫描不能证明菜单唯一，现要求原始关联子树完整和动作前重新完整扫描，两次均为同对象 / 路径 / 指纹的唯一最外层菜单；普通主窗 / 菜单栏 partial 不影响该独立证明。关联 partial、未扫描的第二 portal、各限额、未知节点 / 链 / 指纹及重扫后新增 sibling 均撤销取消证明，72项菜单专项通过，复核未发现新确定问题。

最终检查：全量 lint 与 `npm run build` 通过，universal helper 已按最终源码重建。全量首次 **511 文件 / 6428 项通过**，另两项原生 Swift 编译在30秒预算内未正常完成（status=null）；停止并发构建后串行复验这两文件，**2项均通过**，合计513文件 / 6430项通过，3文件 / 7项沿用跳过。没有为通过而放宽测试期限或生产守卫。日志 `/tmp/omniflow-overlay-owner-final-{lint,tests,build}-20261019.log` 与 `/tmp/omniflow-overlay-owner-native-recheck-20261019.log`。真实内部 Agent 的最终结果另记，不能用这些门禁替代实际菜单关闭验收。

最终真实 Composer `SELF_MENU_OWNER_20261019` **通过自身前台右键→读取菜单与截图→取消→后置核对**。同一 Session / Run `411d7b2d-153b-4d9f-b6af-49e5a313b12e`，22:08:42.766～22:09:52.329 completed。唯一 rightClick(110,236) 为 dispatched / committed、正常2事件、releaseState=confirmed；helper56846记录 focusRoute=foreground、focusPosted=false / inactive，指针及前台前后采样未变。没有创建后台合成焦点 owner；22:09:52.347（终态后18ms）的 focusCleanup=inactive 不能写成 released，也不证明后台分支已验收。

菜单观察15项 / 1根 / 8业务项，canonical PNG `a2b4d7d2-f7ea-456d-a713-a1cde46660bc`（2048×1291、menuCapture=included）确有业务菜单；cancel一次 dispatched / committed，后置菜单观察仅6通用入口、业务根及8项均消失，native同样 menus=0，menuCapture=unavailable/no_menu。后置主窗 inputReady=true，原图及父CUA独立AX确认 xxx.txt仍在且选中；关闭结论来自菜单后置状态和原owner取消契约，不是主窗图缺Overlay。普通根仍partial，不能据此宣称整个应用AX完整；原生日志也未直接标记私有owner分支，不伪造这类运行时证明。证据同目录 `owner-*`。父CUA从发送后至终态保持暂停，收尾采样无native helper残留，仅原Vite6525 / main49820。未操作业务菜单项、未修改文件、未提交。

后台补验 `SELF_MENU_BACKGROUND_20261019` / Run `d97aa361-5f5d-4cc3-a595-985b49f98326`，22:16:17.523～22:17:41.219 completed，同一 Session。发送后父CUA只将已有WebStorm请求Raise一次并随即暂停；紧接的NSWorkspace采样仍是Electron，因此不以该覆盖操作本身证明后台。实际输入helper59863在22:16:45.511明确记录 **focusRoute=safe**，随后 activationRoute=windowNotificationOnly；45.930正常rightClick两事件 dispatched / committed / release confirmed，focusPosted=true / retained。该次 targetFrontmostAfter=true / frontmostChanged=true，验证了后台起步后菜单使目标升前台时的精确收尾，**不能写成全程后台无干扰**；前后系统指针采样未变，不等于连续无移动证明。

该轮菜单仍15项 / 1根 / 8业务项，规范菜单图 `1d09d252-c044-4cc0-87d1-4c90a672c7ed`（2048×1291）确有业务菜单；cancel一次成功，后置菜单6入口 / menus=0 / no_menu，文件保留。22:17:41.273（终态后54ms）**focusCleanup=released**，settle=confirmed / settleReleased=true / tapJoined=true / unrestored=false，没有借用前台轮inactive充当清理成功。后置主窗两个readiness探测命中raisedSurface，inputReady=false；这是仍保留的临时表面兼容边界，不能写成本轮所有后续输入可用，未继续派发或放宽守卫。证据同目录 `background-*`，收尾采样无native helper残留，未新起开发入口或提交。

## 自身右键 Overlay 诊断（2026-10-19）

用户截图显示右键菜单已出现，但内部 Agent 右键返回 unknown，后续看不到业务菜单；按用户要求只读定位，留待下次修复。开发版 / Win3 / full-access / gpt-6.1-sol high，Session `42ab8f14-72cf-4f97-a473-2eedd8a07b02`，Run `ade99987-d7a4-4cfc-a34a-01091f656ba0`，18:11:00.681～18:11:53.596 completed。未重放右键、未执行删除、未操作GUI或重启开发版，未修改生产实现或提交。

输入：ordinal4 / ToolRun `192d01c3-dea3-4af1-bb44-e64a0a317466`，rightClick(94,197)，18:11:30.870～18:11:32.023，unknown / commit_unknown、releaseState=confirmed。实际 helper72032 18:11:31.889 `focusRoute=foreground`；31.971 `interrupted=true / code=focused_window_mismatch / eventCount=2 / releaseSent=true / failurePhase=beforeStep / completedStepCount=1`。只完成正常 down，第二事件前检查失败后补原配对 up；两事件不能写成正常 down/up 全流程成功。focusPosted=false / focusState=inactive，18:11:53.550 focusCleanup=inactive，无新合成焦点 owner。

观察：ordinal2在18:11:18已创建菜单观察，右键之后ordinal5 / 6在18:11:35 / 45继续观察；三次 native menu helper 均PID71997，`notificationRoots=0 / items=6 / menus=0`，`failures=chain=2,fingerprint_node_bounds=5`，scopeScanComplete=false / axTreeTruncated=true。六项均为 Apple、Electron、Edit、View、Window 菜单栏入口及一个匿名 Context menu 按钮，未包含测试文件业务菜单或删除项。最后both返回menuCapture=unavailable / imageUnavailableReason=no_menu，没有生成后置菜单图片；不是“截图证明菜单不存在”，也不能将partial菜单观察当完整空树。本轮不支持“helper监听晚启动导致漏通知”的归因。

源码关联：`directory-tree/index.tsx:2084` 打开 `directory-context-menu` Overlay；`overlayWindowController.ts:141` 的 showSpec() show并focus独立子BrowserWindow；Overlay适配外层role=presentation，ContextMenu / menu-item为普通div。菜单helper的observationRoots仅覆盖原窗及可信原生菜单上下文，不遍历兄弟AXWindows，因而未覆盖这类React菜单。输入的主要候选原因是正常Overlay出现使原主窗校验失配，但同错误码也可由原窗几何不匹配触发；缺少失败分支、当时focusedWindow与Overlay精确ID映射，不将它写成已证窗口因果。系统ViewBridge token不能当CGWindowID。

后续待办与不可绕过边界见[自身菜单关联及修复前证据](agent-computer-use.md#自身右键-overlay-关联2026-10-19)。本节仅记录修复前诊断，当时未运行测试 / 构建，也没有修复验收结论。回执、精简回执、原生日志、已有原图及系统焦点辅助日志保留于 `/tmp/omniflow-context-menu-diagnosis-20261019/`，不依赖临时文件作为唯一交接记录。

## 前台窗口与自身目录双击（2026-10-19）

用户在开发版 OmniFlow 前台选中“文档”后让内部 Agent 双击，旧 readiness 的 `target_frontmost` 在发送前拒绝。现仅为 generic `directed-v1` 补前台直接路线，要求精确 AXFocusedWindow；不附 Command、不创建新焦点 owner / tap。已有 owner 必须确认真实焦点与 tracker 收敛且无 pending reroute / 临时恢复 / 释放失败，每事件保留物理输入、窗口、前台及取消检查，前台鼠标也检查当前普通键。旧固定 profile 后台限定与原配对释放不变，详细契约见[前台自控](agent-computer-use.md#前台窗口与操作自身2026-10-19)。

自动化：全量 lint 通过；`npm test` 为 **511 文件 / 6297 项通过**，3 文件 / 7 项沿用跳过；`npm run build` 通过并重编译 arm64 / x86_64 universal helper。日志 `/tmp/omniflow-foreground-input-{lint,all-tests,build}-20261019.log`。无 GUI 原生 harness 覆盖前台精确窗口矩阵、前台优先路由、fresh session 不创建 owner / tap、已有 owner 的 pending / 焦点不一致拒绝、双击四事件与中断后唯一配对释放；这不等于实际前台派发或应用消费通过。独立只读 review 未发现阻断问题。

真实 Composer 首轮 `SELF_FOREGROUND_DOUBLECLICK_20261019`：Win3 / full-access / gpt-6.1-sol high，Session `42ab8f14-72cf-4f97-a473-2eedd8a07b02` / Run `dbd47d41-1313-483e-b375-78ed812f6eab`，17:53:35.799～17:54:06.373 completed。两次 observe 均 inputReady=true，提供 doubleClick；唯一 doubleClick 首发前被 user_input_active 拒绝，无派发 / 释放 / focusRoute 回执，前后目录 value=0。未重复双击或用箭头替代，不能记作展开成功、前台路线通过或 focusCleanup=released。原始图、回执与有界原生日志保留于 `/tmp/omniflow-foreground-e2e-20261019/`；父 CUA 提交后暂停，未要求用户停止正常使用电脑。

同一 Session 后续两轮仍未派发：`SELF_DOUBLECLICK_RETRY_20261019` / Run `a5fb5d01-25c8-459d-b091-f99c53f7a5c3`，17:56:43.113～17:56:59.750，只返回 inputReady=false 及通用提示，不能硬归因键鼠活动；`SELF_FOREGROUND_READY_20261019` / Run `7ee8587b-2432-432d-87cd-eaffb0cf4114`，17:58:58.295～17:59:13.253，在用户明确保持开发版前台且不键鼠后，观察提示 transient_ui_active，原生两次 `transientStage=raisedSurface`，没有 input 调用。原判断将同 PID 的任何更高层 CG 窗口全应用拒绝，不核对动作点或 AX 类型；这是一项待定位的兼容边界，不能直接移除来验收。

另做只读 CG / AX 采样：主窗1181及66×20的6100小窗属于同一开发版进程；6100为精确 AXWindow / AXDialog、AXModal=false、单按钮，与共享提示条位置一致。用户18:04:49～50短暂切前台时，两窗仍均layer0，所以尚未证明它就是此前的 raisedSurface。AX role 读取失败与 CG raised 判断属于不同路径，不能直接归因。该采样没有发送点击，未按标题、尺寸或 `_NS:8` 建白名单，未放宽未知浮层 / 菜单保护。完整样本见同目录 `window-inventory.swift` 与 `surface-samples.log`；后续需记录真正命中候选的精确身份再决定修复。

最后一次真实 Composer `SELF_DOUBLECLICK_FINAL_20261019` **通过前台自控目录双击验收**：Run `0ae3d901-ac32-44c9-bc36-cd1d72df74af`，18:06:19.534～18:06:52.719 completed，observe → doubleClick → observe → hidePointer。唯一输入 operationId `09022c14-d12d-4d71-89df-06e1b551a223`，坐标(64,115)，dispatched / committed、eventCount=4、releaseState=confirmed。实际 universal helper PID71350于18:06:37.592记录 `focusRoute=foreground`，随后 `targetFrontmostAfter=true / frontmostChanged=false / pointerMoved=false`；这是发送前后采样，不代表整个Run的连续无干扰证明。

前后原始 canonical PNG 和后置 AX 子行确认：“文档”从收起无子项变为展开，出现“提示词”及多个文件子项；目录AX行value仍为0，不能拿该value冒充展开状态。cursorIncluded=false→true。`focusPosted=false / focusState=inactive`，18:06:52.676 `focusCleanup=inactive`，本轮未创建合成焦点 owner；hidePointer关闭确认，不能把inactive写成旧owner已released。证据为同目录 `final-` 前缀的Run/Tool回执、两张PNG及精确进程原生日志。没有使用箭头、领域工具或父CUA替代双击，没有重放已发送动作；前几轮首发前拒绝及raisedSurface来源未定位的边界继续保留，本次成功不覆盖它们。未启动额外开发实例，未提交代码。

## Computer Use 阶段收口（2026-10-16）

本批按用户要求结束扩展开发，先整理文档并分批提交。当前执行契约以[电脑操作专题](agent-computer-use.md)为准，Codex 静态依据、推断与差异见[光标研究](agent-computer-cursor-codex-research.md)。下文按日期保留验证原始结论；旧版本的四种输入、TextEdit 限定、移动升102、截图二次叠画及“尚未提交”等描述只代表对应记录时点，不覆盖当前实现。

- 当前实现：七种定向输入共用 generic 输入会话、独立菜单观察与操作、持久原生光标、短距弹簧及长距弧线、真实拖拽反馈，以及模型/会话/缩略图/大图共用的 canonical PNG。普通光标包括移动和拖拽均按目标窗口相对层序，仅精确有效菜单表面允许102层。
- 已完成验证：当前生产源码全量 lint、508 文件 / 6206 项测试及 build 通过，3 文件 / 7 项跳过；原生双架构 helper 已重编译。独立 review 未发现新的确定阻断问题。收口时另跑安全夹具专用 Vitest，13/13 通过，未启动 GUI；不与默认全量数量混算。
- 真实内部 Agent：`SHARED_SENDER_RETEST_20261016` 通过限定 AppKit 六类混合输入与焦点清理；最新 `OCCLUSION_POINTER_20261016` 的四次输入均已投递、释放确认，并有实际选区变化，但其 `focusCleanup=unconfirmed`，不能称清理通过。完整 Run 身份和证据见下两节。
- 保留边界：目标被覆盖时的全桌面连续帧仍未验，不能宣称完全无闪现；复杂应用可能拒绝输入或出现升窗，未承诺所有软件持续零干扰。跨屏/屏外兼容截图非原子，其他系统与未覆盖应用仍按各节限项处理。

后续仅在出现明显、可复现问题或需要扩展明确场景时，按对应观察/输入/释放/焦点/视觉层序证据继续排查；不为评分追加测试，也不将单次未知结果自动重放。临时 `/tmp` 路径供本机复核，长期结论、Run 身份及失败边界已写入本文，不依赖临时产物作为唯一记录。

## 普通光标随目标遮挡（2026-10-16）

用户报告目标被前台窗口覆盖时，移动中的Agent光标突然冒出、停止后消失。旧实现的计划移动和drag down都会授movement overlay102，结束降层，能从源码解释该现象；此用户报告及旧行为保留，不冒充已录制动态帧。Codex后续有界补证纠正先前泛化：已可见光标的普通move不新增移动overlay，已读特殊入口同时要求invisible、animated、pet位置可用与目标点不同；不是所有move或真实drag down都应升层。完整调用链见[光标研究](agent-computer-cursor-codex-research.md)。

本轮实现将普通计划移动、真实posted拖拽 / 按压及App active统一保持原目标当前layer的相对排序，其他App与同App另一窗可自然遮挡；不以升102或反复orderOut模拟显隐。只有精确绑定且仍有效的菜单表面使用overlay102，旧102可见像素撤销后不得作为普通过渡保留，snapshot普通层须等于已同步目标。曲线、实际posted点、0.7按压弹簧、菜单固定绘制范围及正常淡入淡出保留；不改变UI协议、截图白名单、输入授权或提交回执。这是按实际效果收敛的独立实现，不声称Codex不存在内部overlay。

当前专项 **173项 / 2文件通过**：adapter172项及无GUI原生policy harness1项，日志 `/tmp/omniflow-pointer-occlusion-policy-tests-20261016.log`。覆盖普通102默认 / 显式拒绝、其他App及同App覆盖、计划和posted drag各九个采样含按压 / 释放、原目标已在layer3 / 102的相对排序、普通snapshot拒绝102、旧102不能保留为普通可见过渡，并保留菜单102与原曲线 / 按压回归。独立只读review未发现问题；两个测试文件定向ESLint及`git diff --check`通过。本轮重新执行全量lint、508文件 / 6206项测试及build均通过，3文件 / 7项沿用跳过，universal helper已重新编译；日志分别为 `/tmp/omniflow-cursor-occlusion-lint-20261016.log`、`/tmp/omniflow-cursor-occlusion-tests-20261016.log`、`/tmp/omniflow-cursor-occlusion-build-20261016.log`，不借用下节较早源码的结果。复用唯一Vite，通过原入口watch重建恢复开发版，没有另起dev或提交代码。

新视觉实机仍待验：完整覆盖期间的计划移动与真实drag不得穿出；部分遮挡边界应自然裁遮并在可见部分连续移动；同应用另一窗口覆盖时保持原目标归属；菜单来回、正常结束淡出及canonical PNG继续沿原流程核对。下节AppKit的真实输入消费成功发生在此次视觉修正前，不代表本次遮挡、动态帧或所有软件兼容通过。

修复后通过真实Composer提交 `OCCLUSION_POINTER_20261016`，Win3 / full-access / gpt-6.1-sol high，Session `3fa0ec91-ada8-477f-98db-117e8e4a0aec` / Run `be732157-057c-4467-b08d-212e749a3765`，15:58:15.809～15:59:58.471 completed。四次已发送输入（左侧click、右侧click、doubleClick、400ms drag）均dispatched / committed / release confirmed；首次右侧click因键鼠活动首发前拒绝，重新observe后单次成功，没有unknown重放。六张1000×632 canonical PNG为cursorIncluded=false→true×5，受阻前后两张哈希相同；原图/AX确认右侧插入位置改变、bravo双击[16,5]、alpha拖选[10,5]。左侧空白click选区未变，只确认指针位置，不夸大为选区变化。父CUA从提交至终态及固定清理尾窗保持暂停，未主动激活目标。

这轮仍有独立收尾限制：输入helper81765在15:59:44.541（Run结束前13.930s）报告focusCleanup=unconfirmed，firstUnsafe=focusOwnerScope / unsafeBeforeCleanup=true / settle=unsafe / settleReleased=false / axKnown=false，结束后≤5s尾窗无新清理回执，不能记为released或归因用户打断。indicator81761仅有15:59:45.674 `exit reason=hidden`，没有匹配的异常退出或修复失败日志；后续采样两个PID均不存在，但未收退出码。该结果支持限定输入及规范图回归，不证明焦点清理通过或全桌面动态遮挡完全无闪现；本轮没有该连续桌面帧证据。证据前缀 `/tmp/omniflow-directed-agent-e2e-20261016/occlusion-pointer`，含findings、规范图、回执、原生日志、固定尾窗及退出采样。完成后仅对已核实身份的临时AppKit夹具执行进程清理，采样无残留输入/视觉helper，保留唯一开发版；未提交。

## 定向输入共用 sender 与鼠标反馈隔离（2026-10-16）

对同 SHA Codex Service 的有界静态分析确认：controller 的 click 与 keyboard 复用同一 focusEnforcer slot，滚轮也在同一服务中派发；防抢焦点过滤仅按服务自身 sourcePID 豁免。原 OmniFlow 的 generic click 保留焦点 owner，但键盘另起 one-shot helper，存在特定焦点状态下被旧 owner 当外来输入转发的源码风险。这不证明用户此前报告的路径框误输入来自该问题，尚无对应 Run 的因果证据。

本轮将 `directed-v1` 的 click / rightClick / doubleClick / drag / scroll / shortcut / typeText 全部交给同 RunShare 的精确窗口输入 session；旧 profile 继续 one-shot，但首发前关闭全部活跃 focus session，等待可信清理与真实退出，失败不进入 mutation begin。首条键盘不额外建立 synthetic focus；receiver、焦点 token、物理输入、取消释放、未知不重放及全局清理门禁保留。fd3 复用既有反馈校验并绑定 requestId，取消 / 结算 / 关闭后的帧失效，损坏或背压仅停视觉，不影响 stdout 或唯一配对释放。raisedSurface 守卫未放宽。

独立静态 review 未发现问题。runtime 专项133项、平台专项179项、无 GUI 原生 session fd3 harness 通过；全量 lint 通过，508文件 / 6206项测试通过、3文件 / 7项沿用跳过。全量日志 `/tmp/omniflow-shared-sender-lint-20261016.log`、`/tmp/omniflow-shared-sender-tests-20261016.log`；原生专项 `/tmp/omniflow-session-fd3-native-20261016.log`。构建和真实内部 Agent 混合操作结果另记，不以静态分析、单测或事件投递代替应用消费验收。代码未提交。

本轮 `npm run build` 随后通过并重编译 universal helper，日志 `/tmp/omniflow-shared-sender-build-20261016.log`。复用现有 Vite，只触碰主入口触发一次开发版重启，确认仅一个 OmniFlow Electron main；没有另起 dev。临时AppKit夹具 compile-only 后仅启动单实例，其 bundle ID 为 `com.omniflow.computer-qa`，应尝试 generic receiver，不混算旧固定 `com.omniflow.window-input-qa` profile。

真实 Composer 首轮 `SHARED_SENDER_MIXED_20261016`，Run `fca7e12f-66d9-4924-95dd-0d9cd8bc6693` / Session `3fa0ec91-ada8-477f-98db-117e8e4a0aec`，Win3 / full-access / gpt-6.1-sol high，15:28:21.160～15:28:52.566。windows1 / observe1 / hidePointer1，**未发送 input**：首次 both 的 inputReady=false、availableInputOperations=[]，仅返回通用未确认提示，没有可公开归属的具体拒绝原因。不能将此提示断言为unsupported_receiver或用户干扰；模型停止且hidePointer closeConfirmed=true。唯一1000×632 canonical PNG仍为QA初始文本、右侧QA行001、cursorIncluded=false；原生Run窗及结束后4.434s尾窗均无匹配日志，因此没有same helper/source PID、release、focusCleanup或退出证据，本轮为未触发新路线。证据 `/tmp/omniflow-directed-agent-e2e-20261016/shared-sender-mixed-findings.json`；父CUA从提交后至尾窗完成暂停，保留该未验收结果。

同一授权Session的新任务 `SHARED_SENDER_RETEST_20261016` / Run `65915bd0-1a7e-49b4-8ece-a62b8f7a5f67`，15:33:24.335～15:35:39.589 completed。实际七次input为click、shortcut、typeText、scroll两次、doubleClick和drag（六种操作，不含rightClick）；九次observe均inputReady=true，前两次仅五种pointer能力，第三次起七种能力均可用。七次公开回执均dispatched / committed / releaseState=confirmed，全部原生动作来自同一helper PID73684；没有独立记录CGEvent sourcePID，不将helper PID冒充该字段。首click为safe / windowNotificationOnly，其余alreadyFocused。

canonical PNG与公开AX确认全选[0,36]、精确两行Unicode输入、右侧QA行001→040→001及纵向值0→0.301006→0、双击bravo[16,5]、拖选alpha[10,5]。Run结束后75ms focusCleanup=released，settle=confirmed / settleReleased=true / tapJoined=true / firstUnsafe=none / unrestored=false；15:37:17精确PID采样确认73684不存在，未收退出码。证据前缀 `/tmp/omniflow-directed-agent-e2e-20261016/shared-sender-retest`，含findings、九张规范原图、有限原生日志、清理尾窗与process-exit-sample.json。父CUA运行及收尾期间保持暂停；没有要求用户停止正常工作。该轮通过限定AppKit混合输入及清理，未证明其他应用兼容或全过程零抢前台。

用户同时报告：当前台窗口覆盖目标时，Agent拖拽的光标移动会短暂出现、停止后消失。源码已定位计划移动与drag down均设置movement升层原因，102层允许越过普通遮挡窗，结束后降层，符合该可见现象；尚未独立捕获动态帧。本轮输入消费通过**不代表遮挡视觉通过**，该问题与Bézier几何、输入source修复分别核对，后续修复与验证另记。

## 后台单击的合成焦点保护（2026-10-16，首次实机未通过）

并行使用条件补充：用户在测试期间会正常使用电脑；AI操作若使窗口或浮层遮挡当前工作，用户会用快捷键切回、收起或折叠它们。这些是正常纠正操作，不能仅凭后续physical-input-active、前台变化或浮层消失就将失败归因于用户，须区分“操作触发升窗→用户切回”与用户先主动切换。用户还报告曾继续打字进入突然出现的路径框，并观察到Codex也有偶发抢前台；这属于用户报告，尚未绑定精确Run、应用或控制来源，不能据此改写既有原生日志或断言OmniFlow/Codex谁触发了某一次变化。实用验收以尽量后台操作、尊重用户切回、中断后配对释放并重新观察为准，偶发升窗单列兼容边界，不将永久零升窗作为本批硬指标；误输入仍保留为体验问题。结束时状态一致只证明收尾，不能排除期间曾升窗或键盘误路由。后续因果复测优先记录动作阶段、前台/键盘焦点变化及用户纠正的先后关系，不记录用户键入正文。

针对下节 WebStorm“派发成功但结构面板不打开”的稳定缺口，继续只读逆向同一 Codex Service 后新增三层保护：持久目标状态、持久防抢焦点和临时旧前台恢复。该阶段main的RunShare持有唯一原生输入会话，仅为generic普通单击接线；其他输入沿当时原路线，后续七操作统一见上节。协议2分别报告鼠标事件、焦点副作用和最终清理，只有可信终端加真实进程退出才允许交接；焦点恢复未知会阻断新观察 / 新 Run 中的后续输入，不自动重放。

静态 review 已修正取消时未恢复的合成前台被误认成用户接管、首发前过早注册保护、前台通知陈旧，以及持久 target / auxiliary / 键盘转发接收 PID 的启动身份校验。纯回归使用状态模型、伪 stdin/stdout 和普通 Mach port；不安装真实键鼠 tap、不发送输入或暂停屏幕更新。原生 input、tap 生命周期、indicator、identity、menu 五个无 GUI harness 已通过。

最终源码全量 `npm run lint`、`npm run build` 通过，arm64 / x86_64 universal helper 已重新编译；x86_64 中新合成焦点保持首发前拒绝，编译成功不授予其私有 ABI 支持。`npm test` 为508文件 / 6186项通过、3文件 / 7项沿用跳过。四个输入会话 / 平台 / runtime 专项文件共300项通过。日志分别为 `/tmp/omniflow-focus-full-lint-20261016.log`、`/tmp/omniflow-focus-build-20261016.log`、`/tmp/omniflow-focus-full-test-20261016.log`、`/tmp/omniflow-focus-session-tests-20261016.log`。

解锁后已通过开发版实际 Composer、Win / ID3、`gpt-6.1-sol / high` 发送 `DIRECTED_IDE_SAFEFOCUS_20261016`。Run `87dbe13b-7f7d-483a-9e5f-df8cc1160aa5` 为 windows1 / observe2 / input(click)1 / hidePointer1；原生诊断确认 `selectedChildren / depth0 / initial`，因此拒绝窄 Command 分支并实际进入 `focusRoute=safe`。click(15,153) 两个事件 dispatched / committed、release confirmed，焦点回执 retained；后置 AX / canonical PNG 仍为项目面板，没有打开结构。模型只读核对后停止，未发送恢复点击或换路线。后续观察的 raisedSurface 拒绝与原点击是否消费分别记录。

该 Run 结束后233ms出现原生 `focusCleanup=unconfirmed`，所以视觉 hidePointer 的 `closeConfirmed=true` 不能代替输入焦点清理成功。证据前缀 `/tmp/omniflow-directed-agent-e2e-20261016/directed-ide-safefocus` 保留精确 Run、回执、两张2048×1058图片及结束后有界清理日志。调用前后 frontmostChanged=false / pointerMoved=false 仅证明采样端点，不能宣称全过程持续无干扰。旧十次 Run 的失败记录保持不变。

进一步静态对照发现预构造事件应在实际发送前刷新 monotonic timestamp，且 Codex 高层选择敏感 click 会传入非 nil 目标窗口，不能将 nil-window 适配视为等价。后续修正和固定清理原因诊断仍需独立新 Run；新合成焦点暂限已证 arm64 普通应用及可确认辅助进程，不推定任意应用 / x86_64 / 发行包支持；未提交代码。

刷新实际发送时间戳、加入固定诊断并重建helper后，复用同一Vite仅重启一次开发Electron（确认唯一main），从真实Composer发出 `DIRECTED_IDE_TIMESTAMP_20261016`，Run `cb511cb1-a5e4-40ca-9777-0e2807d3ae95`。windows1 / observe2 / click1 / hidePointer1，**后置canonical PNG确实出现结构工具窗口，独立CUA AX也确认“结构 工具窗口 / 结构视图树”**。原生仍走safe，窗口属性诊断为activationPoint / windowID / frame可读、activationPointWithinWindow=false；未新增激活点鼠标事件，不能向原获准窗外猜点点击。

该click仍为unknown / commit_unknown、release confirmed；native `transientStage=raisedSurface`、eventCount=2 / releaseSent=true，尚不能从这两个字段区分完整click后的最终检查失败和down后中断再补唯一up。模型按要求只读核对后停止，没有恢复点击；结构面板暂保持打开。后观察inputReady=true、七项availableInputOperations可用。两次模型AX摘要均截断，未覆盖结构面板，不能把缺少该子树当成不存在；真实PNG与独立完整AX分别保留来源。

本次Run结束后11ms `focusCleanup=released`：firstUnsafe=none、settle=confirmed、tapJoined=true，CPS / NSWorkspace / 额外AX采样一致、unrestored=false。该有界清理结果通过，不推定整个过程中持续零干扰。证据前缀 `directed-ide-timestamp`，后图SHA256 `45710f7f9045ed686e677d1002e29628c46aa32719e49847c4e44bb9447fd846`。本轮全量lint / build通过、6186项测试通过，日志 `/tmp/omniflow-focus-timestamp-final-lint-20261016.log`、`/tmp/omniflow-focus-timestamp-full-test-20261016.log`、`/tmp/omniflow-focus-timestamp-build-20261016.log`。恢复关闭的新任务尚未提交时Mac再次锁屏，等待解锁；unknown阶段将补固定诊断，不放松门禁。

随后已补 `failurePhase / completedStepCount` 内部诊断并独立review通过；pure回归确认beforeStep / 1的down后失败加清理up，与completion / 2的完整click后失败，可产生完全相同的旧公开回执。所有guard、释放顺序和公开字段保持原样。最终源码再次全量lint / build通过，508文件 / 6186项测试通过、3文件 / 7项跳过；日志 `/tmp/omniflow-input-phase-final-lint-20261016.log`、`/tmp/omniflow-input-phase-full-test-20261016.log`、`/tmp/omniflow-input-phase-build-20261016.log`。原生helper已更新，新增阶段尚无真实Run证据；Mac锁屏期间未发送恢复关闭任务、未启动额外开发进程，结构面板仍待恢复。代码未提交。

再次解锁后，从真实Composer提交 `DIRECTED_IDE_RECOVERY_CLOSE_20261016`，Run `64f98f86-3369-4b1b-869a-0404703590d9`，只尝试恢复关闭结构面板。windows1 / observe2 / click1 / hidePointer1，public click为dispatched / committed、eventCount=2、release confirmed；主click helper正常完成，没有failurePhase失败日志。前后canonical PNG仍显示结构面板，独立CUA未见布局变化，**恢复未通过**。后观察inputReady=false；raisedSurface属于后续独立探测helper，不能混成主click失败。主helper在Run结束后17ms清理released、settle confirmed。证据前缀 `directed-ide-recovery-close`。

因此此前单次真实打开不能推定稳定兼容；接下来先对齐已证Codex窗口激活通知的windowNumber / flags，继续用新的内部Agent Run验收。当前AXActivationPoint虽然可读，却不在获准窗口内；只尝试绑定原窗口的通知，不向该点追加鼠标事件。该受限适配与完整Codex窗口激活序列分别记录，不放松原guard或把已派发写成已消费。

当前旧版本的明确隐藏控件对照 `DIRECTED_IDE_HIDE_CONTROL_20261016`，Run `f089fb6c-f00f-416d-97eb-598279c25bca`，只有windows1 / observe2 / hidePointer1，**没有发送输入**。模型因截图小横杠和截断AX均无法明确定位结构面板标题栏隐藏按钮而停止；两张canonical PNG完全相同，结构面板仍开。inputReady=true并不解决定位缺口；隐藏查询无匹配不等于控件不存在。没有主输入helper或匹配清理日志，hidePointer成功不应写成焦点清理成功。证据前缀`directed-ide-hide-control`。

随后受限`windowNotificationOnly`补丁已独立review通过：原窗口绑定精确且AXActivationPoint可读时，仅13/1通知携带真实窗口ID和0xc0000；缺可选属性回nil，原身份改变仍拒绝，不追加激活点鼠标事件。全量lint / build通过，508文件 / 6186项测试通过，3文件 / 7项跳过；日志`/tmp/omniflow-window-notify-{lint,tests,build}-20261016.log`。build重新编译universal helper，复用现有唯一开发Electron，未另起dev；新Run启动新的输入helper，生产效果另行核对。代码未提交。

真实Composer新Run `ec6e8600-b341-4fc2-9124-fb50c60a689a` / `DIRECTED_IDE_WINDOW_NOTIFY_20261016`为windows1 / observe2 / click1 / hidePointer1。主helper明确`focusRoute=safe / activationRoute=windowNotificationOnly`；click(15,153) dispatched / committed、2events、release confirmed，**canonical PNG与独立CUA AX均确认结构面板关闭、项目及运行面板保留**。后观察因用户键鼠活动停用输入，模型停止，没有继续打开或再关闭。主click无failurePhase失败或raisedSurface诊断；pointerMoved=true不能归因为Agent移动，也不能宣称全过程零干扰。

该Run结束后256ms仍`focusCleanup=unconfirmed`，firstUnsafe=settleDeadline、settle=focusMismatch、tapJoined=true、unrestored=false；NSWorkspace前台与CPS键盘焦点均非目标，但二者不一致，末次非原子AX诊断与CPS一致。当前main已阻断后续输入，不能拿视觉关闭成功或helper退出覆盖未知清理。证据前缀`directed-ide-window-notify`。下一步先核对持久helper的通知RunLoop与前台采样；尚不能把此结果归为稳定兼容或放宽清理门禁。

主RunLoop服务修复及AX等待后恢复前的刷新复核已独立review通过。单turn只在main线程锁外运行，原等待 / 取消 / 身份 / unsafe / 配对释放 / 严格cleanup条件保持；no-GUI真实CFRunLoopPerformBlock、预算、防重入和tap生命周期专项通过。最终全量lint / build通过，508文件 / 6186项测试通过、3文件 / 7项沿用跳过，日志`/tmp/omniflow-input-mainloop-final-{lint,tests,build}-20261016.log`。复用Vite watcher只重启一次Electron，确认唯一新main；旧未知清理记录保留，不改写为released。重启后重新登录并仅进入Win / ID3，独立新会话的真实界面与清理效果另验。代码未提交。

上述最终源码的真实Composer验收 `DIRECTED_IDE_MAINLOOP_20261016`，Run `43e3f71f-7017-4c8e-a833-1a6de6bb20fa`，Session `3fa0ec91-ada8-477f-98db-117e8e4a0aec`，Win / ID3、`gpt-6.1-sol / high`、完全访问。windows1 / observe3 / click2 / hidePointer1；三张canonical PNG确认**结构面板关→开→关，项目树高度及运行面板恢复**，收尾后独立完整CUA AX确认结构工具窗口已关闭。同一主helper PID62140复用；首click为safe / windowNotificationOnly、dispatched / committed、2events、release confirmed，末端采样frontmostChanged=false / pointerMoved=false。

第二click为alreadyFocused，在down后、正常up前触发raisedSurface：`failurePhase=beforeStep / completedStepCount=1 / eventCount=2 / releaseSent=true`。其中第二事件是原窗口的唯一清理up，不能按完整正常click结算；公开unknown / commit_unknown保持，模型只读复核后停止。后图确实关闭结构，但末次observe为inputReady=false、提示目标应用正在前台使用；本轮没有physical-input-active或用户键鼠notice的肯定证据，无法确定谁或何种机制激活目标，也不能从首click的端点采样推定第二click或整个过程无干扰。**视觉往返及清理通过，两次公开回执均正常与持续后台无干扰尚未通过**。

Run于14:52:07.017结束，主helper在26ms后`focusCleanup=released`，firstUnsafe=none / unsafeCount=0 / settle=confirmed / settleReleased=true / tapJoined=true / unrestored=false，前台、CPS及末次AX采样一致；另行只读进程核对确认PID62140已退出。取证覆盖结束后约5s，期间父验收工具暂停CUA调用，清理取完后才独立核对GUI。这与旧轮同时改变了主RunLoop及外部观察交错条件，不能将改善单独归因于某项修复。证据根`/tmp/omniflow-directed-agent-e2e-20261016/`，前缀`directed-ide-mainloop`，包含findings.json、native-fixed-diagnostics.log、native-cleanup-tail.log及三张原图；旧Run均保持原结论，不放宽raisedSurface、清理或未知结果禁止重放门禁。

## 定向 Unicode、滚轮与复杂 IDE 输入复验（2026-10-16）

2026-10-16，开发版 OmniFlow 的 Win 资料库（ID 3），测试 Session `fc580e88-8c2e-40c4-ba34-c1ef96c41a1b`，通过实际 Composer 发送任务，模型 `gpt-6.1-sol / high`、完全访问。本轮目前有 **10 个**已完成并存档的独立 Run；Run 为 completed 只表示调度结束，不代替每项任务的验收结果。

| Run / 标记 | 实际工具次数 | 结果与限制 |
| --- | --- | --- |
| `d82080d1-12ac-4f4b-82ac-e4dd8297b625` / `DIRECTED_TEXT_E2E_20261016` | windows 1、observe 3、input(click) 1；共 5 | 首次 both 可用七操作，click 在执行前被拒，公开错误为“当前窗口未确认可接受后台定向输入”；重新观察明确显示用户键鼠活动、inputReady=false。失败回执没有 dispatchState / commit / release / operationId，原生派发日志为空，不能记为已发送。正文保持空白；保留该失败。 |
| `80062959-4997-403c-9363-a698824aefe9` / `DIRECTED_TEXT_RETEST_20261016` | windows 1、observe 3、input(typeText) 1；共 5 | **通过限定 Unicode 文字输入**。CGEventPostToPid、eventCount=6、releaseState=confirmed、dispatched / committed；后置 AX / PNG 与独立 CUA 核对精确三行，涵盖中文、🌟、组合字符 é、ZWJ emoji 👩‍💻、换行及✅。没有先发多余 click。 |
| `b41f97bd-208c-4f3e-be19-b062f5537128` / `DIRECTED_SCROLL_E2E_20261016` | windows 1、observe 4、input(scroll) 2、hidePointer 1；共 8 | **通过限定定向滚轮往返**。同点 deltaY=-480 / +480，两次各 eventCount=1、releaseState=confirmed、dispatched / committed。PNG 首行 Row001→Row109→Row001，纵向 AXValue 0→0.7188139059→0；独立 CUA 最终确认 Row001～Row030 和 AXValue=0。480 是发送的滚轮量，不能宣称页面实际仅移动 480 像素。 |
| `b334bf8f-f631-4a1f-be52-7c1177ddd565` / `DIRECTED_IDE_E2E_20261016` | windows 1、observe 2；共 3 | **未通过操作验收，未派发输入**。精确 WebStorm 目标两次 inputReady=false；公开提示唯一映射 focused_element_mismatch。原生输入日志为空。106 个候选与截断 AX 摘要不能证明不存在弹窗，也不能代替可用鼠标能力；未打开结构面板。 |
| `5d1f6644-13e8-4a79-8b7f-3c98a849d190` / `DIRECTED_IDE_RETEST_20261016` | windows 1、observe 2、input(click) 1、hidePointer 1；共 5 | generic 焦点修正后 inputReady=true，鼠标五操作可用。模型在 2048×1058 规范图选点 (15,153)，click eventCount=2、releaseState=confirmed、dispatched / committed。但后置 AX / PNG 仍为项目面板，没有结构工具窗口，**只证明派发，尚未证明 Java 控件消费**；模型核对后停止，未重复点击。 |
| `f5f6f129-b784-4aa1-9f28-12eb988973db` / `DIRECTED_IDE_SUBTYPE_20261016` | windows 1、observe 2、input(click) 1、hidePointer 1；共 5 | subtype / button 参数修正后，前后五种鼠标操作均可用；同点 click 的 native 固定日志为 transient_ui_active、eventCount=2、posted=true、releaseSent=true。公共回执为 unknown / commit_unknown、releaseState=confirmed、retryAllowed=false；公共回执没有 eventCount，不把日志字段伪装成公共字段。后置 AX / PNG 仍未显示结构工具窗口，模型没有重放。**尚未通过 IDE 消费验收**，保留新失败。 |
| `8a583325-59dd-406c-b8dc-e5c9e101bf85` / `DIRECTED_IDE_SOURCE_20261016` | windows 1、observe 2、input(click) 1、hidePointer 1；共 5 | generic 鼠标 source0 复测：两次观察五鼠标操作可用；click(15,153) eventCount=2、releaseState=confirmed、dispatched / committed。原生固定日志无 transientStage 拒绝，前后 AX / PNG 仍为项目面板，未显示结构工具窗口。**只证明派发成功，IDE 控件消费仍未通过**。 |

后续两次独立 IDE Run 均保留失败：`e2200e9e-a6d7-40c7-9b4d-7e5842a7a609` / `DIRECTED_IDE_COMMAND_20261016` 与 `def1e46e-b8dc-4729-8cc8-252e50593fa3` / `DIRECTED_IDE_POLICY_DIAG_20261016` 都是 windows1 / observe2 / click1 / hidePointer1、click2事件 dispatched / committed、release confirmed，后置AX与PNG没有结构面板。第一轮分类 rejectedSemantic；第二轮固定细分为 leafPress(depth0,initial)，证明 Command 分支没有启用，不能记成 Command-click 已发送或失败。第二轮后观察另见 raisedSurface 拒绝，仍不据此认定原点击消费。两批图片均2048×1058、cursorIncluded=false/true，存档前缀分别 directed-ide-command / directed-ide-policy-diag。

第十次独立 Run `4792ba4e-a103-4798-a8f5-b988255e8f32` / `DIRECTED_IDE_NO_AXPRESS_20261016` 去掉错误的 AXPress 前提后复测，仍为 windows1 / observe2 / click1 / hidePointer1。固定诊断明确为 `selectedChildren / depth0 / initial`，没有进入 Command 分支；plain click 的两个事件 dispatched / committed、release confirmed，后置 AX / PNG 仍无结构面板。随后观察另见 raisedSurface 拒绝。该结果支持继续补有保护的 synthetic focus，不支持忽略选择能力或把 Command-click 记为已发送。证据前缀 `directed-ide-no-axpress`；两图2048×1058、cursorIncluded=false/true。

文字输入的 `input_json / prepared_action_json / result_json` 仅保留 textLength=38、textBytes=60，没有原始 text 字段；合成正文在用户测试任务、后置 AX 与截图中可见，属于正常观察，不把“输入审计不存正文”误写成“会话完全不含正文”。本轮不读取或输出模型隐藏推理。

所有规范 PNG 均从真实 ToolRun 的 imageId 解析，经该测试 Session 的附件绑定核验后导出，模型、历史预览及验收保存的是同一张图；没有二次绘制光标。尺寸、SHA256、附件 ID 和完整文件名分别记录在以下证据清单：

| 图片清单 | PNG 数量 / 尺寸 | cursorIncluded（按观察顺序） |
| --- | --- | --- |
| `directed-text-images.json` | 2 / 673×439 | false、false |
| `directed-text-retest-images.json` | 2 / 673×439 | false、false |
| `directed-scroll-images.json` | 3 / 673×439 | false、true、true |
| `directed-ide-images.json` | 1 / 2048×1058 | false |
| `directed-ide-retest-images.json` | 2 / 2048×1058 | false、true |
| `directed-ide-subtype-images.json` | 2 / 2048×1058 | false、true |
| `directed-ide-source-images.json` | 2 / 2048×1058 | false、true |
| `directed-ide-command-images.json` | 2 / 2048×1058 | false、true |
| `directed-ide-policy-diag-images.json` | 2 / 2048×1058 | false、true |
| `directed-ide-no-axpress-images.json` | 2 / 2048×1058 | false、true |

定向滚动中间规范图 `directed-scroll-observe-5-d25ebd10-2847-41d7-b611-8edd7d8b5792.png` 可见 Row109 起始和正文内原生紫色光标；IDE 后图 `directed-ide-retest-observe-4-e3d2cbee-1224-4436-809e-818c71263438.png` 可见结构图标附近光标，但面板未打开。cursorIncluded=false 的文字截图不能提供光标展示通过证据。

各 Run 的 `*-native-fixed-diagnostics.log` 只保留固定格式操作与状态。成功文字、滚动、IDE click 的派发日志均为 targetFrontmostAfter=false、frontmostChanged=false、pointerMoved=false；这只证明调用前后采样端点未改变前台应用和系统指针，**不证明整个过程中持续无干扰或其他应用均兼容**。独立 CUA 观察单独记录在 `comparison-manual-receipts.json`，不冒充 OmniFlow 原生工具结果。

WebStorm 的 mouseEventSubtype 修正后新 Run 仍未通过消费验收；其 transient_ui_active 的具体原生子阶段尚未定位。source0 复测虽然未再触发瞬态拒绝，仍未证明控件消费。前述拒绝、已派发未消费、unknown 结果分别保留，不以未来复测覆盖失败。

## 内部 Agent 非浏览器端到端复验（2026-10-16）

本轮通过开发版 OmniFlow 的输入框粘贴任务并点击发送，使用 `win`（libraryId=3）、`gpt-6.1-sol / high`、完全访问与真实 Tool / Broker / Provider / 会话附件链。复用已有开发实例，没有运行安装版或额外启动 Electron；浏览器排除。目标仅为合成临时 Finder 目录、TextEdit 测试文件及 IDE 可逆面板，不操作业务资料库内容。以下 completed 是 Run 终态，各动作是否成功分别列出。

| 样本 / Run | 实际结果 | 边界 |
| --- | --- | --- |
| Finder 初始 `83b253da-f9da-4d5e-86cb-b99382f966d9` | windows×2、observe×4；摘要含“群组” AXMenuButton 及 AXShowMenu / AXPress，但没有可操作 ID，没有发送写动作 | 稳定能力转换缺口，未打开菜单；首次窗口过滤无结果后模型按精确标题找到目标。不是应用无法接收点击 |
| TextEdit 输入 `a63be0be-7e67-417c-9243-2d44e61c54cb` | windows×1、observe×5、setText×2；替换中文 / emoji 两行后追加第三行，两次 dispatched / committed，AX、PNG 及独立 CUA 确认三行一致 | 未保存 / 关闭；本轮图 cursorIncluded=false，不作为光标显示通过证据 |
| TextEdit 初始滚动 `66bfb369-2691-40b7-9059-97dfd157e88d` | 写入100行后选通用 AXScrollArea 的 down/page，返回 unknown / commit_unknown；后观察图与前图 SHA 相同、仍为 Line001。模型只读核对后停止滚动，成功清空 | 原生错误 -25205，未重放或改路；同观察另有 native-scroll-button 页按钮，初次选择指引随后补充。此原失败保留，不因独立新任务通过而改写 |
| WebStorm `1a49ea71-2455-4cf0-bcd6-c2d78596591e` | windows×1、observe×3；精确窗口有106候选，筛“结构”仍无该按钮 ID，截图成功，未发送点击 / 输入 | 扫描 partial；摘要仅见“项目结构树”，不能称已看到结构按钮但漏转。inputReady=false / unsupported_receiver 是当前实现限制，不是 OS 不支持 |
| Finder 修后 `dd0bca16-1042-49db-a76b-b27282d9e592` | 56.755秒；windows×1、observe×4、menu×2，群组 open 与菜单 cancel 均 dispatched / committed，无 unknown / 重试。两张规范 PNG 确认菜单展开→关闭、三个合成文件保留；独立 CUA 同样确认关闭 | 菜单图 cursorIncluded=true；普通窗图正确排除旧菜单光标、cursorIncluded=false。只证明该工具栏菜单闭环，扫描仍可 partial |
| TextEdit 独立复测 `051430ff-127e-4af6-99a0-074c23147c33` | 75.445秒；windows×1、observe×6、setText×2、scroll×2，11工具全部 completed。模型首次选择明确的 native-scroll-button，下翻 / 上翻均 dispatched / committed，五张规范 PNG 确认空白→Line001→Line030→Line001→空白；AX纵向值0→0.4082969432→0 | 无 unknown / 重放 / 替代路线。最终空白 PNG 与最初空白 SHA相同；所有图 cursorIncluded=false，不计 TextEdit 光标显示验收 |

Finder 根因是严格 action 数组转换会因自定义描述丢掉标准动作。修复只保留精确10个已消费的回调，不执行自定义描述；维持32项 / 总2048字节、类型与期限限制，污染名称不归一化，真实能力移除使菜单指纹失效。两处原生协议回归覆盖混合描述、污染名称、总量 / 类型 / 期限和指纹变化；不是扩大定向 receiver 白名单。

Codex CUA 在同一 Finder“群组”控件完成打开 / 取消，在同一 WebStorm“结构”按钮打开面板后点“隐藏”恢复布局，均由新 AX 确认；没有改代码或运行 / 停止程序。这是独立对照，不计入 OmniFlow ToolRun。静态对照还确认 Codex 有定向坐标事件、Unicode 键盘文本、delta 滚轮和框架 AX 启用路线；OmniFlow 仍只对已验收 TextEdit profile 提供定向四动作，普通单击 / 文本 / 滚动依赖 AX。具体证据及未知分支见[研究文档](agent-computer-cursor-codex-research.md#11-非浏览器复杂控件与输入路线对照2026-10-16)。

本机证据 `/tmp/omniflow-agent-e2e-receipts-20261016/` 保存精确测试 Run 的只读数据库快照、安全回执摘要、原始 PNG 与有限原生计数日志；`comparison-manual-receipts.json` 单列 Codex CUA 来源。历史失败没有覆盖。临时文件可能被系统清理，持久 Run / 附件仍以原会话记录追查。

TextEdit 复测四次写入的固定原生日志均 axError=0，目标前后均在后台、frontmostChanged=false / pointerMoved=false，仅证明采样端点。独立 CUA 确认最终空白，随后关闭本轮 TextEdit 与 Finder 测试窗，临时文件保留；IDE布局保持初始状态。TextEdit 关闭后自动打开的文件面板经 CUA Escape 收起，未计为 OmniFlow 能力。没有扩大权限、receiver 名单或旧 unknown 的重试规则，也未提交代码。

本轮 `npm run lint`、`npm test`、`npm run build` 与 `git diff --check` 全部通过；全量506文件 / 6064项通过、3文件 / 7项沿用跳过，universal helper已重新编译。全量日志 `/tmp/omniflow-full-test-20261016.log`、构建日志 `/tmp/omniflow-build-20261016.log`。仅本机macOS开发版验收，不推定发行包、其他系统版本、复杂IDE编辑 / 通用滚轮或跨窗拖放可用。

## 非浏览器软件兼容性抽测（2026-10-15）

本轮通过 `tools/computer-use/software-compatibility-smoke.cjs` 直接调用生产 platform adapter，使用已有 macOS 权限，未启动安装版或业务开发客户端、未进入资料库。它是实际应用与生产原生接口的集成测试，不是模型 / Tool Broker / 内置 Agent UI 端到端验收。浏览器明确排除；文本、图片和访达目录均为临时合成样本。

### 首轮基线（保留历史）

下表记录修复前的实际结果；窗口身份和菜单观察的当前状态见后续复测，不用新结果改写旧失败。

| 软件 | 实际结果 | 边界 / 问题 |
| --- | --- | --- |
| 文本编辑 | 中文与 emoji 替换、追加、清空均从原图和 AX 确认；160 行文本下翻到约 022～045，再回初始可见页 | 上翻后的即时 AX offset 略非零，未宣称精确恢复；上翻期间原生指示器因 `foreground_changed` 退出，输入仍成功；该滚动批次 `actionsPassed=true`、总 `status=failed` |
| 预览 | 临时 PNG 放大、缩小真实生效；工具栏上的小原生光标进入图片 | 缩回接近初始构图，非像素级还原；“显示”菜单已打开，但专用菜单观察遗漏，截图没有弹出菜单 |
| 计算器 | 后台打开历史边栏、关闭恢复；独立 CUA 确认状态，计算结果仍为 216 | 展开 / 收起改变窗口尺寸；测试器持有旧 bounds、读到动画中间态，或超过 2 秒稳定读取预算时，动作后的观察失败；这些报告保留 failed，不能计完整 smoke 通过；最后一次展开后由独立 CUA 恢复收起，不混算生产写入 |
| 活动监视器 | 内存→CPU→内存，截图确认列和统计图真实改变；光标在对应控件上 | 未操作停止、采样、进程诊断或用户数据 |
| 访达 | 临时目录 AX 和单窗截图可用；普通 AX 已实际完成图标→列表，后观察确认列表视图 | 专用菜单观察为 `menus=[] / truncated=true`，不等于菜单关闭；普通 AX 还可能以两条路径暴露同一选项；显式路径解决测试器选择后，恢复图标项位于原窗上沿之外，没有普通点击候选，往返未通过 |
| WebStorm | 精确目标窗口截图成功，独立 CUA 可读到真实控件 | 同 PID 两个普通窗口 bounds 相同，当前 `ambiguousCGWindow` 在扫描前拒绝；candidate=0，菜单启动 `target_changed`，本轮未发送 IDE 操作 |

六张基础截图均逐张实看，只含各自目标窗口，无整屏混入、黑图或空白。文字与分类 / 缩放结果图也独立核对；预览正文自带的旧绿色箭头属于合成图片，不能当成本轮指示器证据。新光标证据来自工具栏或正文上的真实小窗像素和 `cursorIncluded` 回执。

首轮 WebStorm 原生日志为 nodes=0 / axWindowMatched=false / firstAXError=0，明确不是树深度或 getter 错误；当时尚未核对 AXWindow↔CGWindowID 对应方式。访达和预览的真实菜单存在于原窗口树，但当时专用扫描的严格祖先 / fingerprint 入口遗漏菜单，具体拒绝属性尚未确认。TextEdit 指示器退出只证明 placement 期间前台 PID 读值变化，不能区分用户切换和系统暂态。这些诊断和失败均保留，后续修复依据见下节。

原生动作日志中的已核对 AXPress / 文本 / 翻页均 axError=0、目标前后后台、frontmostChanged=false；部分 pointerMoved=true 发生在用户继续使用电脑期间，不能归因于 Agent 或据此承诺持续零干扰。所有已运行批次均单 Electron、45 秒 / 12 进程上限，监督组及指示器 / 菜单 helper 真实关闭。helper 关闭不代表目标菜单已关闭，不完整菜单观察也不能证明关闭。

首轮本机证据入口 `/tmp/omniflow-software-batch-20261015/`，含六应用只读回执、动作批次回执、显式动作计划和原生日志；真实产物位于系统临时目录的 `omniflow-software-compatibility-*`。该阶段只新增测试器和验证记录，未修改生产实现、未提交；启动器 13 项及只读 / 计划无 GUI 检查、脚本语法和定向 ESLint 已通过。当时沿用上轮菜单光标门禁，没有重新计为新构建。

### 身份、光标恢复与菜单根修复后的复测

先对照同一 Codex Service 的原生窗口 ID getter、应用 active / 菜单层级原因和独立菜单通知根，再修改生产实现：AX 根以精确 PID / CGWindowID 关联；光标前台变化时在原 placement 期限内暂隐重验；同应用当前 `AXMenuOpened` 引用可补充与前向树父关系不一致的 popup 根，仍保留菜单祖先指纹、代数和动作前复验。具体静态证据、推断与未知见[研究文档](agent-computer-cursor-codex-research.md#六应用抽测后的针对性对照2026-10-15)。

| 软件 | 最新已确认范围 | 仍保留的限制 |
| --- | --- | --- |
| 文本编辑 | 首轮中文 / emoji 编辑和上下翻页结果继续有效 | 尚无本轮前台变化恢复策略的 TextEdit 实机复测，不把旧 `foreground_changed` 批次改为通过 |
| 预览 | `/tmp/omniflow-preview-persistent-capture-final.json` 的展开 / 取消均已派发；三张动作前后截图均成功且含原生光标，无 captureError；取消后的原图及独立 CUA 完整 AX 均确认真实 toolbar popup 已关闭 | 测试器只得到 partial 的 menuCount=0，`menuClosureProven=false`，整体仍 failed；独立关闭证据不改写该自动断言。正文自带的旧菜单属于合成 PNG 内容，不能误认作仍打开的 popup |
| 计算器 | 首轮后台历史边栏开关与结果 216 不变继续有效 | 旧几何 / 动画稳定性失败未由本轮覆盖，不能计完整 smoke 通过 |
| 活动监视器 | `/tmp/omniflow-activity-restore-fixed.json` 恢复“内存”通过，`actionsPassed=true`，截图含原生光标；此前 CPU / 内存列与统计图变化继续有效 | 未操作进程停止、采样或诊断 |
| 访达 | `/tmp/omniflow-finder-persistent-capture-final.json` 与 `/tmp/omniflow-finder-pointer-persistent-final.json` 均 passed / actionsPassed=true：列表→图标→列表四步及四张后观察截图全部成功；带光标批次四张动作前图均显示图案，两个展开菜单截图含原生光标；最终原图确认列表视图且真实菜单关闭 | 两次选择后的普通截图不复用菜单 surface 图案，cursorIncluded=false 是正确结果；专项菜单观察仍 partial，回执保留 menuMayRemainOpen=true，关闭结论来自原图独立核对而非空列表 |
| WebStorm | `/tmp/omniflow-webstorm-fixed-read.json` passed：同尺寸重叠窗口精确绑定、108 个 AX 候选及单窗口 PNG 均可用，菜单来源发现成功 | AX / 菜单扫描仍 partial；`inputReadiness.ready=false / unsupported_receiver`，未执行 IDE 写入；未展开菜单时 menuCount=0 本身不算失败 |

修复前 `/tmp/omniflow-finder-menu-ax-roundtrip-final.json` 的语义往返通过但两次后截图失败；`/tmp/omniflow-preview-menu-final.json` 的展开截图成功、取消后截图失败，原 failed 均保留。访达无光标隔离诊断 `/tmp/omniflow-finder-capture-error-diagnostic.json` 在活跃 menu helper 已完成菜单 SCK 截图后，两次普通单窗捕获均为原生 `window_capture_timeout`，因此不是仅由光标像素或 renderer 重绘引起。测试器临时关闭菜单 lease 再拍的 `/tmp/omniflow-finder-close-helper-diagnostic2.json` 四步动作及四张截图全部 passed；它只缩小了故障范围，不是生产修复通过，也不证明目标菜单已关闭。仅加 `autoreleasepool` 的 `/tmp/omniflow-finder-pool-regression.json` 仍在相同两步失败，不能认定根因是 Objective-C 临时对象未释放。

当前已接入由同一活跃 menu lease 执行普通 `captureWindow` 的路线，以接近 Codex 同一 Service 执行 Skyshot 的结构。普通捕获只允许原获准窗口与完整位于原窗内的可信光标，不沿用菜单 union 或菜单图案扩边。上述访达无光标 `TOgGTG/` 与带光标 `WkdyOu/` 批次、预览 `6fe3Fx/` 批次已实机证明同一 Run / 同窗的菜单→普通截图闭环；预览自动关闭断言仍 failed，与截图成功分开记录。没有据此认定底层超时根因或将 `autoreleasepool` 记为修复。父关系不一致且没有当前新菜单通知的已打开菜单仍不支持；partial 空列表、helper 关闭或测试器 status=passed 均不单独证明目标菜单关闭；跨 Run 并发活跃 SCK 尚未验收。

同源码菜单夹具 `/tmp/omniflow-menu-followup-chain-verified.json` 曾在一级菜单返回 `target_changed`，保留 failed。随后 `/tmp/omniflow-menu-chain-error-diagnostic.json` 三级真实动作、光标与截图均 passed，最终 selectionCount=3 / menuVisible=false，接收器记录后台且非 key / main；pointer、menu、receiver 及监督组真实退出。尚未证明前次失败由光标层级或通知竞态导致，也未排除间歇失败，不因重跑成功改写旧失败。

新路线的 `/tmp/omniflow-menu-chain-persistent-capture-final.json`（`SV66QG/`）全部 passed：三级菜单动作 / 光标 / 菜单截图、实际取消与关闭均成功，新增 `postMenuScreenshotsPassed=true` 确认四次关闭后仍可用同 lease 截取普通原窗。独立原图确认三级动作计数 3 和真实关闭，接收器 frontmost / wasFrontmost / wasKeyOrMain 均 false；所有 cleanup 为 true。以上属于独立夹具及真实软件 adapter 集成证据，不替代内部 Agent E2E 或任意软件持续零干扰。

截图路线改动前全量 gate 为506 文件 / 6048 项通过、3 文件 / 7 项沿用跳过，三命令均 exit0；旧日志 `/tmp/omniflow-menu-followup-lint-final.log`、`/tmp/omniflow-menu-followup-test-capture-final.log`、`/tmp/omniflow-menu-followup-build-final.log` 保留。新路线后的 `npm run lint` / `npm test` / `npm run build` 均 exit0：506 文件 / 6064 项通过、3 文件 / 7 项沿用跳过，universal helper prepare 同样 exit0；日志 `/tmp/omniflow-persistent-capture-{lint,test,build}.log`。CJS 夹具按既有 CommonJS 规则的定向 lint 通过；最终精确进程检查没有 click helper、原生菜单夹具、监督器或 watchdog 残留。本轮未提交、未启动业务开发客户端，也没有新增内部 Agent / 模型 / Broker / UI 端到端证据。

## Agent 原生多级菜单（2026-10-15）

- 先核对 Codex Service 的应用级 menuOpened 通知、独立 AX 根、AXPick / AXPress 和菜单 CG 层级，再接入 `computer.observe(scope=menu)` / `computer.menu`。实机发现 NSMenu 的 parent 回到原窗但不在原窗 AXChildren；新增当前通知引用支持该首条关联，其余父子链、进程身份、祖先指纹及代数仍复验。逆向证据与差异见[研究文档](agent-computer-cursor-codex-research.md)，执行契约见[电脑操作](agent-computer-use.md#应用菜单与多级菜单2026-10-15)。
- 独立 AppKit 夹具经仓库安全监督器运行，只启动1个 Electron，峰值5个进程（上限12）、总期限45秒。最新 `omniflow-menu-chain-HiKC6d/` 实测一级、二级、三级动作分别使计数到1/2/3；禁用项拒绝、关闭子菜单不暴露叶子、每次旧ID复用拒绝、真实 AXCancel 关闭均通过。接收器记录 wasFrontmost=false / wasKeyOrMain=false；这是采样证据，不是连续系统级零干扰证明。helper、接收器和监督组真实退出均确认。
- 三张原生截图通过，范围分别820×442、903×442、1008×442；后两张实际包含伸出主窗的菜单。已查看一级及三级原图，菜单项和AX一致，主窗外未扩成整屏采集。上一轮 `omniflow-menu-chain-7U37kc/` 的菜单全部位于主窗内，同样通过。产物目录均位于本机临时目录，完整日志入口 `/tmp/omniflow-menu-chain-20261015/chain-{notified,outside}.log`。测试使用临时自有窗口，无账号、资料库或用户文件读写。
- 最终 `npm run lint` / `npm test` / `npm run build` 全部exit0：505文件 / 6015项通过，3文件 / 7项沿用跳过；包含universal Swift helper、TypeScript和Vite。日志为同目录 `lint-final.log` / `test-complete.log` / `build-final.log`。新增工具说明曾导致32K首轮预算超限，已合并重复说明并加入至少1024任务token余量回归，未放宽模型预算。独立review发现的普通窗surface混入、capture祖先复验、启动失败关闭等待和夹具终态焦点漏报均已修复；临时原生诊断已移除。
- 续做菜单光标前补查同一 Codex 二进制：`positionElement` 使用 `systemSelection.applicationWindow.id` 关联光标，菜单通知单独维持overlay原因；没有证据支持“每级菜单必重绑窗口”。本轮 `resolvePointer` 根据最近真实AXMenu签发私有热点与surface，原窗口关联保留，动画后AX动作独立复验。菜单关闭代数、精确CG身份和成对菜单生命周期监听共同决定视觉有效性；监听不全只拒绝菜单图案，普通窗行为保留。原生32pt菜单允许35/36pt图案有限外伸；模型与renderer未获得新surface参数。
- 最新 `menu-chain-smoke.cjs --pointer` 实机 exit0，产物 `omniflow-menu-chain-gnagCz/` 位于本机临时目录，入口 `/tmp/omniflow-menu-pointer-20261015/pointer-smoke-final.log`。一级→二级→三级→取消全过程复用同一个helper PID/启动身份/windowId；实际覆盖主窗外目标和32pt三级菜单。7张菜单原生PNG均含箭头，已查看三级 `pointer-9.png`，图像为2016×884（1008×442pt），没有renderer补画。关闭一级/三级菜单后snapshot不可用，后续主窗动作复用原面板恢复；选择计数1→2→3、禁用/旧ID拒绝和实际cancel关闭均通过。接收器wasFrontmost=false、wasKeyOrMain=false，只作为本次采样；没有连续系统级零干扰保证。启动1个Electron、峰值6/12进程、期限45秒、接收器约8.2秒结束，pointer/menu/receiver和监督进程组实际退出全部确认。
- 最后代码的 `npm run lint` / `npm test` / `npm run build` 全部exit0：505文件/6047项通过、3文件/7项既有跳过；包含universal Swift helper、TypeScript和Vite，日志 `/tmp/omniflow-menu-pointer-20261015/{lint,test,build}-final.log`。独立监督器13项无GUI测试通过，脚本按Node/CJS环境定向lint通过。交叉review发现的“缺MenuClosed监听仍接受菜单计划”已修复并复核；首次完整门禁及首次实机通过保留，不替代修复后的最终结果。
- **后续验收**：本轮未提交。尚未重跑真实内置Agent菜单端到端；当前开发版未运行，标准开发入口默认显示/可能获得焦点，未为了补测置前用户应用。其他第三方App、菜单栏、层24、跨进程hosted菜单、多屏与helper创建前已打开且不可枚举的菜单仍未覆盖；夹具结果不能替代这些范围。菜单跨surface动态路线已有原生连续几何/层序测试和同实例实际update，尚未单独录制菜单动画逐帧像素；最外沿图案扩crop有几何与协议测试，本夹具外伸仍在主窗/菜单总crop内。下一步可在已运行开发版的Win/library3中用限定Finder菜单open→观察→cancel任务验证真实模型/Broker链，不选择业务菜单命令。

## GUI 诊断启动器事故与恢复（2026-10-15）

- 光标补测过程中，仓库外临时 `probe-hide.cjs` 误用绝对 `node_modules/electron` 路径加载 npm launcher 包，并用返回值是否为字符串判断运行态。该包在 Electron main 中也返回可执行路径，导致每个实例再次 spawn 同一脚本；没有入口代数检查和独立总时限。用户报告启动了数百个 OmniFlow / Electron 实例，需关机清理。这是本轮 Agent 编写测试脚本的错误，不把它记录为功能验收成功。
- 事故后停止本轮全部 GUI 测试和诊断。只读进程检查未发现该批 Electron / probe / 临时夹具残留；已有 Go 后端未作处理。`probe-hide.cjs`、同批 `driver.cjs` 和 `partial-only.cjs` 已替换为不加载 Electron、不导入 child_process、直接失败的禁用占位脚本；原始源码仅以 `.disabled-source.txt` 留档，未再次运行原脚本。禁用后的 probe 用普通 Node 验证直接退出1，没有创建 Electron。
- 证据位于 `/tmp/omniflow-cursor-layer-upgrade-20261015/launcher-incident-20261015/manifest.json`，记录原脚本 SHA256 与禁用状态；同批目录保留实际失败与成功报告。原始测试记录不能覆盖本次事故；后续恢复前必须先完成启动器的无 GUI 生命周期验证，并采用有代数限制、单实例限制和独立期限的统一入口，禁止临时另写自递归 launcher。
- 事故后暂停期间只做源码与无 GUI 检查；随后按用户“定位原因、加限制后继续”的指示，完成下述启动保护并恢复独立视觉夹具。没有启动业务开发客户端或重新执行内置 Agent Run。改动仍未提交，原失败记录保留。



## Agent 小窗连续移动、窗口跟随与受监督验收（2026-10-15）

本节是当日旧层级策略的历史验收。移动临时升102及其相关采样/提前降层策略，已由本页2026-10-16“普通光标随目标遮挡”修正；这些历史帧不证明新策略动态遮挡通过。

- 原生 panel 保持35/36pt并逐帧移动；原窗口平移保留局部热点，缩放越界暂隐、新合法计划恢复；稳定身份与精确输入观察分离，syncTarget仅在新观察及native ACK后更新捕获绑定。普通层相对原目标排序；应用活跃/菜单与移动独立决定临时102层。暂缺 `kCGWindowIsOnscreen` 按SDK解释为未显示，整条目标记录缺失只允许固定250ms隐藏重查；输入、心跳、路线及快照期限不续期。当前契约见[电脑操作](agent-computer-use.md#鼠标意图指示器2026-10-12)。
- `safe-fixture-launcher.mjs` 统一Node入口、全局独占锁和独立Node watchdog，单次启动Electron；拒绝递归marker、shell、detached子组、Electron/node再启动和app.relaunch，仅允许显式原生helper。默认30秒/12进程，硬上限60秒/16进程；父进程消失、超时或超量时验证组身份后TERM→KILL，确认组已消失才移除锁，未知不自动接管。13项独立无GUI测试通过，包含真实Node组成功/超时/超量/父进程SIGKILL；运行命令 `npx vitest run --config tools/computer-use/safe-fixture-vitest.config.mjs`，不与默认全量数量混算。独立审查通过后才恢复实机；此守卫针对已审可信夹具，不是任意JavaScript沙箱。
- 顺序执行监督sanity（不创建窗口）、12轮hide/show、完整视觉及仓库截图smoke。所有运行都只启动1个Electron主进程，观测同组峰值分别2/6/8/7，均实际清理且锁释放；每个visual run限制45秒/12进程。日志位于 `/tmp/omniflow-cursor-layer-upgrade-20261015/supervised-{sanity,hide,full,capture-smoke}.log`。仓库 `cursor-capture-smoke.cjs` 已拆出Electron-only `cursor-capture-fixture.cjs`，也统一走监督器；错误入口与继承marker以普通Node验证直接拒绝，无Electron启动。
- 完整视觉产物 `supervised-full-vFndpo/`：同一panel平移、缩放越界隐藏/新计划恢复、hide/show、覆盖状态、真实关闭全部通过。500个10ms层序样本中，467个idle样本均为cover→panel→target，移动阶段25个layer102样本；前台PID未变成fixture/helper，无focus，target/cover输入计数均0。正常hide到真实close约508.6ms，结束确认native进程、目标和覆盖窗全部消失。
- 实际SCK录制284帧，short/same/long/return动作区间分别13/4/34/34个样本，均无空光标帧；同点唯一质心1个，长距/返回离首尾弦最大70.41/83.46px，确认真实弧线。调用到ACK墙钟256.0/70.6/584.8/666.1ms，包含IPC与终态复验，不作为纯动画时长。`motion-analysis.json`保留全部像素分析，`actual-cursor-motion.gif`来自同批真实帧裁剪；resize恢复PNG已查看，箭头与柔光清晰无标签。
- 五张阶段截图全部为 `included-windows` 单帧；迁移后的仓库smoke产物 `omniflow-cursor-capture-smoke-zhrTHd/`，前后均700×480、381个光标变化像素，光标surface以外像素不变，同PID不透明覆盖窗未进入图像。两窗均不可聚焦、鼠标穿透；无实际输入、无账号/资料库读取或新系统权限。
- **提前降层未计实机通过**：`supervised-partial-ePUODr/` 和补充命中分类的 `supervised-partial-b7hUsV/` 均未测到ACK前回0，原报告保留failed；第二轮500个命中分类均为none。SDK的 `NSWindow.windowNumber(at:belowWindowWithWindowNumber:)` 返回能被mouseDown命中的窗口，鼠标穿透夹具不能保证这个前提，也不能排除外部遮挡。因此不为测试改掉与Codex相同的API；提前清movement原因的策略有原生测试，真实可命中目标、菜单、Spaces/全屏、多屏和任意App后台输入仍待独立验收。较早 `early-lower-zHE2tM/` 的foreground_changed与事故前hide失败同样不计通过。
- 最后全量 `lint` / `test` exit0，501文件 / 5942项通过、3文件 / 7项沿用跳过；日志 `lint-supervised-final.log` / `test-supervised-final.log`。隐藏元数据修复后的完整 `npm run build` exit0，包含universal Swift helper、TypeScript及Vite，日志 `build-recovery.log`；此后仅增加测试启动器/夹具/文档，没有继续修改生产源码。原生与runtime独立review未发现剩余阻断finding，`git diff --check`通过。此轮未重做内置Agent端到端，不用隔离视觉结果替代真实动作消费或任意软件持续零干扰证明。

## Agent 光标移动曲线与显隐体验（2026-10-15，改造前基线）

- 已核对 Codex 原生静态调用链：短距离 / 长距离分流、真实三次 Bézier 位置采样、多候选路径选择及440ms alpha+blur；区别于仅旋转箭头的视觉错觉。OmniFlow独立实现短距离直线弹簧、长距离2条单曲线+8条双曲线候选、控制点凸包完整包含及最多8段透明包络，近边界有严格验证的直线路线。实际拖拽仍仅跟随posted点，未将视觉曲线变成输入轨迹。具体事实、差异与身份锚点见[研究](agent-computer-cursor-codex-research.md)，当前合同见[电脑操作](agent-computer-use.md#鼠标意图指示器2026-10-12)。
- 同点不再清空/orderOut；取消额外900ms固定等待，仅等native ready/update。首次在目标点440ms淡入；观察/思考/等待保留，明确hide及成功completed Run正常淡出，取消/失败/换窗/目标失效立即清理并可升级进行中的淡出。执行身份同步撤销，原abort hook保留至真实close，旧share清理不删除新share。独立review发现首现fade与8段路线的旧预算不足，已修为native/adapter startup1400/1600ms、route2800/3000ms；8段+全部150ms placement+16ms tick模拟≤2128ms，超时不因heartbeat续期。
- 全量`npm run lint` exit0、`npm test` exit0：501文件 / 5911项通过、3文件 / 7项沿用跳过，日志`/tmp/omniflow-cursor-ux-{lint,tests}-20261015.log`。首次build发现两处测试deferred Promise推断成unknown，已补lease泛型，随后完整TypeScript检查及90项runtime定向测试通过。最后预算修复后148项native/adapter定向测试、scoped ESLint、Swift双架构typecheck通过；最终`npm run build` exit0，包含universal helper、TypeScript和Vite，日志`/tmp/omniflow-cursor-ux-final-build-20261015.log`。未将定向新项混算为先前全量5911。
- 自建1360×480、showInactive/focusable=false的隔离Electron视觉夹具，通过生产adapter更新同一原生panel，以ScreenCaptureKit仅目标+自有光标两窗白名单录制实际PNG帧；无键鼠输入、无账号/资料库数据、无新权限。旧helper基线281帧：长距/返回ACK约64/62ms且实际位置直接跳变，隐藏约32ms直接消失。曲线版本初验278帧长距/返回约550/646ms，曲线中间位置可见；正常隐藏约503ms并逐步衰减。
- 最终helper重验282帧，产物`/tmp/omniflow-cursor-ux-20261015/final-EXn3lt/`：首现ready约535ms（未录到首次淡入全程），短距ACK190ms、同点55ms、长距567ms、返回649ms、hide到真实closed475ms；这些是调用到ACK/exit的墙钟时间，含IPC/复验。短距像素质心离首尾弦最大0.26px，同点6帧位置不变；长距27个不同质心、离弦70.46px，返回28个不同质心、离弦83.29px，证实实际绘制弧线而非只验证数学路径。真实淡出帧逐步减弱，inputEvents=0、fixtureFocused=false、cursorClosed=true、fixtureDestroyed=true，Electron退出确认。实际帧裁剪动画为同目录上级`actual-cursor-motion.gif`，未重新绘制箭头。
- 开发Electron、非首个Win/libraryId=3、gpt-6.1-sol的真实内置Agent Run `7adf0920-f350-4a07-91d5-df20b2f7f1d6`只操作临时QA窗口，computer.input仅一次doubleClick，四事件committed/release confirmed；后观察与独立CUA均确认计数0→1，后图cursorIncluded=true。交互等待129.159秒，期间独立CG确认PID67586/window4384仍onScreen、layer0、36×36pt；提交“正常结束”后Run completed且工具序列没有hidePointer，随后独立确认该进程不存在、其所有窗口已消失。限定审计与前后存在性证据保存于`/tmp/omniflow-cursor-ux-20261015/agent-completion-receipts.json`。这一Run确认等待保留/正常完成自动清理；精确440ms淡出像素来自隔离视觉夹具，不把晚于结束的存在性检查当作退出延迟测量。
- **旧版连续性问题**（小窗移动改造的最新状态见本文件后续验收）：最终长距35个采样帧中，frame62在中点换段透明复验时无光标，前后帧间隔约14–20ms；初验没采到该间隙。其余短距/同点/返回样本未缺光标，不能据此保证全程无闪烁。这轮采用大包络panel换surface并透明等待WindowServer核验；后续已改为35/36pt小窗逐帧移动，旧录制不能证明新路线的连续性，也不再把双缓冲视为唯一修复方向。本轮尚无Codex动态blur、完整运动旋转/形变、多屏及真实按压像素验收；先前目标AppKit拖拽自行升窗的failed记录仍保留，本轮零输入视觉夹具不证明任意软件真实输入持续零干扰。

## Agent 双窗口单帧截图与后台输入复验（2026-10-15）

本节拖拽中的 `0→102→0` 为旧层级策略实测，保留其失败结论；当前普通拖拽不再授102，见本页2026-10-16层级修正。单帧截图与输入消费结论不等于当前动态遮挡验证。

- 同屏完整目标在macOS14.2+改用精确目标+自有光标两窗白名单单帧，跨屏/屏外保留独立完整窗口与原生透明像素合成；平台只返回一张canonical PNG及私有captureMethod，UI/模型继续共用，单图8MiB/完整回执12MiB。原子成功不补采底图，身份变化不被fallback吞掉。实现及SDK边界见[电脑操作契约](agent-computer-use.md#鼠标意图指示器2026-10-12)及[Codex研究](agent-computer-cursor-codex-research.md)。
- `lint`及全量`test` exit0：501文件/5878项通过，3文件/7项沿用跳过，日志`/tmp/omniflow-cursor-atomic-{lint,test}-20261015.log`。初次构建在独立review修正原生文件期间被Swift检测到源变更而退出；源稳定后最终`npm run build` exit0（universal helper、TypeScript、Vite），日志`/tmp/omniflow-cursor-atomic-final-build-20261015.log`。最后限制fallback错误类别后原生capture专项重测通过，日志`/tmp/omniflow-cursor-atomic-final-protocol-20261015.log`。
- 仓库`cursor-capture-smoke.cjs`已改为验证单帧canonical图，并建立与目标相同PID、完整覆盖目标矩形的不透明测试窗；测试基准独立捕获仅用于静态像素比较，不是生产额外底图。实际exit0，明确`captureMethod=included-windows`：移动前后均700×480、381个光标变化像素，光标bounds外像素不变，同PID额外窗未进入图片；人工查看原图确认主题箭头和柔光。无输入、无focus，光标/目标/覆盖窗与Electron退出均确认。日志`/tmp/omniflow-cursor-atomic-capture-smoke-20261015.log`，产物目录后缀`omniflow-cursor-capture-smoke-2yT5lL/`。非主屏、跨屏/屏外兼容及真实菜单仍未据此记为通过。
- 一次独立原生输入夹具实际收到单次1000ms后台拖拽：stdout dispatched=true、eventCount=33、releaseSent=true，33条实际fd3反馈与33条接收事件对应；真实回调31次dragMoves，圆点(140,150)→(300,210)、tracking=false、frontmost=false，CUA独立AX与画面核对一致。光标真实退出、自建覆盖窗与采样器清理确认。但该次层序脚本错误使用不保证前后顺序的CG `.optionAll` 下标，baselineCovered断言失败，不能计入层级通过；后续须改用`.optionOnScreenOnly`层序另验。日志`/tmp/omniflow-cursor-live-acceptance-20261015.log`，产物`/tmp/omniflow-cursor-live-acceptance-20261015/run-qVaAj0/`。没有用户文档或资料库文件写入，真实按压像素帧尚未采集。
- 修正采样器后另跑一次单次拖拽（`run-3J22kL/`）：接收端仍实际消费33事件、31次移动与配对释放；同次`.optionOnScreenOnly`快照确认光标`0→102→0`，up反馈后约53ms恢复普通层，结束前25/25样本正确贴在当前目标上方，关闭后窗口确实消失。但目标在down反馈后约25ms升到遮挡窗前，原`afterDragCovered`断言失败，原报告保留failed；独立`read-only-layer-analysis.{json,txt}`只记录部分通过，不能称拖拽后仍被原cover遮挡。夹具没有显式mouseDown抬窗代码，具体AppKit内部触发点未追踪；采样前台PID始终不变，不等于窗口顺序不变。物理指针期间有移动，不作来源归因或持续零干扰结论；按压/回弹真实像素帧仍未采集。
- 开发Electron、非首个Win/libraryId=3、gpt-6.1-sol中，在独立Session `cc0054ed-86cd-4382-8c19-08ff62f2f940`完成真实内置Agent双击与图片链路核验。首Run `e9a365a9-9755-4c46-a05b-6ba66854d6d1`仅一次doubleClick，四事件dispatched/committed、release confirmed；后观察与独立CUA计数均为0→1，760×462 canonical PNG含原生紫色光标，前观察cursorIncluded=false、后观察true，均带native-window。窗口查找/观察/双击/后观察同一折叠组，成功双击无额外详情；缩略图打开共用大图、192%→182%缩放、Esc关闭及焦点回缩略图实测通过。该次等待交互因测试任务只提供一个选项而触发既有2–30选项校验，没有重复动作或冒充等待成功。
- 同Session第二个独立Run `330d6770-588a-40de-b55b-511c597f10d3`重新观察后仅双击一次，四事件committed/release confirmed，后图与独立CUA计数均为1→2，760×462后图cursorIncluded=true。改为两个选项后进入真实等待，111.914秒后提交，未被30秒时限中断；期间只读确认自有helper PID49980/window3593仍存在、onScreen=true、layer0。提交“结束验收”后UI自行刷新，computer.hidePointer返回ok=true/closeConfirmed=true并正常结束（总用时2m44）；随后通过optionAll与kill(pid,0)独立确认该确切窗口、helper及其所有窗口均消失。本轮只共享临时QA唯一窗口，没有扩大系统权限或写资料库文件；canonical PNG与限定回执保存在`/tmp/omniflow-atomic-e2e-receipts-20261015/`，等待和退出证据见`wait2-receipt-summary.json`。非主屏/跨屏兼容、菜单、真实Retina/2048缩图和任意App后台输入仍不由这些结果覆盖。

## Agent 原生光标动画与真实像素截图（2026-10-15）

本节是当日初版原生光标基线，其中临时102仅描述旧实现；当前层级策略及尚未验证的动态遮挡边界见本页2026-10-16记录。

- 按[Codex研究](agent-computer-cursor-codex-research.md)补原生有界弹簧移动、0.7按压恢复、真实posted反馈、临时layer102及精确私有snapshot；截图读取真实光标窗透明像素，canonical PNG统一进入模型/会话/缩略图/大图，新图不再renderer叠箭头。冻结目标与输入/释放结算、真实退出门禁保留。实现及两窗非原子限制见[电脑操作契约](agent-computer-use.md#鼠标意图指示器2026-10-12)。
- `npm run lint`、全量 `npm test`、`npm run build` 均exit0：501文件 / 5870项通过，3文件 / 7项沿用跳过；通用macOS helper编译通过。日志 `/tmp/omniflow-cursor-native-{lint,test,build}-20261015.log`。独立复核发现的snapshot时限与title匹配已修复，随后两文件130项（含Swift原生harness）通过，日志 `/tmp/omniflow-cursor-snapshot-tests-20261015.log`。输入fd3的真实pipe非阻塞/EPIPE、纯事件构造，以及原生几何/弹簧/层级/合成像素均有定向测试，无系统输入。
- macOS开发Electron的隔离本地测试窗（无账号/资料库数据、既有录屏权限、不请求新权限）实际调用生产indicator/capture adapter：700×480目标底图、真实透明指针副图及381个变化像素；逐像素核对光标bounds以外不变。实际PNG已人工查看，约16pt紫色箭头与柔光位于预期位置，无标签；title字段实际存在并成功通过严格身份复验。随后同panel弹簧移动180/100pt并收小，snapshot回到layer0；dispose后真实close确认，目标全过程未收到focus事件。没有发送真实键鼠或AX动作，不能以此证明目标应用消费输入。
- 可复现工具为 `node tools/computer-use/cursor-capture-smoke.cjs`，只创建自有隔离窗口、showInactive和视觉位置，不含真实输入、资料库读取或系统授权。工具在2秒内等待macOS显示动画结束、精确原生身份与最终bounds连续稳定，45秒总期限及子进程组清理有界。仓库工具实际exit0：移动前后均700×480、381个变化像素，光标范围外不变；inputEvents=0、fixtureFocused=false、cursorExitConfirmed=true、fixtureDestroyed=true，Electron退出已确认。日志 `/tmp/omniflow-cursor-capture-smoke-final-20261015.log`，该次产物目录后缀 `omniflow-cursor-capture-smoke-R9uPbN/`，移动后原图已查看。早期隔离测试产物 `/tmp/omniflow-native-cursor-smoke-20261015/` 保留；工具每次使用独立临时目录。
- 原生离屏正常/0.7按压2×及8×图已查看，圆角和柔光存在；不把离屏图当动态桌面验收。真实内置Agent任务、后台遮挡下升层/还原、AX菜单开闭、真实输入期间动画、Retina/2048整链路、聊天缩放/Esc与焦点恢复尚未按本轮代码重新手验；本轮未进入任何资料库，也未启动已安装旧版。上述限项不能外推为任意App兼容或持续零干扰。

## Agent 终态文字对齐（2026-10-14）

- “已停止 / 执行失败 / 任务已中断”及其错误说明去掉前置图标与缩进，与思考文字使用相同的14px / 23px和上下4px、左右0px留白；错误保留自然换行。仅调整 Run 状态文字，未新增样式镜像测试。
- `lint`、全量 `test`、`build` 均 exit0：500文件 / 5802项通过，3文件 / 7项沿用跳过；日志 `/tmp/omniflow-agent-terminal-status-{lint,test,build}-20261014.log`。真实 macOS 开发版、非首个 Win / libraryId=3、暗色正常宽度，在原只读验收记录确认“已停止”无图标且与正文左边缘对齐；未发新任务或修改资料库文件。本轮未另验亮色、窄窗及 Windows/Linux。

## Agent 模型等待与工具状态交替（2026-10-14）

- 工具准备 / 执行、审批 / 交互和可见流式说明均优先于尾部思考占位；模型响应到工具及批次续接也不短暂回落思考。main 复用原 Run 更新发布“准备执行工具”，预算压缩后的执行入口恢复该标志；没有活动卡的慢权限检查提供准备反馈，下一次模型请求才恢复思考。长任务 Prompt 鼓励已确认进展与下一步的一两句同轮公开说明，不另发模型请求或固定轮播。参考本地 Codex 的 commentary / 通用状态互斥和进度提示，边界见 [Agent UI](built-in-agent-ui-contract.md) 与 [工作过程](built-in-agent-work-observability.md)。
- 新增10项 selector / 时间线回归，覆盖空模型轮次→公开说明→工具交接→准备 / 执行 / 等待用户→结果处理→下一轮模型等待；加强既有主进程用例，验证 commentary 结束前交接、预算压缩后恢复、计划控制及 Tool 终态到下一模型轮次的顺序。独立复核发现的慢权限检查静默已修正并复看通过。最终 `lint`、全量 `test`、`build` 均 exit0：500文件 / 5802项通过，3文件 / 7项沿用跳过；日志 `/tmp/omniflow-agent-progress-{lint,test,build}-20261014.log`。
- 真实 macOS 开发版、非首个 Win / libraryId=3、暗色正常宽度、gpt-5.5 中，在独立进度验收会话分两轮各执行一次仅等待8秒的 Shell 命令。确认公开说明、等待批准及工具运行均不叠加思考；第二轮模型实际输出“第一次休眠命令已确认完成”及下一步，最后仅保留最终答复、活动状态清理。两条验收命令仅等待，没有读写用户文件或执行网络操作；完成后恢复原会话及折叠状态。模型等待恢复、压缩、重连与迟到快照由自动化覆盖，本轮未逐帧手验；亮色、窄窗及 Windows/Linux未另验。

## Agent AX 标题简化（2026-10-14）

- AX 折叠标题不再显示“已截断”技术提示；局部范围标签保留，结果与模型投影继续携带原截断信息。同步既有组件断言及当前展示契约，没有新增测试。
- `lint`、全量 `test`、`build` 均 exit0：500文件 / 5792项通过，3文件 / 7项沿用跳过；日志 `/tmp/omniflow-ax-label-{lint,test,build}-20261014.log`。真实 macOS 开发版、非首个 Win / libraryId=3，在既有只读验收会话确认 AX 标题只显示“AX”，展开仍可查看正文，并恢复任务过程折叠状态。未发新任务或修改资料库文件；本轮未另验亮色及 Windows/Linux。

## Agent 单条观察详情关闭动画（2026-10-14）

- 单条工具收起时原先同步卸载 AX / 控件 / 缩略图，外层虽有220ms网格高度过渡，正文却已清空。现在保留正文至自身高度过渡结束后释放，关闭即设置 `aria-hidden / inert`，仅接受当前容器的高度结束事件；无事件时270ms内兜底释放。快速反向取消旧清理；减少动态效果、父层隐藏、工作区隐藏及 owner / backend / library / Session / ToolRun 切换立即释放，不延长执行或数据权限。现行生命周期见 [Agent UI](built-in-agent-ui-contract.md)。
- 新增5项交互回归，覆盖动画期间保留及禁用交互、子元素 / 透明度事件过滤、快速重新展开、无事件兜底、reduced-motion、隐藏 / 卸载清理及账号变化后的迟到图片丢弃；已有关闭清理断言改在高度过渡完成后验证。修前专项复现正文提前消失；最终 `lint`、全量 `test`、`build` 均 exit0：500文件 / 5792项通过，3文件 / 7项沿用跳过；日志 `/tmp/omniflow-agent-close-animation-{lint,test,build}-20261014.log`。
- 真实 macOS 开发版、非首个 Win / libraryId=3、暗色正常宽度，在既有标题验收会话检查“检查 Agent 步骤标题”详情及展开 AX 的关闭 / 重新展开，完成关闭后 AX / 控件恢复默认收起，空格键关闭正常。通过开发工具动画面板记录到关闭容器的 `grid-template-rows / opacity / visibility` 及箭头 / 内层 transform 过渡，随后关闭开发工具、恢复原窗口宽度和任务过程折叠状态。未发新任务、执行 Agent 宿主动作或修改资料库文件，开发客户端保持运行。快速反向和减少动态效果由自动化覆盖，本轮未另验亮色、Windows/Linux或所有开合层级。

## Agent 折叠箭头与均匀行距（2026-10-14）

- AX / 控件入口复用工具行的 `AgentDisclosureChevron` 细线箭头，常显在文字前，与文字间隔4px，隐藏浏览器原生三角；保留原生 `details / summary` 的独立开合、键盘与焦点语义。观察正文取消叠加的上下外边距，统一工具行、AX、控件入口为20px最小行高和2px相邻间隔；展开内容框的4px间距及256px / 232px独立限高保留。现行规则见 [Agent UI](built-in-agent-ui-contract.md)。
- 相关两文件44项组件回归通过；最终 `lint`、全量 `test`、`build` 均 exit0：500文件 / 5787项通过，3文件 / 7项沿用跳过。日志 `/tmp/omniflow-agent-disclosure-chevron-spacing-{lint,test,build}-20261014.log`。只读样式复核与 `git diff --check` 通过，没有新增样式镜像测试。
- 真实 macOS 开发版、非首个 Win / libraryId=3、暗色正常宽度，在既有标题验收会话确认工具组摘要、工具行、AX、控件及下一工具行间隔均匀，两个入口均使用同款细线箭头。点击 AX 展开后箭头旋转，空格键收起后恢复均匀排列；控件保持独立收起。未发新任务、执行 Agent 宿主动作或修改资料库文件，开发客户端保持运行。本轮未另验亮色、窄窗、活跃 Run 和 Windows/Linux。

## Agent AX 控件列表默认折叠（2026-10-14）

- AX 树原有独立折叠，AX-only 的控件列表却以普通 `details` 直接渲染，导致展开观察后始终铺开。现在仅由可信电脑观察 presenter 给控件详情添加 `collapsible` 展示标记，显示独立“控件”入口并默认收起，与 AX 树分别开合；列表展开时才挂载正文，保持原字色 / 排版、共享细边框和256px独立滚动。没有 AX 树的控件观察也进入自然高度分支，不再叠加外层限高。旧记录重新投影即生效，无存储或 IPC 迁移；现行契约见 [Agent UI](built-in-agent-ui-contract.md) 与 [电脑观察](agent-computer-use.md#图像与清理)。
- 新增3项组件集成回归，覆盖 AX / 控件独立默认收起和开合、工具 / 工具组关闭后的释放与复原、无树控件观察的自然高度、工作区隐藏清理及非法标签 / 私有字段不展示。最终 `lint`、全量 `test`、`build` 均 exit0：500文件 / 5787项通过，3文件 / 7项沿用跳过；日志 `/tmp/omniflow-agent-controls-disclosure-{lint,test,build}-20261014.log`。独立接线复核与 `git diff --check` 通过。
- 真实 macOS 开发版、非首个 Win / libraryId=3、暗色正常宽度，在既有标题验收会话打开观察详情，确认 AX 和控件均默认收起。单开控件时 AX 保持收起，控件框内滚至末尾“Agent 输入 / textbox · 替换文本、插入文本”不带动聊天，空格键可收起控件；单开 AX 时控件保持收起。工具详情收起后再开，两入口恢复收起，结束保留该状态便于查看。未发新任务、执行 Agent 宿主动作或修改资料库文件，开发客户端保持运行。
- 工作区隐藏、工具组关闭与只有控件的观察由组件回归覆盖；本轮未在 GUI 另验亮色、窄窗、活跃 Run、Windows/Linux。

## Agent 工具图标左对齐与纵向间距（2026-10-14）

- 再按用户截图将工具组摘要到首行、组内相邻操作行之间的间隔各增加2px，使用清单 `margin-top:2px` 与内容网格 `gap:2px`；外层条目尾距仍为6px。非首个 Win / libraryId=3、暗色正常宽度实看四行间隔一致，收起没有额外空白，重新展开正常，并恢复原展开状态。`lint`、全量 `test`、`build` 均 exit0，500文件 / 5784项通过、3文件 / 7项跳过；日志 `/tmp/omniflow-agent-tool-row-gap2-{lint,test,build}-20261014.log`，`git diff --check` 通过。未发新任务或修改资料库文件。
- 后续按用户微调，将条目尾距从4px改为6px；图标左对齐与20px工具行保持。非首个 Win / libraryId=3、暗色正常宽度实看并验证工具组点击收起 / 空格展开正常。修后 `lint`、全量 `test`、`build` 均 exit0，仍为500文件 / 5784项通过、3文件 / 7项跳过，日志 `/tmp/omniflow-agent-spacing6-{lint,test,build}-20261014.log`；`git diff --check` 通过。以下保留首轮4px的调整记录。
- 工具组摘要、普通工具及 Shell 摘要去掉原左右3px留白，内外图标槽同步为16px宽、20px高，使图标左边缘与正文对齐；图形维持16px，工具行最小高度由23px减至20px。时间线条目尾距由8px减至4px，正文 / commentary 上下 padding 由4px减至2px；折叠箭头20px槽位、31px活动占位、220ms开合及256px / 232px详情上限保留。现行规则见 [Agent UI](built-in-agent-ui-contract.md)。
- `lint`、全量 `test`、`build` 均 exit0：500 文件 / 5784 项通过，3 文件 / 7 项沿用跳过；日志 `/tmp/omniflow-agent-icon-spacing-{lint,test,build}-20261014.log`。没有新增样式镜像测试；独立只读复核确认内外图标槽、三类入口一致，无新增裁切来源，`git diff --check` 通过。
- 真实 macOS 开发版、非首个 Win / libraryId=3、暗色正常宽度，在既有 `COMPUTER_STEP_TITLE_QA2_20261014` 实看正文、工具组摘要及三条展开记录左边缘一致，行距与上下正文间距收紧。单条文字详情的框线保持同一左边缘，展开 / 收起及悬停箭头正常；收起工具组后用空格键重新展开，焦点与入口正常，结束时恢复原先组展开、详情收起状态。未发新任务、执行 Agent 宿主动作或修改资料库文件，开发客户端保持运行。
- Shell 样式由共享图标和既有组件测试覆盖，本轮未另做真实日志 GUI 验收；亮色、窄窗、活跃 Run 和 Windows/Linux 未重新手验。

## Agent 展开内容限高增加 100px（2026-10-14）

- 普通工具文字详情、AX 控件列表、Shell 日志及普通展开工具组的上限由 `156px` 增至 `256px`；AX 树 `pre` 由 `132px` 增至 `232px`。工具组 CSS、收起观察详情后的回落值及自然高度计算下限同步更新，保留原 220ms 动画、独立滚动和观察 / 缩略图自然高度。现行值见 [Agent UI](built-in-agent-ui-contract.md)；以下各节保留调整前的历史数值。
- `lint`、全量 `test`、`build` 均 exit0：500 文件 / 5784 项通过，3 文件 / 7 项沿用跳过；日志 `/tmp/omniflow-agent-detail-height-plus100-{lint,test,build}-20261014.log`。仅更新已有工具组回落断言，没有新增样式镜像测试；只读复核确认文字框及工具组祖先没有遗漏旧上限。
- 真实 macOS 开发版、非首个 Win / libraryId=3、暗色正常宽度，在既有标题验收会话确认两个控件框均增高至 256px，展开 AX 树后正文为 232px；AX 框内滚动不改变外层聊天位置，收起正常。未发新任务、执行宿主动作或修改资料库文件。Shell 日志及普通工具组由既有自动化和样式接线复核，本轮未另做真实日志 GUI 验收；亮色、窄窗及 Windows/Linux 未重新手验。

## Agent AX 控件列表独立限高（2026-10-14）

- AX-only 观察同时返回树摘要和控件列表时，外层为完整展示观察内容而取消统一限高；控件列表只加了文字表面，遗漏自身滚动边界，最多 128 项会直接撑高聊天。现在仅在观察正文直属的 details 文字框设置整体 `156px` 上限、共享滚动条和 `overflow:auto`，保留全部条目；AX 树仍独立折叠且 `pre` 最高 `132px`，观察正文和缩略图不受此限高裁切。契约见 [Agent UI](built-in-agent-ui-contract.md)。
- `lint`、全量 `test`、`build` 均 exit0：500 文件 / 5784 项通过，3 文件 / 7 项沿用跳过；日志 `/tmp/omniflow-ax-controls-height-{lint,test,build}-20261014.log`。本轮仅局部 CSS 修复，没有新增实现镜像测试；只读复核确认成功观察没有其他同类无界长文本分支。
- 真实 macOS 开发版、非首个 Win / libraryId=3、暗色正常宽度，在既有 `COMPUTER_STEP_TITLE_QA2_20261014` 展开同一观察：控件文字框完整显示并保持 156px，框内滚至末尾的“Agent 输入 / textbox · 替换文本、插入文本”时外层聊天位置不变；滚回开头、单独展开 / 收起 AX 树正常。没有新 Run、宿主动作或资料库文件修改。检查时开发进程未运行，构建完成后启动 `npm run dev` 验证，保留客户端与该详情便于查看；亮色、窄窗及 Windows/Linux 未重新手验。

## Agent 连续工具统一折叠与授权行隐藏（2026-10-14）

- 同 Session / Run 内相邻的实际工具统一归入 `tool-sequence`，不再按读取、写入、电脑操作、Shell、插件来源或风险类别拆组；可见消息、空 streaming 等待项和不同 Session / Run 仍断组。待确认、待回答和所有真实交互记录保留独立入口。失败、unknown、取消和中断的普通工具可入组，展开仍显示原状态与详情。现行规则见 [Agent UI](built-in-agent-ui-contract.md)。
- 成功的纯目录授权 `agent.access.request` 在完成、已批准、结果成功且无插件来源、交互或业务准备动作时，只隐藏其展示行；规范 ToolRun、ordinal 和既有顺序锚点保留。已批准的真实业务操作继续显示；拒绝、过期、取消、中断或不完整的授权不隐藏。Shell 日志在收组 / 隐藏工作区时释放，迟到分页回执丢弃。
- 最终 `lint`、全量 `test`、`build` 均 exit0：500 文件 / 5784 项通过，3 文件 / 7 项沿用跳过；日志 `/tmp/omniflow-contiguous-tools-{lint,test,build}-20261014.log`。回归覆盖跨类别顺序、消息 / Session / Run 边界、pending→approved 合组、授权隐藏条件、业务动作保留、插件来源及 Shell 日志生命周期；独立复核 4 文件 / 93 项通过，未发现剩余可行动问题。旧插件分组断言按本轮规则更新，来源校验保留。
- 真实 macOS 开发版仅用非首个 Win / libraryId=3、暗色正常宽度：既有 `COMPUTER_STEP_TITLE_QA2_20261014` 的窗口查找和两次观察收为一个折叠行，展开按序保留“查找步骤标题验收窗口”“检查 Agent 步骤标题”“已查看窗口”。切到“提取音频并整理目录”恢复旧记录，四次已批准授权不再单独展示，读取、保存、移入回收站及设置类型实际记录保留，消息之间仍分组；没有重新执行这些操作。返回标题验收会话后继续核对恢复结果。
- 本轮未新发 Agent 任务、执行宿主动作或写资料库文件；实时确认转换及混合 Shell / 插件由自动化覆盖，未另做新 Run GUI 验证。亮色、窄窗、应用重启及 Windows/Linux 未重新手验。开发客户端保持运行；下方各节保留历史验收，旧类别分组描述以本节为准。

## Agent 电脑步骤可选标题（2026-10-14）

- 六类可信内置电脑工具 windows / observe / click / setText / scroll / input 接受可选 `title`，模型同次调用提供公开短目的，例如“检查页面状态”“验证关闭按钮”；缺省或空白保留旧文案，无额外模型请求和历史回填。prepare 前剥离字段，不进入 runtime / action / 审批；成功观察和写动作仍须原身份 / 提交回执校验，失败、取消与 unknown 不被标题覆盖。windows 保留原 resource-read 分组。协议、隐私与 Codex CLI 参考见[电脑步骤标题](agent-computer-use.md#可选步骤标题2026-10-14)。
- 新增回归覆盖六类 schema / Unicode 长度 / 缺省、adapter 不传标题且原输入不变、input 混合手势拒绝、真实 main 来源、windows 分组、状态与回执、AX-only、setText 审计 / stream / 恢复与正文摘录过滤、实际 Provider prompt 接线。原固定 32k 上下文压缩夹具受累积注册目录增长影响，改按实际 catalog / prompt 加固定历史空间计算预算，仍断言旧轮超限并压缩、近期轮保留、原 transcript 不变；生产预算策略不改。
- 最终 `lint`、全量 `test`、`build` 均 exit0：500 文件 / 5797 项通过，3 文件 / 7 项沿用跳过；日志 `/tmp/omniflow-computer-step-title-{lint,test,build}-20261014.log`。独立复核未发现剩余可行动问题，`git diff --check` 通过。
- 真实 macOS 开发版仅用非首个 Win / libraryId=3、暗色正常宽度：旧 SCROLL4 保留默认“已查看窗口 / 已发送滚动 / 已发送文本输入”。新只读 `COMPUTER_STEP_TITLE_QA2_20261014` 由真实 gpt-5.5 完成 windows + 两次 AX 观察，实看“查找步骤标题验收窗口”“检查 Agent 步骤标题”和第二次故意缺省的“已查看窗口”；准备 / 运行时标题、原共享确认、成功分组及最终回答正常。切换文件模式及旧会话后重新打开验收会话，标题与缺省文案保持。只观察当前 OmniFlow 窗口，未执行点击、文字写入、滚动或资料库文件操作。
- 首轮 QA 因开发源码 watcher 重载取消，记录保留原取消状态，第二轮用新窗口引用独立完成；不把首轮计为观察成功。点击等写操作标题由匹配回执的自动化覆盖，本轮未另做真实宿主点击；亮色、窄窗、应用重启后的新标题恢复及 Windows/Linux 未重新 GUI 验证。开发客户端保持运行。

## Agent 开合跳动与大图关闭（2026-10-14）

- 观察详情收起时，工具组原先从无上限立即恢复 `156px`，早于正文高度动画；布局收缩产生的 `scroll` 又可能误恢复自动跟随。现在按完整工具组自然高度做 `220ms` 数值过渡，覆盖末尾观察、同时展开、图片 / AX 迟到增高及同组追加摘要行。所有手动开合暂停跟随；只有属于外层的真实滚轮、滚动按键或滚动条拖动才能恢复，用户手势持续到根 `scrollend`，内层文字滚动及无位移的滚动条点击不会遗留意图。底部内容不足时浏览器仍会按合法滚动范围夹紧位置，不额外添加空白占位。
- 大图右上角关闭按钮位于底层标题栏拖动区域，原生命中拦截其点击；仅在共用预览根设 `no-drag`，保留原关闭入口和底层拖窗能力。关闭恢复焦点使用 `preventScroll`，避免带动聊天。契约见 [Agent UI](built-in-agent-ui-contract.md) 和 [桌面浮层](desktop-platform-architecture.md)。
- 专项 4 文件 / 52 项通过，覆盖长组末尾、快速反向、异步高度、追加摘要、用户多帧滚动、内层键盘 / 滚轮归属、拖动末帧与无位移清理。最终 `lint`、全量 `test`、`build` 均 exit0：499 文件 / 5749 项通过，3 文件 / 7 项沿用跳过；日志 `/tmp/omniflow-agent-collapse-preview-{lint,test,build}-20261014.log`。独立源码复核未发现剩余可行动问题。
- 真实 macOS 开发版只用非首个 Win / libraryId=3 的既有 SCROLL4 会话，暗色正常宽度验证普通详情、观察详情、工具组及整轮开合；观察收起时上方聊天保持位置，末尾缩略图完整，AX 独立滚动不带动聊天。复现修前 X 点击无效，修后相同坐标重复关闭成功；缩放、Esc、遮罩关闭及返回原焦点均正常。未发送新消息、执行 Agent 宿主动作或写资料库文件，开发版保持运行。
- 亮色、窄窗、系统减少动态效果、真实新增 delta 后的跟随及 Windows/Linux 未重新 GUI 验证；滚动恢复由专项覆盖，reduced-motion 的直接落点由样式接线复核。

## Agent 展开文字详情统一边框与对齐（2026-10-14）

- 普通工具可展开的文字正文、AX 展开的扫描说明与树文本、AX-only 独立控件详情及 Shell 日志统一复用 `agentToolDetailSurfaceStyles`：共享 `raised` 主题表面、细边框、小圆角和 `8px 10px` 内边距。普通正文整体一框，AX 摘要及缩略图留在框外；共享片段不设置字体、滚动或限高，保留原默认收起、观察自然增高、AX `132px` 文本滚动及普通详情 / Shell `156px` 上限。契约见 [Agent UI](built-in-agent-ui-contract.md#5-状态展示契约)。
- 全量 `lint`、`test`、`build` 和 `theme:audit` 均 exit0；498 文件 / 5743 项通过，3 文件 / 7 项沿用跳过。日志 `/tmp/omniflow-agent-detail-frame-{lint,test,build,theme}-20261014.log`。独立源码复核未发现可行动问题，`git diff --check` 通过；本轮视觉调整没有新增实现镜像测试。
- 真实 macOS 开发版仅使用非首个 Win / libraryId=3 的既有 SCROLL4 会话，暗色下展开 `computer.windows` 普通文字详情及 AX，确认两者均有完整边框与背景、缩略图完整独立、AX 长文本自身滚动。将侧栏从 `367px` 拖至最大 `797px`，在约 `640px` 聊天栏内确认文字框无横向溢出，再恢复原侧栏宽度和临时展开的普通工具；保留用户原先展开的首张观察与 AX。未发送新消息、执行 Agent 宿主动作或写资料库文件。
- 后续按用户标注去掉 `.agent-activity-body` 的 `27px` 左缩进，使普通详情、缩略图及 AX 入口 / 内容框与工具行左边缘对齐，保留文字框内边距。真实 Win 会话暗色正常宽度及最大侧栏下再次核对，观察内容完整、框无横向溢出，之后恢复侧栏宽度；未执行 Agent 动作。修后 `lint`、全量 `test`、`build` 均 exit0（498 文件 / 5743 项通过，3 文件 / 7 项跳过），日志 `/tmp/omniflow-agent-detail-align-{lint,test,build}-20261014.log`，独立复核与 diff 检查通过。
- 亮色主题、Shell 真实日志与 AX-only 控件详情本轮未另行 GUI 复验，后两者由已有组件测试及共享样式接线复核覆盖；Windows/Linux 未重新手验。

## Agent 缩略图与 AX 独立展示（2026-10-14）

- 观察正文与所在工具组原来各有一层 `156px` 限高，`136px` 缩略图叠加 AX 折叠入口、间距和其他工具行后会被重复裁切。现在仅对 presenter 生成的图片 / AX 观察详情解除正文限高，且仅在该详情展开时解除所在工具组限高；缩略图完整展示，AX 仍为独立、默认折叠的区域，长文本仅在自己的 `132px` 区域内滚动。普通工具详情、普通工具组及 Shell 日志保留原限高，读取与挂载生命周期不变。契约见 [Agent 观察展示](built-in-agent-ui-contract.md)。
- 相关四文件组件测试 73 项通过；全量 `lint`、`test`、`build` 均 exit0，498 文件 / 5743 项通过，3 文件 / 7 项沿用跳过。日志 `/tmp/omniflow-agent-thumbnail-{lint,test,build}-20261014.log`；独立源码复核未发现可行动问题，`git diff --check` 通过。
- 真实 macOS 开发版只使用非首个 Win / libraryId=3、暗色既有 SCROLL4 会话：单张及同时展开两张缩略图均完整，无观察正文或工具组的外层滚动条；展开 AX 后仅其长文本自身滚动。侧栏从 `367px` 拖至 Agent 最大 `797px`，在约 `640px` 聊天栏内重复检查两图及 AX 展开，无横向溢出或图片裁切；之后恢复原侧栏宽度、第一张详情展开及 AX 折叠状态，收起本轮临时打开的第二张详情。
- 未发送新 Agent 消息、执行宿主动作或写入资料库文件。亮色主题、Windows/Linux 未重新手验；缩略图内部捕获到的原窗口滚动条属于图片像素，不计作 Agent 容器滚动条。

## Agent 确认记录的线性顺序（2026-10-14）

- 目录授权 `agent.access.request` 只发 approval-required 且没有持久 Tool message；原恢复兜底将其全部追加到 Run 最后，导致最终回答下面不断累积确认记录。实时审批现在复用幂等工具锚点，恢复与终态对账按相邻 Tool ordinal 区间插回过程，区间内按创建时间定位 commentary，completed final 在执行事实之后；不改权限、SQLite、IPC 或 Provider transcript。规则见 [Agent UI 时间线](built-in-agent-ui-contract.md#42-时间线顺序)。
- 新增 12 项回归，覆盖反复确认、重复 required、已有 started、规范/兼容活动、终态替换、四次授权与操作交错、同毫秒与时钟回拨、同区间多授权、嵌套访问、重复锚点、多 Run 及失败/取消终态。修复前对应测试复现确认记录落在 final 后，修复后通过。
- 全量 `lint`、`test`、`build` 均 exit0；498 文件 / 5743 项通过，3 文件 / 7 项沿用跳过。日志 `/tmp/omniflow-agent-order-{lint,test,build}-20261014.log`。
- 真实 macOS 开发版仅用非首个 Win / libraryId=3：原有音频整理会话四次确认分别位于读取、保存、回收、配置之前，最终回答之后无确认尾部；切换文件模式再返回后顺序保持，鼠标折叠和键盘 Return 展开正常。未发送新 Agent 消息、触发真实写操作或修改资料库文件。真实新任务的批准/拒绝交互、亮色/窄窗、Windows/Linux 未重新手验，实时路径由 hook 测试覆盖。

## 目录树与主内容圆角露底（2026-10-14）

- 主内容左上/左下圆角裁切后，原侧栏材质止于分栏边界，缺口直接露出原生 backing。将既有材质移到 `DetailWrapper::before`，按实际侧栏宽度加至多 `12px` 圆角半径绘制；侧栏、背板与圆角共享现有 CSS 宽度，收起时归零。未给全幅外壳铺底，未提高原有不透明度，也未改 Viewer 背景或 Electron 窗口配置。契约见 [工作区布局](library-detail-workspace.md#48-侧栏材质与主内容圆角)。
- `lint`、全量 `test`、`build`、`theme:audit` 均 exit0；497 文件 / 5731 项通过，3 文件 / 7 项沿用跳过。日志 `/tmp/omniflow-corner-{lint,test,build,theme-audit}-20261014.log`。
- 真实 macOS 开发版仅用非首个 Win / libraryId=3：暗色 Agent 圆角缺口消失，收起/展开、拖至最小 `240px` 与 Agent 最大 `797px`、恢复原宽度均正常；工具页、浏览器空白页、文本预览和设置交界处无缺口，专用内容背景保留。主题样板临时白天预览及原生全屏内圆角也已实看。未发送 Agent 消息或修改资料库文件。
- 原生全屏退出时 CUA 连接停在菜单状态，重启开发客户端恢复现场；不记为退出全屏验收通过。Windows/Linux、多桌面背景、视频 HTML 全屏、全部 Viewer 和原生网页内容未重验，瞬时 resize 未绘制帧仍不在此 CSS 修复承诺内。

## Agent 电脑工具自主选择指引（2026-10-13）

- 原 prompt assembler 新增按实际 capabilities 的电脑工具选择投影，description 补使用意图；模型依任务选择，文件 / CLI 等价优先，当前 GUI / 未保存内容 / 明确指定 UI 时主动调用。外部首次 observe 显式 windowRef，AX 优先、必要 both、screenshot 只读；语义动作优先，input 仅必要且有能力并选最小动作，动作后观察、后台无高亮先核对 AX、证据不足只读后停止、unknown 不重放、拒绝不 Shell 绕过、界面阶段结束 hide。原 runtime 权限、observe 默认 both、可见性、tool_choice 和模型保留，非视觉及无工具 fallback 不暗示 GUI 能力。
- 本轮 Codex CLI 参考版本 `1a69ad3237fc485273ccfa9731239fdf789b43e4`，已核对 auto tool choice、tools / instructions 注入、模型调用派发及 MCP instructions → namespace description；没有在仓库找到具体 CUA 实现，不宣称复制完整鼠标策略。来源和当前边界见[电脑工具选择](agent-computer-use.md#agent-何时主动使用电脑工具2026-10-13)。
- 新增 6 项接线测试覆盖完整能力、只读观察、无电脑工具、实际 model-filter 后的非视觉能力、无工具 fallback，以及 Provider 实际请求承接 system prompt / description 且没有强制 tool_choice。选区反馈补齐前的接线门禁 lint / test / build 均 exit0，test 496 文件 / 5730 项通过，3 文件 / 7 项沿用跳过，日志 `/tmp/omniflow-computer-routing-{lint,test,build}-20261013.log`；dev 已重启。随后补最小动作 / 后台高亮提示及选区反馈，最终版本门禁见下文；没有发布。
- 有限真实 gpt-5.5 评估使用开发版、非首个 Win / libraryId=3，新 Session `1c180193-7bc3-4b62-ad86-a7fe970d4408`；下表只说明初版前三项及修复后回归的实际选择与限定结果，历史指针和输入验收不代替本轮选择评估。第四项选区任务保留为自主结束失败；未保存内容、其他 AX 不足场景、unknown 不重放和拒绝不绕过等未据此记为全部已验。

| 自然任务 | 实际模型选择与限定结果 |
| --- | --- |
| 计算 17×23 | Run `6af5451f-c79e-4338-8ef1-157871ff6a68` 直接回答 391，没有 Tool 调用。 |
| 读取明确本机测试文件 | Run `c122161d-0bdb-4e07-98fe-5d6a3e3ff560` 自主调用 shell.run 两次：第一次 host cwd=/tmp 因不是普通目录而拒绝，省略 cwd 后经精确命令批准成功、exit0，读到 direct-file-20261013；没有 computer.*。 |
| 查看文本编辑 QA 窗口当前内容 | Run `bc5e3cc5-e1c9-4e74-828d-90f1e603e955` completed；3 次 windows 查找从英文名空结果转到本地文本编辑名 / 标题，再 1 次显式 windowRef + mode=ax 观察经批准的正确 QA 窗口；验收者独立 CUA AX 核对三行内容与内部回答一致。 |
| 修复后自然要求选中第二行 delta，不改正文、不保存 | Run `13efe4a0-a5ca-4836-ade9-096636ec7f80` completed，58.26s（含批准等待）；精确 4 个 Tool：windows → 显式 windowRef 的 observe both（ask / approved）→ 仅一次 input doubleClick(166,52) → 无 selector 沿共享窗口的 observe ax。前置 AXTextArea 为 charlie / [49,7]，后置为 delta / [57,5]，两次 selectedTextTruncated=false；整树 truncated=true 不妨碍当次完整选区证据，但不表示完整窗口已读完。模型正常自主结束，无 click / drag / shell 或重放；验收者独立 CUA 确认选中 delta、正文未变，没有人工停止。 |

第四个自然选区任务 Run `e5df1b43-1da4-4e47-aaed-3d38c6444d18` 的独立 CUA AX 已确认实际选中 charlie，但内置 Agent 因截图没有明显选区而继续尝试动作，约 1m45s 后由验收者停止，终态 cancelled；精确 9 个 Tool 为 windows → both → drag → both → doubleClick → both → click 准备前失败 → reverse drag → both，3 次真实 input 均 dispatched / committed / release confirmed、无 unknown，仍计自主结束失败，不计端到端通过。最终 charlie 选区不分别证明两次 drag 的消费，历史 drag 未通过限制保留。诊断确认其四次 Tool result 没有任何 selection 字段：原 AX 摘要只有 title / description / value / actions，内部 TextState 的 range 未向模型投影，不是 UI 截断。当前已补最小动作和语义核验提示，原生 axTree 补只读 selectedRangeUTF16 / 有界 selectedText，不改动作 schema 或权限；修复后仅上述第五个自然单词选择回归通过，不扩大为全部电脑任务或拖拽成功。

- 选区摘要保留零基 UTF-16 `[起始偏移,长度]`，非空读取前后 range 与文字 UTF-16 长度均核对；range 变化不返回该次选区字段。内容至多 200 标量 / 256 UTF-8，引用与前缀截断明确；超过 4096 UTF-16 不读文字，零长只 range，不可读 / 类型长度不符 / 危险字符 omitted，不伪造空串。非 Web / 非 secure 分类及祖先安全上下文、scope 的 region.nativeContext、原 AXTreeBudget 与总预算保留。生产函数的 Swift harness 定向 3 文件 / 3 项通过，覆盖引用 / 空白 / Unicode UTF-16、缺失 / 失效 / 截断、范围变化及预算，另有 secure TextArea 祖先 scope 专项通过，日志 `/tmp/omniflow-selection-summary-focused-20261013.log`；纯 harness 不读取或改变真实应用。最终 selection 版本 lint / test / build 均 exit0，test 497 文件 / 5731 项通过，3 文件 / 7 项沿用跳过（32.9s），日志 `/tmp/omniflow-computer-routing-selection-{lint,test,build}-20261013.log`；独立 review 未发现问题，dev 已重启，日志 `/tmp/omniflow-computer-routing-selection-dev-20261013.log`。自然单词选择回归仅覆盖上述第五个 Run。开发版启动后，后台页面仍需验收者以 super+r 刷新这一既有边界，本轮未修复，也不计模型自主操作；dev 保持运行，测试会话留在非首个 Win 资料库。上述验收完成时未提交或发布。

五个 Run / 19 个 Tool 的白名单只读审计证据为 `/tmp/omniflow-computer-routing-gui-20261013.json`，SQLite 使用 mode=ro / query_only，仅记录限定会话状态、工具选择与有限选区证据，不导出原始 prompt / message / AX 正文或凭据。审计本身不触发 GUI 或模型；GUI / AX 独立效果核对由验收者完成。

## Agent 原图缩略图、矢量大图与 0.75 尺寸（2026-10-13）

- 当前缩略图仅显示原 PNG，无 SVG 覆盖或单独放大；共用大图才显示由可信前置观察计划派生的指针。createAgentComputerPointerPreview 生成有界内部 SVG data URL，以一个原 PNG `<image>` 加三个固定 `<path>` 绘制柔光 / 主体 / 亮边，不接受任意 SVG、URL 或 markup；解码尺寸等于可信计划且至多 2048×2048，原附件预算、3 秒 deadline、AbortSignal、accent requestKey、主题取消与作用域清理保留。原附件 / 模型图不改，Semi 沿 width / height 缩放，保留控件、Esc 与焦点恢复。
- 大图指针按 0.75 绘制、原图尺寸下约 16px；原生箭身、两层描边和 blur 同比 0.75、可见箭身约 16pt。原整数 35×35 / 小数至多 36×36 安全表面、精确尖端、四向镜像、完整原窗包含、输入路线与持久 Run 租约保留。目标捕获继续使用 desktopIndependentWindow、showsCursor=false，另一 helper NSPanel 不自然采入，不改显示器捕获。
- 上一轮“主题色圆角箭头与柔光”的样式检查漏看实际比例及放大锯齿，其“样式通过”不覆盖本轮原图缩略图、矢量大图或 0.75 比例。下列该阶段及 R / H3 / 更早记录保持原样，drag 未通过限制不变。
- 专项自动化 3 文件 / 54 项通过，日志 `/tmp/omniflow-pointer-vector-focused-20261013.log`。最终全量 lint / test / theme:audit / build 均 exit0，test 495 文件 / 5724 项通过，3 文件 / 7 项沿用跳过，日志 `/tmp/omniflow-pointer-vector-{lint,test,theme-audit,build}-20261013.log`；dev 停止后串行构建并已重启，日志 `/tmp/omniflow-pointer-vector-dev-20261013.log`。没有发布。
- 生产原生专项 119 项、arm64 / x86_64 typecheck 与生产 Swift 离屏 24 PNG 已通过，日志 `/tmp/omniflow-pointer-small-native-*`、`/tmp/omniflow-pointer-small-{arm64,x86_64}-typecheck-20261013.log`，样张 `/tmp/omniflow-pointer-small-native-preview-20261013/`；离屏证据不包含系统窗口、真实输入或系统捕获。
- CUA 在真实开发版、非首个 Win / libraryId=3 的旧 R 首个观察详情确认缩略图无图案；共用大图 233% 与 293% 实看原 PNG 三行 QA 内容及更小、清晰的紫色矢量箭头，Esc 后焦点回截图按钮。没有新 Run 或真实 TextEdit 输入；此限定 GUI 通过不扩写为外部窗口层级 / 生命周期、原生静止改色或 drag 消费已验。

## Agent 主题色圆角箭头与柔光（2026-10-13）

- 当前样式为无尾杆 rounded-kite，accent.default 的 18% 填充、2.6 主描边、45% 白混色 1.3 亮边与 50% 柔光（native / Canvas blur 4）；无可见标签、背景或拖拽轨迹。原生整数表面 35×35 / 小数至多 36×36，包含完整柔光；四向镜像、精确尖端和完整原窗包含守卫保留。
- main 从原 appearanceIpc 可信缓存 getter 在启动 / lease.update 采色；renderer 从原 AppearanceViewContext 读取同 token，共享有限色值 → hex 投影，缺失 / 非法 / 完全透明回退 #5a9e7c。没有订阅、新主题 owner、模型 action 色值或新增颜色执行 IPC；静止原生图案不保证即时换色。Canvas requestKey 含 accent，换主题取消旧合成，原图不改。
- 全量 lint / test / theme:audit / build 均 exit0：495 文件 / 5724 项通过，3 文件 / 7 项沿用跳过；最后统一 Canvas 与 native 绘制顺序后，另有 preview 14 项与局部 lint 通过，最终 build 包含该调整。日志 `/tmp/omniflow-pointer-glow-{lint,test,theme-audit,build}-20261013.log`，构建前停止 dev、随后已重启；没有发布。
- 实际 React 组件的四色亮暗样张已实看圆角轮廓、淡色填充和柔光，证据 `/tmp/omniflow-pointer-glow-preview/styles.png`。生产 Swift WindowIndicatorView.draw 离屏导出 24 张 PNG（两色 × 四镜像 × 1 / 2 / 4x），非零 alpha 均在 guard surface 内、四角透明；明暗接触图已实看，证据同目录 `native-light-contact.png` / `native-dark-contact.png` 与 `raster-report.json`。离屏检查未创建系统窗口、没有真实输入或系统捕获。
- CUA 在真实开发版、非首个 Win / libraryId=3 的旧 R 历史中展开过程及首个 both 详情，缩略图实看主题紫色圆角柔光箭头；共用大图 233% 同样显示新样式，Esc 关闭后焦点回原缩略图，原图仍为三行 QA 内容。没有新 Run、TextEdit 操作或新增权限。
- 本轮通过范围为 renderer 样式预览与原生离屏绘制；没有重验新样式的外部窗口层级、生命周期或静止原生改色。下列 R、H3 及更早验收保持原样，drag 未通过的限制保留。

## Agent 纯箭头持久租约与主动隐藏（2026-10-13）

- 当前契约为精确尖端的纯紫白箭头、nonactivating NSPanel、有界自身 AppKit 泵及 main 心跳持久 Run 租约。已知同窗 orderChanged 才可透明撤下、复验并重排同一面板，150ms / 滚动一秒 4 次上限；未知身份 / 元数据、前台漂移或超限关闭。hidePointer 仅收当前 Run 视觉，保留共享、观察及输入权限边界；跨 Run pending 清理与未知关闭门禁保留，详见[鼠标意图指示器](agent-computer-use.md#鼠标意图指示器2026-10-12)。
- 最终 R `d88da41d-aeef-40ee-8d48-8f773ba3c1dd` 只使用开发版、非首个 Win / libraryId=3、本机 macOS MinIO 和自有 TextEdit QA 文档，receiver 仍为 TextEdit415 / macOS25F84。10 工具 completed、5 张独立目标图；三次双击各 4 事件 dispatched / committed / release confirmed，终态后约 68 / 49 / 140ms 开始独立 AX 采样，确认 bravo(43,5)→charlie(49,7)→bravo(43,5)，确认真实消费。
- R 同 helper53434 / panel3085 跨前两次双击更新，表面元数据 x=376→416，存活 20.579s；hidePointer 19ms 返回 closeConfirmed=true，原生 cancelled 及 OS 缺席均确认。第三次动作新建 helper53498 / panel3094，持续 10.608s，Run 结束后 5.816ms 原生退出且 OS 确认缺席。两张自有面板 PNG 实看只有纯箭头；权威汇总 `/tmp/omniflow-order-repair-52441-8f113c4_/final-readonly-aggregate-52441-R.json`。
- R 六次 order_changed 恢复全部成功，耗时 8.238～8.522ms；安全排序样本 630/634 与 321/323，六次失序均在目标下方后恢复，不能记为 100% 安全排序。helper 前台样本为 0，三次输入诊断均目标后台、前台 / 物理指针端点未变；整段有用户活动、指针变化与前台切换，不归因或扩写为全过程零干扰。
- H3 `d84cbcaf-951a-44f4-9b1a-dcb81f505760` 已实看 observe / input / observe 同组、drag 紧凑行；前置缩略图 / 共用大图为纯箭头，大图 233%→223%、Esc 与焦点回缩略图通过，后图无继承。两份 673×439 原 PNG 的 SHA-256 未改，证据 `/tmp/omniflow-persistent-H3-preview-verification.json`。该展示验收不证明原生 drag 消费。
- drag 未通过：中间 NSPanel 版本 M `a875b9cf-f634-4078-8719-461bf92517cc` 视觉与 11 事件共存但 AX 为 42,0，N / N2 无视觉对照仍为 42,0 / 43,0，不能只归因持久视觉或宣称视觉无影响。O2 `aee37158-9441-4091-ad5e-212418c01c3f` 精确尖端 + 非零配对编号的 11 事件已投递及释放，8.9s 后 AX 仍为 43,0、无后续输入；编号修复未证明消费，最终层序恢复版本未重验 drag。早期 P 虽三次双击 AX 成功，图案输入中退出并重建，不计持久生命周期通过；R 才覆盖最终修复后的同窗复用 / hide / Run 收口。
- 全量 lint 通过；全量测试 493 文件 / 5682 项通过、3 文件 / 7 项沿用跳过；编号修复后的原生相关 3 文件 / 98 项与 ESLint 通过；其后最终层序恢复另补 1 个原生协议专项、双架构 typecheck 与局部 ESLint 通过。层序修复后串行最终 build exit0，日志 `/tmp/omniflow-persistent-final-test-20261013.log`、`/tmp/omniflow-persistent-final2-{lint,native-tests}-20261013.log`、`/tmp/omniflow-persistent-R-final-build-20261013.log`。未发布或推送。
- 取消 / 换窗 / 失联 / EOF / 父退出及跨 Run 未知门禁仍以源码与自动验证为据，本轮 GUI 只验正常 Run 收口；亮暗 / 窄窗、多显示器 / Space / 全屏、签名包及其他 receiver 未验。下列 C / C5 / E 历史保持原样，只证明当时输入前关闭图案的隔离方案。

## Agent 完全访问与两处鼠标提示（2026-10-13）

- 完全访问现在自动授权六个可信内置电脑工具的规范已准备动作，包括首次 `observe/read` 与切换窗口；沿用 frozen registry identity、main prepare / seal、单窗能力、TTL、receiver、OS 权限及提交结算。ask / group、deny、插件冒充、缺准备动作及旧整屏 action 不扩大权限。直接修正会话模式，没有新增 dev 放权变量。原生图案预告延长为 900ms，仍等待视觉进程实际退出再复验 / 输入。
- renderer 从可信 ToolRun 的规范 action 派生前置图上的「AI 计划」：同 Session / Run / library、target / observation 精确匹配；V2 点击及右键 / 双击 / 拖拽有坐标时显示，AX-only V3、快捷键等不猜位置。缩略图 SVG 与共用大图临时 canvas 不改原 PNG、附件或模型输入；隐藏、切作用域、卸载、迟到与异常均有界清理。
- 真实 E Run `d14366fb-5e86-4392-b5d1-fb230bb13e2e` 在开发版 Win / libraryId=3、本机 macOS MinIO、gpt-5.5 / medium 与原 QA Session `8d93fc2e-9ac7-4987-9e6a-bf06133aa8b8` 中，通过 UI 选择完全访问并从 Composer 提交。24s 完成 `windows → observe both → 一次 doubleClick(70,53) → observe both`；四工具均 completed、permissionBehavior=allow、approval_status=null，没有共享卡或额外交互确认。两图均精确 TextEdit QA 单窗、673×439；双击为4事件、dispatched / committed / confirmed，独立 CUA AX selectedText=`bravo`，三行正文未变。
- 实看 observe / input / observe 同组，双击为紧凑操作行。前置缩略图和聊天共用大图均显示紫色箭头、白边及「AI · 双击计划」；大图233%→223%缩放、Esc关闭与焦点回缩略图通过。收起前置图后打开后置图，没有继承旧计划。历史 D2 unknown 右键前置图也可显示「AI · 右键计划」，失败详情仍独立，不显示成功操作行；没有重新发送右键。两份托管原图在预览前后的 SHA-256 一致，实看不含计划箭头。
- E 的自有图案面板用精确子进程 / 内核启动身份、唯一面板 ID 与几何约束的只读 SCK 检查确认：仅捕获独立面板自身93×40 PNG，实看紫色箭头、白边和「AI · 双击」；紫色979像素、白色348像素、邻紫白边339像素，首见后198.034ms完成。5644次目标元数据采样全部匹配，面板26/26次 layer0、目标内且层序安全；面板首次缺席至输入 helper 首次出现相隔272.449ms，未观测重叠，最终均缺席。前台和物理指针采样端点相同。这些不证明遮挡后的合成桌面可见、持续零干扰或 Node exit / close 回执；目标被覆盖时图案仍随遮挡，符合用户选择。证据 `/tmp/omniflow-panel-pixels-29457-0rL34a/final-readonly-aggregate-29457.json`，正式 Run 的白名单证据及两原图位于系统临时目录 `omniflow-gui-evidence-oct13-nku0996u/`。
- 最终 `npm run lint` / `npm test` / `npm run build` 全部 exit0：493文件 / 5625项通过，3文件 / 7项沿用跳过；测试开始11:51:51，耗时46.53s。全量发现并修复 Fast Refresh 共享导出位置、测试只读属性构造，以及工具说明变长后旧上下文测试窗口过小；后者改为按实际首轮估算推导测试预算，仍验证第二轮溢出且工具零执行，生产预算不变。最后两测试文件的 ESLint 分别通过，独立 review 未发现剩余问题。日志 `/tmp/omniflow-pointer-access-final-{lint,test,build}-20261013.log`。构建与开发启动串行，没有发布或推送。
- QA文档已关闭、正文未修改，面板观察器已退出；开发版与原本机 API / 容器保留，开发版停在 E 的计划缩略图便于查看。亮暗主题切换、窄窗、多显示器、全屏 / 其他 Space、签名安装包及其他 receiver 版本没有在本轮补验；生产名单仍为 TextEdit415 + macOS25F84，既有其他App AX能力不等于支持新定向手势。

## Agent 真实 GUI 与图案图层复验（2026-10-13）

- 解锁后只使用开发版、Win / libraryId=3、本机 macOS MinIO 和自有可丢弃 TextEdit 三行文档；未启动旧安装版、访问第一个资料库或新增系统权限。真实任务均由 Composer 提交，Session `8d93fc2e-9ac7-4987-9e6a-bf06133aa8b8`；每个 Run 重新发现窗口、首次观察走标准共享批准。生产 receiver 仍限定 TextEdit 1.20 / build415、macOS 26.5.2 / build25F84。

| Run | 实际结果与验证范围 |
| --- | --- |
| A `dd2447cf-5b07-42c5-be81-595501cb55b7` | Command+A 全文选中；内部保存图与独立 CUA AX 一致，事件 / 释放确认。交互创建到提交 108.960s，正常完成，超过旧 30s 通用超时。 |
| B `eaa2d1fe-9120-4bdc-b55c-e450622301be` | 双击只选中 `bravo`，内部图与独立 CUA AX 一致；旧图案守卫只透明注册后关闭，不计图案显示通过。 |
| C `ecea607c-6445-42d3-bdef-158b3624e821` | 模型估计终点 `(229,53)`，实际选到 `alpha bravo charlie delta echo fo`；事件成功，但精确选区失败，核验选择停止。 |
| C2 `31b64182-5923-47a2-985b-d6ab5912bfbc` | 校准终点 `(181,53)`，11 个事件及释放投递，前后保存图完全相同，独立 AX 仍为旧长选区；不计消费成功。 |
| C3 `8a61a7ed-fa4a-4a00-9fd8-ac7b31beae5b` | 内部 ArrowLeft 折叠旧选区后新观察再拖拽；正文未变，拖拽前后图仍完全相同、独立 AX 无新选区，核验停止。排除旧选区为唯一原因。 |
| D `5d45bedb-eaa8-4cae-8911-0c1026317538` | 右键仅一次，unknown / commit_unknown、释放 confirmed；后续 AX 含菜单角色，inputReady=false / 能力为空，未重放或选菜单。单窗保存图不包含另窗菜单，稍后独立 CUA 未复现菜单可见，不能宣称独立菜单像素验收通过。Escape 仅由验收者清理自有测试文档。 |
| C4 `042b77b0-3d53-4b04-8f2b-2a5e55e6ec7a` | 诊断时精确终止自有 `--window-indicator` 子进程，保留内部输入路线；ArrowLeft 后拖拽恢复选区，独立 AX 为 `alpha bravo charlie delta `（末尾一个空格），正文未变。视觉进程身份消失早于后续输入启动 247.598ms，但非严格 NOTE_EXIT，且即时 TERM 缩短了预告；仅支持图案并存相关性，不计正式图案 / 自主视觉坐标精度通过。 |
| C5 `d29a6790-cee8-43c3-a52c-9a5d4167aad5` | 正式隔离版本 completed：内部 ArrowLeft 折叠旧选区后新 both 观察，拖拽 `(9,53)` → `(181,53)` / 300ms，再新 both 观察；两动作分别 2 / 11 个事件，均 dispatched / committed / confirmed 且匹配最新观察。内部 PNG 与独立 CUA AX 均为 `alpha bravo charlie delta `（末尾一个空格），正文未变；标准交互创建到提交 153.915s，正常完成。只计校准坐标的正式选区闭环，不改写 C 的模型自主终点估计失败。 |
| B2 `df19aac0-7aa2-443a-b809-9d035a0a90c2` | 正式版本 completed：前后新观察包围恰好一次 doubleClick `(70,53)`，4 个事件、dispatched / committed / confirmed。内部后图实看 `bravo` 蓝色选区，独立 CUA AX selectedText=`bravo`，正文未变；较晚独立截图没有明显蓝色，不计独立选区像素通过。observe / input / observe 同组，双击为紧凑无详情操作行；标准交互创建到提交 127.680s，正常完成。 |
| D2 `00725cdf-67a6-4390-9097-7acaa5db05a8` | 正式版本 completed：仅一次 rightClick `(70,53)`，Tool failed / unknown / commit_unknown、release confirmed、retryAllowed=false；后 both 的 inputReady=false / availableInputOperations=[]，AX 含 9 个 Menu 与 62 个 MenuItem，未重放或选菜单。独立 CUA 立即确认真实菜单 AX 与菜单像素，正文未变；内部前后 PNG 相同且只有原文档，不含另窗菜单。未知右键独立保留失败详情，前后 observe 分为边界，未展示成功紧凑行；Run 终态自行刷新。验收者仅用 CUA Escape 清理自有 QA 菜单，独立 AX 确认菜单消失，清理不计 Agent 能力。 |

- A 的运行前共享卡、运行中交互卡及终态画面自行刷新，无需用户点击开发版。连续 observe / input / observe 同组，成功快捷键只显示紧凑操作行；缩略图展开、点击进入聊天共用大图、缩放、Esc 关闭及焦点回缩略图通过，保存图片只含获准 TextEdit 窗口。快捷键不生成指针图案。
- C5 的 observe / shortcut / observe / drag / observe 五工具同组，两成功操作均为紧凑无详情行，终态无需点击开发窗刷新；idle 展开详情及缩略图后，共用大图实看仅含获准 TextEdit 单窗 673×439，Esc 后焦点回缩略图。缩放沿用 A 的实测范围，本轮未重测。
- 旧“必须原始 z 数组严格相邻”守卫误拒绝了 TextEdit 的 66×20 标题栏附属窗口。修后只允许元数据完整、普通层且与整个图案表面完全无正面积交集的夹层，同 PID 不豁免；首帧与 25ms 循环共用同一策略。C2 / C3 实际面板普通 layer0、完整位于目标内、在目标上方及 Codex 下方，安全顺序样本分别 41 / 41、42 / 42，首末存活跨度约 1132ms / 1151ms，动作后移除。D 最后出现失序样本，约 42.81ms 后面板移除。这些是图层与生命周期证据，不冒充已实看有色图案像素。
- A / B / C / C2 原生事件诊断的前后台、物理指针采样端点未变。C3 的图案采样指针端点发生变化，不作来源归因；所有图案样本前台均为 Codex，没有变成 helper。短采样不证明持续零干扰。C2 / C3 未通过说明仅有 `ignoresMouseEvents` 和事件投递回执不足以证明 AppKit 拖拽消费；正式隔离后的校准选区闭环由 C5 验证，不能用 C4 代替。
- 图层修复后的统一 lint / test / build 均 exit0：491 文件 / 5516 项通过，3 文件 / 7 项沿用跳过；测试开始 10:03:58、40.19s，build 串行重建 universal helper。原生纯策略专项与独立只读 review 未发现可行动问题。日志 `/tmp/omniflow-indicator-stack-final-{lint,test,build}-20261013.log`；该门禁尚不覆盖随后预告生命周期隔离改动。限定 GUI 证据由 `/tmp/omniflow-gui-evidence-oct13.py` 导出本 Session / Run 的白名单状态及获准测试窗口 PNG，图层记录 `/tmp/omniflow-indicator-observe-20261013-i1r3E8/`；不导出凭据、其他会话或其他窗口截图。
- 正式隔离修复改为 350ms 预告后等待真实 exit / close，再完整复验后输入；shown=false 的已启动子进程也必须收口。独立 review 补上 ready 前取消提前放开串行队列、以及关闭未确认后换 Run 可绕过残留面板的缺口：原 main runtime 保留指针门禁至进程重建，旧封存动作、新观察、重新批准、Run 释放与迟到退出均不能清除，文字 / 滚动 / 快捷键保留。3 文件 / 407 项专项、四文件 ESLint、TypeScript、diff 检查通过；源码与文档独立复核未发现剩余可行动问题。
- 隔离修复最终统一 lint / test / build 均 exit0：491 文件 / 5539 项通过，3 文件 / 7 项沿用跳过，测试开始 10:52:42、35.68s；dev 停止后串行构建，日志 `/tmp/omniflow-indicator-close-final-{lint,test,build}-20261013.log`。C5 / B2 / D2 使用此正式版本，不由 C4 或旧 5516 项结果替代。
- C5 / B2 / D2 的只读面板采样存活跨度分别为 361.103ms / 369.044ms / 333.330ms，完整采样分别为 14 / 14、14 / 14、13 / 13，layer0 / withinTarget / safeOrder 均为 true（各 4 个写出状态帧不代表全部采样）；TextEdit 66×20 标题栏夹层与整个面板无交集。视觉 helper / 面板首次缺席到输入 helper 首次出现分别相隔 229.161ms / 236.131ms / 250.386ms，无观测重叠。D2 从首次出现到首次缺席为 361.109ms，不能用首末采样跨度判断 350ms 预告不足。采样前台为 Codex，指针两个端点相同，最终面板为空、7 个精确开发版 helper 均已采到缺席。这些记录不证明 Node 实际 exit / close、已实看有色图案像素或持续零干扰；真正关闭 barrier 由正式源码与上述自动门禁、独立 review 核对。白名单状态及 PNG 位于本机系统临时目录的 `omniflow-gui-evidence-oct13-nm67lhcs/`（C5）、`omniflow-gui-evidence-oct13-oh7m9g_4/`（B2）和 `omniflow-gui-evidence-oct13-_5cecc40/`（D2），图层记录及最终聚合位于 `/tmp/omniflow-indicator-observe-20261013-i1r3E8/`。
- 验收者关闭未修改的唯一 QA 文档后，独立 AX 返回 noWindowsAvailable；自有观察器与原生日志采集均已停止，开发版及本机 API / 容器保留。此清理不计内置 Agent 能力。
- 亮暗主题 / 窄窗、多显示器、全屏 / 其他 Space、签名发行包、其他 receiver 版本及 Windows / Linux 未验；受控坐标成功不抹掉 C 的模型自主终点估计失败。

## Agent 鼠标意图指示器（2026-10-12）

以下保留 2026-10-12 锁屏时的阶段结果；解锁后的真实 GUI 与修复范围见本页 2026-10-13 复验。

- 按用户选择采用“贴在目标窗口上，随窗口遮挡”：main runtime 在正式已批准的 `computer.click` 与右键 / 双击 / 拖拽提交前显示紫色箭头、AI 操作标签或静态拖拽路径。图案不移动物理鼠标、不输入、不激活、不置顶；快捷键 / 文本 / 滚动不虚构指针位置。普通层 nonactivating NSPanel 透明注册后复验紧邻目标的 z 顺序，再绘制；目标 / 显示器 / 顺序漂移时关闭，不追踪过期冻结坐标。视觉租约仍由原 Run 共享 owner 持有，没有新 renderer 输入 IPC 或执行状态源。
- adapter 新增 54 项回归，覆盖严格请求 / ready 回执、1 秒启动预算、3 秒总寿命、EOF / TERM 与 300 毫秒硬收尾、取消 / 迟到 ready / 超限 / EPIPE；runtime 新增 12 项回归，覆盖正式执行时机、AX-only 中心 / 冻结图片映射、350 毫秒预告及其后窗口 / owner / TTL / receiver 复验、取消 / Run 释放、视觉失败与 unknown 清理。原生纯协议专项额外通过；TS 三文件共 384 项及 native / build 接线独立只读 review 未发现可行动问题。
- 原生幕后夹具在 macOS 26.5.2 / build25F84 验证 ordinary layer 0、目标上方相邻排序及面板非 key / main，采样前台没有变成 helper。ScreenCaptureKit 独立目标截图的 100×100 像素全部为目标背景，图案像素为 0；不把另窗面板混入模型图片。EOF 39ms、SIGTERM 4ms、额外输入 4ms、移窗 37ms、隐藏 130ms、ready 后约 2964ms 自灭，全部无残留；旧冻结窗口返回 shown=false。它们是采样结果，不证明连续零延迟、所有层级动画或全屏 / 其他 Space 兼容。
- 图案 click / rightClick / doubleClick / drag 四张 PNG 已以实际 WindowIndicatorView 导出，点击及拖拽图经视觉检查。证据位于 `/tmp/omniflow-indicator-layer-ryBM9K/acceptance.json` 与 `plan-*.png`。成功实机证据对应窄窗标签避让后的实现；随后仅将父启动身份读取收敛为一次冻结，最终源码已重新编译并通过原生纯专项，但只读检查确认电脑已锁屏（`screenIsLocked=true`、foreground=loginwindow，见同目录 `lock-state.json`），故没有重跑该轮实机夹具。
- 最终 `npm run lint` / `npm test` / `npm run build` 均 exit 0：491 文件 / 5516 项通过，3 文件 / 7 项沿用跳过，测试开始 23:16:43、耗时 30.56 秒。构建串行完成并重建 universal helper，日志为 `/tmp/omniflow-indicator-final-{lint,test,build}-20261012.log`。本轮恢复原本机 PostgreSQL / MinIO 容器并启动 API，无数据库结构变更，没有新增系统权限。
- 开发版真实内部 Agent 的新 `computer.input` Tool GUI 流程尚未完成：电脑操作 inventory 超时，原生只读检查确认锁屏，未绕过锁屏或启动旧安装版。原生 TextEdit 四动作与图层夹具结果不能代替这一门禁。解锁后只用开发版、Win / libraryId=3 和本机 macOS MinIO，以本轮可丢弃 TextEdit 文档检验快捷键 / 双击 / 拖拽消费、最后右键 unknown 不重放、操作行分组 / 共享批准 / 缩略图 / 大图及图案遮挡；亮暗 / 窄窗、多显示器、签名包及 Windows / Linux 仍未验收。

## Agent 后台快捷键、右键、双击与拖拽（2026-10-12）

以下为当时原生源码与夹具验收，最新内置 Agent GUI 结果见本页 2026-10-13 复验。

- 新增独立 `computer.input@1` 四动作，沿原 main-only 单窗授权与一次性观察，不扩大旧 `computer.click` 或历史共享许可。自动化验证新审批 `inputOperations`、both / ax / screenshot / focus 能力交集、字母数字 Command / Control 要求、图片像素到 Retina / 负窗口原点的 points 映射、100～1000ms 不同起终点拖拽、sealed request、Run / owner / TTL 漂移，以及真实 builtin Tool → registry capability → broker → runtime 的提交结算。原生协议与 fake-child 测试验证首发前零投递、每种部分发送边界的唯一 up、同 PID 换窗 / 重启不释放到另一接收者、SIGTERM 退出宽限、坏回执及迟到成功不覆盖 unknown；它们不证明应用消费。
- 独立 AppKit 夹具实际走 NSEvent / CGEvent / 单次 PostToPid，原公开坐标路线虽然进程收到事件，但 local point 在窗口外且 NSView 未收到。补充 private `CGEventSetWindowLocation` 后，`/tmp/omniflow-input-qa-UV0D47/` 的接收记录确认真实 rightDown / rightUp、doubleDown 和 Command+B 业务计数；首次拖拽被用户输入中断，唯一 cleanup up 且 tracking=false，只计部分执行。新夹具 `/tmp/omniflow-input-qa-WErAxX/drag.log` 完整拖拽圆点从 `(140,150)` 到 `(300,210)`，10 条事件含 8 次真实 MouseDragged、1 次 up，目标后台。`cancel.log` 在新动作 down 后主动 SIGTERM，unknown / cancelled、eventCount=2、releaseSent=true，leftUps 恰好增加 1、tracking=false，未跳向未执行终点。`focus.log` 同进程第二窗变成 key window 后，原窗 focused_window_mismatch / operations=[]、零派发。夹具不证明任意 AppKit / Electron / 浏览器兼容。
- 持续回归需分别核对目标未置前与物理指针、实际业务前后效果；在目标改变前台、物理 modifier / 鼠标按住、同进程切窗、secure focused element、原窗最小化 / 销毁、菜单 / sheet 出现、首发前后取消和权限撤销时只执行允许的释放收尾，不重放 unknown。短手势端点日志不等于整个回调期间持续隔离。菜单等新表面不自动属于原单窗许可，不能把“打开菜单”计为菜单选择通过。
- TextEdit 1.20 / build415、macOS 26.5.2 / build25F84 的生产 profile 为 `textedit-415-25f84-v1`，其他 App 或系统 build 不自动放行；开发夹具 `appkit-fixture-v1` 保留独立实验资格。最终 helper 实际确认 Command+A 选中全文、双击得到 selectedText=`bravo`、拖拽得到 `alpha bravo charlie delta`，三项序列与释放回执通过。右键确实打开上下文菜单，但新递归临时表面 guard 在序列边界中止，回执为 unknown / transient_ui_active、eventCount=2、releaseSent=true，不能计作 dispatched / committed 或菜单选择通过；没有重放。独立菜单 gate 场景返回 unknown / focused_window_mismatch、eventCount=2、releaseSent=true，紧邻只读 readiness 为 false / transient_ui_active / operations=[]；延迟 probe 已在菜单关闭后，不计为活动菜单拒绝证据。证据位于 `/tmp/omniflow-window-input-textedit-20261012/acceptance.txt`、`native-window-input.log` 与 `final*.receipt.json` / `menu-gate*.receipt.json`，与既有 TextEdit AX 文字 / 页滚动的证据分开。
- 最终 review 发现并修复释放未确认后可借新观察再次输入的缺口：门禁由原 main runtime 按 Run 持有，阻断后续四动作的 prepare / execute，新观察、旧封存动作、旧共享批准及换窗重批均不能绕过；保留观察和 AX。正常及迟到 `releaseRun` 清理不会复活门禁，也不会把 unconfirmed 改为系统释放确认。新增 9 项回归，修后专项 5 文件 / 427 项通过；root 复核新门禁、sealed/broker 回归与文档，未发现剩余代码问题。
- 修后全量 `npm run lint` / `npm test` / `npm run build` 均 exit 0：489 文件 / 5449 项通过，3 文件 / 7 项沿用跳过，测试开始 22:43:14、耗时 33.38 秒。build 已重建 arm64 / x86_64 universal helper；开发进程未启动，构建与 dev 串行。最终日志为 `/tmp/omniflow-window-input-release-final-lint-20261012.log`、`/tmp/omniflow-window-input-release-final-test-20261012.log` 与 `/tmp/omniflow-window-input-release-final-build-20261012.log`；此前 5440 项是门禁修复前的记录，不代替本次结果。本轮仅本地提交，不推送或发布。
- 本轮验收使用可丢弃夹具与 `/tmp` 新 TextEdit 文档，未访问任何资料库，没有扩大系统权限；尚未通过开发版真实内部 AI 的新 Tool GUI 回归、亮暗 / 窄窗展示、签名安装包或 Windows / Linux。后续 GUI 必须只用开发版、非第一个资料库，Win / libraryId=3 可用时优先使用并连接本机 macOS MinIO。

## 工作区绘制与交互等待修复（2026-10-12）

- 本轮修复了两个源码问题：可见 `AgentWorkspace` 在没有 Session / Run 时注册 main-owned 绘制租约，并在隐藏、作用域变化、导航、崩溃、销毁和退出时释放；`interaction.request` 使用可信内置 registration identity、独立 30 分钟等待期限、30 秒 settlement grace 以及 broker Tool `AbortSignal`。普通 Tool 的 30 秒默认行为未改变。
- 自动化覆盖工作区注册的可信 frame、替换、迟到 token、导航 / crash / destroy / shutdown、与 Run / 窗口截图引用计数共存，以及交互提交、过期、stop、owner release、创建竞态、broker 超时和冒充 Tool 身份。定向 8 个测试文件 295 项通过，TypeScript、相关 ESLint 和 `git diff --check` 通过。
- 独立 review 发现并修复交互已过期落库、异步回执迟到期间停止的终态缺口：保留 `expired / failed`，按同 owner / 库 / Session / Tool 的持久化记录补齐 result / finishedAt，不覆盖已有结果或放宽 Store CAS。补充立即停止、超过 broker 6 秒取消预算及 broker 超时取消回执迟到断言；13 项交互定向与 `tsc --noEmit` 通过。工作区绘制专项独立 review 未发现问题，真实 React layout effect 采样确认 scope 切换顺序为旧注册清理 → owner release → 新注册。
- 修后统一 `npm run lint` / `npm test` / `npm run build` 均 exit 0：485 个测试文件 / 5282 项通过，3 个文件 / 7 项沿用跳过，测试开始 16:35:48、耗时 27.26 秒。最终日志为 `/tmp/omniflow-workspace-interaction-final-lint-20261012.log`、`/tmp/omniflow-workspace-interaction-final-test-20261012.log` 和 `/tmp/omniflow-workspace-interaction-final-build-20261012.log`；独立复核未发现剩余问题。开发进程已停止，构建与 dev 串行；本轮仅本地提交，不推送或发布。
- 本轮未新增 GUI 真机验收；运行前键盘焦点、idle 画面是否拿到 compositor 最后一帧、签名安装包、其他平台和发行环境仍不由自动化结论覆盖。此前 SCROLL4 的 30 秒超时作为历史记录保留，不代表修复后的内置交互行为。

## Computer Use 阶段审查与提交（2026-10-12）

- 本轮审查覆盖原生窗口身份 / 单窗捕获 / AX 写操作、Run 与 sealed binding / 取消结算、第一方控件桥、Provider / SQLite / IPC 投影，以及分组、AX 与图片预览。确认并修复两处问题：模型过滤后的文字工具拒绝路径仍持久化 / 续轮发送输入正文；合法候选的完整 JSON 超过 64 KiB 导致整次观察失败。修后独立复核未发现新增问题。
- 隐私回归同时覆盖 `computer.setText` / `computer_setText` 被非视觉模型过滤后的 SQLite、IPC 和同 Run 续轮正文去除、prepare / execute 零调用，以及来源冒充 / 独立别名不升级权限。历史拒绝别名的 renderer 投影也去除正文与伪造动作，不新增内置来源标记；旧输入不进入新 Run 的历史事实或摘要，无需修改真实 SQLite。原生纯数据回归覆盖深路径、中文 / 转义、scope / 窗口元数据、严格输出边界和摘要叠加，超限仍返回完整候选前缀并标记截断。
- 修后统一 `npm run lint` / `npm test` / `npm run build` 均 exit0：480 文件 / 5191 项通过，3 文件 / 7 项沿用跳过，测试开始 15:13:38、28.71 秒。专项 audit / orchestrator 162 项、renderer 36 项、原生纯策略 3 项及 arm64 / x86_64 完整 Swift typecheck 通过；独立 `tsc --noEmit` 通过。全量日志为 `/tmp/omniflow-stage-review-final-{lint,test,build}-20261012.log`。开发进程已停止，构建与 dev 串行。
- 本地按原生模块（`ce084fe`）、Agent 执行 / UI（`e2b6b95`）及文档分批提交，不推送。该批未新增 GUI 验证，之前本机开发版 Win / libraryId=3 的真实验收范围保留，不扩大为任意 App 或持续指针隔离。当时留下的运行前 / idle 后台绘制及 `interaction.request` 通用超时，后续源码修复见本页“工作区绘制与交互等待修复”；签名安装包、其他系统 / 架构真机、通用快捷键与拖拽仍未验收或未实现。

## Agent owner Run 后台绘制（2026-10-12）

- 为真实active Run在started前取得自有owner绘制租约，与获准自有共享目标共用一个WebContents引用计数manager；不新增renderer状态 / 续期IPC / 系统输入或共享许可。Run abort同步归还引用，终态 / 启动异常 / owner释放 / shutdown清理；销毁 / renderer crash清timer与监听，live crash恢复原值。最后引用归零后250ms有界绘制收尾再恢复原设置，新获取取消pending恢复并沿用原值，迟到回调不影响替代contents。它只提供绘制机会，不保证React终态或compositor最终帧ACK。
- 专项lease / runtime / orchestrator共467项、定向lint与tsc通过，独立只读复核未发现新增问题。统一lint / test / build均exit0，480文件 / 5184项通过、3文件 / 7项沿用跳过，27.80秒；日志 `/tmp/omniflow-computer-owner-render-{lint,test,build}-20261012.log`，build与dev串行。全量后补充启动失败资源清理断言时，发现frozen broker不可spyOn；仅测试改用真实注册生命周期核对，最终orchestrator147项、该文件lint / tsc均通过，生产未变，未签名或发布。
- 修后dev在发送任务之前仍存在旧帧与键盘焦点初始化问题，用户短暂点击开发窗口 / Agent输入框后才完成GUI提交；该阶段尚无active Run，不计入owner Run租约的覆盖。TEXT3 / SCROLL4启动后，正式首个共享批准卡、进度、等待核验卡与终态均自行更新，无再次人工刷新。SCROLL4结束后展开AX及点击缩略图，AX状态已更新为大图控件，但后台截图仍停留旧帧；idle已恢复默认节流，不计active Run回归，也不能称所有阶段绘制均解决。本轮未为idle预览新增租约。
- SCROLL4末尾`interaction.request`出现可见等待卡，但未提交，36.012秒后被broker默认30秒执行超时及6秒取消收敛中断，Run随后completed。准确错误为“工具 interaction.request 执行超时”，不是交互自身30分钟TTL。只读定位确认工具未声明timeoutMs，requestInteraction闭包沿外层Run signal等待，未使用broker替换的tool signal；待独立修复host-only等待预算与取消传递。本轮不计交互提交通过。

## Agent 局部 AX 观察（2026-10-12）

- 按用户安排停止自有 dev，锁屏期间只写代码和运行自动检查；未调用 CUA、捕获屏幕、输入或触发系统权限，完成后不自动启动开发版。
- `computer.observe.focus` 以最新有效的原生控件 ID 为锚点，读取自身或最多三级父区域；精确窗口 / Run / owner / TTL / 单次消费、完整原生指纹及父链复验保留，旧helper、越界、身份漂移或取消拒绝，不退回全窗。局部完整不升级全窗完整、匿名唯一标签或坐标权限，不混全窗第一方控件；both 图片仍为同一获准整窗。
- 自动验证覆盖 focus schema、scope越权 / 过期 / 已消费 / Run释放 / 窗口变化、区域回执 / 候选前缀、锚点指纹 / secure / web父链、绝对路径 / 深度 / 时间预算、跨区域或模式的diff baseline、Provider全量及预算缩减下的范围信息、旧结果兼容和AX局部标签 / 展开生命周期。原生纯策略和mock仅验证契约，不能替代实际AX效果。
- 最新统一 `npm run lint` / `npm test` / `npm run build` 均exit0，独立 `tsc --noEmit` 通过；480文件 / 5156项通过、3文件 / 7项沿用跳过，测试开始12:39:44、24.80秒。日志 `/tmp/omniflow-computer-focus-final-{lint,test,build}-20261012.log`；构建已重建arm64 / x86_64 universal helper，未启动dev、签名或发布。工具说明增长触及既有小上下文fixture边界，精简windows / observe重复表述后全文件与全量回归通过，没有增加预算或放宽断言。Provider历史观察沿约1024tokens单项预算保留范围，损坏/不足预算仅省略该条事实、不阻断当前Run。
- 解锁后仍只用开发版及win / libraryId=3 / 本机macOS MinIO。WebStorm AX1 Run `5547e177-f1bd-4fb6-924f-6b11a8adf672` completed：windows + 4 observe，无写动作。全窗125控件 / 摘要截断；以 `agent.types.ts`（`src/shared/agent`）准确AXRow为锚点，focus自身得到同名AXRow / AXStaticText共2控件、233 UTF-8 bytes且摘要未截断，与独立CUA一致。上溯2级和1级各96控件、摘要仍截断，和全窗按label / role / operations比较新增0，不计找回漏扫或修复“结构”按钮。四次scopeScanComplete均false；局部candidateScanComplete / coordinateClickReady均false，新ID逐观察轮换。最后both保存的2048×1058原图实看仅含整WebStorm获准窗口，不是局部裁图或整显示器。证据 `run-focus-ax1.json` 位于 `/tmp/omniflow-computer80-evidence-20261012/`。
- 计算器 CLICK2 Run `2a606291-4eed-4b54-8318-5c9871546d4b` completed：8工具，5次AX-only观察和2次V3点击；全窗边栏查询→focus自身→局部新ID点击→重新全窗→focus自身→局部新ID恢复→全窗确认。标签闭环“显示边栏→隐藏边栏→显示边栏”，无imageId，局部摘要均未截断，scopeScanComplete / candidateScanComplete / coordinateClickReady均false。两点击dispatched / committed、axError=0，均引用紧邻局部观察的新ID；目标前后后台、frontmostChanged=false，第1次pointerMoved=true、第2次false，只说明采样端点，不能归因驱动或称全程指针不变。独立CUA确认边栏关闭及原表达式 / 完整显示值保持。首个observe有正式ask / approved持久记录，记录不能识别批准人的具体点击来源。
- 本轮首个共享等待批准和Run终态展示发生后台旧帧，用户点开发版窗口后刷新；现有获准目标绘制租约没有覆盖首个批准等待阶段。停止已完成Run的开发进程后补充owner Run绘制租约，后续统一门禁及输入 / 滚动与审批卡刷新验收另记。WebStorm失效getter仍保持未通过，局部扫描不保证能修复。通用快捷键、右键 / 双击 / 拖动未实现，也未增加系统键鼠fallback或可见假光标。

- TextEdit TEXT3 Run `cc017160-07a7-4b1b-bbab-224bf5462c5b` completed：15工具、14成功；3次focus自身分别签发新正文ID，紧邻的两行Unicode替换、追加、80行替换均dispatched / committed、axError=0，无unknown、不走第一方桥。三写目标前后后台、frontmostChanged=false，pointerMoved依次false / false / true，末次不作归因。没有派发scroll。第15工具focus引用第13观察，而第14观察已经替代它，执行前以`observation_not_latest_or_wrong_window`拒绝；是旧ID安全拒绝，不是TTL或滚动驱动失败。10张图均253×46，保存图与独立CUA确认真实测试窗口被缩至一行高，没有合法页子按钮；验收者仅调整可丢弃窗口尺寸后继续新Run。
- TextEdit SCROLL4 Run `3654ae0c-98ac-41c1-b337-a2bfd771f80a` completed：12工具，前11成功、最后交互超时。局部上溯1层观察→新ID下/page，局部自身观察→新ID上/page，局部正文自身观察→新ID空值replace，三写全dispatched / committed、axError=0、无unknown。7张675×441保存原图逐张实看仅含获准TextEdit整窗；首可见行01→30→01→空白，局部观察仍不裁图。三写目标前后后台，frontmostChanged / pointerMoved均false，仅证明采样端点。局部scopeScanComplete / candidateScanComplete / coordinateClickReady均false，清空后全窗扫描完整。独立CUA读空白与滚动值0，GUI保存并关闭临时文档，磁盘确认0字节；清空计内部Agent成功，保存/关闭仅验收清理。
- 暗色UI实测：TEXT3成功连续observe / setText同组，旧ID失败卡独立；SCROLL4连续observe / scroll / setText同组，失败交互为边界。成功输入/滚动只显示操作行，无详情。局部详情有真实整窗缩略图，“AX · 局部 · 已截断”与“AX · 局部”分别对应摘要；展开说明控件自身/上溯1层与局部扫描不完整。TEXT3缩略图复用聊天大图、缩放按钮与Esc关闭/焦点回到缩略图通过；SCROLL4终态后的大图AX已出现但后台画面旧帧，视觉不另计通过。未覆盖亮色、窄布局或所有历史图片。
- 证据位于 `/tmp/omniflow-computer80-evidence-20261012/`：`run-focus-text3-summary.json`、`native-semantic-focus-text3.json`、`text3-image-paths.json`，以及对应scroll4文件。原输入正文不写入工具参数审计；限定结果不推定WebStorm失效getter、外部step / fraction或任意App兼容。

## Agent AX 优先与长文编辑（2026-10-12）

- 只用开发版、win / libraryId=3、本机 macOS MinIO；通过 CUA 发任务并批准准确测试窗口，由内部 Agent 执行。没有扩大系统权限或要求目标窗口置前。
- AX-only AQ `b4cbdf21-3361-4bad-b466-468aaa285af1` completed：10 个 ToolRun，3 次成功 mode=ax 观察、2 次 V3 语义点击、3 次窗口发现，另有 2 次旧 windowRef 因边栏改变窗口宽度被拒绝，均未派发。真实边栏关闭→显示→关闭、独立 CUA 核对恢复；该 Run 无截图附件。两次点击原生端点均 known / target 后台、frontmostChanged=false、pointerMoved=false；只证明端点。展开组后 V3 点击为无详情操作行；AX-only 详情仅 AX 与白名单控件，展开 AX 可读，没有截图缩略图。
- TextEdit AR `9795bf48-b8d7-4507-b745-a2daf3d9c1f1` completed：6 工具、80 行中文 / emoji replaceText 成功；长文后 textReady=true，能继续定位可见文本区域。唯一 scrollDownPage 实际调用返回 axError=-25205，正确结算 unknown / commit_unknown；Agent 只再观察并停止，未重发。保存图像与独立 CUA 均仍显示文首，不能计滚动通过。文字调用前后目标后台、前台未变，指针端点有变化，不能归因于驱动或称该次指针未变；未知滚动端点均未变。
- 独立文本 AS `67719a66-048b-49c8-a181-bc07ce0b2e0a` completed：8 工具、3 写全 completed，真实长文后两行中文 / emoji 短替换→按冻结选区插入→空值清空。四份保存原图与独立 CUA 一致，插入在第二行末尾；三写 axError=0、目标前后后台、前台和指针端点未变。AR / AS 的7张673×439保存原图逐张实看只含获准 TextEdit 窗口，未包含遮挡窗口或显示器。清空由内部 Agent 完成，验收者 CUA 保存，临时 txt 磁盘0字节。
- AX-only / screenshot-only / both、观察内查询 / 分页与有限变化、V3 strict action、长文可见区域及 UI 可信展示已通过自动化。正式 orchestrator 测试覆盖真实 registry→共享审批→runtime→持久化→Provider：AX-only 无捕获 / 附件读写，screenshot-only 无 AX 扫描且实际附件送 Provider。原生能力与调用采用 fixture/mock，不能据此替代上述真机验证。
- 本批源码门禁 lint / test / build 均 exit0；476 文件 / 4947 项通过，3 文件 / 7 项沿用跳过，universal helper 已编译。日志 `/tmp/omniflow-computer-ax-modes-{lint,test,build}-20261012.log`；白名单 Run 证据 `/tmp/omniflow-computer80-evidence-20261012/runs-aq-ar-as.json`。后续扫描优化的最新门禁与实机结果另记，未签名或发布。
- 后续有界 BFS 与 debug-only 滚动条子控件诊断完成后，停止自有 dev，再执行最新 lint / test / build，均 exit0；477 文件 / 4948 项通过，3 文件 / 7 项沿用跳过，46.61秒。日志 `/tmp/omniflow-computer80-final-{lint,test,build}-20261012.log`，universal helper 重建后仅重启开发版。BFS 生产纯策略回归验证大分支饥饿、原路径解析及节点/候选/文本/层级/子项/deadline预算；诊断纯策略验证固定类别、Enabled缺失门控、跨进程/窗口、web/secure/循环/深度和8次额度。诊断不新增动作能力。
- 最新 WebStorm AT `de4868dc-0a08-4272-aa8d-9c4b02d00489` completed：windows + AX-only query=结构 两工具，totalMatched=0、candidateScanComplete=false；未点击、未截图，独立 CUA 确认 IDE 状态没有改变。BFS 扫描304节点 / 128候选 / maxDepth7，仍有 Role / Actions getter 的 invalidUIElement=-25202；不以 BFS 回归通过推定 IDE 目标定位通过。
- TextEdit AU `88eb4409-69c8-4d4b-847e-100def26fead` completed：6工具、长文replace / clear两写成功，三份673×439单窗原图确认初始空白→80行→空白，CUA核对并保存空文件；没有发送 scroll。两次长文扫描的子控件诊断一致：增页 childKind3 声明真实 AXPress，立即父为同PID、enabled=true的竖轴ScrollBar，父链回到精确获准Window，实际子矩形在window内且parent包含；父矩形超window。箭头及减页子矩形当时invalid。此证据仅用于后续窄页按钮路线，不证明滚动有效。日志与Run证据在 `/tmp/omniflow-computer80-evidence-20261012/`。
- 新 `native-scroll-button-v1` 仅开放真实增页/减页子按钮对应方向的一次 Page operation，冻结父条轴向与真实父/子矩形，观察 / prepare / final 复验，不授press、不发送系统事件。三组纯Swift策略回归、双架构类型检查和TS/runtime定向699项通过，跨层复核未发现问题。统一最新 lint / test / build 均exit0，478文件 / 5035项通过、3文件 / 7项沿用跳过，26.66秒；universal helper已重建。日志 `/tmp/omniflow-computer80-page-final-{lint,test,build}-20261012.log`。全量门禁发现工具说明增长使两项小上下文预算回归提前超限，精简重复说明节省估算225 tokens后修复；未增预算或放宽断言。以下真机结果独立于源码门禁。
- TextEdit AV `138cc46b-dcae-4515-a6c7-22d77c93b6d2` completed（11:39:05～11:40:22），10工具 / 4写全completed、dispatched / committed：空白→80行→只选同截图右侧竖条的native-scroll-button下/page→首可见行01变30→新观察上/page→恢复01→新正文ID清空。验收者逐张实看5张673×439保存原图，只含同一批准窗口。长文后三次观察均candidateScanComplete=false / axTreeTruncated=true，位置派生标签保留真实子矩形而不宣称唯一。4写原生axError0、端点known、target后台、frontmostChanged=false / pointerMoved=false；此窄页按钮路线的真实往返通过，旧ScrollArea unknown和外部step / fraction未通过事实保持。独立CUA读空、保存0字节并关闭临时文档；Tool input不保存text。证据 `run-av.json` / `semantic-input-av.log` 位于上节证据目录。
- Finder AW `1bed1841-87b8-4898-b925-19b363226e8f` completed（11:44:26～11:45:44），6工具 / 2写全completed、dispatched / committed。新建合成目录窗口（40文件 / 3目录），首次AX-only query=视图返回4个准确AXRadioButton / press，无图片；V3点击列表→both保存图确认列头/文件列表→新ID V2点击图标→both保存图确认网格恢复。2张1259×649原图逐张实看只有获准窗口；三次观察partial / AX截断，准确控件可用，不扩大成全树完整或任意IDE兼容。2点击原生axError0、前后target后台、前台与指针端点不变；独立CUA确认图标值1 / 列表值0后关闭新建窗口。仅切换视图，没有打开或修改文件。证据 `run-aw.json` / `native-click-aw.log` 在同目录；没有扩大系统权限、置前目标或使用安装版。

## Agent 第三方简单 / 复杂应用抽样（2026-10-11）

- 只用开发版、win / libraryId=3、本机macOS MinIO；通过GUI让内部Agent执行5个Run / 16工具 / 3写，各Run已结束。用户正常使用Codex，不要求目标置前。本轮仅测试 / 文档，无源码修改，没有重复lint / test / build；沿用下一节最新原生诊断版本门禁。
- 计算器AP `5e3c251a-1fec-4830-b2c1-54c0bf78a7e0`：边栏开 / 关2次点击均committed，3张原图与独立CUA确认往返恢复；该控件后台闭环通过。
- TextEditAM `e789a881-b03c-4852-a9b6-b21198514bcc`：空临时txt替换80行中文 / emoji committed；4张原图与CUA确认写入。长文后文本候选bounds校验拒绝，textReady / scrollReady=false；未完成后续短替换、追加、清空或滚动。验收者CUA清空 / 关闭后临时文件0字节，清理不计内部Agent通过。
- WebStormAO `f06902fb-3792-41ad-acf4-e5afc8ce30e5`：精确发现 / 单窗观察及主要AX界面对应；“结构”按钮无ID，未点击。127个press候选来自Row / StaticText，另1个TextArea声明文字能力；不能说全部无press，也不能据textReady推定输入通过。scrollReady=false，IDE未改。
- ChromeAN / AN2：仅窗口发现，宽查询找到3窗但没有CUA当前W3C测试页标题；未observe或点击，原因未确定，浏览器控制尚未验证。测试标签关闭并恢复原标签；file协议的CUA策略拒绝不计OmniFlow失败。
- AM文字与AP两次点击的原生端点均known / target后台、frontmostChanged=false、pointerMoved=false；8张window原图逐张实看只包含获准窗口。仅端点结论，不声明持续零干扰。外部AX滚动仍未通过。RunID、候选诊断和证据位置见[第三方抽样](agent-computer-use.md#第三方应用抽样2026-10-11)。

## Agent 第一方后台文字与滚动（2026-10-11）

- 最新AL Run `5a6ceebd-2534-40fc-80d5-b75a3877ee5d` completed（本地10:47:24～10:50:00）：19工具 / 9写全部completed、omniflow-control/dispatched/committed。9次原生实时两端known=true / active=false，指针端点均已知且未变；旧活动事件与window焦点仍true，因此不能单独据它们判断前台。10张2048×1058、同target的window原图逐张实看两行中文/emoji替换、末尾追加、清空及上下page/step/fraction三对真实移动与恢复，仅含获准OmniFlow窗口。限定第一方后台闭环通过；不证明全过程持续隔离、同控件并行编辑或其他软件兼容。
- AL结束后独立CUA核对空草稿、任务结束、一个19条computer组；3文字 / 6滚动为无详情操作行，observe展开有缩略图及AX截断标签，缩略图打开聊天共用大图预览并实看同一单窗图像，最后关闭预览 / 收起过程。Tool input未保存text参数。证据副本 `/tmp/omniflow-first-party-native-background-qa-20261011/`、日志 `/tmp/omniflow-first-party-native-background-dev-20261011.log`；临时目录可清理，持久Run / 附件按RunID追查。
- 当前源码接入主窗口固定“Agent 输入 / Agent 对话区域”，source=omniflow-control；沿原共享批准、sealed prepare、一次观察消费和结算，不增加通用桌面输入 IPC，不授第一方press或任意脚本。文本走唯一草稿revision CAS，滚动走已有scroll/follow owner，page=一可视高度、step=40 CSS像素、fraction=真实可滚动范围10%。
- 最终源码门禁 `npm run lint` / `npm test` / `npm run build` 均exit0：475文件 / 4790项通过，3文件 / 7项沿用跳过，测试开始00:54:28、31.14秒。日志 `/tmp/omniflow-first-party-geometry-final-lint-20261011.log`、`/tmp/omniflow-first-party-geometry-final-test-20261011.log`、`/tmp/omniflow-first-party-geometry-build-20261011.log`；定向跨层review 215项通过、未发现问题。build与dev串行，保留原未提交改动。
- 原生实时诊断版本门禁（10:44:53）：lint / test / build均exit0，475文件 / 4826项通过、3文件 / 7项沿用跳过，29.05秒；platform306项、bridge59项及只读跨层review通过。日志 `/tmp/omniflow-native-activity-lint-20261011.log`、`/tmp/omniflow-native-activity-test-20261011.log`、`/tmp/omniflow-native-activity-build-20261011.log`。build前停止dev，完成后仅重启开发Electron。
- AF / AG：真实内部Agent各7工具，第一方输入replace两行中文/emoji、insert追加、replace空值均dispatched/committed；原图实看和独立CUA确认Composer变化与最终空值。window focused=true，不能计为后台通过。
- AH / AI：有效引用被准备态Run guard、临时工具行几何变化依次拒绝，全部在dispatch前。修复复用active Run判定、可信initial preparing归组和31px稳定过程状态占位；不放宽geometry、权限、CAS或unknown分类。AI诊断真实extent增加35 CSSpx、top变化31 CSSpx，身份 / 正文revision未变。
- AJ Run `e46975cf-5b58-4da5-b8e6-7f969342cca5` completed，13工具全部completed：上下page、上下step、上下fraction 6写，回执均omniflow-control/dispatched/committed。7张window原图逐图确认三种单位的真实移动与往返恢复；独立CUA核对完成、空草稿、一个13条computer组、成功滚动无详情、观察缩略图 / AX截断标签与共用大图预览。6写鼠标端点未变，应用前后均active=true，不计后台通过。
- AK Run `6c1ae81e-5c83-45ad-a263-c2bdbb05b0d1` completed，19工具 / 9写全部completed、omniflow-control/dispatched/committed；10张2048×1058 window原图逐图确认三写文字与三对滚动，最终CUA为空草稿、任务完成。用户持续在Codex使用电脑且报告窗口覆盖，但9次事件投影active=true、window focused=true、pointerMoved=false，后台焦点证据未闭环，不能以缓存否定用户场景。
- 为此新增debug-only原生实时端点：无输入固定 `--parent-activity` 读取NSWorkspace当前前台与getppid比较，只回known/active；500ms / 512B、失败unknown，不fallback事件缓存。pre等待后重新核对绑定，post用独立signal，失败不改变回执。遮挡 / window.isFocused仍不足以证明后台，端点也不证明持续零干扰。只用开发版、win（libraryId=3、本机macOS MinIO），仅空草稿合成文字且不提交；第一方滚动成功不代替外部AX page/step/fraction兼容性，后者仍未通过。

## Agent 文字输入、滚动与内部模块（2026-10-10）

- 已实现 `computer.setText` 的 replace / insert / 空值清空，以及 `computer.scroll` 的 up / down / left / right × page / step / fraction；新增 fraction ABI 的全量门禁通过，内置 Agent 验收未完成。仅操作观察内实际声明能力的原生 AX 控件；不使用全局键鼠、剪贴板、焦点设置或任意动作名。page 必须是真实翻页动作，step 必须是对应方向的滚动条增减动作，fraction 移动已确认 AX 数值范围的 10%，三者不互相冒充。
- 独立内部模块由纯 shared computer-use contract、main 单窗 platform facade 和固定 Swift helper 组成；平台不导入 Agent 会话 / 权限 / UI。Agent adapter 继续独占 Run 许可、60 秒一次性观察、私有指纹、附件与提交结算，无桌面输入 IPC，也不增加独立服务或发布包。
- 文字原文只参与 main 私有准备 / 执行 / seal；操作参数审计、SQLite、审批、renderer 事件及后续模型工具历史只含目标、模式与字符 / 字节计数。原始敏感检查保留；用户聊天和获准截图遵循既有规则，可能包含测试文字。普通工具的完整输入不受此投影影响。
- 自动验证覆盖实际 orchestrator / SQLite 的 allow / ask 链、原文执行与公开投影、同长度不同原文 seal、旧点击许可不扩权、操作能力 / 选区 / 可选字段存在性漂移、过期 / 单次观察、取消结算、未知回执不误报成功、非点击子控件的坐标阻断，以及完整稳定扫描中唯一匿名同轴滚动条的签发。
- AXEnabled 窄兼容修复冻结时的全量 `npm run lint` 与 `npm test` 通过：471 个文件 / 4419 项通过，3 个文件 / 7 项沿用跳过；该版本 `npm run build` exit 0，arm64+x86_64 universal helper 已重建，专项 228 项、runtime 138 项、Swift 双架构类型检查和独立 review 通过，临时 AppKit fixture 已编译。历史日志为 `/tmp/omniflow-computer-enabled-final-lint-20261010.log`、`/tmp/omniflow-computer-enabled-final-test-20261010.log`、`/tmp/omniflow-computer-enabled-final-build-20261010.log`，不代替下列 AX 写后未知分类修复的门禁。
- AX 实际写调用后的未知分类修复冻结后，最终全量 `npm run lint` / `npm test` 均 exit 0：471 文件 / 4420 项通过，3 文件 / 7 项沿用跳过，测试开始 17:22:14、耗时 30.33 秒。最终 `npm run build` exit 0，arm64+x86_64 universal helper 已重建；专项 229 项、Swift 双架构类型检查及定向 ESLint 通过。最终日志为 `/tmp/omniflow-computer-unknown-final-lint-20261010.log`、`/tmp/omniflow-computer-unknown-final-test-20261010.log` 与 `/tmp/omniflow-computer-unknown-final-build-20261010.log`，滚动实测结果以 Z 为准，不能借用 X 的未知副作用作为通过证据。
- 首轮真机 W2 `ae706994-bb65-4a1d-a6d4-a7124948dfcf` completed，但只执行 windows / observe / observe；两张保存原图均为 1000×632、window scope，仅包含测试 AppKit 窗口。标准 TextArea / ScrollArea 有实际文本 / 翻页能力，但 AXEnabled getter 不支持，旧统一 enabled=true 门槛使扫描 partial、elements=0、textReady/scrollReady=false；未发送任何写动作，不能计为输入 / 滚动通过。此前重复提问在共享批准前取消，同样无写动作。
- W2 后加入私有 enabledState=enabled/absent：仅确认 getter 的 attributeUnsupported / noValue 且 nil，且原生 TextArea 有实际可写文本能力或 ScrollArea 声明真实 Page 动作时允许 absent，剔除 press；false、错误类型、成功 nil 及真实读取错误仍拒绝。state 的存在性 / 值在前后观察与正式 dispatch 严格复验，不能把缺失改为启用后继续用旧 ID。修后原生检查、专项回归与最终全量门禁通过；文字 W3 与滚动 Z 分别记录，不用 W2 代替修后真机验证。
- W3 Run `d5aefeb5-95fa-4dc0-8ddf-4b0f8a5116c8`、Session `af23f334-401f-498b-9318-22043207165e` completed，windows 一次、observe 四次、setText 三次，共八工具全部 completed。四张保存原图均为 1000×632、window scope；实看初始 → 中文 / emoji / 两行 / TAB 替换 → 插入 → 清空，最后 CUA 同窗读为空。AX 保留 Unicode，夹具字体的 🪟 缺字 glyph 不计字符丢失。replace 的 scalar / bytes 为 14 / 27，insert 为 4 / 13，清空为 0 / 0；操作审计只含身份与 counts，无 text / textHash。textReady / scrollReady=true、clickReady=false，三次原生文本操作均目标后台、frontmostChanged=false、pointerMoved=false；只证明该夹具文字闭环和端点，不证明持续隔离或滚动成功。
- W3 最新开发版历史展示实看：windows 单独卡，首个连续组为三个 observe + 两个成功输入，共五工具；成功输入仅一行“已发送文本输入”，没有详情按钮。模型中间消息形成正常边界，末次 clear + observe 另起组；参数拒绝在调用前，八个实际 ToolRun 均 completed，不能记为真实 write 失败。观察详情显示真实缩略图及“AX · 已截断”，缩略图复用聊天大图与缩放控制，Esc 关闭后焦点回缩略图；AX 纯文本展开可读 QA TextArea。最后收起外层任务释放详情，仅此历史任务路径通过，不宣称全页面视觉手验。
- 滚动 X Run `2675158b-bf13-493d-84a9-93ceceaf72c2` cancelled。三次 Page 实际进入 AXUIElementPerformAction，却错误返回 not-dispatched / uncommitted；前三次观察垂直值均为 0。结束后 CUA 未发送滚动，仅只读到 vertical=0.06529651038321559，截图为 row009，不能证明回调错误无副作用。后续已将所有实际 AX 写调用后的非 success 返回统一为 unknown / commit_unknown，点击也复用；调用前的明确拒绝不变，本地日志新增数值 axError。之后验收者独立 CUA Scroll Up 将垂直值从 0.06529651038321559 恢复为 0，此恢复不计内置 Agent 通过，不重复发送未知请求。
- 修后滚动 Z Run `79801ac5-4ad6-4682-8204-eb6924725f99` completed，五工具为 windows / observe / 恰好一次 down-page / observe / observe，scroll Tool failed 但 Run completed，没有重发。17:37:07.902 的原生 scrollDownPage 返回 axError=-25205（attributeUnsupported），正确结算 unknown / commit_unknown、nextAction=observe、retryAllowed=false。三张 1000×632 图像只有夹具；初始及后两次观察的两轴滚动条值均为 0，后两张保存原图为 row001，最终独立 CUA 后台 AX / 截图也为两轴 0、row001。原生目标前后后台、frontmostChanged=false、pointerMoved=false。不是过期 / 权限 / AX 截断造成的 prepare 拒绝；未知分类通过实测，实际滚动未生效，四向 page / step 均未通过真机验收。
- 声明 action 不保证真实回调可用，调用后错误也不能据此保证无副作用。Z 阶段未实现 AX 滚动条 Value 写入；后续 fraction 补齐另立明确策略与量纲，不能冒充 page / step，当前状态见下列本轮补齐记录。
- TextEdit Y Run `2458c376-a9eb-416f-a54b-03d34216efdf` completed，仅两次 application=TextEdit 的 windows 查询为空，没有输入。随后 query=未命名 已发现中文“文本编辑”目标；实际观察见 Y2，发现成功不等于输入成功。
- TextEdit Y2 Run `a7a9e88d-d9c9-495f-bbc8-93384c3b593d` completed，仅 windows + 两次 observe 共三个工具；两张 603×505 截图均为正确的临时“文本编辑”窗口。没有文本 / 滚动候选，descriptionReadErrors=1、firstAXError=-25200，没有任何 write。仅发现与捕获通过，输入兼容未通过验收，不能据此次扫描推定所有 AX 输入不支持。
- W3 / Z 轮次始终使用开发版 / win（libraryId=3、本机 macOS MinIO），未新增系统权限、操作安装版或第一个资料库。夹具最终确认文本为空、两轴滚动条为 0 后关闭。TextEdit 只使用该轮创建的空测试文档，准备提问时复制的测试文字已清空；测试阶段未保存，清理时通过 GUI 保留空产物另存到 `/tmp/omniflow-computer-qa-bUwOTZ/omniflow-textedit-input-qa.rtf`（219 字节）并关闭，未删除文档、未写入用户文档，旧 autosave 是否移除未验证。该轮结束时开发版停在 win W3 历史任务，任务已折叠且无 active Run；下一轮补齐前已退出该开发进程与旧夹具。
- 本轮源代码已接入 unit=fraction 与 scrollUpFraction / scrollDownFraction / scrollLeftFraction / scrollRightFraction：实际 AXScrollBar、明确 enabled、匹配轴、Value / MinValue / MaxValue 三个非 Boolean 的 finite 数值与有效范围、AXValue 实际可写才可签发。缺 min / max 不默认 0 / 1；一次沿确认范围移动 10% 并在边界截停，没有自定义幅度。私有 scrollState 绑定 value / minValue / maxValue，观察前后 / prepare / native 派发前严格拒绝漂移；旧许可不授新 operations，也不在 page / step 失败后 fallback。内置 Agent 往返仍待收口，不使用旧 4420 项门禁代替本轮检查。
- TextEdit 先加固定角色 / 拒绝阶段 / error / bool 诊断，AB 定位后另加预选严格文本身份 profile；first-party Electron 受控输入桥仍只列调研计划。新夹具为 `/tmp/omniflow-computer-qa-cyzUeg/Omniflow Computer QA.app`，GUI 已创建新空 TextEdit“未命名”用于观察。独立 CUA 设置夹具 vertical 0 → 0.1，内容到 row013 / row014 后恢复 0，只计对照，不计内置 Agent 通过。
- fraction 原生冻结后，专项 253 项、Swift 双架构类型检查通过；TS 501 项及 UI 152 项定向回归此前通过。最新全量 lint / test / build 均 exit 0，471 文件 / 4464 项通过、3 文件 / 7 项沿用跳过，测试开始 22:32:27、耗时 48.30 秒；构建已重建 universal helper。日志为 `/tmp/omniflow-computer-fraction-lint-20261010.log`、`/tmp/omniflow-computer-fraction-test-20261010.log` 与 `/tmp/omniflow-computer-fraction-build-20261010.log`。固定角色诊断每次扫描独立限 32 条，仅限制日志，不改变 truncated 或能力；第一 probe 与最终拒绝分开，实际数值三值不进日志。新开发版已启动，真机结果另记。
- 新 TextEdit 的独立 CUA setValue 对照成功写入合成中文 / emoji / 两行文字后清空，AX Unicode 完整，CUA TextArea / First Text View 标 settable；只说明该窗口有原生 setter，helper 拒绝阶段已由 AB 确认为 Description，不计内置 Agent 文字通过。系统自动保存出的 iCloud“未命名.rtf”在 AE 后经 GUI“移到”移动至本轮临时目录并关闭，最终清理另记，不能称另存副本。
- AA 首轮误选标题“Window”，由验收者取消，未捕获、未执行。AA2 Run `f3c7e816-6f6f-4327-80cf-5af34a1f1979`、Session `3367c2e9-1037-4ef3-bd7b-07242829ef38` 正确选 QA，windows + observe 成功，imageId=`83b1b3a7-81fc-4811-bf81-c47c30bbf4b0`。AXBar 值 0、enabled=true，valueNumeric / valueSettable=true；实际 MinValue / MaxValue getter 为 -25205，未签发 Fraction 候选、没有 scroll 派发。发现与观察通过，fraction 未通过；外部缺范围仍不猜默认 0 / 1，本轮未取得通用范围保证。
- TextEdit AB Run `f1b8ce4f-9616-48e2-8d94-fa6a03d53861` 属于上述 Session，observe 成功，imageId=`207398fb-c17c-411b-bb3a-646174ffdf07`。roleKind=1 / stage=17 / axError=-25200，descriptionDeclared=true；nativeContext、文本角色、Value / SelectedText settable 及 enabled confirmed-absence 等均通过，真实拒绝点为 Description 身份 getter，没有 TextEdit write。不能据此断言 setter 不存在，也不能把真实失败按字段缺失放行。
- AB 后文本 profile 已冻结：private identityProfile=`native-text-identifier-v1` 与 descriptionDeclared 成对；仅非网页原生 TextArea / text-only / 有效 textState / title 精确空串 / AXIdentifier 已声明才在 Description getter 前预选。Identifier 必须 getter 成功、CFString、完整安全原值不超过 256 字节且 trim 非空，失败即拒绝、不 fallback，禁止 profile 携带 Description / press。prepare requiredProfile 与 final 完整候选复验封印路线及声明，Press 和默认 Description 规则不变。main 只有前后完整稳定集合中唯一可操作原生 TextArea 才派生 labelSource=unique-actionable-native-textarea；AD 后的通用图像边界标签另记，公开仍不露 Identifier / profile / 声明字段。
- 文本 profile 平台专项 280 项、runtime 专项 173 项、Swift 双架构类型检查及独立 TS / native review 通过；该版本全量 lint / test / build 均 exit 0，471 文件 / 4506 项通过、3 文件 / 7 项沿用跳过，测试开始 22:49:16、耗时 49.88 秒，构建包含新 native universal prepare。日志为 `/tmp/omniflow-computer-text-profile-lint-20261010.log`、`/tmp/omniflow-computer-text-profile-test-20261010.log`、`/tmp/omniflow-computer-text-profile-build-20261010.log`；开发版日志 `/tmp/omniflow-computer-text-profile-dev-20261010.log`。诊断新增 identifierDeclared / identifierReadable / identifierNonEmpty / textIdentityProfile 四布尔，32 条上限不变。自动 gate 不提供实际编辑成功证据，fraction 仍未通过。
- AC Run `38711990-fe91-4b23-820c-792b856dd743`、Session `3367c2e9-1037-4ef3-bd7b-07242829ef38`，imageId=`424e94d5-ec6c-408b-96dd-8b7df747e2e8`。目标原生文本 profile 两次 accepted=true，Identifier 声明 / 可读 / 非空均 true，Description 错误计数 0，真实证明此文本区支持 Identifier 身份路线；不计 setter 已执行或 Description 已读成功。
- AC 整窗候选扫描 48 nodes / 18 candidates、maxDepth=3 / maxChildren=17，truncated=true、firstAXError=-25205；children / depth 限额均未触发，optional names / Description / Identifier 错误计数为 0。因全局完整性不足，main 未签发唯一文本 elementId，Agent 未发送 setText，编辑未通过；另一个 getter 门槛由后续 AD 定位，4506 项门禁不代替后续诊断及标签路线改动。
- generic 固定诊断已接入 roleKind=0，仅明确 stage 与真实 non-success 才 log，正常无 operation / disabled 不占 32 条 cap；追加 role19 / position20 / size21 / childrenCopy22 / windowsCopy23，原 1～18 不变，不改变 gate。AD Run `1f56155d-a060-411b-8018-07611a04436a` 在 2026-10-10 23:02:11 出现 roleKind0 / stage13 enabled / -25205，导致整窗 partial；目标 TextArea identity accepted。AD observe imageId=`b220897d-f554-4305-a37c-9a3418cc956b`，candidateScanComplete=false、textReady=false；该图与 AC 分开，也不将 profile accepted 计为输入成功。
- AD 后 native-text-screenshot-bounds 源码已冻结：该 text-only profile 自身前后指纹稳定、与前后所有已知其他可操作 TextArea 无重叠，才签发通用“原生文本区域”与同附件像素 screenshotBounds，供模型结合图像选择 elementId。部分扫描不宣称唯一、不推定未扫描控件不存在，已知重叠不发布；不授 press / 坐标点击、不改扫描完整性或 prepare / final 复验。runtime 定向 187 项与 ESLint 通过。
- 图像边界路线最终全量 lint / test / build 均 exit 0：471 文件 / 4522 项通过、3 文件 / 7 项沿用跳过，测试开始 23:09:41、耗时 54.02 秒，构建正常完成。日志为 `/tmp/omniflow-computer-text-bounds-lint-20261010.log`、`/tmp/omniflow-computer-text-bounds-test-20261010.log`、`/tmp/omniflow-computer-text-bounds-build-20261010.log`；开发版日志 `/tmp/omniflow-computer-text-bounds-dev-20261010.log`。4506 项历史 gate 不代替此版本检查。
- AE Run `cf5e6e65-6208-456c-b981-521e362e00ff` / Session `3367c2e9-1037-4ef3-bd7b-07242829ef38` completed，开发版 / win / libraryId=3，对“文本编辑 / 未命名”单窗批准一次。初图 `70efc3aa-897a-45b9-9d04-d24cae0c583b` scanComplete=false、textReady=true，AXTextArea 的通用标签“原生文本区域”、labelSource=native-text-screenshot-bounds、screenshotBounds={x:0,y:200,width:1172,height:764}；没有放宽整窗扫描或点击门槛。
- AE replace 两行“QA 原生中文😀 / 第二行”后图 `9999549e-4114-42c0-ab67-89d0bcb05b86`，insert“＋插入🪟”后图 `827cb735-8085-48ef-a4f2-525451897f98`，replace 空值后图 `a2c7cbd2-6b3f-4f2f-b393-f438b36fd548`。三写均 dispatched / committed；验收者逐图检查，AX 摘要对应文字及清空，独立 CUA 在插入后读到完整两行和新增内容、最终确认空。原生 23:11:59.241 / 23:12:07.493 / 23:12:15.866 均 axError=0，frontmostKnown 前后 true、targetFrontmost 前后 false、frontmostChanged=false、pointerMoved=false。限定 TextEdit 文本区 replace / insert / clear 后台闭环通过，端点不证明持续或同窗口隔离，不宣布所有软件可用。
- 夹具关闭前两轴滚动条均为 0，已通过 CUA 关闭且不再运行。AE 后 TextEdit 为空测试文档，GUI“文件 → 移到 → 其他”移动到 `/tmp/omniflow-computer-qa-cyzUeg/未命名.rtf`，确认文档 URL 为该临时位置后关闭；原 iCloud“未命名.rtf”路径已不存在。219 字节 RTF 只含格式头、没有正文，未删除文档、未写入用户文档；自动打开的文件面板已取消。开发版保持打开 win / libraryId=3 的最新 AE 终态。该原生批次 fraction 和四向 page / step 未通过，任意 Electron / 网页编辑器输入不推定兼容；2026-10-11 第一方桥的独立实现与验证见本文件首节。

当前限定开发版 / win（libraryId=3、本机 macOS MinIO）的验收与待验项：

| 用例 | 核对标准 | 当前结果 |
| --- | --- | --- |
| AppKit 文字替换 → 插入 → 清空 | 只选择“QA 文本输入区”的准确 ID；中文、emoji、多行在新截图与 CUA 同窗读取一致，最终为空；insert 仅在明确声明 insertText 时执行，否则记录不支持。每次动作后空参数 observe，禁止重用旧 ID。 | W3 限定夹具通过；🪟 字体缺字与 Unicode 保留分别记录。 |
| fraction 垂直 / 水平往返 | 只用新观察明确声明的 Fraction operation；每次为冻结数值范围的 10%，截图 / AX / CUA 确认实际内容移动并恢复；数值漂移拒绝，缺范围不授权，失败不切换 page / step。 | AA2 的真实 Min / Max getter 不支持，未签发 Fraction 候选、未派发；CUA Value 对照不计内置 Agent 通过。 |
| 垂直 / 水平 step 往返 | 只选准确命名的滚动条；实际行号 / LEFT、RIGHT 位置变化后恢复，不以 dispatched 单独判成功。 | 四向 step 均未通过真机验收。 |
| page 往返 | 仅在观察明确声明对应 Page 能力时执行；未声明则记录不支持，不更换点击、键盘或滚轮路线。 | Z 一次 down/page 未生效；unknown 分类正确且没有重发，四向 page 均未通过真机验收。 |
| TextEdit 外部兼容 | 仅本次临时空文档，按实际 operations 验证 replace / insert / 清空；不打开或保存用户文档；比较原图、AX、CUA 与实际结果。AXSelectedText 不保证可写，insert 缺席不能降级键盘、焦点或写选区。 | AE 限定 TextEdit 文本区通过 replace / insert / clear 闭环，整窗 partial 仍保持；空测试文档已移动临时目录并关闭，其他 App 不推定兼容。 |
| 后台与展示 | 批准精确单窗后置前 WebStorm，核对动作前后前台 / 指针端点；检查连续操作合组、成功输入 / 滚动无详情、截图和 AX 预览，以及 SQLite 操作参数不含正文。端点证据不宣称持续隔离或同窗口状态隔离。 | W3 历史展示路径通过；AE 三次 TextEdit 写入后台端点稳定、保存图像与 AX / CUA 闭环通过。Z 滚动端点稳定，滚动成功展示未验收。 |

## Agent 窗口发现、控件 ID 与可读身份（2026-10-10）

- 新增 `computer.windows` 只读元数据搜索、Run 绑定 windowRef，以及 `observe → elementId click`。观察后旧引用、过期、一次性、切窗批准、身份复验与停止清理保持原链；公开列表不含 PID / 路径 / 原生 identifier。
- Provider 观察/窗口结果使用独立 40k estimated tokens 预算；真实续轮覆盖 128 控件＋12 KiB 中文 AX 和 64 个最大窗口标签。低上下文按完整条目裁减，保持 UUID / 标签与点击能力字段，明确标记省略。没有模型隐藏全树，AX 摘要仍有界。
- `candidateScanComplete`、`coordinateClickReady` 和 `clickReady` 分别表达扫描完整度、坐标门槛与任一路径可用。部分扫描保留两次严格确认的 ID；坐标要求完整且集合完全稳定，prepare / dispatch 均拦截。无可读标签不发 ID，完整私有坐标候选不受 ID 过滤影响，避免误选重叠父控件。
- 实机仅开发版 / win（id=3、本机 macOS MinIO）、gpt-5.5 / medium、完全访问，未新增系统权限。O / P 主窗发现和观察成功，但 Subrole 读取错误造成点击被拒绝；Q 部分 ID 路径实际误点了计算器“删除”，后图确认并停止，明确不计通过。原表达式、完整显示值与隐藏边栏已经恢复，计算历史未新增或删除。具体 Run 与根因见[实施专题](agent-computer-use.md#窗口发现与控件-id-的本轮验证2026-10-10)。
- Q 后修正主要 Description 的直接严格读取、非必要 Subrole 不采集、匿名角色不发 ID和冻结路径有界前缀；不吞真实失败、不降级全局鼠标。用户吃饭锁屏后暂停所有读屏/点击，仅完成非 GUI 工作；要求继续后恢复开发版验收，旧 N 访达坐标版结果不替代新版本。
- 新只读 R 返回计算器 22 个准确命名的 ID，与 CUA 同窗标签一致。S 完成六工具语义闭环，三份已保存原图证实计算器边栏隐藏→显示→隐藏、原数值保持；展开时 AX 与候选均截断，坐标能力关闭，仍成功使用独立确认的隐藏边栏 ID。S 最后模型总结遭遇连接中断，Run failed，六工具均 completed；不得写成整体 Run completed 或重放动作。
- 新语义 T `977929de-7b17-4780-832c-944e866f39ad` Run completed，访达六工具按 ID 完成图标→列表→图标。三图、AX 内容区和单选 value、最终 CUA 后台读取均一致；未改变文件。S / T 四次原生点击目标前后均在后台，前台与鼠标端点未变，只证明这些应用/操作的端点，不证明持续或同应用状态隔离。
- T 实看连续三步共享一个折叠组、成功点击无详情、截图缩略图和 AX 截断标记、大图预览及 Esc 焦点恢复；模型中间说明保留消息边界另起组。图像均为获准单窗。详细 Run、范围与恢复见实施专题。
- 广泛输入调研补充公开 AXShowMenu / AXConfirm、文字与滚动路线，以及定向像素、Unicode、快捷键、拖拽和浏览器适配的逐应用验证门槛；后续文字 / 滚动的实现及本轮验收状态见上节，其余输入路线仍未接入。源码与实施顺序见[研究](agent-computer-use-research.md#10-2026-10-10-更多后台输入能力的源码复核)。
- 后续独立复核发现超长 title / 非法 AX 读值静默省略候选而未标部分扫描，可能漏掉重叠子项并错误开放坐标；已修复生产候选读取，真实缺失/非法/超预算标 partial，明确无 AXPress / Boolean false 正常跳过。实际 Swift 纯策略测试覆盖长标题、控制文本、非法类型、动作数组、enabled、几何和正常省略，未调用真实 AX。
- 最新全量 `npm run lint`、`npm test`（470 文件 / 4162 项通过，3 文件 / 7 项沿用跳过）与 `npm run build` 通过；本轮构建前停止开发版，helper arm64+x86_64 universal 已重新生成，独立静态复核未发现剩余问题。构建后恢复开发版继续最新 helper 的实机复测，不签名打包或发布。
- 最新 helper 的 U 再次按 ID 完成计算器边栏展开/恢复，三图与 CUA 确认原数值保持；旧 windowRef 因窗口宽度变化被拒绝后重新搜索观察，不补发点击。后续访达只查询未操作时上游 HTTP/2 失败，U Run failed。V `f7eaba03-f8d1-4788-8019-18538de05d49` 仅执行未开始的访达测试，六工具与 Run completed，三图/AX/CUA 再次确认图标→列表→图标。两应用扫描被保守标 partial、坐标关闭、ID可用；U / V 四次原生点击目标均后台，前台与指针端点不变。结束关闭专用测试窗、保留原下载窗口，开发版留在 win Agent 会话。

## Agent 第三方窗口与后台控制调研（2026-10-10）

- 沿用开发版、win（id=3、本机 macOS MinIO）、gpt-5.5 / medium、完全访问。内置 Agent 只调用窗口观察 / 点击；未启动安装版、操作第一个资料库、修改资料库内容或新增系统权限。
- 计算器 L 首图和未截断 AX 摘要成功，AXPress 回执成功但后续旧标题选择失败；CUA 未确认边栏变化，不计业务通过。应用名唯一选择的 L2 因多个匹配窗口被拒绝，暴露公开窗口发现入口缺失。截图共享控件与边栏位置映射有疑点，根因未确认。
- 访达 M 首图成功，但约 85 秒的模型等待超过 60 秒截图有效期，点击在 prepare 被拒绝，未发送输入。不能计为 AX 截断造成失败。
- 干净会话 N `cd934d32-35fe-47e5-8cac-5835a14222d1` 完成五工具闭环。三份保存原图实看图标视图 → 列表视图 → 图标视图，仅测试访达窗口；AX 按钮 value 对应，虽然摘要截断但目标控件可读。两次点击目标前后在后台、前台和物理指针端点均未变；最终 CUA 未置前读取到相同视图状态。原图、时间与 Run 证据见 [实施专题](agent-computer-use.md#第三方应用验收2026-10-10)。
- Codex 官方后台 / 画中画、公开源码的驱动边界，以及 Cua / AXorcist / Peekaboo / axcli / OpenDesign 候选调研见 [调研专题](agent-computer-use-research.md#9-2026-10-10-后台控制复核与下一步建议)。只读调研不等于集成这些库，不宣称任意应用、画布或其他控制操作已通过。
- 本轮仅更新文档并进行上述实际开发版验收，未修改执行代码；未重复运行 lint / test / build，沿用上一轮门禁，未签名打包或发布。

## Agent 内置屏幕查看与点击（2026-10-09）

- 新增 macOS `computer.observe / computer.click`，首次共享确认和系统权限、图片自动进入现有视觉链、单次截图绑定 AX 控件激活、停止清理与输入回执。为避免争用用户鼠标，已去掉全局鼠标输入，不支持右键/双击或无 AX 动作控件。详细契约见 [屏幕查看与点击](agent-computer-use.md)。
- 自动化覆盖严格动作、授权卡内容与防伪目标、非视觉模型过滤、Run/owner/AI隔离、Retina/负屏幕原点、截图过期/一次性、权限等待期间屏幕变更/撤销、取消回滚、原生协议和观察/输入超时。原生 helper 双架构编译与拒绝输入通过。
- 早期全局鼠标版的全量 `npm run lint`、`npm test`、`npm run build` 通过：462 个测试文件 / 3670 项通过，3 个文件 / 7 项沿用跳过；diff 检查通过。包括真实图片水化进入下一 Provider turn、冒名注册不读取截图、仅截图会话删除清理，以及将捕获/存储耗时计入有效期；未签名打包或发布。这份旧版检查不代替后续 AX 修复的门禁。
- 完整独立 Electron smoke 因录屏权限 `denied` 返回 blocked，在创建显示 fixture、截图、点击前停止；fixture-only 的本地渲染和颜色标记通过，只计渲染验证。未访问资料库或修改系统权限。
- 内部 Agent 真实联调使用开发版、win（id=3）、gpt-5.5 / medium 和同一个测试会话。首次及完整重启后的重试均实际调用 `computer.observe`，共享审批为 `ask / approved`，随后因 OS 录屏拒绝停止，无截图成功或 `computer.click`。Electron 录屏和辅助功能已按用户批准开启；TCC 日志确认本次 CLI 开发启动链的录屏主体是主 ChatGPT/Codex 程序，仅授权 Electron 不足。Run 标识与环境处理见专题，不能把模型最终答复或已开启的系统开关计为点击通过。
- 用户随后授权实际请求主体 ChatGPT/Codex 的录屏权限，开发 Electron 重启后的 Run `22e29c2d-6597-419f-aea5-ad05a987d120` 完成真实 `observe → click → observe`（三工具 completed，初次 ask/approved，点击 dispatched/committed），目录树折叠且出现“展开目录树”。仅证明早期全局鼠标版内部 Agent 闭环通过。
- AX 修复自动测试覆盖截图前后窗口顺序/身份/进程启动时间/layer/几何稳定、AX 路径/角色/标题/几何漂移、遮挡窗/系统浮层不透传、候选重叠拒绝、后代选择、sealed 控件绑定和后台目标不随当前前台切换；已有 unknown 结算与一次性截图回归保留。
- AX 修复及缩略图最终全量门禁通过：`npm run lint`、`npm test`（463 文件 / 3787 项通过，3 文件 / 7 项沿用跳过）、`npm run build` 与 diff 检查；Swift helper 已编译 arm64+x86_64 universal，platform 的 86 项 mock 覆盖 UTF-8 分包、固定目标严格校验、扫描预算、AX 启用边界、unknown 和超时。未签名打包或发布。
- 上一阶段按用户要求暂停实机测试；本轮用户明确要求验证三项后恢复开发版 / win（id=3）验证。旧全局点击结果不作为新窗口 AX 路径通过的证据。
- 本轮切为 V2 单窗口 action，prepare 只列窗口元数据，SCK 只捕获获准窗口；macOS 14+ 无显示器回退。新增窗口、进程及几何漂移、owner 默认目标、精确选择/多窗拒绝、切窗重新批准、仅单窗 AX 前后观察、图片绑定回滚与最终异步复验期间释放/过期覆盖。正式 Orchestrator 的 6 项测试经过首次批准重新准备、封存执行和图片水化，验证稳定 targetId、窗口变化替换审批及伪造 requested action 不能换窗。
- 真实开发版首轮 prepare 找不到默认窗口，发现直接 npm/spawn 启动的 Electron 不一定有 `NSRunningApplication.launchDate`。改用公开 libproc 内核启动时间后单窗口选择及正式批准已进入执行；双架构编译、只读纯进程身份自检通过。测试 Session `d036338d-e27c-4dce-b9a4-f746f86b8938` 的 Run `eb28b912-14a5-4c64-b073-6f8d541311e0` 和 `4bba15f4-5541-477f-bed0-3f66982a58bb` 均实际 `ask / approved`，随后系统录屏拒绝，未调用 click、没有生成截图。
- TCC 证据显示当前 WebStorm 启动链的负责主体为 `com.jetbrains.WebStorm`；只读系统设置确认 WebStorm 辅助功能已开启、录屏列表尚无 WebStorm。Electron / ChatGPT 既有录屏开关不能代替该启动链授权，不能把本轮截图拒绝写成单窗口/后台点击通过。用户的新增系统授权与后续实际窗口验证单独记录，不移除预检或退回全屏截取。
- 本轮最终 `npm run lint`、全量 `npm test`（463 文件 / 3966 项通过，3 文件 / 7 项沿用跳过）、`npm run build` 和 diff 检查通过。platform 136 项、runtime 83 项及正式审批链回归已纳入全量；原生最终 libproc / SCK helper universal 编译通过。没有签名打包或发布，macOS 14.0/14.1 子窗口边界、发行包、其他平台和多显示器尚未实测。
- 后续按用户批准添加 WebStorm 录屏权限、退出重开 IDE 和开发版后，Run D 实际单窗截图成功。窗口匹配成功但 AX 16 层预算截断导致 clickReady=false 的问题，由 F / G 原生无正文计数定位；当前候选扫描和路径校验统一为 32 层，不取消节点、时间、字节或不完整扫描拒绝点击的边界。
- 增加同窗后置 `axTree / axTreeTruncated` 摘要，独立 12 KiB UTF-8、严格成对/Unicode/控制字符校验，不输出原生身份或私有路径。无权限、旧 helper、前置候选失败、窗口漂移、摘要截断、取消、释放、剩余 stdout 空间及安全输入值处理均有定向覆盖；摘要不参与点击授权。
- 真实开发版 win（id=3、本机 MinIO）、gpt-5.5 / medium 的 Run H `dfa5e8c4-75bb-4bd5-a266-d6524a9566f7` 完成 V2 三工具闭环，首次 ask/approved、点击 AXPress dispatched/committed，两图 2048×1257 且同 targetId / window scope。审批后 Raise WebStorm 遮挡，新的点击后截图实见目录树已收起；两图大图预览仅含 OmniFlow。未使用其他 Tool 或修改资料库内容。
- 用户新增 AX 一致性标准：CUA 与内置 Agent 的目标控件前后名称、角色和 value 均一致（折叠目录树/0 → 展开目录树/1），模式工具栏、返回/上传/回收站/设置以及 Outline→Row→Button/Image/Text 的语义层级也对应。CUA 的本地化角色和容器压缩不要求与原生文本编号/缩进相同。两份树均明确已截断，不能声称整棵 AX 完整性已通过；详细回执和残余边界见实施专题。
- Run I `a7645840-a7d4-469d-a218-ee125834a02d` 的五步工具均完成；聚焦 WebStorm 后两次 AXPress 原生诊断均前台信息可用、目标前后都在后台、`frontmostChanged=false / pointerMoved=false`。但第三图保留收起旧帧，AX description/value 不同步，窗口置前后才恢复，故该轮恢复未通过。端点诊断不保证所有应用自身永不激活，也不能排除用户短暂移动再回到原点。
- 对自有获准 owner 窗口增加临时后台渲染租约，不改全局默认或外部应用；仅正式观察的精确 PID/CGWindowID 匹配后获取，取消/失败/换目标/结束归还，同 WebContents 引用计数恢复原值。116 项 runtime/租约专项覆盖首次获取失败回滚、销毁、并发、重复/迟到释放和取消后的旧截图丢弃。实机恢复结果另记，不能用设置调用或工具 completed 代替新图核对。
- 新增 3 项正式审批执行链回归，覆盖首次 observe 已完成、其 Tool signal 转发已解除后，stop / owner release / shutdown 仍从真实 Run abort 同步恢复租约；迟到截图不导入，已发送点击结算路径保留。最终全量 lint / test（465 文件 / 4049 项通过，3 文件 / 7 项沿用跳过）/ build 与 diff 检查通过；独立源码 review 无剩余实质 finding。
- 修复后 Run J 的五工具与三份已保存窗口原图证实后台“展开→收起→恢复展开”，AX 名称/value 同步为“折叠/0→展开/1→折叠/0”。该轮第二次鼠标端点有变化，单独保留，不计作固定鼠标通过。Run K `69c6b466-a75d-4b47-8754-e6f8492e95f9` 经批准后实际聚焦 WebStorm 编辑器，五步再次完成；两次点击目标前后在后台、前台和鼠标端点均未变。第二、第三张存储原图在任何置前核验前已显示收起/恢复，只含 OmniFlow；结束后 CUA 在后台读到的主要 AX 名称、角色、value 和底栏控件对应。树明确截断，无法据此声称全文完整一致；回执、时间与范围见专题。

## Agent 屏幕 Tool 展示（2026-10-09）

- 本轮修正连续内置 `observe → click → observe` 的分组：不再被 resource-read / internal-operation 分类和第一次已批准的共享记录拆开。一个 computer-use 折叠组保留三个 ToolRun，pending、未知结果、插件及其他工具、不同 Run、commentary / assistant / user 均不跨越合并。
- 缩略图点击复用聊天附件的大图预览，可缩放并经 Esc / 遮罩关闭；收起卡片或组、隐藏工作区、切换读取身份及卸载时关闭大图并释放截图。V2 窗口截图要求 window captureScope 与 targetId 匹配，保留 V1 历史显示器截图的原展示。
- 成功 `computer.observe` 默认只显示状态行，展开时从已有、绑定当前 owner / backend / library / Session 的附件预览接口读取真实 PNG 缩略图；成功且身份与回执吻合的 `computer.click` 仅显示“已发送点击”一行。未知结果及失败保留详情，不把输入已发送当成目标界面成功。
- 展示来源要求 main 的内置工具标记、严格 prepared action、同库屏幕身份和有效 UUID；同名插件、缺失来源、非法图片引用、屏幕不匹配、伪造尺寸和非 PNG URL 均不能生成图片预览。来源标记不承担读取权限，main 仍验证附件账号、后端、资料库及会话绑定。
- 本轮定向验证 7 个文件、131 项测试通过，相关文件 ESLint 通过。覆盖新的单组与消息边界、V1/V2 来源校验、缩略图复用大图及大图的身份/隐藏释放、保留 DOM 的 Run 过程折叠，保留懒读取、卡片及保留 DOM 的工具组收起、各身份变化后的迟到响应隔离、缺失 owner / Session 拒绝读取、错误信息收口、成功点击单行和未知回执详情；这份记录不代替本轮最终全量 lint / test / build。
- 新增可信 `computer-ax` 展示块，观察详情中截图缩略图和 AX 独立展示，AX 以原生 details 展开为最多 132px 高的滚动纯文本。4 文件 / 101 项 UI 专项通过，覆盖非法/插件/V1来源、UTF-8预算、父层折叠和工作区隐藏释放。真实 Run H 实看只有一个含三条工具的折叠组、点击无详情、两张缩略图共用聊天大图、AX有截断标记且能展开。亮色、极窄布局和全部大图缩放交互未逐项手验。
- 本轮 macOS 开发版 / win（id=3）暗色实机已检查历史 Run `22e29c2d-6597-419f-aea5-ad05a987d120`：展开任务过程后只有一个电脑操作组，组内依次为“已查看屏幕 / 已发送点击 / 已查看屏幕”；点击没有详情开关。展开末次观察显示真实缩略图，点击进入聊天附件共用的大图预览（初始 68% 与缩放按钮），Esc 关闭后焦点回到原缩略图，收起任务过程后详情消失。此历史图片明确仍含旧显示器全屏，不会伪装成新的窗口截图。
- 亮色、极窄窗口比例/滚动及手工跨 owner 身份释放尚未逐项 GUI 复验；身份/隐藏/折叠释放与迟到结果由自动测试覆盖。本轮单窗捕获与后台点击另按上节记录，不借用历史全局点击结果。
- 最终 Run K 复验一个五工具组，三条观察有详情、两条成功点击无详情；末次观察同时显示真实窗口缩略图与可展开的“AX · 已截断”纯文本。缩略图打开聊天共用大图，放大 66%→76%、缩小回 66%、Esc 关闭与缩略图焦点恢复实测通过；最后收起任务过程。其他缩放、亮色和极窄布局未逐项手验。

## Agent 输入框与会话目录弱化外框（2026-10-09）

- Composer、会话目录卡片及收起气泡去掉常驻描边和阴影，保留主题背景、圆角及透明边框占位；尺寸、内部操作和键盘焦点样式保持原契约。
- 在当前源码的临时副本中串行运行 lint、全量测试（460 个文件 / 3563 项通过，3 个文件 / 7 项跳过）和 build，全部通过；未覆盖工作目录里的 Electron / 插件产物。diff 检查通过。
- 沿用用户不启动实际验证的要求，本轮未启动或重启应用，未访问资料库；亮暗主题与窄窗口实际观感待用户确认。

## 全项目存量改动审阅与分批提交（2026-10-09）

- 按开发缓存 / 桌面背景、目录图标、文件树拖拽与新建 overlay、Agent 资源整理、库级标签、媒体播放及研究文档分别审阅和提交；前后端一起核对节点条件更新、标签分页与增量写入契约。既有验证记录按原日期保留，不代表本轮重新执行。
- 审阅修复：音频时长探测加入 15 秒超时及切资源 / 卸载取消；后端媒体探测结束后锁定节点并合并最新 metadata，避免覆盖并发修改；视频切集通过一次性提示跨 tab 重建传递过渡动画；共享进度条在指针结束 / 取消后释放临时焦点，避免拦住视频快捷键和自动隐藏，同时抑制 blur 重复提交、保留键盘操作焦点。
- 最终 `npm run lint`、`npm test`（460 个文件 / 3563 项通过，3 个文件 / 7 项跳过）、`npm run build` 与 diff 检查通过。后端 `GOCACHE=/tmp/go-build go test ./...` 和 CLI 构建通过；节点条件更新批次的独立暂存快照也通过后端全量测试。
- 按用户本轮要求，未启动应用、服务或浏览器，未重新执行真实资料库、数据库迁移和手工交互验证；未操作第一个资料库。真实媒体播放 / 切集动画、跨平台窗口效果、Provider 执行及大规模数据性能仍以对应专题的既有证据和待验项为准，自动测试不能替代这些实机验收。

## 新建文件弹框被侧栏裁切（2026-10-08）

- 根因：目录树内的 fixed 弹框被 SidePanel 的 `backdrop-filter` 建立的 containing block 限制，`overflow: hidden` 进一步裁切。通过新增 `create-file` 类型接入既有 overlay 子窗口；主 renderer 负责 provider / 探活 / 创建 / 回滚，overlay 仅持有草稿，失败重开保留名称和所选存储桶。
- `OverlayHost` 以 requestId 隔离连续请求，原请求更新仍保留草稿。受控 overlay 会话新增带 sender 校验的取消能力，离库 / 账号变化 / 卸载同时取消当前或排队请求；新建流程的异步边界阻止旧作用域继续发起后续写入与删除。已发出的 HTTP 请求无法撤回，相关局限见[overlay 专题](overlay-window-architecture.md)。
- macOS 开发版在非第一个 Win（libraryId=3）实测：真实原生网页之上的全窗口居中及遮罩、存储桶下拉、选择 `local-minio` 后 Enter 创建成功并在目录树出现、空名称 Enter 不提交、文件模式居中、Escape / 取消关闭与主窗口回焦均正常。临时测试文件已移入回收站；未操作第一个资料库。构建前退出开发进程，完成后恢复 `npm run dev`，Win 进入及新建弹框再次打开 / 取消正常。
- lint、build、最终全量测试（459 文件 / 3550 项通过，3 文件 / 7 项跳过）及 diff 检查通过；新增回归覆盖按钮 / Enter 一致门禁、手选草稿保持、同批次新请求隔离、取消队列与 sender 校验、探活缓存、写入失败回滚及各异步边界账号切换。
- 未逐项手验：亮色主题、多显示器、窗口缩放 / 全屏切换、真实 401 失效、真实存储故障回滚和 Windows/Linux；取消队列、迟到结果、失败重试及作用域切换以自动化回归覆盖。


## 开发版进入资料库黑屏（2026-10-05）

- macOS Electron 在全新隔离 Vite 缓存及 `--force` 启动下，进入非第一个 Win（libraryId=3）复现灰黑空白。Console 首错为 `overlay.api.ts:16:1` 的 `ReferenceError: œœ is not defined`；删除该行意外字符，保留原 overlay 协议和本机数据。
- 退出开发进程后运行 lint、全量测试（455 文件 / 3505 项通过，3 文件 / 7 项跳过）与 build，均通过；构建完成后用普通 `npm run dev` 重启，实查库列表正常、Win 目录树和 Agent 工作区完整显示。没有验证 Windows / Linux 或发行安装包，也未复现并行构建竞争。源码、依赖缓存及共享构建产物的排查分流见[架构基线](frontend-architecture-baseline.md)。

## 资源整理首次请求误判为无需调整（2026-10-01）

- 只读核对用户已有两次本机 Agent 执行审计，未访问或改写真实资料库。第一次 `file.stat → file.list` 已完整返回 4 个歌曲目录及 2 个散文件，`hasMore=false`；没有调用 `skill.activate`，最终仅按目录配置合法判定无需整理。第二次读到同样 6 项，加载 `resource-organization@1.0.0`，读歌词、检查媒体、创建目录，再通过 `library.batch` 配置并移动两文件，3 项均 committed，末次查询确认目标内 2 文件。可见性、分页与配置写入不是此次漏整理的原因。
- v1.0.1 补充笼统整理请求的目标及 Skill 加载提示，区分配置正确与内容组织完成；说明按需读取散件归属、明确关系时继续归组、有实质歧义时才补问。裸媒体可合理保留，只检查 / 明确单字段配置不扩大为移动。可选依赖增加 `file.read / media.inspect`，不强制调用或授予权限。
- lint、build、全量测试（450 个文件 / 3479 项通过，3 个文件 / 7 项跳过）及 diff 检查通过，包含新摘要与完整正文预算、缺写能力仍可加载知识的回归。旧两次运行只证明问题和既有工具可完成组合，不证明新提示词已改善真实模型；需再次验证笼统整理能处理明确散件，同时保留合理裸媒体和检查请求的范围。

## Agent 内置类型、归档组织与多 Skill（2026-10-01）

- 系统提示词常驻基础字段语义，`resource-organization` 按需提供五类结构知识；没有必需写工具。明确单目录配置可直接执行，同一 Run 可追加多个 Skill，重复正文去重且不裁剪有效工具。规范审计、完整正文预算和无进展循环门禁保留。
- 查询与感知传递 `builtInType / archiveMode`，缺失保持未知。`node.configure` 与 `library.batch` 接入原授权、执行和提交三态；旧服务缺少配置拒绝写入。PUT 条件更新在后端行锁内检查资料库、原样版本和目录约束，DEF 自动关闭归档。
- 配置提交后读回核对；目录树消费实际配置，旧目录预览沿既有关闭链释放，父归档刷新。自动化覆盖 scope 隔离、其他 tab 与激活态保持、媒体释放、元数据缺失、非法参数、微秒版本冲突、网络未知结果、批量部分成功与多 Skill 预算 / 去重。
- 前端 lint、build、最终全量测试（450 个文件 / 3479 项通过，3 个文件 / 7 项跳过）及 diff 检查通过；后端全量 Go 测试与 CLI 构建通过。交叉 review 修复最终配置核对字段被早期提交回执覆盖的问题，并清理成功配置后的旧节点版本，防止同一 Run 下一次配置误用提交前状态；定向回归通过。
- 本轮未操作真实资料库，也未重启用户的 Go 服务或 Electron。真实 provider 的 Skill 选择、多个 Skill 组合、目录配置及归档展示待用户更新服务和重启主进程后试用；仅刷新 renderer 不足。试用须使用非第一个资料库，优先 Win 的本机 macOS MinIO 测试目录，不使用不可达的 Windows MinIO。

## 目录树外部拖拽命中错位修正（2026-09-30）

- 已定位并复现：父组件在 layout effect 中缓存 Semi Tree 行坐标时，Semi 的内部展开尚未完成；音乐子目录出现后，缓存仍对应折叠时的行位置，指针位于歌曲目录却命中 `other`，高亮和 drop 上传目标都会偏移。
- 移除行坐标缓存与逐行扫描，悬停 / drop 使用同一 `resolveVisibleTreeNodeAtPoint`，以当前 `clientX / clientY` 和实际 DOM 行命中当前可见节点 key；校验目录树视口与 DOM 归属。文件回溯父目录、归档阻断和既有上传确认 / 上传中心保持原契约。
- 12 项回归覆盖子组件晚渲染、滚动 / 尺寸变化、横纵越界 / 非有限坐标、空白 / 遮挡、收起中的旧行、drop 重新命中及文件父目录 / 归档约束。
- macOS 临时 Chromium 验证页使用正式 Semi Tree、目录树样式与命中 helper、合成目录，不读写资料库。旧实现展开音乐后，在 `最伟大的作品` 行中心 `101px / 258.5px` 复现命中并高亮 `other`；修复后同点命中、高亮与目标均为当前歌曲目录。实际拖拽测试文件到 `WATER` 行时 hover / drop 目标一致；视口变矮、目录树滚动 `95px` 后再次拖入仍命中 `WATER`。亮暗均检查，临时页面 / 视口已清理。
- lint、全量测试（447 个文件 / 3441 项通过，3 个文件 / 7 项跳过）、build 与 diff 检查通过。未逐项手验 Finder 原生文件进入完整应用后的上传确认 / 实际上传、内置浏览器来源和 Windows/Linux；本轮没有创建真实上传任务。

## 歌词从顶部推进到封面中心后滚动（2026-09-30）

- 宽布局封面向下偏移 `25px`，歌词滚动锚点取当前封面的实际中心，高亮位置比原舞台中线略高。开头歌词从顶部排列，高亮先逐句向下推进，超过锚点后才平滑滚动歌词舞台。尾部留白由舞台高度减去锚点位置计算，末句仍能水平对齐。窄布局取消封面偏移、回到舞台中线跟随。开头不使用顶部渐隐，滚动后才启用双向渐隐；回到开头、换歌词或无歌词状态恢复顶部。滚动 presenter 自持舞台 DOM，避免 `scrollIntoView` 带动外层播放页。
- 11 项回归覆盖开头不滚动、封面中心跟随、封面移动和播放器尺寸变化后的同句重定位、尾部空间、窄布局回退、中线跟随、倒退到开头、长句真实高度、同索引更换歌词、渐隐 / 空态清理、减少动态效果与 observer / RAF 释放。
- macOS 临时浏览器样例使用正式布局、定位 hook 和 presenter、18 句合成时间轴，不读写资料库。`1280px × 720px` 的封面中心与中段 / 末句中心约为 `333.5px`；`1526px × 907px` 约为 `422.7px`；`1310px × 891px` 约为 `415.4px`，三种尺寸误差均小于 `1px`，封面实际变换为向下 `25px`。首句和开头第3句保持零滚动，高亮逐步向下；返回首句恢复零滚动与顶部可见。亮暗、归档与普通音乐文件夹布局均检查。
- `320px × 700px` 下封面变换取消，长标题省略、长歌词换行。首句从 `378px` 舞台顶部开始，末句保持在距顶部约 `189px` 的中线，无横向溢出；切裸音频清空歌词并恢复“暂无歌词”。全部样例外层播放页滚动量保持零。临时页面和视口覆盖已清理。
- `npm run lint`、`npm run build` 与 `git diff --check` 通过；全量测试最终 446 个文件 / 3429 项通过，3 个文件 / 7 项跳过。首次全量中既有 C++ 高亮断言失败，该套件独立复跑及全量复跑均通过；本轮未修改高亮模块。
- 提交前 review 未发现问题；隔离既有未提交工作后，对实际提交快照再次执行 lint、build 与全量测试，445 个文件 / 3424 项通过，3 个文件 / 7 项跳过。实际同步播放和跨平台的验证限制仍按上文保留。
- 未验证：实际资料库歌词与音频同步播放、原生应用端到端 seek 和 Windows/Linux；合成时间轴不代替真实播放链路验收。

## 音频未播放歌词预览（2026-09-30）

- 当前展示歌曲决定歌词来源，归档无需播放成功即可发现并读取歌词；普通音乐文件夹复用直属资源发现，裸音频与直属媒体卡片不扫描伴随文件。歌词以资料库、入口资源、歌曲节点与内容 / reload 版本重置，播放时间变化或开始播放不清空同一首歌词。播放流程移除歌词请求，仍沿用全局播放器和 generation 仲裁。
- 新增 11 项真实歌词 hook 回归，覆盖零时刻加载 LRC / QRC XML、字级时间轴、播放时间推进不重取、普通目录候选复用、裸音频和直属卡片不扫描、资源版本变化、目录 / 文本旧请求迟到、无歌词清空、换库与卸载。原有播放成功 / 失败 / 过期请求回归通过。
- macOS 临时浏览器样例使用正式歌词 hook、解析器、滚动 presenter 与布局样式，目录与 QRC 文本为合成响应（libraryId=3，不读写实际资料库）。亮暗均检查；首次进入零时刻显示歌词文件名和三行歌词，仅请求当前目录及歌词链接，没有音频链接 / audio 元素。模拟时间推进不增加请求；切无歌词歌曲清空文件名与正文，再切回可重新加载。临时页面、服务和视口覆盖已清理。
- `npm run lint`、`npm test`（445 个文件 / 3418 项通过，3 个文件 / 7 项跳过）、`npm run build` 与 `git diff --check` 均通过。
- 未验证：实际资料库 QRC 文件的存储链接 / Electron 文本读取、原生应用端到端播放与 Windows/Linux；合成响应不代替这些链路的实机验收。

## 音频展开页分栏与歌词定位（2026-09-30）

- 三种音频入口共用左右等宽布局，以中央播放键作为虚拟轴；封面与歌词在轴两侧对称留白，间距随容器宽度为 `64px～112px`，不显示分隔线。标题使用 `28px～36px`，右侧区域基线位于整个应用窗口高度的 `1/4`，标题、歌词文件名和歌词舞台整体上移 `25px`，内部间距与舞台尺寸保持原样，通过 viewer 的实际窗口顶部偏移扣除工具栏和标签栏占用。歌词使用下方剩余高度，开头顶部排列，尾部留白随舞台高度变化。容器不宽于 `760px` 时保留封面居中的上下排列，取消右侧区域的四分之一定位。
- macOS 开发版在非首个 win（ID 3）资料库检查过音频归档展开/收起及裸 M4A 的默认展开页、长名称省略、空封面/暂无歌词与未自动播放状态。本轮没有修改音频播放、音量或进度 owner。
- 该库样本没有歌词，最终间距与窗口四分之一定位使用正式 `UnifiedAudioViewerWrapper`、`useAudioExpandedLayout` 和封面 / 歌词 presenter 的临时浏览器样例核对，不创建资料库资源。亮暗均已检查；`1630px × 891px` 窗口、`320px` 侧栏中，标题区域基线为 `222.75px`、封面与歌词间距约 `92px`、歌词舞台约 `382px`。顶部区域从 `72px` 增至 `120px`、侧栏从 `320px` 收至 `200px` 后仍对齐窗口四分之一高度。`2125px × 1056px / 1120px × 752px / 1081px × 512px` 窗口的标题区域基线分别为 `264px / 188px / 128px`，两侧不跨播放键轴；`760px / 320px` 内容宽度保持上下排列，全部样例无横向溢出。布局监听停用后样式变量被清理，重新启用恢复定位。此前的长中文、无空格文本换行和首末 cue 居中样例检查通过；本次没有重跑真实歌词滚动。临时页面和视口覆盖已清理。
- 右侧内容整体上移后，正式样式样例在 `1310px × 891px`、顶部占用 `72px` 时，标题顶端为 `197.75px`、文件名顶端为 `247.05px`，均较原位上移 `25px`，二者间距仍为 `10px`；歌词舞台顶端为 `273.55px`，同样上移 `25px`、高度仍约 `382px`。亮暗均检查；`760px / 320px` 上下排列取消整体偏移，标题不压住封面，均无横向溢出。临时页面与视口覆盖已清理。
- 验证限制：未手验真实歌词文件加载、普通内置音乐目录的资源发现、播放/seek/频谱与 Windows/Linux；样例视觉结果不代表这些链路已经实测。
- 最终 `npm run lint`、`npm test`（444 个文件 / 3407 项通过，3 个文件 / 7 项跳过）、`npm run build` 与 `git diff --check` 均通过。

## 会话组目录范围表单（2026-09-30）

- 以“资料库访问范围 / 目录内自动允许”说明组内自动模式，保留0～32目录及原提交协议；根据用户反馈，辅助说明收进标题旁问号Tooltip，每个目录只显示完整路径（根为`/`），不再拆名称/路径或追加描述。路径左对齐、过长换行，图标和移除按钮固定宽度，长列表内部滚动。
- 本轮简化后重跑`npm run lint`、`npm test`（444文件、3407项通过，3文件/7项跳过）、`npm run build`和`npm run theme:audit`均通过。权限标题用label/htmlFor关联select，问号按钮作为相邻控件；Tooltip复用Semi的hover/focus/aria关联，不维护独立业务状态。
- macOS开发版在非第一个Win资料库（ID 3）实测暗色空态、两个问号说明浮层、Esc只收起提示并保留表单、目录选择器打开/返回以及`/视频`与`/图集`两行完整路径。键盘Tab可聚焦问号且焦点环可见。上一轮还检查过根目录选择、移除后恢复空态及select/取消按钮焦点。全部操作停留在未保存表单，不新增实际组或扩大持久权限。
- 未覆盖：亮色主题、极长嵌套路径、32项列表滚动与上限、跨平台及保存后的真实Agent执行。原生select的菜单在自动化操作时收起，未将仅读取切换实测记为通过；读取/写入权限实现没有改动。

## 音频控制台与频谱宽度（2026-09-26）

- 裸音频、普通 `AUDIO` 文件夹与音频归档进入统一音频 viewer 后，共用浮动控制台和 SVG 轨迹进度条；裸音频仍保留 10 秒快退/快进语义。
- 频谱和控制台共用音频 viewer 容器宽度基准，频谱不超过控制台；窄容器通过同一自定义宽度变量收缩。
- 展开页频谱与浮动控制台之间保持收紧后的垂直距离，桌面与窄窗口均不与控制台重叠；控制台位置和高度语义不因这次间距调整改变。
- 三种音频入口自动循环重播时，控制台轨迹进度动画保持一致。
- 本次未 build、重启或控制页面；音频组件定向测试 6 个文件 / 43 项通过，相关文件 lint 与 diff 检查通过。真实普通 AUDIO 文件夹、归档、裸音频及窄窗口视觉仍待实机验收。

## Agent 会话目录宽度（2026-09-23）

- 会话目录由 380px 收至 300px，常驻和气泡展开共用宽度；预留空间同步为 324px、收起阈值为 1246px，拖拽边界及滑出距离继续由共享常量派生。
- 回归覆盖 1265px 工作区保持常驻、到达新阈值收起以及原有拖拽/分组行为。全量测试 3329 项通过、7 项跳过，本次文件 lint 与 diff 检查通过；全局 lint 被未涉及的 `theme-foundation.tsx` 中 8 项 Fast Refresh 警告阻断。
- 按既有约束未 build、重启或控制页面；300px 下底栏按钮、长标题和真实拖拽/收起动画尚待实机视觉验收。

## Agent 切页保留（2026-09-23）

- 同库首次进入后保留 Agent，切页仅隐藏，返回不得重播会话目录入场动画；验证草稿、阅读位置、分组开合、展开更多数量及拖动位置保留。离库/换身份仍释放，后台任务与资料库生命周期不由可见性改变。
- 自动验证实际目录行实例与展开更多/分组状态保留、首次懒挂载、身份边界释放、模型/权限菜单隐藏、后台波纹暂停及原离库任务释放。全量测试 3317 项通过、7 项跳过；随后索引生命周期定向 2 项通过。lint、无输出 TypeScript 与 diff 检查通过。
- 按既有约束未 build、重启或控制页面；真实切页动画、气泡拖动位置、图片/目录弹框焦点及长任务后台执行仍需在非首个 Win 资料库实测，不用组件测试代替视觉验收。

## 设置开关、文本首帧和标签悬停（2026-12-15）

在 macOS Electron 生产构建的隔离账号中使用合成的第二个 Win 库 `/测试`。从图集双击打开 Markdown，再从侧栏打开设置并点标签的关闭按钮，连续五轮。每次点击记录到首个反映切换结果的动画帧，另在随后 430 ms 内统计渲染主线程任务耗时。两者均为五轮中位数，首帧数据不含屏幕合成时间。

| 简中浅色 | 打开前 → 后 | 关闭前 → 后 |
| --- | --- | --- |
| 点击到首帧 | 16.5 → 12.5 ms | 13.0 → 12.6 ms |
| 主线程任务耗时 | 41 → 23 ms | 35 → 25 ms |

首次打开单次为 28.6 → 29.2 ms，未证实首开提速。折叠状态的设置正文从 506 个元素降至 214 个。简中浅色与英文深色均核对了以下行为。

- Markdown 加载期间保持 75px 顶部渐隐，原先约 24 ms 的空档未再出现。
- 设置正文滚动 92px 后，左侧分类原位不动。跳到文件与存储，切回文档再返回，滚动位置和分类保留。文件夹对比图展开有 120 张，收起归零。显示模式下拉可打开、Esc 收起，开关设置时弹层样式始终只有一份。
- 悬停活动文档标题和图标、后台图集及设置页签，核对共享进程读数与 preload 采样。快速移出、移至关闭按钮、按 Esc、滚动和拖动均收起提示。重排或关闭后鼠标静止时相邻页不冒出提示，移到新页恢复。
- 英文首轮有一次停留 530 ms 未显示，当时没有事件记录。补录 12 次英文文档标题悬停，保持焦点的 11 次均显示，另一次在第 339 ms 窗口失焦，按预期取消。中英文完整流程各追加 6 次均显示。

分屏、采样失败和同步切换语言由自动化回归覆盖。本轮未实测分离窗、Windows 和 Linux。

## 设置连续分类布局（2026-09-23）

- 在没有设置过标签页打开方式的隔离环境中，确认列表和紧凑网格都默认打开内置查看器。切换「跟随视图」后网格双击或回车应浏览目录，切换「浏览原始目录」后两种布局都应浏览目录。在「个性化」切换标签页打开方式，再在已打开的标签页验证。使用同一内置目录检查列表点名称、网格双击、Enter、右键「打开」及临时切换打开方式。覆盖内置目录与归档，核对普通目录进入下一层、普通文件打开原预览，重新打开设置后保留所选偏好。在 Win 库「封面样例」实测了漫画和漫画归档：选内置类型后可打开阅读器及归档页，选原始目录后可浏览书页及子目录。两档都能从右键临时切换打开方式。关闭设置再打开仍显示所选值。

- 设置首页（仓库页及资料库内）改为固定左导航、右侧连续内容；验证分类平滑定位、上下滚动高亮、滚动到底、管理详情返回原分类、窄容器换行、亮暗主题以及减少动态效果设置。所有分类持续挂载，切换分类不得取消外观预览。
- 在设置主窗和拖出的副窗打开外观、语言、标签打开方式及目录树缩进的下拉菜单，核对浮层归属、键盘选择、Esc 回焦和点击空白关闭。存储设置验证提供方类型与路由目标。在编辑弹框中先按 Esc 收菜单，再按 Esc 退出编辑。
- 外观面板的显示模式、界面配色、文件和文件夹图标、强调色和标签外观用同一预览事务。切换「简约线条」核对已有文件夹开合和基础文件图标，继续切换明暗并取消，确认同时恢复两项。保存后当前账号可恢复选择，切换账号使用各自记录。有未保存修改时暂停「主题预览」入口，完成保存或取消后可打开样板并返回。
- 点击、拖动或用方向键调整透明度，检查标签示例展开时滑块不移位。切换并滚动图集和文档，对比未选中标签有无背景。单独重置标签保留其他外观改动。取消、保存失败、切换账号和重新打开时核对恢复值。
- 自动回归覆盖滚动高亮/末尾、仅内容容器定位、减少动态效果、返回分类、内容高度变化重测及监听清理。全量测试 3286 项通过、7 项跳过；lint、无输出 TypeScript 检查通过。
- 按用户既有要求未 build 或重启。原生 UI 自动化连接不稳定且期间页面发生切换，未完成新布局的实机视觉与交互验收；不将窄窗口、亮暗主题或动画手验记为通过。
- 后续按截图收紧：移除设置视图的重复头部，取消末分类整屏最小高度，正文末尾仅留 24px。定向滚动导航回归通过；本次未 build、重启或控制页面，视觉结果待用户查看。
- 导航位置再次按截图调整：紧贴正文左侧并与正文整体居中，去掉独立底色和竖向分隔线，保留右缘滚动条。全量测试 3318 项通过、7 项跳过，lint 与 diff 检查通过；遵守既有约束未 build、重启或控制页面，导航位置、窄窗口与亮暗主题仍待实机视觉验收。
- 后续密度调整：分类按钮从 40px 收至 32px、行间距从 4px 收至 2px，导航右侧加入上下留白的 1px 主题分隔线，背景继续统一。再次全量测试 3318 项通过、7 项跳过，lint 与 diff 检查通过；未 build 或控制页面，实际密度和分隔线观感待实机验收。
- 正文增加 600px 最小宽度：目录树拉宽后只在正文容器内横向滚动，分类导航固定，避免表单持续受挤压。全量测试 3318 项通过、7 项跳过，lint 与 diff 检查通过；遵守既有要求未 build、重启或控制页面，目录树最大宽度下的横向滚动及最右侧控件可达性仍待实机验收。

2026-11-27 在 macOS Electron 的 Win 资料库查看外观四行布局，依次预览简约线条和暗色，核对了目录树及原生内置类型子菜单。取消后恢复彩色文件夹和跟随系统，再打开主题样板并返回。保存和账号间恢复由自动化测试覆盖。

同日在上述资料库核对外观设置四行之间无分割线，展开「对比简约文件夹图标」并检查亮暗样表的六种文件夹开合图标。打开对比时保存与取消按钮保持禁用，目录树继续显示当前图标。SVG 测试覆盖各候选资产及原版一致性。

同日在上述资料库从外观下拉实时切换「彩色描边」和「描边加淡底」，核对目录树、已打开的图集标签及暗色 macOS 原生内置类型菜单。取消后恢复原版简约线条和跟随系统。SVG、外观设置和原生菜单测试覆盖文件图标复用、同模式切换、账号保存恢复、亮暗位图和菜单主题白名单。全量 7375 项通过、14 项跳过，lint、build、主题审计与 diff 检查通过。

同日在上述资料库实时试用「整面淡底」和「内沿淡底」，核对亮暗样表、2× 放大和暗色原生类型子菜单，取消后恢复已保存的淡底样式和跟随系统。另以 16、34、64px 渲染五种类型的亮暗开合两态检查底色和角标交界。全量 7379 项通过、14 项跳过，lint、build、主题审计与 diff 检查通过。

## W3 文件产物与回执查询（2026-09-22）

本批限定 macOS 正常链路通过：独立安装/读取/产物/Tool 批准、真实 gpt-5.5 读取指定 Win/local-minio 合成 CSV、范围及产物批准、新文件出现在目录并打开 JSON 预览。新对象实际 5974 字节、2 列表头和 205 行，正文 SHA 与批准一致；PG/SQLite 回执对应同一 operation，源节点及对象元数据基线未变。真实 Electron＋合成服务另验证完全访问 JSON、拒绝、CSV 丢响应核对、源漂移重批准、重名不覆盖五类。证据入口为 [W3](plugin-system-w3-file-output.md)，不借用 W0～W2 结果代替。

显式未知“查询回执”UI 的显示、固定动作、owner/revision 门禁、终态 CAS 与原结果保留有自动化；真机故障和重启后的查询点击未手验。产物卡目录优先显示宿主名称；该低影响展示收尾由确认卡与产物服务定向回归核验。长时性能、其他平台、发行包、多产物和自动续作/撤销未纳入本批完成声明。最终完整门禁数字见 W3 专题。

## W0～W2 受控插件改名（2026-09-22）

最近一次全量：401 个测试文件通过、3 个跳过，3087 项通过、7 项跳过；lint/build 通过。后端全量 Go 测试与 CLI 构建通过；最后启动恢复收尾另通过 79 项 Store/session/bootstrap 回归并重新构建，不累计测试数。

已通过 SDK/权限/元数据隔离、准备身份/目标替换拒绝、稳定 operation ID、微秒条件、HTTP 回执校验、主进程取消结算、SQLite 严格约束和确认卡/结果投影回归。真实 macOS Electron 运行独立插件 ZIP、PluginManager、沙箱、Agent Orchestrator 与 SQLite，使用合成模型/HTTP/libraryId=3，覆盖批准、拒绝、响应丢失、完全访问仍要求确认，以及提交期间取消后保留 committed/commit_unknown。另以真实 PG 单连接临时影子表验证实际 SQL、唯一索引、dry-run/冲突回滚和持久回执逻辑，最后回滚且不触碰用户节点或 sequence。复现与证据边界见 [W0～W2](plugin-system-w0-w2-rename.md)。

本批限定 macOS 功能验收已完成：新版 8850、管理页安装/启用、独立提案/Tool 权限、真实 gpt-5.5 调用及 Win/local-minio 两份新增合成 TXT 的范围确认→完整预览→提案批准→原子改名通过。目录立即显示新名，原打开 a 文件的预览标签与底部名称同步，正文保持 fixture A；PG 与 SQLite 核对同一 committed operation。首次试运行在范围批准前停止，Run/Tool/批准均 cancelled 且无提交。Tool-only 空 Viewer 白屏已修复并刷新确认。证据 ID 保留在 W0～W2 专题。

持续回归：批准前变化要求重新确认、同名/过期条件全批拒绝、撤权与取消结算、历史会话只刷新父目录而不广播旧名称。50 项列表完整性有自动化断言，实际视觉验证为暗色两项卡片；亮/暗 50 项长列表及滚动点击尚未手验。小时性能、发行包、其他平台、跨重启自动回执核对及撤销未覆盖，不纳入本次有限完成声明。不可用合成 HTTP 或组件数据测试宣称主题视觉或未做的人工组合已通过。

启动恢复已有本机 Store/session/bootstrap 自动回归：running＋approved 且来源有效的改名保守保存 interrupted/commit_unknown 与 operation ID；审批前不标未知，已提交 ToolRun 回执保持不变；所属活跃 Run 不再建议直接重发，同一 Run 有未知改名时优先要求核对。重复初始化幂等，损坏来源不授予可信提交事实。该测试不执行自动网络核对或真实进程崩溃后重新提交。

## AT2 插件故障与恢复（2026-09-22）

2834项测试通过、7项跳过，lint/types/build通过；原生Electron故障实验63项断言通过，覆盖撤权/管理变更/崩溃/死循环/超时/重复终态/四槽回收。修复故障原因被取消覆盖、重复终态抢占和离库未释放pure-main Run。实际win（ID 3）中，插件等待单文件授权时离库，Run/插件ToolRun/授权均取消；返回后来源审计恢复且无旧批准按钮，macOS既定范围完成。不把13秒循环视为长时内存验收。见 [AT2](plugin-system-at2-fault-recovery.md)。

## AT1 Agent 插件调用（2026-09-22）

全量2805项通过、7项跳过，lint/types/build通过；真实Electron+生产Agent+插件沙箱+SQLite+回环SSE/存储的合成查询通过，零Viewer。更换有效Key后，真实gpt-5.5的合成资源链路通过；实际win库（ID 3/local-minio）也完成安装双批准、单文件读取确认、205行CSV查询及来源详情核对，未打开Viewer。AT2完整故障与长时性能后续验证。范围与复现见 [AT1](plugin-system-at1-agent-tools.md)。

## AT0 隔离 Tool（2026-09-22）

全量 2720 项通过、7 项跳过，lint/build 通过；macOS 隐藏 CSV Tool 与旧 Viewer 共存、输出、跨实例拒绝、撤权广播、取消和路由释放完成 17 项 Electron 合成验证。本段为AT0底座验收；后续真实模型、会话目录和ToolRun接线与UI验收已在AT1完成。完整范围见 [AT0 实验](plugin-system-at0-tool-runtime.md)。

## E1 目录插件（2026-09-22）

全量 2618 项通过、7 项跳过，lint/build 通过；macOS 隔离 Electron 合成链路 11 项通过并检查亮暗截图。已在 win（ID 3）12 页漫画样本验证接管、默认打开方式、关闭重开/工作区恢复、overlay、撤权、停用回退及重新启用；长漫画、大图和持续资源趋势待验收，不使用第一个资料库。契约、复现命令和完整边界见 [E1 目录查看器](plugin-system-e1-directory-viewer.md)。

## macOS全屏标题栏留白（2026-09-14）

- 原生全屏时目录树开关left从75px变为10px，退出恢复；拖拽区域、点击保护区及侧栏折叠后的工具栏留白同步。平台DOM标记来自主进程全屏事件与初始只读查询，页面不按尺寸猜测。
- 新增测试覆盖已全屏时页面初始化、进入/退出、旧初始回复晚到、订阅释放和主窗口主frame隔离；当前工作区全量2608项通过、7项跳过，lint、无输出TypeScript与diff检查通过。
- 按用户既有要求未build或重启，原生事件与新增preload接口需重新加载新版主进程后生效；未将实际全屏点击验收记为通过。后续验证全屏进入/退出、全屏中重新加载，以及侧栏展开/收起的开关命中和标题栏拖动。

## 文件入口常态可用（2026-09-14）

- 顶部文件夹按钮（含浏览器模式入口）不再依赖activeTabId禁用，统一“打开文件模式”；无文件时进入现有WelcomeView，有文件时继续当前预览。系统视图从文件空态打开后，关闭时也返回文件空态。
- 相关工作区测试9项、lint、无输出TypeScript与diff检查通过，未build或重启。当前计算机控制未取得有效页面可访问树，点击没有获得可确认的切换结果，不记为实际点击验收通过。

## 侧边会话逐次展开（2026-09-13）

- 动画补充：新增会话行使用220ms grid高度展开与淡入，已有行保持挂载；关闭分组时保留当前行，下次打开才重置显示数量，减少动态效果偏好下不播放新增行动画。补充后相关9项测试、组件lint与diff检查通过；未build，实际动画流畅度待页面复核。

- 各组默认显示5条，“展开更多”每次增加5条，剩余不足5条时显示全部并移除按钮；收起后重置，组之间独立。已缓存条目直接展开，跨数据页才请求下一页，续页失败重试保留原游标。
- 组件与分组查询测试覆盖5→10→12、按钮消失、收起重置、组间独立、续页请求与迟到响应；9项通过，lint、无输出TypeScript和diff检查通过。未build；本轮实际页面点击受用户同步操作中断，未记为已验收。

## 会话面板固定高度与图标（2026-09-13）

- 面板固定480px高（仅可用空间不足时缩小），分组图标为1.25px细线打开/关闭文件夹，历史图标移到下方会话管理前，面板与Composer使用20px圆角。
- 开发版win（ID 3）实际展开/收起验收组，面板上下边界和底栏位置保持不变，文件夹图标切换正确；聊天输入框及面板圆角已截图检查。相关测试41项、lint、无输出TypeScript和diff检查通过，未build或重启。

## 主窗口快速缩放底色（2026-09-13）

- 后续纠正：整窗实色遮住了macOS目录树毛玻璃，已恢复MainLayout透明，并让启用vibrancy的原生窗口使用透明底色。实色聊天背景仅由ContentArea/AgentRoot持有；无vibrancy平台保留主题底色。新增回归验证毛玻璃窗口在亮暗主题均保持透明。原先全窗涂黑的做法不再有效，也不能作为快速resize灰底已解决的证据。
- 纠正后窗口底色/Windows平台定向测试5项通过，lint、无输出TypeScript与diff检查通过；未build或重启。连续原生resize露底仍待验证，不能以牺牲目录树透明度解决。
- 全量2371项通过、7项跳过，lint、无输出TypeScript检查与diff检查通过。遵守用户不build、不重启、不控制页面要求，未进行真实快速窗口缩放验收；原生窗口底色改动需下次加载新主进程后验证。

## 本机会话组与归档（2026-09-13）

- 补充实际验收：用户授权后，在运行中的开发版win（ID 3）完成分组创建/移组、归档只读与恢复、真实组内读写、组外批准读取、未分组与只读组拒绝、运行中权限变更拦截、页面重新加载、ID 4隔离及亮暗主题宽窄布局。修复新组/选择组弹框初始可见挂载导致的StrictMode Portal丢失。修复后全量2372项通过、7项跳过，lint、无输出TypeScript与diff检查通过。详细记录及未覆盖项见 [会话组实际验收](agent-session-groups-live-acceptance.md)。

- 自动化：当前工作区全量2369项通过、7项跳过；末轮删除条件原子校验及归档页样式调整后，相关Store、orchestrator和会话UI共180项再次通过，lint与`tsc --noEmit --incremental false`再次通过，`git diff --check`通过。
- 覆盖：本地组和归档重开保留、owner/library隔离、禁止嵌套与跨组越权、运行中改组/归档拒绝、版本冲突、归档恢复及删除门禁、组分页与迟到响应、组内读取/读写与组外审批、未知文档工具、目录祖先漂移、媒体上传提交前复验。
- 未执行：仍未build或完整重启应用；指针自由拖动在当前控制中无可确认位移，不记为通过。连续原生窗口缩放、精确阈值、Windows及真实媒体长上传未验收；永久删除和大量分页由自动测试覆盖。后续继续使用非第一个资料库与当前环境可达的本机MinIO。
- 当前契约：[本机会话组与访问](agent-session-groups-and-access.md)。纯客户端数据不会跨设备同步，目录授权不是OS沙箱；真实网络与目录并发变更仍需场景验收。

## Agent 目录发现补充验收

- 阶段收尾：验证候选答案在delta、Session快照和失败/取消路径均不泄漏，核对期仅显示“正在核对结果”，正式答案只出现一次；主进程仍可在核对后继续工具。验证5/10/20/40/60秒有界抖动退避、Retry-After秒数/日期及60秒上限、等待期间取消，正文恢复后隐藏过时重连提示。回环Electron烟测和真实8文件验收见 [运行恢复](agent-run-reliability.md)。

- 运行恢复：注入真实 Electron `Error('net::ERR_CONNECTION_CLOSED')`，验证首字前有界重试与取消；已显示文本不原样重放，未尝试非只读工具时至多2次新轮次续接，取消/非只读/超限均停止。长任务候选结尾核对仅一次，不重复成功工具或将片段误存为 final；见 [运行恢复](agent-run-reliability.md)。
- 正式窗口真实回归已完成：32个本机合成文件，33次只读调用（含1次按列续读），逐文件前250行覆盖无缺口；发生重连并成功压缩1次，最终范围与总额正确，候选总额错误被完成核对纠正。该验收不覆盖MinIO长任务或写操作中断。

- 活动状态行：文件读取 preparing/running 时“图标 + 准备读取/正在读取 文件名”，不显示完整路径或重复执行状态；终态不扫光。工具执行/流式正文/审批时不重复通用等待行，压缩状态来自 main currentStep，不伪造历史压缩事件或 reasoning。解锁后检查亮暗主题扫光方向/对比度、窄窗长文件名、reduced-motion、终态停用和用户向上阅读时不抢滚动；本轮锁屏期间未做视觉或真实 UI 验收。

- 2026-09-09 解锁实测已验证短文件读取、等待/终态与真实压缩状态出现；发现并修复扫光缺少固定底色造成字形消失、摘要24条上限造成长任务中断。摘要超额条目只允许校验后无损合并，不截断事实；固定预算前250行的压力任务已触发真实压缩，但修复后的全程续跑受上游连接关闭及模型提前结束影响，尚未通过。完整记录见 [旧正文清理](agent-context-pruning.md)。

- 旧正文清理：同一超预算 fixture 对照启用/禁用清理，验证摘要调用次数减少，近期两个完整 Tool 轮次与约40k输出保护、至少20k收益门槛、失败/写回执/Skill/未消费及未读完结果不清理。原始 ToolRun 不变，摘要失败不提交暂存清理，计量经既有回调重建基准。见 [旧正文清理](agent-context-pruning.md)。

- 手动付费压缩验收：`OMNIFLOW_CONTEXT_LIVE=1 node tools/agent-context-live/run.mjs` 使用隔离消息预算、合成读取历史和真实 gpt-5.5，覆盖未压缩基线、正文清理后回读、三轮连续摘要及版本变化恢复；不改变模型正式窗口。该验收不是 UI/IPC/权限/MinIO 端到端测试，详细范围及报告字段见 [旧正文清理](agent-context-pruning.md)。

- 当前 Run 有序摘要：跨普通用户/助手文字合并 Tool 候选时，原始文字原对象和相对顺序不变；真实内部摘要与伪造前缀分开处理；受保护/未消费轮次不跨越，摘要输入超预算拆批，失败原子回滚。付费 fixture 的三个摘要检查点各只调用一次模型，并追加“已报告变化但尚未重读，当前值未知”的时序探针。

- file.read 省略 limit 时不受 200/2000 行限制，按默认 10000-token 与剩余上下文输出；覆盖超过2000行的单次读取、长行续读和小预算完整 envelope。成功记录仅“已读取 文件名.后缀”，无完整路径、“可继续”、展开按钮或详情 DOM，失败与审批仍可见。

- 上下文统计验证：请求前估算、响应后实测基准与增量、工具续接、压缩失效、usage 缺失、缓存输入及会话恢复继续有效；Run revision 连续递增。Composer 暂不显示统计行或占位，最后的单数字展示留待 UI 收尾；累计用量和当前占用必须分开，见 [上下文计量](agent-context-accounting.md)。

- 模型适配验证：未知模型保持协议回退，已知模型省略不支持的 effort；远端提示词不进入 system，能力 false 能收窄 Tool 与 Skill，工具禁用时模型返回调用也不得执行；Run 续接保持同一适配快照，模型切换不修改在途 Run。详见 [模型执行适配](agent-model-adaptation.md)。

- 验证 file.search 的 glob 内外一致，空候选匹配页仍能续页；file.grep 验证路径、行号、上下文、版本、跨文件续搜和累计 skippedFiles。无匹配但未扫描完或存在不可读文件时不得显示完整无结果；host 搜索审批显示模式，file.grep 工具行保持无框。详见 [文件与正文搜索](agent-file-search.md)。

- 内部正文同一 Run 续读在强 ETag 未变时使用 304，不重复传输正文；权限撤销、存储离线、内容变化不能静默使用缓存。覆盖缓存 Run 隔离、TTL、16 MiB / 16 项上限及 Run 结束清理。上传返回完整扩展名与实际 path，模型直接读取该路径，不猜 basename；补全路径失败仍报告 committed。实测记录与未覆盖项见 [统一文件读取](agent-unified-file-reading.md)。

- `file.read` 内外 UTF-8 读取具有相同行号与续读字段；长 Unicode 行续读无缺失，内容版本变化拒绝续读；host ask/auto 确认、full-access 放行。目录最多 100 条，超大内部页自动缩页而不跳过节点，host 路径不生成资料库定位动作。详细限制和验证见 [统一文件读取](agent-unified-file-reading.md)。

- 使用隔离 fixture 或非第一个 macOS 资料库，验证不展开目录即可分页列举、搜索并精确定位 `/音乐`；离线存储不阻止元数据查询。
- 搜索节点后调用媒体检查；合并写操作返回的节点后，先前发现仍可使用。跨库节点、缺失路径、重名路径与游标条件变化必须拒绝。
- 向非当前 UI 目录提取音频，验证实际目标节点且保持 UI 目录；准备后重命名或移动目标应停止提交，不改存本机。
- 列表结果过大时缩小 limit 从原 cursor 重试，不能静默截断后跳页；工具过程保持紧凑无框展示。
- 本机真实 gpt-5.5、MinIO、PostgreSQL 目录分页 / 子树搜索 / 路径解析、内部音频保存及离线源提示已验收，记录见 [Agent 资料库目录发现](agent-library-discovery.md)。视频提取与重名保护追加验收受模型余额不足阻塞；全部主题、尺寸和云端部署未覆盖。

更新时间：2026-09-03

适用范围：`omniflow-app` 前端、Electron、IPC、工作区、文件树、文件预览、上传、内置浏览器和资源捕捉相关改动的提测、自测与 review 验证。

## 1. 概述

自动化检查以仓库脚本和测试为准。矩阵用于选择受影响的交互、失败路径与实机场景。用小节标题或具体操作检索，历史验收不能替代本次复测。

## 2. 通用基线

查看器贡献的同 tab 切换、旧恢复 key、不同 viewerId 的 Warm/Cold 隔离、缺失回退及节点清理见 [B2 验收](plugin-system-b2-viewers.md)。只读查看器的授权不包括写入。手动写入及其批准流程见 [M1](plugin-system-m1-manual-commands.md)。第三方隔离候选已通过 C1 开发实验自动验证及 macOS 原生交互验收，见 [C1 SDK 与隔离实验](plugin-system-c1-sdk-isolation.md)。

第一方 CSV 的真实授权、206 行分页、撤权销毁、关闭重开恢复、工具区往返、亮暗主题和原文件属性 overlay 已在第三个 win 资料库的本机 MinIO 验证，见 [C2 验收](plugin-system-c2-csv-viewer.md)。自动回归覆盖跨库/撤权/版本/迟到回包，不使用第一个资料库；保留合成 CSV 供复测。


外观系统的配色/目录图标组合、预览取消、账号隔离、保存恢复、CodeMirror 与 overlay 快照检查见 [A1 验收记录](plugin-system-a1-acceptance.md)；实际未完成项不能被单元测试结果替代。

常规代码改动运行 `npm run check`，具体步骤由 [package.json](../package.json) 维护。开发准备和构建准备共享部分产物。全量构建不包含安装包与发布签名，打包前查[发布流程](local-macos-signing-and-release.md)。

## 3. 按改动类型验证

### 3.1 路由 / 页面编排

适用改动：

- `views/`
- `router/`
- `layouts/`
- 页面级模式切换

至少验证：

- 页面能正常进入目标路由
- 刷新后能恢复到正确页面
- 登录态要求没有漂移
- 存在本地 token 的冷启动会等待认证 bootstrap 和 application/auth runtime 启动后再挂载受保护页面
- 从目标页面返回上一路径时行为正常
- `/libraries` 仓库文件夹素材在亮色、暗色和跟随系统主题下保持透明背景；暗色校准只作用于文件夹像素，PNG 透明区必须与页面 `--app-bg` 完全一致，不出现包围素材的矩形色块。名称在文件夹下方居中展示，长中文、长英文和无空格名称均最多换行三行并在超出后省略，网格行高不因名称长短跳动。收藏与更多只在指针进入文件夹实际图形区域或操作按钮取得键盘焦点时出现，始终显示在素材上层，移入按钮不闪退，移到名称或图形外空白处不提前触发。右键“重命名”在同一名称槽行内编辑且自动全选，不再打开弹框；`Enter` 或失焦只提交一次，`Escape` 取消，失败后保留草稿，成功刷新页面后名称仍保持
- `/login` 在亮色、暗色和跟随系统主题下保持冷色背景、玫瑰面板、主卡与品牌强调的对应层级；未保存过主题且账号未配置主题偏好时默认跟随系统，已有明确亮色 / 暗色选择继续保留。粉色面板右上角的太阳 / 月亮按钮直接切换目标主题，支持鼠标与键盘且不影响表单提交。React 首次渲染直接使用已保存主题和系统偏好，避免挂载后的明暗跳变；背景、卡片、中心形体和登录 / 注册表单平滑过渡，新增表单控件轻微错峰进入，`prefers-reduced-motion` 下取消水滴形变、液化滤镜、旋转、缩放与错峰动画；登录 / 注册两态及 `920px`、`560px`、`320px` 视口均不发生遮挡或溢出，窄屏始终保留切换到另一认证状态的入口且隐藏入口不进入 Tab 顺序

边界路径：

- 无数据、无 active file、无 active browser tab
- 直接打开深层路由

### 3.2 Library Detail 工作区

适用改动：

- `views/library/detail/`
- 工作区模式切换
- tab / browser / search-home / file-viewer / tools / system 关系
- `features/workspace-resource-release`
- 设置、个人主页、上传中心、回收站、标签 / 存储 / 浏览器映射等从旧全屏页迁移到工作区视图的入口

至少验证：

- `search-home -> file-viewer`
- `search-home -> browser`
- `search-home -> tools`
- `browser -> file-viewer`
- `browser -> search-home`
- `browser -> tools`
- `browser -> system -> browser`
- `file-viewer -> system -> file-viewer`
- `search-home -> system -> search-home`
- `tools -> file-viewer`
- `tools -> system -> tools`
- 文件与设置等系统视图共用标签栏：在两种模式间切换时保持可见，当前高亮正确；无文件 tab 时仍显示系统 tab；关闭最后一个系统 tab 回到来源工作区，工具/Agent 模式不保留标签栏占位。
- 文件与系统标签以短标题和约 128 个全宽字符的长标题验证自然宽度与省略，悬停可查看完整名称。常态、悬停和选中使用三档圆角底色，不画选中边框。悬停显示关闭按钮时宽度稳定，键盘聚焦有焦点框且可关闭，外部本地文件使用独立暖色底。同时打开两个长标签并缩窄窗口，核对标签宽度稳定、顶部横条可到达两端、更多菜单可选中被遮住的标签、关闭退出仍折叠。
- macOS 的 Win 资料库暗色窗口检查媒体入口与「更多标签」的新图形。双音符能打开媒体浮层，显示已暂停的音轨。无溢出时竖三点可辨，单击保持菜单收起。打开长文件标签后，通过更多菜单选回被遮住的 ASMR 标签。
- 同一窗口检查音乐标签关闭叉居中，悬停与键盘聚焦使用中性圆角底。鼠标关闭音乐标签、用 Tab 聚焦并按回车关闭测试文本标签均通过。
- 在亮暗主题及文本编辑器底色下浏览溢出标签。让标签图标和选中标签的圆角边缘经过两侧遮罩，检查从清晰到模糊的过渡是否连续。起点仅右侧渐隐，中段两侧渐隐，末端仅左侧渐隐。单个超宽标签同样显示渐隐。加宽窗口至所有标题可见后，确认两侧遮罩均消失，遮罩下的标签可正常点击、右键及拖拽。
- 混合长短标签双向拖拽，检查拖动项只绘制一份，栏内空槽以悬停底色占位，邻居在松手前让位。覆盖快速反向、文件与系统标签混排、溢出边缘、Esc 和窗口失焦取消，以及落位后立即点击。浮层由释放位置滑入空槽，正式顺序只提交一次，交接时活动页保持稳定。
- 从标签中心和边缘抓起，检查浮层固定抓取点跟随上下左右移动。以浮层中心进入、离开并重新进入标签栏验证空槽与边缘滚动。栏外松手后浮层滑回原位。
- 单独测量松手到浮层首次移动的时间。分别覆盖槽位已渲染以及松手才改变槽位。延迟 React 空槽更新时，动画应立即开始，预览确认前浮层留在动画终点，随后完成交接。
- 在 Electron 记录松手输入时间戳、动画启动和第一帧位移。复测主页面待排版、下方组件拦截 `mouseup`、从图标处拖起及捕获丢失。同文档内捕获丢失并继续拖动时仍要响应松手，跨文档失去捕获时清理浮层和空槽，顺序保持原位。
- 分别拖动当前标签和未选中标签，松手后在另一标签上静止超过一秒，再与松手立即移开对照。浮层均完成归位，静止过程中隐藏原生名称和类型提示，且不触发内存采样。落位后移动指针或普通点击应能恢复正常提示。
- 从 Agent、工具或浏览器点击左下设置，设置 tab 打开且顶部第二个资源库 / 文件图标同步选中；重复点击复用同一 tab，关闭最后一个系统 tab 后导航高亮随来源工作区恢复。
- 普通宿主滚动容器在内容溢出时常驻显示主题滑块，未溢出时无空滚动条。目录树和文件标签栏按交互显隐，隔离插件和网页内部遵循自身样式。
- 文件与系统标签溢出时，悬停整排或「更多」显示 3px 圆头滑块，移开 500ms 后淡出，中途移回保持显示。从滑块和上方透明热区分别拖到两端，移出栏外按住仍可拖动。检查标签上沿可点击，全部关闭再打开仍支持 Shift+滚轮，底部无重复横条。加宽至无溢出后，悬停也不显示横条，标题栏拖动区恢复。
- 工具区内部导航可在 `57px～240px` 内拖动，默认 `208px` 并显示排序手柄；收窄时名称单行省略，最窄状态只保留图标且悬停可查看全称，键盘调整边界正确；达到 `180px` 后显示排序手柄，鼠标 / 键盘重排与工具点击互不误触，松手后持久化并可由同账号另一平台恢复。分割线左侧顶部双箭头可平滑收至同一纯图标形态且按钮纵向位置不跳动，手动拖到 `57px` 时箭头也转为展开方向，再次点击恢复收起前的宽度
- 点击双箭头收起时，卡片、文字省略、拖拽点隐藏、按钮位移和箭头旋转随真实宽度连续变化；工具图标固定在左侧 `28px` 中心线且卡片始终保持 `32px` 高，不允许先在旧宽度中间跳出纯图标再整体左移。按钮常态无背景，悬停为圆形高亮，展开态与排序拖拽点同轴，纯图标态与工具图标同轴。分割线连续拖动期间不逐帧触发整个工具工作区 React 重渲染，松手后只提交一次宽度
- 目录树、工具导航和工具内局部分隔线的鼠标命中区都收敛到边界中心 `6px`；连续交替拖动三者并快速折叠/展开目录树和工具导航时，分隔线不抢事件、不出现宽区域误命中、文本误选、卡顿、宽度跳回或残留 `col-resize` 光标。任一拖拽结束或组件卸载只清理自身拖拽会话
- 在 `1×` 和 `2×` 渲染倍率核对右侧工作区描边的 0.5px 常态和 2px 悬停、拖动状态。上、下圆角保持连贯，切换粗细时主内容区位置和 6px 拖拽热区保持稳定。
- 纯图标态的视觉框仍为 `32px`，但每个工具入口约有 `40px × 38px` 透明点击热区；相邻入口不误触，最上方入口不遮挡折叠按钮，最下方入口在侧栏边界内仍可点击
- 页面切走再回来，workspace 缓存恢复正常

2026-09-23 设置导航高亮修正：资源库 / 文件入口与共享标签栏统一由 `file-viewer` / `system` 模式推导。macOS、非首个 Win 资料库（id=3）实测 Agent→设置→关闭返回 Agent、工具→设置→重复点击复用→关闭返回工具，第二个导航图标与当前工作区一致。`lint`、全量测试（421 文件/3282 项通过，3 文件/7 项跳过）和 `build` 通过；本轮未单独手验浏览器来源及其他系统视图。

2026-09-23 收尾验证：macOS、Win（libraryId=3）实际通过文件→设置→文件→设置、仅系统 tab、关闭最后一个系统 tab，以及工具→设置→关闭返回工具。插件命令页已验证亮暗主题下滚动，右侧没有默认亮色轨道；外观字段说明在亮暗模式可读，验证后恢复原跟随系统模式。`lint`、全量测试（421 文件/3282 项通过，3 文件/7 项跳过）及 `build` 通过；本轮未逐一手验嵌套来源/提案列表与独立工具审批区，也未重跑全部系统视图。

2026-09-23 滚动条常驻验证：macOS、Win（libraryId=3）实际确认插件命令页、QQ 歌曲列表在鼠标移出并停止操作后滑块仍可见，目录树原交互显隐保留；设置页亮暗模式及合成 JSON 的 CodeMirror 横条可见，文件/设置标签切换正常，验证后恢复跟随系统并关闭临时验证文件标签。`lint`、全量测试（421 文件/3282 项通过，3 文件/7 项跳过）及 `build` 通过。未逐一手验全部归档、歌词遮罩、浏览器弹框与文件标签溢出/Shift+滚轮组合；本次不覆盖 Windows/Linux，也不改变隔离插件或网页内部 CSS。

边界路径：

- 关闭最后一个浏览器标签后留在浏览器空白起始页，地址栏清空，书签栏可用
- 将空白新标签拖出，再在副窗点「+」新建一页。两种入口都应只显示一行书签。分别收窄和拉宽主副窗，核对末尾完整放得下的书签留在栏内，其余按顺序收进「更多书签」，全部放下时收起更多按钮。检查地址栏和书签栏之间的横线已移除，书签文件夹与目录树的图形一致，右侧「更多书签」显示黄色文件夹。主窗切回文件区后，从副窗的根书签、文件夹及「更多书签」打开网址，确认菜单和网页都留在操作的窗口。
- 在书签栏和子菜单右键网页、文件夹和空白处，检查系统菜单的操作对象及所在窗口。打开书签管理，将书签拖入文件夹、在同级换位、沿路径拖回上级，重新打开管理器核对归属和顺序。
- 编辑嵌套书签时，位置显示完整路径；选新目录后取消编辑应保留原归属，保存才生效。编辑文件夹时，自身及其子目录不可选。主窗和分离窗分别点一次星标，在右侧回执点「更改位置」，确认新目录后核对刚收藏的书签。
- 书签长菜单已在隔离的 macOS Electron 主窗和 450 px 宽分离窗验证。从左上、右下展开短菜单及含 72 项的子菜单，连续悬停至第三级，滚到末项并点击，均打开对应书签。冷缓存样例中首屏请求可见行的图标，滚动后末项显示网页图标，缺图的条目显示地球。
- 当前没有 active file 时退出 browser
- system tab 重复打开同一入口不创建第二份视图
- 打开 system view 后，正在播放的音频 / 视频不中断
- 上传中心 system view 打开 / 关闭不影响后台上传队列
- 回收站 system view 恢复 / 彻底删除 / 清空后列表更新，目录树快照标记刷新；彻底删除和清空会清理当前账号下可识别节点的 Text draft，无法枚举完整子树时显示明确警告
- 个人主页 system view 从目录树右下头像打开，修改头像 / 昵称后入口头像同步
- 资源监测 system view 能打开、刷新、展示空态 / 错误态、V2 统计仪表盘、资料库排行、业务集合、基础文件类型、集合内部构成、资源探针状态、探针可用性图谱、可见 / 回收站 / 孤儿对象状态维度和历史 provider 类型值标记；资源组成主图使用图表库渲染并支持业务集合、基础类型、集合构成、资料库、物理存储、资源状态维度切换，主图明细列在明暗主题下均可读且不与全局摘要重复；资料库详情页分布统计、V2 仪表盘统计和采样请求携带当前 `libraryId`，provider / 基础设施探针不按资料库过滤；探针历史由应用级 runtime 维护，离开资源监测页面后仍会继续按 5 分钟周期探测，退出登录后清空；V2 `/dashboard` 展示路径应能表达基础文件类型、业务集合类型和交叉矩阵；到存储设置、迁移任务、当前资料库回收站的跳转关系正常，仓库页入口不能在缺少 `libraryId` 时直接打开回收站；点击“记录样本”能写入一条历史采样并提示样本 ID；它不影响文件 tab、上传任务和媒体播放
- 右键仓库卡片与点击「更多」应显示相同的 macOS 原生动作。空白处右键可新建库，空列表仍保留入口。检查 Esc 取消、菜单更换和离开页面时的迟到回执。原生请求失败或无桥接时，使用同款紧凑应用菜单。重命名进入目标卡片内的输入框，释放和删除打开对应仓库的确认框。
- 使用合成库验证「加锁…」「移除仓库锁…」和双击未解锁仓库会直接发起系统验证。取消验证后页面和小锁标记保持原状。检查同一会话内再次进入会复用授权。仓库详情与回收站的直接路由在未授权时不会挂载工作区，锁定页按钮直接发起验证。模拟锁屏、迟到验证回执和远端访问拒绝，确认内容撤回、音视频停止且重新进入需要验证。检查其他库、旧版后端和 Keychain 无法使用时的状态。
- 模拟库摘要锁标记滞后或缺失。双击仍须读取最新访问状态，并在首页完成系统验证。延迟验证成功后的路由权限读取，确认过渡中未显示权限检查页或锁定页，权限通过后直接挂载详情。检查直接访问未解锁仓库、状态读取出错及重试的入口。
- 模拟解锁和会话激活事件到达时系统空闲读数仍为锁定。读数恢复后可发起新的系统验证，之前撤销的仓库授权继续失效。交换两种事件的顺序复验，任一条件未满足时不得启动验证。
- 右键释放仓库后，再进入同一仓库时文件 tab、目录树展开、browser tab、系统工作区现场、工具区草稿、viewer 前端 snapshot 和 MediaHub 出声实体都不恢复
- 右键释放仓库只影响目标 `libraryId`；另一个仓库的文件 tab、目录树现场和媒体播放不被清掉
- 删除仓库成功后，本地不留下该仓库可被同 id 恢复的旧工作区现场
- 主动退出登录或 401 登录失效后，所有资料库工作区现场、MediaHub 出声实体和 embedded browser view 都被释放，重新登录不恢复上一个会话的目录树、文件 tab 或浏览器 tab

隔离 Chromium 用合成库验证仓库卡片右键、更多按钮和空白处菜单。模拟原生桥验证动作回传、取消、目标替换、迟到回执和请求失败后的应用回退。应用菜单验证实际指针、Esc、点击外部及各确认框取消。验证只读库列表，未提交资料库写入。真实 macOS 弹出外观待实机核对。

仓库锁在隔离 Chromium 使用两个合成库及模拟验证桥核对。加锁和移除锁更新 16px 卡片图标，直接进受保护路由时验证前不会挂载详情。同一会话重进复用授权，模拟锁屏后立即隐藏内容，迟到的验证结果被丢弃。主进程测试覆盖授权附加范围、锁屏撤销和迟到签名。原生模块编译了 arm64 与 x86_64。签名安装包的系统弹窗和 Keychain 行为待实机核对。

legacy 兼容检查：

- `/settings`、`/profile`、`/upload-center`、`/transfer-center`、`/libraries/:id/recycle-bin`、`/settings/tags`、`/settings/storage`、`/settings/browser-file-mappings` 只作为迁移期兼容入口。
- 新增能力、样式基线和主路径验证默认落在 system workspace 或仓库页右侧系统宿主，不再以 legacy 全屏页作为推荐入口。
- legacy 路由删除前，只需要确认直接访问不造成明显崩溃；不要为它们重新扩展独立交互。

### 3.3 文件树 / File Explorer

适用改动：

- `features/file-explorer/`
- 目录树节点装载
- 2026-12-06 在 macOS Electron 的中英文界面，用隔离的第二个合成资料库实测原生多选右键菜单。两目录一起设为图集后重新打开菜单，图集已勾选。两个文件可一起设为漫画。混选文件与目录时，迁移弹框列出两项目标并汇总分布，只向所选存储提交一批。全目录、全文件和混选的删除确认均作用于对应两项，取消时未提交删除，选区外的对照文件保留。此处验收使用模拟 HTTP 和存储回执。
- 2026-11-30 已在独立窗口连接本机 Win 测试库，验证 CLI 新建、改名、移动、回收和增删标签后，已展开目录及标签结果在约 5 秒内更新。手动刷新能更新深层目录并保留选区和展开状态。首次进入读取根目录，展开「测试」仅新增该目录的直接子项读取，后续版本检查保持懒加载。
- 在非首个测试库展开子目录，以 CLI 创建、移动、改名或回收文件，保持窗口可见时观察根和展开分支自动更新。折叠目录后从 CLI 修改其内容，再展开应显示新内容。切到终端继续操作、最小化后恢复、在行内重命名时等待自动检查，核对选区、草稿和开合状态。
- 从 CLI 创建、重命名、删除文件标签或改变节点绑定，核对侧栏标签、附近色点及当前标签结果。根菜单的「刷新」应立即校对目录和文件标签。版本读取失败后恢复网络，或切到其他资料库再收到旧响应，核对重试和作用域隔离。
- 上传后树刷新
- 重命名 / 删除 / 移动

至少验证：

- 根节点和子节点能正常展开；首次懒加载在 children 就绪后才播放展开动画，同一点连续点击不会漏掉展开或折叠
- 在非第一个资料库打开共享选择器。检查亮暗主题中 24px 条纹、收起与展开的箭头居中、同层图标与名称对齐，以及所选路径。单击选中，箭头或双击原地展开，键盘方向键可移动并展开或折叠。确认根目录和多层目录各返回正确路径，重开可展开并定位有效初始目标。选文件模式只允许确认文件，显示完整文件扩展名。关闭后重开的请求与旧分支请求隔离。
- 检查横向弹窗在窄窗口中的适配，顶部面包屑截断后仍能查看完整路径，可选祖先可定位并选中。首次打开直接呈现初始展开状态，在列表内开合时箭头和可见行平滑过渡。减少动态效果偏好下可即时开合。
- 目录树文件、普通目录和内置类型目录的节点图标使用 `17×17px` 槽位。检查开合两态、同层名称起点和行距。带字幕角标的音频图标保留原角标尺寸。
- 展开深层目录，将侧栏从常用宽度拖至最窄再拉宽。检查目录名末尾省略、文件扩展名按显示设置保留。鼠标移过目录树节点、分组标题、「最近打开」和标签时，行底色保持不变，也不弹出气泡。沉浸风格下核对选中底色距侧栏内边各 6px。不同层级的一到三枚色点均应完整可见，最右一枚对齐。无标签行的名称可用到行末。检查长名称重命名和选区。
- 目录树从无溢出到溢出时，行尾位置保持稳定。悬停在树内或滑块位置均不显示滑块。单次滚动立即显示，连续滚动保持可见，停止约半秒后淡出，无需移开指针。拖动滑块到树外仍可滚动。检查文字、扩展名、选区不动，滑块与分栏调宽各自响应。
- 在最窄侧栏展开一个深分支，再慢慢拉宽。反向从宽栏展开同一分支，收窄后收起，保留另一条较浅的展开分支。两种缩进偏好都应随拖动即时调整，剩余分支放得下时恢复每级 20px。同一栏宽和展开状态应得到相同缩进，上下滚动经过最深行时名称位置应稳定。
- 在「设置 → 文件与存储」切换两种缩进，核对展开状态与选区。「前两级固定」下观察另一个浅分支，「整树等距」下观察所有层级在开合及快速反向时的横移，右端色点应保持原位。开启系统减少动态效果后再检查。切库、换窗口或重启后核对保存的选择。
- 非归档内置类型目录通过右键「打开原始目录」或定位内部节点后显示折叠箭头。手动折叠后检查箭头消失，重新打开能再次显示子项。
- 展开普通目录并折叠，刷新其父目录后直接用箭头再次展开。让首次请求失败并检查提示及转圈消失，下一次点击能重新读取，不改变选区或打开预览。
- 目录树顶部右侧的搜索、展开和收起随分栏宽度移动。侧栏折叠时按钮隐藏。搜索输入框打开即聚焦，检查 Esc、遮罩和关闭按钮，以及内置浏览器工作区的 Overlay。
- 使用至少三层的合成目录验证顶部展开和收起。未选中目录时无法展开，连续展开只在所选分支逐次推进，同级其他目录的开合状态和子项请求均保持原状。分支内隐藏展开箭头的目录会跳过，单独选中后可打开它的原始目录。选中目录后点击收起，重新展开外层时后代仍收起，其他已展开分支保持原状。点空白取消选区后，点击收起会折叠全部层级。覆盖多选、仅选文件或不可见节点、选中分支加载中收起和加载失败重试。
- 选中目录时核对亮暗主题强调色选区。点击右侧不可聚焦的留白或把键盘焦点移到树外，选区保留并显示中性灰底，收起提示变为「收起全部目录」。回点原目录恢复强调色和选中范围。直接从树进入工具栏时保持选中范围，工具栏的鼠标和键盘触发都核对实际收起层级。覆盖点击独立 WebContentsView 后直接返回工具栏，包含原先聚焦树内输入框时 Chromium 恢复旧焦点的路径。
- 在 macOS Electron 窗口使用原生指针点击目录树顶栏三个按钮，确认拖窗区域避开各按钮热区，按钮左侧空白仍可拖动窗口。改变侧栏宽度后复验按钮及留白。Chromium 中的 DOM 点击只覆盖 renderer 事件，原生命中单独验证。
- macOS 上分别右键目录树空白、文件夹和文件，检查系统菜单位置、亮暗外观、子菜单当前项、Esc 取消与属性入口，菜单应只显示 OmniFlow 提供的条目。内置类型子菜单跟随目录图标主题，在实际尺寸下核对可见大小与一级图标接近，名称和勾选对齐。其他平台的 Overlay 菜单使用相同的条目和命令。连续开菜单或切换资料库后，旧菜单的结果不能作用到新的选区。
- 打开「个性化 → 内置类型快捷菜单」，右键文件夹检查六个类型、当前类型的透明底细圆角框，以及下一行归档动作。选漫画后开启归档，再次右键应显示「关闭归档」，归档盒图标应与漫画文件夹的主题色一致。切换图标主题时，两处颜色应同步切换。检查默认、漫画和漫画归档三种状态，归档操作下方都应恰有一条分隔线。再点一次已选的漫画图标，检查「默认」被选中且「开启归档」置灰。此时再点「默认」应无配置请求。文件只显示默认、漫画和 ASMR。关闭偏好后应恢复原子菜单。分别核对系统菜单和浮层的类型图标、悬停名称与操作结果。
  2026-11-30 已在独立 macOS Electron 窗口核对暗色原生菜单的漫画选中框、同菜单标签圆点及点击视频的动作回执。隔离 Chromium 使用模拟节点和请求验证了设置开关即时生效、刷新恢复、选择漫画及开启和关闭归档，并核对浮层的亮暗外观、方向键和回车。Windows、Linux 和较早版本 macOS 尚未实机验收。
  2026-12-01 在独立 macOS Electron 窗口用模拟节点核对普通文件夹的灰显开启项、未归档漫画的中性色归档盒，以及漫画和音乐的「关闭归档」及对应配色。
  同日复测了七列对齐。macOS Retina 原生菜单的前六个文件夹图形与下方色点中心横向相差最多半个物理像素。「新建文件夹」与默认类型的可见图形均为 28×24 物理像素。独立 Chromium 浮层验证了三个文件类型、六个目录类型以及快捷标签不足七个时的列位置。
- 在根空白、普通文件夹、内置归档、普通文件和媒体节点的一级菜单核对细线图标。查看普通行、子菜单入口、悬停选中的着色，以及亮暗主题和 1×、2× 下的清晰度。内置类型的实际类型图标和勾选在子菜单核对。
- 在目录树右键嵌套目录下的文件，隐藏后缀时仍可复制含后缀的相对路径及带仓库名的路径。核对复制和移动弹框从一级目录开始，顺序与目录树一致。核对仓库下拉和库内路径同处一行，双击后原位编辑。回车后应匹配并展开路径，输入带仓库名的路径时同步切换仓库。输入 `/` 可选择根目录。
- 在复制和移动弹框中，选中嵌套目录后切换列表／网格，核对路径、目标与确认按钮；双击网格子目录，再返回上一级。分别检查空目录、子树不可选、加载失败重试，以及带锁和普通仓库名的对齐。
  2026-12-01 已在隔离 Chromium 的模拟资料库验证复制与移动入口、视图切换、键盘连续进入目录、从空目录返回和锁库延迟读取。在 380×560 的深色窗口核对了长标题、胶囊、三列网格和下拉文字对齐。
- 分别验证复制和移动。切到已获授权的目标库可直接选择子目录。切到未授权的带锁目标库只检查状态，点击「解锁以浏览」后才发起验证。取消验证可重试，成功后定位预填路径，未找到时不可提交。重锁隐藏目录，重新解锁后需再次确认。确认前检查跨库双方权限，核对提交的目标库和父目录 ID。
- 在列表与网格中从库根、原父目录和跨库子目录新建文件夹。校验名称、冲突、Esc 取消、多选和源子树限制。写成功后自动选中，取消传输保留该文件夹。选定父目录失效时禁止回退到库根，写成功但读回失败时仅刷新。验证窄窗、简中和英文。
- 分别右键普通文件和音视频文件，切换内置类型快捷菜单设置。内置类型应始终位于首行；「在浏览器打开」与适用的「在媒体处理中打开」「插件工具」应位于下载与标签之间，同组相邻。只有一个可用打开方式时仍有一组，分隔线不重复。工作区页签右键保留关闭命令在前的顺序。
- 在普通、内置类型和归档文件夹的右键菜单中，「属性」之后应有「复制相对路径」「复制仓库路径」「复制到...」「移动到...」。复制折叠的文件夹仍应包含后代。复制和移动均不可选择自身或后代，移动也不可选择原父目录。目录树空白和工作区页签菜单不显示这些操作。
- 双击文件能正确打开
- 普通点击文件名、文件图标和同一行空白都能切换为单选并清掉旧范围；先单击一个节点，再按住 `Shift` 点击另一节点时首尾都被选中，反向范围同样成立；按住 `Cmd/Ctrl` 可增量切换，点击展开箭头只展开目录而不改变选区
- 上传成功后节点出现在预期父目录
- 从内置浏览器拖拽图片、媒体或明确下载文件到目录树可进入上传确认；普通本地文件拖拽上传仍走原链路，普通网页链接不误触发上传
- 网页图片连续拖入同一目录时，应保留原文件并以 `图片 (1).jpg`、`图片 (2).jpg` 保存副本，提示显示实际保存名。普通上传确实失败时，提示显示文件名及失败原因；提交结果不明时使用待确认提示。
- 分别通过菜单选择单文件、批量文件、文件夹，并通过本地及网页拖入复验相同的上传确认入口。单文件不重复统计。批量显示总数、总大小及前三条，文件夹显示根名称和子项相对路径。展开完整清单后仅文件列表滚动，目录、存储选择和「上传」按钮位置可操作。核对图片、视频、文档、音频和压缩包的描边图标，混入没有专用图标的格式（如 XLSX）时，显示 Lucide 通用文件图标且文件名对齐。
- 2026-12-06 在隔离的 macOS Electron 生产构建中，以真实磁盘路径触发 Chromium 文件拖放。单独拖入含两级子目录的文件夹，以及将文件夹和单个文件一起拖入时，确认框列出的相对路径均正确。确认后对照本机模拟存储核对了四个文件的内容和所属目录，空目录与 `.DS_Store` 均未创建。
- 亮暗主题下展开上传框的存储桶和路径选择器的仓库下拉，检查四角只有一层中圆角轮廓。核对触发器的内缩箭头、存储健康状态和当前选中项。启动时优先显示默认存储配置，后台健康状态变化不重置手动选择。使用键盘验证进入和退出下拉。
- 使用模拟探针验证红桶点「上传」重新检查，仍红时在下拉旁提示并保留文件、清单状态和目标目录。选择绿桶再次确认，或让原桶恢复后再次确认，成功时只入队一次。检查期间防重复提交，取消或切库时关闭会话，迟到结果不得入队。未确认存储桶可用时不创建上传目录或上传任务。新建文件仍使用自己的健康优先规则和一分钟探活新鲜度。
  2026-12-01 在隔离的 macOS Electron 主窗口和浮层窗口验收亮暗主题、单文件、48 文件折叠与滚动、文件夹相对路径、换桶重试和检查中取消。使用模拟文件选择、存储探针和队列，验证了跨窗口回执及入队参数。
  在同一夹具中核对 XLSX 和未知扩展名共用通用文件图标，文件名与其他类型同列对齐。
- 文件夹属性先展示基本信息，聚合后展示大小、存储分布及「包含」行的文件数和子文件夹数。用空目录、仅含嵌套子目录、含多个桶或重复文件引用的目录核对计数。即使子目录没有展开也应计入，起始目录本身不计。旧服务缺少子文件夹数时仅显示文件数，请求失败或缺少分桶数据时显示「统计暂不可用」。
- 从目录树打开一级目录和嵌套节点的属性，「位置」应包含节点自身名称，文件后缀只出现一次。嵌套长路径应在值列内换行，完整名称和存储占比均可读。
- 对同一目录分别打开属性和存储迁移，检查每个存储各有一根条。用文件数与容量占比不同的样例核对两处的百分比，再检查同一存储下的多个桶、全零大小和总大小未知的显示。窄窗口及暗色主题下要能读到完整名称、文件数、容量和占比。
- 文件属性优先列出已记录的存储服务和桶，保留服务地址及对象键。缺少桶记录时显示「未记录」，包括服务端用当前配置推断出默认桶的情况。
- 在根目录、已展开目录和未展开普通目录右键新建文件夹时不出现弹框；后端自动避让同级“新建文件夹”重名，返回节点立即出现在正确父目录并展开全选名称。直接失焦或按 `Enter` 保留默认名称，修改后失焦只提交一次重命名，按 `Escape` 退出编辑但保留新目录；快速重复触发不会并发创建多个目录，创建失败不插入临时节点
- 文件和目录节点在目录树内移动必须正常；单文件拖到 Finder / Explorer 时生成同名文件，目录和多选不误触发导出；不得从 Semi Tree `dragstart` 调用 `webContents.startDrag()`
- 单个普通文件拖到已打开的内置网页时，网页 dropzone 收到同名真实 `File`；同一手势仍可完成树内移动和 Finder / Explorer 导出，目录、多选、归档目录和特殊节点不触发网页投递
- 删除和重命名后树状态正确；从目录树或任一归档卡片删除子树后，对应 Text draft 被清理且旧 writer 不能写回

2026-12-15 在 macOS Electron 的隔离第二库 Win 的 `/测试` 下用合成目录复验亮暗主题。334px 侧栏中滑块显隐前后、240px 侧栏中指针移上滑块前后，长文件名与扩展名坐标均保持不变。常态、悬停、按下时滑块均宽 4px。单次滚轮、快速移回、拖出侧栏再继续滚动、拖至两端、分隔线两侧调宽、侧栏折叠恢复、无溢出和减少动态效果均通过。未在 Windows 或 Linux 实测。

2026-11-30 在隔离 Chromium 的资料库详情页用合成目录验证了两种缩进。打开设置切换后，已展开的 14 层和选中文件保留，刷新后仍使用所选偏好。整树等距模式下，收起深分支时另一分支的横移有连续中间帧，快速反向从当前位置折返，减少动态效果时直接到位。恢复 200 层展开快照后，两种模式在 240px 侧栏下都没有横向溢出。最深行的三个色点可命中，拖宽至 528px 再收窄的过程中最右色点距边缘保持 11px。

2026-11-29 在隔离 Chromium 的合成目录验证紫罗兰亮暗主题的选区色。点右侧留白或聚焦树外输入后，保留选区并切换灰底。鼠标和键盘都能从树直接触发按选区收起，或在离开树后触发整树收起。隔离 macOS Electron 窗口验证了子 WebContentsView 引起的失焦，以及恢复旧输入框焦点后直接点工具栏和直接点回目录两种路径。

2026-11-29 在隔离 Chromium 用合成目录点击验证选区约束。单选后连续三次展开只请求所选分支，收起后重新展开外层时后代仍收起，其他已展开分支保留原状。核对了单独打开原始目录、多选、仅选文件、选区被折叠隐藏和点空白取消选区后收起整棵树。加载中收起可阻止所选分支迟到的展开，同级另一分支的读取正常完成。

2026-11-29 在隔离 macOS Electron 43.8.12 窗口用合成目录复现标题栏拖窗区域拦截点击。修复后，AppKit 命中三个按钮时将事件交给 Web 内容，左侧空白仍命中原生标题栏。侧栏从 288px 调到 342px 后，使用窗口定向鼠标事件完成逐级展开、全部收起和打开搜索输入框。搜索在该夹具中使用 renderer 弹窗。

2026-11-29 在隔离 Chromium 用合成目录验证连续三次逐级展开、单选隐藏分支后打开原始目录，以及全部收起后重开外层仍保留后代的收起状态。亮暗主题下拖宽侧栏时按钮距右边缘保持 11px，macOS 与 Windows 样式下与主工具栏垂直居中对齐。搜索输入自动聚焦，Esc 或点击遮罩关闭。原生浮层通过模拟会话验证。

2026-11-28 在隔离 Chromium 用合成目录验证生产目录树。折叠目录的缓存刷新后，单击箭头读取最新子项并保留选区。读取失败时转圈清除，再点可重试。「打开原始目录」和定位内部文件均能展开，手动折叠后箭头消失。右键菜单选择由测试模拟，本轮未连接实际资料库。

2026-11-27 在 macOS 的 Win 资料库普通文件夹核对亮色原生菜单的五枚修订图标。两种新建、两种上传及双层硬盘迁移图标另以 1×、2× 亮暗预览检查角标留白和描边清晰度。同一资料库复查了文本文件和普通文件夹的原生菜单，菜单末尾为「删除」，Esc 可关闭。

2026-11-27 在 macOS 的 Win 资料库亮色窗口核对了放大后的普通文件、目录和归档图标。展开及收起音乐目录后，同层图文仍对齐，长文件名所在行正常展示。

2026-11-27 在 macOS 的 Win 资料库亮色窗口展开文本文件和普通文件夹的「内置类型」子菜单。在一级菜单旁核对了 16pt 类型图标的可见宽度、名称及当前项勾选。两套图标主题的 1×、2× 原生位图尺寸由测试覆盖。

2026-11-26 在 macOS 的 Win 资料库核对深色原生菜单的一级图标、选中着色和类型子菜单。圆角版已在普通文件夹上复看。隔离 Chromium 核对了根空白、音频归档和文件的回退菜单对齐、子菜单箭头和属性命令。20 个图标以 1×、2× 合成预览检查亮暗背景和圆角前后差异。

2026-11-23 macOS 目录树原生菜单：在 Win 资料库（id=3）的深色开发窗口中，确认空白处、音乐文件夹和普通文件弹出系统菜单。音乐文件夹的内置类型和归档模式以子菜单出现，「属性」打开对应节点的属性窗口，Esc 关闭菜单后留在原资料库。实机复查了彩色目录图标、子菜单行距及当前音频类型的勾选。彩色与线条资产都有 1× 和 2× 尺寸测试。线条主题、亮色和 Windows / Linux 外观未做实机验证。

2026-09-23 目录树滚动稳定性修正：内容宽度与 CSS 视口下限分离，不再保留拖动前的像素视口宽度；移除重复的图标余量，复用侧栏拖拽状态固定横纵滑块显隐，并处理 StrictMode 下测量调度取消后的恢复。`lint`、全量测试（421 文件/3282 项通过，3 文件/7 项跳过）及 `build` 通过。macOS Electron 的非首个 Win 资料库（id=3）完整刷新后，已检查侧栏 284/374/404px 宽窄往返、长名称横滚到末尾、放宽与折叠后的横条消失、纵向滑块拖动；验收后恢复 404px 和原选中项。界面采样验证了操作前后状态，未做连续逐帧录屏，不能据此宣称所有瞬时闪烁均已排除。

2026-10-22 目录树横纵滑块隐藏延迟：仅对实际 `.tree-container` 的 `scrollbar-color` 添加500ms CSS延迟，交互立即显示，期间重入取消隐藏，不新增JS计时器或React状态。Chrome隔离页面直接导入生产 `DirectorySidebarWrapper`，用45个合成目录制造两轴溢出，实测指针离开后451ms仍可见、552ms透明；250ms重新交互后702ms仍可见，树内焦点保持时不隐藏，失焦后同样延迟。模拟侧栏拖宽结束路径通过，容器309×289内容盒与溢出状态不变，普通容器对照继续常驻。未访问资料库；本轮未另做Electron、Windows/Linux或旧WebKit伪元素回退的手验。全量 `npm run lint`、`npm test -- --maxWorkers=2 --minWorkers=1`（541文件 / 6,759项通过，3文件 / 7项跳过）、隔离副本 `npm run build` 和 `git diff --check` 通过；日志 `/tmp/omniflow-tree-scrollbar-{lint,test,build}-20261022.log`。临时验证入口已移除。

边界路径：

- 大量节点展开后切页恢复
- 脏重建后展开状态是否保留
- 自动导入与手动上传是否都能刷新树
- 网页资源 URL 下载失败、来源会话过期、`blob:` 失效和资源超限时有明确提示，不创建空上传任务；登录态资源复用 embedded browser Cookie，归档目录仍禁止拖拽上传
- 目录树系统导出必须验证树内移动、离开树后的 Finder / Explorer 导出、签名链接失败或过期、loopback 等待超时、大文件、Range 请求、重复拖动和切换资料库；Windows 需额外验证保留名称、末尾句点等文件名规范化和 Explorer 接收，不依赖 Windows MinIO 可达
- 目录树到网页必须验证网页拒绝 drop、签名链接失败、单文件或全局暂存超过 1GB、30 分钟 TTL、准备期间导航或关闭 tab、同一 tab 连续拖入、退出清理和 DevTools 占用 debugger；iframe 当前不得进入暂存，提示只能表达“交给网页”，不能伪报网页上传成功

### 3.4 文件预览 / File Viewer

适用改动：

- `features/file-viewer/`
- `FileViewerContext`
- 预览 tab
- 文件分发器

至少验证：

- 打开图片、音频、视频、PDF 中至少一种受影响类型
- 同一文件重复打开时 tab 行为符合预期
- 关闭 active tab 后 fallback 正常
- 右键资料库文件标签，先检查三个关闭项，再核对属性和下载指向右键标签。右键未激活的标签选择「关闭其他标签」，仅保留并激活该标签。右键栏内空白显示「打开本机文件…」和「关闭全部标签」。本机预览和系统标签显示关闭项。关闭文件标签应释放其媒体和预览会话。
- 按[本机文件预览](file-explorer-file-viewer-boundary.md#41-本机文件预览)验证仓库列表、文件窗口与分屏。核对拖放提示和实际插入位置、跨窗口重复打开、多选中夹有文件夹，以及取消选择和关闭窗口后的行为。对照目录树上传、Agent 附件、网页和编辑控件，确认原操作没有被截走。
- 本机大文件使用隔离样例，检查视频跨段跳播、PDF 首屏、UTF-8 文本跨页及末页、播放中切换标签、刷新和关闭后的读取权限。
- [本机文本编辑](viewers/text-viewer.md#38-本机文本编辑)使用临时文本，核对切换标签、分屏和批量关闭后未保存标记与文件内容。制造外部修改后确认保存被拒、编辑内容可另存为副本。
- [XLSX 预览](viewers/file-viewer.md#xlsx-只读预览)检查本机拖入与库内双击，核对合并表头、日期、百分比、公式栏、地址跳转、切表后选区恢复和异常文件提示。用大表沿横向、纵向和斜向快滚并反向，检查网格边缘无空白、表头和行号与内容对齐，回到首尾后定位正确。
- [CSV 表格与文本](viewers/file-viewer.md#csv-表格与文本)检查本机拖入与库内双击，核对默认表格、引号内逗号和换行、前导零、单元格定位与复制、底栏切换、未保存编辑保护、异常文件切回原文和已有插件默认值。
- reload 行为不会把 tab 弄丢
- 对正文、PDF 页面、图片转换和归档列表分别制造短等待及失败。首次打开期间没有可见的加载文字、转圈或提前显示的空状态。等待结束后显示内容或错误。文本底栏在正文和草稿检查期间保持在底部，空文本也能打开。

2026-12-18 隔离 macOS Electron 使用模拟仓库和合成文件，在简体中文与美式英语界面验证 ⌘O、文件菜单、按位置插入、分屏和独立文件窗口。76 MiB 视频可跳播至第 109 秒，42 MiB 文本可直达第 339 页，40 MiB PDF 可渲染，关闭预览后原视频地址返回 404。另测混合拖入时跳过文件夹和不支持的格式、文件修改后刷新，以及拖到目录树出现上传确认后取消。窗口脚本用自动化输入事件拖放并预设选择路径。另在简体中文界面实际点击工具栏、系统文件菜单及 macOS 选择器，验证取消和打开只读文本。未覆盖 Finder 手动拖放、Windows 实机或真实资料库。

2026-12-18 在隔离的 macOS Electron 窗口用自动化输入事件拖入合成 XLSX，双击模拟资料库中的文件。简体中文浅色与美式英语深色均验证了日期和金额格式、选中 E3 时网格显示 `62.0%` 且公式栏显示 `=C3/D3`、方向键移动、刷新、跳到 `AA50000` 后切表返回、隐藏表与空表、窄窗及重复打开。无效文件有提示，首张表损坏时仍能切换至第二张表。请求记录中没有上传，签名文件请求未携带账户鉴权头。未覆盖 Finder 手动拖放、Windows 或真实资料库。

2026-12-21 在隔离 macOS Electron 窗口用临时文本和模拟资料库验证本机编辑。中文浅色与英语深色均验证文件拖入编辑区会另开标签、切换设置保留修改、⌘S 和底栏保存、刷新、保留 UTF-8 BOM 与 CRLF、外部修改冲突及保存副本。两份未保存文件批量关闭时，第一份选择不保存，第二份取消，两份修改均保留。关闭窗口和退出应用均可取消，退出确认停留超过 5 秒后仍能选择，点击保存后磁盘内容正确。中文窗口另在第二个模拟库用 ⌘O 打开 TypeScript，核对返回首页时取消或放弃修改，以及和 Markdown 分屏时只写入焦点所在文件。使用自动化拖放和点击，系统选择路径与原生分屏菜单项由脚本预设。未测试 Windows、真实资料库或 Finder 手动拖放。

2026-11-23 macOS Electron 在 Win 资料库实查双击文本、重复打开复用标签、打开及刷新图集归档、关闭后回到文本。隔离 Chromium 使用真实编辑器、PDF.js 和 HEIC 预览控件，人为暂缓正文、草稿、PDF 响应与图片转换，等待期间仅显示底色和预留布局，随后显示内容或对应错误；文本、PDF 底栏未发生跳动。

同日复查深色图集归档封面顶部与底部圆角。Win 资料库验证文件标签属性、关闭单个、关闭其余后激活目标以及空白处关闭全部。组件测试覆盖本机与系统标签的关闭菜单模型、空白入口和关闭动画期间的点击边界。

2026-11-27 在 macOS Electron 的 Win 资料库打开 80 页 PDF，核对亮色底栏的「新窗口打开」图标。以 100% 页面缩放观察，16px 槽位内的窗框、三个圆点和加号清晰分开，颜色与按钮文字一致。

同日复查改版后的 PDF 底栏。亮色下新窗口和下载仅显示图标，下载打开系统保存窗口，取消后保留原阅读页。点击页码原位输入，从 1 回车跳至 60，左右箭头在 60 与 61 之间切换。输入 99 时提示 1 到 80 的有效范围，Esc 收起后仍在 60。跳至第 80 页时下一页禁用，点击页面取消编辑后保留第 80 页，返回首页时上一页禁用。

- Image 缩放、平移、旋转在文件 tab 往返、工作区模式往返和真卸载重建后恢复；容器尺寸变化时平移按比例合理恢复
- Image reload 后不恢复旧变换；关闭再打开符合 `discard`，回到默认 fit

2026-11-28 在 macOS Electron 的 Win 资料库打开普通 PNG，核对原生右键的五枚圆角图标。点击逆时针旋转后裁剪禁用，重置后可进入裁剪并按 Esc 返回。复制链接和链接更新时撤销旧菜单通过组件测试。

2026-11-28 在 macOS Electron 的 Win 资料库分别打开普通图片和图集详情，放大后滚动，图片比例分别保持 305% 和 152%。组件测试覆盖双轴平移、指针锚点缩放、按住拖动、裁剪锁定和退出图集详情后释放监听。触控板物理开合手感未实测。

同日增加竖图横向留白回归。Win 图集的竖图在 196% 时高度溢出但宽度仍完整显示。组件测试模拟该几何关系，确认横向输入移动至两侧边界且比例不变。原生自动滚动未观察到横向位移，物理触控板的横滑待实测。

2026-12-06 在隔离的 macOS Electron 窗口通过目录树打开 8192 × 6144、10.38 MB 的合成 PNG。慢速加载与 Retina 2× 下，修前图片合成层达到 16384 × 12288；修后 200 帧的图片布局均在预览区内，最大合成层为窗口大小 2360 × 1560。目录树采样区域的 87 次截图一致。验证了缩放、平移、旋转、重置、按原图像素裁出 5900 × 4424 的选区，以及隐藏图片标签、缩小窗口、切回后整图适配。修前在隔离环境复现了超大合成层，未复现实际反馈中的侧栏整块消失。

- 单图、图集网格和详情占满内容区，底部没有常驻信息条。调整视图后，右下角出现重置按钮，复位后隐藏。右键裁剪时顶部可取消和保存副本，原图位置不变。
- 在图集网格给图片打标后立即打开详情，对照图片右下角的色点和右键菜单勾选。翻到未预读的图片、移除标签、返回网格或直接打开原图时，标签均跟随对应节点。平移、旋转和缩放后色点仍在图片可见范围内，复位按钮可以点击。

2026-12-12 在隔离 Chrome 使用合成数据验证中英文和亮暗主题。图集详情和单图的横竖图、小图、缩放、平移、旋转、复位和窗口调整共 92 个位置均在图内。延迟写入后立即双击、跳转到未预读的第 26 张、读取期间切图和超时均通过。检查了应用内菜单和发往原生菜单的勾选数据，未启动 Electron 或连接真实资料库。

2026-12-12 在隔离 Chrome 使用合成图片和视频核对中文深色与英文浅色界面。单图、图集网格与详情铺满视口，缩放和复位正常。单图和图集图片均可右键进入裁剪并从顶部取消，图集视频可打开媒体详情。保存副本由组件测试覆盖，未连接实际资料库。

- Gallery 网格滚动、当前详情节点和图片变换在文件 tab 往返、工作区模式往返和真卸载重建后恢复；网格列数变化时优先保持同一媒体锚点
- 图集媒体详情通过工具栏文件夹槽位的绿色箭头返回原网格滚动位置。由归档打开时再点箭头逐级返回父归档。直接打开的图集和图集归档在网格中显示常规文件夹按钮。裁剪期间返回禁用，切换标签时顶部按钮跟随当前标签。
- Gallery reload 和关闭再打开均回到网格，并恢复该图集的尺寸偏好。真卸载恢复时重新读取目录和临时链接。
- 普通图集网格支持 Cmd/Ctrl 加减键六档缩放。核对宽窄窗口的列数、缩略图和虚拟滚动锚点。切换两个图集并刷新，检查各自尺寸恢复。进入图片详情后，同样的按键只缩放当前图片。
- Gallery Archive 卡片墙在文件 tab 往返和工作区真卸载后恢复同一卡片锚点；reload 和关闭重开回到顶部，卡片与临时封面重新加载
- 仓库选择页及图集归档卡片随容器自动换列。漫画归档普通卡片默认宽至 256px，ASMR 与视频默认宽至 320px。第一档「封面图标」检查标签页同款书本、叠书、卡带、视频缩略图和合集光盘盒，核对透明背景、名称前色点、两行截断、窄窗换列及三档之间切换时的当前条目。
- 激活漫画、ASMR、视频归档时核对主工具栏右侧的三项胶囊和亮暗主题，切换标签结果或普通查看器后检查按钮跟随活动页签。对封面图标、卡片和图集归档网格分别测试 Cmd/Ctrl 加减键六档、默认恢复、保留视口锚点和窄窗自动换列。关闭重开、刷新和切换两个不同归档时检查各模式独立记忆。列表中按相同快捷键，检查行高和页面缩放。
- 漫画和 ASMR 归档先显示卡片，再请求视口附近的封面。滚到远处再返回时复用已缓存封面，三种视图共用同一份封面。验证支持封面规格的服务端返回等比小图，旧版或不支持的图片回退到对应原图。
- 视频归档合集优先显示指定封面或直属第一张图片。无图合集靠近视口时按播放顺序请求拼图，含子合集时跳过其卡片。覆盖单张、3 个素材取 2 格、4/6/9 格、单格失败后的重新排布，以及空合集占位。检查亮暗主题、窄列表和视图切换。
- 视频归档第一档核对名称与光盘盒，后两档核对标题、已知时长和单个「合集」标记的位置。卡片悬停或键盘聚焦可在原处播放、暂停静音预览，列表单击仍选中。详细卡片用鼠标和键盘拖动封面内进度，封面图标和列表只提供播放、暂停。核对快速切换卡片、离屏、窗口失焦、切页及双击打开完整播放器，预览必须及时停止，迟到的链接不可重新开始播放。打开缺时长的视频并返回、再刷新归档，核对时长观察值。更换文件内容后检查旧观察值失效。
- 在详细卡片内预览短片和超过十小时的视频。将卡片缩到最小，检查明暗画面上轨道与手柄的对比度。拖到最右端并用键盘聚焦，时长不应遮住手柄或焦点框，播放按钮仍在封面中央。
- 在视频详细卡片核对两行标题和单行观看状态。比较「未观看」、已有记录但无续播、合集、未知时长和有进度的卡片高度。播放预览后，确认唯一的进度条叠加在画面上。播放页保存进度后返回已打开的归档，核对同一视频的时间更新。缩窄窗口或缩小卡片时核对标签色点和状态行。归档预览保持既有观看记录。
- 连续左右拖动侧栏时，归档尺寸变化不得触发卡片列表的 React 重渲染或同步尺寸读取；保留多个归档 tab 时同样成立。覆盖列数边界、窄至单列、隐藏后返回和末行不足，CSS 自动重排后分页与滚动恢复仍正常。

2026-11-30 在 Win 测试库的 Electron 界面核对了漫画书封、ASMR 卡带和视频缩略图。漫画可选中后按回车打开，ASMR 可双击打开并返回，视频在第一档可原位播放，第二档显示观看状态。CLI 核对同一漫画归档可返回三张不同的封面节点。组件回归覆盖子漫画归档没有直属封面、视频合集封面失败和切换视图时的封面复用。

普通图集使用合成资料库核对了浏览器按键和桌面快捷键桥接。六档改变实际缩略图尺寸和列数，滚动后缩放保留同一可见媒体。两个图集在重新加载后分别恢复尺寸。图片详情继续接收图片缩放，575px 窄窗最大档为单列。

隔离 Chromium 的合成视频归档核对了两行标题、单行观看状态、合集和缺数据的卡片。亮暗主题下分别测量常规窗口和 575px 窄窗内六张详细卡片的等高布局。实播 MP4 验证画面内仅一条进度条、鼠标及键盘定位、快速换卡、窗口失焦和视图切换。紧凑网格与列表可播放、暂停。双击条目进入完整播放器。迟到链接不会开启预览，预览拖动沿用当前会话。

用隔离 Chromium 的合成资料库核对了亮暗主题、顶部胶囊、键盘事件和桌面快捷键桥接。两个漫画归档的尺寸分别保存，同一归档的卡片和紧凑网格独立记忆。重新加载后复核漫画、视频和图集归档的尺寸恢复。图集和漫画缩放后保留了首个可见条目及其偏移。575px 窗口内四类归档在最大档位均无横向溢出。

2026-11-28 用隔离 Chromium 和漫画归档样式对照 1480px、1060px 和 270px 宽的面板。详细卡片最大宽度从 320px 收至 256px，1060px 宽面板从三列增至四列，窄面板单列且无横向溢出。紧凑网格和列表尺寸通过对照。本次验证使用合成条目。

2026-11-28 在隔离 Electron 使用每类 72 张合成封面与真实视口观察器。漫画和 ASMR 开始时仅请求前 15 和 20 张，滚到末尾才请求末张，返回顶部及切换视图时复用首张封面。自动化验证旧服务响应、队列并发、文件内容失效和 reload 隔离。本轮未连接实际资料库。

2026-11-28 在隔离 Chromium 使用合成视频合集和 WebM。已有图片封面的合集直接显示图片，缺封面的合集按播放顺序选中视频文件夹内的主视频并解码静音帧。空合集保留占位，视口外的合集滚近后才请求，并使用直属视频文件取帧。

2026-11-28 在隔离 Chromium 用合成条目核对亮暗主题的卡片、紧凑网格和列表，以及 285px 窄列表。标题可截断，时长与合集标记保持对齐。悬停播放按钮打开目标视频，向同一账号及资料库发布媒体时长后，列表原位显示该值。组件回归覆盖返回和重建归档后的时长复用。本轮未连接实际资料库。

同日将普通视频卡片的标题区从 52px 压到 32px。在 680px 和 285px 宽的隔离 Chromium 归档面板核对单行高度、长标题省略和完整标题提示。紧凑网格及列表的高度也通过对照。

隔离 Chromium 使用合成封面和 WebM 检查合集拼图。指定封面和直属首图优先，单支视频铺满封面，三支视频显示前两格，四、六、九格均匀排列。亮暗主题下的卡片、紧凑网格和窄列表均通过。远处合集滚动到附近才开始解析。

2026-11-27 在 macOS 的 Win 资料库验证漫画、ASMR 和视频归档列表单击选中且不打开详情。右键弹出原生菜单，ASMR 右键另一项时选中态同步移动。普通 ASMR 的文件和目录行均实查原生菜单，目录项「打开」进入对应子目录。图集缩略图可经原生菜单打开对应图片，图片详情含重置、旋转、裁剪和下载入口。图集归档保留打开、定位、属性和删除。自动化覆盖原生菜单取消、失败回退与迟到动作，以及 HEIC 下载原文件。实机未执行删除或写入裁剪副本。

2026-11-27 在 macOS Electron 的 Win 资料库核对暗色图集。缩略图从内容区上方开始，名称在底栏左侧，右侧显示 4 张图片和 0 个视频。打开单张图片并返回后计数一致，标签和目录树的图集图标大小一致。

2026-11-28 使用合成状态在隔离 Chromium 核对亮暗主题的顶部绿色返回箭头、图集网格与父归档的操作顺序、裁剪禁用和标签切换。图集组件测试覆盖返回网格、底栏位置显示和注册清理。本轮未连接实际资料库。

2026-11-28 在 macOS Electron 的 Win 资料库核对亮色图集裁剪。进入后底栏显示取消和保存副本，图片位置保持稳定。拖动选框右边缘、点击取消和按 Esc 均通过。组件测试覆盖保存期间的禁用状态及副本插入顺序，实机验证停在预览内，未写入副本。

2026-09-25 卡片自适应宽度：仓库网格取消固定卡片上限，归档共享网格按实际内容宽度均分各列。lint、build 通过；全量测试 3342 项通过、7 项跳过，Agent orchestrator 1 项断言失败并伴随数据库关闭错误，随后该测试文件和网格测试独立复跑 111 项通过。macOS 开发版检查仓库选择页，并在非首个 Win（id=3）图集归档验证侧栏开合后的 5/7 列重排、卡片伸缩和末行对齐。其他归档类型、亮色、极窄窗口及行内改名未逐项手验。

2026-09-25 归档拖拽性能：四类归档改用纯 CSS Grid，移除尺寸观察、同步布局读取和逐像素 React 状态更新。200 张卡片、120 次模拟尺寸变化的回归测试中，组件渲染由旧实现 122 次降为首次 1 次；此计数不代表真实帧率。lint、全量 3344 项测试（7 项跳过）、build 通过。macOS 非首个 Win（id=3）图集归档检查真实左右拖拽、5→3→5 列重排和宽度恢复。未测大批真实封面下的逐帧耗时、其他归档的深滚动恢复和 Windows/Linux；既有滚动快照扫描及浏览器图片重绘仍有独立成本。

- PDF 长文档的页码跳转、上一页/下一页、缩放、文件 tab 往返、工作区模式往返和关闭重开都保持同一阅读页；窗口宽度变化后按页锚点恢复，实际视口与页码控件显示一致
- Text Viewer 底栏按 `行:列 / 缩进 4|2 / LF|CRLF|CR / UTF-8 / 字号` 显示文档状态，不显示翻译图标或自动换行按钮；缩进默认 4 空格，点击循环切换 4 → 2 → 4，Tab、自动缩进与选区缩进同步生效，切换不改正文或 dirty 状态，按文件恢复选定宽度。光标状态仅随选区 / 正文更新，换行符识别不在每次输入时扫描全文。`Cmd/Ctrl+S` 保存当前资料库节点，`Cmd/Ctrl+Shift+S` 与另存为图标都弹出紧凑名称确认并在当前目录创建自动重命名副本；下载图标弹出系统保存窗口并写入当前编辑正文。三个图标常态透明、悬停显示中圆角中性背景，只使用浏览器原生提示，在亮色和暗色主题下均清晰可用
- Text Viewer 对照 9、10、99、100、999、1000 行的文档。行号右对齐，个位数前留空且不显示零。前三个文档同字号时正文起点一致，跨过 100 和 1000 行时各移动一位，删回时收窄。亮暗主题、1× 和 2× 下核对分隔线从首个可见帧起使用主题边框色，贯穿编辑区上下。
- 检查可折叠代码行的箭头朝向和点击热区，折叠和展开后代码内容及保存状态应一致。总行数位数相同的纯文本与代码文件在同字号下正文起点对齐。检查单行状态栏高 36px，三个操作按钮仍有 28px 点击区。

2026-11-23 隔离 Electron 的逐帧像素对照证实旧版分隔线从行号文字色过渡到主题边框色。修复后，亮暗主题的 1× 和 2× 画面均在分隔线首次出现时使用最终色。默认字号下 4、14、1000 行在 `54.5 CSS px` 处对齐，10001 行随五位行号自然扩宽。

2026-11-27 在 macOS 亮色的 Win 资料库检查 `main.cpp` 和纯文本的左对齐行号与正文起点，点击 10px 箭头折叠、展开 C++ 类。确认三个底栏图标、未编辑时的保存禁用态，以及另存为和下载对话框可打开并取消。全量 7379 项通过、14 项跳过，lint、build、主题审计和 diff 检查通过。

2026-10-20 文本缩进：lint、全量测试（513 文件 / 6430 项通过，3 文件 / 7 项跳过）和 build 通过。真实 TextViewer 的隔离合成页面（独立账号 scope、libraryId=3，无业务资料库读取或写入）已验证默认 4、4/2 循环、C++ / Shell / 纯文本 Tab、C++ 回车自动缩进、两档选区缩进与 Shift+Tab、键盘 Enter/Space 切换、切换不改正文/dirty、文件间隔离及卸载重建后 Warm 恢复，并检查亮暗底栏和键盘焦点。未完成桌面资料库完整实机回归、跨重启 UI 恢复或 Windows/Linux 验证。
- ASMR 嵌套路径、列表锚点、选择在真卸载后恢复；播放后浏览到另一目录时，播放节点和原队列仍由稳定父目录与 `globalAudioPlayer` 投影
- 比较 ASMR 标签栏左缘和预览左缘。亮暗主题下，常态、悬停和拖动的外描边都应沿相同轮廓贯通；封面和正文内分隔线各自清晰。
- ASMR 封面读取期间保留底色，读取结束后显示封面图片或静态的「暂无封面」。分别检查有封面与无封面的目录，静置时空封面保持同一底色。
- ASMR 路径从集合名开始，点击上级后列表与路径同步。封面区、路径和列表同底色，区域用细线隔开。列表悬停保持底色，偶数条纹连续延伸。播放时文件名旁显示波形，暂停时显示与底部播放键同款同色的三角。另选一行时标记仍跟随实际音轨。

2026-11-23 隔离 Electron 在 1× 和 2× 亮暗主题下对照工作区与 ASMR 预览样式。旧版在正文侧额外绘制 1 CSS px，修复后两段左缘共用工作区描边。分栏悬停的 2px 描边和封面独立的 1px 边框均已核对。

2026-11-27 在 macOS 暗色开发窗口使用 Win 资料库检查 `asmr-nested / disc-a / chapter-a`。核对细分隔线、六行交替条纹及底部延伸，播放和暂停 `long-audio.mp3` 后单选另一行，暂停标记仍留在原音轨。通过圆角笔打开和取消编辑，再用路径返回上级并双击进入。切换到五首歌曲的歌单确认其圆角底纹仍延续至播放器后方。

同一界面复查暂停样式。文件名旁和底部播放器显示同款同色的播放三角，恢复播放后行内标记切到波形，再次暂停后恢复三角。

同一界面将目录列表收紧至 `34px` 行高，核对文件名、图标和尺寸列仍居中，底纹延续使用新行高。往返上级目录后列表和暂停标记正常显示。

- ASMR 目录列表复用目录树的图标和 `17px` 槽位。检查普通目录、内置类型目录和文件，在路径往返与主题切换后核对图标。音频归档中的字幕角标遵循目录树规则。
- 双击音频与点击行内按钮复用现有播放器。暂停后从原位置继续，双击按钮只切换一次。文本等可预览文件打开独立标签，未知文件只选中。右键文件提供下载、定位和属性，切换目录或标签取消菜单。
- 折叠目录树后，在漫画归档卡片上定位，应一次打开侧栏、展开归档并选中漫画文件夹。双页漫画右键其中一页，以及在 ASMR 嵌套目录里右键文件，应展开所需原始目录并选中准确的文件行。并发加载、快速连续定位和目标不可用时，检查选区仍对应有效的最新操作。

2026-11-27 在 macOS 的 Win 资料库双击进入 ASMR 子目录，切到另一首音轨后双击暂停，再用行内按钮从原位置续播并暂停。文件行右键显示下载、在目录树中定位和属性，实际打开的属性指向右键文件。自动化覆盖 TXT 打开、未知文件不请求链接、菜单回退与过期动作。

同一界面比对普通文件夹和音频文件的 ASMR 列表图标与左侧目录树。自动化另覆盖彩色与简约线条主题切换、带类型目录、TXT 和音频归档字幕角标。

同日在 Win 资料库的暗色开发窗口对照音乐、ASMR 和视频的圆角播放控制。ASMR 点击行内波形后，行内与底部显示同款播放三角。视频快退、快进显示 5 秒提示，音量按钮可打开竖向滑杆。视频控制条在彩色测试画面上保持清晰的浅色前景。

重绘播放轮廓后，按 16px 的 1×、2× 栅格检查圆弧和双三角间距，并在同一资料库复查 ASMR 播放与行内暂停、音乐底栏及视频浮层。暂停后 ASMR 行内与底栏同时恢复圆弧播放三角。

- Video 倍速、字幕开关/来源/字号/底部偏移、操作台和观看位置在真卸载后恢复；同一个媒体 DOM 不被复制
- 用含多语言内嵌字幕的隔离 MKV 检查「字幕来源」和可搜索的轨道列表。切换同名轨、外挂、无字幕片段与快速定位后核对字幕。库内视频重新打开应恢复选择和开关，本机直开不记住上次轨道。检查图片轨禁用及缺少探测工具的提示。
- 用 E-AC-3 和原生可解码音轨分别检查声音。播放、静音、拖动、倍速、缓冲、浮窗切换和关页签时核对音画同步与单一出声来源。媒体处理的「字幕」页另测提取 SRT、添加字幕另存 MKV、取消与同名保护。
- 2026-12-09 在隔离的 macOS Electron 窗口用合成视频验证字幕。分别从视频归档卡片、目录树 MP4 和视频内置类型文件夹打开，三个入口都自动载入同目录的同名 SRT，播放到对应时间时画面显示字幕。多视频目录只选当前视频的字幕，切到合集第二集后改用该集的 VTT。单视频单元可选自定义命名的多条字幕，无匹配字幕时视频仍能播放。
- 同日在隔离 Electron 的中文亮色、英文暗色界面从下拉框切到 VTT，将字号设为 65px、底部位置设为 118px。关闭后重开，三项均恢复。移除该 VTT 再打开时回退到 SRT，视频节点保留字号、位置和其他已有字段。核对预览区换行、右上角片段数、两种方向的 112px 滑轨、音量百分比文字和悬停显隐。在亮暗两种底色的 Chromium 截图中检查 75% 处横轴填充段的右端和纵轴填充段的顶端，均有独立圆角。0% 仅见底轨，1%、2% 的短填充受底轨圆角裁切，100% 正好填满。当时的悬停手柄横向 16×9px、纵向 9×16px。
- 共享滑杆在 1× 和 2× 下分别检查横向进度、纵向音量。悬停、拖动和键盘聚焦时，手柄在轨道两侧各露出 2px，移到起点和终点仍保持居中。
- Video 底部控制条覆盖在画面内，鼠标移动时出现、静止时渐隐；时间轴采用无圆点主题强调色渐变，点击直接跳转，拖动仅预览且松手后才提交 seek，鼠标提交后 `Space/K/J/L/M/F` 等快捷键仍可用；拖动时间轴、聚焦控件或展开播放列表 / 音量 / 倍速面板时保持可见，全屏下仍可操作，点击工具台会先退出全屏再显示侧栏
- Video 底部控制台与 Audio 共用圆角浮动轨迹进度组件；普通视频、内置类型视频和从视频归档打开的视频在合集切换后沿切换前进度比例显示一次流星动效，动效结束后继续按无操作延迟隐藏。此次仅完成代码与自动验证，未做真实媒体页面逐帧视觉验收。
- Video/Audio Archive 长列表继续分页直到卡片锚点出现；Audio 的选中项恢复，播放事实仍以 `globalAudioPlayer` 为准
- 音频归档名称显示于页签，「共 N 首」显示于「歌名/歌手」左侧。搜索从主工具栏右端向左展开，核对聚焦、向右收起、Escape 清除、展开播放器或切离归档时隐藏，以及返回时保留查询。搜索按显示字段筛选并更新匹配数，核对无匹配项时的一次自动加载、仍有后页时的「继续搜索」、返回列表后的序号与播放顺序。在宽、窄窗口中核对时长与列标题对齐，悬停和播放时均不出现行内「更多」按钮，右键单击歌曲行仍可打开操作菜单。
- 2026-11-23 深色 macOS 开发窗口使用 Win 资料库验证音乐标题、时长列、搜索与清除、歌曲「更多」原生菜单及属性目标。打开实际视频核对线框播放、音量、小窗、宽屏和全屏图形。验证后恢复原歌单与音频播放位置。自动化覆盖嵌套歌曲按音轨下载、按卡片定位及切标签后忽略旧原生菜单结果。
- 2026-11-27 macOS 开发窗口在 Win 资料库核对五首歌曲的亮色歌单。真实行和空白区使用同高圆角条纹，空白底纹延续到播放器背后和窗口底边。搜索为四条结果时交替顺序连续，清除恢复五首。长音频归档滚动后从已显示的 60 首补齐至 62 首。
- 2026-11-29 在隔离 Chromium 的合成资料库核对亮暗图标和五首歌曲计数。输入「雨」显示两首匹配，展开播放器后隐藏搜索，回到列表恢复查询。两次 Esc 分别清空和收起，焦点回到放大镜。搜索右侧保持对齐，575px 窄窗口内歌名列对齐且输入可用。普通音乐文件夹收起播放器后仍显示原有局部表头。
- 双击普通 `AUDIO + archiveMode=0` 文件夹进入音频归档的单歌曲展开页，不再误开内部封面；页面能读取直属第一个音频、第一张图片和歌词候选，且进入页面时不自动播放。无音频和接口失败时展开页显示明确错误
- 播放带同步歌词的普通音乐文件夹和归档歌曲，中途打开应用内媒体控制中心，核对标题下方的当前句与展开页高亮一致。暂停时同一行恢复「音乐」或「Music」，暂停中跳转仍保持该文字，继续播放后显示新位置的歌词。核对普通弹框和浮层的卡片高度、进度条位置不变，长句单行省略且悬停可读全文。检查同一秒换句、离库后切歌、无歌词歌曲保留原信息、关闭标签和旧请求迟到。系统媒体元数据保持歌名、歌手、专辑和封面，换句不重置系统进度。
- 分别用带内嵌标签的 Ogg、仅有 QRC 或 LRC 信息的歌曲和仅有文件名的歌曲，核对归档列表、展开页、底栏和系统媒体信息。切歌和切回后歌手、专辑跟随当前曲目，歌词文件名不出现在歌手位置。歌手缺失时省略，搜索保留原名称。
- 裸音频直接进入统一展开播放器，缺少可识别信息时显示完整文件名、空封面和“暂无歌词”，不扫描同级资源且不自动播放；实时频谱默认使用主题强调色
- 在裸音频、音乐文件夹和音频归档的展开页，点击右上角衣服图标「播放主题」，检查三种布局预览和选中标记。首次使用默认为「流光封面」。用方向键、回车和 Esc 操作菜单，确认不会误控播放。切换主题时音源、进度和歌词保持连续，重开后恢复主题和环境动效偏好。
- 在亮暗外观和窄分屏中核对方形封面、黑胶唱片、歌词优先布局和半透明控制台，检查长标题、长歌词和末句。两种唱片布局均需核对封面随盘同步旋转，暂停保持角度，继续时原位续转，歌词锚点不随旋转偏移。
- 从已滚动的「最近」进入设置，预览界面风格、取消、再切换保存，回到原标签核对滚动位置与目录树状态。验证双语窄窗口仍可操作，在播放时切换风格确认进度不中断，经典风格的背景留在播放器内。
- 沉浸风格主窗口单栏播放时检查整窗背景与目录树播放标记，静置 5 秒后确认目录树、标签栏、顶栏工具和控制台一起淡出。检查三种主题的歌词区向上下扩展，方封面和黑胶随可用空间缩放，彩胶仍在右上角。中途移动鼠标、键盘操作或暂停时应平滑恢复，当前句保持同步。拉宽侧栏后检查过渡途中封面和歌词互不遮挡。按住进度条、打开媒体控制器或换肤菜单时保持可见。收起播放器、切走标签页、分屏和拆窗后核对工作区背景和原有目录树折叠状态。
- 「黑胶唱片」的环形频谱沿半径向外伸缩，暂停或无分析数据时回落为静态圆点。「歌词优先」不显示主频谱画布。关闭环境动效、启用系统减少动态效果、切走标签页或隐藏窗口后，确认背景、唱片和频谱停止动画，播放进度和歌词仍按音源时间更新。
- 三种播放主题下，依次增强 100、290、1000、2700、6500 Hz 附近的信号，检查目录树音柱从左到右响应。五段都有持续信号时，单独增强一段只带动对应音柱，静音平滑落到圆点，唤回侧栏后跟随当前音频。用亮黄、蓝色和灰阶封面核对明暗侧栏下的暖色、冷色和强调色回退，检查滚动前后名称、色点和音柱对齐。
- 「流光封面」和「黑胶唱片」的频谱数据必须直接来自 `globalAudioPlayer` 唯一 Web Audio `AnalyserNode` 的当前 FFT 频率桶，不得为频谱再次下载整首音频、向 renderer 传递大体积 base64、完整解码 PCM 或启动整曲预计算任务。分析输入来自单例 `<audio>` 解码后的 `captureStream()` 音轨，不按扩展名分支；对象存储链接跨 renderer origin 时，确认 `<audio>` 在设置 `src` 前已启用匿名 CORS，且存储响应允许当前 origin，不能出现媒体可播放但频谱始终为零；延迟音轨要通过 `addtrack` 和有上限重试接入，切歌必须释放旧 source/context 并为新源重建。
- 「流光封面」的横向频谱各柱只上下跳动。每帧将 `45Hz～16kHz` 对数频带映射为占画布 `80%` 的浅色原波，覆盖 `0%～80%`；同一组高度逐柱倒序镜像后形成同色系深色波，覆盖 `20%～100%`。解码 FFT 值使用非线性柱高曲线，满幅输入不超过画布约 `26%`、中等输入约为画布 `10%`；同一首响度正常的歌曲不得因真实分析链启用而让柱体占满频谱区域。深色镜像层先绘制，浅色原波后绘制并位于前层；有彩色封面时两档颜色保持封面主色相和清晰的明暗层次，无封面、灰色封面或取色失败时回退主题强调色。两层共用同一组目标高度和时间平滑结果，组合外轮廓中心对称。底部进度条复用同一配色，已播放区域从 `00:00` 深色渐变到当前位置浅色并使用圆角端帽，不显示圆点 thumb；透明原生 range 必须支持点击、拖拽和键盘 seek，控制栏不显示打开普通音频 viewer 的按钮。整条画布对两层统一应用边缘约 `40%`、中心 `100%`、另一侧回到 `40%` 的平滑透明度渐变。每个波按自身进度使用同一条首尾归零高度包络：原波在画布 `0%/80%` 归零，镜像波在 `20%/100%` 归零。暂停、真实静音或分析链不可用时低于一个物理像素即钳为零并彻底清空，不得生成模拟频谱；响应式柱数减少后隐藏区间的旧高度也必须清零，收起或切走 tab 后停止逐帧刷新。快速切歌、关闭 tab 和切换资料库后不得残留旧播放请求或分析任务；两个音频 tab 或 ASMR 与普通音频交替发起请求时，较慢的旧请求不得覆盖最后一次操作
- Audio Archive 进度条拖动或键盘调整期间只更新轨道与时间预览，不连续调用 seek；鼠标 / 触控放手、键盘释放或控件失焦后只提交一次真实播放位置
- Audio Archive 气泡进度沿左上圆角、顶边、右上圆角描边，轨道和填充两端均为圆头；首次成功播放前隐藏，暂停保留，显隐不改变气泡位置或高度。0进度不留色点，满进度覆盖两端；边缘点击/拖动及键盘调节可用，取消、失去捕获或尺寸变化不提交旧手势。
- 裸音频显示前后 10 秒语义且不显示循环按钮；音频归档显示上一首 / 下一首和循环模式，不显示无行为装饰按钮
- 音乐进度大于零时，分别在播放和暂停状态切到其他文件标签或系统视图。原控制台的两段进度线、进度热区和游标均退出当前界面，MediaHub 仍能控制播放。返回原标签后按当前时间显示。ASMR 与视频共用进度轨，同样核对隐藏与恢复。
- 普通 Audio、ASMR、Audio Archive 任一处调整音量或静音后，另外两处投影一致；应用重启后恢复同一本机偏好，解除零音量静音时恢复最后非零值
- 音乐分屏从宽到窄连续拖动时，曲目、播放键和右侧控件优先同排，极窄时整组换行。展开音量时检查播放键位置、轨迹进度条与列表末行避让，验证滑杆、静音、Esc 收起及点击外部关闭。
- 2026-12-02 在 Win 音乐归档实测，面板宽 900、680、560、480、400px 时播放条均为单行，320 和 240px 时为两行。音量浮层可拖动调节、静音和恢复，Esc 收起后焦点返回扬声器，重新打开显示上次调节的值。
- Comic 的滚动/翻页、单双页、缩放、页间距、页锚点和平移旋转在真卸载后恢复
- Comic右侧阅读工具栏隐藏名称/类型图标，回顶在滚动和翻页中均常驻，高度稳定。右侧工具栏外置加厚圆角描边，底轨连续完整，进度强调色沿同一闭合路径连续绕行，不断色、不偏移；点击或拖动描边的右侧/底部/左侧均按周向位置跳转，滚动模式每个页组占完整区间，进入最后一张图时不瞬间跳满，只有实际滚动到底才到100%，首尾和单张长图可用，双页翻页按页组步进。翻页阅读区域左右两半均可点击，普通拖动只消费自身 click，不吞掉下一次轻点；模式/页布局点击展开两枚选项，只有气泡内当前项显示主题色，外层图标中性且表达当前状态。点击当前选项不反向切换；外点、Escape、失焦、切tab关闭气泡，键盘调节不触发背景翻页。气泡须在侧栏最大宽度下保持完整。多个查看器或回退时保留设置入口，加载/空/错误状态同样可进入设置，设置弹窗内草稿取消不改原关联。
- device-capable viewer 在应用重启后从同账号 Cold 恢复；Warm 命中时不再读取 Cold，用户开始操作后迟到 Cold 不覆盖当前现场
- Video、Comic、Comic/ASMR Archive 按 Warm、device Cold、远端 `viewMeta` 的顺序恢复；本地均未命中时才采用远端位置

2026-11-23 macOS Electron 在 Win 资料库将暂停于 17.9 秒的音乐切到 ASMR 标签，确认底部进度弧线消失、顶栏媒体入口可见，切回仍为 17.9 秒。隔离 Chromium 对照旧代码与修复后的真实组件，验证原弧线像素与点击命中均清除，连续切换时轨迹与 seek 恢复正常。

边界路径：

- 不支持预览的文件
- `nodeId` 和 `url` 作为 tab id 的复用行为
- Image 裁剪模式、右键菜单、dragging 和 HEIC 临时预览 URL 不进入 session snapshot
- Gallery 裁剪、详情弹框、dragging、缩略图 loaded、图片 keep-alive 集合和临时资源 URL 不进入 session snapshot；锚点媒体被删除时按滚动比例合理降级
- Gallery 虚拟网格优先请求可见项的服务端缩略图，往返时复用预算内的 Blob URL。打开详情时才请求原图链接。检查同节点内容更新、关闭或重载后的异步响应，以及自动重试失败后可从卡片刷新图标再次尝试。
- Gallery Archive 列数变化时仍按稳定卡片节点恢复；锚点被删除时按比例降级，卡片列表、计数、详情队列和临时封面 URL 不进入 snapshot
- ASMR 恢复路径中的目录被删除或移动时回退到最后一个有效层级；目录列表、封面、音频队列内容和临时音频 URL 不进入 snapshot
- Video snapshot 不包含视频 URL、字幕正文/cue、菜单、DOM 或回调；库内字幕重新取临时链接且保持恢复后的开关偏好
- 归档锚点被删除时按整体比例、再按绝对滚动位置降级；卡片数组、分页响应和临时资源链接不进入 snapshot
- Comic 页锚点被删除时按页码和滚动降级；页数组、渲染窗口、已解码图片和临时图片 URL 不进入 snapshot
- 分别点击视频底部小窗按钮和从视频返回仓库列表，核对两者都显示相同的 Electron 独立小窗，且播放或暂停状态与进度保持一致。切换两个视频标签后，小窗应播放当前标签的视频。
- Electron 独立小窗顶部左侧红灯可关闭，其余标题条可拖动。独立小窗启动失败时尝试 Document PiP，均不可用时显示应用内浮窗。
- 视频小窗状态下 inline 占位可收回，同一个视频元素进度不丢
- Document PiP 原生关闭、应用内浮窗收起 / 软关闭后，MediaHub entry 和播放状态符合 `docs/media-hub-contract.md`
- 切换音乐归档曲目、ASMR 音轨、视频合集分集和图集视频，核对内置视图、应用内控制中心及系统「正在播放」的标题与封面。再打开无封面的裸音频，检查上一项封面已清除。用两个控制中心分别执行播放、暂停、跳转和切项，并核对实际播放器。
- 将视频送入独立小窗再收回，检查系统命令控制当前正在出声的播放器，应用内始终只有一条对应的视频记录。
- 控制中心同时显示长短标题，在队首、队尾及没有队列时检查三个播放按钮固定对齐，禁用方向不可点击。长标题滚动时操作区和进度条保持不动，开启减少动态效果后标题截断。中英文、亮暗主题及内置浏览器上方的独立弹层均需核对。
- 在普通弹框和浏览器上方的独立弹层中，把窗口收窄至 320px。检查按钮无底色，卡片右上角的关闭按钮完整可见。分别点击返回和关闭，确认前者定位到播放器，后者只移除对应条目。
- 分别在播放中和暂停后关闭媒体标签，检查最后一项的系统标题、封面、进度及控制回调已清空。再暂停一个无封面网页音频，播放带封面的资料库音频并关闭它，确认系统切回网页时不沿用旧图。关闭网页后检查系统信息消失。
- 显式释放工作区后，PDF / 漫画 / ASMR / 视频进度 / 归档浏览等 viewer 的 Warm 与同账号 device Cold 都不从释放前状态恢复；普通切页仍可恢复
- 显式释放工作区缺少账号 scope 或 device Cold 删除失败时显示清理不完整 warning，不提示完整释放成功
- 节点删除成功后，该节点所有 viewer kind 的 Warm/live、device Cold 与 Text draft 被清理；后端删除失败时不提前清理
- 已同步到后端 `viewMeta` 的阅读 / 播放进度不应被前端工作区释放误删

2026-12-12 用隔离 Electron 进程播放合成音视频，读取本进程的 macOS `MPNowPlayingInfoCenter`。关闭音轨后，仍在播放的视频接管标题和封面。切回暂停的无封面网页音频时，原本残留的红色测试封面已清除。分别关闭最后一个资料库播放项、网页和独立视频窗后，系统元数据为空。只剩同一文档的暂停音轨时，应用内仍可继续播放，系统可能收起卡片。

2026-12-12 在 macOS Electron 正式构建中使用隔离资料库核对系统「正在播放」与应用内控制中心。音乐归档切歌和视频合集切集时核对了实际图片颜色，裸视频抽取的封面与播放器中的彩色画面一致。合集从另一仓库的小窗切集后仍在同一小窗播放，关闭小窗后视频暂停。音视频同时播放时，暂停当前视频会把系统控制交回仍在播放的音频。移除最后一个播放项后系统信息清空。 在独立小窗等待就绪时暂停并跳到 3 秒，确认小窗接手后保持暂停和该进度。音乐文件夹播放期间切到工具区并离库，从另一库的媒体控制中心返回可恢复原音乐标签的文件视图。

2026-09-25 漫画阅读操作图标：右下角回到顶部、滚动/翻页、单页/双页切换改为共享线条图标，保留原事件和状态 owner，增加悬停提示、可访问名称和内收焦点。macOS、非首个 Win（id=3）的内置漫画实测单双页往返、翻页/滚动往返、回到顶部（第3页→第1页）、Tab/回车及紫罗兰亮暗显示；恢复滚动单页及原紫罗兰＋跟随系统外观，关闭临时设置标签。lint、全量测试（433 文件/3344 项通过，3 文件/7 项跳过）、build 通过。本轮未重验缩放/旋转、深阅读恢复或插件实现；顶部查看器切换与默认关联未修改。

2026-09-25 查看器悬浮气泡：普通漫画将名称/页数/回顶/阅读与页布局切换合入底部气泡，图标常态透明无描边；视频、ASMR、图集归档的信息栏改为底部气泡，漫画归档右侧竖排并在卡片区留出64px；音频归档保留所有播放控件，使用可按容器宽度换行的播放器气泡。共享材质从组件文件拆出以满足Fast Refresh规范；lint、theme:audit、build通过，全量433文件/3344项通过（3文件/7项跳过）。

macOS、非首个Win（id=3）已实际检查漫画亮暗气泡、单双页/滚动翻页往返、回顶、滚动到底的内容避让及翻页图片底端；图集归档检查末行滚出气泡，漫画归档检查亮暗右侧气泡不盖卡片。真实拉宽目录树至上限后，漫画页数/操作仍可见，音频播放器换行后时间/循环/音量完整，展开/收起可用；随后恢复侧栏宽度、滚动单页和紫罗兰＋跟随系统，关闭临时测试标签。未重新执行音频播放/seek、视频和ASMR归档逐页视觉、深层阅读恢复或Windows/Linux验收；对应业务owner和handlers未改。

2026-09-25 播放器气泡细化：音频归档进度条首次成功播放后由真实hasStarted展开，220ms内进度行和下方控件同步下移，暂停保留；展开入口缩至封面，标题区域不再可点击。音乐和视频播放键采用等宽两翼保持居中，窄容器换行；普通漫画气泡移到右侧，页码上下显示并用横向两点分隔。lint、build、全量434文件/3347项通过（3文件/7项跳过），局部交互测试覆盖仅封面展开及普通音频兼容。

macOS Win（id=3）实测：测试音频播放前无进度控件，静音播放后出现内部进度条、控件位置下移，暂停仍显示，封面展开/收起可用；对照前后截图确认气泡顶部与中央播放键位置，未做逐帧录屏。测试视频宽、窄舞台的中央三键/时间/功能按钮均可见；普通漫画右侧页码及按钮在宽、窄阅读区完整显示。测试播放已停止并关闭临时媒体标签，音量恢复46%、侧栏恢复原宽度。此次未复测亮色、减少动态效果系统设置、播放列表弹层和深阅读恢复；这些边界不借用上一批GUI结论。

2026-09-25 漫画设置与边框进度：漫画顶部打开方式/默认/回退横栏收进右侧设置图标的紧凑弹窗，既有选择与默认关联 owner 保留。音频归档取消上一批进度行展开/下移动画，改为固定气泡上边框的渐变进度，轨道、起点与移动端均使用圆头。漫画页码不再展开进度气泡，进度轨道作为 FloatingViewerDock 的容器装饰与工具栏边界共用，从0到100%沿圆角闭合路径绕行一周，支持点击/拖动/键盘跳转；漫画内容区隐藏原生滚动条但保留滚动。右键菜单按viewer容器内事件坐标定位，点击菜单外任意位置、空白处或其他控件都会关闭，不再经过Semi Popover偏移。几何与交互测试覆盖端点、ResizeObserver去重、单手势布局读取、拖动提交/取消及键盘；漫画集成测试覆盖选择草稿、取消、回退与弹窗期间暂停。

最终lint、build、diff检查通过。早一轮全量436文件/3371项通过（3文件/7项跳过）；接入共享CompactModal后复跑，全量435文件/3366项通过，漫画集成套件因Node加载Semi图标CSS失败。补齐纯图标mock后该套件5项独立复跑及定向ESLint通过；最终未再次重复全量。

macOS Electron、非首个 Win（id=3）、紫罗兰跟随系统的暗色实测：漫画顶部横栏消失，右侧设置可打开/关闭，从已安装插件选项应用到内置漫画后仍保留设置入口和第3页现场，未保存新默认或批准插件。音乐首次播放前无进度，静音播放后显示沿上边框与圆角的描边，暂停后保留；截图对照确认气泡位置未下移。沿边拖动由6.7秒到10.5秒，左键盘方向键到10.4秒，Home/End覆盖端点；检查末端右圆角。验收后保持暂停7.6秒、恢复音量46%，重新打开原图集归档/漫画/音乐标签，关闭弹窗和开发工具。亮色、最终版极窄容器、已授权插件原生视图遮挡与深阅读恢复未逐项手验。

2026-09-25 漫画状态图标：阅读模式及单双页图标改为表示当前状态，提示仍说明切换动作。macOS非首个Win（id=3）实测滚动单页→滚动双页→翻页双页→滚动单页，图标与页面布局一致，结束恢复第1页滚动单页。lint、build及全量436文件/3371项测试通过（3文件/7项跳过）；未扩展复测阅读恢复或亮色主题。

2026-09-25 漫画阅读气泡：去掉阅读竖栏名称与类型图标，回顶在两种模式常驻；进度/阅读模式/页布局分别向左展开互斥气泡，外层中性色、内部当前选项强调色。进度区分视口页锚点与实际首尾位置，短末页不导致进度滑块回退；百分比仅在气泡打开时随原scroll投影刷新，关闭时不增加逐帧React更新。新增4项交互测试覆盖显隐、当前选项不反向切换、选择提交、键盘隔离与失活关闭。全量437文件/3375项通过（3文件/7项跳过），lint/theme:audit通过；最后的可见性刷新收敛补跑4项和定向lint，最终build通过。

macOS非首个Win（id=3）、暗色实测：三种气泡左向展开；单双页与滚动/翻页选择后外层图标更新、内部当前项主题高亮；回顶在翻页第5页返回第1页且竖栏高度不变；进度点击、方向键和Home/End可跳转，滚动到实际底部时滑块保持100%；Escape关闭、侧栏拉宽到上限后进度气泡完整可见。已恢复宽度与第1页翻页单页状态。原生range连续鼠标拖动未取得可靠自动操作证据，不计入手工通过；长篇未加载页远跳、单张长图、亮色与跨重启恢复未逐项实测。

2026-09-25 漫画进度与抓手修正：进度气泡改为3px圆头渐变细线，隐藏原生圆点但保留20px透明range热区和键盘焦点。翻页单页只允许空格＋左键平移，松空格或窗口失焦停止；双页禁止平移，切入及恢复双页时清零旧偏移。普通拖动不移动图片，也不误触发左右区域翻页。新增3项真实ComicViewer处理器集成测试覆盖普通拖动/点击、空格按下/释放/失焦、单页偏移转双页清零。lint、theme:audit、build及全量438文件/3378项通过（3文件/7项跳过）；最终阅读区域焦点样式另经定向lint。

macOS非首个Win（id=3）暗色实测单页/双页普通左键拖动前后画面与页码不变，进度气泡不再显示圆点且键盘仍可调节；恢复原第2页翻页单页并关闭气泡。空格持续按住与鼠标同时拖动的组合通过处理器集成测试验证，未通过桌面工具连续持键实测；亮色及跨重启旧快照未重验。

2026-09-25 音频默认主题色：频谱及普通/边框进度共用目标主题快照的强调色，镜像层以同色65%与黑色35%混合；无封面、近灰及取色失败不再固定蓝色。有有效封面继续使用封面色，强调色变化不额外请求封面。同明暗下切换配色、自定义强调色及取消预览有hook测试，旧封面异步结果不会覆盖新源默认色。归档播放/暂停主按钮在常态、悬停、按下、聚焦均保持强调色，禁用除外。lint、theme:audit、build及全量439文件/3381项通过（3文件/7项跳过）。macOS非首个Win（id=3）暗色实际播放确认紫罗兰Canvas双层频谱、SVG边框渐变和播放/暂停切换；恢复原曲目暂停4.7秒、音量36%及列表视图。亮色、多配色切换和真实封面取色本轮未逐项GUI复验。

2026-09-25 音频自动续播流星：归档播放器在自动下一首或循环重播实际成功后，将旧上边框进度收拢到末端，约1.05秒内沿右侧/下边框/左侧返回起点，带24段衰减拖尾；光点和拖尾在绕行中跟随新曲配色过渡。真实播放继续推进，不由动画驱动。手动操作、失败/旧请求和顺序模式终点不触发；暂停、seek、隐藏、尺寸变化与减少动态效果取消。新增9项测试覆盖上下路径接合/边界、动画终态/RAF清理、颜色中途更新不重启动画、减少动态效果、自动原因及失败/过期请求。lint、theme:audit、build和全量441文件/3390项通过（3文件/7项跳过）。

macOS非首个Win（id=3）暗色真实13秒音频实测：列表自然切到下一首时捕捉到右侧光点；单曲循环重播时连续截图捕捉到右下圆角和底边移动的亮头与渐隐拖尾，之后恢复正常进度；手动seek未触发流星。验证后恢复原曲目暂停3.9秒、列表循环、音量36%。不同封面色的真实连续切歌、亮色、缩窄过程中取消及减少动态效果系统开关未逐项GUI复验；颜色更新与减少动态效果有自动测试覆盖。

2026-09-25 流星连续衔接与短音频平滑：取消静止收拢阶段，完整旧进度首帧即作为大拖尾，头部立即前进，220ms内边运动边收短；全周长路径保证上沿与下沿连续。可见音乐边框进度只读原media时钟更新SVG，不逐帧重渲染，按像素速度采样4～60Hz并跳过不足0.15px变化。自动测试确认16ms时头部已离开原位且长尾仍在、颜色变更不重启动画，以及React value未更新时真实时钟驱动绘制、缓冲静止、seek/暂停对齐、隐藏/owner失配/卸载清理。10秒与1小时音频模拟分别验证高频及低频采样上限，不代表CPU实测。

lint、build通过；全量3393项通过、1项采样计数失败（3文件/7项跳过），修正未测量尺寸时多余时钟读取后，相关24项及定向lint复跑通过。macOS非首个Win（id=3）13秒音频检查单曲重播绕行、播放进度推进与暂停对齐，恢复本轮操作前同曲暂停1.9秒、单曲循环和静音状态；截图不作为60fps连续录屏证明，首帧长尾/自适应频率由自动测试确认。亮色、长音频真实CPU及新曲异色本轮未逐项GUI复验。

### 3.5 上传中心

适用改动：

- `modules/upload-center/`
- `modules/transfer-center/` 以及资料库上传工作区的分段和深链
- `utils/uploadManager.ts`
- 上传入口与上传进度

至少验证：

- 单文件上传成功
- 上传进度能推进
- 上传失败能提示
- 批量上传后树或页面能正确刷新
- 从资料库左下角打开「上传」，核对「上传」「复制」「存储迁移」三个分段。相同账号切换资料库后，检查复制及迁移列表是否属于当前库。
- 目录树提交迁移后应留在原目录。打开「存储迁移」检查初次加载、真实空列表、读取失败、进度更新，以及取消后重新获取的状态。关闭工作区再回来应能看到后端执行结果。
- 单文件迁移期间，对象数仍为 0 / 1 时，百分比应随已传字节增长。用隔离 Electron 和模拟任务验证过 640 B / 1 KiB 显示为 62%。完成后对象数与百分比一起更新为 1 / 1 和 100%。
- 分别从「查看进度」「核对这次复制」进入对应库的单项回执，再返回该库的复制列表。对照带有 `libraryId` 的旧传输书签和不带库的旧地址，前者应进入对应库的工作区，后者应进入资料库选择页。

边界路径：

- 取消上传
- 重试上传
- 并发上传时 UI 没有卡死或串任务
- 在复制或迁移查询尚未返回时切库或重新上锁，旧数据和迟到回执都不能出现在新工作区。
- complete 已提交但响应丢失时，通过 status 恢复同一 node，不创建第二个节点；仍无法确认时报告“提交状态待确认”，不自动 abort 或重新上传

### 3.6 Embedded Browser 基础生命周期

适用改动：

- `EmbeddedBrowserPanel`
- `electron/preload.ts`
- `embeddedBrowserMainController`
- `embeddedBrowserViewLifecycle`
- `features/workspace-resource-release`

至少验证：

- 设置页的主窗与分离窗行为按[浏览器设置功能契约与验收](embedded-browser-settings.md)复核。覆盖账号改密与切换、Cookie 同名异路径与分区、规则在两种捕获来源的一致性，以及外部下载器的成功、失败和不确定回执。
- 设置首页按「资源与下载」「隐私与登录」分组。用键盘逐项进入并返回，检查焦点归位。宽窗和 430px 分离窗分别检查规则与下载器的保存栏、Cookie 与密码的搜索栏，以及中英文布局是否溢出。
- 选择分别含奇数和偶数条 Cookie 的站点，依次展开、收起和搜索。表头应保持可见，所有可见行底色按顺序交替，明细仅名称列缩进。快速在相邻站点和明细之间移动鼠标，检查删除图标和行背景在同一帧切换。
- 对照 Cookie 表头检查长值、子路径、会话及有期限的记录。缩窄后从记录进入详情核对完整值，用键盘聚焦站点删除按钮并取消确认。浏览器标签、书签、下载和设置中的通用操作使用共享线条图标，网页 favicon 仍显示站点原图。
- 新建 tab
- 激活 tab
- 导航 URL
- 返回 / 前进 / 刷新
- 关闭 tab。关闭最后一个网页、空白页或浏览器设置页时打开新的空白标签，保留浏览器工作区。
- 打开或刷新时，加载圈出现在对应标签的图标位置，正文区没有加载文案。标题或 favicon 提前更新时，加载圈继续显示至原生加载结束。切至设置或其他工作区后返回，核对后台加载已经更新。无站点图标时显示透明底线框地球，并检查加载失败、下载提示和减少动态效果。
- 同时打开带站点图标的多个网页，分别核对主窗及拆出窗口的实际图标。覆盖第一个图标返回错误页或损坏图片、后续图标有效，仅声明 Apple touch 图标，以及只提供 `/favicon.ico` 的页面。在同一标签跨站进入无图标页，确认上一站的图标不会残留。
- 开启网络捕获后分别设置同源、CDN 和需要页面来源的站点图标，核对图标更新时资源数量保持稳定。再将同一个图标地址作为正文图片加载，核对侧栏出现这张图片。
- 网页和地址栏分别获得焦点时，`Cmd/Ctrl` + `+/-/0` 都只缩放活动网页
- `Cmd+Option+I`（macOS）、`F12` / `Ctrl+Shift+I`（Windows / Linux）能在活动网页右侧停靠打开 DevTools；焦点进入 DevTools 的 Elements / Console 后，同一快捷键仍能关闭
- DevTools 可切换左侧 / 底部 / 独立窗口停靠方式；左上角原生元素选择器属于 Electron 运行时限制，不作为通过项
- 网页右键“检查”能定位当前元素，可编辑区域的剪切 / 复制 / 粘贴没有丢失

边界路径：

- browser 面板隐藏或切到文件区后，原生 view 不残留
- 在网页输入未提交的文字，双击目录树里的内置类型文件夹，再切回浏览器。原网页应立即可见并保留输入和滚动位置，点击刷新后应能看到原标签重新加载。macOS Electron 43.8.12 已用开发模式、真实网页视图、本机 HTTP 页面和合成图集入口验证连续两次往返，只有手动刷新产生了第二次页面请求。
- 右键释放仓库工作区后，该仓库登记过的原生 view 不残留
- session release / 退出登录后，所有原生 view 不残留
- 调整窗口尺寸后，浏览器视图 bounds 正常
- 空白页和已加载页之间切换时状态正常
- 沉浸风格下，主窗和分离窗的新标签页保留独立圆角导航栏。打开网页后，导航栏与网页左右对齐，衔接处只有一条直线，网页首行完整，底部留出 6px 且两角圆滑。开关抓取侧栏，检查内部交界保持直角、外侧右下角连续。切回经典风格后核对网页恢复原有边界。
- 目录树单文件投递后，主文档导航或关闭 tab 会清理临时文件；准备期间导航不会在新页面继续投递或弹出过期失败提示
- 本地文件或目录树文件拖到浏览器外壳、标签栏、地址栏、书签栏和空白主页时不创建 tab、不导航，也不弹出独立预览窗口；需要打开文件时继续使用明确命令或现有 Viewer
- DevTools 打开时 deep capture 明确处于 CDP 调试降级；关闭 DevTools 后刷新页面，document-start probe 能恢复

2026-11-28 在隔离 Electron 的原生 WebContentsView 验证延迟图片的本地网页。首次打开与刷新均在图片完成后清除标签加载态。隔离 Chromium 核对 18px 图标槽、16px 线框、透明背景和减少动态效果下的静止加载圈。组件测试验证错误与下载提示、网站图标恢复和失败回退，未使用真实资料库。

#### 地址呈现与站点信息

在 macOS 14.4 或更高版本构建桌面端后，运行 `node tools/browser-history-smoke/run.mjs --site-info`。此场景使用本机 HTTP 服务及临时生成、域名匹配的未受信自签证书。要一并验证受信 HTTPS、隐藏 `https://www.` 和真实证书详情，请运行 `node tools/browser-history-smoke/run.mjs --site-info-public`，需要能访问 IANA 保留的 `www.example.com`。两种命令都使用隔离资料、第二个合成资料库及夹具专用粘贴板。

| 场景 | 可重复观察 |
| --- | --- |
| 两次点击 | 在亮色主窗和 450px 暗色分窗打开带查询和片段的页面。闲置时域名与后续文本对比清晰。首次单击选中整行可见网址，复制得到完整 URL。第二次在相同字符处点击，应展开完整地址并将光标折叠在对应字符。用系统编辑命令和右键菜单分别复制、粘贴；无匹配时 Tab 可移出地址栏。 |
| 站点面板 | 检查 HTTP 警告与地址文字的位置，单击站点信息按钮，面板应出现在该窗口的图标下方。依次进入连接详情、Cookie、站点设置、关于此页，用返回及 Escape 退出。在受信站点核对连接状态、TLS 协议和证书颁发者、有效期、指纹。 |
| 域名与 Cookie | 写入匹配当前网址、其他域名、同域其他路径的三个合成 Cookie。由站点面板进入管理，标题应含当前主机及端口，展开列表只显示第一个 Cookie，页面没有全局清除按钮。 |
| 页签归属 | 拖出已加载的页签后，其站点状态应出现在分离窗。输入草稿时隐藏站点按钮；切到设置页再回到原网页，地址与连接状态均应恢复。 |
| 证书拒绝 | 访问临时 HTTPS 服务。确认主框架报 `ERR_CERT_AUTHORITY_INVALID`（-202），连接详情显示实际错误，服务端的网页请求和脚本回执均为零。关闭分离窗后其站点面板也应消失。 |

2026-12-03 在 macOS 27.2.1 arm64、Electron 43.8.12 上，离线和公网两种命令分别通过简中主窗与美式英语 450px 分窗。两个窗口的地址字号均为 14px，HTTP 警告和网址文字间隔 6px。公网地址首次单击选中 `example.com/?fixture=site-info#reference`，复制保留完整 `https://www.` 前缀。再次点击简化地址的第 4 个字符边界，完整地址的光标索引均为 16。受信页面使用 TLS 1.3、AES_128_GCM，显示四张证书的链和叶证书的 SHA-256 指纹。自签页面在两个窗口均报 -202，服务端收到的页面请求与脚本回执均为零。拒绝地址及其编码形式未出现在夹具诊断日志。当前轮未在 Windows 或 Linux 桌面实测地址编辑菜单与站点面板。

#### 网页媒体控制中心

2026-12-12 在 macOS、Electron 43.8.12 正式构建中，用两个隔离资料库和本地合成网页验证：

- 同页的静音自动预览保持播放，点击主视频后媒体中心只出现一项。网页提供的标题、封面与 macOS「正在播放」一致。从媒体中心暂停、跳转、继续播放和切到下一首，核对网页进度、曲名及封面确实更新。
- 分别在三个标签播放主视频、普通音频和同源 iframe 音频，媒体中心同时列出三项。从另一资料库点击返回来源，会进入原资料库并选中对应标签。跨域 iframe 的音频可播放，macOS 显示宿主页面标题，应用媒体中心未列出此项。
- 移除条目会暂停对应播放器，再从网页点播放可重新入列。标签导航后旧文档的控制命令失效。关闭标签时对应条目消失，关闭最后一个播放标签后 macOS 的播放信息清空。同一视频元素从手动播放切换到静音自动预览时，旧条目移除，旧指令不能暂停新预览。

#### 浏览器页签栏

在 macOS 运行下述历史记录验收命令。主窗和 450px 分离窗分别保留两个合成网页，切换页签。沉浸风格下，检查新标签页、历史记录和设置的背景连续。地址栏与书签栏共用半透明圆角面板。两种风格均检查当前页签下沿双侧弧线与导航栏同色相连，其他页签保留四角圆角。地址框高 32px，底色与导航栏有区别，提示字比输入文字粗。长短标题等宽，标题隐藏后继续收窄至 20px。悬停当前和非当前标签图标，检查 × 与图标原位替换，移出恢复。核对读屏名、点击留白切换、拖出和键盘关闭。打开历史记录或浏览器设置后，两种风格的当前页签均为四角圆润。增加页签到横向溢出，检查 6px 滚动条位于页签上方，当前网页页签仍紧贴导航栏，关闭按钮与加号可分别点击。从页签左侧、中间和右侧向下拖出，检查首次显示、移动、合回再拆出及松手时鼠标始终对准原抓取点。末尾加号应是 26×26px 的无边框圆形。用窗口坐标点击加号新建标签，Shift+Tab 回到旧页签后用 Enter 选回，再按 Tab 聚焦加号并用 Enter 新建。检查页签和加号都有内收 2px 的键盘焦点环。临时目录中的 `address-zh-tabs-detail.png` 和 `address-en-tabs-detail.png` 分别是主窗亮色和分窗暗色近景。

2026-12-14 在 macOS Electron 隔离的第二个合成库中核对紫罗兰亮暗主题。页签栏可用宽度为 948px 时，4、9、18、30、40 个页签分别约宽 174、96、46、27、21px。41 个仍可完整显示，42 个起横向滚动。52 个时每个宽 20px，间距 2px。悬停活动和非活动图标均只显示 ×，移开复原。已验证关闭非活动页不改变当前页、点留白切换、从 × 起拖重排后页签数量和 ID 不变。地址框高 32px，提示字重 600，输入字重 400。已切换首、中、末页签，核对当前页签与导航栏接缝同色。最窄时用 Shift 加滚轮往返，再切换、悬停关闭和新建。普通书签及更多书签悬停为胶囊，展开菜单圆角 10px。历史记录五阶段通过，覆盖简中主窗和英文深色分离窗的键盘操作。工具栏专项通过三种简中图标主题及英文极简主题分离窗。450px 分离窗已验证 10 个页签无需滚动，16 个页签可横滚，键盘聚焦时 × 原位替换图标，回车只关闭目标页。

48 个页签时从 × 按住拖出、合回再拖出，9 次采样的抓取点偏差均为 0px。测试中曾发生指针捕获丢失，原页签保留。隔离系统鼠标输入后，活动页与非活动页拖出复测均通过，直接点击 × 只关闭目标页。

拆窗专项覆盖左、中、右抓取点、已加载网页、非活动页签、快速松手、窄栏、横向溢出、合回再拆出。原版在 macOS 横向偏移 90px。修改后完整复测 10 个场景、39 次采样，最大偏差 0.5px。额外强制改变外壳缩放至 80% 时首轮副窗意外关闭，复跑通过。日常外壳固定为 100%。未在 Windows 或跨屏环境实测。

2026-12-03 在 macOS arm64 / Electron 43.8.12 生产构建通过五阶段验收。简中主窗的两个页签为 112×28px，450px 英文分离窗的两个页签约为 142×28px 和 120×28px。活动和非活动页签四角均为 10px。两个窗口的加号均为 26×26px、50% 圆角、0px 边框。实机按键确认页签与加号聚焦时均有 2px 实线轮廓，向内偏移 2px。坐标点击和键盘新增均创建并选中新标签，Enter 可选回原网页。

#### 内置浏览器工具栏与书签文件夹

完成生产构建后，在 macOS 14.4 或更高版本运行 `node tools/browser-history-smoke/run.mjs --toolbar`。夹具在临时用户目录中打开第二个合成库。结果目录含各组的工具栏截图、菜单操作和布局测量。

在主窗和窄分离窗展开长书签目录，从底部文件夹斜移到二级菜单首项。两层都应在书签栏下方，可分别滚动。右键书签后取消，原路径应保留且能继续点开书签。点菜单外部应收起，按 Esc 收起时焦点应回到触发按钮。

2026-12-14 在 macOS Electron 第二个合成库复验。1400px 简中亮色主窗（三种图标主题）和 450px 英文暗色分离窗的书签子菜单外层透明、无边框和阴影，内层仅一道 1px 中圆角边框。后退、前进、刷新实测图形宽度依次为 11.8、11.8、12px，描边均为 1.25px，已用本地网页逐个点击验证。

新标签页在 1390×810、440×630 窗口中，标题和输入框分别整体上移约 55px、41px，展开历史后可完整显示 8 行、7 行。710×355、400×280 矮窗保持原位。已检查聚焦、↑ 选中末行、Esc 收起时输入框位置稳定，点击历史项能打开对应网页。

2026-12-13 在 macOS Electron 的隔离测试库复验简中主窗与 470px 英文分离窗。两层菜单均从书签按钮下方 6px 开始，窄窗两列各宽 227px。向上移到地址栏、取消原生右键菜单或模拟原生菜单打开失败后，两层仍展开。已核对编辑目标、外点关闭和 Esc 焦点返回，并从底行斜移点开二级首项，确认本地网页地址正确。

2026-12-04 在 macOS arm64、Electron 43.8.12 实测。1400px 简中亮色主窗验证彩色、线条、简约三种文件夹图标，450px 英文暗色分离窗验证简约图标。地址栏下缘和书签栏上缘均为 0px 边框，两栏间距为 0px。Retina 截图中，「更多」圆点各占 4×4 个物理像素，圆心间距为 8 个物理像素。与相邻下载、未激活捕获图标的常态笔画取样同色，实测亮色为 `#6b6b6b`，暗色为 `#aaaaaa`。鼠标点击竖三点或用 Tab 聚焦后按 ↓ 展开系统菜单，选择历史记录、浏览器设置均在操作窗口打开。亮色主窗和暗色分离窗的原生菜单中，两项分别带有回转时钟和齿轮，均为 16pt 系统模板图像，包含 1×、2× 两种位图。窄窗从右端黄色文件夹仍可打开溢出的书签。按 Esc 收起书签菜单后，键盘焦点回到触发按钮。Windows 和 Linux 的原生菜单留待实机验证。

#### 书签管理和收藏位置

管理器拖拽区域已在 1512×860 和 455×610 两种窗口验证，列表分别完整显示 24 行和 19 行。两种尺寸下，列表和图标视图均可内部滚动。将书签拖入文件夹后，重新读取目录可在新位置找到该书签。

首次编辑须从新标签页的书签栏打开系统右键菜单，只选一次「编辑」。点「位置」后，取消或按 Esc 应回到原表单，并保留已输入的名称。确认新目录后，点外层「保存」，重新读取书签核对名称和归属。macOS 上运行 `node tools/browser-history-smoke/run.mjs --bookmark-edit` 验证生产构建，加 `--dev-renderer` 验证开发模式下 React StrictMode 的首次挂载。两种模式均可加 `--detached` 验证分离窗。2026-12-06 四组均已通过。

在生产构建后运行 `node tools/browser-history-smoke/run.mjs --bookmark-location`，使用隔离书签和本机网页样例。2026-12-06 已在 macOS 的主窗与 455px 分离窗从网页点星标，打开「更改位置」，确认后重新读取书签，归属目录与选择一致。另在系统右键菜单中选择「编辑」，核对了对应窗口和网址。360px 宽的管理窗口已验证长域名、嵌套路径、图标和列表切换，以及跨文件夹拖动。编辑器已验证选择目录后取消、保存、排除自身子树，以及改名成功后单独重试移动。

#### 内置浏览器历史记录

单独复验仓库隔离时，在生产构建后运行 `node tools/browser-history-smoke/run.mjs --library-scope`。该夹具先在同一账号的第二、第三个合成库各写入访问，再重启应用，核对历史页、地址栏建议、切换仓库以及清理范围。2026-12-05 在 macOS arm64、Electron 43.8.12 完成两个阶段。同网址在两库分别有记录，清空其中一库后，另一库的同址访问仍可查到。同库窗口收到变更，切库前取得的清理和候选删除凭证失效。旧版未标注资料库的样例仍保存在 SQLite 中。

在 `omniflow-app` 完成 `npm run build` 后执行 `node tools/browser-history-smoke/run.mjs`。需要带桌面会话的 macOS 或 Linux。启动器依次运行读取恢复、导航和重启三个阶段。macOS 14.4 或更高版本另用 Xcode 命令行工具和 Node 的 N-API 头文件将窗口输入与截图夹具编译到临时目录，并用两个独立配置副本验证主窗、分离窗地址栏。每阶段最多 60 秒、16 个进程，由项目 GUI watchdog 确认进程组释放。终端打印本次临时目录，其中有分阶段 JSON 结果、请求计数与中英文截图。代理将工作区 API 送入本机合成服务，受监督的客户端使用临时 Chromium 配置。夹具仅进入第二、第三个合成资料库。

| 复验场景 | 必须观察到的结果 |
| --- | --- |
| 进入内页与故障恢复 | 地址栏右端的竖三点按钮有「更多」提示、读屏名称和键盘焦点。用键盘展开，核对「历史记录」左侧的回转时钟、「浏览器设置」左侧的齿轮。切换亮暗主题后两图标均应清晰可见。分别选择两项，确认内页在发起操作的窗口打开。空历史给出新建标签操作，搜索无结果可清除条件。用空目录占用测试数据库路径制造读取错误，解除后点重试即可显示空历史。 |
| 导航与归属 | 在地址栏访问本机 302 页面，最终主框架提交产生一条。改变文章参数产生新行，后退和前进各增加一行。同标签刷新、开启捕获的刷新、iframe 导航、页内定位和拖出窗口保持条数。后台网页改标题，仅对应访问更新。纯下载、断连、带凭据地址、OAuth 回调、签名临时地址、本地测试文件和映射阅读器页面均排除。应用退出后扫描夹具 SQLite 与残留 WAL，并在启用运行日志时核对普通和 URL 编码两种形式，确认私密地址未进入历史存储，原始访问地址未进入主进程诊断。 |
| 主窗口与分离窗口 | 页面拖出后在原生网页按 ⌘Y，历史在该分离窗口打开。在浏览器设置内页按相同组合键也可选回已有历史。单击结果在发起窗口增加网页标签。同账号同资料库的另一窗口即时显示后台访问，删除后条数同步。复制按钮将可重开地址交给发起窗口的剪贴板接口。 |
| 账号与资料库 | 在第二、第三个合成资料库分别访问相同与不同的网址，核对各自的历史和补全建议。切库后检查旧清理凭据失效。清空其中一库，切回另一库并重启确认访问仍在。退出并换账号后核对其独立记录。旧版未标注资料库的访问不出现在任一库。 |
| 重启与规模 | 两次运行之间向已关闭的测试 SQLite 写入一万条三天前的访问以及午夜、昨天与 91 天前的标记。重启后旧真实导航仍在，当天、昨天和具体日期按当地时间分组，过期标记已清除。通过历史 IPC 遍历一百页，ID 一万条且互异。真实输入框定位第 9876 条。第二页滚动 650px 后用键盘打开，返回时搜索、页码和位置恢复。计数服务器检查打开历史、搜索与分页期间的站点页面及 favicon 请求增量均为零。 |
| 删除范围与保留数据 | 列表用退格键删除一个访问。逐个选择最近一小时、今天、全部，核对确认文案和计数。确认期间后台产生的新访问保留。删除后再次修改原网页标题和图标，列表仍为空。原页能继续读取测试登录 Cookie，已有书签可重新打开，已完成下载的文件内容一致。 |
| 显示与平台 | 查看简中亮色全窗和美式英语暗色窄窗截图。窄窗保留标题与时间并收起域名。键盘可聚焦搜索，选择、打开或删除一行。Windows / Linux 上另用实际桌面复验 Ctrl+H、系统输入法组合与辅助技术朗读。 |

2026-12-03 在 macOS arm64 / Electron 43.8.12 通过上述三段验收，三个进程组均已释放。该次运行的 100 页 IPC 查询合计 51ms，实际搜索至界面显示命中约 190ms（含防抖），恢复滚动位置 650px。三个确认范围依次为 7、2、10,001 条。一万条访问由离线夹具填充，导航规则另由实际网页提交验证。剪贴板验收使用分离窗口的内存接收器，保留系统剪贴板内容。监督器在 Electron ready 后载入构建产物，跳过仅用于预览和插件的预注册协议。物理输入法、读屏软件及签名安装包仍待独立实机复验。

#### 地址栏历史候选

同一命令在 macOS 额外生成 `address-zh.png`（主窗口、简中、亮色）和 `address-en.png`（450×610 分离窗口、美式英语、暗色）。测试将元素坐标换算为屏幕点，向 Window Server 查询最上方窗口，只向所属夹具主窗或子窗投递 AppKit 鼠标事件。ScreenCaptureKit 仅截取夹具自己的窗口，保留窗口管理器合成的原生网页、候选和圆角下背景。键盘测试检查当前输入框、选中范围、活动候选的无障碍关联和最终访问地址。

| 复验场景 | 必须观察到的结果 |
| --- | --- |
| 初次聚焦和查找 | 聚焦空白标签中央输入框，或单击工具栏中的当前地址，应显示按最近访问排序的最多八个不同网址。工具栏中的当前地址应全选。对照实际历史页面的访问顺序和站点请求计数。输入部分标题、域名前缀和 URL 路径，检查匹配和域名优先级。 |
| 补全和导航 | 未高亮时 Tab 填入首条，方向键改变高亮后 Tab 填入该条。两者都保留输入焦点和当前网页，再按 Enter 才导航。继续输入以缩小已有匹配，立即按 Tab 也可填入匹配项。有高亮时 Enter 直接打开该条。没有高亮时 Enter 提交原文本。用窗口坐标点击第二项，应在同一标签打开该项。 |
| 删除候选 | 为同一网址生成两次访问，另留一条仅查询参数不同的访问。在主窗与分离窗悬停匹配行，将指针移到行尾 × 上，按钮底色应呈 10px 中圆角。点击后原网页、地址框焦点和输入内容保持原状。两次同址访问都从历史中移除，另一网址仍在。方向键选中后可用 Shift+Delete 删除，稍后重新访问该网址会再次出现在建议里。 |
| 收起与草稿 | Escape 收起并保留草稿，无结果时 Tab 可切换焦点。开始 Chromium 输入法组合时暂停候选，提交组合文字后恢复查询。输入过程中让原生网页改变 SPA 路径和标题，草稿保持原值。点击原生网页必须由网页实际收到点击，候选随后关闭。分离窗口失焦、切换标签或删除唯一命中记录也应撤走旧结果。 |
| 规模和隔离 | 使用离线生成的一万条访问测试单个标题命中和广泛匹配到八项。主窗与分离窗均完成整套地址栏操作。打开候选时合成页面和图标请求增量为零。切换到新账号查询最近网址应为空，重启并切回已有账号只能查到该账号自己的两个页面。 |
| 浮层布局 | 打开空白标签工具栏或中央输入框的候选，记录书签栏、各书签按钮、中央输入框和网页宿主的矩形，展开、筛选、收起前后逐项相等。打开能滚动的网页，先滚下 360px，再核对原生视图边界、网页视口宽高、滚动位置和 resize 事件计数。点击与书签按钮或网页重叠的候选，必须进入候选网址。点击未覆盖的网页应由网页收到事件，并收起候选。 |
| 中央搜索框 | 检查标题下仅有一个宽搜索框。聚焦后候选紧接输入行，与输入行共用外框。窄窗按整行展开，按 ↑ 可见最后一项。按 Esc 再点输入框可以重新展开。 |
| 框内回车键 | 亮暗主题下悬停或用键盘聚焦，底色和柔光平滑出现，移开后淡出，图标保持原位。启用「减少动态效果」后直接切换。悬停提示和读屏名称随语言变化，点击在本页打开输入的网址。 |
| 顶部地址框浮层 | 检查工具栏输入框呈胶囊状，候选用四个相同中圆角和四条完整边线，与输入框之间有空隙。候选不显示 Tab 键帽。对比亮暗主题展开前后的窗口合成截图，比较面板内部和圆角原先的网页像素，并检查透明子窗本身四角的 alpha。截图的 `-before`、`-home`、`-bookmarks` 后缀分别对应原网页、中央输入、覆盖书签。`-detail` 为近景裁图。 |

2026-12-14 在隔离的第二个合成库完成 macOS Electron 五阶段复验。简中亮色和英文暗色下均已点击中央建议和回车按钮打开本机测试网页，验证 Tab 补全、Esc 收起和删除建议后保留焦点及草稿。1390×810、440×630、710×355、400×280 窗口分别展开 8、6、2、2 条完整建议。按 ↑ 可见末项，输入行保持原位。400×280 时收起标题。顶部地址栏仍使用独立浮层。

2026-12-05 使用隔离的 macOS 工作区完成五阶段验收。在亮色主窗与 450px 暗色分离窗，新标签页和网页上方均能悬停显示 ×。主窗和 450px 暗色分离窗的网页浮层中，点击 × 清除了同网址的两次访问，另两个查询参数不同的网址仍在。两窗的搜索词、输入焦点、网页和标签数保持原状。Shift+Delete 删除键盘选中的建议，随后重访产生新的访问 ID，该网址再次出现在候选中。

2026-12-03 在 macOS arm64 / Electron 43.8.12 的生产构建通过五阶段验收，watchdog 已释放全部进程组。主窗和分离窗均通过快速补全验收。输入 `localh` 立即按 Tab 得到较早访问的 `localhost` 地址，较新的同词标题不会抢占。输入 `999` 后补 `6` 并立即按 Tab，填入第 9996 条且网页仍停在原处。桌面实际输入第 9876 条标题后两窗均约 34ms 观察到结果，宽搜到八条分别为 34ms、33ms（夹具每 30ms 采样）。主窗列表宽 886px，450px 分离窗列表宽 436px。截图可辨识域名和路径。两窗候选聚焦各新增 0 个站点请求。历史页 100 页遍历合计 53ms，搜索呈现为 164ms，恢复位置为 650px。输入法测试使用 Chromium 组合事件。Windows、Linux 桌面、系统输入法、辅助技术朗读及签名安装包留待相应平台复验。

透明浮层版本于 2026-12-03 在同一环境复验，五阶段通过。打开、筛选和收起候选时，主窗的原生网页与宿主均保持 1150×783，450px 分离窗保持 450×534，两窗的 `scrollY` 均为 360，网页各收到 0 次 resize。空白页的书签栏、各书签和中央输入框位置保持不变。点在书签按钮与候选的重叠位置时，两窗都打开候选。主窗网页左右和下方、分离窗网页下方均能收到外部点击。Window Server 命中与系统截屏确认浮层位于网页上方。面板四角均为 10px，四边各 1px，与输入间距约 3.5–4px，输入框使用 999px 胶囊圆角。透明子窗四角可见原内容，亮暗图均已核看。万条历史的单项查询主窗约 66ms、分窗约 32ms，广泛匹配分别约 71ms、75ms。历史页 100 页共 51ms，搜索约 160ms。实际系统输入法、辅助技术及 Windows、Linux 桌面仍待相应实机复验。

### 3.7 资源捕捉 / Catch Toolkit

适用改动：

- `features/embedded-browser/resources/`
- probe / resource api / catch toolkit
- 资源面板过滤、导出、预览、合并

至少验证：

- 先打开一个只在首屏请求可缓存 M3U8 的网页，再点「开启捕获」。检查该页和清单各被重新请求一次，侧栏直接出现清单。重复开启、停止和切换侧栏时检查页面请求次数保持稳定。
- 在空白标签中先开启，再输入网址。检查首屏清单进入列表，网页只加载一次。保护场景还需检查在缓存捕捉进行中、有待保存轨道或有正在下载的清单时开启网络捕获，原文档和任务仍可继续使用。
- 独立启停网络、深搜和缓存。普通深搜开关保留当前页面。点击「刷新并深搜」后主文档只多加载一次，初始化时解析的媒体地址进入列表。有缓存轨或活动任务时保留当前文档。缓存首次启动能捕获新播放器，停止后同一文档的已收轨道仍可保存。
- 在同页放入两个播放器，各配独立媒体、共用字幕及一条无归属的请求。切换播放器及公共资源，核对可见项、数量和批量操作范围，替换或移除播放器后再次检查。
- 在「缓存捕捉」中核对 YouTube 的音轨和视频轨、已收分片数及缺片时的保存状态。用重复、乱序的回环样例收齐两轨，核对单轨字节与合并文件里的音视频流。
- 在捕获设置中分别给后缀和 MIME 添加大小条件，覆盖阈值两侧、恰好等于阈值、零字节、大小未知和只返回 Range 的资源。重新打开设置验证保存结果。
- 两个同站页签共用一个 Service Worker，各自从顶层和同源 iframe 请求不同文件。核对每张列表的归属，独立后台预取不应出现在任一列表。
- 用相邻两行核对组内表头细线、交替底色、中圆角，以及选中后的可辨识度。
- 在宽、窄侧栏收起详情，检查多档 M3U8 的最高分辨率和省略号紧跟第一行文件名，单档只有一个分辨率。让名称和清单均无尺寸的 854 × 480 HLS 进入可视区，保持详情折叠，核对文件名旁自动出现 480p，且未创建播放器。对直链视频做同样检查。展开再收起后仍应显示同一清晰度。多档清单预览低清时仍显示清单最高档。勾选其他资源后，点当前行「处理」，检查只有当前项进入对应工具。展开含 AES-128 分片的清单，检查「验证 key」位于详情操作末尾。
- 在宽、窄侧栏展开资源，核对信息、完整 URL、预览和操作自上而下排列，长 URL 可完整换行。展开大于 4 MiB 的普通音视频，确认媒体元素直接使用原始 URL，点击播放后可拖到末段。用损坏或被来源站拒绝的文件验证原位报错。展开 HLS 时核对清晰度及音轨选择框为 26px，左缘与网页标题和分辨率的值对齐。收起详情时检查播放器已释放。
- 从含独立音轨和视频轨的页面各展开一条。视频有首帧后才显示播放控件，音频有可播放数据后显示音频控件。用应用侧栏直连受限而来源页可读取的资源核对播放和末段定位，再切换条目或离开来源页，确认旧请求及时结束。单独检查损坏媒体及已过期的地址，原捕获记录中的 HTTP 206 不能作为预览成功的依据。
- 展开未勾选的媒体，点详情「保存」，核对弹窗只保存该行，已有勾选保持。再从工具栏「保存」，核对同一位置弹窗将所有勾选项保存到确认的目标。
- 分别单选收起的 M3U8、MPD，核对「处理已选」打开对应的工作区。再勾选两份不同清晰度的 M3U8，确认初始只显示播放清单总览。在收起状态分别启动两行，核对两条进度可同时更新。依次展开再收起，核对下方只展示对应的清晰度、音轨和分片。返回浏览器后追加或重复打开时，已有任务应保留。检查最新加入的清单位于顶部；删除收起或展开的空闲行后可重新添加。用超过七份清单核对完整列表、页面滚动、固定表头和下方分片的可视高度。交替选择本机和资料库保存，检查待启动行随之切换，已启动行仍显示自己的位置、目录和桶。多选普通音视频时核对所有勾选项进入处理列表，跨类型混选时核对原因提示及批量保存按钮。
- 批量加入同一页签的两份 MPD。在第一行改选音轨后收起，直接保存另一行。核对实际启动参数分别对应自选与默认轨道，切换详情后选项仍在。两行并发时分别切换目录，核对进度、目标和完成状态；同名文件保存到同一本机目录时，原文件和两份新输出均应保留。
- 音视频合并链路仍可用

边界路径：

- 只有音频或只有视频时的行为
- 资源很多时筛选仍正常
- 清理缓存有独立确认。从头播放保留轨道，只移动选中播放器。自动跳转仅向前，并使用当前播放位置所在的连续缓冲段。

#### 资源侧栏、缓存捕捉和 m3u8 的复测

2026 年 12 月 6 日在 260 px 宽的 Electron 侧栏中，分别用中英文打开「查看缓存」。空缓存和含两条轨道的隔离样例都能从标题行进入并返回原列表。查看期间网页只加载一次，捕捉状态保持原样。

2026 年 12 月 2 至 3 日在隔离的 macOS Electron 中验证了如下场景。样片、账号状态和输出目录独立于用户当前的资料库。

- 260 px 中文暗色和 440 px 英文亮色侧栏中，缓存轨道与清单并存。筛选后全选、打开 m3u8 工具、停止后保存、手选双轨合并均从实际界面操作。下载样片后校验字节和音视频流。
- 两个同源标签页分别打开，只让第一个通过 Service Worker 读取两个媒体响应。检查前者新增两条、后者零条，停用期间请求不会回灌。只有链接的条目可复制。
- 用含两档清晰度和独立音轨的 HLS 主清单分别单项保存与批量下载。故意让第二片返回 404，检查没有残缺成品。恢复后检查只补失败片，最终视频有 48 帧、AAC 有 174 帧。录制增长中的复用流、独立双轨直播及两种显式单轨。检查 48/174 帧和源时间轴相对偏移，错开节目时间 10 秒时应拒绝导出；隐藏并恢复一片音频时应只补这一片。
- 从目录树右键打开「媒体处理」，核对当前文件已勾选，切换 M3U8 和 MPD 后任务仍在。回到「音视频文件」，核对缺依赖状态与隔离 FFmpeg 7.1。通过选取器选视频，再实际导出 AAC 音轨与压缩视频。在缺少 Homebrew、安装命令失败及重复点击场景用注入式安装器验证按钮状态。实机系统保留原有软件。
- 合并入口后，在中文和英文的隔离 Electron 桌面窗中，以旧工具 ID 恢复时导航只出现一个媒体工具。实际切换三种页签，从资料库选择样片并压缩，FFprobe 检出 1.023 秒的 H.264 视频和 AAC 音轨。停在 MPD 页时右键另一个音频，页面回到「音视频文件」，原视频仍在清单。
- 在媒体工具选取夹具库的目标目录，生成 55,560 字节 AAC 文件，模拟存储首次离线。使用实际上传队列重试，核对两次尝试读取的文件哈希、大小、库和目标目录相同，成功后回收暂存目录。测试存储不连接用户资料库。

2026-12-03 在 Electron 43.8.12 的独立临时配置中，使用生产侧栏、preload 和主进程连接本机 HTTP 播放页。实际创建两个 MediaSource，停用普通捕获并清空列表后，第二个播放器仍成功追加音视频。点击 1,908 字节缓存轨道的「预览」，来源页内真实播放器读到 160×90、1 秒，进入可播放状态。停止缓存后，保存的原轨与输入 SHA-256 相同，同组双轨合并结果经 FFprobe 确认含 H.264 与 AAC。

同次复测使用当时版本的独立「预览」按钮。展开 HLS 前后记录服务端请求，点击按钮前视频分片请求为零。两条独立清单分别解码为 1280×720 和 1920×1080，拖动到第 2 秒后均继续播放。主清单手选 720p，播放器加载独立音轨，工作区回调收到相同的子清单。侧栏保存的成品含 1280×720 H.264 与 AAC，时长 4.041 秒。另外验证了标准 AES-128 HLS 点播与直播清单预览，直播详情显示直播状态。预览前后资源总数均为 8；恢复有数据的缓存会话沿用原文档，确认清理缓存后 5 条普通清单均可继续查看。本次使用本机生成的样片和隔离 FFmpeg，无需用户资料库或外部网站账号。

另以缩小的分段阈值复测每 1 GB 保存的处理逻辑。生产适配器处理 3 秒 H.264 fMP4，FFprobe 逐段解码合计 30 帧。对于分别追加的 H.264 和 AAC，两轨最终累计快照与输入字节一致，合并成品含两条流。

缓存追加的性能数据、输出比对和限制见[本次对照记录](cat-catch-migration-audit.md#修复与复测)。

#### 普通捕获与 HLS 下载列表

- 在隔离 Electron 窗口分别以 420px 简中亮色和 300px 英文暗色检查捕获侧栏。空选、选中 MPD 和滚动列表时，六个批量操作均在捕获按钮下方。格式和来源靠左，「详情」和描边箭头靠右，两种宽度均可完整操作。初次打开时，播放清单、音视频和分片展开，网页图片折叠。
- 420 px 中文亮色和 300 px 英文暗色的侧栏实测中，单独展开 MP4、M4A 和 HLS 会静默加载，点击播放后均能解码。展开 JPEG 可见图片，损坏 MP4 在原位显示失败。切换条目会释放上一个播放器，收起 HLS 会关闭预览会话。两种宽度均无横向溢出。
- 在 Electron 的 420 px 中文亮色与 300 px 英文暗色侧栏，用本机媒体服务提供 8,582,054 字节的 HTTPS MP4 和 8,579,926 字节的 HTTP M4S（含初始化段）。两段视频的时长均为 15 秒，播放器地址与捕获 URL 一致，拖到 13.6 秒后均能解码出帧。MP4 服务端收到从第 7,405,568 字节开始的 Range 请求。服务端返回 403 和 MP4 损坏时，详情均在原位显示失败。
- 在同一条 B 站公开视频上，来源页读取两条 M4S 均返回 HTTP 206，旧侧栏直接请求相同地址返回 403。两条轨道均含初始化信息。复用来源页的捕获上下文后，MP4A 音轨显示音频控件，AV1 视频显示 640×360 画面。两条轨道均能拖到第 125 秒继续播放，视频实测解码 140 帧。另用延迟 650 ms 的样片每 10 ms 检查一次，视频和音频控件均在有可播放数据后出现。对返回 403 及损坏的媒体，同样检查了从加载到报错的全过程，始终只显示状态文字。
- 媒体处理的资料库路径和桶信息分别可点击。在 Win 仓库中打开路径，核对目录弹窗左下角的桶选择器；取消后从路径末尾展开桶菜单，可查看当前桶及其他可用桶。隔离资料库验证取消后保留原目录和桶、确认后同时更新、从行末单独换桶及窄窗操作。
- 在 Win 仓库从资源面板解析 `bbb_30fps.mpd` 并送到工具页，核对 10 条视频轨、1 条音轨，默认视频清单共 160 项（含初始化段）。隔离 Electron 用简中亮色与美式英语暗色分别下载双轨短片，观察到中途的分片计数、合并及保存完成。两次成品均经 FFprobe 确认为 4.01 秒的 H.264 视频及 AAC 音频。

- 在 macOS Electron 的音视频文件页，从「提取」选择列表用方向键定位「仅音频（M4A）」并按 Enter 确认。连续选择相同选项两次，均生成独立命名的音频文件，触发器在任务结束后恢复为「提取」。FFprobe 验证两份成品都只含 AAC 音轨。
- 单文件轨道提取在 macOS Electron 的第二个隔离资料库验证。使用同时含 H.264 和 AAC 的样片，分别从目录树和浏览器捕获进入，验证本地保存和库内导入。FFprobe 确认「仅音频」只含音轨，「无声视频」只含视频轨。纯视频提取音频、纯音频提取视频均显示缺轨提示，目标目录没有新增文件。宽窗和 392 px 窄窗下的圆形勾选框为 13 px，表头与数据行左缘对齐。
- 在隔离的第二个测试库中，向音视频文件页拖入 MP4 和 M4A，核对了亮色宽窗与深色窄窗的文件图标、圆形多选框和键盘焦点。表头在部分选中时显示横杠，使用空格可以全选或清空。宽窗的保存路径圆角为 10 px，路径框与转换格式之间的留白由 25 px 收至 8 px。
- macOS Electron 亮暗主题下，在第二个测试库确认 `/测试/成片`，第三个库确认 `/草稿`。媒体文件处理和资源捕获处理均可恢复本库目录；打开选择器再取消仍保留原目标。重启进程后直接提取，上传收据对应第二个库的成片目录，FFprobe 确认为单条 AAC 音轨。两种主题的路径框与保存方式切换上下边缘对齐，均高 30px，窄窗口换行后路径框仍高 30px。
- 资源捕获处理页签移回标题栏后，在 macOS Electron 的隔离测试库验证了中文亮色和英文暗色。822 px 宽时页签组与 FFmpeg 水平对齐，间距 12 px。392 px 宽时标题栏控件顺序换行，保存位置仍在下方。点击页签和使用 Home / End 切换均保留已选目录。
- 2026-12-05，共享保存位置上移后，在隔离的 macOS Electron 第二个测试资料库中，分别用两条 M4S、四个 TS 分片的点播清单和包含两档视频轨的 MPD 验证。三页均先显示同一目录和居中的处理类型页签，切页保留目标，转换格式只出现在音视频文件页。HLS 成品分别写入指定本地目录和测试资料库目录。组件测试也覆盖空清单时先选目录、切回原页和键盘切换页签。
- 2026-12-05，在隔离的 macOS Electron 窗口中核对音视频文件页。送入两条 M4S 后，计数显示 2 条资源，「合并」可执行；单个 MP4 可选「转换」。切换本地和资料库后两项操作名称一致。切换预设格式时仅显示分段选项，选择「自定义」可输入扩展名。窄窗口下路径折到下一行，文件类型、格式与来源收进文件名单元格。
- 在隔离 macOS Electron 的第二个测试资料库中，从捕获侧栏送入两条 M4S。用鼠标、左右方向键和 Home/End 切换「音视频文件」、M3U8 和 MPD，核对页签焦点、当前面板和空状态，回到文件页后仍有两条原资源。核对本地与资料库目标、设置区和「已选中」列表。用本机 FFmpeg 合并后，以 FFprobe 验证 MP4 同时含 H.264 视频和 AAC 音频。将工具内容区缩到 392 px，在中英文下核对长路径、操作按钮与折行后的文件信息均在可视范围内。在浅色和深色窗口核对页签组位于 FFmpeg 状态左侧。切到中间的 M3U8 页签，悬停相邻项后，选中灰底仍明显强于悬停底色。使用键盘切换时焦点环可见。实际检测到 FFmpeg 时显示绿色圆圈勾，在隔离进程模拟 FFmpeg 缺失且 Homebrew 可用时显示红色圆圈叉和 10 px 中圆角安装按钮。
- 在隔离 macOS Electron 的中文深色侧栏中查看播放清单、音视频文件、两条 M4S 和网页图片，逐组核对标题、数量与折叠按钮。收起图片后数量从 2 增至 5，收起并展开分片后两条 M4S 仍已勾选。图片增加到 20 张后切到第 2 页，该页显示 4 张，收起再展开仍在第 2 页。
- 在隔离 macOS Electron 主窗打开「显示网页图片」，用本地 HTTP 页面依次核对 MP4、两条 M4S、PNG 和 WebP 的显示位置。勾选两条 M4S 后追加八张 WebP，第一条 M4S 的屏幕位置与两项勾选状态均保持稳定。随后收到 M3U8，播放清单置顶，展开「媒体分片」仍可见原来勾选的两项。
- 在隔离 macOS Electron 主窗中同时勾选 MP4 和四片 HLS。「复制」得到两个换行分隔的网址，「保存」选一次目录生成两个文件。取消选目录后服务端没有收到分片请求。第二次保存可复用已选目录。直接文件逐字节一致，FFprobe 验证 HLS 成品含 H.264 和 AAC，时长 4.04 秒。
- 在隔离 macOS Electron 中文窗口核对「保存资源」：标签独占首行，切换本地或资料库时，下方的分段控件和路径框上下沿对齐。选资料库后，路径下方显示独立的存储桶下拉框。切到本地、再切回资料库，路径和桶都能恢复；进入目录弹窗再取消时也保留原选择。400 px 侧栏内，相邻捕获分组间距为 12 px，组名与数量靠左，箭头靠右，大小表头与数值右对齐。使用 Enter 或空格可以切换开合，18 项资源翻到第二页后收起再展开，页码保持。
- 在隔离 Electron 的第二个测试库，分别从视频处理和浏览器捕获的保存弹窗选择资料库目录。列表和网格的一级目录均按目录树显示为 Zebra、Take 10、Alpha，Zebra 内为 Zebra child、Clip 10、Clip 2。两级都过滤了夹在文件夹之间的普通文件。
- 在隔离 macOS Electron 的简中主窗、独立浏览器窗口和英文深色主窗，从捕获列表展开 MP4 并核对详情操作。点击「保存」，先更改目录再取消，确认没有产物；重新打开并确认后，本地文件与样片逐字节一致。切换至资料库，选择第二个测试库的 `/测试`，通过「存储桶」下拉框切换到非默认桶。隔离上传服务收到所选库、目录、桶及相同的文件内容。再次保存会显示上次确认的目标并等待确认。系统目录选择器在此测试中由替身提供临时目录。
- 在隔离 Electron 的第二个合成测试库中，实测捕获详情的清晰度框高 26px，左缘与网页标题的值相同。勾选两份 M3U8 进入工具页，来回切换后分别保留 320×180 的四个分片、426×240 的两个分片。先启动第一份再切去启动第二份，两项分别显示自己的进度。两份清单在同一目录生成 `stream.mp4` 和 `stream (1).mp4`。FFprobe 核对两份成品均含 H.264 与 AAC，分辨率分别为 320×180 和 426×240，时长分别约 4.03 秒和 2.03 秒。
- 在第二个合成资料库的 macOS Electron 主窗从空表开始载入两份 M3U8，两行收起时直接启动下载，总览同时显示 1/4 与 1/3。展开第二行只显示它的三个分片，第一行继续下载。FFprobe 验证同目录的两个同名成品分别为 640×360、4.03 秒和 854×480、3.03 秒，均含 H.264 和 AAC。另让第一份的第三片返回 404，总览同时显示第一行失败 3/4、第二行已保存 3/3；从第一行重试后只新增一次失败分片的请求，两份均已保存。
- 在独立浏览器窗口载入两份清单，返回网页后只勾选第三份，工具页可切换全部三份清单。再次从网页载入其中一份，数量仍为三份，逐项切换后分片与各自来源一致。
- 在捕获面板已展开且包含 MP4 的主窗，从浏览器分别切换到工具区和文件页。检查切换提交前网页与侧栏同时可见，提交后同时退出，返回可恢复原网页与捕获记录。主窗切页期间独立浏览器窗口的网页和面板持续可见。
- 在浏览器顶栏下载列表测试两种失败。第三个分片首次返回 404，顶栏显示已完成 3/4 片，重试后各片请求数为 1、1、2、1。另让资料库上传初始化首次返回 422，点击「重试存入」后四片各请求一次，两次尝试复用同一成品。主窗与独立窗都完成目录选择和导入，测试上传端核对实际成品哈希与本机文件一致。使用第二个合成测试库的 `/测试`、隔离上传服务和系统目录选择器替身。
- 在隔离的 macOS Electron 中使用 Mux `x36xhzz.m3u8` 的本地清单副本，经浏览器捕获进入工作区。1080p 和 720p 均显示 64 片，切换后首片路径由 `url_590` 变为 `url_462`，最后一片为 4.584 秒。另检查 601 片媒体清单的末行及 65 片独立音轨。这些浏览操作产生的媒体分片请求数为零。
- 在隔离的 macOS Electron 工作区下载四个各约一秒的媒体分片。让第三片首次请求返回 404，表内依次显示「已下载、已下载、失败、已下载」。点击「重试失败分片」后四行均为「已下载」，服务端按序收到 1、1、2、1 次请求。FFprobe 确认成品含 H.264 视频及 AAC 音轨，时长 4.04 秒。
- 在隔离 macOS Electron 的宽窗和窄窗打开含 2,000 片的主清单。展开清晰度菜单核对分辨率、码率和编解码信息，菜单右缘保持在窗内。展开高级选项时，目录树同款箭头向下，标题与字段位于同一背景内。用滚轮和 End 到达第 2,000 片，表头与底部下载按钮保持原位。
- 在 822 px 和 392 px 的隔离 Electron 工作区首次打开 M3U8 页，核对「文件名（0）」、固定表头、填满表格的交替空行及禁用的重试和下载按钮。载入六片本地清单后，点击「高级选项」标题行或文字后的箭头，再用空格和回车收起和展开。来源标题、选项标题和字段左缘一致，六个文件名与已输入的分片参数在折叠后保留。
- 载入 64 片的主清单，文件名表头显示「文件名（64）」，「分片清单」与「保存位置」均为 13 px、字重 600。宽窗的时长与状态文字间距为 30 px。展开箭头与标题文字间距为 6 px。输入框和单行清单属性均高 28 px，行间距为 4 px。长音轨名在窄窗换行时，其余单行属性保持原高。直接媒体清单的三个数字输入也为 28 px。
- 在隔离 Electron 第二个测试库的 260 px 捕获侧栏验证中英文界面。多档清单的「360p…」及长文件名单档清单的「480p」与名称同排，收起时没有请求分片。勾选其他行后，当前行的「处理」只发送当前项。HLS、MPD、MP4 分别进入对应工具。AES-128 行展开后，最后的「验证 key」成功验证了 3 个分片。同一夹具中的无扩展名 hlsstream 未声明分辨率，首次预览解码出 854 × 480 后，文件行在展开和收起时均显示 480p。多档清单选取 320 × 180 预览，文件行仍显示最高档 360p…。
- 隔离 Electron 的第二个测试库同时捕获三条资源，详情始终折叠。多档主清单显示 360p…，无扩展名、未声明尺寸的 hlsstream 显示 360p，96 × 64 的 MP4 显示 64p。三行均未创建播放器；主清单未请求分片，hlsstream 只对第一片发出 256 KiB 范围请求。
- 在隔离 Electron 第二个测试库验证 822 px 与 362 px 宽的资源捕获处理页。展开后 12 份播放清单全部列出，清单上的滚轮可带动整页，两种窗口的分片表分别高 678 px 和 466 px，均可滚至第 80 个分片。自定义密钥输入框与验证按钮都高 28 px，同行、间距 6 px，窄窗口无水平溢出。加密清单的捕获详情底部直接显示保存、另存原始清单、复制 curl 和验证按钮，捕获侧栏及处理工具均可执行验证。切到普通音视频页，两个文件下方的空行填满表格，表后的操作可达。

- 在隔离 Electron 第二个测试库加载 12 份播放清单。展开清单可查看下方分片，再次点击恢复总览。移除展开项会收起详情，重新添加后该项置顶。两份并发点播分别写入所选的两个本机目录。切换顶部目标为资料库后，两个运行中及已完成的行仍显示「本机」及各自目录，待启动的新行显示「内部」，悬停显示「内部 · /测试 · fixture」。用 FFprobe 确认，未经手选直接保存得到 640×360 的版本；手选高码率的 320×180 版本再保存，成品为 320×180。

- 在隔离的 PostgreSQL 17 与 MinIO 第二个测试库的 `/测试` 中，将不同 HLS 生成的同名 MP4 并发提交。两个文件分别保存为 `stream.mp4`（3434 B）和 `stream (1).mp4`（3494 B），从存储桶读回的 SHA-256 分别匹配两份原件。重放完成请求返回原节点。提交前删除目标目录后，入库失败，根目录文件数保持原值。

- 在第二个隔离测试库的 macOS Electron 窗口验证 M3U8 页。空页显示分片表头；打开清单后，保存位置下方出现 1 px 分隔线和「基础信息」，开始下载后出现「任务进度」。三个区块标题均为 13 px、字重 600。两处展开箭头都位于文字右侧 6 px。实下 64 个分片，观察到 6/64 时进度条部分填充，保存后 64/64 全满。中英文宽窄窗口均可查看进度，FFprobe 确认成品包含 H.264 视频与 AAC 音频。
- 在隔离 macOS Electron 的第二个测试库打开六片 AES-128 点播清单。在 822 px 和 392 px 工作区展开一次「高级选项」即可看到清单属性，两项文本框位于对应标签右侧，圆角均为 10 px。给每个分片设置各自的原始查询参数，填写覆盖值后下载第 2–4 片，清空后再下载同一范围。服务端先收到统一的覆盖值，随后分别收到这三片的原始参数。输入无效密钥有即时提示，清空手动密钥后可用清单自带密钥完成下载。
- 在 376 × 430 px 的独立 Electron 窗口靠近底部展开清晰度菜单，再缩至 330 × 270 px。长选项完整换行，可滚动至最后一项。选定、Escape 和点击菜单外都可关闭弹层。
- 在 macOS Electron 的第二个隔离测试库打开两档清晰度、22 个分片的点播清单。让第 4、10、20 片返回 404，悬停重试第 20 片，再点击表头「全部重试」。服务端分别只收到第 20 片、再收到第 4 和 10 片的请求，另外 19 片各只下载一次。本地与资料库 `/测试` 的两个成品均经 FFprobe 检出 H.264 视频及 AAC 音频，时长 22.08 秒。在 822 px 和 392 px 宽度下检查清晰度选择和高级选项，展开后底部下载操作均可见。

- 在隔离 Electron 中以 280、330、350、920 px 宽度检查中英文 M3U8 工作区，覆盖点播、直播和含多档清晰度的主清单。用模拟任务事件推进到 488/490，然后让第 19、30 片失败，核对失败编号、复制与重试入口。运行期间目标及参数锁定，仍可展开清单和日志。

- 音视频清单在隔离的 macOS Electron 第二个测试库验证。空表与有数据时表头常驻，桌面行高 32 px，英文深色 392 px 宽窗口使用 40 px 双行显示。一次拖入 18 个文件后滚动到末行，表头和底部操作均保持原位。
- 在目录树按 Cmd 多选两条音视频和一条文本后一次拖入，只有音视频成为勾选行。重复拖入可重新勾选既有行。移除记录后往返浏览器与工具区，清单和目录树文件分别保持预期状态。
- 用 FFprobe 核对单条勾选转换为 MP3、本地双轨合并、网页视频搭配资料库音频合并和 M4A 保存到隔离资料库。另以含 24 kHz 原声的视频搭配 48 kHz AAC，确认成品包含指定的另一条音轨。并发转换同名源得到各自独立的文件。另在源文件首包到达后返回库列表，服务端观察到传输中止，输出目录为空。
- 在隔离的 macOS Electron 中从普通捕获列表选择两个数字文件名的 M4S。模拟 CDN 对播放请求只返回前 125 字节，两个响应均声明通用二进制。两种勾选顺序都能从「处理已选」进入工作区，选择资料库目录并「合并并导入」。用 FFprobe 检查测试上传端收到的 MP4，包含 20 帧 H.264 和 45 帧 AAC。两条均误标为视频时也可合并。替换为两条真正的视频轨时显示错误，测试上传端未收到文件。独立浏览器子窗口内也走通同一目录选择与导入流程。上传目的地为隔离测试库。
- 用不同端口的测试网页与媒体服务捕获两条通用 M4S，再在「音视频文件」页合并。原网页请求携带完整的页面 Referer，合并时两条取轨请求均只发送其来源。将成品存到 Win 库的 `/测试/文件操作` 并选 `local-minio`，用 CLI 核对父目录和存储分布，再从该桶回读 MP4。FFprobe 检出 H.264 与 AAC，时长 1.023 秒。验收文件移至回收站。另在隔离测试库模拟离线桶和空桶列表，确认这两种情况下都没有取轨或上传。
- 对同一对轨道先选一个可用桶，完成后切到另一个桶并立即点「合并」。两个上传初始化请求分别携带对应别名，两个成品均能读出音视频。中文宽窗和 392 px 英文暗色窗口都能查看当前选择和可用状态。

- 在隔离 macOS Electron 的生产侧栏验证首屏只请求一次的可缓存 M3U8。已打开网页时点击开启，文档与清单的服务端计数均从 1 变为 2，侧栏出现 1 条清单。重复开启、关闭再展开侧栏和停止捕获后，计数仍为 2。空白页提前开启再切走、切回，首次导航只加载 1 次并显示清单。导航正在等待新页面响应时开启，旧页与新页各加载 1 次，新页清单进入列表。
- 在已播放的 hls.js 官方演示页点击一次开启，观察到一次主文档导航。新文档提交后，主进程和侧栏均出现 `x36xhzz.m3u8` 主清单和 HD 子清单。[演示页](https://hlsjs.video-dev.org/demo/basic-usage.html)
- 向 MediaSource 写入 1,908 字节后停止缓存，再开启普通捕获。文档请求次数和轨道 ID 保持稳定，保存的原轨与输入逐字节相同。在四片 HLS 下载进行到第二片时重开普通捕获，原任务完成，FFprobe 读到 48 帧 H.264 和 174 帧 AAC。
- 在隔离的 macOS Electron 中打开本地网页，加载 125 个 WebP 图片请求、两个 HLS 清单、一条 M4S 和一条 TS。其中一个清单使用 `poster.jpg` 路径，响应声明 HLS。中英文侧栏默认显示并全选 3 条资源，两条清单均有预览入口。开启「显示网页图片」后为 128 条，再开启「显示 TS 媒体」为 129 条；仅开启 TS 时为 4 条。280 px 中文和 360 px 英文布局均通过。

- 在 280 px 中文和 360 px 英文侧栏加载含两个同名、同大小、不同 URL 的 HLS 清单、一条 M4S 和 600 条 TS 的测试快照。默认显示 3 条，开启「显示 TS 媒体」后全选应为 603 条。收起 TS 后，两档清单仍可分别预览。分片隐藏时，下载器仍可使用对应请求的凭据。
- 在隔离的 macOS Electron 侧栏保存本地四分片样片。让第二片返回状态码 200 的 HTML，检查任务显示 3/4，「失败分片」仅显示第 2 片。恢复媒体响应后点击重试，服务端只收到一次第二片请求。重新打开侧栏可恢复任务结果，FFprobe 读到 48 帧视频。
- 在 275 px 侧栏批量保存两个点播清单，令第一项失败。第二项应继续，选中的低码率与备用音轨都要传给下载器。检查服务端实际访问的清单与分片，FFprobe 核对成品宽 160 像素并包含 AAC 音轨。
- 分离音视频轨的点播样片包括 4 个视频片和 5 个音频片。单独让音频第 3 片拒绝访问，任务应显示全局第 7 片失败。补片后检查 48 帧视频和 174 帧音频。两轨都准备好后任务才显示合并。
- 分别检查单片 404、连续 401/403、带 Retry-After 的 429、临时 503，以及在等待限流时取消。区分实际失败与未派发的分片，手动重试只请求磁盘上缺少的部分。真实站点的资源种类、鉴权及限流以该站点实际响应为准。

#### 滚动页面的缓存捕捉

2026-12-04 在隔离的 macOS Electron 生产构建中先播放本机 MSE 视频，再从工具栏开启缓存捕捉。站点已记住自动跳转，连续缓冲到 22 秒。修前将页面重载延迟 500 ms，勾选仍在，但唯一播放器的控制已释放，手动关开才跳到 17 秒。修后直接开启即跳到 17 秒并临时静音。让分片再延迟 900 ms、站点恢复到 2 秒，结果相同。手动拖回第 5 秒后，自动控制释放并恢复有声。站点上次关闭自动跳转时，首次捕捉保持正常播放。另在快速重载时逐帧检查侧栏，跳转开关第一次可操作时已显示该站点的真实偏好。

2026-12-04 在隔离的 macOS Electron 工作区，从浏览器工具栏进入「设置 → 资源与下载 → 捕捉临时文件」。确认启动时回收退出进程的合并目录。在设置页扫描并清理一个 2 KB 的闲置轨道后，页面显示实际释放量，活跃进程的轨道及 3 B 旧版共享导入样本均仍可读。另用独立进程写入入库暂存，运行期间扫描和清理均为零，强制结束所属进程后能识别并清除该目录。仅对隔离临时目录执行了删除。

2026-12-04 在 macOS Electron 主窗口使用实际后端验证「合并并存入资料库」。选择 Win 库的 `/测试/文件操作` 和离线的 `win-minio`，确认后目录保留，暂存与入队次数均为零。在同一弹窗切到 `local-minio` 后，小样片使用单次 PUT，45,278,207 字节的样片使用三次分片 PUT。两次均只提交一次。用 CLI 核对父目录、节点和文件大小，再从 MinIO 取回两份成品，FFprobe 均检出 H.264 视频和 AAC 音频。侧栏显示选中的目录和存储桶。单轨入口取消后没有暂存或上传，再次打开并用鼠标确认后，回读的文件只有所选视频轨。验证后将三份测试样片移至回收站，并核对目标目录的原有节点。

从主窗口和独立浏览器窗口的缓存侧栏点击「合并并存入资料库」，取消一次目录选择后重新保存。隔离资料库接收器模拟首次上传离线，原轨保留；在上传中心重试，FFprobe 确认收到的文件含 H.264 和 AAC，选定目录刷新。启用成功后清理时，匹配快照和上传暂存均已释放。另从独立窗口只存视频轨，收到的文件仅含 H.264，原音轨仍可使用。

在 macOS Electron 的隔离窗口挂载实际缓存侧栏，使用本地模拟的 AV1、AAC 两轨。分别以 280 px、360 px 检查简体中文深色与英文浅色。给编码描述追加 400 个字符，展开导出选项、命名与诊断后，控件仍在侧栏内。交替推送 20 次字节增长，轨道行坐标保持稳定。第二个播放器出现后，第一个播放器的预览按钮保留键盘焦点。每条轨道的三个操作、整组的本地与资料库出口均启用。本项使用合成数据，验证到按钮状态。

2026-12-03 在 macOS Electron 中使用本机双来源页面。主文档与 iframe 各有一个真实 MSE 播放器，缓冲区分别为 0–1 秒、60–82 秒。开启自动跳转时两者仍处于 62 秒，回到普通列表后，用真实浏览器鼠标事件点击 iframe 中的画面。只有该播放器静音并前进到 77 秒，主文档继续从 62 秒正常播放。手动开声后保持有声，手动拖动后释放目标。重新选择主文档并执行「从头播放」，另一播放器仍在 60 秒以后，两组缓存均可读取。将 iframe 移出视口，再启用自动跳转，唯一可见播放器自动选中。停止捕捉后恢复原静音状态。另在两个已有播放器的跨来源 iframe 上验证，滚入视口后可见候选从 0 变为 2。点击透明控制层能选中对应视频，移除元素后释放目标。 在跨来源 iframe 中对同一个可回拨的 1 秒 MP4 执行「从头播放」，正常播放返回成功，站点拒绝播放时返回失败。

同日经生产 Electron IPC 向同一 SourceBuffer 顺序写入 1,294,767 与 1,283,248 字节的两段 fMP4，分多次落盘。开启末段导出与成功后清理，保存结果与第二段逐字节相同，FFprobe 解出 90 帧。预览交付的文件与完整 2,578,015 字节一致。关闭裁剪再保存，字节与两段原始拼接相同，随后清理原轨。另测自动完成保存末段时保留原轨，每 GB 模式的结束备份保留全量。滚动站点使用可重复的本机样片，第三方站点的实际 DOM 和广告拼接策略仍需按站点复核。

2026-12-04 在 macOS Electron 43.8.12 的隔离工作区，用本地 MSE 视频复现缓存保存弹框的灰底。旧版打开选择器后，两个不同颜色的网页采样点均变为相同灰色。修复后，在主窗口和分离浏览器窗口分别从缓存轨道打开「存入资料库」，系统合成画面中能看到遮罩下的网页，网页变色时背景同步变化。两处均可选中子目录并取消，取消后同一网页能收到鼠标点击。普通下载也从主窗口一个真实的附件下载任务打开了同一选择器，取消回到下载气泡，关闭气泡后可点击原页。主窗口缓存保存和分离窗口普通下载均走通了确认流程，合成服务收到了上传初始化和完成请求。缓存侧栏显示所选目录和存储桶，分离窗口完成后可回到下载气泡并继续操作原网页。测试使用隔离环境的第二个资料库，未向用户资料库写入文件。

### 3.8 浏览器下载导入

- 用本机 HTTP 附件模拟普通下载。开始时地址栏出现反馈，已知长度显示字节进度，未知长度保持不定进度。关来源标签后继续接收，按 ID 取消只影响对应文件。
- 下载中选择目录，确认后切换标签或资料库，下载完成时只向已确认的目标投递一次。在更多操作中取消自动存入后，下载继续，完成时留在列表待保存。打开、关闭面板或取消目录选择均保留暂存及浏览上下文。
- 使用系统另存、取消系统保存、重试明确失败的上传、核对提交结果不确定时的操作。成功后定位到新节点，只有成功交付或明确丢弃才清理完整暂存（过期清理另行验证）。
- 核对两个并发任务、恢复活动快照与迟到进度、完成交接重放及账号退出。验证下载气泡出现在按钮下方并能覆盖活跃的原生网页，展开前后网页尺寸相同。检查窄窗边界、列表滚动、点击外部与 Esc 收起，以及确认或取消目录选择后回到气泡。

2026-11-29 在 macOS Electron 43.8.12 使用本机 HTTP 附件验证。1 MiB 文件只请求一次，气泡从下载进度更新到「待保存」，位于原生网页之上。气泡右边缘与按钮对齐，垂直间隔为 6px。开合前后网页保持 940×592，页面实例相同。关来源标签后继续下载、单独取消清理暂存，以及替换渲染进程后恢复待保存文件，也有隔离宿主验证。

独立 Chromium 用模拟资料库验证了目录选择、撤回自动存入、按回执定位和重试。取消或确认目录选择后气泡重新出现，点击外部或按 Esc 可收起。亮暗主题覆盖空列表、单项、多项，以及 266×250 窄窗口中的内部滚动。本轮未连接外部视频网站或向真实资料库上传。

2026-11-27 在 macOS 开发版的 Win 资料库验证。80 页 PDF 的「新窗口打开」启动系统「预览」，原预览标签保留。「下载」打开带原文件名的系统保存窗口，取消后返回 PDF。使用本机 HTTP 附件响应触发内置浏览器导入，点击关闭后弹框消失且未再出现。自动化测试覆盖桌面 PDF 打开与保存、下载弹框关闭后恢复标签，以及恢复已交付下载时避免重新导航。

真实 Electron 边界可显式运行：

```bash
npm run cat-catch:smoke-host
```

该命令使用隔离 `userData` 和 loopback fixture。真实 embedded `WebContentsView` 先经 production document-start/current-document 入口安装页面 probe：Deep 的 `fetch`、inline script、`TextDecoder` 分支分别进入 main 资源投影，真实 `MediaSource` 创建 H.264 `SourceBuffer` 并通过 `appendBuffer` 捕捉 4 bytes MSE 数据。随后页面发起带 partition session Cookie 与 Authorization 的 `.mp4` 请求，production `EmbeddedBrowserCaptureRuntime` 捕捉网络事件，renderer 投影只显示 `hasCookie/hasAuthorization`、不包含 header 值，main 再用 opaque resource ID 兑换两项凭据并重放同字节响应。接着让 main 以 `ProcessingTaskRegistry.run + StreamingTransfer + publishStagedOutput` 处理慢速 64 MiB response，观察到 partial bytes 后按 tab 取消，确认只命中一个 streaming task，target、partial、磁盘/内存 lease 和 registry 全部清理；本机存在 FFmpeg 时，再通过同一 registry/staged publisher 和 production `FfmpegTaskExecutor` 启动 realtime lavfi fragmented MP4，观察到 partial 后按 tab 取消 outer task，确认 AbortSignal 传播到真实进程并清理 process tree、target、partial、lease 与 registry；最后启动慢速 native `DownloadItem`，验证同样只命中一个任务、终态 `cancelled`、partial staging 删除和 registry 释放。之后继续覆盖正常 native download、main handoff journal、renderer 强制终止、replacement renderer replay、`fs:save-staged-download-file` IPC 与终态清理。2026-08-30 的 macOS Electron 30.5.1 默认档和 64 MiB 档均通过上述页面 probe、认证重放、native/streaming/FFmpeg 三类宿主取消与交付链；FFmpeg partial 为 32 bytes。FFmpeg 不可发现时该项显式报告 `supported=false`，不是通过。全部 Cat Catch 相关 FFmpeg wrapper 由定向 signal contract 和 production owner 审计补足，共享 executor 的真实宿主证据不要求逐 wrapper 复制。该命令不替代外部网站的真实登录/媒体流程、完整应用系统保存对话框、非第一个资料库交付或 Windows，也不进入普通单元测试门禁。

同一两档 host smoke 另用 256 MiB sparse source 验证 production file-backed MSE writer：默认档在 `1,245,184` bytes、64 MiB 档在 `1,376,256` bytes partial 后取消 `mse-download + tabId`，两档均只命中一个 task、返回 AbortError、不发 completion，并删除 partial staging。该证据关闭 file-backed MSE copy 的真实宿主取消，不替代完整应用交付。

本机可发现 FFmpeg 时，两档 host smoke 还会先生成独立 fragmented MP4 音视频轨，再由两个慢速 loopback HTTP 输入进入 production `mergeEmbeddedBrowserResourceTracks`。视频传输 `30,720` bytes、音频传输 `512` bytes 后按 outer `streaming-transfer + tabId` 取消，均只命中一个 outer task、返回 AbortError，并删除 target、磁盘/内存 staged lease、内部 FFmpeg registration。FFmpeg 不可发现时该项明确报告 `supported=false`；该结果关闭手动 MSE 双轨 merge 的宿主取消，并与其余 wrapper 的 signal/owner contract 一起覆盖共享 FFmpeg 生命周期，不替代跨平台验收。

同一两档 host smoke 还分别让 production `HlsTaskExecutor` 与 `DashTaskExecutor` 经各自 session owner 下载慢速 64 MiB 分片；服务端确认每条链实际传输 `65,536` bytes 后，按 `hls-task/dash-task + tabId` 取消。两条链均只命中一个 task、返回 AbortError、未调用 ffmpeg/track merge，并清理 target、磁盘/内存 staged lease、workdir、DASH part 和 registry。该结果关闭静态 HLS/DASH 计划分片的真实宿主取消；live stop/export 的 FFmpeg 阶段由同一 session owner signal、wrapper contract 和共享 executor 证据覆盖。它不替代外部网站登录媒体、资料库交付或 Windows。

bounded 大文件宿主链可显式运行：

```bash
npm run cat-catch:smoke-large-host
```

该命令用 64 MiB 确定性 loopback 响应重复 streaming/native、file-backed MSE、MSE 双轨 merge、HLS/DASH 静态协议与条件式真实 FFmpeg 取消，同时覆盖正常 download、crash/replacement、save IPC 与 cleanup，并以文件大小和流式 SHA-256 验证正常下载的 staging/输出。它不替代多 GiB、真实 HLS/DASH/MSE 页面或长墙钟验证；其他 FFmpeg wrapper 由 contract/owner 审计覆盖，不再作为该 smoke 的逐入口目标。

HLS/DASH 协议分片写盘的 bounded 自动化证据随 `npm test` 运行：`transfer-engine.test.ts` 验证 async sink 的活动写入不超过 thread、写盘失败不触发网络 retry；HLS/DASH task 测试用乱序多分片输入验证独立落盘、manifest 顺序、固定 1 MiB DASH 拼接缓冲和取消后的 part 清理。该证据证明 adapter 不会无界累计 pending write/ordered buffer，但仍不替代多 GiB、单个超大分片或真实长墙钟宿主预算。

协议大媒体写盘可显式运行：

```bash
npm run cat-catch:smoke-protocol-large
```

该命令复用同两条 production task 测试，把 HLS 和 DASH 各扩到 `256 x 1 MiB` 分片，总处理量 512 MiB；HLS 逐分片核对首尾字节，DASH 使用流式复制和随机位置抽样核对完整顺序，不让测试 oracle 自己整轨读入内存。2026-08-30 的 macOS 运行 `19/19` 通过，整个 Vitest 进程最大 RSS 为 `185,712,640` bytes；该数值是当前机器的观测证据，不是跨平台硬阈值，也不替代多 GiB、真实网络、ffmpeg 解码/合并或长墙钟验证。

协议多 GiB 写盘预算可显式运行：

```bash
npm run cat-catch:smoke-protocol-multi-gib
```

该档位仍复用同两条 production task 测试，只把每个分片扩大到 4 MiB：HLS 与 DASH 各处理 1 GiB，总处理量 2 GiB。2026-08-30 的 macOS 运行 `19/19` 通过，总耗时 2.38 秒；整个 Vitest 进程最大 RSS 为 `225,099,776` bytes、无 swap，临时目录全部清理。它验证多 GiB 级协议分片的 bounded 写盘、顺序和终态清理，不冒充真实网络、媒体有效性、ffmpeg 解码/合并、长墙钟或跨平台证据。

真实 FFmpeg 大媒体预算可显式运行：

```bash
npm run cat-catch:smoke-ffmpeg-large
```

该命令只使用本机生成的无声视频与合成音频：先让 production `mergeEmbeddedBrowserResourceTracks` 合并超过 128 MiB 的 H.264 视频与 AAC 音轨，再让 production `transcodeEmbeddedBrowserResource` 把超过 192 MiB 的 20 分钟 PCM WAV 解码并编码为 MP3；FFprobe 验证流、时长和输出，测试还要求合并文件超过 128 MiB、转码文件超过 20 MiB。2026-08-30 的 macOS 运行 `1/1` 通过，测试处理耗时 5.78 秒，整次命令 6.29 秒，峰值 RSS `125,829,120` bytes、无 swap，所有临时目录清理。该证据不替代真实网站媒体、完整应用、跨平台或长墙钟。

HLS/DASH live 的有界真实墙钟可显式运行：

```bash
npm run cat-catch:smoke-live-wall-clock
```

默认档使用真实 timer 同时运行 5 分钟：HLS 经 production `HlsLiveTask` 下载重叠窗口中的唯一分片并持续重写本地 playlist；DASH 经 production `DashLiveTask` 与 `appendDashRepresentationSegments` 持续创建 part、下载、顺序追加并清理。普通 `npm test` 只 skip 该重型测试；需要调整时可在命令后追加 `-- --duration-ms=<60000..3600000>`。2026-08-30 的 macOS 正式档生成 HLS `201` 个唯一分片和 DASH `301` 个唯一分片，全部只请求一次；stop 后 2 秒不再轮询，输出字节、playlist、part 清理均通过。测试内峰值 RSS 为 `94,748,672` bytes，整进程峰值为 `138,690,560` bytes、无 swap。该结果关闭 5 分钟 bounded production live 墙钟证据，不替代真实网站、完整登录态应用、跨平台或更长夜间运行。

公开真实 HLS/DASH 媒体闭环可显式运行：

```bash
npm run cat-catch:smoke-real-media
```

该命令访问两条公开 Big Buck Bunny 测试流。HLS 使用 `test-streams.mux.dev`：production parser/plan 从 5 个 master variant 中选择最低码率 `320x184` 子流，下载前 3 个真实 TS 并重写本地 playlist，再由 production FFmpeg 输出 `864,407` bytes、`30.000181s` 的 H.264/AAC MP4。DASH 使用 `dash.akamaized.net`：production XML adapter/parser 选择 `bbb_30fps_320x180_200k` 视频与 `bbb_a64k` 音频，下载两轨 init 和各前 3 个真实媒体分片，再由 production task/merge 输出 `411,257` bytes、`12.032s` 的 H.264/AAC MP4。普通 `npm test` 只 skip；每个公网请求有 20 秒上限，外站不可用不会影响日常门禁。2026-08-30 的 macOS 运行 `2/2` 通过，11 个媒体 URL 均只请求一次，整进程峰值 RSS `139,296,768` bytes、无 swap，临时目录清理。该结果关闭公开真实 HLS/DASH 从 parser 到输出的网络媒体证据；真实 Electron 页面捕捉与 Cookie/Authorization opaque authority 由 `cat-catch:smoke-host` 独立覆盖，macOS 系统保存框由 `cat-catch:smoke-save-dialog` 独立覆盖，外部网站真实登录流程和资料库交付仍未覆盖。

macOS 系统保存对话框的真实取消/确认可显式运行：

```bash
npm run cat-catch:smoke-save-dialog
```

该命令会连续打开两个真实系统保存对话框：第一个必须取消，第二个在隔离临时目录确认保存；随后继续走生产 `fs:save-staged-download-file` 并验证同字节输出、staging 与 journal 清理。2026-08-30 的 macOS Electron 30.5.1 运行返回 `saveDialogCancel=true`、`saveDialogConfirm=true`、`saveIpc=true` 和 `status=ok`。harness 会按父目录 `realpath` 与文件名比较待创建目标，兼容 macOS 对同一临时目录返回 `/var/...` 与 `/private/var/...` 两种等价路径，并把保存框实际返回路径交给 production IPC。它是交互式 smoke，不进入无人值守测试门禁，也不操作资料库。

### 3.9 IPC / Preload / 请求层

适用改动：

- `service/request/`
- `electron/preload.ts`
- IPC payload

至少验证：

- 新老调用方都能拿到预期 payload
- 登录失效语义没有漂移
- 失败时错误提示不为空

边界路径：

- 主进程抛错
- 后端返回业务失败但 HTTP 200
- renderer 在桌面环境缺失 bridge 时的报错是否合理

### 3.10 主题 / 布局 / 浮层

在沉浸风格下选择「默认」，切换亮暗模式，核对白色和中性深灰底均无渐变。依次切换森林、海蓝、紫罗兰，检查按钮和链接颜色随配色更新，窗口底色保持不变。选择「跟随配色」后检查渐变随配色切换。固定预设后再切换配色，核对背景保持不变。切回经典默认时检查分区底色。

窗口背景使用无界面 Chromium 加载实际外观设置、工作区框架和副窗样式同步组件，以隔离账号和合成 PNG 验证。经典和沉浸共用图片，切换风格后各自保留面板透明度。已验证副窗解码、修改模糊、切换纯色与渐变、替换后取消、保存后重载、切换账号、移除、损坏图片拒绝和已存图片缺失时的回退。简中亮色和英文暗色各检查了 510 至 1120px 的七种窗口宽度。设置区宽度不超过 420px 时分类栏收为图标，外观控件未横向溢出。

保存失败回滚、播放页封面光色开关和分屏由组件测试覆盖。未连接资料库，未验证 Electron 原生选图窗口、拖出标签或实际播放。

2026-12-15 在 macOS Electron 隔离账号、模拟第二个 Win 库 `/测试` 中复验中文亮色和英文暗色。旧记录默认 15% 且显示未选中标签背景。拖动展开示例时滑块坐标不变，松手前只更新示例。实测拖出轨道松手、键盘 End、收起与展开、滚动示例、切换图集和文档、关闭背景、单独重置与取消。保存 50% 和关闭背景后，重载窗口恢复两项，保留显示模式和图标选择。

本次将主窗口的渐隐上沿从文件标签扩展到主工具栏顶部。实测图集与 Markdown 滚动区向上延伸 75px，核对首行位置和工具栏、标签命中。保存失败和切换账号由自动测试覆盖。未连接真实后端，未验证完整退出重启、原生标题栏拖窗、Windows 和 Linux。

英文暗色一次拖出轨道后仍为 15%。记录指针事件后连续 6 次直接拖动、10 次重新展开后拖动均得到 50%，原流程复跑也通过，首次原因未确定。另一次复跑在图集阶段超时，监督进程已确认清理。

2026-12-15 在 macOS Electron 隔离的第二个 Win 测试库核对了亮暗主题。文件标签横条默认隐藏，悬停整排或「更多」后淡入，离开后短时间内移回不闪烁。按住滑块移出栏外超过 1 秒仍能继续拖动，松开后自动隐藏。已核对减少动态效果、3px 圆头滑块、7px 热区、标签上沿点击、窗口加宽后隐藏、全部关闭再打开后的 Shift+滚轮同步。

2026-12-15 在 macOS Electron 使用隔离账号和模拟的第二个 Win 库 `/测试`，亮暗主题均核对了漫画连续滚动与翻页放大、图集大图、单图缩放、Markdown、文本编辑器和 PDF。内容上移穿过标签下沿，到上沿消失。实测键盘上移光标、打开查找、PDF 下一页、切换标签后恢复阅读位置。单图裁剪保留完整边界，取消后缩放不变。Markdown 分屏再合回，首个可见段落及其屏幕位置保持一致。裁剪、分屏和取消合并通过本窗原生菜单项回调触发。

同次验证滚动了最近打开、回收站、复制和迁移任务、标签网格与列表、标签子目录、ASMR 文件列表。固定路径栏和字段头保持清晰，网格框选移到可见上沿能自动向上滚动。上传页核对了空态。未连接真实资料库，未执行裁剪保存、真实传输或跨屏操作。

2026-12-14 在 macOS Electron 隔离的第二个 Win 测试库核对了亮暗主题的漫画、音乐和图集。白底漫画封面从标签栏下沿开始渐隐，到上沿与工具栏同色。拖动滚动条和回顶后首行位置正常，歌曲字段头保留分隔线。文件标签常态、悬停和选中均为 10px 圆角，无常驻描边。底色不透明度固定为 85%，滚动时能透出封面，文字和图标保持不透明。悬停显示关闭按钮，点击切换图集，按 Tab 可聚焦关闭按钮和相邻标签，焦点框清晰。

同日调整标签底色前，还验证了标签下半部点击、紧邻栏下的歌曲选择、Tab 切换行内按钮和关闭音乐后回到图集。1120px 窗口打开 9 个标签后，能通过「更多」切回图集。调用本窗原生菜单项回调进入分屏，左右独立滚动，取消合并后恢复渐隐。未手点系统分屏菜单。

2026-12-05 更新[分段切换规范](ui-display-readability-baseline.md#容器圆角与胶囊)后，在隔离的 macOS Electron 窗口验证了以下入口。

- 在第二个测试资料库验证了简体中文、美式英语各自的亮暗主题。资源处理页签、「本地／资料库」和目录选择器的底座与选中项实测均为 16px 圆角，选中底色一致。两种文字组项间留白。目录选择器在列表和网格之间切换后能选中目录，图标间的短线为 1×14px。同一窗口另行挂载图文分段组件，选项可切换，短线为 1×10px。
- 目录选择器的图标组调整内边距后，分别在亮暗主题切换列表和网格。在 Retina 截图上，两端选中块到邻近外缘均为 4 个 CSS 像素，包括 1px 框线和 3px 可见底色。两个按钮的点击区域均为 28×28px。
- 主题预览的配色和明暗选项、HLS 任务的「全部分片／失败分片」都能切换。HLS 验证使用包含失败分片的模拟任务。
- 漫画阅读器的滚动／翻页、单页／双页都能切换，选中项可获焦。图标按钮均为 28×28px，按钮之间的短线宽 1px。

2026-12-04 按[容器圆角与分段切换规范](ui-display-readability-baseline.md#容器圆角与胶囊)在 macOS Electron 的非首个 Win 资料库用亮色、暗色两套外观验收：

- QQ 歌词「本地／全部」可切换实际缓存范围。外框和内部按钮均为 10px 圆角，选中块有细内描边。短线实测 1×12px，上下各留 6px。调整后线距两侧选中框或悬停背景均为 4px，亮色与暗色的线／底色实测对比度分别为 3.46∶1、4.55∶1；此次在真实控件中使用隔离的 QQ 缓存测试数据。英文 Local 和 All 的按钮分别约 54px、38px，两项均完整显示。隔离 Electron 另测了中英文、亮暗色、窄栏、长文字选项和键盘聚焦后按空格切换。
- 竖排图标组在 480px 和 146px 高的浮栏宿主中均可切换三项，1× 下亮暗分隔线的实测对比度均高于 3∶1。
- 文件标签结果在网格、列表间切换后保留选中反馈和短分隔线。网格及最近打开的图片圆角为 5px，20px 列表缩略图为 3px。打开普通图片时可见圆角为 5px；隔离渲染另验放大时圆角稳定，进入裁剪模式可选中原图角像素。
- 在 Win 的 `/测试` 子目录分别用两套外观向本机 MinIO 上传测试文件，成功 Toast 的可见面板圆角均为 10px。用 CLI 下载并逐字节比对后，将本次临时目录移入回收站。隔离 Electron 另在亮暗主题下核对成功、错误、警告、信息 Toast 和 Notification，面板四角均为 10px。

2026-11-23 隔离 Electron 确认解除指针捕获会在浮层仍在归位时触发底下标签的悬停。调整后，当前与未选中的标签各测原地松手和立即移开，四次首帧像素位移为 13～20ms。落位后指针静止 1.45 秒，名称、类型提示及内存采样仍处于暂停状态，移到标签上后恢复。macOS 开发窗口在 Win 资料库验证了拖拽落位。

2026-11-23 Electron 43.8.12 的已抬起标签栏外释放对照中，四次首帧位移由旧版 25～31ms 缩短至 7～12ms。给同任务加入 12,000 节点待排版时，事件到动画启动由约 68ms 缩短至 1ms 内，待排版本身仍推迟绘制。可见的 macOS 开发窗口在 Win 资料库验证了栏外归位和左右重排。输入排队与渲染首帧分别记录，不以调用动画 API 的时间代替可见位移。

2026-11-23 文件标签落位动画改为在松手事件内启动。隔离 Chromium 人为延迟 React 空槽更新 1 秒，旧实现约 1 秒后才出现位移，新实现的首帧位移为 26～34ms。松手才改变目标、栏外回原位、落位途中调整容器尺寸及单次提交均通过。macOS Electron 在 Win 资料库检查了栏外松手归位后的标签及顺序。

2026-11-23 隔离 Chromium 用实际文件标签栏验证垂直抬起、斜拖、栏外回原槽、拖回重排、中心过界和窄栏滚动。宽栏完整显示 128 个全宽字符，窄栏保留悬停全名。macOS Electron 的 Win 资料库核对了单行长文件名。

2026-11-23 文件标签拖拽改为空槽预览。macOS Electron 在非首个 Win 资料库向右拖动文件并向左还原顺序。隔离 Chromium 使用真实组件检查亮暗主题的单一绘制、相邻标签让位、一次提交、混排、逆向、边缘滚动、取消与紧接的鼠标操作，还复测落位中移动或缩窄标签栏时浮层与最终标签的边界对齐。

2026-11-23 隔离 Chromium 使用真实文件标签栏做拖拽松手前后对照。长短标签双向拖动、快速反向、冷却期内换目标、连续横跨和系统标签混排中，旧版浮层交接首帧跳位约 11～165px，修复后首帧位置差不超过 0.1px。松手触发的额外点击未切换活动页。

2026-11-23 在 macOS Electron 的 Win 资料库查看了自适应文件标签和 0.5px 工作区描边。隔离 Chromium 使用实际组件和亮暗主题核对了标签悬停、键盘关闭、溢出、拖拽排序与关闭动画，并在 1×、2× 分别核对描边的常态、悬停和拖动像素，以及两侧区域与热区的尺寸。

同日隔离 Chromium 使用实际标签栏验证了两个超长标签在宽窄窗口中的宽度一致，以及亮暗主题下从起点到末端的两侧渐隐、单个超宽标签和无溢出状态。遮罩下的标签可命中。macOS Electron 在 Win 资料库的暗色文本编辑器中查看了滚到末端时的左侧渐隐。

同日针对 Electron 中的矩形模糊硬边，改为按距离混合标签的原图与模糊图层。隔离 Electron 与 Chromium 在 1×、2× 和亮暗主题下对照了靠近两侧的图标和选中描边，核对过渡以及栏中部像素。macOS Electron 的 Win 资料库复查了暗色图集归档的左侧渐隐。

2026-12-04 在 macOS Electron 的 Win 第 3 库查看紫罗兰亮暗两种外观。六个工具图标在导航展开和收起时均显示各自的识别色，实点 AI 服务配置和媒体文件处理，悬停和切换后由主题边框与底色标出当前工具。

2026-12-04 在 macOS Electron 的 Win 资料库（第 3 库，Retina 2×、100% 页面缩放）分别用亮暗主题点击侧栏头像打开个人主页。头像实测 26×26px、按钮热区 28×28px，与左侧四个按钮的垂直中心差为 0。工具导航的六个内置入口在展开与收起时均使用 16px 圆角轮廓，两种宽度下均可点击切换。QQ 音乐保留红色双音符。隔离 Electron 另验了亮暗主题、悬停恢复、折叠箭头旋转及模拟 1×、1.25×、1.5× 的渲染；Windows 实机 DPI 未复测。系统总览、资源监测页签和已安装插件的默认图标另有组件测试。

2026-11-27 在 macOS Electron 的 Win 资料库亮色窗口查看侧栏底部 25px 头像与四枚圆角线条图标，核对同排居中并实际打开、关闭上传中心。四枚图标另以 1× 和 2× 亮暗预览核对轮廓和可见面积。

2026-11-20 目录树头像试调至 28px 后收至 26px。在 macOS Electron 的 Win 资料库浏览器空白页核对了两次调整后的头像圆形和底部按钮的居中对齐。

2026-11-20 右侧工作区补 1px 外描边，悬停和拖动高亮沿同一圆角。macOS Electron 在 Win 资料库核对了亮暗外轮廓、侧栏收起及鼠标重新展开、分栏拖动和浏览器空白页。目录树头像使用 Semi 的 24px 规格，占用原有同一行。退出临时夜间预览后恢复原有白天外观。

2026-11-20 资料库三块表面重新分色。macOS Electron 在 Win 资料库实查亮暗顶栏、目录树与正文，复查鼠标收起和重新打开目录树、Agent 输入框、文本交界与溢出标签、音乐展开页、设置、工具区、内置浏览器空白页和普通视频。图集、视频、音频、漫画和 ASMR 五种归档均在 Win 中打开。合成 Chromium 页面以亮暗和两种宽度覆盖 14 种预览状态，验证底色、媒体上缘和视频工具台对齐。主题预览退出后恢复原有跟随系统偏好。各系统视图及独立插件内容做了源码检查，完整实机组合和 Windows/Linux 未逐一复验。

2026-11-20 资料库主工具栏改用 `surface.muted`，移除文件与系统视图共用标签栏的底线。`npm run lint`、`npm test -- --maxWorkers=3 --minWorkers=1`（558 文件、7280 项通过）、隔离 `npm run build` 和 `npm run theme:audit` 均通过。macOS Electron 在非首个 Win 资料库（libraryId=3）查看了亮色 Agent 和文本预览，以及紫罗兰夜间预览下的主工具栏、共用标签栏和侧栏折叠后的标题栏留白。首次退出预览时遇到一次渲染进程崩溃，开发窗口重启后复验主题切换和退出成功，恢复跟随系统与原文本页。内置浏览器地址栏和 Windows/Linux 未做实机验证。

同日进一步加深亮色主工具栏，并将共用标签栏与内容区之间的分隔线定为 1px。macOS Electron 在同一 Win 资料库的亮色文件预览和紫罗兰夜间主题预览中核对了工具栏与细线，退出后恢复跟随系统与原预览页。

后续亮色复核发现紫罗兰主工具栏约为 `#EAEAE6`，与侧栏取色 `#E9E9E7` 几乎重合。主工具栏亮色混色比例由 3% 调至 12%，紫罗兰约为 `#D7D7D4`。已在同一 Win 资料库的 Agent 页面核对色块边界和模式图标，并完成一次侧栏收起与恢复。

2026-10-02 目录图标简化：默认彩色文件夹闭合、展开两态去掉右下黄色矩形块；彩色和线条图标均按类型与开合选择，归档复用同类型普通图标，名称保留归档色及既有字重。`npm run lint`、全量测试（455 文件 / 3505 项通过，3 文件 / 7 项跳过）和 `npm run build` 通过。macOS Electron、非第一个 Win 资料库（libraryId=3）实查亮色默认文件夹及图集归档目录展开 / 收起、音乐归档名称与无角标图标；夜间主题预览复查真实目录树及普通 / 归档图集样板，线条图标在亮色预览下无归档角标。结束后取消预览，恢复紫罗兰、彩色文件夹和跟随系统，并还原目录折叠状态。未覆盖所有类型与主题组合、Windows / Linux 或发行安装包。

2026-09-24 解锁后代表性主题验收：在 macOS、非第一个 Win 资料库（libraryId=3）实际检查设置内主题预览的森林/海蓝/紫罗兰配色，以及紫罗兰亮暗模式。样板覆盖表面层级、正文/辅助/弱/禁用/强调文字、归档名称与选中背景叠加、键盘焦点、outline/主要/普通/危险/禁用按钮、必填错误恢复、下拉浮层和菜单危险/禁用反馈；Switch 启用态保留既有成功语义。真实设置页检查分类导航、管理入口、明暗切换和插件管理长列表；发现设置外层滚动 owner 未复用统一滚动条样式，已在 `SystemWorkspaceBody` 与 `LibrarySystemFrame[data-size='settings']` 补齐 `workspaceScrollbarStyles`，定向 lint、插件管理/设置分类 11 项测试、主题审计和 diff 检查通过，随后重跑全量 lint、测试（432 文件/3339 项通过，3 文件/7 项跳过）和 build 均通过。插件命令页检查参数复选框、动态参数行、禁用按钮、输入和执行记录滚动；视频、漫画、图库归档样本检查卡片表面、标题/信息文字和原图内容保留，未执行真实插件写入或媒体操作。验收结束已恢复并保存原外观：森林、彩色文件夹、跟随系统（当前 macOS 解析为暗色）。未覆盖所有业务页、已安装隔离插件包更新后的实际绘制、Windows/Linux、连续逐帧动画或发行包。

2026-09-24 目录树毛玻璃修正：实际观察到紫罗兰预览会通过 `SidePanel` 的 `surface.sidebarVibrancy` 叠层污染普通目录文字；macOS 目录树容器改为透明，仅保留原生 `sidebar` vibrancy，Windows 继续使用不透明 `surface.sidebar` 回退。macOS 热更新画面确认普通目录文字恢复干净，选中背景仍保留；本次 `lint`、全量测试（432 文件/3339 项通过，3 文件/7 项跳过）和 `build` 通过。

2026-09-24 普通文字与基础表面收敛：紫罗兰主题的 `text.primary/secondary/muted/disabled`、`folder.default.label` 以及 surface/fill/border/scrollbar/editor 基础角色改为中性明暗值；普通目录、文件、正文和页面底色不再随配色主题携带紫色。归档、导航、选中、链接、焦点、聊天和状态色仍保留各自语义。完整主题角色、自定义覆盖与回退不变；主题定向测试 64 项、全量测试（432 文件/3339 项通过，3 文件/7 项跳过）、lint 和 build 通过，macOS 热更新确认 Win 资料库普通名称和工作区基础面恢复中性。
2026-09-24 普通文字对比度微调：紫罗兰主题仅提高普通 `text.primary/secondary/muted` 在亮色下的深度、暗色下的亮度，文件和目录名称更清楚；选中背景、归档文字、强调色和状态语义不变。

2026-09-24 Agent 聊天索引白天对比度修正：索引未标记刻度增加基础可见度，白天模式使用更清晰的中性灰和状态色，夜间原有颜色保持；波纹混色支持 `--dial-muted` 局部变量，不改变全局正文语义。定向索引/组件测试 11 项、全量测试（432 文件/3339 项通过，3 文件/7 项跳过）、lint 和 build 通过。因 macOS 随后锁定，白天模式的本轮截图复核待解锁后补做。

2026-09-24 编辑器选区层级修正：CodeMirror 当前行背景改为半透明叠加，并提高应用选区规则的选择器优先级，保持行提示的层次，同时让鼠标选区在当前行上方清晰显示；行号区继续使用完整当前行背景。编辑器覆盖全局 `::selection` 的前景色，选中代码继续保留语法高亮。macOS 解锁后实际跨当前行选择，选区色在相邻行保持一致；lint 和 build 通过。

2026-09-24 选中前景收敛：共享选中行样式和全局文本选区不再强制设置文字前景色，选中只改变背景，普通文字和代码语法色保持原值。主题基础定向测试 38 项、lint 和 build 通过；macOS 实际复核待用户再次打开文本编辑器确认。

2026-09-24 目录树文字统一：普通文件和目录名称统一使用正文前景，hover 与选中只改变背景，不改变文字亮度；归档名称继续使用独立语义色。lint 和 build 通过。

2026-09-24 文本编辑器连字关闭：JetBrains Mono 默认连字会把 `==` 等连续运算符绘制成视觉连体，文本内容本身不变。编辑器关闭 `liga/calt`，保证字符定位、鼠标选区和代码阅读一致；只影响文本编辑器，不改变 Agent 代码展示或其他等宽文本区域。

2026-09-23 锁屏期间主题推广：新增outline按钮、独立elevated表面和不带尺寸的输入外观片段；菜单普通/危险/禁用态、工作区设置分类与操作、插件管理/命令/M2宿主审批区、工具导航/媒体切换/保存路径/字幕操作、四类归档外壳及普通卡片信息、视频字幕工具台接入共享规则。资源监测图表改从只读主题快照取目标色，回归覆盖DOM仍显示旧动画帧、取消、迟到快照和图表释放。详细消费范围及例外见[覆盖地图](theme-adoption-map.md)。

本批`lint`、全量测试（432文件/3339项通过，3文件/7项跳过）与`build`通过；构建发现新图表测试的多余React导入后已清理，并重跑该文件lint和2项测试、完整构建。`npm run theme:audit`扫描544个src源码文件，未发现找不到定义的静态app变量；6项审计测试覆盖fallback错名、注释/URL、跨插值注释及动态名称等边界。固定色统计不代表迁移百分比或视觉通过。

CSV Viewer、CSV Tool附带Viewer、JSON树、漫画样板补齐各自的控件/表面/错误/焦点/划选/滚动条主题消费；四包仓库外离线构建、71项既有测试及实际入口的Node VM主题事件/缺字段回退探针通过。Comic沿用原有`do/while(true)`，定向JS lint仅为该既有循环使用`checkLoops:false`，未改业务循环。只读生成模板与开发包已补相同接法；`node tools/plugin-isolation/verify-external-kit.mjs`在Node v25.5.0纯CLI验证仓库外离线生成模板build/package、JSON v1/v2和CSV替代包通过，模板实际入口VM探针覆盖多语义投影、旧revision拒绝、同模式/跨模式缺字段回退及不写inline CSS。独立构建与VM证据不证明真实Chromium的CSP/绘制、安装版本或交互验收。

用户明确要求锁屏期间持续开发，本轮全程未操作共享屏幕，新增消费者不复用此前GUI通过结论。解锁后在非第一个资料库（优先Win）集中核验以下代表场景：

- 主题预览：三套配色及亮暗，outline、表面层次、菜单危险/禁用/hover/active和焦点；返回后恢复已保存外观。
- 设置、插件宿主与工具：分类选中＋焦点、普通管理按钮与显式实心更新按钮，命令参数错误/禁用、窄区长内容、路径错误及字幕译文键盘进入编辑；字幕虚拟行高保持原样。
- 归档与视频：有/无封面及长标题，Video/ASMR普通标题与面板对比，Comic/Gallery遮罩文字配对，图库卡片焦点；视频字幕来源选中/错误/焦点和工具台展开，画面及字幕覆盖保持专用对比。
- 资源图表：明暗切换和取消后轴/文字/tooltip到达目标色，分类palette与数据不变；不要求Canvas逐帧跟随DOM。
- 更新后的插件/生成工程：真实隔离页面亮暗控件、错误、禁用、滚动条和焦点；已有安装版本未在本轮替换，不将源码修改记为安装验收。

2026-09-23 主题预览长期入口：仓库首页及资料库内的共享设置在外观分类提供「主题预览」，按需加载同一份基础样板，在原设置内容区显示并可返回；发行构建包含此页面，开发快捷路由继续保留。`lint`、全量测试（430 文件/3331 项通过，3 文件/7 项跳过）和 `build` 通过。macOS Electron、Win（libraryId=3）从设置入口打开，确认设置标签和目录树保留、紫罗兰亮暗布局正常，返回后恢复森林＋跟随系统并回到外观分类。原有自动测试继续覆盖不落盘与退出取消预览。仓库首页复用入口及新增容器窄宽断点未单独手验，未构建发行安装包；Windows/Linux不在本轮范围。

2026-09-23 通用主题基础首批：新增共享表面、文字、选择、按钮、输入与焦点样式，以及独立归档名称组件；真实目录树、外观设置、侧栏图标按钮、菜单表面和部分 Semi 变量已接入，开发样板见[通用主题基础](theme-foundation.md)。`lint`、全量测试（430 文件/3331 项通过，3 文件/7 项跳过）和 `build` 通过。样板在浏览器中检查森林、紫罗兰亮暗配色，归档文字＋选中背景＋键盘焦点叠加、主按钮可辨识的焦点圈、必填错误恢复、长目录名截断及暗色 Semi 下拉；恢复按钮还原原外观。自动测试覆盖预览不落盘、保留用户覆盖、卸载恢复与旧 token 不取消新预览。macOS Electron、Win（libraryId=3）检查真实目录树和设置页的亮暗预览、归档目录选中背景与名称色共存，取消后恢复森林＋跟随系统。未逐页扫全量业务页面、菜单完整交互、overlay 或隔离插件，未手验样板窄屏断点；Windows/Linux 不在本轮范围。

2026-09-23 明暗切换动效：宿主同一文档的主题颜色改为共享 200ms 时间线，嵌套文字不再追赶父级颜色，组件局部 transition 在切换窗口内暂停二次插值，结束后恢复。`lint`、全量测试（425 文件/3313 项通过，3 文件/7 项跳过）和 `build` 通过。真实 Chromium 临时探针采样 48 帧，16 层嵌套文字、次级文字和面板均与对应变量同帧一致，存在中间色且最终稳定；85ms 处反向切换连续，结束后临时属性清除。macOS Electron、Win（libraryId=3）检查紫罗兰明暗预览中的设置标题、说明、分类导航、标签、目录文字，没有此前数秒逐层补色；取消预览恢复森林＋跟随系统。探针与临时页面已清理；未逐页手验编辑器、Agent 代码块、overlay、隔离插件，也不承诺原生毛玻璃或不同窗口逐帧同步。

2026-09-23 紫罗兰毛玻璃修正：侧栏着色 alpha 从两模式的 `0.88` 恢复为亮色 `0.08`、暗色 `0.2`，保留紫色 RGB 和原生 `sidebar` vibrancy。macOS、Win（id=3）复查亮暗侧栏预览及取消恢复森林＋跟随系统；未逐一对照不同桌面背景。`lint`、全量测试（424 文件/3307 项通过，3 文件/7 项跳过）和 `build` 再次通过。

2026-09-23 紫罗兰首版：保留森林/海蓝原 62 色、默认选择及已存偏好，新增完整亮暗 67 色和统一控件消费。`lint`、全量测试（424 文件/3307 项通过，3 文件/7 项跳过）及 `build` 通过；末尾 Semi 焦点映射补过定向 lint/主题测试。macOS、Win（libraryId=3）检查了亮暗主背景、侧栏、激活导航、设置标签和目录交互背景，以及暗色原生右键菜单；模式切换后取消预览恢复森林＋跟随系统。临时空文件夹已移入回收站。未逐页手验所有实心按钮、编辑器、媒体及新版插件页面，未更新已安装样板，未重复保存后重启恢复；Windows/Linux 不在本轮范围。

适用改动：

- `styled-components`
- `assets/theme`
- 头部、侧栏、分栏、右键菜单、modal、popover

至少验证：

- 亮色 / 暗色至少看一遍受影响区域
- 通用基础改动先在开发样板核对，再检查至少一个非第一个资料库中的真实消费者；归档/状态文字、选中底色和键盘焦点能叠加，禁用项无可操作态反馈，预览退出不改已存偏好
- 主题动画有中间色、嵌套文字不逐层追赶；快速反向从当前颜色继续，结束或取消后恢复局部交互动效；尊重减少动态效果设置
- 浮层不会被原生 view 遮挡
- 标题栏安全区没有被破坏

边界路径：

- 浏览器模式与文件模式切换时布局跳变
- 分栏拖拽到最小/最大宽度

### 3.11 桌面自动更新

适用改动：

- `features/app-update/`
- `electron/service/appUpdate*`
- updater preload / IPC
- `electron-builder` 的更新产物与发布配置

至少验证：

- 打包版本能读取当前版本并检查更新
- 无新版本时进入最新状态
- 有新版本时能显示目标版本、下载进度并进入待安装状态
- 重启安装后版本更新，Electron `userData` 保留
- feed 不可达、清单损坏和安装包校验失败时显示明确错误且应用可继续使用

边界路径：

- 开发模式和未配置 feed 的安装包不发起网络检查
- 重复点击检查或下载不会创建并行更新任务
- macOS 未签名时不得宣称原地安装验证通过
- Windows 更新未启用时保持明确禁用状态，不影响普通 Windows 构建和启动

### 3.12 桌面平台 / 窗口壳

应用图标在隔离的 macOS Electron 进程中验证。系统为深色、应用固定浅色时，从 AppKit 读回的 Dock 图标匹配夜间版。模拟浅色和深色系统通知后，读回图像依次匹配日间版、夜间版。Windows 的系统主题更新和新建窗口由自动化用例覆盖，任务栏显示待真机验证。

2026-11-20 升级到 Electron 43.8.12。macOS 27.2.1 的实际开发窗口在非首个 Win 资料库中显示新版原生红绿灯，侧栏可折叠和恢复，全屏退出后可打开既有文本预览。隔离窗测得三个原生按钮均为 `14 × 14pt`，采用 `y = 12` 后圆心与 38px 工具栏同在 `y = 19`。点击绿灯退出时截图中绿色绘制范围一度比其余两枚大，隔离程序退出全屏期间三个原生控件边界尺寸一致，500ms 采样时圆心恢复到 `y = 19`。

`npm run lint`、全量测试（560 文件、7288 项通过）和隔离 `npm run build` 通过。新版运行时通过 Cat Catch 宿主与 C1 插件隔离验证，Cat Catch 的 FFmpeg 分支因本机缺少 ffmpeg 跳过。macOS arm64 和通用版未签名目录打包通过，验证了最低系统版本、主程序及主要资源的架构、ASAR 内容和 arm64 下的 SQLite。Windows x64 仅验证跳过 EXE 品牌编辑的目录包，完整交叉打包受本机 Intel Wine 限制。Finder 实际拖入、旧版 macOS、Windows 真机和签名发布未验收。

同日调整 macOS 资料库主工具栏图标对齐和抽屉间距。后续使用鼠标坐标复现了侧栏完全收起后点击被标题栏拖窗区域截获，先前按辅助功能元素执行的点击未覆盖该路径。将保护热区移至滑动内容区之后并固定到按钮位置后，在 Win 资料库用鼠标实测按钮中心、热区边缘及完整收起后的重新展开。此次实机复查覆盖窗口态，未重复全屏和 Windows 真机验证。

适用改动：

- `electron/platform/`
- `src/platform/`
- `electron/main.ts` 的 BrowserWindow 配置或生命周期
- preload 的 `window.electronWindow` 暴露面
- 标题栏、安全区、红绿灯、Windows caption buttons

至少验证：

- macOS 与 Windows 各自识别出正确的 `html[data-platform]`
- 窗口可拖动、最小化、最大化 / 还原和关闭
- 亮色、暗色和跟随系统下标题栏控件可见
- Windows 标题栏右侧控件、macOS 左侧红绿灯都不遮挡业务按钮
- Windows 原生标题栏显示 `OmniFlow`，不出现 Vite / React 模板标题；目录树侧栏在亮暗主题下均为不透明实色
- Windows 侧栏展开与折叠时，左上角折叠按钮位置自然且始终可点击，周边空白仍可拖动窗口
- 内置浏览器激活后 resize / maximize 的原生 view bounds 正确

边界路径：

- Windows 100%、125%、150% DPI
- 多显示器切换和不同 DPI 显示器之间移动
- 主窗口最大化 / 还原后 overlay bounds 和点击命中正常
- macOS 全屏退出后红绿灯、安全区和 overlay 恢复正常
- 非 Electron renderer 预览环境缺少 bridge 时回退为可识别平台或 `unknown`，页面不崩溃

### 3.13 AI 服务

适用改动：

- `features/ai-services/`
- `electron/service/aiServiceStore*`
- AI 服务 IPC / preload bridge

至少验证：

- 空态可以新增第一条服务并自动启用
- 编辑名称、类型、Base URL 后重启应用仍能恢复
- 页面标题与左侧入口统一显示“AI 服务配置”；进入已有档案编辑页时立即读取 API Key，并显示与真实长度一致的密码掩码，不显示额外说明或清除复选框；眼睛只切换显示和隐藏，修改并保存会覆盖，清空并保存会删除，未触碰 Key 保存则保留原值，取消或保存后 renderer 明文草稿立即清空
- 复制、启用和删除配置后 active profile 确定且列表不出现重复或残留
- AI 服务列表的“启用”文案与相邻图标视觉重量协调，并使用大圆角常驻背景；编辑、复制、删除等普通操作的悬停背景使用中圆角；不可点击、仅用于识别服务商的图标槽使用小圆角
- AI 服务卡片的编辑、复制、删除显示共享描边图标。表单中的下拉箭头与显隐眼睛均在右侧 `28px` 槽内居中，两种眼睛状态切换后位置不变。打开下拉菜单、显隐及键盘聚焦操作均可用。
- 表单标签、输入值、下拉触发器与选项、文字按钮均使用 `14px`，两列布局中标签与输入框垂直居中。检查长地址、省略后的服务名称和较窄工作区中的表单间距。
- 拖动 provider 图标上下排序后顺序立即更新，重启应用后保持；键盘排序路径可用
- 字幕工具不再显示 Base URL、API Key、释放模型开关、目标语言选择器和顶部状态标签；读取、合并和另存操作统一为标题右侧的图标工具栏，当前文件名显示在底部左侧，长文件名单行省略且不挤压模型和翻译操作
- Finder / Explorer 的单个 `.srt / .vtt` 可拖入字幕工作区任意位置并直接载入；拖动穿过文件操作栏、字幕列表和底部 composer 时放置反馈不闪烁。该 drop 只读取标准本地 `File`，不进入上传中心、不暴露绝对路径，也不误接管网页 URL、HTML 或目录树内部拖拽
- 首次展开模型二级菜单时使用当前启用服务自动读取模型；同一次字幕页面停留不重复请求，失败后重新展开可以重试；页面不显示模型文本输入或手动刷新按钮。OpenAI-compatible 与 Claude 各验证一次模型列表和单句补全
- 字幕列表弹性占用页面主要高度并独立滚动，底部翻译栏始终可见；提示词、模型设置和开始/停止翻译入口均可用；提示词独立决定目标语言和其他翻译规则，请求不再附加固定目标语言；圆形播放按钮只处理空译文，旁边的圆形刷新按钮无视现有译文并重译全文，两者保留可访问名称；全文重译时旧译文在对应行成功返回前不清空，运行中统一切换为停止入口
- 字幕列表没有额外标题带和整表外边框；表头使用轻微透明的页面底色，文字略微上提并通过主题分隔线与数据区区分，滚动经过时可轻微看见被遮盖内容；数据行保持 `46px` 固定行高，以透明行和完整圆角背景块交替显示，并在虚拟滚动前后保持与真实数据位置一致；完整起止时间戳不省略，点击译文进入编辑时光标默认位于文本末尾且行高不变化，普通态和编辑态都没有黑色输入框底色或边框
- 单句重译常态只显示无底色的重试图标，悬停时才显示按钮底色，执行中只显示转圈；当前行、其他可用行和批量任务期间暂时禁用行不出现常驻按钮色块
- 字幕工具内模型入口、译文编辑入口、顶部文件操作和单句重试等普通操作使用中圆角悬停 / 聚焦背景；开始、停止、全文重译等常驻强调背景的特殊操作使用大圆角，正方形热区表现为正圆；模型和推理强度菜单内部选项及不可点击的识别图标槽使用小圆角，相邻高亮块之间保留间隔；模型名称和推理强度不使用过小字号
- 模型设置使用单个 256px 浮层：档位和模型名、离散滑杆、右上重置；选择模型在同层进入列表并返回设置，列表可显式刷新，保留已知模型并隔离迟到响应。拖动仅预览、松手保存；pointercancel / 失焦 / Escape / 工作区隐藏不提交；键盘方向键、Home / End、Enter 和焦点恢复正常。分别检查触发器靠左、靠右、最大侧栏和窄窗口时完整可见。推理强度按服务与精确型号展示支持档位；最高档为普通星空，Fast 仅可信支持连接显示，开 / 关与推理档位独立，普通档 Fast 无紫色场。字幕上下文条数仍可直接输入 0～10，不能变成 token 窗口。亮暗主题、减少动效、关浮层后的 GPU / rAF 清理分别验证。
- “自动”不发送推理参数或固定 `temperature`；显式强度按 OpenAI-compatible 的 `reasoning_effort` 或 Claude 的 `output_config.effort` 发送，且不同时发送 `temperature`
- AI 服务管理、字幕工具外层和字幕列表内层滚动条均为 `8px` 主题样式；内容溢出时滑块常驻可见，鼠标离开和停止操作后不隐藏，无白色宽轨，右下角交汇区透明
- 亮色和暗色主题下列表、激活态、内联编辑页和悬停操作按钮可读

边界路径：

- 非法名称、非法 URL 和非 HTTP(S) URL 返回明确错误
- 系统加密能力不可用时，不含 Key 的配置仍可保存，带 Key 的配置明确失败
- 配置文件损坏或 active ID 失效时应用不崩溃，并回退到有效状态
- 排序请求缺失、重复或包含陌生 ID 时被拒绝，原档案顺序与内容不受影响
- 批量翻译开始后切换 active 服务不影响当前任务；编辑或删除已锁定档案时返回明确错误，后续字幕不会静默改用新的 Base URL、provider 或 Key。停止、完成及 renderer 销毁后锁被释放
- 批量翻译执行中切换到另一资料库时，新库不显示旧库进度、不消费或覆盖旧库译文，导入和其他普通操作也不会误停旧库任务；返回来源资料库后可继续看到该库结果。在另一资料库显式启动新批量任务时，旧任务停止但已经完成的结果仍保留在来源库
- 单句重译返回前载入另一份字幕、合并重复行、手动修改译文、启动批量任务或再次重译另一句时，旧响应不写入新数据集或覆盖手工输入，也不清除新请求的进行中状态
- 点击停止批量翻译或销毁主窗口时，当前在途 provider 请求被实际取消，不继续占用本地模型或等待远端响应；随后来源配置可以编辑或删除
- overlay、独立视频窗口和非主 frame 调用任意 `electronAIService` IPC 时被拒绝；快速取消 A 配置编辑并打开 B 时，A 的迟到 Key 响应不清除 B 的 loading，也不覆盖 B 的草稿
- 当前模型不支持显式推理强度时显示 provider 原始错误，切回“自动”后仍可正常请求
- Agent 与字幕工具共用同一模型设置菜单；两者均由当前启用的 AI 服务读取模型，但分别保留本机模型 / 推理强度偏好。Agent 首次展开模型菜单才发起读取，OpenAI-compatible 与 Claude 的显式推理强度均进入真实请求；Agent 输入框从顶部向上拖动时增高、向下拖动时缩小，并在最小 / 最大高度停止
- 打开旧版字幕配置后，`subtitle-translation-preferences:v1` 被删除，明文 Key 不进入 `v2`
- macOS 和 Windows 各验证一次本机安全存储与编辑页 Key 查看；列表、保存、复制、启用和删除响应及日志不包含密文或明文，只有进入单个已有档案编辑页触发的 `revealApiKey` 响应允许返回明文，关闭编辑页后不得残留在 renderer 状态
- 拖入多个文件、目录、超过 `20 MB` 的文件、非 `.srt / .vtt`、扩展名正确但内容无效的文件时显示明确错误，当前草稿和正在执行的翻译不被错误文件替换；有效文件成功解析后才停止旧任务并切换草稿。从左侧目录树经过后放到字幕区，目录树临时展开状态能够恢复；放到左侧目录树仍走原上传确认

### 3.14 内置 Agent


2026-10-19 手动停靠与开合速度：主目录树开合不再改变会话目录的选侧或主动打开浮框，两种树状态均支持左右拖拽；空间不足收为所选侧气泡。删除原展开交接gate；真实树宽、背板、工具栏与圆角共用linear曲线，初调为230ms，2026-10-20提交时收口为180ms，会话自身独立停靠动效保留。Composer浮层高度/滚动条测量在树动画和手动拖宽时暂停、结束补测；可见聊天模式之外释放测量订阅。手动拖宽不冻结目录响应式，避免保留旧占位而裁切正文。Escape在closed提交后恢复同侧气泡焦点，visibility立即可见但位移/透明度仍沿用原时序。

性能定位使用既有macOS开发版Win资料库（非首个，libraryId=3）的21轮长会话。没有复现上轮50–65ms的时间线整片重渲染；取消并发padding/height/top几何过渡并使用260ms linear时，一次收起/展开样本的React累计耗时约2.9/3.1ms，最大RAF间隔14.6/13.1ms，均未记录>25ms帧或long-animation-frame。该样本不是长期FPS或完整trace；后续230ms仅小幅提速，未重复性能采样；2026-10-20提交时进一步调整为180ms，同样未重新性能采样。含100cqw的列宽改为直接用于标准CSS属性，减少继承范围，但未得到足够证据将它单独认定为卡顿主因。临时强制layout-read探针在最终采样前停用，全部Profiler、页面采样输出及临时文件已删除。

隔离WebKit夹具使用真实Peek、Index、motion hook及从当前Workspace提取的布局样式，36条合成会话、1560×820视口，不访问资料库或模型：目录树展开时右拖左、折叠后保留左选侧；784px双向拖拽列表scrollTop=767连续，左气泡上下拖不打开、点击/Escape关闭和焦点恢复通过；1047/1048及1246/1247响应式边界通过。784px、实际11px滚动条时正文与Composer同为640px且左缘121，索引x=76..120；左常驻索引x=328。暗/亮合成样本布局检查通过，截图为验证样本而非完整应用主题验收。原生应用只检查既有长会话树开合和调试输出移除；未新增真实Electron左右拖拽、全主题、reduced-motion、全屏和Windows/Linux验收。验证页关闭、viewport恢复。

本轮最终`npm run lint`、全量511文件/6297项测试（3文件/7项沿用跳过）、隔离副本完整`npm run build`及diff检查通过；构建未覆盖运行中的开发产物。日志前缀`/tmp/omniflow-manual-docking-`，日期20261019。新增/调整回归覆盖左右同侧气泡、窄窗换边与滚动/焦点交接、测量暂停/补测/释放、页面pending分流及Escape关闭提交后的焦点恢复。

2026-10-17 会话目录双向停靠：真实 `AgentSessionPeek`、`AgentConversationIndex` 与从 `AgentWorkspace` 提取的 AgentRoot 样式在隔离 Chromium 夹具中验证，80条合成会话、1600×900视口，不访问资料库或模型。右框向左拖动后，目标左框接管松手位置和480px高度，再吸附至左12px、上12px及826px满高；索引从x=4平滑移至328，79帧采样中左框横坐标单调收拢，两框同时可见帧为0，最大采样间隔约13.1ms。左拖右索引回x=4；1100px已打开的右浮框可回左；1047px和主目录树未折叠时保持右停靠。样本日志 `/tmp/omniflow-bidirectional-{wide,right,narrow}-20261017.json`，截图 `/tmp/omniflow-bidirectional-left-20261017.png`。这是隔离组件动画证据，不代表完整长会话FPS；本轮未新增确认真实Electron拖拽、全主题、reduced-motion及其他平台的实机验收。临时夹具已移除、viewport恢复。

新增19项Peek回归，覆盖149/150px边界、up/cancel/lost捕获幂等、双向焦点和列表scrollTop、1048/1246px浮框、pending/inactive/隐藏框门禁、旧交接帧取消、首帧前连续键盘反向和同模式resize后松手坐标；37项Peek及15项motion测试通过，motion等待范围补入top。全量测试首次6280项通过，1项既有macOS原生策略编译触发30秒超时，单独复跑9.2秒通过；7项沿用跳过。lint、隔离完整build及diff检查通过；本轮日志前缀 `/tmp/omniflow-bidirectional-`。

2026-10-17 目录树开合性能：真实 macOS 开发版 Win 资料库（非第一个，libraryId=3），21轮长会话、约4809个DOM节点。临时 React Profiler 定位到每次页面动画阶段更新时，Agent 子树重复渲染50–65ms，目录树自身仅1–3ms；收起首次 RAF 延迟约94–96ms，动画开始时已跳过明显位移。修复将时间线按全部规范输入浅比较memo，稳定页面目录刷新、文件打开与审批回调；同页 Agent 阶段提交降为约2–5ms。真实消息/run/tool/busy状态、回调替换与内部展开由回归覆盖，不冻结执行数据。

第二项开销是工作区祖先继承的宽度动画导致整片内容逐帧样式失效。改为侧栏、背板和圆角局部标准CSS过渡；工具栏仅使用不继承的局部宽度变量，保留安全区停靠轨迹及全屏安全区即时变化。1600×900的隔离Chromium合成页，在相同8217节点、各6次开合下，RAF内单次样式/布局刷新读数从约9–10ms降至约6ms；该读数不是浏览器完整trace或FPS。单独暂停容器查询未见进一步明显改善，未据此修改正文宽度算法。Composer仅由树动画宽度变化触发的测高延后到结束/取消，输入编辑仍即时测高。

真实页面复验收起、展开、快速反向及30行临时草稿（未发送并恢复为空）：左框尚可见与树展开重叠帧为0，长草稿保留内部滚动和发送入口；普通开合采样仍有约38–42ms最大帧间隔，长草稿约57ms，不能声称完全消除所有掉帧。记录 `/tmp/omniflow-sidebar-performance-20261017.json` 和 `/tmp/omniflow-sidebar-long-draft-20261017.txt`；临时探针、Profiler与夹具结束移除，浏览器viewport已恢复。未新增Windows/Linux、全主题、系统reduced-motion或原生全屏切换实机验收；相关快速反向/取消由自动回归、工具栏安全区由独立CSS复核覆盖。


本轮 lint、全量511文件/6262项测试（3文件/7项沿用跳过）、隔离副本完整build与diff检查通过；日志前缀 `/tmp/omniflow-sidebar-perf-`，构建未覆盖运行中的开发产物。独立只读复核未发现memo吞更新、旧闭包或动画先后顺序回归。

2026-10-16 左侧退场与气泡等待修正（历史方案，已由手动停靠取代）：所有展开均先等待左侧会话框完全退场、索引及正文/Composer占位完成；最终Agent宽度<=1246px时只排除标记为bubble的气泡过渡，目录树与剩余气泡入场接续运行。>1246px仍等待完整右框归位。等待中缩入气泡区只改变过滤范围，不能越过尚未结束的左退场。上一版直接跳过全部Agent过渡导致目录树与左框同时运动，已删除该即时放行路径及对应错误断言。

隔离Chromium夹具直接挂载真实DetailWrapper、AgentSessionPeek和motion hooks，样式及宽度判定从当前AgentWorkspace提取，100条合成会话、1600×900 viewport、1200ms逐帧采样：最终1246px时树首次非零约395ms，此时左框transform=-312px、opacity=0，气泡opacity约0.053、仍在入场；1247px同样约395ms启动树且右框已到位。两档所有树宽非零帧均无左框尚在退出的重叠，正文/Composer右侧溢出为0。样本 `/tmp/omniflow-agent-left-exit-first-samples-20261016.json`。夹具不访问资料库或模型，结束删除并恢复viewport；本轮未调整真实Electron窗口或测量完整长聊天帧率，全主题/其他平台仍未新增验收。

本轮`npm run lint`、全量510文件/6246项测试（3文件/7项沿用跳过）、隔离副本完整build和diff检查通过，日志前缀 `/tmp/omniflow-agent-left-exit-first-`，未覆盖运行中的开发产物。15项motion回归覆盖窄窗仍等左退场、布局结束但气泡未完即可放行、宽转窄不越过左框、旧回调失效及两种模式替代过渡；独立只读接线复核未发现新增问题。

2026-10-16 展开交接与首帧复验（历史全等待方案；气泡区由后续按空间分支取代）：折叠先完成目录树过渡，展开先完成左会话框退场、右框或气泡入场及索引/正文/Composer占位调整，再展开目录树。普通树宽度随React提交开始，移除动画启动时的额外整页同步提交；树和Agent均按实际CSS过渡完成结算，同请求内被窗口缩放替换的动画继续等待。等待期间按最终工作区宽度选择右框/气泡，结束首个提交使用最新几何，避免冻结尺寸导致形态反切。新增回归覆盖双方向启动提交次数、替代过渡、请求换代/取消/卸载及逐提交断点投影。

隔离Chromium夹具挂载真实DetailWrapper、AgentSessionPeek和两个motion hooks，复用当前正文/Composer布局，100个合成会话、1600×900 viewport、每次1400ms采样：1600px工作区展开4次提交，首次树宽非零约395ms，此时左框已完全退出、右框已到位；1400/1100/1048px各5次提交，气泡完全入场后树才开始（约699～702ms），准备至结束compact保持true，正文/Composer右侧溢出均为0。宽窗与1400px样本最大采样间隔约8.7/9.1ms，仅为隔离组件采样，不能代替完整长聊天FPS或实机连续帧证据。原始采样 `/tmp/omniflow-agent-expand-sequence-samples-20261016.json`；夹具不访问资料库或模型，结束删除并恢复浏览器viewport。

macOS开发版沿用非第一个Win资料库（libraryId=3），实际点击核对最终代码下折叠/展开、左侧全高目录/索引及右侧目录/Composer终态，未切库或发送模型请求。`npm run lint`、全量510文件/6241项测试（3文件/7项沿用跳过）、隔离副本完整build及diff检查通过，未覆盖运行中的开发产物；日志前缀 `/tmp/omniflow-agent-sequence-complete-`。完整工作区原生拖动、长聊天渲染trace、系统reduced-motion切换、全主题及Windows/Linux仍未复验，终态截图不替代动画帧证据。

2026-10-16 折叠时序与性能复验（历史单向方案，展开行为由后续双向复验取代）：Agent目录、索引及聊天占位等目录树实际CSS宽度过渡完成后再启动；无动画立即完成，快速反向切换使旧完成回调失效。目录树展开时立即释放左停靠，并暂时关闭左右padding过渡以避免窄窗裁切；底部Composer留位即时更新。目录ResizeObserver持续维护实时几何，但仅跨响应式区间或高度变化才发布React尺寸，折叠等待期暂停发布，左右列表复用memo内容。隔离开发Chromium直接挂载真实AgentSessionPeek与DetailWrapper，在1600×900、合成会话、850ms采样窗口下各测一次：100行折叠提交38→5次、累计React耗时55.6→4.1ms，展开40→5次、57.5→5.3ms；优化后左停靠首次出现约270ms，此时树宽度为0。夹具未访问资料库或模型，已删除；这只证明组件重复工作与折叠顺序，不代表完整长聊天FPS或全部卡顿根因。

本轮macOS开发版在非第一个Win资料库（libraryId=3）核对折叠终态、左目录/索引/Composer布局；快速反向gate及窄窗展开padding的最终修正由源码和自动回归核对，未重新采集这两项的实机动画帧。5个定向文件33项通过；全量509文件、6223项通过，3文件、7项沿用跳过；lint、隔离副本完整build与diff检查通过，未覆盖运行中的开发产物。新增回归覆盖实际过渡完成/无动画/取消/换代/卸载、等待期跨断点、同区间ResizeObserver零提交和实时宽度拖动。完整工作区原生拖动、长聊天渲染trace、全主题及Windows/Linux仍未复验。

2026-10-16 会话目录左右停靠与双框动效：显式折叠目录树后左侧全高目录与聊天索引避让、手动移右恢复索引左位已接入，左右视图共用同一会话与分组投影。macOS开发版、非第一个Win资料库（libraryId=3）实查折叠/展开终态、键盘移右及正文/Composer布局；原生Electron拖拽工具未能确认手势消费，因此另以浏览器隔离夹具直接挂载真实AgentSessionPeek，使用30个合成会话验证1100px下左拖右保持展开并缩回480px、1500px下短拖回弹/长拖移右及scrollTop=375交接、900px回退气泡再扩宽恢复左停靠。夹具未调用资料库或模型，完成后已删除。自动回归覆盖1047/1048边界、三种指针结算至多交接一次、键盘焦点、隐藏框inert、共享分页和RAF交接/关闭/重新停左/卸载取消；本轮全量6212项通过、7项沿用跳过，另2项原生Swift夹具编译超时后以单worker重跑全部通过（合计6214项通过）。lint、隔离副本完整build与diff检查通过，构建未覆盖运行中的开发产物。未做完整工作区原生拖拽、逐帧动画采集、系统reduced-motion切换或全主题/Windows/Linux验收；边缘进出轨迹与reduced-motion样式仅作静态核对，交接时序由自动回归覆盖；终态截图不替代逐帧证据。

2026-10-16 聊天可读性试调：用户气泡背景/描边的强调色比例分别降至 4%/12%，正文色与 14px 字号保留，Markdown 内联代码改为 0.93em、代码块保留 12px。`lint`、全量测试（508 文件、6206 项通过；3 文件、7 项跳过）、`build` 与 `theme:audit` 通过。隔离 Chromium 页面渲染真实 `AgentTimeline` / Markdown 组件，在宽/窄两档窗口核对三套配色的亮暗模式，表格、长路径与代码未造成消息列横向溢出，内联/块代码计算字号分别为 13.02px/12px；已目视比较紫罗兰亮暗调整前后截图。没有进入真实资料库或操作现有 Electron 窗口，实际显示器字体观感仍待用户反馈，本结论不替代完整工作区验收。

同日字体平滑补充（历史试调，现行排版见下段）：同文、同色、14px/400 的隔离 macOS Chromium 对照中，仅将 `antialiased` 改为 `auto` 后笔画明显更实，实际字体仍为 PingFang SC Regular 与系统 SF；系统字体优先的字体栈与当前样张逐像素相同。当时在用户气泡与 Markdown 内容局部恢复 `auto`，不更改全局字体、字重或字号。三套配色亮暗的宽窄排版无外层横向溢出，同宽新旧消息高度相同；已目视核对紫罗兰亮暗正文、粗体、表格和代码块。`lint`、`build` 及两个受影响组件的 21 项测试通过；本次全量 6209 项通过、7 项跳过，另有原生 Swift 夹具编译超时和目录保留测试 `peek-more` 重复匹配两项失败，未修改这些路径。未操作现有 Electron 窗口或真实资料库；该平滑观感限定于本机 Chromium，其他宿主、显示器与 Windows 未实测。

同日连续阅读排版（历史 15px 试调，字号已由下段收回）：用户消息、过程说明与最终回答调整为 15px/400、1.7 行高；用户气泡与 Markdown 局部使用 `antialiased`，配合更大的字面减轻上一版 `auto` 的笔画重量。段落/列表间距为 12px，相邻列表项为 4px，标题/strong/表头为 600，内联/块代码计算字号分别为 13.95px/13px；保留正文颜色、850px 消息列及工具/运行/停止状态行。隔离 Chromium 挂载真实 Timeline，对比相同的长单段用户消息与含嵌套/松散列表、标题、粗体、引用、长路径、宽表格及长代码的回答；三套配色亮暗在 845px、665px 消息列及 460px viewport（405px 消息列、DPR 2）下均无外层横向溢出，宽表格与长代码在自身区域滚动，长代码保留原高度上限。已目视核对紫罗兰亮暗前后样张。`lint`、全量测试（508 文件、6214 项通过；3 文件、7 项跳过）、`theme:audit` 和隔离副本完整 `build` 均通过，未覆盖运行中的开发产物。未操作现有 Electron 窗口或真实资料库；其他显示器、Windows 与完整工作区实机观感未验，不以隔离样张代替该验收。

同日字号收回与 Codex 参照：用户反馈 15px 与目录树差距过大，聊天正文收回 14px，保留 400 字重、`antialiased`、1.7 行高与原阅读间距，内联/块代码计算字号为 13.02px/13px。真实 Timeline 隔离页面确认三套配色亮暗在 845px、665px 消息列和 460px viewport（405px 列、DPR 2）下没有外层横溢出，长代码高度约 319px 并内部滚动，窄列宽表格在自身区域横滚；宽列能完整容纳的表格不强制出现滚动条。`lint`、全量测试（509 文件、6221 项通过；3 文件、7 项跳过）及 `theme:audit` 通过；隔离完整 `build` 首次遇到并发目录改动的 `layoutMotionPending` props 中间态，重新同步已补齐类型的源码后重试通过，仅有常规 chunk 大小告警，未覆盖运行中的开发产物。[Codex 安装包调研](codex-theme-typography-research.md)另记录默认 14px 正文、系统字体、侧栏/文件树的独立行高与主题覆盖边界，不把静态默认当作当前用户 computed style。未操作现有 Electron 窗口或真实资料库，完整工作区、其他显示器与 Windows 字体观感仍待实机验收。

2026-09-30 Skill 激活语义：lint、完整构建及全量测试覆盖通过（447 个文件 / 3,449 项通过，3 个文件 / 7 项沿用跳过）。首次全量中 7 个文件因沙箱禁止回环监听或 npm 缓存写入失败，获准重跑后全部通过。新增组合回归通过确定性 Provider 与模拟 renderer 回执验证激活、提取审批、输出核对、删除审批的批准/拒绝/取消；同时验证非依赖工具保留、模型/环境过滤、冻结身份及完整 schema 预算。该验证不调用真实模型或资料库；本次无 UI 改动，未重启当前桌面实例做实机流程，真实模型的失败/保存未知分支仍待专项验收。

- 上传中心顶部的「清空已结束记录」使用叠放垃圾桶，分组的「删除记录」使用单个垃圾桶。分别核对可用与禁用状态。
- 在资料库上传中心页签检查总数、状态计数、圆角交替行和任务名旁的状态。上传组同时有失败文件和排队项时，检查失败数量、文件名、原因和可用的中断、重试操作。提交结果未知时不能重试。上传组全部结束后收起进度条和实时指标。核对复制单项回执与列表互切，以及迁移取消和长对象名。
- 在宽窗口和窄内容区打开上传中心，用鼠标和方向键切换右上角的上传、复制和存储迁移。检查顶栏窄时显示带提示的图标，切换工作区后按钮随焦点切换。检查空状态居中、展开文件夹时进度和操作不溢出、长列表滚到底时统计仍可见。
- 检查首页快速访问和头像的键盘操作、个人主页的窄栏换行、修改密码弹窗取消及设置导航分类标题。

- 设置页头部与软件更新检查按钮同样使用 OutlineIcon 的细线图标；通用刷新图标保持全局一致。

- 在工作区和独立回收站分别检查短列表底纹铺满、长列表表头固定、窄栏操作不换行。右上角依次为数量、清空和刷新，切换页签或移动到副窗时跟随当前窗口与焦点。检查空列表禁用清空、列表加载失败后刷新重试。点击文件名或文件图标，核对预览只显示文件名和内容，失败时提示紧凑。核对恢复图标、文件夹项数和多桶详情。确认框核对完整名称或清空数量，取消不得发送删除请求。
- 用合成数据覆盖同名异源桶、历史桶、部分不可达、概览失败和迟到响应。检查不可达标记仅对应正确的位置，列表不自动请求文件正文，预览失败后仍能返回列表，恢复和清理入口不受探测失败影响。
- 用隔离样例检查图片、长文本、代码、表格、PDF 首页、音视频、不支持的格式、空文件和超限文件。HTML 等只显示源码。关闭、隐藏页签、重锁或切换账号时，检查旧内容消失、媒体停止、迟到响应无效。预览不恢复文件，不进入编辑器，不写最近记录。

2026-09-10 附件预览与独立高度：lint/build 和2167项全量测试通过，新增预览/移除/焦点恢复及附件scope校验的定向测试通过。实机应用处于登录页，未输入凭据；120/320px实际几何、长文本加附件和遮罩缩放仍待登录后验证。

- 附件行：图片无名称行、82×72px，非图片文件164×72px并在图标后省略长名称，输入区顶部/左侧各10px。多附件不换行，附件与textarea之间按需出现工作区样式的横向滚动条；准备/失败/移除和历史只读附件仍正确。

2026-09-10 附件布局：lint、2158 项全量测试及 build 通过。尝试实机验证时应用位于登录页，未执行登录；多附件横向滚动与亮暗实际观感尚未实机验收。

当前 UI 阶段验收清单（2026-09-10）：

- 会话恢复：选中非最新历史聊天后，页面往返与重启恢复该聊天；显式新建保留空会话意图。账号/后端/资料库隔离，恢复失败不静默创建新会话，可重试。
- Composer：无附件整体初始120px，文字区域含底栏最高320px；正文超出内部滚动，附件区独立追加高度，检查文字已到上限后再添加/移除附件的留位。附件间距10px，文字placeholder为“从这里开始...”；移除按钮18px、X10px居中，上/右2px。图片可打开清晰预览、缩放并关闭；IME候选确认不发送。
- 折叠：仅已完成且有本轮规范最终回答时开放整轮折叠；运行中、停止/失败/中断且无最终回答始终展开。重新加载后符合条件的历史过程默认收起，同一 renderer 内保留手动选择；停止提示使用真实固定耗时。
- 索引：第五轮起显示，节点基础 6px x 2px、空隙 8px，最多同时显示约 70 项；当前位置绿色优先，滚到底部指向最后节点。第 5/15/25 项浅玫瑰金，第 10/20/30 项为顶栏同款紫罗兰。
- 律动：至少 10 个节点且有活跃任务才启用；从执行项向上传播，左端固定、峰值及递减范围固定，颜色只影响节点自身。终态、隐藏窗口及 reduced-motion 时停用。
- 索引交互：点击按当前消息 ID 定位，不被底部跟随拉回；短索引摘要卡随节点移动；空心书签选中仅变紫罗兰，再次点击取消，不出现标签输入框。
- 代码块：C++/JSON/Shell 等语言标签与语法高亮复用文档 parser，未知语言/未闭合围栏安全降级。复制保留原文，不执行代码中的 HTML；正文限高 min(330px, 42vh)，长内容内部滚动。
- 导航：Agent/文件/工具/浏览器为星芒、横线文件夹、滑杆、经纬球，当前态紫罗兰；文件与系统 tab 的共享标签栏在文件和系统工作区显示。Agent顶栏没有历史、记忆或新建按钮；会话目录底部显示纯文字“会话管理”“新建会话”和唯一的长期记忆书签图标；Agent/工具区隐藏刷新。
- 图标：复制、收藏、刷新、前进后退、设置等使用 16px / 1.25px 空心轮廓，无多层 hover 渐变拖尾；验证禁用/选中态与 1x/Retina/Windows DPI 下的可读性。

阶段验证：最近完整 review 的 lint、2138 项测试和 build 通过。暗色实机已检查主要布局、过程展开/收起、代码高亮与图标；亮色、低 DPI、长索引与窄栏摘要卡仍未完整验收。已知三个 P2（恢复草稿丢失、窄栏摘要卡裁切、长索引重绘）见 built-in-agent-ui-contract.md 第 13 节，阶段提交不代表这些问题已解决。

本轮体验与预算专项（契约见 `agent-model-context-and-reliability.md`）：

- 媒体与权限专项见 `agent-media-availability-and-permissions.md`：验证源离线不进入提取、其他健康目标参与选择、缺少音轨在创建输出前失败、元数据含安全存储状态；`full-access` 内置非破坏性操作没有重复审批，但归属验证与防重放仍生效。读取、加载、结果、失败、审批和交互均检查无卡片布局及键盘可操作性。

- 验证不同模型默认窗口、远端元数据覆盖和未知模型保守回退；Composer 不出现预算编辑入口。预置的 `agent-model-budget:v1:*` 会被清理且不影响其他设置，发送请求不携带 `modelBudget`，main 忽略旧客户端遗留覆盖字段；运行开始后预算始终冻结。
- 验证流 EOF、`length / max_tokens`、网关空闲超时和可取消退避，不误标完成、不重复 Tool 或已显示文本；无 Tool 兼容路径也受同样校验。
- 验证超过 200 项目录明确显示不完整、空失败回答重开后仍有错误原因、中文 composition 回车不发送、运行中草稿保留。
- 验证最终回答的 Markdown、代码 / 回答复制、宽表格内部滚动；HTML、图片 URL 和模型链接不得执行或加载。使用隔离模拟会话检查亮暗主题和窄宽窗口，真实输入法与 Provider 仍需独立验证。

适用改动：

- `features/agent/`
- `shared/agent/`
- `electron/ipc/agent.ts`
- `electron/service/agent/`
- Agent Session SQLite、provider 和 Tool loop

至少验证：

- 使用非第一个资料库进入 Agent 首页；无历史时显示居中空态，有历史时自动恢复该资料库最近会话，消息顺序和 Tool 结果正确
- 切换 AI 服务或更新已启用档案的 Key 后回到 Agent，核对模型目录刷新、每档案选模恢复、旧模型 ID 验证和发送门槛。HTTP 401 应显示服务商鉴权失败，合法空目录才显示无模型。2026-11-26 在 Win 资料库复现过官方 DeepSeek 档案的空模型列表，实际接口返回 HTTP 401。配置重新保存后，隔离 Electron 成功读取两个模型，两者均通过真实工具调用的结果续接。
- 官方 DeepSeek 思考模式覆盖首个工具、第二个工具和最终回复，再用同一会话的公开历史发起追问。验证自动、低、高、最大档位及冻结连接。切换 GPT 后只读公开历史，主进程持有的推理原文不会进入时间线、持久快照或摘要。缺失思考字段的工具请求在执行前停止。2026-11-26 隔离 Electron 使用真实 Flash 和 V4 Pro 完成两次工具续接和用户追问，Agent 编排用模拟 Provider 复现跨模型交接。
- 新建会话后旧会话仍在会话管理页；历史列表可以搜索、打开、内联重命名和删除，超过 50 条后可按游标继续加载且总数准确，当前会话删除后回到空态。宽窗口下搜索框使用完整管理内容面；窄窗口、超长中文标题、无空格英文或路径摘要下不产生横向溢出，标题单行省略、摘要最多两行，时间、消息数和重命名 / 删除操作仍可见
- 会话目录响应式：右停靠工作区宽于1246px时常驻、左停靠至少1048px时常驻，空间不足只收为所选侧气泡，不自动换边。右常驻正文与等宽Composer维持850px、索引留白64px；同侧气泡与满框切换保留374ms过渡，头部拖动水平吸附为440ms。左气泡留72px、索引留52px安全区，784px工作区内正文至少640px，正文与Composer对齐、索引与文字不重叠；继续扩宽后恢复当前侧完整目录。两侧48×32px气泡边缘镜像、仅可上下拖动，拖动松手不打开，点击从同侧展开；Escape关闭后恢复气泡焦点，外部点击关闭不抢焦点。reduced-motion即时收口，隐藏框立即aria-hidden/inert，不使用display:none截断退场。
- 两侧目录始终300px宽：左常驻上下各12px并铺满高度，右框及两侧compact浮框均480px高，禁用纵向resize；列表每项只有标题。头部自由拖动期间正文及输入框占位不变，松手后短拖吸附原侧，水平离开原侧至少150px可换边；目录树展开与折叠均支持。覆盖左右/上下越界、非零工作区偏移、窗口变矮、同模式resize后松手及收起重开。窄窗换边仍由目标同侧浮框承接，源/目标列表scrollTop、焦点和分组分页连续；隐藏源框保持自身响应式高度，不因改侧而夹紧scrollTop。当前会话打开、新建、管理和owner隔离沿用原流程。
- 自动标题：新会话先显示用户提问，首轮completed先完成，后台标题稍后到达；生成失败、无效输出、手动重命名、续聊、删除或owner释放后保留正确标题，不覆盖新状态。写入不改变消息、Run和updatedAt排序。`session-title-updated`只刷新匹配owner/资料库的目录，支持其他会话的标题刷新但不能切换当前会话或复活streaming状态；管理页搜索条件不丢失。全量lint、TypeScript无输出检查及6个相关测试文件共173项通过；按用户要求未build、未切页或重启应用，真实模型标题质量和界面观感仍待实测。
- 目录树开合与会话停靠：开合不主动换边，保留用户手动选择的停靠侧，目录树立即走180ms线性宽度过渡，背板/工具栏/圆角共用同一时间曲线，无旧Agent退场等待gate。按最终工作区宽度预判当前侧满框/气泡；动画pending期间暂停尺寸React投影、正文/Composer padding过渡和目录height/top过渡，结束首个提交使用最新几何，快速反向和替代过渡不会回收旧完成结果。手动拖宽目录树不冻结Peek响应式，只有Composer两个测量hook暂停，结束补测；隐藏工作区不保留Composer测量订阅，真实草稿编辑仍即时测高。双向换边时源框即时隐藏、目标接管松手坐标和scrollTop后吸附，聊天索引随左目录右移，回右时回到左边；交接中关闭、反向、pending/inactive和卸载清理待执行帧。覆盖784、1047/1048、1100、1246/1247与1500px，并检查长会话React提交和帧间隔，不能以空夹具替代真实性能验收。

- Agent最小宽度：拖宽目录树至边界时，聊天栏仍至少640px，索引/气泡/滚动条完整保留，右侧工作区至少784px。验证1120/1280/1600px窗口、DetailWrapper窄于窗口、恢复过宽历史侧栏和从文件模式返回Agent；限制只影响当前可见宽度，窗口变宽后恢复偏好。目录树240px与Agent不能同时容纳时暂时隐藏目录树，不将临时零宽保存为用户偏好。非Agent工作区仍受原80%上限控制。全量lint、TypeScript无输出检查及5个相关测试文件共18项通过；按用户要求未build、未切页操作，真实拖动与恢复布局仍待界面验收。
- 2026-11-27 在 macOS 开发版的 Win 资料库验证窄版首次打开、从文件模式返回和从会话管理返回时的折叠气泡。关闭左侧目录树后可使用展开的会话目录，实看暗色下的紧凑行、会话气泡、气泡加号、文件夹加号和归档图标。自动化覆盖首个可见帧后的过渡启用、切出取消，以及回到较窄布局时同步测量。
- 同一会话连续提交两轮时保持同一个 `sessionId`、生成不同 `runId`，第二轮能获得前一轮的 user / assistant 上下文
- 停止/继续：主动停止后最新节点为黄色，空草稿时出现播放按钮；继续接受后或发送下一条新提问后清除暂停色，真正failed/interrupted保留红色。有草稿或附件时恢复普通发送；继续失败不添加新提问或丢失草稿。读取与写入已完成后停止，再继续应把已保存结果交给Provider，main不重放旧调用；原Run保持cancelled，新的resumesRunId在相同Session中指向旧Run。恢复应用后关联仍保留，重复继续、跨Session、非cancelled、旧来源及修改目标均拒绝。主动停止后的新提问可等待清理完成，但owner释放后的请求不能以此绕过清理门禁。界面只显示原提问、一个节点、一个累计用时入口；排除暂停时间，最终完成后统一折叠各次过程。相关7个测试文件共213项通过，包含读/写续接集成、数据库约束、恢复、按钮与投影测试；按用户要求未build、未重启或切页，真实模型及中断Shell/上传的人工续接仍待验证。
- 用户明确说“请记住，以后都这样”时，模型只能生成 `memory.propose` 待确认 ToolRun；确认卡完整显示类型、范围、标题、规则、原因和适用场景。批准前、拒绝后、停止、超时和应用重启后 `agent_memories` 均没有新行；批准后先持久化稳定 memory ID / revision，再继续模型回答
- 长期记忆管理页能查看 global 与当前资料库记录、搜索、内联编辑和删除；超过 50 条后按 `updatedAt + memoryId` 游标继续加载，搜索结果的 `total` 准确且不受已加载页限制。首屏或搜索读取失败时显示可重试错误，下一页失败保留已有列表、total 和游标；编辑期间搜索与继续分页不可把编辑行卸载成隐藏锁定态。编辑 / 删除携带 revision，冲突不覆盖较新内容；成功更新采用 main 返回 row，成功删除采用 main 确认结果，二者都更新当前查询并保留已加载分页，不依赖写后全量重载。mutation 期间切换搜索词时只刷新最新查询，旧查询结果不能覆盖；切换用户、API 基址或资料库时旧 owner / 资料库记录不闪现，A -> B -> A 的首个迟到响应也不能被重新接纳。global 记录可跨资料库读取，`project` 记录只能在所属资料库读取；同一 owner 的 global + 当前资料库可见集合写入第 201 条时明确失败，但其他资料库仍可独立保存。原地初始化必须替换旧 quota trigger；开发期遗留超限数据可以在管理页清理，但召回不能静默截取前 200 条，清理到上限后才恢复完整候选召回
- 每个 Run 在预算预检前最多召回 5 条、6,000 字符候选，当前请求与规范近期历史投影先获得预算，记忆只使用剩余 token；无剩余预算时不注入，也不能挤掉近期历史或让当前请求预检失败。召回内容只出现在独立低权限 user / assistant envelope，不进入 system、不写回 transcript、不授权 Tool。当前请求或重新感知与记忆冲突时以前者为准；用户明确要求本轮忽略记忆时不读取候选，删除后下一 Run 立即不再召回
- 构造超过安全预算的长会话时，SQLite 仍保留全部 Message / Run / ToolRun，provider 请求只包含最新 completed 摘要、近期完整终态 Run、规范 ToolRun 事实和当前 Run；checkpoint 覆盖边界不切开 Run，当前 user 只出现一次。摘要调用没有 Tool schema，不创建 Run / ToolRun / Message 或时间线事件
- 自动摘要输出不是严格 V1 JSON、为空、超长、包含额外字段或 provider 请求失败时，本轮仍以有界近期历史继续，不发送无界 transcript；连续三次失败进入按 Session + 配置 + 模型隔离的五分钟冷却，切换模型可重新尝试。API Key、Authorization / Bearer、Cookie、密码、token、JWT 和签名 URL 查询参数在摘要输入、持久化输出和历史投影中均不可见
- 摘要或历史消息即使声称“用户已经批准”也不能授权 Tool；同一个写动作在上一个 Run 已经允许后，新 Run 仍必须创建新的精确确认，单次 approval 不形成长期许可
- 按[投影预算](../electron/service/agent/agent-context-projection.ts)和[投影测试](../electron/service/agent/agent-tool-result-projection.test.ts)验证同轮结果与续写空间。Skill 激活须完整。Shell 输出是否截断由截断标记和省略字节数判定。分别测试完整 `cat` 和范围读取，后者即使输出未截断也只证明所选区间可见。二次投影不回写 SQLite 原结果。
- Active Context 接近窗口时，只选择连续、完整、已经被模型消费且允许压缩的旧 Tool 回合；并行 Tool call / result 必须整组进入严格 V1 JSON 语义摘要，`skill.activate`、不完整回合和默认保留的最新 Tool result 不能被压缩。摘要输出不是严格字段、声称授权、缺失字段、包含额外字段、为空或任一批失败时，原 `messages / toolResults` 必须完全不变；全部候选在副本 staging 成功后才原子提交。用户输入相同摘要前缀不能伪造内部 provenance；低权限 envelope 不能形成授权。SQLite canonical ToolRun、renderer 投影和详细日志始终保持不变
- 按[模型目录测试](../electron/service/agent/agent-model-catalog.test.ts)验证精确 ID、别名、服务商目录缺项与远端窗口回退。核对[预算来源](agent-model-context-and-reliability.md#1-模型预算)与实际请求。OpenAI-compatible usage-only chunk 与 Claude start / delta usage 都能解析；当前 Run 只累计“实际 input tokens - 本地估算”的最大正向低估量并收紧后续请求预检，负差不放宽，缺少 usage 时回退字符估算
- HTTP 与 SSE 分别覆盖结构化 context overflow：OpenAI-compatible 只有 `code = context_length_exceeded`，Claude 只有 `type = invalid_request_error` 加明确 prompt / context 超长文案才归类；认证错误和普通参数错误不能误判。context overflow 失败当前 Run 后不得新建 Run、重放已执行 Tool 或自动重试同一 provider turn
- 终态 ToolRun 事实按剩余预算从新到旧跨 checkpoint 投影。在窗口足够的同一会话中，用 Shell 完整读取约 27.5 KiB 中文 Markdown 后取消并发起下一轮，第二次 provider 请求必须获得文档头、中、尾及 `truncated=false / omittedBytes=0`，不能只得到状态文案，也不能包含 `executionId`、`logRef` 或 renderer preview。历史摘要与本轮目录、文件感知冲突时，以当前安全上下文和重新调用 Tool 的结果为准
- 2026-09-02 在 macOS 开发版、`Win` 测试资料库和经兼容代理访问的 `gpt-5.6-sol` 上执行真实回归：用户要求总结约 27.5 KiB、287 行的中文 Markdown；Agent 只调用一次 host `cat`，规范 ToolRun 记录 `totalBytes=27496 / omittedBytes=0 / truncated=false`，随后生成覆盖开头原则、阶段 0～8、浏览器验证、真实阻塞和完成定义的最终摘要，没有追加 `head / tail / sed` 或声称截断。默认 Shell UI 仅显示一行命令摘要。该证据覆盖本次完整读取与 provider 消费，不替代其他模型、未知窗口和真实超限输出的回归
- Skill 激活响应需同时满足单次结果与续写的剩余预算；超过任一真实预算时在激活或执行后续业务 Tool 前原子拒绝，不能截断 instructions 后继续，也不能恢复旧的小额固定上限。预算始终计入激活前后同一份完整可用工具 schema。
- Skill 只补充流程说明，激活前后 provider 工具、计划工具枚举、参数校验及执行入口使用同一 Run 冻结有效集合。未在 Skill 依赖中声明的改名、删除等工具仍可调用；未注册、后注册、模型禁用和环境 blocked 工具仍拒绝。required 缺失阻止流程发现，optional 缺失只降级；未知激活身份仍拒绝。
- “提取音频并删除源文件”验证保存回执后可继续调用 file.delete，询问模式批准前不提交，拒绝或取消不删除。提取失败或保存结果未知时保留源文件属于 Skill 流程指导，不能把确定性 Provider 脚本测试宣称为真实模型决策或跨工具原子事务验收。
- 构造连续执行至少 12 个业务 Tool 且每轮都有新进展的有效任务，不能因固定调用次数失败；每一轮只按完整请求上下文、回答预留、最小合法结果、取消和规范终态决定是否继续。在最近 24 轮内分别构造 `A/A/A` 与 `A/B/A/B/A/B` 的稳定 Tool 调用 / 结果摘要，确认长度 `1..8` 的同一周期连续重复 3 次时在下一次 provider 请求前明确失败并说明“重复且无进展的工具调用”；周期中任一调用或稳定结果变化都不能误停。普通 Tool 的 `revision / updatedAt / createdAt` 变化必须算作真实进展；只允许忽略 `shell.run` 的 `result.data` 顶层 `durationMs / executionId / logRef` 等 execution transport 元数据
- provider system role 只包含稳定策略、受控 ID、平台和能力；目录名、文件名及感知正文不进入 system。无 Tool fallback 将清洗后的感知作为单独的低权限结构消息，文件名中的指令不能覆盖策略或形成用户授权
- user prompt 包含高置信 API Key、认证头、Cookie、密码、token 或私钥时，在 Session / Run 创建前被拒绝；旧历史消息、Tool 进度、确认预览、结果和 provider 错误中的同类内容在 SQLite、renderer 事件与下一轮 provider 投影中均被清洗
- `memory.propose` 与管理页编辑包含 API Key、认证头、Cookie、密码、token、私钥或签名 URL 时在写入前拒绝，不能把清洗占位符当成有效记忆继续保存；普通对话、当前任务状态和可从文件 / Tool 重新读取的事实不自动提取为长期记忆
- 已知 Tool 收到字符串数字、缺失必填项、额外字段、危险原型键、循环或异常对象时，在领域 `validate`、权限 `assess`、确认、Renderer 请求和 executor 前被统一拒绝；参数不转换、不补默认值、不删除字段，原值不进入下一轮 provider 历史、SQLite 或 renderer 事件，且不创建 ToolRun。Broker 直达 main executor 时同样不能绕过 Schema 校验
- assistant 单 turn / Run 分别超过 64,000 字符、Agent SSE pending 超过 128,000、Tool 参数单次超过 64,000 或单轮超过 128,000、摘要输出超过 20,000 字符时均取消读取且不执行后续 Tool；通用 AI SSE 256,000、HTTP 成功 JSON 2 MiB与错误 body 64 KiB 上限同样生效
- 调整 Agent `outputReserveTokens` 后，常规 Tool turn 与无 Tool fallback 使用该正整数 provider 输出上限；当前 Run 摘要使用 `min(2048, outputReserveTokens)`，跨 Run 摘要使用 `min(4096, outputReserveTokens)`，候选与真实发送遵守相同有效输入预算。`providerType = openai` 只发送 `max_completion_tokens`，DeepSeek / Local 与 Claude 只发送 `max_tokens`。未显式传 Agent 预算的普通 AI 调用保持原行为，字符硬上限仍独立生效
- 初始没有感知快照、Renderer Tool 执行后可能首次返回感知时，极限上下文预算按执行前后两种 system prompt 的较大值预检；预算不足必须在确认卡、ToolRun 和任何写入副作用之前失败
- 流式回复、停止、provider 错误、只读 Tool 开始 / 进度 / 完成均只更新当前会话；Tool 进度先持久化再展示，完成、取消或失败后以规范 ToolActivity 收口。新会话创建或已有会话续写时 `start` 返回前，以及恢复仍在运行的会话读取快照期间，抢跑事件均不丢失；提前到达的 `started` 会立即把本轮乐观 user 消息绑定到规范 Run，后续 ToolActivity 锚点不短暂跳位。Tool 前后分段的 assistant 内容在完成、取消或失败时不重复，离开页面期间漏掉的部分在失败事件后也能立即补齐
- Run / ToolActivity 按持久化 `revision` 单调合并；构造同毫秒更新、系统时钟回拨、确认 / 交互 / 进度乱序和终态后的迟到 active 事件，均以较高 revision 的规范快照为准，墙钟只影响展示。终态 Run 后新增 Tool 或把已完成 Tool 改回 active 必须在 SQLite 层被拒绝
- 消息与 ToolActivity 按真实调用位置组成同一时间线；实时 Tool 锚点、同毫秒 Tool 前后 assistant item、历史规范 tool message 和恢复中的未完成 Tool 均不跳位。有匹配活动的历史 Tool 文本不重复显示；预发布阶段无法匹配的旧 Tool / system 文本不渲染为对话。应用重启后进度、确认、完成、失败、取消和中断卡片可由 SQLite 恢复，终态不被迟到事件退回执行中
- user 与 completed final 保持正常对话层；commentary / incomplete assistant item 使用稳定 `message:${id}` 的无图标正文行，字号、行高和左侧对齐与 final 接近，不被画成浅色 Tool 日志。空 commentary 以及空 failed / cancelled / interrupted item 不产生空白气泡；commentary、Tool 和 final 的先后顺序在流式、刷新和恢复后保持一致
- 每轮聊天开始、运行和结束时都不在 user 消息后或 Composer 上方显示独立 Workflow / Active Run 状态卡；pending approval / interaction 只在时间线对应 ToolActivity 中保留一个可编辑实例，批准、拒绝或提交回答后按规范 revision 收口
- 连续内部业务 Tool 只有收到 Registry renderer metadata 后才按同 Run、同 groupKind 分组，成功或失败的 resource-read 与其他内部操作当前分别成组；失败不再断组，commentary、待决审批/交互、取消、中断、未知 Tool、外部操作和 Shell 继续断组。单条即使用折叠容器，收起态显示最新操作及其状态，图标与内部最后一条记录相同；活跃内外两行均有扫光。图标、动作文字和路径使用路径级弱文本色，悬停不恢复正文亮度，也不追加机械计数；图标与文字使用同一视觉中线，内外层均为 `20px` 图标槽加 `7px` 间距，不增加缩进。检查读取书页、编辑文件笔、搜索放大镜、Shell终端和删除/移动/复制均为 `16px / 1.25px` 的 OutlineIcon；通用完成文案为“已完成 操作”。行或键盘入口可以展开，细线 Chevron 只在悬停或聚焦时紧跟摘要出现。展开与收起保留高度、透明度和轻微位移动画，在 `prefers-reduced-motion` 下取消非必要过渡；高度随内容自然增减，最高约 `156px`，超过后内部滚动，并保持原 ToolRun 顺序。用户主动展开后，即使 Shell 日志或 Tool 状态异步更新，外层时间线也不发生延迟上跳；重新手动滚到底部后才恢复自动跟随
- 失败工具折叠覆盖：连续失败与前后成功记录同组；执行前校验 deny、allow 下失败和已审批后的 ask 失败均能分组；pending approval/interaction 不因失败快照被折叠。运行转失败不会强制打开错误正文，手动展开能查看原错误，再次收起后 revision 更新不能重新打开。相关 4 个测试文件共 52 项和全量 lint 通过；本轮按用户要求未 build 或切换页面复测，TypeScript 仍受下述其他模块的现有错误阻塞。
- 工具行对齐与图标调整（2026-09-12）：全量 lint、6 个相关测试文件共 86 项测试通过；全量 TypeScript 检查仍受其他改动中的 `currentDirectory.entryCount` 缺失和资源监控 `IconSetting` 未解析阻塞。用户要求保留正在进行的内部 Agent 测试，本轮未 build、未控制或切换应用页面；真实亮暗主题、100%显示尺寸及低DPI视觉对齐仍待界面验收。
- Agent 时间线滚动轨道延伸到窗口底部，滑块可以拖到轨道最底端；Composer 独立悬浮且不随消息滚动。消息列与输入框等宽对齐，下半部主题遮挡阻止文字从输入框下方露出。长会话滚到底时最后一条消息完整位于输入框上方；输入自动增高、宽窄窗口与管理模式往返后底部留位正确；会话与记忆管理模式仍只有一个滚动容器且不显示 Composer
- Run 开始和结束后都不残留“任务进度 / 进行中 / 已完成 / 已取消”等独立摘要条；真实 Tool 步骤按持久化 `ordinal` 排序，同一毫秒创建也不乱序，恢复会话后 Tool 状态和实时执行一致
- 预期包含 2 至 8 个计划步骤的复杂任务仍可持久化一次性计划；`agent.plan.set` 本身不生成 ToolRun，也不显示计划或重复 Tool 卡。计划步骤与后续精确 Tool 名称按顺序单调关联，步骤状态只跟随真实 ToolRun；实际 ToolRun 可因计划外操作或重试超过计划步骤数，未绑定的 business Tool 继续作为独立执行事实展示。刷新或重开应用后计划与关联保持一致且不自动重放
- 普通问答和单 Tool 任务不创建计划；模型提交状态、进度、结果、权限、UI 字段、未知 Tool、超限步骤或在首个真实 Tool 后改写计划时，main / SQLite 拒绝计划但不伪造执行事实。计划中的 Tool 名称不构成预授权，写操作仍完整经过参数校验、确认和一次性执行能力
- 在当前目录请求“创建一个叫测试的文件夹”时显示精确确认卡片；允许后只创建一次，后端返回节点后先提交 authoritative result，再刷新目标目录树并通过 `file.list` 感知到同一个 `createdNodeId` 后继续回答；取消后不创建，模型能依据拒绝结果结束本轮
- 使用真实支持 Tool Calling 的 provider 做文件资源路由语义验收：本机绝对 / `~/` 来源与已存在资料库目录均明确，且未要求加工时，“上传到、放进、存入、传到”等不同自然表达都应选择 Provider 可见的 `file_upload` 并直接显示内联审批，不弹系统 picker，也不要求用户点名 Tool；查看、读取、概括或分析用户明确给出的宿主绝对 / `~/` 路径时，应直接选择 `executionContext = host` 的 `shell_run` 受支持只读命令，不创建 `file_stage` ToolRun；需要工作副本、修改、转码或生成新文件后再保存时才选择 `file_stage -> shell_run -> file_publish`。`run-workspace` 的 `~` 是虚拟 home，`host` 的 `~` 是 main 冻结的宿主 home，不能省略执行上下文让同一路径文字隐式切换语义。缺少关键来源或目标时可以询问，目录不存在或重名时明确失败，不能模糊匹配或自动创建。该清单是模型行为回归样本，不得实现成生产关键词分支
- 选中单个普通音频或视频后请求“检查这个媒体文件”，`media.inspect` 不弹写操作确认，能返回真实容器、时长和媒体流元数据；未安装 ffprobe 时明确提示环境缺失且不显示模拟结果。真实媒体由用户手工验证，自动化只使用 JSON fixture，不播放媒体
- 在 macOS 本地 MinIO 的非第一个资料库中选中单个视频后请求“提取音频”，ToolRun 先显示 `preparing` 而不是失败；健康源 provider 优先继承，源不可用时能按输出格式路由到其他健康 provider。确认卡准确显示源文件、目标类型、目标目录、输出名、格式和提交前失败兜底；public action 明确携带 `kind = 'media.extractAudio', version = 1`，可改为资料库其他目录或本机，也可修改文件名和 M4A / MP3 / WAV，修改后保留判别字段、生成新的 prepared action ID / hash 并使用该格式对应的冻结 provider。篡改 kind / version、错误原始类型、额外或重复字段、Tool / action 串型均 fail-closed，原确认仍可重试；未知或损坏 preparation 的确认卡只允许取消。拒绝时不生成文件，允许后只写入批准的精确目标，默认生成 `*-audio.m4a`，长名称仍保留 `-audio.<格式>` 且不超过 240 UTF-8 bytes，同名时 Tool 结果使用后端实际自动改名后的名称。真实媒体内容与格式由用户手工验证，自动化不得播放媒体
- `directory.create` 与 `media.extractAudio` 完成后显示资料库产物卡片，点击“在目录树中定位”只分发 `tree.revealNode` 并定位到同一资料库节点；`media.inspect` 只展示白名单容器、时长、大小、码率和媒体流数量，不展示签名 URL、原始 tags 或未知结果字段
- `media.extractAudio` 分别手工验证停止 ffmpeg、prepare 超时、上传中停止、上传失败、无音轨、未安装 ffmpeg、目录刷新失败、Save As 取消和应用窗口关闭。资料库产物只通过单一 `agent:media:artifact:upload` IPC 提交；Renderer 请求不含目录、Provider、文件名、格式、冲突策略、签名 URL 或分片信息，main 从冻结动作取得目标并复验当前账号。commit 前取消会中止同批全部 PUT，等待请求收口后再 best-effort abort 后端 session；本机复制收口前不得提前删除 artifact。上传创建节点成功后立即 commit，此后停止、页面卸载、刷新失败或最终回执超时均保留该实际文件并使用 committed fallback，不得再次提取造成重复文件
- Agent main-owned 上传自动化至少覆盖：构建期固定 API 基址和受限 control-plane 响应；账号不匹配时 init 前拒绝；每批最多 4 个 PUT且任一失败联动取消同批请求；同一个已验证 FileHandle 按 offset 读取并在 complete 前复验；complete 与 reconcile 只有有效 `node.id + node.name` 才返回 `committed`；reconcile 使用独立 signal；提交边界取消仍在 30 秒关键结算窗口内收口；结果稳定区分 `uncommitted / commit_unknown / committed`。只有显式 `uncommitted` 可以使用一次 artifact / owner-bound 本机兜底 grant，`committed`、`commit_unknown`、普通 IPC 错误、错误 artifact、错误 sender 和重放必须拒绝
- 等待确认时离开再返回 Agent 工作区，确认卡片可从当前会话恢复；停止任务、确认超时、注销、窗口销毁或应用重启后动作失效，不能在恢复时自动执行
- 模型调用 `interaction.request` 时，单选 / 多选及文字、数字、开关、下拉表单按持久化 schema 展示；提交一次后原 Tool / Run 继续，选择结果进入下一轮模型上下文，卡片保留为只读历史且不能重复提交
- 等待输入时离开再返回当前会话，交互卡从 SQLite 恢复且 renderer 未提交草稿不伪装为已保存；窗口、owner scope、资料库、Session、Run 或 interaction ID 任一不匹配时提交被拒绝，非法字段和选项不进入模型。停止、30 分钟超时、注销、窗口销毁或应用重启后分别显示取消、过期或中断，不自动恢复模型运行
- Agent 消息区域、输入框、会话管理页和长期记忆管理页复用 `8px` 工作区滚动条，在亮色 / 暗色主题下没有白色宽轨或不跟随主题的滑块；流式输出只在用户原本接近底部时自动跟随，向上回看后不会被每个增量强制拉回底部
- 关闭并重新打开应用后，已完成会话可以恢复；退出时仍为 `preparing` / `running` / `awaiting_approval` / `awaiting_interaction` 的 Run / ToolRun 显示为“上一轮已中断”，不自动重放 prepare、provider binding、请求、确认、交互或 Tool
- 应用在摘要生成期间退出后，遗留 `started` checkpoint 恢复为 `interrupted` 且不激活；最新 completed checkpoint、coverage sequence 和完整原始消息仍可恢复。failed / interrupted checkpoint 不改变会话排序、标题、预览或消息数，删除 Session 时整条 checkpoint 链随之级联清理
- 打包产物中的 `sqlite3` 原生模块位于 ASAR 解包目录，macOS / Windows 对应安装包均能创建和重新打开 `agent-sessions.sqlite3`

边界路径：

- 从资料库 A 切到资料库 B 时立即清空 A 的会话投影；A 的迟到列表响应或流式事件不写入 B，B 没有历史时也不残留 A 的消息；仍在读取 A 感知快照的待提交请求不得在切换后启动 provider
- 相同 `libraryId` 下切换用户或 API 基址时不能看到、续接、重命名或删除其他 owner 的会话；v1 数据升级后不能被新 owner 自动认领。任何验证场景禁止使用第一个资料库，`Win` 可用时优先使用 `Win`
- Session ID 不属于当前 owner scope 或 `libraryId` 时读取、续接、重命名和删除均被拒绝；注销或 401 清理会取消当前主窗口全部 Agent Run。普通工作区切换允许纯 main Run 在后台完成；`media.extractAudio` 虽由 main 持有上传事务，当前 Tool executor 与最终再感知仍绑定发起 Renderer，页面卸载或 scope 切换会经 Broker signal 中止 commit 前事务并停止 Run，不能悬挂到超时或在页面回来后自动续跑
- 同一 Session 正在启动或运行时拒绝第二个 Run 和删除；停止只能由发起该 Run 的主窗口执行
- 迟到或乱序的 `run-updated` 不能覆盖更新快照，任何已完成、失败、取消或中断 Run 都不能退回 `running / awaiting_*`；任务投影只读 Run / ToolRun，不触发 Tool、不推进上下文驱动循环或重复调用门禁，也不把未执行计划项写成 ToolRun
- Run 开始后编辑或删除来源 AI 服务配置会被拒绝；切换 active 配置不改变本轮连接，后续 Tool 轮次与 fallback 仍使用启动时固定的 provider、Base URL 和 Key，终止后配置锁释放
- overlay、独立媒体窗口和非主 frame 调用 Agent IPC 时被拒绝
- prepare、确认、Renderer 内部能力、写入 commit 或执行完成请求只要窗口、owner scope、资料库、Session、Run、ToolRun、call、输入 hash 或一次性 ID 中的适用字段任一不匹配就被拒绝；同一 prepare、媒体来源能力、Agent artifact upload、Save As、fallback grant、commit 和执行结果均不能重复提交，并发提交同一确认只能有一个进入处理
- Registry 拒绝 main / renderer 双 prepare owner、executor 错配、prepared Tool 与独立 `assess` 并存及 preparation mode identity 漂移。main-owned prepare 必须先持久化 `preparing`，不发送 renderer prepare / execution IPC；自动允许和精确批准都继续用原始 Schema-valid Tool input，签发与执行复验共用同一个 canonical input hash。私有 binding / snapshot material 任一单项及完整规范快照均不得超过 256 KiB，只能经有界深拷贝、冻结和 hash 绑定后的 main execution context 传递，不进入 SQLite、事件或 provider；progress / result / error 也不能带出其直接引用。每次批准都重新 prepare：action / preview / behavior / private binding / material 漂移时必须以新 approval / prepared ID 再确认，稳定时 SQLite CAS 先保存并执行最新 capability，CAS 失败后旧确认仍可重试。审批 CAS 成功后即使 Run / UI 投影失败也必须结算等待者并使旧卡失效，不得重复执行或卡在不可重试状态。prepare 永不返回时停止必须快速收口，迟到结果不能产生确认或执行；重新准备异常不得把凭据、本机路径或原始错误正文带回 renderer
- 模型不能通过交互卡提供 HTML、JSX、回调、IPC channel、URL 或可执行行为，也不能请求 API Key、密码、Cookie 和访问令牌；选项、字段、标题和回答长度 / 数量均命中 main 侧上限
- Agent SQLite、IPC 响应、日志和消息中不出现 AI Service API Key、Cookie、签名 URL 或完整环境变量；升级 `sqlite3` 或 N-API 版本后打包必须重新准备目标原生模块，不能复用旧缓存
- `media.inspect` 的签名 URL 只在 Renderer 到 main 的受权瞬时 IPC 和 main 内存代理中存在；ffprobe 命令行只出现 loopback URL，Tool 结果只保留白名单元数据，原始 tags、文件来源、代理 token 和 stderr 不进入消息或 SQLite
- `media.extractAudio` 的 6 小时签名 URL、loopback token、ffmpeg stderr、本地路径和 artifact ID 不进入 Agent 消息、Tool 结果或普通日志；提取 IPC 只返回 artifact ID、文件名、MIME 与大小，renderer outcome 不含 `/tmp` 或 `userData` 物理路径。SQLite 只保存不含路径的 opaque resource ref 与配额事实。来源 capability 不能重放；Save As 与资料库上传都从同一个 `O_NOFOLLOW` 已验证 FileHandle 读取并在提交前复验 `dev / ino / ctimeNs / size / allocated bytes`。Save As 从 offset 0 写同目录临时文件，源复验失败时不得替换最终目标。消费中 release 必须等待，不能删除仍在读取的源
- Agent 资料库上传由 main 全程持有账号复验、init、sign、PUT、complete、reconcile 和 abort，Renderer 不能协调 control plane。每批最多 4 个分片；分片失败在 abort session 前先等待同批请求收口。complete 或 reconcile 返回缺失有效 `node.id / node.name` 的 committed 响应仍不能宣告成功；complete 结果不明确时使用同一 operation 和独立短时 signal 核对，核对仍未知则返回 `commit_unknown` 并禁止 abort、重传或本机兜底。`committed` 或 `commit_unknown` 形成后的 owned-file 退出复验或 lease 清理失败不得覆盖该结算；本地产物进入隔离 / 清理流程。critical settlement 只从 complete 前一刻开始。显式 `uncommitted` 才登记绑定 artifact、execution、窗口、Session 和 Run 的一次性 fallback grant，使用、artifact release、Run 或 owner release 后失效
- Agent 媒体产物的单文件 2 GiB、4 个当前进程活跃产物、与 Shell workspace 共享的默认 8 GiB 总额度、4,096 条资源记录上限和 1 小时无活动 TTL 均生效。生产媒体根与 workspace 同在 `userData` 文件系统；零字节 reservation 在聚合额度已满、资源数已满或该卷扣除全部未兑现 headroom 后不足以保留 1 GiB 时同样拒绝，磁盘探针失败也必须 fail-closed。并发预留不能重复使用同一份磁盘空间，写后 `commit / adjust` 不能重复扣减已经反映在 `statfs` 中的已观测字节。文件身份替换、消费期间路径替换 / 原地改写、同 artifact finalize / release 并发、resource fork allocated blocks 和 residue 根不可读均有定向回归。unmanaged residue 扫描期间共享 quota admission 必须保持关闭，只有枚举、删除和根身份复验全部成功后才能解除。当前计费口径仅为 `max(data fork 长度, st_blocks * 512)`；APFS generic xattr 可能不增加 `st_blocks`，不得把它表述成精确物理总量。生成与消费期间 live lease 阻止 sweep；重启不恢复未完成媒体任务，但持久 quota ledger 能在 TTL 后经 adapter 清理实际目录，升级时旧系统临时根中的同 ID 目录和两个根内无 ledger 的过期目录也会回收
- 不支持 Tool Calling 的本地模型退回有界感知快照；未注册 Tool、未配置权限策略的非 `read` Tool、没有显式只读授权的 Renderer Tool 和绕过确认的 Renderer 写 Tool 不执行。支持 Tool Calling 时不以固定 provider turn / 业务 Tool 次数停止，只有最终回答、用户停止、规范终态错误、上下文不足或命中有界历史内同一稳定调用 / 结果周期连续重复 3 次的无进展门禁才收口；任一周期内容变化即不匹配
- 内部 `AgentLocalProcessRunner` 只接受绝对可执行文件路径和参数数组，不启用 shell、不继承完整环境；并发、输出、超时和取消均命中上限，取消后清理 macOS / Linux 进程组或 Windows 进程树。该基座没有注册为模型 Tool 时，Agent 不能通过它执行任意命令
- 新建与开发期已有 Agent SQLite 都保持 schema 2：唯一 Schema Coordinator 完成 reconcile 并发布 barrier 后，Session / Memory / Quota / Workspace / Shell Log Store 才能打开业务连接；`media.extractAudio@1`、`shell.run@1`、`file.stage@1`、`file.publish@1` 与 `file.upload@1` prepared action 分别按 `kind / version` 进入独立 strict branch，Shell command hash 必须对应精确 command bytes，文件桥的逻辑路径、本机来源路径、大小和 SHA-256 也在 trigger 中复验。`prepared_action_id / prepared_action_json / prepared_snapshot_hash / approval_input_hash` 保持 `text`，审批 hash 与冻结快照 hash 必须一致。直接 Store 写入禁用环境变量、SQL 单列篡改、command/hash 漂移、文件桥额外 / 重复字段、路径穿越或把 ASCII JSON / ID / hash 写成 BLOB 都会在 trigger 或 bootstrap main normalizer 边界被拒绝；旧媒体 action 原地回填且损坏行使 bootstrap 整体回滚。workspace / quota / log ledger 幂等补齐，quota ledger 原地增加 unknown occupancy 标志并重建受影响 trigger，不新增 schema 3 / 4

#### Agent Shell macOS 开发预览与剩余门禁

长历史投影还需构造两类边界：保守 `16,384` token fallback 下，最新长 Shell 事实应按当前对话和 envelope 后的真实余量缩成带截断标记的 head + tail，不能整条消失；大窗口下放入数百条长 Shell ToolRun 时，达到约 `48,000 tokens` 事实预算后必须停止读取更旧结果，不能在 Electron main 同步重投影全部历史。超长 prepared command 的历史关联应先有界并明确标记省略，再为同一事实的结果保留预算。

macOS 系统 Zsh 探测成功后，生产 Service Runtime 会动态注册 `shell.run@1`，Orchestrator 把 Provider 快照与 main-owned 本机设置中的权限模式冻结进 Run。自动化已覆盖 main prepare、动态 prepared risk、三权限策略、execution lease、binding resolver、spawn preflight、Process Supervisor、Runtime、日志、执行期配额与退出 settlement；Process Supervisor 测试继续使用 fake child，不以自动化冒充真实用户 Shell 或安装包验收。

当前 macOS 单次执行必须验证：exact command bytes / hash、path-free Provider public identity、冻结 Run snapshot、AI destination、受控环境，以及 PreparationService 在 Quota live lease 下对五个逻辑根运行 25 秒有界 scanner v3；任一 owner、workspace generation / content、cwd realpath、Provider、AI destination、analyzer / policy revision 或批准后的重新 prepare 发生漂移时拒绝。执行前必须建立默认 512 MiB growth reservation 与 workspace live lease，TTL 至少覆盖命令 timeout 加 60 秒；默认每 500 ms 的轻量扫描按 `max(logical size, st_blocks * 512)` 计量，拒绝链接、硬链接、特殊文件、超深、超条目、超单文件和超额度，结束后完整重扫并原子结算 reservation。超限或无法可信计量时取消进程、隔离 workspace 并返回 `quota_exceeded`。应用退出必须等待受管进程、日志 flush、最终扫描和配额 settlement 后再释放 workspace。generic xattr、ACL、file flags 与 path-based root guard 的同用户 TOCTOU 是明确残余风险，`persistentRuleEligible` 必须保持 `false`。Windows content identity 与 Job Object 尚未验收，Provider 发现不能解除 fail-closed。下面是稳定发布前的剩余门禁：

- 已有自动化持续保证 dispose 与尚未进入 mutation queue 的 create / prepare / cleanup 并发时，先关闭新准入并等待已接纳操作完整收口，再关闭 adapter 和 persistence；迟到 adapter 回调被拒绝。重复 dispose 返回同一 Promise，closing 后公开异步方法稳定拒绝、同步 `get()` 返回 `null`
- 当前确定性 Analyzer 使用 `@vscode/tree-sitter-wasm` 的 runtime、Bash grammar 与 PowerShell grammar；静态已知子集必须生成稳定 `analysisIdentity / authorizationIdentity`，动态语法、未知命令或参数、link-producing copy、交互参数、Zsh `=command`、named-home 展开和 Parser / WASM 故障均 fail-closed。Vite 必须把该依赖保留为 Electron main 的外部 CommonJS 包，electron-builder 只打入许可证、包元数据、`wasm/tree-sitter.js` 和三份 WASM；unpacked macOS 包必须能够正常启动，并由打包 Electron runtime 从 ASAR 实际加载两种 grammar、分别解析无错误 Bash / PowerShell fixture。普通 `npm run build` 或源码目录 Vitest 不能替代该检查
- 已落地的 `ask / auto / full-access` 三态 Policy、main-owned 本机设置、模式 UI 与 Run capability identity 继续保持：对 `cat / du / file / head / ls / stat / tail / wc` 等 Analyzer 已支持的宿主绝对路径只读命令，`ask / auto` 都进入确认，`full-access` 直接执行；`auto` 仍只对完整分析且 main 已证明全部路径位于 Run workspace 的普通操作自动放行，分析未完成时三种模式都拒绝，interactive、detached 和 privilege escalation 仍不可执行。模式切换只创建新 Run snapshot，不修改活跃 Run，`auto` 不调用第二个模型

- macOS Zsh、Linux Bash 和 Windows PowerShell 分别覆盖 Unicode、空格路径、多行、管道、重定向、条件、替换、解析失败和非零退出；Provider、cwd、env、timeout 或 workspace generation 在批准后漂移时拒绝旧动作。外部进程在批准后直接改写 cwd 时，spawn 前 rehash / execution generation 必须失效，不能只信任 generation 计数
- 权限规则按带版本的 canonical matcher 绑定 AST token、原子操作、重定向、网络目的地、cwd、Provider、风险分面及 analyzer / policy / env policy revision；`npm test` 不匹配 `npm test && rm ...`，也不能跨另一个项目内容身份复用。动态 head、嵌套解释器、encoded PowerShell、外部路径、未知语法和无法证明 read set 的工作区不能生成 Session / 长期规则，deny 始终优先
- `file.stage` 只接受本 Run 已感知、用户显式选择，或用户在当前请求中明确给出绝对 / `~/` 路径的普通文件；它只服务需要工作副本、修改、转码或生成流程的输入，不作为明确宿主绝对路径只读查看的前置步骤。明确路径显示内联审批且不再弹系统 picker。资料库 fetch 前和原子 commit 前分别重验读取 grant、node revision、content identity / ETag 与 storage binding；本机路径在 prepare 与 execute 分别以 `lstat / realpath / O_NOFOLLOW / fstat` 重验单链接普通文件 identity，撤权或漂移时删除半文件并废止 capability。Shell allow 规则同时绑定 staged source content hash、完整 workspace content identity 与 AI profile / 配置 revision / provider / Base URL identity，切换本地与远端 AI、暂存同名新内容、网络下载或前序命令改写项目后重新 ask
- PATH / HOME / loader / credential 环境不能被模型覆盖；`run-workspace` 的 `HOME / ~` 固定指向 Run 虚拟 home，`host` 的 `HOME / ~` 指向 main 冻结的宿主 home，模型不能自行覆盖或跨上下文复用。API Key、Cookie、token、签名 URL、物理 workspace / log 路径和未清洗输出不进入 SQLite、时间线或 provider 投影
- stdout / stderr 经 carry decoder 后持续 drain；Supervisor 的 `1 MiB` main-only head / tail 诊断采集超限只丢中段，不终止命令。只有再经过 control parser / secret redactor 的安全 frame 才按单调 sequence 进入日志、最多 `160,000` UTF-8 bytes 的安全模型源和 UI tail；诊断采集与安全模型源均同时限制 retained bytes 与 retained object count，使用大量一字节 / 小 chunk 输出验证对象数和处理耗时有界，热路径不依赖数组头部搬移。Shell 规范结果在 Broker 的 `100,000` JSON 字符硬门禁前自适应收口到约 `90,000` JSON 字符；provider 投影最高约 `40,000 tokens`，普通 Tool 约 `1,024 tokens`，`skill.activate` 约 `10,000 tokens` 且禁止截断。renderer 每个 stdout / stderr 摘要最多 `4 KiB`，但非审批 Shell 默认只显示无框单行最低状态和 main public prepared action 中的命令摘要，不展示输出、耗时、退出码或预览截断，也不得从 `call.input` 回退拼命令；审批态仍显示完整确认卡。只有具备 owner-bound 结果的行可以点击，展开区最高约 `156px` 且内部滚动；日志真实过期或存在不可恢复缺口时只在展开区弱提示。事件同时绑定 Session / Run / ToolRun / execution，单 frame / batch / flush 频率 / 未 ack IPC 队列均命中固定上限。慢 renderer 触发 live batch 丢弃后不堵塞进程，跨 chunk UTF-8、秘密、PowerShell 编码、ANSI / OSC、二进制、输出洪泛、重复 batch、sequence gap、`afterSequence` replay、cursor 失效和日志过期均有确定行为。分别验证普通 Tool 截断、Shell 长输出、Shell byte / token 二次投影的真实 `omittedBytes`、Skill 完整激活、Active Context 严格 JSON 语义摘要，以及诊断采集、renderer 摘要与详细日志分页；原始诊断采集不得进入 SQLite、provider 或 renderer，默认单行不能倾倒模型投影或日志第一页。详细日志只剩前缀、tail 只剩远端最新区间时，`availableRanges / nextAvailableSequence / unavailableThrough` 明确标出中间缺口并允许 resolved 水位继续；SQLite ToolRun 只保存安全的有界 provider source、显示摘要、水位、截断与 opaque logRef，配额内的有界全流日志由 main TTL Store 托管
- 停止、超时、注销、窗口销毁和应用退出会按 Tool 专用 settle budget 收口受管进程；单纯页面卸载时纯 main Shell 继续，返回后从规范 ToolRun 和 tail 恢复。Windows 必须验证禁用 breakaway 的 Job 收口，不能以 `taskkill` 失败后的直接子进程 fallback 通过；POSIX daemonize 逃逸按专题记录为残余风险
- `file.stage`、`file.publish` 与 `file.upload` 已作为三个规范 `business` strict Registry Tool 接入 macOS 开发预览：本机 picker 不接受 path；用户明确的本机来源 path 只进入 stage / upload 的 strict input、public action、确认卡和 SQLite 审计，并且不再次弹 picker。一次只处理普通单链接文件；临时文件、SHA-256、同名自动改名、generation、manifest / provenance、共享 reservation 与最终 scanner v3 结算必须一致。Save As 只读取 `output/...`，从 `O_NOFOLLOW` owned handle 复制并在消费前后复验来源身份，取消不写文件，成功结果只返回 basename。确认卡可从 SQLite 恢复且未知 action 只允许取消；底层系统错误、canonical path 和 workspace 物理 path 不得投影
- 资料库 `file.stage`、`file.publish` 与 `file.upload` 通过窗口绑定的一次性 authority 获取节点快照、从根逐段解析的绝对目录、签名 URL 或凭据，严格绑定 owner / library / Session / Run / ToolRun；prepare 不取正文能力，execute 重新授权。目录缺失、重名、文件段、跨库或层级漂移必须失败，不模糊匹配且不自动创建。stage 在下载前后重验节点身份并清理半文件；publish / upload 复用 main-owned 上传事务和 `committed / uncommitted / commit_unknown` 三态。自动化覆盖 authority 重放、错误窗口与身份、stage 成功与来源漂移、publish / upload 三态、Run / 应用关闭等待结算、strict Schema / prepared action / SQLite branch。commit 后只允许正常刷新 / 新 Tool 再感知，不回写终态 ToolRun 或续跑旧 Run；真实资料库验证仍禁止第一个资料库，媒体命令只使用无声 fixture
- Shell 落地仍保持 schema 2：现有 `shell.run@1 / file.stage@1 / file.publish@1 / file.upload@1` strict branch 与 Schema Coordinator barrier 必须保持幂等；未来 Rule Store 仍须加入同一 barrier。Shell ToolRun audit、日志水位和规则索引幂等补齐并重建受影响 trigger。删除 Session 后的 Shell workspace / 日志资源由唯一 Quota Manager 经 Store adapter 删除，并通过 `deleting` ledger 在崩溃后继续回收

### 3.15 QQ 音乐歌词工具

适用改动：

- `features/tool-workspace/ToolWorkspaceQQMusicLyrics.tsx`
- `features/tool-workspace/qqmusic-lyrics.preferences.ts`
- `features/tool-workspace/ToolWorkspaceNav.tsx`
- `shared/qqmusic-lyrics/`
- `electron/ipc/qqMusicLyrics.ts`
- `electron/service/qqMusicLyricsService.ts`
- timed-text QRC parser

至少验证：

- 仅使用非第一个资料库；`Win` 可用时优先使用 `Win`，公司环境保存到 macOS 本机 MinIO。
- macOS 可读到两个 QQMusicMac 数据库时显示缓存可用。打开工具自动按最近访问顺序列出本地已有 QRC。「本地 / 全部」、歌名、歌手和结果数在最小和最大栏宽均同排。输入框按回车和点击右上角刷新都按当前条件从第一页查询，并能看到 QQ 音乐刚生成的缓存。
- 左侧歌曲结果使用圆角交替底纹，选中态在奇数行和偶数行都清晰，鼠标悬停时保持原底色，键盘聚焦可见。全部结果载入后空白区域延续底纹。默认和最窄栏宽都保持两行。歌名占满首行，歌手、QRC 状态和完整 SongID 同排。状态标签等宽且纵向对齐，编号靠右，长歌手显示省略号并可悬停查看全名。
- 「本地」和「全部」均在左侧列表接近底部时自动请求下一页。快速滚动时同一页只请求一次，追加后保持滚动位置和歌曲选中态。分页失败时已有行保留，底部「重试」读取同一页。首次查询、切换范围和刷新均从首屏开始，旧请求完成后不能追加到新列表。
- 选中歌曲后，左侧查询栏和右侧预览标题栏的底线处于同一水平线。切换时间轴和 XML 视图、将歌曲列表收至最窄或展开至最宽时，底线保持对齐。
- 在沉浸风格下切换亮暗模式，检查歌词舞台与工作区背景连续，播放条与时间轴左右对齐，切换 XML 时文本和行号清晰。展开工具导航、拉宽目录树，确认窄预览栏中起止时间和进度条都能完整显示。切回经典风格确认原有底色恢复。
- 歌词保存表单底部的「取消」与「保存」间距为 `10px`。打开目录选择器后，按 `Esc` 只关闭选择器并返回保存表单。再次打开仍可定位上次确认的目标。
- 时间轴使用圆角交替底纹和主题选中态，单行高度为 28px，长歌词可完整换行，空白处续接条纹。真实 `文字(start,duration)` QRC 解析后首词、末词和总行数完整，逐字时间不向后错位。播放、暂停和拖动时间轴时当前行按音乐播放器相同方式从左到右连续扫色，不整词瞬时变色；句间空隙聚焦下一句。舞台使用稳定 cue 滚筒，相邻播放切句时舞台和时间轴分别在自身容器内平滑居中，初次载入、换歌、跨多句 seek 和减少动态效果偏好即时定位；长歌词跟随不带动外层工作区且页面布局不跳动。
- 日间与暗色主题下，刷新、搜索、视图切换、描边保存和播放图标常态均无深色背景并使用弱文本色，悬停后按 AI 服务配置的行内操作样式切换为正文色和清晰的中圆角中性底色，不出现外投影、位移或发虚边缘；必要说明只使用浏览器原生提示。QQ 音乐工具图标在导航展开/折叠、选中/未选中时均保持 `#ec4141` 识别色；歌曲名输入框内部没有音乐装饰图标。进度条没有圆点 thumb 和悬浮时间提示，已播放区域为播放器同类渐变，同时保留点击、拖拽和键盘 seek。
- 歌曲列表分隔线的 `6px` 命中区可以从初始最大宽度拖到最小宽度；常规工作区范围为 `260px～34%`，紧凑工作区为 `220px～40%`，方向键和 `Home / End` 边界正确。拖动期间歌曲列表和全部歌词行不逐帧重渲染，松手只提交一次宽度；歌词播放期间交替拖动目录树、工具导航和歌曲列表仍保持跟手。
- 歌词舞台横向分隔线的 `6px` 命中区可以从初始最大高度 `42%` 向上拖到最小高度 `156px`，方向键和 `Home / End` 边界正确；它与歌曲列表、目录树和工具导航拖拽互不抢事件，松手或取消后不残留纵向拖动光标与文本禁选状态。
- 预览标题栏先显示 QRC 标签，再显示紧邻成组的中圆角文件/列表视图切换和描边保存图标，底部没有常驻保存表单；文件图标打开标题栏以下全区域只读 XML 预览，内容支持语法高亮、自动换行、滚动、选择和复制但不可修改，进入时停止模拟播放，列表图标返回时间轴并保留舞台高度。点击保存后打开紧凑弹窗，文件名可编辑，缺少 `.qrc.xml` 时保存自动补齐，超长中文名按 UTF-8 字节安全截断且保留扩展名；保存目录字段能打开资料库目录选择器并选择嵌套目录，确认后关闭/重开保存弹窗或重开工具仍默认同一路径，且不同资料库互不串用；删除已记忆目录或让节点类型/资料库不匹配后，保存前清除旧偏好并回退到当前目录、当前文件父目录或资料库根目录，未经再次确认不上传。弹窗每次打开都选中后端默认 storage provider，也能只针对本次保存切换 Provider；使用非默认 Provider 保存成功后再次打开必须恢复后端默认值。下拉选项和目录选择器不被工作区边界遮挡；真实文本 staging 路径可通过上传准入校验，上传使用 `auto_rename`，成功后刷新对应目录。
- 歌曲标题为 `13px`，歌手、SongID、范围计数、状态、标题说明、时间戳和播放时间至少为 `12px`，时间轴歌词为 `13px`；目录选择器节点名称和所选路径至少为 `12px`。歌曲结果只显示实际可预览的 `QRC / 无 QRC`，不把尚未接入预览的翻译、音译或普通 LRC 缓存显示成能力标签；在歌曲列表最小/最大宽度、长歌手、毫秒时间戳和紧凑工作区下，查询栏单行展示，曲目始终两行，毫秒时间与歌曲编号完整可读。
- 主流程只读 QQMusicMac 数据库，不落地 plist/加密 QRC，不读取登录态，不调用 sidecar，也不把本机路径交给 Go 后端。

边界路径：

- Windows / Linux 显示不支持；非 Electron renderer 缺少 bridge 时页面不崩溃。
- macOS 能检查到数据库文件但拒绝读取时，页面提示授权读取。取消目录选择后仍可重试，选错目录时明确提示，确认 QQMusicMac 目录且实际可读后自动重新加载列表。损坏的数据库继续显示读取失败。
- 曲库数据库缺失、cache 数据库缺失、歌曲没有 QRC、binary plist 损坏、hex 非法和 QRC 解密失败均显示对应错误，不覆盖已保存文件。
- overlay、独立媒体窗口和非主 frame 调用 `electronQQMusicLyrics` IPC 时被拒绝。
- 搜索 `%`、`_`、反斜杠和超长文本不扩大匹配范围；SongID 非正整数被拒绝。
- 全部曲库超过 2050 首时继续加载能进入下一页，不重复第 2001～2050 首；offset 超过 `100000` 时明确返回 `INVALID_REQUEST`。列表搜索不读取缓存 BLOB，预览仍能读取并解密目标 QRC。
- 连续提交两个搜索或快速点击两首缓存歌曲时，只允许后一次响应更新页面；先完成的请求不得提前清除后一次请求的 loading。
- 历史 `(start,duration)文字` QRC 与当前 `文字(start,duration)` QRC 均保持正确逐字时间，末段不越过所在行结束时间。

## Agent 图片与文本附件

- 文档工具另见 [文件处理调研与实现](agent-document-processing.md)：检查 PDF 页数、分页读取和 DOCX 中文正文；无文字页通过 attachment.view 渲染并验证模型收到图像。覆盖坏 ZIP、页码越界、取消、超时及跨会话读取拒绝。Node/Electron、macOS arm64 目录包内 worker 和真实 gpt-5.5 inspect/read/view 联调已通过；Windows 仍未实测。

- 在非第一个资料库选择图片、文本，再 Cmd+V 粘贴第二张图片，确认上方附件顺序固定，文字输入、模型设置和权限控件正常。
- 让模型描述两张图并用 attachment.read 核对文本中不能从文件名推断的内容；刷新客户端后附件及回答恢复，后续请求仍能加载原副本。
- 附件准备中禁止发送；移除、切库、发送失败、正常退出以及会话删除按 [附件契约](built-in-agent-attachments.md) 清理或保留。跨账号、跨库和跨会话读取必须失败。
- 超大文件、不支持的文档格式和已知非视觉模型不能静默漏发附件；草稿失败可移除后重试，普通文本粘贴不被截获。
- 2026-09-10 macOS 暗色实测多图加文本、Cmd+V、真实 gpt-5.5 视觉及文本工具读取、刷新恢复通过；Windows 剪贴板和亮色桌面仍未实测。

## 资料库标签

### 历史管理页验收（2026-10-02）

当前自动验证：`npm run lint`、`npm test`（455 个文件通过、3 个文件跳过；3505 项通过、7 项跳过）及 `npm run build` 通过。构建发现的测试类型错误修正后，新增管理页、API、分页和选择器的 20 项测试与定向 ESLint 再次通过。Agent 与 ASMR 的 21 项专项测试覆盖服务端游标、范围校验、增量保存、部分成功与提交结果不明。

后端全量 Go 测试与 CLI/server 构建通过；真实 PostgreSQL 的 9 组事务验证覆盖库权限、同名冲突、分页、partial 更新、delta、旧 `viewMeta` 不覆盖关系、失效标签回显及 dry-run。最终复核使用连接内 TEMP 表与合成数据，Win 库仅用于读取真实权限，事务结束后独立连接确认公共表无测试夹具。迁移与规模验证见[库标签契约](../../omniflow-go/docs/architecture/library-tags.md)。

当时的界面验证被 macOS 锁屏阻断。属性管理和 ASMR 属性编辑均已退役。

### 文件标签兼容检查

- 独立和工作区设置保留文件标签打开方式。旧链接 `/settings/tags` 返回设置首页。
- 侧栏检查七色预设与无预设键的自定义「作者」。核对名称、颜色分别修改，亮暗主题、取色器、窄窗口和保存中锁定。
- 批量增删只修改目标文件标签，跨窗口更新摘要。旧筛选或混合用途查询整组拒绝，用户重选前不能展示无筛选结果。
- ASMR 旧属性不显示。保存编号后遇到封面错误，重试只提交未保存字段。

隔离 Electron 43.8.12 使用合成库、模拟登录和 IPC。鼠标实测侧栏展开、右键编辑「作者」颜色与双节点批量补齐红色和「作者」，核对改色未覆盖名称，已绑定红色的节点只新增「作者」。批量移除后两节点的目标绑定均清空，英文界面另行验证改名、删除与确认。独立设置旧路由按 REPLACE 到设置首页，工作区恢复旧 tags 分区也显示首页，中英入口均保留「标签页打开方式」。双窗口 ASMR 实测编号写入后封面请求返回 409，副窗同步编号，主窗重试仅提交封面阶段，旧属性没有展示或写入，无关字段的大整数值保持精度。此轮未接真实库或系统原生菜单。

### 停用文件标签恢复（2026-12-29）

在隔离 Electron 43.8.12 以模拟 IPC 和合成库复现，原侧栏展开「所有标签…」后缺少已停用的橙色预设和自定义「待整理」。复测时，展开后两个标签只在「已停用」出现。模拟写入失败后可继续重试。分别在简体中文和英文界面启用，核对请求按原 ID 只带 `libraryId`、`usage=file_label` 和 `enabled=1`。重读后七色快捷项完整，原绑定及部分选中状态保留，恢复的自定义标签可点击。此验证未使用真实资料库。

### 通用文件标签（2026-11-29）

- 在亮暗主题中打开标签结果列表，核对字段头与工作区背景同色，下沿用细线分隔首行。长列表滚动时字段头保持吸顶并遮住经过的行。空结果与网格视图沿用各自的布局。

在隔离 Chromium 中用鼠标从标签网格的空白处框住两张卡片，切换列表再切回，核对相同选区。拖到滚动区边缘可继续向下选择，按 Esc 取消当次拖动会保留原选区。复制和移动选择器复用此手势，框住两个目录时确认按钮禁用，改选一个目录后确认目的地。跨窗口交接选区另有组件回归覆盖。

隔离 Chromium 页面以合成库 42 验证真实目录树、标签弹框、侧栏和结果组件。用模拟 IPC 跑通右键打标、文件名后的色点、移除后清除色点、名称过滤、滚动分页、列表与网格、图片缩略图及窄窗口布局。展开 28 个子节点后标签区随树行向下移动，纵向滚动时树行和标签标题位移一致，点击标签后保留树选区。独立 PostgreSQL 与本地 HTTP 验证预设幂等、库权限、批量摘要及 ASMR 内容投影。已通过前端 lint、全量测试和构建，以及后端全量测试。真实资料库打标整链待验。

同一合成库核对了库名与「标签」标题的字号、字重和行高。点击「所有标签…」后，预设标签、自建标签和滚动续页追加的标签在同一列，文字和色点的横坐标一致。切换显示范围时保留目录选区。

侧栏紧凑布局用同一合成库核对库名到第一行的间距，以及「新建标签」按钮文案。进入滚动预取范围时自动续页。模拟续页错误后保留已显示的标签，侧栏没有分页状态或重试行。

隔离 Chromium 在合成库核对了两个标题的悬停显隐和键盘操作。展开和收起各有连续的中间高度。收起目录区后，超长文件名占用的横向滚动范围在动画结束后释放。重开后分支、选区和「所有标签…」状态保留。快速反向和减少动态效果已核对。定位未展开分支中的文件会打开目录区并选中可见的目标行，标签区继续保持折叠。

七色快捷项的 Overlay 版在隔离 Chromium 验证了一级横排、悬停显示名称、添加和移除、多选补齐、勾选与目录色点同步，以及标签弹框应用自定义标签并保留现有标签。亮暗主题下核对了预设与自定义色点的底色和深描边。在 226px 宽的目录树右下角打开菜单，最右侧色点可点击。根目录空白处继续走原生菜单桥接。本机 PostgreSQL 迁移后，对非首个 Win 资料库的原报错节点执行只读标签查询。隔离 PostgreSQL 和 HTTP 另行验证预设创建幂等、打标、查询、移除和内容标签保留。

macOS 27.2.1 的隔离 Electron 43.8.12 窗口中，系统菜单截图显示七色横排和深描边，暗色外观下红、绿两色可同时显示勾选。通过系统辅助功能核对了色点的按钮角色，并实际点击色点及「标签…」，取得对应的动作回执。普通文件夹菜单实测 210 × 429pt，色点行高 30pt。七个色点常态直径 14pt、圆心距约 26pt。首个色点和属性图标的圆心同在距菜单左侧 23pt 处，末个色点距离分割线右端约 6.5pt。七色逐一点击，14 次添加与移除均与目标节点的写入对应。方向键加回车、Esc、辅助功能按压也分别核对了选色和取消回执。亮暗外观下，鼠标悬停与键盘聚焦时仅色点区域变化。按请求标识取消后重开菜单可继续选择其他颜色。较早版本 macOS 的子菜单呈现仍待实机核对。隔离 Chromium 在合成库 42 向真实目录树返回模拟原生菜单动作，核对了添加、重开后勾选、移除时保留其他标签，以及「标签…」打开完整选择器。另用回退菜单检查文件夹打标及多选补齐。

在同一合成目录树上用独立 Electron 进程冷启动三次。从右键事件到调用 Menu.popup 的中位数由 81ms 降至 4ms，到系统首次报告菜单窗口可见由 155ms 降至 62ms。连续八次右键到菜单可见的中位数为 40ms。

随后用原生鼠标事件和刚替换的原生扩展文件复测首击长延迟。改前与改后分别交错启动四轮，按下到系统报告菜单可见的中位数从 234ms 降至 69ms，区间从 133–400ms 收敛到 65–83ms。改后从注册菜单 IPC 开始载入模块，耗时中位数 69ms。四轮首次右键都复用了已载入模块，主进程收到请求到调用菜单的中位数为 1.8ms。未显示菜单时单独测量 AppKit 菜单大小未带来稳定收益。

在隔离 macOS 菜单中，鼠标离开圆点到同一格空白、两点之间、分割线、其他菜单行和菜单外后，未选圆点的加号消失，已选圆点恢复白勾。移回圆点能再次显示符号。方向键聚焦时保留提示，切换回鼠标、回车提交和 Esc 取消均已核对。隔离 Chromium 中，亮暗外观下的侧栏色点与回退菜单共用描边样式，自定义颜色的描边自动生成，选中行的色点与文字仍居中。

隔离 Chromium 用合成库 42 打开真实资料库工作区。侧栏色点为 12px，页签色点为 9px，切换预设与自定义标签会更新同一页签的名称与色点并保留左侧选区。两个同名目录可分别展开，列表显示嵌套目录及未打标签的真实子项。点击名称进入目录，点击路径选中行，方向键可以展开和收起。返回恢复上层筛选，网格也可进入普通目录。Markdown、图片及漫画归档打开对应的文件页签，切回标签页签保留所在目录。延迟的目录与文件详情回执未覆盖切换到的另一个标签。文件详情等待时进入目录或返回上层，迟到的预览不会抢回焦点。验证覆盖文件页签分发，文件服务和解码使用测试替身。

使用同一合成库核对了音乐内置目录和图集归档的原地展开、两层子项、列表与网格右键进入原始目录、返回恢复焦点和展开状态，以及点击名称打开对应预览。系统菜单使用原始点击坐标，浮层菜单才测量可用边界。

在同一合成库核对了预设红色和自定义标签。标签页签与左侧「标签」列表的色点都是 12 × 12px，填充与描边配色一致。页签色点右缘到文字间隔为 7px。

隔离 Chromium 用实际目录树展开 45 个漫画目录，等待动画结束后滚到最后一项。旧实现在打标成功后偶发漏读最后一行，改后重试单项打标、多选补色和批量移除，目录树色点及时同步。用实际资料库工作区和图集视图从右键打开「标签…」，选择红色并提交，合成后端收到了实际图片节点的增量写入，红色结果页显示该图片。双页阅读时给右页添加蓝色标签，合成后端仅收到右页节点的增量写入。重新打开选择器确认右页保留蓝色和原自定义标签，左页保留红色。

查看器组件测试核对了漫画双页分别命中左右图、加载失败占位、空白留边、切页关闭旧菜单，以及漫画和图集归档中按真实卡片节点设置标签。视频归档核对了单片和合集根目标，音频归档核对了歌曲行与实际音轨的节点区分，ASMR 集合文件菜单核对了原生、回退及切目录失效。

查看器改用目录树的一级七色与「标签…」。隔离 macOS Electron 用合成库实际右击漫画右页，直接点蓝色添加，重开后看到勾选，再点蓝色移除，两次增量提交只命中右页。右击左页的系统菜单可进入该页的完整选择器。隔离 Chromium 检查图集归档和漫画的回退菜单、勾选与直接打标，并核对同名目录和双页不会混用目标。人为延迟标签摘要读取时，菜单立即打开，尚未预读的勾选在下次打开时出现，点击仍以实时绑定提交。

隔离 Chromium 使用合成库核对各视图的文件标签。漫画详细卡的色点在 COMIC／合集前，紧凑卡在封面右下，列表中一枚与三枚色点的左缘对齐。横竖图双页各自贴图角，单页旋转、缩放和平移后色点仍可定位。仅右页加减蓝色时，左页色点保留。图集缩略图色点距右边和底边各 6px，直接加减后原地更新，标签结果列表显示同一节点的预设和自定义色点。视频归档三种模式在常规及 332px 窄宽下验证了省略、标签位和时长。音频归档与 ASMR 在 392px 暗色、1120px 亮色核对空列、长标题省略和色点对齐，普通音乐列表保持原布局，ASMR 内容标签继续独立显示。

合成库以非预设顺序返回四个标签，隔离 Chromium 核对目录树、图集、漫画归档和双页阅读器依次显示前三个。各处直径均为 10px，相邻圆心相距 5px。截图像素确认左侧色点位于右侧色点前，提示保留四个标签名称。漫画右键追加颜色后新色出现在最左，移除后恢复原顺序。Go 仓储验证覆盖绑定时间与关系 ID 的排序字段。

隔离 Chromium 核对漫画归档的详细卡和紧凑卡均把色点放在整张卡片右下角，超长书名与色点之间留 6px，列表使用对齐的独立列。漫画翻页与滚动、图集、目录树和归档视图的截图对比确认色点外沿和点间空隙透出原表面。给双页中的右页加减色点，左页保持原标签。

统一到侧栏的 12px 基准后，在隔离 Chromium 的 1×、2× 像素倍率测量目录树、侧栏、图集及漫画。色点外缘分别占 12、24 个物理像素，叠放圆心相距 6 CSS px，圆弧边缘含部分覆盖像素，点外继续透出原表面。标签页签、应用内右键色板和自定义标签选择器的常态色点同为 12px。AppKit 离屏绘制核对亮暗外观两档倍率的圆弧抗锯齿、常态 12pt、放大 14pt 和移出可见圆边后恢复。系统菜单后备位图测试检查两档倍率的直径、透明边缘和选中符号。

合成库在隔离 Chromium 核对 ASMR、漫画、视频和图集归档网格，色点距整张卡片内侧右边和底边各 8px。ASMR 的多行文字、视频的长标题和图集归档的计数都在色点前留出间隙。缩窄窗口验证紧凑网格和单行省略，列表色点在独立列内对齐。

标签结果网格在隔离 Chromium 的合成库内验证。图片缩略图保持宽高比，文本和 CSV 通过实际文件前缀显示小型预览，PSD 和 ZIP 显示 34px 图标。视频首帧以 60px 宽预览。在合成资料库的 Chromium 网格中确认封面按钮能控制 H.264 视频的原地播放，单击标题只选中，双击标题、在卡片上按回车、右键打开和列表打开均进入完整播放器。同时核对图片、PDF、Markdown、CSV、音频及无卡片播放按钮的 MKV 的查看器入口。点击另一卡片或搜索框、切换工作区和前台窗口、滚出视口后均暂停，恢复焦点后保持暂停。暗色下六个视频的首帧分两批到达，后台加载峰值为三个，卡片和预览槽保持透明。透明卡片中的色点位于单行文件名前，长名悬停可读全名。单击普通或内置文件夹只选中，双击进入并在工具栏显示当前路径。返回后可切到列表查看「所在目录」列。

同一类合成环境验证了两页 PDF 的首页像素、超限图标回退及亮暗主题下的圆角播放控件。实际浏览器键盘事件和模拟桌面快捷键消息都能在 60、76、96px 三档间调整，页面缩放保持 100%。切换标签、目录和列表，关闭重开及刷新后尺寸偏好可恢复。另在独立的沙箱 Electron 窗口使用 `file://` 验证了 PDF 缩略图 Worker。

扩展到六档后，在亮暗主题下核对 60、76、96、128、176、240px 的逐档切换、上下限和偏好恢复。六档的行列间距均为 7px。最高档在 124px 宽的网格内自动排成单列，图片、视频、PDF、文字和表格预览均未产生水平溢出，文件名可见。

收紧列宽后，804px 结果区的默认档实测一行七项，卡片宽 96px，中心间距 103px。六档均核对了 7px 行列间距和方向键跨行移动，长文件名可悬停查看。124px 的结果区使用单列，最大档未出现横向滚动。

隔离 Chromium 在亮色网格和暗色列表中核对了标签面包屑。直接命中的深层目录从标签色点开始，返回上层后可点回已访问的下层。各层筛选、选区、列表展开及 90px 滚动位置均可恢复，改走分支后路径同步更新。575px 窄窗可横向滚动面包屑，滚动后仍能点击目录，资料库 URL 保持原地址。

标签面包屑的样式验收覆盖中圆角悬停与焦点框。首次打开标签根页和点击色点回到根层时路径区为空。再次进入后，标签色点和斜线随新路径显示。

工具栏调整后，在隔离 Chromium 的合成库内核对了亮色网格和暗色列表。标签根页直接显示结果，进入目录后显示色点开头的路径。名称筛选向左展开并获得焦点，空输入失焦或按 Esc 收起，非空输入保留。根层和各级目录可恢复各自的筛选。切换到普通文件页签时，工具栏上的筛选和视图按钮隐藏。575px 窗口中，筛选展开前后列表、网格和刷新按钮的位置保持一致。另在 macOS 的隔离 Electron 无框窗口用 WebContents 鼠标事件验证了搜索、Esc 焦点恢复和网格切换，核对了控件的非拖拽区域样式。

隔离 Chromium 逐帧核对了搜索框在 1070px 和 575px 窗口的开合。搜索右边缘、放大镜、列表、网格和刷新按钮的位置保持一致，两个宽度都能看到连续的中间帧。亮暗各取三组同宽的开合帧，搜索框像素一致。中途反向时宽度和内容透明度从当前帧同步过渡。启用减少动态效果后立即到达终点。标签搜索与目录树搜索使用相同的大圆角。亮暗主题下核对了 28px 高的视图切换胶囊和两图标之间 1×14px 的竖线。选中图标使用强调色，两枚按钮各保留 28×28px 的点击区域。

在合成资料库从列表和网格进入红色标签的目录，通过目录树给入口加减蓝色、移除物理父目录的红色，浏览位置保持。移除入口的红色后，标签页返回根层、清空路径并恢复根页筛选，移除的入口从结果中消失。在入口的未标记子目录中重复移除操作，同样返回根层。

- 在 macOS 14 及以上的非首个资料库右键文件或目录。检查系统菜单第一层直接横排七色，点击已选色点移除标签，点击未选色点添加标签，并分别在亮暗外观下核对描边和勾选。将鼠标从色点移到点间空白、分割线或菜单外，确认色点恢复常态，已选颜色恢复勾选状态。按 Esc 取消后应回到目录树。通过「标签…」选取和搜索标签、创建自定义标签并核对多选时的混合勾选状态。提交后色点出现在对应目录树行的右端，选区与目录开合保留。滚动、改标签及切库时核对色点刷新和作用域。
- 在目录树顶部加号的同一点分别左击、右击，核对菜单位置相同、内容与目录树空白处的右键菜单一致。键盘激活加号时核对菜单从按钮左下角打开。选择「新建标签」再核对名称自动聚焦、颜色和取消操作。空白菜单的「新建标签」在「新建文件夹」下方、上传分组上方，使用红色描边圆点。再从文件「标签…」的新建栏打开选色器。拖动色相和色板或填写六位 HEX，核对色点按钮在常态和悬停时底色透明，选色结果与提交值一致。按 Esc 收起色板，核对新建名称与选色草稿。亮暗主题下复核创建区留白，并在较矮窗口检查标签列表可滚动、标题和提交按钮均可见。
- 在侧栏缓慢拖动标签，停在行缝和展开后的「所有标签…」上，再快速反向。指针经过两行间的中点时切换落位，拖动项应连续跟手，分界文字不与让位的标签重叠。收起后在「所有标签…」上松手不改顺序。
- 展开「所有标签…」，从下方把自建标签拖入前七个快捷位，核对末位预设移到分界下方。核对反向拖动、栏外松手、键盘 Alt+↑/↓ 和收起后仍在上方的七项。重新打开后核对顺序，切到另一资料库并检查快捷位隔离。打开目录树、查看器的右键菜单和 Overlay 回退菜单，核对先后顺序、名称和自定义色点的打标及取消打标。右键系统标签和自建标签，检查「新建标签」均打开同一表单，属性类型分别为「系统标签」和「自建标签」。在自建标签菜单核对重命名和删除确认。选中自建标签后改名，检查页签名称与结果保持同步。取消删除应保留标签。确认删除当前标签后检查页签回退、文件标签色点更新，并从其他入口打开原文件。延迟写入或续页请求后切换资料库，验证旧请求的结果不会混入新库。
本机 Win 资料库已核对新建标签弹框的名称自动聚焦、独立选色和 Esc 取消。「所有标签…」展开后没有底部新建入口。隔离 Chromium 使用实际鼠标拖拽，将自建「待审阅」升到首位。紫色移到分界下方，收起时隐藏，重载后快捷顺序仍一致。文件右键浮层的七个色点与侧栏同序，自建色点排在首位。空白处右键菜单在「新建文件夹」之后、「上传文件」之前显示「新建标签」。隔离 Chromium 在加号内同一非中心点分别左击和右击。两次均只发起一次原生菜单桥接请求，回退菜单坐标与尺寸一致，条目和空白处右键相同。按 Enter 或空格时，同一菜单从按钮左下角打开，Esc 可取消。右键系统和自建标签，均可打开独立新建表单。两类属性的类型文案分别核对为「系统标签」和「自建标签」。重命名与删除只出现在自建标签菜单。亮暗主题下，新建表单的色点在静止和悬停时均为透明底，实测点击区域为 28×28px。点击区域左缘可打开选色器，按 Esc 收起后焦点回到色点。选择「新建标签」后才打开名称与选色表单，取消后未写入数据。独立 AppKit 夹具核对了自建色点与预设混排的顺序、实际颜色、勾选和动作回执。自动化覆盖了异库隔离、从后续分页恢复已提升的自建标签，以及自建色点的添加和移除。

- 在 macOS 12 或 13 检查系统子菜单能显示七种命名颜色并执行相同动作。在缺少原生桥接的环境核对 Overlay 的横排色点和「标签…」。
- 在短目录树末尾核对「最近打开」和「标签」的顺序。展开长目录并滚动，确认仓库标题与底部工具栏固定，两行入口随节点滚动。缩矮窗口，展开「所有标签…」，从目录节点连续滚到最后一个标签，核对两个入口可点击。收起仓库后，两行入口应移到仓库标题下方。预设和自定义标签使用 12px 深描边色点。单击两个系统标签和「所有标签…」中的自建标签，各自打开带名称与色点的页签，再点同一标签时复用已有页签。侧栏目录树保留原选区。轮流打开两个不同目录，交替切换并核对各自的路径、筛选、滚动位置、缩略图及唯一的前台工具栏。关闭后台标签应保留当前页，关闭从标签打开的文件应返回原标签。核对列表原地展开、进入多层目录和网格切换。点击色点返回标签结果，确认路径清空且根页浏览状态恢复。再次进入目录时核对新路径。目录内点击上层目录名，再点已访问的下层，核对筛选、选区和滚动恢复。直接进入深层标签命中时，面包屑只记录所走的目录。返回上层另选分支，确认后续路径更新。在窄窗口内滚动和使用键盘访问各级路径。打开内置目录或可预览文件后切回原标签页，检查所在目录、展开项及筛选仍可使用。延迟节点详情或目录请求后切换标签，确认旧结果只由原请求处理。右键移除标签后，检查根结果与树内节点摘要的更新。
- 在隔离样例中切换中英文，从目录树、文件页签、最近打开、标签网格和列表核对「下载」或「Download」。多选一首歌和一个视频，只选一次保存位置。选中父子目录时不重复保存。取消后不写入，重名时原文件不变。
- 在「文件与存储」核对「下载并发数」默认 3，可选 1 至 10。使用两窗口同时下载不同漫画和单个文件，核对合计传输上限。运行中从 3 调到 1，再调到 10，确认不中断已开始的文件，排队任务按新值启动。切换语言和重启后核对选中值，单个批次失败不影响另一批次。
- 在图集、漫画、音频、ASMR、视频和归档条目上对照系统菜单和应用内菜单，确认所有操作有圆角图标。视图专用操作在前，属性在定位和下载前，标签紧邻色板，删除在最后。检查无标签、合集、单操作菜单和漫画空白处，无空组和多余分隔线。图集图片右键可查看属性，视频播放控制条可打开媒体详情。
- 右键单图、图集详情和漫画双页中的不同页面，确认下载原文件。右键单本漫画核对整本层级、空目录。右键音频行、视频卡片、播放画面与其他集，检查文件名、扩展名和播放状态。在视图、页签、最近打开和标签结果核对归档与合集没有下载项。回到目录树，分别右键未展开的归档、合集和它们的上级目录，并与普通文件混选，核对均可下载且完整保留嵌套内容。
- 首次进入非首个资料库时，应直接显示「最近打开」网格，标签栏为空，侧栏入口使用普通底色。核对 128px 默认尺寸、两行长文件名、标签色点和按时间倒序的排列。试用缩放与复位，单击选中一项，再用右上角切换列表，核对选中已清除。分别从空窗和独立页签切换视图，确认重开沿用选择，标签结果的视图和尺寸独立。用带连字符、数字和中文的长文件名检查首行能利用可用宽度、短扩展名不拆开。悬停卡片时不显示更多按钮，右键可操作，双击打开文件。
- 在「最近打开」和标签网格中从空白处拖动，框住视频、文件夹和普通文件，检查选框跟随指针，松手后保留选中且未触发播放或打开。鼠标移过已选项时底色不变，未选项仍有悬停反馈。核对 Cmd/Ctrl 单击增减、Shift 连选和 Cmd/Ctrl+A 全选。再次拖动时按 Esc 应恢复原选择，松手后按 Esc、单击空白或切走页签应清空选中。
- 在主窗空页和独立「最近打开」页签中，核对正文无重复标题，记录总数位于右上角视图切换按钮左侧。切换网格和列表，确认首行完整可见，滚动列表时表头保持可见。在「最近打开」和标签结果列表中，移过奇数行、偶数行和选中行，核对底色均保持不变。切到其他页签后，工具栏不再显示最近记录总数。
- 在延迟响应的隔离样例中，从主窗空页打开标签，再点侧栏「最近打开」。分别在网格和列表往返切换页签，核对返回首帧保留图片、文档和视频文件封面，无空白或短暂的折角图标。切走后不播放视频，返回后能看到新近打开的文件。
- 在「最近打开」和标签网格中，等首行的 MP4、内置单视频、图片和文档封面加载完成，再滚到底部并返回。缓存范围内从返回首帧起应保留封面，不能闪现折角图标或重复请求视频。点击播放后再次滚出，确认播放器已释放，滚回后停留在初始封面，再次点击从头播放。放大网格时保留原取帧位置。
- 将无图视频归档和其首个高清视频放在同一网格。先查看列表，再切回网格并放大至最大档，核对光盘盒内的画面居中、清晰，无明显像素块。滚动离屏再返回，确认光盘盒保留同一清晰度的封面。
- 在标签目录和「最近打开」混排空源码、空 HTML、只有换行的文本、有正文的文档和压缩包，往返切换列表与网格。核对空白页与正文页尺寸和圆角一致，0 B 文件不请求正文，压缩包保留折角和拉链。
- 在中英文下分别对「最近打开」和标签结果的网格、列表全选，右击选中成员，核对已选项保持高亮，菜单操作数量正确。混入一个归档时下载项标明可下载份数，混选同一文件的不同层级时按 ID 去重。检查批量标签选择器、原生与备用菜单、Esc 取消、右击未选项回到单选。执行批量移除后核对最近记录和标签互不影响，未确认解绑的节点及原文件仍保留。
- 将「最近打开」切到列表。收起仓库和标签，检查三个标题左对齐。将侧栏缩至 240px，长库名可省略，「（仓库）」与折叠按钮仍完整。检查明暗主题。打开一个带标签的文件，再点击「最近打开」行尾的空白处。核对入口点击后选中，选中树节点或最近列表的一行后，入口恢复普通底色。对照两个列表，核对 22px 行高、单行名称和小缩略图。路径只在悬停时显示。检查名称、大小、类型、标签和时间与吸顶表头对齐，标签列只显示色点，悬停可看全部标签名。逐步缩窄列表，在宽度低于 655、535、435、350px 时依次隐藏大小、类型、标签、时间，行高不变。给同一文件增减标签后核对色点跟随更新，双击记录应回到原文件页签。悬停或用键盘聚焦条目时，行尾不出现「更多」按钮。右击行尾的时间列并从菜单移除记录，核对列表和数量更新，无成功提示或撤销按钮，原文件仍在目录树中。移除最后一条后显示空列表。关闭最后一个文件页签后，应直接回到最近。
- 在两个列表分别展开普通目录和归档，再展开子目录。各级目录（含单视频目录）统一显示蓝色文件夹，核对类型列仍能区分归档。检查列表不会请求目录封面或为目录内的视频取帧，展开后的文件仍按需加载缩略图。检查箭头、缩略图和名称同步逐层缩进，大小等列保持对齐，左右方向键可展开和收起。收起过程中全选应跳过子项。展开与收起不新增最近记录，未访问的子项时间显示「—」。全选后检查移除数量仅含已有记录。切到网格只显示根条目。
- 在两个列表分别收起奇数和偶数个子项、空目录、含分页按钮的目录和已展开多层的目录。检查整组收起时子行高度不变，子目录下方的文件名和图标不会提前上移。组外相邻行应连续上移，结束时隔行底色不换位。滚到底再收起，确认父行停在点击位置，向上滚动会释放底部留白。在首次读取和缓存命中时分别快速双击、三连击箭头。每次点击都应反向，不能触发目录打开。收起期间返回的子项不得重新展开或导致列表回跳。启用减少动态效果时检查无过渡。
- 在「最近打开」网格混排漫画、唱片、卡带、普通目录和文件，切换明暗主题并缩窄窗口。核对首列预览居中、上下留白，样式与标签网格一致。并排检查单盘和 ASMR 归档，归档的三盘卡带应露出水平顶边和右侧厚度，首盘封面避开卷轴和观察窗。检查 Markdown 正文、XLSX 表格、图片圆角与压缩包拉链。音频文件和损坏的图片应显示带扩展名的折角纸张。
- 在「最近打开」和标签结果的列表、网格混排 C++、Go、Rust、深色居中主页和浅色文章。缩放网格并切换主题，检查源码缩进、主页背景铺满与标题居中。用包含脚本、图片和 CSS 外链的隔离样例，核对只读取原文件，脚本没有执行，资源没有请求。
- 在「最近打开」与标签结果的网格并排查看 MP4、单个内置视频、视频归档和合集。前两者即使指定了封面也要显示视频抓帧。并排放置同宽高比的图片、竖版文档和横版表格。核对横竖视频、方形和接近方形的画面与同比例图片尺寸一致，无白边或拉伸，与文档共用圆角并按中心对齐。网格预览应比文档大且不挤占文件名，切到列表后，MP4 显示紧凑静帧，其余三个目录使用蓝色文件夹。放大网格后检查暂停画面的清晰度。悬停列表的静帧，核对画面保持不动、没有播放按钮，单击只选中，双击打开完整播放器。在网格中悬停、点击播放和暂停，检查静音、移出隐藏与键盘聚焦。手动暂停后应能续播。播放中和暂停后分别点击空白、切页签或切窗口，核对清除选中并恢复初始封面，下次从头播放。双击原条目核对打开目标。仅归档和合集有光盘盒。单个视频无可用来源时核对封面或纸张，读取失败后检查重试。
- 亮暗主题下，分别悬停仓库和「标签」的标题行，核对箭头在行尾出现，移出后隐藏。点击文字、行中空白或箭头均应只切换一次。通过 Tab 聚焦整行时箭头可见，Enter 或空格均可切换。独立开合两区，核对高度动画和快速反向。折叠后正文退出键盘导航，再展开应恢复目录分支、选区和「所有标签…」状态。用「在目录树中定位」验证折叠的目录区能自动展开并滚动到目标，标签区保持当前状态。启用减少动态效果后核对即时开合，再检查长名称的单行省略。
- 从标签根页或子目录打开文件，使用页签 × 或右键「关闭」，核对返回标签内容、路径和筛选，原选中高亮已清除。从标签连续打开两份文件时，依次关闭应先回到上一份文件，再回到标签。关闭后台页签时核对当前内容仍激活，批量关闭按右键命令选择目标。

在亮暗主题的隔离 Chromium 中验证了自建标签的创建、重命名、属性和删除。删除当前标签会关闭其结果页签，删除其他标签保留当前结果。删除标签后，原视频仍可通过另一个标签打开。离屏 Electron 使用生产预加载脚本核对了三种管理弹框及其键盘焦点和确认结果。

在 Win 库单击「红色」和「封面样例」，两者各占一个页签，重复单击复用原页签。两个标签分别停在「不浪漫罪名」和「01 漫画」；往返后各自的子目录及滚动位置保留。从漫画目录打开并关闭图片会回到原标签。在隔离 Chromium 通过侧栏往返两个标签三轮，44 个红色标签可见帧均显示已解码的小图与漫画封面。三次返回首帧复用原图片节点；预热后的缩略图读取保持 4 次，结果查询保持 2 次。

在合成资料库的亮暗 Chromium 窗口核对了文件页签关闭。根页与内置漫画查看器通过 × 返回标签，筛选中的子目录通过右键「关闭」恢复面包屑、关键词与对应结果。连续关闭两份文件会先回到后一份打开前的内容，关闭后台页签保持当前内容。

- 激活标签结果时在顶部主工具栏右侧检查放大镜、网格和列表，切走时三个控件隐藏。点击放大镜向左展开，焦点进入输入框，放大镜留在右端，视图按钮保持原位。在亮暗主题和窄窗口中检查搜索框与目录树搜索使用同一大圆角，展开和收起沿同一路径往返，框底、描边和占位文字随宽度过渡。收起途中重新打开，检查动画连续且焦点进入输入框。启用减少动态效果时立即开合。核对 28px 高的视图切换胶囊、两图标之间的短竖线和选中图标的强调色。空筛选失焦或按 Esc 收起，输入关键词后失焦或按 Esc 仍可见。进入目录时检查标签色点开头的路径，点色点回根页后路径栏消失，结果直接接在页签栏下方。
- 在标签结果网格核对实际图片、纯文本和表格预览，以及特殊文件的紧凑图标。普通文件夹和五种内置类型已在合成资料库核对亮暗色调、亮边、阴影、最小与最大档，以及 575px 窄窗的缩放。文件夹、视频和文档混排已在亮暗模式的 60、128、240px 档核对中线和名称对齐。128px 档的文件夹图形中心距预览区中线约 3px，下缘到名称行约 21px。折层亮边在亮暗主题下均为中性白。切换列表及双击进入原始目录正常。使用视频封面上的播放按钮原地静音播放和暂停。单击封面其他位置或文件名应只选中，双击或在卡片上按回车应进入完整播放器。核对右键「打开」与列表打开，检查图片、PDF、文本、表格和音频从卡片进入对应查看器。通过点击网格空白、切走标签或工作区、失去窗口焦点及滚出视口分别验证恢复封面并从头重播。核对 Cmd/Ctrl 多选、Shift 范围选择和框选仍可用，焦点移到侧栏时清除选中。
- 在含多页图片的标签结果网格记录缩略图与原图请求。首屏只请求视口附近的缩略图，快速跨屏后按新位置加载。核对滚出范围的小图退出 DOM，滚回时可复用缓存。模拟超限、不支持和旧路由响应，卡片显示类型图标；打开该卡片后再读取原图。切到列表时核对名称前的小缩略图及展开后的子项。快速切到文件页签再返回，检查两种视图中已就绪的文件小图和网格中的目录封面保持原 DOM 和 URL。隐藏时停止发起新的缩略图请求，连续隐藏两分钟后释放，在新视口内按需恢复。检查列表小图四角及完整图片查看器入口。
- 在标签网格混排 Markdown、XLSX、CSV、ZIP、7z、普通文件和横竖图片，核对标题与真实内容、表格首张可见工作表、压缩包拉链与扩展名。切换深浅主题并在最小和最大档检查透明图、浅色图、损坏的缩略图、超限工作簿及无扩展名文件。确认不展示目录树小图标，缩放时保持原图比例和题注对齐。切回列表核对文件预览、蓝色文件夹、目录层级和展开箭头。单击选中，双击打开。
- 在标签网格并排查看普通文件夹、漫画、唱片、ASMR 的单件与归档，以及图集、视频合集。切换深浅主题及缩放档位，核对底边、题注和留白。单本书脊、纸套外的黑胶、卡带卷轴和观察窗均应可见。每个目录只展示一张主图，前一张失败后才尝试下一张，无图保留空白装帧。

隔离 Chromium 合成资料库包含三页共 180 张图。首屏请求附近 49 张缩略图，峰值并发 4。浏览网格期间原图请求为零。模拟不支持及旧版规格的卡片显示图标。显式打开其中一张只请求该张 1440 × 900 原图。滚遍三页后挂载 44 张附近缩略图，滚回可复用缓存。关闭结果页签或离开资料库时回收对应缩略图的 Blob URL。快速切换到其他标签时按后台预览保留时限处理。
2026-11-30 在本机 Electron 的 Win 资料库打开「封面样例」，八个内置目录取自「测试图片」的图片副本。核对单本漫画与三本错落叠放的漫画、黑胶和唱片套、视频合集的光盘盒、ASMR 磁带及相片叠放。进入图集切换列表后，名称前显示三张对应的小图。另在隔离 Chromium 验证列表中的视频静帧、图片、文本和 PDF 首页，以及网格视频成功取帧后的原地播放。模拟视频资源无法读取时显示可重试的感叹号。

Win 库「封面样例」中的 ASMR 单盘和三盘归档已在 Electron 浅色、深色主题核对。封面落在标签纸内，卡带外的空白与网格底色连续。另用正式组件覆盖六档网格尺寸与缺图回退，核对层序、卷轴开孔和缩略图边界。

在 Win 库「封面样例」核对八张卡片。查看单本漫画和漫画归档的左下角，书脊末端应沿斜边接到封底，折边左侧靠书脊最暗，向右逐渐变亮，与浅色页口交界处仅留一线淡影。归档中露出的每册沿用各自的装订色和倾角。128px 档的单本漫画与漫画归档之间，封面可见边缘间距从 79.5px 收到 55px。176px 档从 99.5px 收到 73px。在红色标签页核对两行长名称与首行色点。另在 124px 和 580px 宽的容器内测试六档尺寸，覆盖短名称、三枚色点、长中文和连续英文，同排标题顶部对齐，内容收在列宽内。

在本机 Win 资料库「封面样例」的图集目录双击「雨.png」，再从文件页签返回，目录和三张小图均保留。隔离 Chromium 在标签网格与文件页签之间往返三轮，修正前记录的 45 个可见帧中有 3 帧缺图。修正后的 45 帧均显示图片与三层封面，沿用原有节点，缩略图请求保持在预热时的 4 次。列表同样往返三轮，44 个可见帧都有图片，三次返回的首帧均复用了已解码的小图，读取次数保持 1 次。列表图片的计算圆角为 3px。

在标签根网格进入漫画子目录，再点面包屑的标签色点返回。隔离 Chromium 连续往返三轮，修正前 57 个根目录可见帧中有 14 帧缺图，重复读取了 9 张缩略图。修正后的 58 帧全部有图，三个返回首帧均复用原图片及三层封面，没有新增缩略图读取或根目录查询。在本机 Electron 的 Win 资料库「封面样例」走同一路径，返回后显示原有 8 张卡片，焦点回到「01 漫画」，顶部只有一组视图控件。

- 在标签结果网格查看包含不同内容的两页 PDF，核对缩略图为第一页。超限或损坏的文件保留 PDF 图标，文件可通过原查看器入口打开。亮暗主题与最小档位核对视频播放及暂停图标的清晰度。
- 在标签结果网格连续按 Cmd/Ctrl 加减键，核对 60、76、96、128、176、240px 六档，两端停止，Cmd/Ctrl+0 恢复 60px。核对默认档卡片使用 90px 列宽，靠左紧凑排列。最高档的预览和文件名在窄窗口内可见，列间距为 4px，行间距为 6px。混排短名称、长中文和连续英文时，核对长名称在第二行末尾省略、标签点对齐首行，短名称单行居中。切换标签、进入目录和重新打开应用后观察共享偏好。切到列表或其他工作区核对快捷键作用域，桌面端沿用查看器快捷键消息，网格尺寸调整期间应用页面缩放保持 100%。
- 给 ASMR 合集贴文件标签后，确认色点显示，修改集合信息不会覆盖绑定。

## 4. 最低提交说明模板

说明运行过的命令、实测的主路径与失败路径。缺少构建、实机或相关平台验证时，点明原因和剩余风险。

## 5. 维护规则

新业务域、交互或反复漏测的边界补入对应章节。能稳定复现的缺陷优先加测试，按需引用用例。保留验收日期和未覆盖范围，避免复写脚本、命令清单或模型参数。

## 本地插件管理（D1）

管理页面、安装预检/过期拒绝、启用与读取批准分离、真实 CSV 打开、更新、回滚、恢复模式、停用后内置回退及卸载保留说明已在 macOS 验证。仅使用第三个 win 资料库的既有合成 CSV；测试本地包已从实际 profile 移除，设置/阅读快照保留。恶意 ZIP、死循环、内存限额、本机文件选择拦截、70 次 session 复用和持久化恢复在临时宿主自动验收。详见 [D1](plugin-system-d1-management.md)。

## 独立插件开发交付（D2）

JSON 树、工程生成器、仓库外离线构建/ZIP、独立更新及同格式 CSV 候选已验证，宿主未添加专属分支。实际验收仅用第三个 win 的合成 JSON（759 节点）及既有 CSV，覆盖精确数字、节点详情、展开/分页恢复与默认选择；测试插件已移除，用户数据保留。结果和平台限制见 [D2](plugin-system-d2-external-development.md)。

## 手动插件命令（M1）

后续修改命令入口或执行链时，至少覆盖：文件菜单捕获选择→宿主参数表单→准备→完整预览→拒绝或批准→结果与目录同步。手动能力与 Agent 批准独立，菜单打开后停用/升级要拒绝旧入口；切工具后提交仍广播文件变更，离库/注销取消，未知结果保留原 operation 且不自动重试。macOS Win/local-minio JSON 样板的真实拒绝/保存已通过，故障/重启和另两类手动写入的范围见 [M1](plugin-system-m1-manual-commands.md)。

## 插件独立工具工作区（M2）

后续修改工作区贡献或隔离页面时，至少覆盖：导航动态贡献→宿主选择源文件并显式打开→插件业务参数与预览→宿主目标冻结→M1 准备和批准→目录刷新及结果打开。目录选择浮层、准备和批准期间须隐藏原生页面；拒绝后可返回仍存活的页面，切工具/离库/注销须释放原生实例与句柄，迟到打开不得留下孤立视图。停用、撤权和包更新须拒绝旧实例，Agent Tool 未批准不影响获准的手动能力。

macOS Win/local-minio 的 JSON 样板已验证字段选择、空选择拒绝、目录浮层隐藏/恢复、提案拒绝后保留选择、批准创建 49 字节新文件、目录自动刷新及切回内置预览读取结果。自动化覆盖权限、目标冻结、取消与迟到结果；亮色/极窄布局、执行中真机撤权和故障/重启查询未手验，完整范围见 [M2](plugin-system-m2-tool-workspaces.md)。

- 后台复制应在回执丢失、新窗口和刷新后核对同一操作 ID。覆盖快任务仅显示结果、慢任务的按字节和文件数进度、失败记录以及重锁后丢弃旧列表和迟到响应。
