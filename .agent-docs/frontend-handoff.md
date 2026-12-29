# 前端专题索引

按本次问题选择一行。先读对应章节，旧设计稿只用于追溯决策。验证范围见[验证矩阵](../docs/frontend-validation-matrix.md)。

| 要确认的决策 | 从这里查 |
| --- | --- |
| 页面入口、状态归属、通信边界 | [架构基线](../docs/frontend-architecture-baseline.md)、[路由](../src/router/index.tsx)、[窗口与分屏](../docs/workspace-tab-windows-and-split-view.md) |
| 样式、主题、图标、界面文案 | [显示与可读性](../docs/ui-display-readability-baseline.md)、[主题基础](../docs/theme-foundation.md)、[外观系统](../docs/appearance-system.md)、[小图标](../docs/small-icon-rendering-guidelines.md)、[国际化](../docs/internationalization.md) |
| 切库、目录树、文件与归档 | [工作区](../docs/library-detail-workspace.md)、[树和预览边界](../docs/file-explorer-file-viewer-boundary.md)、[内置类型](../docs/built-in-type-and-archive-mode.md)、[查看器](../docs/viewers/README.md)、[媒体释放](../docs/media-hub-contract.md) |
| 属性标签清理、资料卡片与我的标记 | [实现范围与隔离验收](../docs/personal-activity-cards.md#本轮交付与验证) |
| 上传、下载和存储 | [任务模型](../src/modules/upload-center/README.md)、[直传与核对](../docs/upload-direct-architecture.md)、[传输中心](../docs/transfer-center-architecture.md)、[监测](../docs/resource-monitor-console.md) |
| 宿主窗口、浏览器和资源捕捉 | [桌面平台](../docs/desktop-platform-architecture.md)、[浮层](../docs/overlay-window-architecture.md)、[浏览器](../docs/embedded-browser-architecture.md)、[捕捉状态](../docs/cat-catch-migration-audit.md)、[同步](../docs/cat-catch-sync-maintenance-guide.md) |
| 外部浏览器收集与资料复用 | [Chrome 图片收集安装与使用](../docs/chrome-image-collector.md)、[Chrome 扩展联动提案](../docs/chrome-extension-integration-proposal.md)（讨论稿，含现有拖拽边界） |
| Agent 的数据、权限与展示 | [执行与持久化](../docs/built-in-agent-architecture.md)、[展示](../docs/built-in-agent-ui-contract.md)、[上下文](../docs/agent-model-context-and-reliability.md)、[工具执行](../docs/agent-run-reliability.md) |
| 操作宿主、命令和焦点 | [执行契约](../docs/built-in-agent-host-execution-contract.md)、[Shell](../docs/built-in-agent-shell-architecture.md)、[窗口操作](../docs/agent-computer-use.md#当前能力与阶段结论) |
| 工具工作区与扩展 | [工具](../docs/tools-workspace.md)、[模型服务](../docs/ai-service-architecture.md)、[插件 SDK](../packages/plugin-sdk/README.md)、[插件计划和验收索引](../docs/plugin-system-implementation-plan.md) |
| 部署和发布 | [拓扑](../docs/current-deployment-topology.md)、[更新](../docs/desktop-auto-update.md)、[签名和发布](../docs/local-macos-signing-and-release.md) |
