# 直传 MinIO 上传链路（前端视角）

更新时间：2026-12-16
状态：已落地（与 `omniflow-go/docs/architecture/upload-direct-design.md` 配套）

普通本地文件和满足条件的浏览器资源共用 `runDirectUpload` 上传会话。服务端给出分片计划，主进程负责传输字节，渲染进程负责队列、签名和最终回执。Agent 生成的 sealed artifact 不进入上传中心，也不复用 Renderer 协调的 control plane；该例外由 Electron main 以单一事务持有，见下文。

## 1. 全链路一览

```
UploadManager.defaultExecutor / uploadLocalPathAndCreateNode
   │
   ▼
runDirectUpload (src/modules/upload-center/services/upload-direct.ts)
   │
   ├─ initUploadSession    (POST /api/v1/upload/init)         → uploadId / mode / partSize / totalParts
   ├─ heartbeat (≤8h)      (POST /api/v1/upload/:id/renew)    ← lease 续约
   ├─ 每批签名最多 4 片
   │    ├─ signUploadParts (POST /api/v1/upload/parts/sign)   → presigned PUT URLs
   │    ├─ 本地文件 → electronAPI.uploadPresignedPut(...)     → 按偏移读取
   │    ├─ 捕捉流   → sendPartBatch(...)                      → 复用浏览器响应
   │    └─ 两条路径共用 createPresignedPut                    → 主进程直传 MinIO
   ├─ completeUploadSession(POST /api/v1/upload/complete)     → node / 不确定结果
   ├─ reconcileUploadCompletion(GET /api/v1/upload/complete/status)
   │                                                    → unknown / uncommitted / committed(node)
   └─ on error / cancel:
        ├─ 上传文件发 uploadAbort，捕捉流触发 AbortSignal，等待在途 PUT 结束
        └─ abortUploadSession(uploadId)                       (DELETE /api/v1/upload/:id)

complete 一旦发出且结果不确定，不进入上述 abort 分支，保留 session 等待核对。
```

Agent `media.extractAudio` 产物使用独立链路：

```text
Renderer
  └─ agent:media:artifact:upload
       只提交 artifactId、认证凭据、execution / owner 身份
          │
          ▼
Electron main
  ├─ 从冻结 executionInput 读取 library / parent / provider / fileName / format / conflictPolicy
  ├─ 复验当前账号与冻结 owner
  ├─ init → sign → 每批最多 4 路 PUT
  ├─ complete → 必要时用独立 signal reconcile 同一 operation
  └─ 返回 committed / uncommitted / commit_unknown
```

main 从 `AgentMediaArtifactStore.withOwnedFile` 提供的同一个已验证 `FileHandle` 按显式 offset 读取；complete 前复验源身份。Renderer 不取得 artifact 物理路径、签名 URL、upload session、part 或 ETag，也不能为单次请求指定上传目标。控制面 API 基址由构建期 `__OMNIFLOW_API_BASE_URL__` 固定注入。

Store 的 `create(fileName, owner, {maxBytes})` 可由 main 收窄本次产物内容上限，省略时继续使用 2 GiB；预留按本次上限，不为小文本占满媒体额度。finalize 同时校验内容字节及向上取整到 4 KiB 的物理占用边界，最终仍按实际 allocated bytes 结算共享配额，不能用小正文掩盖过大 resource fork。1 MiB 内容边界、单字节超限及小文件末块分配已有自动回归。

## 2. 关键文件

| 文件 | 角色 |
|---|---|
| `src/modules/upload-center/services/upload-session.api.ts` | 7 个端点的 fetch 包装，统一 401/404/410 与 reconciliation 语义 |
| `src/modules/upload-center/services/upload-direct.ts` | `runDirectUpload` 共享流程：init → sign+PUT → complete + 心跳 + abort |
| `src/utils/uploadManager.ts` | 薄 executor 适配器：把 `UploadTaskInput` 翻译成 `runDirectUpload` 入参 |
| `src/features/file-explorer/services/file.api.ts::uploadLocalPathAndCreateNode` | 文本编辑器另存为 / 字幕保存等独立路径，**不进 UploadManager 队列**，直接调 `runDirectUpload` |
| `src/modules/upload-center/services/upload-parts.ts` | 核对分片计划、签名与 ETag，合并进度，选择文件或流式发送器 |
| `src/modules/upload-center/services/upload-owner.ts` | 在本地检查服务、账号与会话是否仍匹配，任务中不保存凭据 |
| `electron/ipc/file-upload.ts` | 按发送窗口登记、取消原生文件传输，页面释放时清理 |
| `electron/service/presigned-file-upload.ts` | 按请求范围从已打开的文件句柄读取，比较各片文件版本 |
| `electron/service/presigned-put.ts` | 文件与浏览器流共用的 HTTP PUT、超时、错误分类与响应检查 |
| `electron/preload.ts::electronAPI.uploadPresignedPut / uploadAbort / onUploadProgress` | 渲染进程→主进程契约 |
| `electron/service/agent/agent-media-artifact-upload.ts` | Agent sealed artifact 的 main-owned 事务：账号复验、init/sign/PUT/complete/reconcile/abort 与三态结算 |
| `electron/service/agent/agent-media-upload-control-plane.ts` | Agent main 侧受限 HTTP control plane；统一请求上限、认证与响应校验 |
| `electron/ipc/agent.ts::agent:media:artifact:upload` | Agent 产物唯一上传 IPC；不接收目标、签名 URL 或分片布局 |

## 3. 进度合并

服务端通过 [newUploadPlan](../../omniflow-go/internal/usecase/upload_session_parts.go) 选择单次 PUT 或 multipart。16 MiB 以内使用单次 PUT，更大文件按配置和文件大小确定片长。客户端使用本次会话返回的 `partSize`、`totalParts`，校验分片数与文件大小吻合，最多 10,000 片。每批最多签 4 片，尾片只取剩余字节。缺号、重号、空 ETag 都不能提交。multipart 回执按编号排序，单次 PUT 的 complete 保留空数组。

文件上传每片以 1 MiB 高水位读取，每 80 ms 至多推送一次进度，拿到回执补齐末次进度。渲染进程仅维护当前批次每片的进度，按正增量累计。迟到、重复、跨会话和重试回退不会抬高计数。浏览器流以发送器返回的成功分片更新入库进度。

## 4. 心跳与续约

间隔按 init 返回的剩余租期除以三计算，限制在 1 分钟至 8 小时。签名与查询分片也会续期。发起下一批或确认提交时复核原服务和原账号会话。旧会话迟到的 401 或 423 不会注销新账号或触发新工作区的权限复查。控制请求有独立超时，complete 超时按结果未知处理。

## 5. abort 双层语义

普通文件由主进程按工作区文档和上传 ID 登记，导航离开或进程退出即中止，原工作区路由切换保留传输。取消或任一分片失败时，文件执行器调用 `uploadAbort`，浏览器发送器监听 `AbortSignal`。等待正在发送的请求结束后才调用后端 DELETE，避免对象存储仍在写入。正在等待签名时取消无需等待签名返回，迟到的签名不能启动新 PUT。账号或服务切换时禁止用新身份清理原会话，由服务端按租期回收。

文件与缓存完整的分片可对临时连接错误或暂时不可用的存储响应重试两次。签名失效、跳转、缺少 ETag、文件变化均不重试。每片读取前后比对设备、文件编号、大小和时间戳，各片还需来自同一文件版本。这是文件变化检测，不能提供原子快照。PUT 仅接受 2xx 和非空 ETag，响应正文直接丢弃，未把签名或存储错误正文带回上传记录。

## 6. complete 幂等与结果核对

- 每次 `runDirectUpload` 在 init 后生成稳定 `clientOperationId`，同一次 complete 与 status 查询复用该值。
- complete 已发出时停止接受取消。网络错误、无效节点回执、`408 / 429 / 5xx` 时调用 `reconcileUploadCompletion`；状态为 `committed` 时直接恢复后端保存的 node。
- status 为 `unknown / uncommitted` 或 status 查询本身失败时，抛出带 `uploadId / clientOperationId` 的 `UploadCommitUnknownError`，并禁止自动 abort 和上传中心直接重传。
- `404 / 410` 与其他明确 `4xx` 是确定失败，仍走普通清理路径。
- 后端 committed 回执保留 7 天；重复 complete 不会创建第二个 node。旧客户端未传 operation ID 时由后端按 upload ID 生成兼容身份。
- 普通 `runDirectUpload` 仍以成功 node 或 `UploadCommitUnknownError` 表达结果；它不承担 Agent 的三态与本机兜底决策。
- Agent main-owned 链路显式返回 `uncommitted / commit_unknown / committed`，每个返回分支携带稳定 operationId。main 可在上传前冻结 UUID 或 64 位小写十六进制 ID 并经 input.operationId 传入；省略时沿用 artifact/owner/target 的既有稳定摘要。`onSettlementStarted(operationId)` 在即将调用 complete 时通知宿主，旧无参数回调仍兼容；沙箱或任意 renderer 不可借此指定身份。complete 或 reconcile 返回有效正整数 `node.id` 与非空 `node.name` 才能判定原媒体接口的 `committed`；新业务适配必须另验目标库、父目录、名称和格式等冻结事实，不能仅靠此最小 node 投影。`committed` 与 `commit_unknown` 一旦形成，随后本地 FileHandle 退出复验或 lease 清理异常只能触发本地产物隔离，不能把禁止盲目重试的结算降级成普通 IPC 失败。
- complete 已发出后，status 任何非 committed 值及查询失败都保留 session 并返回 commit_unknown，不自动 abort。尤其旧后端的 uncommitted 可能只表示 pending 的在途 complete，不能据此另建上传或允许本机兜底。直接 complete 返回明确 4xx（排除 408/429）仍沿用确定未提交及清理路径。当前 Go status 已将 pending 改为 unknown，命中当前 actor 的回执后还需现有 library read 权限；撤权 403 是核对失败，不能反证旧提交没发生。
- 上传回执保留 7 天，跨重启查询使用同一 actor 的当前凭据及 operationId；ID 可在 init 前由宿主生成，但后端在 complete 认领前还未将其绑定，过期/未命中均 unknown。查询返回的是提交时 node 快照，不能作为节点此后未移动或改名的证明。
- Agent 只有收到 main 显式返回的 `uncommitted` 才登记一次性本机兜底 grant；`committed`、`commit_unknown`、Renderer 未取得结构化结果的普通 IPC 错误、错误 sender 和重放都不能触发 Save As。grant 绑定具体 artifact、execution、窗口、Session 和 Run。critical settlement 只在即将调用 complete 时开启，不覆盖上传数据阶段。

## 7. 浏览器捕捉与存储选择

浏览器从响应头或有界缓冲确定长度后，可在同一上传队列提供 `sendPartBatch`，目标仍是入队时冻结的资料库、父目录与存储桶。发送器只接收当前批次的签名与字节范围，返回 ETag；不接管创建节点、对账和续约。适用条件、内存与暂存边界见[内置浏览器](embedded-browser-architecture.md)。

M3U8 管道输出的总长度在转封装结束后才能确定。调用方提供 `sendStreamPart`，初始化时明确传入 `streaming: true`、`fileSize: 0`、固定存储桶和 `strictParent: true`。服务端需明确返回流式 multipart 会话和分片大小。每次只签下一片，收到末片标志后用已确认的实际总字节数和有序 ETag 列表完成提交。默认每片 16 MiB，最多 10,000 片。非末片必须为整片，末片不能为空。普通文件仍须给出正数长度。若服务端明确拒绝此模式，在消费媒体前转回本地暂存。存储错误或提交结果不确定时沿用原有清理、对账规则。捕获面板的文件和 M3U8 即使切换到本地暂存，再次入队也要保留原目标目录并使用 `strictParent: true`。

`UploadTaskInput` 支持可选的 `conflictPolicy`，由默认执行器透传至 complete。目录树对网页拖拽暂存的文件设置 `auto_rename`，文件名由后端分配。未指定冲突策略的调用方采用后端默认行为。

存储配置页和 `fetchProviders()` 需要透传 provider 的 `publicEndpoint` 字段。该字段用于后端生成前端 / Electron 可直接访问的 MinIO 预签名 URL，不进入 `UploadTaskInput`，上传任务仍只传 `storageProvider` alias。

调用入口见[资源导入](../src/features/embedded-browser/resources/hooks/useResourceImportToLibrary.ts)、[下载导入](../src/features/embedded-browser/downloads/hooks/useEmbeddedBrowserDownloadImport.ts)、[自动导入](../src/features/file-explorer/auto-import/runner.ts)和[目录上传](../src/features/file-explorer/components/directory-tree/hooks/useDirectoryUpload.ts)。

## 8. 文本另存为 / 字幕保存的特例

文本编辑器“另存为”、字幕和 [QQ 音乐歌词保存](../src/features/tool-workspace/qqmusic-lyrics.service.ts)通过 `uploadLocalPathAndCreateNode` 走直传，但**不进 UploadManager 队列**，避免在上传中心 UI 出现“1 个文件正在上传”的体验干扰。它们直接调 `runDirectUpload`，不发 `UploadManagerEvent`。

`conflictPolicy='auto_rename'` 在 `runDirectUpload({ conflictPolicy })` 中透传到 `complete` 阶段。

文本另存为和助手新文件显式固定父目录，并在读取暂存信息前后检查发起方。仅这两个入口对初始化、完成和结果核对启用严格回执验证，禁止跟随重定向。完成和查回都校验同库、同父目录、合法文件 ID、文件大小以及初始化取得的对象键。响应不明时只按同一操作号核对，禁止用目录中的同名文件认领。另存为允许同目录自动改名，助手新建保持同名报错。现有服务端支持 `strictParent` 但初始化时不回显。若服务端明确返回 false 则停止发送，缺省仍兼容。更早服务端可能忽略严格父目录，此时只能拒绝错误位置的回执，不能保证未在库根生成文件。字幕、歌词和普通队列仍使用原有规则。

## 9. 旧调用迁移

上传会话走 [upload-session.api.ts](../src/modules/upload-center/services/upload-session.api.ts)。原上传任务与节点创建改用 [runDirectUpload](../src/modules/upload-center/services/upload-direct.ts)，限额在 init 校验。主进程用 `http:upload:presigned-put` 直传并推送进度，渲染进程不再代理字节或轮询进度。

`http:upload:formdata` 保留：仅服务于头像这类小文件、走后端 `POST /api/v1/files/upload` 代理保存。

## 10. 维护验证

[上传会话测试](../src/modules/upload-center/services/upload-direct.test.ts)验证文件与流的分片、进度、取消和对账。[会话接口测试](../src/modules/upload-center/services/upload-session.api.test.ts)检查响应状态和账号切换。[文件 PUT 测试](../electron/ipc/file-upload.test.ts)用回环 HTTP 与临时文件覆盖重试、变更检测、跨窗口取消隔离及错误响应。真实存储连通性、跨平台文件系统、批量性能和界面仍需按[前端验证矩阵](frontend-validation-matrix.md#35-上传中心)单独验收。

2026-12-16 隔离对比使用 65 MiB 合成输入，源和本机 HTTP 接收端各按 48 MiB/s 限速。两条路径都传 4 个 16 MiB 分片和 1 个 1 MiB 尾片，各运行三次，逐片 SHA-256 均与输入一致。先完整写入临时文件再调用 `putFilePart` 的中位耗时为 2.726 秒，直接使用 `CaptureUploads` 为 1.753 秒。首个 PUT 分别约在 1.37 秒和 0.34 秒到达，这说明下行和上行可以重叠。测试只覆盖数据传输，未计入登录、签名、合并对象与创建节点的时间。实际收益受网络和存储影响。

[源站范围与缓存测试](../electron/service/embedded-browser/processing/capture-delivery.test.ts)覆盖缺少长度、部分响应、断流、版本变化和取消。[队列联测](../src/features/embedded-browser/workflows/capture-stream-delivery.test.ts)覆盖长时间排队、更换账号、签名失败和提交回执不明。隔离 Electron 回环测试用 6 GiB 加 737 字节的输入，源站写出 34,603,117 字节后断开，第二次请求从相同偏移开始。385 个分片的 SHA-256 全部吻合，未走文件暂存分支。该测试使用本地模拟源站和存储端，不包含真实资料库。
