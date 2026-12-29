# 资料库批量操作

`library.batch` 可在一次调用中组合文件整理、文件标签更新和目录配置（`node.configure`）。支持的操作与数量范围由[共享声明](../src/shared/agent/agent-library-batch.ts)定义，[工具参数](../electron/service/agent/tools/library-batch-tool.ts)和[访问检查](../electron/service/agent/agent-library-access.ts)共用该声明。批量标签更新只接受明确的 `nodeId`，不能用路径替代或同时提交路径。工具声明和执行器校验每项增删列表，旧用途、分类字段、重复或增删重叠的 ID 会被拒绝。服务端按节点校验文件标签的真实用途和权限。已提交的其他步骤按原批处理规则报告，重试前先核对状态。详见[文件标签工具](agent-library-tags.md)。插件改名有独立的审批与事务规则。

[Renderer](../src/features/agent/services/agent-library-batch.ts) 在当前资料库逐项执行，以一个 `operationId` 汇总批次回执。后续失败或取消不会回滚已提交项。没有任何已确认提交项时返回 `ok=false`，只包含旧属性写入的计划也会明确失败。检查 `results` 和 `counts` 判断各项结果，批次显示已提交时仍可能有冲突或 `commit_unknown`。先核对状态未知的目标，避免重放整批。

主进程先核对整批，再按原始索引复核即将提交的目标。已完成的改名可能令旧路径失效，后续项不会重新解析已执行项。进入提交阶段时通知主进程等待回执。[取消与结算测试](../electron/service/agent/agent-tool-broker.test.ts)覆盖了中途停止时的部分成功。给模型的[压缩回执](../electron/service/agent/agent-tool-result-projection.test.ts)在预算允许时优先保留各项索引与状态。

回归测试覆盖[参数与上下限](../electron/service/agent/tools/library-batch-tool.test.ts)、[授权目标](../electron/service/agent/agent-library-access.test.ts)及[逐项执行与取消](../src/features/agent/services/agent-library-batch.test.ts)。
