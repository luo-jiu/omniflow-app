# 图集归档查看器

更新于 2026-12-29。本页说明[图集归档](../../src/features/archive-viewer/components/gallery-archive-viewer/index.tsx)的目录范围、卡片信息、封面与返回行为。

## 1. 入口与目录范围

双击类型为 `GALLERY`、`archiveMode=1` 的目录打开网格。每张卡片对应一个直属的图集目录，按服务端顺序展示。普通文件、隐藏项、其他类型目录和孙级图集不单独建卡。

| 子目录 | 点击行为 | 作品信息 |
| --- | --- | --- |
| 普通相册，`archiveMode=0` | 打开相册，浏览其中的图片与视频 | 相册内的图片数、视频数 |
| 子归档，`archiveMode=1` | 打开下一层图集归档 | 直属相册数和归档徽章 |

相册内的视频与图片共用顺序。只有明确带 `video/*` MIME 的 `.ts` 文件才按视频计入，避免把 TypeScript 源码误算为一项。

## 2. 取数与展示

[归档分页](../../src/features/archive-viewer/components/gallery-archive-viewer/use-gallery-pages.ts)调用 `GET /v1/nodes/{nodeId}/archive/cards`，传入 `libraryId`、`builtInType=GALLERY`、`offset` 和 `limit=24`。靠近网格末尾时读取下一页。分页请求失败后保留已显示的卡片，可重试当前页。删除卡片后按剩余条数调整下一页起点。切库、切目录或刷新后忽略旧响应。

[卡片映射](../../src/features/archive-viewer/components/gallery-archive-viewer/gallery-archive-cards.ts)直接取用分页中的 `imageCount`、`videoCount`、`albumCount`。已确认的零值可以显示，未知项留空。子归档仅使用相册数。仍含子归档时省略相册总数。客户端无需逐卡列出子文件或探测视频时长。

相册名、子归档徽章和文件标签色点在封面下方排成一行。长名称在行尾截断，悬停可读完整名称。数量与个人进度放在悬停提示和读屏说明中。无历史时仍可查看已知数量。混合相册中的视频使用项目序号与播放时间。子归档摘要提供来源作品时，提示中包含实际相册名和其中的位置。

个人进度和文件标签各自按可见范围读取。普通相册和子归档可通过右键菜单纠正完成状态或清除个人记录。清除归档卡片的记录时保留下级相册和子归档的记录。再次查看内容后，归档卡片的提示才会重新显示进度。

进入[相册](gallery-viewer.md)后，缩略图不叠加文件名、查看状态或进度。滚动网格不查询各子项的个人摘要，也不产生阅读或播放事件。相册仍按目录和实际媒体节点恢复查看位置，操作单独打开的文件不会改写相册记录。

## 3. 封面与布局

[封面加载](../../src/features/archive-viewer/components/gallery-archive-viewer/use-gallery-covers.ts)取用分页提供的 `coverNodeId` 及相符的 `coverNode` 元数据。普通相册优先取首张可见图片。子归档可使用服务端选出的子相册首图。

- 常规封面由归档缩略图队列按视口加载，离开网格后暂停新请求。无封面、纯视频或缩略图读取失败时保留占位图标。
- HEIC、HEIF、AVIF、BMP 和 SVG 在接近视口时批量申请临时链接。HEIC 和 HEIF 通过 Electron 的 `prepareImagePreview` 生成本地预览。并发预览上限为 3。
- 封面容器 `.gallery-album-stack` 保持宽度 100%、固定 flex 基准、1:1 比例和 9px 圆角。封面只放图片或占位图标。下方的 `.gallery-album-caption` 单独占一行，加载图片、数量和个人记录时不改变卡片高度。

## 4. 会话恢复与导航

`ViewerSessionRegistry` 以账号、资料库、目录节点和 `gallery_archive` 识别页面。版本 1 的[会话快照](../../src/features/archive-viewer/components/gallery-archive-viewer/gallery-archive-viewer-session.ts)仅保存卡片节点 ID、卡片内偏移比例、整体滚动比例和绝对滚动距离。卡片、个人记录、临时链接、封面和弹层都不进入快照。

切回页签或工作区重新挂载时，按需续读分页，直到找到锚点并有足够内容恢复滚动距离。若已读到最后一页且锚点消失，先按滚动比例，再按绝对距离恢复。刷新、关闭后重开均回到顶部。切换资料库或退出账号由公共会话管理清理。

单击打开普通相册或子归档时，新页签通过 `returnTarget` 保存当前归档，逐层返回。已有页签保留原来的网格位置、大图缩放或视频状态。双击卡片的第二下不会再打开缩略图、切换大图或启动视频。直接从目录树打开中间层时不推断上级页签。

## 5. 验证

运行 `npx vitest run src/features/archive-viewer/components/gallery-archive-viewer src/features/file-viewer/components/gallery-viewer src/features/archive-viewer/components/archive-card-actions.test.tsx src/features/archive-viewer/components/archive-folder-labels.test.tsx`。

使用隔离样例验证以下交互。

1. 从目录树打开图集归档，核对直属相册、子归档、非图集目录、隐藏项及裸媒体。核对无历史、空相册、纯视频与未提供数量的作品。
2. 在混合相册查看图片或视频，再返回两级归档。检查悬停提示与读屏说明中的实际相册名、序号、播放时间和数量。核对色点与右键操作的目标目录。
3. 快速滚动跨页，观察分页和缩略图请求。让一页读取失败并重试，检查此前卡片保持可用，页面没有重复或漏项。
4. 复查普通封面、HEIC 预览与缺图回退在中英文、宽窄窗口和亮暗主题下的圆角、焦点和点击范围。封面上应没有文字或渐变遮罩。长名称不能挤掉子归档徽章和色点。
5. 切页、改变网格列数并重新挂载，核对后续页锚点恢复。另测锚点被删除、刷新、关闭后重开及显式逐层返回。
