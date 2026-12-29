# Agent 资料库文件标签工具

主进程通过 `getAgentTagTools()` 注册 `tag.list` 和 `tag.update`。renderer 由 `executeAgentTagTool` 执行。目录查询、直接绑定和 [批处理](agent-library-batch.md) 都限定当前资料库、当前授权和 `usage=file_label`。自定义文件标签与七色预设遵循相同规则。

## 读取契约

- `tag.list({ nodeId?, keyword?, cursor?, limit? })` 属于 renderer/read，工具评估为 allow。仅按名称搜索，拒绝旧 `dimension`、属性用途和其他未声明参数。
- `GET /tags` 执行服务端分页。`limit` 默认为 10，上限为 10。使用 `entries`、`hasMore` 和 `nextCursor`。续页原样传回游标和相同的节点、关键词条件。完整成功结果的 UTF-8 JSON 上限为 8000 字节，超出时明确失败，减小 limit 并使用原游标重试。
- 省略 nodeId 时只返回库内可用文件标签，来源为 `library_resource_catalog`。节点模式要求当前库已感知节点，main 冻结目标，renderer 用 metadata query 重验，再读取 `node_tag_rel` 直接关系，并标记 `authoritativeRelations=true`。可显示停用和服务端保留的已删除绑定，以便明确移除。
- 只投影 id、name、usage、color、enabled 及适用的 deleted。请求前后校验 signal 和 owner，拒绝跨库、旧共享定义、用途错误或重复 ID 的整页结果。
- `file.search` 支持 `tagIds` 和 `tagMatchMode`（ANY 或 ALL），可叠加关键词。标签条件仅适用于资料库搜索。误用旧属性、无效 ID 或混合用途时整组拒绝，保留筛选并提示重新选择文件标签。

## 原子增量写入

`tag.update({nodeId, addTagIds?, removeTagIds?})` 是 renderer/write 工具，assess ask，由统一 full-access gate 决策。
每组最多 100 个正整数 ID，两组至少一个 ID，无重复或交集；只操作已有标签关系，不创建或删除标签定义。

PATCH `/nodes/:nodeId/tags` 显式传递 `usage=file_label`、libraryId、addTagIds 和 removeTagIds。
后端 usecase 事务内锁定节点，校验指定标签与节点属于同一资料库，新增要求标签可用；未指定关系不改动。文件、目录与作品共用库内标签，不再按历史资源域作硬性绑定限制。
文件标签关系以 `node_tag_rel` 为准。客户端只读取增量提交后的文件标签回执。
后端 HTTP、dry-run 与 CLI 详见 `omniflow-go/docs/architecture/node-tag-delta.md`。

提交前 broker committing，生产调用 reportAgentToolExecutionProgress，测试可注入 beforeCommit。
后端成功先 onCommitted 记录事实，再检查 owner 刷新目录。
返回 mutationCommitState 三态及可用的 affectedParentIds，刷新或取消不能反转 committed。
提交通知复用 `node-mutation-events.ts` 的 `notifyLibraryNodesMutated`，带 owner/backend/library、fileLabelsChanged 与 affectedParentIds。
await 通知并捕获异常维持已提交成功，不修改事件模块。
随后重新读取节点并返回 perception.knownNodes 和 collectedAt，使下一次查询使用最新 updatedAt。
重新读取失败、取消或 owner 漂移仍保留 committed，并提示下一次先 file.stat；不将其他 owner 的感知写回旧 Run。
请求前失败或明确 HTTP 拒绝返回 uncommitted；发出后连接异常、无法识别的回执返回 commit_unknown。
结果未知须先 tag.list 核对，不盲目重试。取消并不等于后端回滚。

`node_tag_rel` 是唯一关系事实源。节点配置 PUT 不再接受 viewMeta.tagIds 作为关系替换请求；旧 viewer 的陈旧配置不能覆盖增量标签。[ASMR Viewer](viewers/asmr-viewer.md) 通过文件菜单打标，集合编辑器不会提交旧属性投影。

## 验证

标签工具专项覆盖服务端查询参数/游标透传、禁用绑定保留、非法/跨库回执、完整页的 8KB 边界、owner 漂移/取消、提交三态、事件顺序与最新节点感知。服务端游标失效与索引性能在后端验证；不再以 renderer 的全量快照散列提供稳定性。

ASMR 保存专项覆盖未改字段保留、版本条件更新、部分成功不重放及结果未知中止。
