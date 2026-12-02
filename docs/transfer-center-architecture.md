# 传输中心前端架构

## 传输类型

`/transfer-center` 是上传中心的扩展，包含以下 tab：

- **上传**（`UploadTab`）：沿用旧 upload-center 的 store / engine / 任务行模板
- **复制**（`CopyTab`）按需挂载，展示本人可读取的耗时复制和失败任务
- **存储迁移**（`MigrationTab`）：5 s 轮询 `GET /api/v1/migration/tasks`，渲染任务列表
- **处理任务**（`ProcessingTab`）：占位，等转码 / 归档真实 executor 落地

入口路径：`#/transfer-center?tab=upload|copy|migration|processing`

旧路由 `/upload-center` 重定向到 `/transfer-center?tab=upload`，保留书签 / 嗅探链路兼容。

状态和操作按原有任务枚举选择翻译，统计、速率和百分比使用当前语言格式。上传的「清空已结束记录」清理任务记录。资料库回收站的「清空回收站」永久删除当前资料库中的已删除项目。复制和迁移记录的任务名称、存储桶原名、对象键和历史诊断按服务端值展示。

## 模块边界

```
src/modules/transfer-center/
  services/migration.api.ts    # 迁移 6 端点的客户端封装
src/modules/upload-center/      # 上传引擎不动；保持原导出
src/views/transfer-center/
  index.tsx                    # tabs 容器
  tabs/UploadTab.tsx           # = 旧 upload-center 主体
  tabs/CopyTab.tsx             # 复制进度、结果和重锁清理
  tabs/MigrationTab.tsx        # 迁移列表 + 5 s 轮询 + 取消
  tabs/ProcessingTab.tsx       # 占位
src/features/file-explorer/components/migration-dialog/  # 入队对话框
```

## 状态来源

| Tab | 数据源 | 更新机制 |
|---|---|---|
| 上传 | `UploadManager` store | `subscribe()` 320 ms 节流，事件驱动 |
| 复制 | 后端 `GET /copy-tasks?visibleOnly=true` | 打开时获取，前台约 1.1 秒轮询，重锁立即丢弃旧列表 |
| 迁移 | 后端 `GET /migration/tasks` | `setInterval(refresh, 5000)`，无事件推送 |
| 处理 | 暂无 | — |

迁移 tab 故意没有走 UploadManager engine —— 后端是单一真相源，前端只是渲染。如果将来加 SSE / WebSocket，仍然可以保留同样的 React state 形状（`MigrationTask[]`），只是把 setInterval 换成订阅。

## 入队链路

1. 文件树右键选择「迁移到其他存储」，由 `directory-tree/index.tsx` 按动作 ID `migrate-storage` 派发。
2. `fetchProviders()` 拉 provider 列表
3. 打开 MigrationDialog：
   - 加载 `getStorageDistribution(libraryId, nodeId)` 显示当前分布
   - 选目标 provider（100% 已经在该 provider 上的项禁用）
   - 点击"开始迁移" → `enqueueMigration({libraryId, rootNodeId, targetProvider})`
4. 入队成功后 → `Toast.success` + 跳转 `#/transfer-center?tab=migration`
5. 迁移 tab 5 s 轮询会立刻拉到新任务

## API 契约

`migration.api.ts` 6 个函数对应后端 6 端点：

```
enqueueMigration(req, {dryRun?}) → EnqueueMigrationResult
listMigrationTasks({libraryId?, status?, limit?}) → MigrationTask[]
getMigrationTask(taskId) → MigrationTask
listMigrationTaskItems(taskId) → MigrationTaskItem[]
cancelMigrationTask(taskId, {dryRun?}) → void
getStorageDistribution(libraryId, nodeId) → StorageDistributionEntry[]
```

请求统一走 `electronAPI.fetch`（主进程，避免 CORS）；响应通过 `unwrapData` 统一解包 envelope（含 dryRun 嵌套层）。

## 不变约束（嗅探链路 0 改动）

- `UploadTaskInput` / `UploadManagerEvent` 形状不变
- `upload-center` 模块路径仍可用，传输中心是其扩展不是替换
- 嗅探 → 下载 → 资源库导入仍走 upload，不被迁移影响
- 旧 `/upload-center` 路由保留并重定向

## 依赖图

```
DirectoryTree (action: migrate-storage)
  ↓ 打开
MigrationDialog
  ↓ 拉
getStorageDistribution / fetchProviders
  ↓ 提交
enqueueMigration
  ↓ 跳转
TransferCenter (tab=migration)
  → MigrationTab
    ↓ 5 s 轮询
    listMigrationTasks
    ↓ 用户取消
    cancelMigrationTask
```

## 已知 v2 候补

- WebSocket / SSE 实时进度（去掉 5 s 轮询）
- 任务详情 drawer（点击行展开 task items）
- 跨任务批量取消
- 处理任务 tab 真实落地


## 复制操作

目录树的「复制到…」确认后，先用 Web Locks 在同一账号和后端作用域内取得操作 ID，再向现有复制端点登记。待确认 ID 存在本机，每个键只含复制意图的 SHA-256 摘要；刷新、新窗口或网络回执丢失后再次选择同一目标，继续核对原操作。校验成功回执或取得明确失败结果后释放该 ID。进程中断或回执归属不明时保留原 ID。结果待确认提示中的「核对这次复制」按操作 ID 打开单项视图，快速任务也可查询。再次显式提交已过期的原操作时由服务端封存，取得明确失败后才能重新复制。

一秒内完成时只提示结果。耗时操作出现「查看进度」链接；复制页显示已传输的字节、已经写完的文件数及后端结果。文件数不含目录，字节数由后端对象流提供。最终成功由同事务回执确认。关闭窗口后后端继续执行，其他可访问这两个库的窗口可读取结果。重新锁定时清空已有列表并忽略旧请求；列表查询需复核两端的访问授权。

## 双语验收

2026-12-02 在隔离 macOS Electron 中使用 Win 库的 `/测试/国际化预览/回收站恢复样例`。通过 CLI 将样例移入回收站，桌面测试期间从另一窗口切换中英文，核对同一行的日期、名称及恢复操作，从 English (US) 界面恢复后通过 CLI 确认原节点编号 `19202` 和路径。独立的 Transfers 页面实查 Upload、Copy、Storage migration、Processing 入口。

自动化覆盖上传队列的 0/1/2 项和混合状态、存储桶检查失败时语言切换与选区、回收站打开的确认对话框、类型化失败回执及历史兼容。实际上传、重试、迁移提交、彻底删除、清空回收站以及其他平台桌面流程待实测。
