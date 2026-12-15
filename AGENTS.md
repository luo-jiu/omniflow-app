# OmniFlow 桌面端

小步修改，沿实际调用链核对页面、状态、API 和 IPC。开发、调试和截图不得使用第一个资料库。多仓库联调遵守工作区资料保护规则。

## 修改时

- 页面做编排，业务逻辑归 feature，共享组件保持通用。HTTP 和 IPC 走 service / preload。不要给同一状态增加第二个来源。涉及跨层、窗口或状态归属时查[架构基线](docs/frontend-architecture-baseline.md)对应章节。
- 按改动查[专题索引](.agent-docs/frontend-handoff.md)，无需顺序通读。界面优先复用共享组件及主题变量，分段切换用 `SegmentedControl`。改排版、控件或主题查[显示规范](docs/ui-display-readability-baseline.md)，图标查[小尺寸规范](docs/small-icon-rendering-guidelines.md#1-图标基础风格)。
- 产品文案、菜单、悬停与读屏提示、错误反馈在同一改动交付全部支持语言。新增语言补齐既有入口。按[国际化交付要求](docs/internationalization.md#日常开发的交付要求)验证真实界面。
- 触及预览关闭或播放时遵守[媒体契约](docs/media-hub-contract.md)。关闭文件页签经 `FileViewerContext` 释放媒体，网页媒体绑定原文档。
- 内置 Agent 的执行、权限和持久化由 main 持有。改执行或 UI 时分别核对[架构](docs/built-in-agent-architecture.md)与[展示契约](docs/built-in-agent-ui-contract.md)涉及的边界。改本机命令、暂存或回传再查 [Shell](docs/built-in-agent-shell-architecture.md)。不把目标设计当作可用权限。

## 验证与交付

- 常规代码改动运行 `npm run check`，检查范围见 [package.json](package.json)。开发服务和构建共享部分产物，避免并发覆盖。
- 交互、布局、浏览器、预览、上传等按[验证矩阵](docs/frontend-validation-matrix.md)选受影响的主路径和边界路径。报告实测结果，缺少构建或人工验收时说明原因和风险。
- 行为、契约、状态归属或交付方式变化时，按[文档约定](.agent-docs/frontend-documentation-standard.md)同步修订对应专题。
