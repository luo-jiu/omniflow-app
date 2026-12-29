# Upload Center (Step 1)

## 目录约定

- `model/upload-task.types.ts`
  - 只放类型、枚举、事件定义。
- `model/upload-task.state-machine.ts`
  - 单任务状态机（纯函数、不可变更新）。
- `model/upload-task.store.ts`
  - 任务集合管理（入队、分发事件、汇总统计）。
- `model/upload-task.scenario.ts`
  - 本地验收场景（纯内存，不依赖后端）。
- `engine/upload-manager.ts`
  - 上传引擎（队列、并发、取消、重试、事件回调）。
  - `createBatch()` 同时返回 `done`（逐任务结果）和 `terminal`（`completed / failed / cancelled / unknown`）；需要决定是否清理本地暂存时必须使用 `terminal`，不能只看单个任务的中间状态。
- `services/upload-delivery-adapter.ts`
  - 冻结资料库交付目标（`libraryId / parentId / fileName / relativePath`），并把旧批次结果兼容归类为统一 delivery terminal。
  - 浏览器下载、资源捕捉等异步交付入口应在创建 UploadManager batch 前生成一次 frozen target，避免 workspace 或资料库切换后把同一暂存文件改投到新目标。
- `engine/upload-manager.scenario.ts`
  - Step 2 验收场景（并发与事件推送）。
- `services/upload-session.api.ts`
  - 直传 MinIO 7 端点的 fetch 包装（`init / parts/sign / parts(GET) / renew / complete / complete/status / abort`）。
  - 401/404/410 错误语义统一映射；执行器层调用，UI 不感知。
- `services/upload-direct.ts`
  - `runDirectUpload` 管理 init、签名、分片交付、complete、核对、心跳及取消。单批最多签名 4 片，文件与捕捉流共享会话。
- `services/upload-parts.ts`
  - 普通文件按路径和范围交给主进程；浏览器可提供 `sendPartBatch` 接管每批字节的发送。两者都需按会话计划回传各片 ETag。
  - M3U8 管道输出可提供 `sendStreamPart`，逐片回传实际字节数、ETag 和末片标志。只有此模式允许初始化长度为零，完成时仍要校验正数总长度。
  - 由 `UploadManager.defaultExecutor` 和 `uploadLocalPathAndCreateNode` 共用同一条链路。
  - complete 结果不确定时抛出 `UploadCommitUnknownError` 并保留 session；禁止自动 abort 或重复上传。
  - 详见 `omniflow-app/docs/upload-direct-architecture.md` 与 `omniflow-go/docs/architecture/upload-direct-design.md`。

## 与 Agent 产物上传的边界

- 本模块管理普通本地文件和浏览器流式入库，包括 `UploadManager.defaultExecutor` 和直接调用 `uploadLocalPathAndCreateNode` 的保存入口。资料库左下角的「上传中心」还提供复制和存储迁移列表，这两类任务的进度由服务端提供，见[上传工作区与传输任务](../../../docs/transfer-center-architecture.md)。
- `media.extractAudio` 生成的 sealed artifact 不进入 UploadManager 队列，也不调用 `runDirectUpload`。它通过唯一的 `agent:media:artifact:upload` IPC 交给 Electron main，由 `electron/service/agent/agent-media-artifact-upload.ts` 全程持有账号复验、init、sign、最多 4 路 PUT、complete、reconcile 和 abort。
- Renderer 只能提交 artifact ID、认证凭据和 execution / owner 身份；上传目标来自 main 冻结的 `executionInput`。artifact 物理路径、签名 URL、upload session、part 和 ETag 不得进入上传中心状态或通用 `UploadTaskInput.filePath`。
- Agent 上传使用 `committed / uncommitted / commit_unknown` 三态以及 main-only 一次性 fallback grant；这些结算语义不并入 UploadTask 状态机，避免上传中心和 Agent Broker 出现双 owner。

## 代码规矩

1. 状态机必须保持纯函数，不得直接发请求。
2. 所有状态变化统一通过 `UploadTaskEvent` 驱动。
3. 非法状态流转必须抛错，避免静默失败。
4. UI 层只能调用 `UploadManager` / store 暴露的方法，不直接改任务对象。
5. Step 1 阶段不做后端依赖，不做断点续传协议。
6. 上传记录清理只移除内存任务记录，不删除远端文件；排队、上传中、暂停任务不能被清理。
7. complete 一旦发出，只有明确 `4xx` 才按确定失败清理；网络错误、`408 / 429 / 5xx` 必须先 reconciliation，仍不明确时保留 session。

## Step 2 扩展位

- 上传引擎仅消费状态机，不允许直接改任务对象字段。
- 自动导入在接收文件前记录当前账号和服务端。每次开始或重试时校验会话。清理暂存文件的 `afterCommit` 随任务保留，只有拿到有效入库回执才执行。首次失败或结果不明时保留原件。
- `UploadTaskInput.storageProvider` 是用户在上传确认 overlay 中选择的目标 provider 别名，只由上传执行器透传给后端，不进入状态机派生逻辑。
- 目录树上传在确认弹框内重新探活。失败时保留同一批文件和目标，成功结算后才创建任务并使用已验证的 provider。
- `UploadTaskInput.conflictPolicy` 由调用方按上传来源提供，执行器在提交时透传给后端，失败重试沿用原任务参数。浏览器下载入库使用 `auto_rename`。
- 媒体处理成品入库时，上传会话用 `strictParent` 锁定选定目录，目录失效时返回错误。同一目录内的同名成品由服务端在创建节点的事务中自动追加序号。
- 浏览器下载列表持有暂存文件或捕捉任务以及重试入口，通过 `retryInUploadCenter: false` 告知上传中心该批次由调用方处理重试。两处界面显示同一笔上传的进度。下载列表只有拿到有效节点回执才显示「已存入资料库」。
- [Chrome 图片收集](../../../docs/chrome-image-collector.md)通过 `UploadTaskInput.clientOperationId` 和 `verifyDestination` 把原操作号与目标核验要求传给直传执行器。保存使用 `strictParent` 和 `auto_rename`，上传中心禁止重试。结果不明时，收集队列可用原操作号、上传 ID、对象键和大小核对，临时图片在本次尝试结束后释放。核对成功只刷新原目录及侧栏结果，已结束的上传尝试记录不追改。
- 若未来支持断点续传，可新增 `sessionId/chunkIndex` 字段，但不破坏当前事件模型。
- `UploadTaskEvent.PROGRESS` 的数据来源对 UI 透明：本地文件由 Electron 主进程推送每片字节进度，浏览器流通过分片回执累计，事件契约不变。
## 提交阶段回调

`runDirectUpload` 和 `uploadLocalPathAndCreateNode` 支持可选 `beforeCommit`：所有分片上传完成后、调用 complete 前等待回调，回调失败或取消时不提交节点。Agent 用它确认 Run 仍有效并开启提交回执等待；不改变其他上传入口的默认行为。complete 不确定错误继续使用 `UploadCommitUnknownError`，已返回但无法解析的节点回执使用 `UploadReceiptError`，调用方不能将其判断为未提交。

视频工具将产物入库时，任务携带启动时选定的资料库、目录和存储桶。上传执行器在每次开始或重试时调用任务的 `beforeStart`，工具在提交前再检查同一账号会话和仓库释放信号。普通切库期间上传继续，显式释放所属工作区时取消其未完成的暂存上传。
