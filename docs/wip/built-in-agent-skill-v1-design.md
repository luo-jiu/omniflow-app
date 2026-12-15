# 内置 Skill 的设计取舍与验收记录

2026 年 8 月的方案已完成首条媒体流程验证。2026 年 10 月起，同一轮可按需加载多条 Skill，重复正文去重。原先的单条限制、按白名单裁剪本轮工具和固定轮数的要求已撤销。现行契约见[执行架构](../built-in-agent-architecture.md)。

## 当时要解决的问题

将业务步骤常驻系统提示，会让无关任务反复付出上下文成本。另建流程执行器还要再处理审批、停止、状态恢复与审计。初期调研 Claude Code 的摘要发现和 OpenCode 的注册与权限分离后，OmniFlow 选择让 main 管理内置定义，用已有工具执行链承接操作。

| 历史决策 | 仍需要保留的取舍 | 可执行依据 |
| --- | --- | --- |
| SKILL-01、02、07、08、10、11 | 激活只提供知识。权限、进度、审批、取消、持久化及界面投影各自只有一个归属。 | [激活测试](../../electron/service/agent/skills/skill-activate-tool.test.ts)、[编排测试](../../electron/service/agent/agent-orchestrator.test.ts) |
| SKILL-03、04、09、12 | 仅打包内置数据，按需加载。摘要可因预算略去，激活正文不能只交付半份。 | [内置目录与预算](../../electron/service/agent/skills/agent-skill-catalog.test.ts)、[注册约束](../../electron/service/agent/skills/agent-skill-registry.test.ts) |
| SKILL-05、06、13、14 | 预检、发现、计划与执行沿用本轮能力快照。原 SKILL-06 的工具交集规则已撤销，声明依赖不能改变执行权限。 | [能力快照测试](../../electron/service/agent/agent-run-capability-snapshot.test.ts)、[提示投影测试](../../electron/service/agent/agent-prompt-assembler.test.ts) |

## 当时的证据与缺口

2026-08-25 在 macOS 本机 MinIO 的非首库验证了真实模型激活、音轨检查、提取、本机另存、上传、刷新和节点定位。它只覆盖该环境和主路径。多候选、无音轨、格式不支持、拒绝、停止、切页、提交结果未知、刷新失败与重启中断需分别验证。尤其不能因为目录没刷新就重新写入。

[管理偏好](built-in-agent-skill-management-roadmap.md)仍属提案。若开放磁盘或远程来源，还需单独决定信任、路径与体积限制、签名和版本固定、原子更新、撤回与离线行为。跨轮重试或子任务执行则需要独立讨论权限继承、取消和恢复。
