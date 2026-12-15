# 桌面端架构与状态归属

## 运行入口

从 [main](../src/main.tsx)、[App](../src/App.tsx) 和[路由表](../src/router/index.tsx)看 Provider 顺序、受保护页面与重定向。不能仅凭本地 token 挂载工作区。登录恢复先启动会话运行时，退出或 401 时释放旧工作区，避免异步结果写入下一个账号。资料库还需要通过访问锁。

`/upload-center`、`/transfer-center` 是历史入口。深链由[传输中心导航](../src/modules/transfer-center/navigation.ts)转向库内工作区，没有有效资料库 ID 时回到列表。

## 分层与生命周期

- `views` 编排页面与路由，`features` 持有领域交互，`components/ui` 提供通用控件。`service` 封装协议与错误映射。依赖检查及已知边界见[工程检查](../tools/architecture/)和 [ESLint 配置](../.eslintrc.cjs)。
- 窗口、下载、浏览器视图、文件系统、主进程任务及其清理由 Electron 持有。平台差异收口在 [electron/platform](../electron/platform/) 和 [src/platform](../src/platform/)。共享窗口生命周期与最小尺寸见 [main](../electron/main.ts)。
- 修改最小尺寸时实测目录树、工具栏、上传确认、属性弹窗和浏览器。主壳保持 100% 缩放，缩放命令交给活动网页或查看器，防止原生视图与 DOM 命中区域偏移。

## 状态所有权

| 要改的事实 | 持有者与不能混淆的边界 |
| --- | --- |
| 语言、主题、用户偏好 | [语言](internationalization.md)与[外观](appearance-system.md)分别决定有效快照。跨设备设置经 SyncedUserPreferencesProvider 串行保存。本机目录、窗口坐标、缓存路径不写入同步偏好。 |
| 工作区模式、浏览器输入和当前页签 | [工作区状态](../src/features/library-workspace/workspace-state.ts)负责页面选择，恢复缓存不持有另一套业务事实。首次进入和切换行为见[工作区](library-detail-workspace.md)。网页文档、下载、资源捕捉由[主进程](embedded-browser-architecture.md)持有。 |
| 文件树与预览 | [树和预览](file-explorer-file-viewer-boundary.md)分开管理节点、标签与阅读现场。缓存失效、草稿和关闭按[查看器会话](viewers/viewer-session-state.md)处理。 |
| 播放与浮窗 | 主窗的 [MediaRegistry](../src/contexts/media-registry.singleton.ts) 是模块单例。播放器服务及网页文档桥注册，组件订阅。切路由、隐藏、关页签含义不同，见[媒体契约](media-hub-contract.md)。 |
| 上传和保存 | [任务状态机](../src/modules/upload-center/README.md)管理队列，文本、字幕和歌词保存可走[非队列直传](upload-direct-architecture.md#8-文本另存为--字幕保存的特例)。提交结果未知时不能自动重传或清理。 |
| AI 服务、内置 Agent | [服务档案](ai-service-architecture.md)由 main 管理，编辑草稿不长期保留明文。main 冻结运行连接并独占执行、权限、会话与记忆，renderer 消费[受控投影](built-in-agent-ui-contract.md)。审批、提交、刷新是不同事件，详见[执行架构](built-in-agent-architecture.md)。 |
| 插件与工具 | [工具区](tools-workspace.md)管理本地交互状态。插件安装与权限归宿主，查看器只拿获准的资源。手动命令和工具工作区分别见 [M1](plugin-system-m1-manual-commands.md) 与 [M2](plugin-system-m2-tool-workspaces.md)。 |

## API 与 IPC

- HTTP 入口在[请求层](../src/service/request/)。统一处理鉴权、401、请求编号及错误字段。小型二进制资源需限制响应字节，迟到的 401 不能清除已切换的账号。错误标识与人读文本分开，见[错误兼容契约](internationalization.md#桌面进程与数据边界)。
- 新增桥接时核对 [preload](../electron/preload.ts)、[Window 类型](../electron/electron-env.d.ts)、[IPC 注册](../electron/ipc/)与 renderer 调用方。运行时还要校验发送窗口、frame、参数、范围及会话，不向网页暴露凭据或通用执行能力。
- 网络地址、存储来源与 CSP 由 [Vite 配置](../vite.config.ts)生成，部署前核对[目标环境](current-deployment-topology.md)。

## 启动异常与隔离

先记录首个 Console 异常和失败资源。源码异常查堆栈，依赖 chunk 失效才用 `npm run dev -- --force` 刷新依赖。该命令不做类型检查。第三方旧渲染入口经[兼容层](../src/utils/react-dom-compat.ts)处理，应用代码继续使用 createRoot。

Vite 缓存和桌面产物的隔离范围见 [vite.config.ts](../vite.config.ts)。同一目录避免并发执行开发和构建。独立实例可用 `OMNIFLOW_USER_DATA_SUFFIX` 分开用户数据，不能靠删除账号会话、IndexedDB 或本机配置处理编译问题。
