# File Viewer 说明

更新时间：2026-12-18
适用范围：`src/features/file-viewer/` 下的普通文件预览能力、viewer 分发和局部辅助能力。

## 1. 作用

`file-viewer` 负责普通文件预览，不直接负责目录树，也不直接负责页面工作区切换。

它当前主要承担：

- viewer 分发
- 普通文件/普通语义目录预览
- 局部播放器辅助能力

## 2. 当前结构

- `components/file-dispatcher/`
  - 按 `fileType` 分发 viewer
- `components/image-viewer/`
  - 普通图片预览；HEIC / HEIF 通过 `prepareImagePreview` 生成本地 PNG 预览后复用现有缩放、平移、旋转逻辑。
  - 图片加载后左键按住即可拖拽平移；`Cmd/Ctrl + +/-/0` 只调整当前图片缩放，不触发应用页面缩放。
  - 支持在当前缩放 / 平移状态下裁剪可见图片区域，并把裁剪结果作为同级副本文件上传；副本命名为“原名 副本 / 原名 副本1 …”，创建后通过节点移动接口排到原图前面。
- 音频 UI 由独立的 `features/audio-viewer/components/unified-audio-viewer/` 承接；普通 file dispatcher 和 `audio_archive` 映射只负责传入对应入口参数
- `components/video-viewer/`
- `components/pdf-viewer/`
- [`components/spreadsheet-viewer/`](../../src/features/file-viewer/components/spreadsheet-viewer/)
- `components/text-viewer/`
- `components/comic-viewer/`
- `components/gallery-viewer/`
- `components/asmr-viewer/`
- `components/welcome-view/`
- `services/global-audio-player.ts`
- `utils/*-owner-key.ts`

### XLSX 只读预览

双击资料库内的 `.xlsx`，或通过[本机文件入口](../file-explorer-file-viewer-boundary.md#41-本机文件预览)打开。底栏可切换可见工作表。点击单元格或用方向键移动，按 `Cmd/Ctrl+C` 复制显示值。左上角输入 `AA50000` 一类的地址并回车即可跳转。切换工作表后再返回会保留选区和滚动位置。

查看器显示合并单元格、基本底色和文字样式、常用日期与数值格式，跳过隐藏的工作表、行和列。公式栏显示原公式，网格优先使用文件保存的结果，缺少结果时显示已有的公式文本。预览不重算公式，不执行宏或访问外部链接。不支持加密工作簿、旧版 `.xls`、图表或嵌入对象。

[`readSpreadsheet`](../../src/features/file-viewer/services/read-spreadsheet.ts) 一次读取完整工作簿。本机使用临时只读地址，资料库使用签名链接。本机文件不会上传。Web Worker 通过 JSZip 和 Saxes 按需解析选中的工作表，XLSX 和 CSV 共用的网格只渲染可见区域和周围少量行列。快滚时会沿滚动方向预先渲染，浏览器滚动超过已绘制范围时保持最后一屏完整内容，直到下一批单元格就绪。工作簿文件上限为 128 MiB，单张表解压后的 XML 上限为 192 MiB，最多保留 100 万个含内容或样式的单元格。其余保护阈值见 [workbook.ts](../../src/features/file-viewer/components/spreadsheet-viewer/workbook.ts)。单张表解析失败时可以切换到其他表。会话仅在内存中保留当前表和浏览位置，不保存工作簿内容或草稿。

资料库 XLSX 和 CSV 的[个人阅读位置](README.md#个人阅读位置和手动标记)按工作表名与单元格地址记录。自动记录要求主动选择单元格且在视口内稳定可见。打开表格、后台解析或默认选中 A1 都不计入。底栏可手动保存单元格，返回时验证工作表名、坐标和行列可见性。

### CSV 表格与文本

双击资料库内的 `.csv` 或拖入本机 CSV 时，默认使用与 XLSX 相同的只读网格。第一行保留在表内。点击单元格、方向键移动、输入地址跳转和复制的操作与 XLSX 一致。选中多行字段后，点击顶部内容栏可以展开阅读。

从底栏切换「表格」和「文本」即可查看或编辑原文。资料库的 CSV 沿用已设置的默认打开方式，可从底栏齿轮选择插件或更改默认值。编辑中的资料库文件需先处理未保存的改动。本机文件只提供内置视图，切换前沿用本机编辑确认流程。超过 128 MiB 的本机 CSV 直接使用分页文本预览。

[CSV 解析器](../../src/features/file-viewer/components/spreadsheet-viewer/csv.ts) 在 Worker 中按逗号分列，支持引号内的逗号和换行、双引号转义与空字段。所有值以文本显示，保留前导零，不计算公式。表格支持 UTF-8 和带 BOM 的 UTF-16，无 BOM 且 UTF-8 解码失败时尝试 GB18030。原文编辑沿用[文本查看器](text-viewer.md)的编码和大小限制。表格解析失败时仍可从底栏切换到文本。

### 回收站表格预览

[回收站弹窗](../../src/features/file-explorer/components/RecycleBinPreview.tsx)按需读取最多 16 MiB 的 XLSX 或 CSV。[表格 Worker](../../src/features/file-viewer/components/spreadsheet-viewer/spreadsheet.worker.ts)仅返回前 30 行、8 列，每个单元格最多 256 个字符。XLSX 取第一张可见工作表，跳过隐藏行列，单个 XML 部件解压后最多 16 MiB。CSV 保留首行和字段中的换行、前导零。预览不计算公式、不打开链接。关闭弹窗或解析超时会终止 Worker，不创建文件标签或阅读会话。

## 3. 阅读顺序

建议按这个顺序读：

1. `components/file-dispatcher/index.tsx`
2. `../../contexts/file-viewer.context.ts`
3. `../../contexts/FileViewerContext.tsx`
4. 再看具体 viewer

## 4. 何时给单个 viewer 单独写文档

满足任一条件时，建议直接在 `docs/viewers/` 下新增单独文档：

- 组件超过“读一遍就能把状态机讲清”的复杂度
- 有专门的缓存、回放、排序、搜索、分页能力
- 有独立播放器或 keep-alive 约束
- 有明显的业务术语，不适合只留在代码里

当前优先级最高、最值得单独文档化的候选通常会是：

- `asmr-viewer`
- `comic-viewer`
- `pdf-viewer`

## 5. 相关文档

- `docs/viewers/README.md`
- `docs/file-explorer-file-viewer-boundary.md`
- `docs/file-viewer-and-archive-viewer-map.md`
- `docs/built-in-type-and-archive-mode.md`
- `docs/viewers/asmr-viewer.md`
- `docs/viewers/comic-viewer.md`
- `docs/viewers/gallery-viewer.md`
- `docs/viewers/pdf-viewer.md`
- `docs/viewers/text-viewer.md`
