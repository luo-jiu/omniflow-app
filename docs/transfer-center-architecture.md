# 资料库上传工作区与传输任务

## 传输类型

从资料库左下角打开「上传」，在同一个工作区切换三个分段。

- **上传**展示上传队列、进度和重试操作。
- **复制**展示本人与当前资料库相关的可读复制任务，也能从进度或回执链接打开其中一项。
- **存储迁移**按当前资料库加载迁移任务，展示进度并提供取消操作。

任务链接使用资料库路径，`tasks` 可取 `upload`、`copy` 或 `migration`。例如 `#/libraries/3?tasks=migration` 会打开资料库 3 的存储迁移列表。旧 `/upload-center` 和 `/transfer-center` 书签携带有效 `libraryId` 时转到对应资料库的上传工作区，复制链接保留单项参数，旧 `processing` 分段回到「上传」。缺少资料库上下文时转到资料库选择页。

状态和操作按原有任务枚举选择翻译，统计、速率和百分比使用当前语言格式。上传的「清空已结束记录」清理任务记录。资料库回收站的「清空回收站」永久删除当前资料库中的已删除项目。复制和迁移记录的任务名称、存储桶原名、对象键和历史诊断按服务端值展示。

## 模块边界

```
src/modules/transfer-center/
  services/migration.api.ts    # 存储迁移客户端
  services/copy-task.api.ts    # 复制进度与回执
  components/CopyTaskList.tsx  # 复制列表与单项详情
  components/MigrationTaskList.tsx  # 当前库的迁移列表、进度和取消操作
src/modules/upload-center/     # 上传队列、引擎和列表
src/features/file-explorer/components/migration-dialog/  # 入队对话框
```

## 状态来源

| Tab | 数据源 | 更新机制 |
|---|---|---|
| 上传 | `UploadManager` store | `subscribe()` 320 ms 节流，事件驱动 |
| 复制 | 后端 `GET /copy-tasks?visibleOnly=true` | 打开时获取，前台约 1.1 秒轮询，重锁立即丢弃旧列表 |
| 存储迁移 | 后端 `GET /migration/tasks?libraryId=N` | 打开分段时读取，挂载期间每 5 秒更新，取消后重新查询 |

迁移状态由后端维护。收起上传工作区、切换分段或离开资料库后，已入队的迁移继续执行。列表区分加载中、没有任务和查询失败。切库、账号变化或重新上锁时丢弃旧结果，再按新的访问范围读取。

迁移进度条按已传字节占总字节的比例显示，单文件也随轮询更新。总大小为零时按已完成对象数显示。目标校验和引用切换完成后才显示 100%。取消后保留已完成、失败及跳过的对象数。旧记录若同时有完成或失败的终态和用户取消标记，保留该终态，在计数旁显示「曾请求取消」。实际错误仍按服务端诊断显示。

## 浏览器入库缓冲

「浏览器设置 → 性能 → 入库缓冲上限」只管理支持边下载边入库的传输缓冲。所有窗口按需共享[主进程缓冲池](../electron/service/embedded-browser/processing/transfer-buffer-pool.ts)。常规本地上传、网页自身内存和媒体工具的工作目录分别管理。

默认[按物理内存计算](../src/shared/browser-transfer-buffer.ts)。切换到自定义时从当前推荐值开始，选择自动即可恢复。调整值随[本机账号偏好](../src/features/tab-memory-saver/preferences.ts)保存，其他窗口同步读取。调小上限时允许已借出的块用完并归还，新申请受新上限约束。回归时在两个窗口分别调整和恢复，检查刷新后选项保留、换账号后互相独立。

同页的「M3U8 视频入库」单独控制[点播视频的封装方式](embedded-browser-architecture.md#M3U8-点播流式入库)。智能模式可处理时间对齐且都带初始化段的音视频双轨，优先节省磁盘模式还尝试不带初始化段的独立音轨。单次任务开始后保留原选项。流式任务与普通文件共用缓冲上限，按需为媒体输入预留空间，保证还能上传整片。内存紧张或没有合适的预留空间时使用本地暂存。该上限只统计应用管理的传输缓冲，FFmpeg 进程和网络栈也会占用内存。

## 入队链路

1. 在文件树右键选择「迁移到其他存储」。单个文件、文件夹和混合选区都可以迁移。目录树固定这次选择的起点，选中父目录时合并其下同时选中的节点。
2. 弹框使用共用的 `StorageProviderSelect` 和服务目录。多选时可展开选区查看各项名称，所有项目共用一个目标存储。
3. 每个起点分别读取文件分布与物理对象分布。文件分布按服务与桶汇总，引用同一对象的文件分别计数。单个起点可显示去重物理对象数及总大小。选区内的起点可能共享对象，多选的准确对象数取自服务端批量回执。文件分布加载失败时仍可使用完整的物理对象统计。对象统计不完整或无可迁移对象时禁用提交；全部对象都在同一服务时禁用该目标。
4. 单个起点沿用 `POST /migration/tasks`。多个起点一次提交至 `POST /migration/tasks/batch`，服务端在整批范围内去重并原子入队。只有贡献待迁移对象的起点生成任务。成功后按服务端返回的 `plannedObjects` 提示并关闭弹框。批量提交回执不明时提示在「上传 → 存储迁移」中核对，客户端不会自动重发。
5. 迁移进度按任务展示在当前资料库的「上传 → 存储迁移」。该列表按账号和资料库筛选，并保留已结束的任务。

## API 契约

`migration.api.ts` 提供以下调用。

```
enqueueMigration(req, {dryRun?}) → EnqueueMigrationResult
enqueueMigrationBatch({libraryId, rootNodeIds, targetProvider}) → {tasks, plannedObjects, plannedBytes}
listMigrationTasks({libraryId?, status?, limit?}) → MigrationTask[]
getMigrationTask(taskId) → MigrationTask
listMigrationTaskItems(taskId) → MigrationTaskItem[]
cancelMigrationTask(taskId, {dryRun?}) → void
getStorageDistribution(libraryId, nodeId) → StorageDistributionEntry[]
```

请求统一走 `electronAPI.fetch`（主进程，避免 CORS）；响应通过 `unwrapData` 统一解包 envelope（含 dryRun 嵌套层）。

## 复制操作

「查看进度」和「核对这次复制」都指向源库的 `#/libraries/:id?tasks=copy`，携带操作 ID 和目标库 ID。工作区据此打开对应回执，返回列表时仍留在当前库的「复制」分段。

目录树的「复制到…」确认后，先用 Web Locks 在同一账号和后端作用域内取得操作 ID，再向现有复制端点登记。待确认 ID 存在本机，每个键只含复制意图的 SHA-256 摘要；刷新、新窗口或网络回执丢失后再次选择同一目标，继续核对原操作。校验成功回执或取得明确失败结果后释放该 ID。进程中断或回执归属不明时保留原 ID。结果待确认提示中的「核对这次复制」按操作 ID 打开单项视图，快速任务也可查询。再次显式提交已过期的原操作时由服务端封存，取得明确失败后才能重新复制。

一秒内完成时只提示结果。耗时操作出现「查看进度」链接；复制页显示已传输的字节、已经写完的文件数及后端结果。文件数不含目录，字节数由后端对象流提供。最终成功由同事务回执确认。关闭窗口后后端继续执行，其他可访问这两个库的窗口可读取结果。重新锁定时清空已有列表并忽略旧请求；列表查询需复核两端的访问授权。

## 双语验收

2026-12-02 在隔离 macOS Electron 中使用 Win 库的 `/测试/国际化预览/回收站恢复样例`。通过 CLI 将样例移入回收站，桌面测试期间从另一窗口切换中英文，核对同一行的日期、名称及恢复操作，从 English (US) 界面恢复后通过 CLI 确认原节点编号 `19202` 和路径。当天的传输入口验证使用当时的独立页面。现行资料库工作区的检查项目见[前端验证矩阵](frontend-validation-matrix.md#35-上传中心)。

自动化覆盖上传队列的 0/1/2 项和混合状态、存储桶检查失败时语言切换与选区、回收站打开的确认对话框、类型化失败回执及历史兼容。实际上传、重试、迁移提交、彻底删除、清空回收站以及其他平台桌面流程待实测。
