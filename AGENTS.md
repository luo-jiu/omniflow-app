# OmniFlow App Agent 规范

## 项目说明

`omniflow-app` 是 OmniFlow 的前端桌面客户端，基于 React、TypeScript、Vite 和 Electron。项目核心目标是：在保持用户黑盒行为、API / IPC 契约、状态所有权和 Electron 边界稳定的前提下，持续沉淀清晰、可维护、可验证的前端能力。

### 入口

- 应用入口：`src/main.tsx`
- 根组件：`src/App.tsx`
- 路由：`src/router/`
- 页面：`src/views/`
- 业务域：`src/features/`
- 通用组件：`src/components/`
- 全局上下文：`src/contexts/`
- 请求封装：`src/service/request/`
- 上传中心：`src/modules/upload-center/`
- Electron preload：`electron/preload.ts`
- Electron 主进程能力：`electron/service/`

### 权威文档

`.agent-docs/`、`docs/` 和少量模块内 README 是本项目的**外部长期记忆**。Agent 在修改相关代码前必须优先查阅对应文档，不能只凭组件名、变量名或当前局部实现推断边界。

- 前端 review 标准：`.agent-docs/frontend-review-standard.md`
- 前端交接说明：`.agent-docs/frontend-handoff.md`
- 前端文档规范：`.agent-docs/frontend-documentation-standard.md`
- 前端架构基线：`docs/frontend-architecture-baseline.md`
- [产品国际化规范](docs/internationalization.md)规定日常功能的翻译与验收要求。存量英语迁移进度见[派工与验收清单](docs/internationalization-rollout.md)。
- 插件系统与主题扩展方针（长期方向、阶段路线与验收标准，非已实现能力）：`docs/plugin-system-and-theming-policy.md`
- 插件化实施计划（调研依据、批次依赖、迁移与验收门槛；推进时核对批次状态）：`docs/plugin-system-implementation-plan.md`
- 内置外观系统（主题 owner、账号本机存储、目录图标、CodeMirror 与 overlay 快照）：`docs/appearance-system.md`
- 当前部署拓扑与运维交接：`docs/current-deployment-topology.md`
- 桌面平台适配专题：`docs/desktop-platform-architecture.md`
- 桌面自动更新专题：`docs/desktop-auto-update.md`
- macOS 个人签名与发布：`docs/local-macos-signing-and-release.md`
- 显示与可读性基线：`docs/ui-display-readability-baseline.md`
- Embedded Browser 专题：`docs/embedded-browser-architecture.md`
- Cat Catch 全面重构与完成契约：`docs/cat-catch-full-migration-execution-plan.md`
- Cat Catch 总览与迁移地图：`docs/cat-catch-overview-and-migration-map.md`
- Cat Catch 同步维护指南：`docs/cat-catch-sync-maintenance-guide.md`
- Overlay 窗口专题与迁移规范：`docs/overlay-window-architecture.md`
- Library Detail 工作区专题：`docs/library-detail-workspace.md`
- 文件树与预览边界：`docs/file-explorer-file-viewer-boundary.md`
- 内置类型与归档模式：`docs/built-in-type-and-archive-mode.md`
- Viewer 映射专题：`docs/file-viewer-and-archive-viewer-map.md`
- Viewer 文档入口：`docs/viewers/README.md`
- MediaHub 契约（出声实体注册 / 浮窗 / tab 关闭释放）：`docs/media-hub-contract.md`
- 内置 Agent 架构（执行 / 持久化 / IPC / 安全）：`docs/built-in-agent-architecture.md`
- 内置 Agent Shell 目标架构（raw Shell / 权限 / Provider / 工作区桥）：`docs/built-in-agent-shell-architecture.md`
- 内置 Agent 宿主机执行契约（Codex-like host execution / context migration）：`docs/built-in-agent-host-execution-contract.md`
- 内置 Agent UI 契约（工作区 / 状态投影 / 受控交互）：`docs/built-in-agent-ui-contract.md`
- 前端验证矩阵：`docs/frontend-validation-matrix.md`
- 资源捕捉重构现状摘要：`docs/cat-catch-migration-audit.md`
- 上传中心局部说明：`src/modules/upload-center/README.md`

## 项目规范

### Review 规范

- 用户要求 review、代码审查、评审、检查改动、找风险时，必须先阅读并严格按 `.agent-docs/frontend-review-standard.md` 执行。
- Review 结论必须以 findings 为先，优先关注行为回归、状态双源、生命周期泄漏、热路径性能、Electron / IPC 边界、主题布局和验证缺口。
- 不得只做总结式 review；没有发现问题时，也必须明确写“未发现问题”，并说明残余风险或未验证项。
- 前端 review 中发现的通用规则缺口，应优先补充到 `.agent-docs/frontend-review-standard.md`，不要只写在一次性回复里。

### 开发规范

- 开始修改 `omniflow-app` 代码或文档前，必须先阅读：
  1. `.agent-docs/frontend-review-standard.md`
  2. `.agent-docs/frontend-handoff.md`
  3. `.agent-docs/frontend-documentation-standard.md`
- 涉及整体分层、状态 owner、API / IPC、Electron、工作区模式、文件树 / 文件预览、embedded browser、资源捕捉、上传或验证时，必须继续查阅对应专题文档。
- 涉及字号、排版、控件密度、目录树宽度、工具栏高度、弹框观感、亮暗主题可见性时，必须先阅读 `docs/ui-display-readability-baseline.md`。
- 新做界面直接复用通用组件和[容器圆角规范](docs/ui-display-readability-baseline.md#容器圆角与胶囊)。普通按钮、弹框和消息提示默认中圆角，展示图片用小圆角。页内分段切换和表头页签共用大圆角和中性选中底色。纯文字项间留白，选中项无描边。含图标的分段组在选项之间加居中短分隔线，紧凑纯图标组用胶囊外形。规范外使用小圆角或直角时，在样式旁注明原因。维护旧界面时将本次涉及的控件逐步对齐。
- 列表按[两种列表布局](docs/ui-display-readability-baseline.md#两种列表布局)选字段头，纯列表用底部分隔线，混排用灰底表头和中圆角容器。两者都用中圆角交替行。
- [界面文案](docs/ui-display-readability-baseline.md#界面文案)以精简、准确为主。保留完成操作所需的信息，次要说明按需查看。耗时操作先呈现界面，再在界面内显示状态。
- 新增或修改用户可见文案时，必须在同一功能改动中更新所有已支持语言的资源，并按[国际化交付要求](docs/internationalization.md#日常开发的交付要求)验证受影响入口。右键菜单、悬停提示、读屏名称和失败反馈也在范围内。
- 系统页签、导航、菜单和工具栏的通用图标统一使用目录树一级右键菜单的圆角线条风格（16px、1.25px 描边）。优先复用同一操作的共享轮廓。入口与选图顺序见[小尺寸图标清晰度规范](docs/small-icon-rendering-guidelines.md)。
- 涉及内置 Agent 的页面、组件、时间线、Composer、会话 / 记忆管理或 Tool 展示时，必须同时阅读 `docs/built-in-agent-architecture.md` 和 `docs/built-in-agent-ui-contract.md`；UI 改动不得新增 Session / Run / ToolRun / Workflow 状态源，也不得绕过受控展示协议直连执行能力。
- 涉及 Agent Shell、命令权限、本地进程、Run 工作区、日志或资料库暂存 / 回传时，必须继续阅读 `docs/built-in-agent-shell-architecture.md`；在其实现与双平台验收完成前，不得把目标设计写成当前能力，也不得直接向模型或 renderer 暴露 `AgentLocalProcessRunner`。
- 当前显示基线处于恢复 `100%` 页面缩放的迁移阶段；新页面和新模块必须先参考 `docs/ui-display-readability-baseline.md` 的最新结论，不能继续套用旧的 `16px` 最小字号硬规则。高频工作区控件允许使用更紧凑字号，但必须同时保证行高、截断、点击热区、主题对比度和 `Cmd/Ctrl+0` 下的可读性。
- 按当前前端依赖方向开发：

```text
views -> features -> components / hooks -> service / bridge -> backend or electron
```

- `views` 负责页面级编排、模式切换和路由落点，不承载底层通信细节。
- `features` 负责业务域状态编排和交互逻辑，不偷偷吞掉页面总控逻辑。
- `components/ui` 保持通用，不直接知道业务语义。
- `service` 收敛 HTTP、IPC、上传、认证头和错误映射，不反向拼页面状态机。
- `electron` 收敛窗口、浏览器视图、下载、文件系统、资源捕捉等宿主能力，不反向承担 renderer 页面编排。
- 不得在页面或通用组件中散落原始 IPC channel 名称或大面积直接调用 `window.electron*`。
- 优先小步、最小必要改造；不要为了“看起来整齐”扩大改动范围。

### 构建与验证规范

- 常规前端改动至少执行：

```bash
npm run lint
npm test
npm run build
```

- 涉及交互、工作区、文件树、文件预览、上传、embedded browser、资源捕捉、主题或布局时，必须按 `docs/frontend-validation-matrix.md` 补手工验证。
- 如果没有执行构建或手工验证，最终回复必须明确说明原因和未验证风险。

## 文档规范

> **重要提醒**：文档是 Coding Agent 的**外部长期记忆**。  
> 1. **开发前（Read）**：必须阅读相关文档，理解当前事实、边界和约束。  
> 2. **开发后（Write）**：必须评估是否需要创建或更新文档，让下一次维护不靠猜。

详细写法、目录归属和归档规则见：`.agent-docs/frontend-documentation-standard.md`。

出现以下任一情况时，必须更新相关文档：

- 新增或修改 API / IPC 契约、preload 暴露面、Electron 主进程能力
- 新增或修改状态 owner、工作区模式、资源捕捉、上传、文件树 / 文件预览边界
- 新增或修改主题、布局、安全区、浮层、拖拽交互
- 新增或修改构建、验证、发布方式

如果判断本次不需要更新文档，最终回复中要简短说明原因。

## 禁止事项

- 未阅读必读文档，不得修改 `omniflow-app` 下的任何代码或文档。
- 不得绕过前端规范修改 API / IPC 契约、状态所有权、Electron 边界、主题布局或验证门禁。
- 不得把工作区状态、文件预览状态、浏览器 tab 状态或资源捕捉状态做成多份 source of truth。
- 不得绕过 `docs/media-hub-contract.md`：资料库播放器由 `globalAudioPlayer` / `floatingVideoService` 注册，网页播放器由 `connectBrowserMedia` 按原网页文档注册。文件 tab 关闭释放必须经 `FileViewerContext.closeTab` / `closeTabByNodeId` 走 `releaseForTab`。
- 不得用项目 README 替代专题文档或规范文档。
