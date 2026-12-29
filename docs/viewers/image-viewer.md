# Image Viewer 说明

更新时间：2026-12-12
适用范围：`src/features/file-viewer/components/image-viewer/` 下的普通图片预览、变换、裁剪和 Viewer Session 恢复能力。

## 1. 概述

`image-viewer` 负责普通图片与 HEIC/HEIF 预览，并提供缩放、平移、旋转、裁剪副本和右键操作。它已接入公共 `ViewerSessionRegistry`，真卸载后可以在当前运行 session 内恢复阅读现场，但关闭 tab 仍按产品语义丢弃现场。

100% 表示完整适配当前预览区域。图片从首帧起受容器宽高约束，取得原图宽高比后按可用空间等比布局。调整窗口或侧栏宽度会同步更新适配尺寸。用户缩放以这个尺寸为基准，裁剪则按显示区域映射回原图像素。

触控板单指按住拖动画面，双指滑动沿水平和垂直方向浏览超出视口的图片，双指开合以指针为中心缩放。竖图放大后若高度超出视口、宽度仍放得下，双指左右滑动可利用两侧的留白。鼠标滚轮同样平移，按住 Ctrl 或 Cmd 滚动可缩放。裁剪时暂停图片平移和缩放，避免选区与图片错位。

单图预览底部不再叠加文件名和缩放比例。缩放、平移或旋转后，右下角出现「重置视图」。点击后恢复居中适配，按钮随即隐藏。

资料库内的单图与图集详情共用 `ImageCornerLabels`。最多三枚标签色点贴在图片可见范围的右下角，随缩放、平移、旋转和窗口大小变化调整位置，避开复位按钮。裁剪期间隐藏色点。右键快捷色板和「标签…」均操作原文件节点，本机临时预览没有资料库标签。

资料库图片加载成功后可在左下角打开书签操作。原图或 HEIC 预览真实可见才按[个人阅读位置](README.md#个人阅读位置和手动标记)记录查看，不保存缩放、旋转、裁剪框或临时链接。

右键复用查看器共享菜单。macOS 优先显示系统菜单，其他平台和原生菜单打开失败时显示紧凑的应用内菜单。复制链接取原始文件的访问地址。资料库图片可通过「下载」选择本地目录，按节点重新获取原文件链接，保留原文件名和格式。HEIC 的 PNG 预览及视图变换不参与下载。本地预览隐藏此项。

## 2. 当前结构

- `index.tsx`
  - 图片加载、缩放、平移、旋转、裁剪和 session adapter
- `style.ts`
  - 图片舞台、状态和裁剪选区样式
- `image-viewer-session.ts`
  - snapshot schema、payload 校验和边界归一化
- `image-viewer-session.test.ts`
  - snapshot 解析、绝对偏移降级和非法值测试
- [image-crop-overlay](../../src/features/file-viewer/components/image-crop-overlay/)
  - 裁剪交互和单图、图集共用的裁剪工具栏样式。裁剪状态不随会话恢复。

## 3. Viewer Session 契约

resource key 使用稳定账号 scope、`libraryId`、`node:<nodeId>` 和 `viewerKind=image`。签名 URL、HEIC 预览 URL 和本地临时路径都不进入身份。

Image snapshot schema version 为 1，只保存：

- `zoom`
- `offsetX` / `offsetY`
- `offsetRatioX` / `offsetRatioY`
- `rotateSteps`

不保存：

- 适配后的显示尺寸，由当前容器和图片宽高比决定
- 裁剪模式、裁剪范围和裁剪选区
- 拖拽、空格平移模式和鼠标锚点
- 右键菜单、loading、error
- HEIC 临时预览 URL

绝对 offset 用于同尺寸恢复和无可测容器时降级；比例 offset 用于真卸载后容器尺寸变化的恢复。恢复优先使用当前容器宽高乘以比例，比例不可用时才使用绝对值。

## 4. 恢复时序

公共 session restore 可能早于 `<img>` 完成加载。此时 adapter 只保存 pending snapshot，不能立即用旧图片尺寸计算视图。

恢复顺序是：

1. session adapter 校验 snapshot 并登记为当前资源的 pending restore。
2. URL 切换 effect 清理上一资源的运行态，但保留同一资源的 pending restore。
3. 图片 `onLoad` 记录原图尺寸，浏览器按容器大小排列图片。
4. 有同资源的待恢复快照时应用 zoom、offset 和 rotation。容器暂时没有尺寸时，等待最多六帧再使用快照中的绝对偏移。首次打开采用默认的 100% 适配。

用户主动执行“重置视图”会取消 pending restore，避免异步加载完成后把用户拉回旧现场。

## 5. 生命周期语义

- 普通 tab 失活：capture Warm snapshot，不重置图片变换。
- 工作区模式切换或真卸载：卸载前 capture，重新挂载并 ready 后恢复。
- reload：按 `reloadToken` 失效同资源旧 snapshot，再以默认 fit 打开。
- 关闭 tab：`closeBehavior=discard`，同时删除 snapshot 和对应 live adapter；旧组件 cleanup 不能重新写回。
- 资料库或 auth session 释放：由公共 runtime 统一清理。
- Cold：当前为 `none`，应用重启后不恢复普通图片现场。

## 6. 维护边界

- Viewer 本地 state 是运行时事实，registry snapshot 只是恢复副本。
- 不把变换状态上提到 `FileViewerContext`。
- 不为 Image 再建模块级 `Map` 或双写 cache。
- 新增可恢复字段时必须升级 schema 或保持向后兼容，并同步更新解析测试。
- 新增临时资源时不能把 URL 写入 snapshot。

## 7. 验证方式

涉及 Image Viewer session 时至少验证：

1. 缩放、平移、旋转后切换文件 tab 再返回，现场不变。
2. `file-viewer -> tools/system -> file-viewer` 后现场恢复。
3. 真卸载重建后仍恢复现场。
4. 容器尺寸变化后平移位置按比例合理恢复。
5. reload 后回到默认 fit，不恢复旧变换。
6. 关闭 tab 再打开回到默认 fit，符合 `discard`。
7. 裁剪模式、右键菜单和 dragging 不被恢复。
8. HEIC 临时预览可以重新生成，snapshot 不依赖旧 URL。
9. 普通图片右键项的图标与动作对应，旋转后裁剪禁用，重置后恢复。菜单随图片链接变化、刷新和查看器失活关闭，裁剪中不打开右键菜单。
10. 适合窗口时双指滑动保持比例，放大后检查双轴移动和边缘停止。双指开合只改变图片比例，单指按住拖动仍可移动图片。检查旋转后移动边界和裁剪期间的手势锁定。
11. 从目录树打开高分辨率图片。慢速加载期间和加载完成后检查图片布局框、合成层和目录树的绘制。切到另一张图、缩小窗口再切回，100% 时整张图片应可见。裁剪副本仍应保留选区对应的原图分辨率。

## 8. 维护规则

出现 snapshot 字段、恢复时序、关闭语义、HEIC 资源策略或裁剪边界变化时，必须回写本文。


## 语言切换

图片菜单按动作 ID 分派重置、旋转、裁剪、复制链接和下载。打开菜单时根据当前语言显示动作。普通图片加载失败和 HEIC 准备失败以状态渲染错误提示，切换语言时在当前预览内更新。文件名、链接、裁剪副本的命名规则和当前图片变换按原有行为处理。
