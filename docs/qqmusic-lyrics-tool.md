# QQ 音乐歌词工具

更新时间：2026-12-04

## 1. 目标

工具区的 `QQ 音乐歌词` 在 macOS 客户端内只读 QQMusicMac 本地曲库和歌词缓存，预览主 QRC 的逐字时间，确认后把解密 XML 保存到当前 OmniFlow 资料库/MinIO。Go 后端不访问用户电脑，也不代理 QQ 音乐。

## 2. 数据流

```text
renderer 搜索
  -> window.electronQQMusicLyrics
  -> 主窗口 main-frame IPC 校验
  -> readonly qqmusic.sqlite / rrdbcache.sqlite
  -> binary plist 解包
  -> smart-lyric 内存解密
  -> renderer timed-text 逐字预览
  -> createStagedTextFile
  -> uploadLocalPathAndCreateNode → runDirectUpload (auto_rename)
  -> MinIO
  -> cleanupStagedTextFile
```

QQMusicMac 数据库路径：

```text
~/Library/Containers/com.tencent.QQMusicMac/Data/Library/Application Support/QQMusicMac/qqmusic.sqlite
~/Library/Containers/com.tencent.QQMusicMac/Data/Library/Application Support/QQMusicMac/iRRCache/rrdbcache.sqlite
```

两库始终以 SQLite `OPEN_READONLY` 打开，每次操作完成后关闭连接。不写回 QQ 音乐，不读取 Cookie、账号、Keychain 或网络接口。

macOS 的应用数据保护可能允许检查文件是否存在，同时拒绝实际打开数据库。状态检查须对两个数据库执行轻量的只读 SQLite 查询，打开失败时区分权限拒绝和其他读取错误。权限拒绝时，工具提供原生目录选择器，由用户确认上面两个数据库所在的 `QQMusicMac` 目录。Electron main 仅接受预期目录，立即复查原路径并在可读时恢复当前范围的歌曲列表。授权依赖 macOS 当前应用会话，重新启动后仍受系统权限约束。macOS 安装包通过 `NSAppDataUsageDescription` 说明读取目的。

## 3. 缓存与解码

搜索从 `SONGS` 读取 `id / K_SONG_RESERVE1 / name / singer`，再批量检查 Cache keys：

- `<SongID>.qrc`
- `<SongID>.lrc`
- `<SongID>_trans.lrc`
- `<SongID>_yinyi.lrc`

预览只读取 `<SongID>.qrc`。`Cache.data` 可能是 `bplist00` archive，其 `$objects[1]` 是 hex 或二进制 payload；解包后由 ISC 许可的 `smart-lyric@1.0.4` 解密为 XML。translation/yinyi 缓存仍只作为搜索元数据存在，尚未接入 `preview` IPC、按时间匹配或 renderer 展示；本机抽样确认现有解码链可以读取这些缓存，后续接入不需要另换解码器。

真实 QRC 逐字格式是：

```text
[lineStart,lineDuration]文字(wordStart,wordDuration)下一词(wordStart,wordDuration)
```

时间标记属于标记前的文字。timed-text parser 必须保留首词、末词和没有标记的尾随文本。

## 4. IPC 契约

Bridge：`window.electronQQMusicLyrics`

- `status()`：返回平台、支持状态、两个数据库路径与存在性，探测失败时附带错误码和消息。
- `requestCacheAccess()`：打开绑定到主窗口的系统目录选择器，目录确认后返回重新检查的状态。取消返回成功且数据为 `null`，选错目录返回 `INVALID_REQUEST`。
- `search({ query, singer, limit, offset, cachedOnly })`：返回歌曲和缓存种类，输入使用参数化 SQL，limit 限制为 `1..50`，offset 最大为 `100000`，超过上限明确返回 `INVALID_REQUEST`，不得钳位后重复上一页；`cachedOnly=true` 时按歌词缓存最近访问顺序只返回已有主 QRC 的歌曲，并通过 offset 分页。列表查询只读取缓存 key、size 和数据库侧 `length(data)`，不把 QRC/LRC BLOB 载入内存；只有预览指定歌曲时才读取对应 QRC payload。
- `preview(songId)`：返回歌曲、安全文件名和解密后的 `qrcXml`。

`requestCacheAccess/search/preview` 使用 `{ ok, data | error }`，错误码包括：

- `UNSUPPORTED_PLATFORM`
- `LIBRARY_DATABASE_MISSING`
- `CACHE_DATABASE_MISSING`
- `DATABASE_ACCESS_DENIED`
- `DATABASE_READ_FAILED`
- `INVALID_REQUEST`
- `SONG_NOT_FOUND`
- `CACHE_ENTRY_MISSING`
- `PLIST_DECODE_FAILED`
- `QRC_DECODE_FAILED`

IPC 只允许主窗口 `webContents.mainFrame`。Overlay、独立媒体窗口和子 frame 不得访问本机 QQ 音乐数据。

## 5. Renderer 与保存

首次打开面板时，右上角等待读取结果再显示缓存状态。React 重新执行挂载 effect 时，新 effect 继续等待同一个进行中的 `status()`。旧 effect 的结果不能覆盖当前状态。数据库可读后，面板自动查询第一页一次。缓存缺失或读取出错时显示对应提示。用户点击刷新会重新探测数据库，再按当前范围查询。

左侧查询栏与右侧预览标题栏共用 `48px` 高度。控件和歌曲信息各自在栏内垂直居中，底部细线水平对齐。调整列表宽度或切换时间轴与 XML 视图时，两栏分割线保持对齐。

左侧歌曲结果使用通用交替条纹列表。行高为 `44px`。歌名独占首行，歌手、QRC 状态和 SongID 共用第二行。状态标签等宽，SongID 用等宽数字靠右对齐。窄栏收紧列间距，长歌手名省略显示，悬停可看全名。偶数行使用随主题变化的中圆角底纹，选中使用主题底色，悬停保留行底色。当前结果全部载入时，空白处沿行的奇偶延续底纹。右侧标题栏的 XML 文件、时间轴列表和保存使用共享的 `16px / 1.25px` 圆角描边图标。

Renderer 拥有搜索条件、候选列表、当前预览、模拟播放时间、逐字高亮和保存中状态。工具打开后默认加载「本地」已缓存歌曲，切换到「全部」可以查找尚未缓存的歌曲。范围、歌名、歌手和结果数同排。输入框按回车与点击右上角刷新同样会检查缓存状态，并按当前范围和输入从第一页查询。工具导航中的 QQ 音乐图标固定使用 `#ec4141`，在展开、折叠、选中和未选中状态下保持识别色。缓存仍存在但曲库元数据已清理时，列表使用 SongID 和未知歌手占位，预览与保存仍可继续。列表只显示当前实际可预览的 `QRC / 无 QRC` 状态；`translation / transliteration / LRC` 仍可作为 main 侧缓存元数据保留，但在对应内容接入预览前不显示“译/音/LRC”能力标签。窄栏收紧查询栏的间距。预览复用音乐播放器的 timed-text 焦点行和连续扫色计算，按 QRC 时间片内部进度从左到右推进，不按整词瞬时切换颜色；句间空隙聚焦下一句。歌词时间轴采用基础列表的圆角交替底纹，当前行使用主题选中底色。单行歌词最小高度为 28px，长歌词按实际换行增高，空白处继续铺条纹。歌词舞台渲染稳定的 cue 滚筒并带边缘遮罩，舞台和时间轴都只滚动各自容器，正常播放相邻切句平滑居中，初次载入、换歌、跨多句 seek 和减少动态效果偏好即时定位，避免 `scrollIntoView` 带动外层工作区或到边缘才跳动。歌曲结果和非活动歌词行使用稳定局部渲染边界，播放帧只更新当前扫色、时间控件和焦点变化涉及的行，不整批重渲染歌曲按钮与全部歌词 DOM。搜索和预览分别使用单调请求序号，新搜索会同步废弃旧预览请求，旧响应不得覆盖后一次搜索、选歌或 loading 状态。Renderer 不拥有数据库连接或 QRC 密钥。

歌曲查询每页读取 50 首。滚动到距离左侧结果末尾约 176px 时，按已提交的范围和筛选条件自动请求下一页。追加时保留现有位置和选中的歌曲，同一时刻只发起一个分页请求。页偏移按返回条数推进，显示结果按 SongID 去重。分页失败时保留已有歌曲，在列表末尾显示重试。切换范围或重新查询时回到顶部，并忽略旧请求结果。

歌曲列表与预览之间使用独立竖向分隔线，只有边界中心 `6px` 是命中区。常规工作区允许在 `260px～34%` 间调整，紧凑工作区允许在 `220px～40%` 间调整；初始百分比宽度同时是当前最大宽度。歌词舞台与时间轴之间也使用独立的 `6px` 横向分隔线，舞台初始高度 `42%` 是当前最大值，最小高度为 `156px`，只允许向上收窄。两个分隔线的 pointer capture、拖拽预览和结束清理都由歌词工具局部持有，移动期间通过 `requestAnimationFrame` 只更新布局 CSS 变量，松手才提交 React 尺寸；方向键和 `Home / End` 提供等价键盘操作。它们与外层工具导航、资料库目录树共用带 token 所有权的文档拖拽样式协调器，任何一个结束都不能清除另一个仍然有效的拖拽状态。

预览标题栏从左到右显示 QRC 状态标签，以及紧邻成组的时间轴/XML 视图切换与描边保存图标，不在底部常驻文件名、Provider 或目标目录表单。时间轴模式显示文件图标，点击后在工具栏以下的完整右侧区域挂载只读 CodeMirror XML 视图；XML 模式显示列表图标，点击返回时间轴。XML 视图直接展示当前解密后的 `qrcXml`，支持语法高亮、换行、选择和复制，不接入文件 Viewer 的 URL、tab、session、草稿或保存状态机；切换到 XML 时停止模拟播放，关闭后卸载编辑器。刷新、搜索、视图切换、保存和播放等单图标操作复用 AI 服务配置的行内操作反馈：常态透明且图标使用弱文本色，悬停时只切换为正文色和清晰的中圆角中性底色，不使用外投影或位移；必要说明使用浏览器原生 `title`，播放进度不显示悬浮时间提示。进度控件复用音乐播放器的无圆点渐变轨道，透明原生 `range` 继续承担点击、拖拽和键盘定位。点击保存后打开紧凑弹窗，弹窗内可修改文件名、打开资料库目录选择器并选择 storage provider；每次打开弹窗都重新选中后端默认 Provider，也允许只针对本次歌词保存切换 Provider，保存成功不把该选择带入下一次。目录选择器确认后立即把目录按 `libraryId` 写入本机 `localStorage`，本次取消保存也不撤销用户刚设置的默认目录；不同资料库互不共享。 再次打开共享选择器时会展开祖先目录并选中上次确认的目标。左侧箭头用于原地展开，上方的面包屑显示所选路径，悬停可查看以 `/` 开头的完整路径。点击「确认」更新保存目录。保存前通过节点详情确认目标仍是当前资料库的目录；节点不存在、类型变化、资料库不匹配或无法确认时清除旧偏好，回退到当前目录或资料库根目录并要求用户再次确认，不直接向未经确认的回退目录上传。保存失败时弹窗保留当前草稿，便于切换 Provider 后重试。保存目标优先级：

1. 当前资料库上次确认的保存目录。
2. 当前选中目录。
3. 当前选中文件父目录。
4. 当前资料库根目录。

紧凑信息层级不再使用 `9px/10px` 关键文字：歌曲标题为 `13px`，歌手、SongID、范围计数、状态、标题说明、时间戳和播放时间至少为 `12px`，时间轴歌词为 `13px`；目录选择器的节点名称和所选路径也至少为 `12px`。长歌手、SongID 和毫秒时间不应与相邻内容重叠。文件名默认是 `<歌曲> - <歌手> [SongID].qrc.xml`。非法本地文件名字符替换为 `_`，main 按 UTF-8 字节限制文件名并保留扩展名；renderer 保存时保证 `.qrc.xml` 后缀。上传复用字幕工具的 staged text helper，文件信息校验只接受通用临时导入根目录或文本 staging 根目录，冲突策略固定为 `auto_rename`，并把本次选择的 provider alias 透传到直传 init；上传成功或失败后均清理 staging 文件。

## 6. 验证

- 运行 `npx vitest run src/features/tool-workspace/qqmusic-lyrics.pagination.test.tsx electron/service/qqMusicLyricsService.test.ts` 验证首次探测、分页和只读数据库访问。组件回归先挂起 IPC 回执，在保留组件状态时重放挂载 effect，再释放回执，检查只发出一次状态探测、一次首页查询，并渲染首批歌曲。数据库缺失或探测失败后可以手动刷新恢复。
- QRC parser 的真实尾随时间标记和历史前置时间标记单测。
- 临时 SQLite 的普通搜索、本地已有列表和解密服务测试；需要当前 Node/Electron 可加载 `sqlite3` N-API 二进制。
- `npm run lint`、`npm test`、`npm run build`。
- macOS 真机使用非第一个资料库，确认打开工具自动列出本地已有 QRC；搜索并快速切换至少两首缓存歌曲，检查无前缀图标的歌曲搜索框、红色工具导航图标、仅展示可预览 QRC 状态的窄栏布局、首词/末词、seek/play/pause、连续扫色、相邻切句平滑滚动、跨多句 seek 即时居中、无圆点渐变进度、关键文字字号和对齐、标题栏保存弹窗、可选择且可记忆的保存目录、显式 Provider 保存和目录刷新。
- 把歌曲列表拖到最小/最大宽度，把歌词舞台拖到 `156px～42%` 的最小/最大高度，并分别验证方向键、`Home / End`；播放歌词期间连续交替拖动目录树、工具导航、歌曲列表和歌词舞台，再快速折叠/展开目录树与工具导航，确认四个窄命中区互不抢事件且没有卡顿、文本误选或残留拖动光标。
- 切换 XML 视图后确认编辑器占满标题栏以下右侧区域，内容只读但可选择和复制，亮暗主题语法高亮和滚动条清晰；切换时播放停止，文件/列表图标和原生提示同步变化，返回时间轴后保留已调整的舞台高度。
- Windows/Linux 或无数据库环境验证明确不可用状态。
